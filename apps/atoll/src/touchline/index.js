// Atoll — the Touchline plugin's data side. Same sources, normalizers, pacing and disk cache as Touchline
// (src/touchline/vendor is copied from apps/touchline/src/data), trimmed to what the island needs:
// today's matches to pick from, one match in detail, a team's next match, and team search.
//
// Since Touchline 0.3 (Dec 2026) FotMob only answers a browser that has passed its check, so live data comes
// from ESPN (vendor/espn.js). ESPN ids are "e123"; plain numbers are FotMob's (only the saved test responses
// under ATOLL_FIXTURES still use FotMob shapes).
'use strict';
const path = require('path');
const fs = require('fs');
const { Cache, MIN, HOUR, DAY } = require('./vendor/cache');
const { getJson } = require('./vendor/http');
const N = require('./vendor/normalize');
const espn = require('./vendor/espn');

const FM = 'https://www.fotmob.com/api/data';
const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
const SCHEMA = 3;   // follows Touchline's SCHEMA; bump together
let cache = null;
let fixtures = null; // tests: a folder of saved responses (day, match, team, search .json.gz) read instead of the network

const auth = require('./vendor/fotmob-auth');

/** Touchline's app-data folder, where it saves FotMob's signing keys (fotmob-keys.json). */
function touchlineDir() {
  const home = require('os').homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Touchline');
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Touchline');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'Touchline');
}

function init(dir, { fixtureDir = null, touchline = touchlineDir() } = {}) {
  cache = new Cache(path.join(dir, 'cache', `touchline-v${SCHEMA}`));
  if (fixtureDir) fixtures = fixtureDir;
  // Since Dec 2026 FotMob only answers signed requests (see vendor/fotmob-auth.js). Atoll keeps its own copy of the
  // keys, and starts from Touchline's if Touchline has fresher ones, so the two don't both have to re-read fotmob.com.
  try {
    const mine = path.join(dir, 'fotmob-keys.json'), theirs = path.join(touchline, 'fotmob-keys.json');
    const at = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).at || 0; } catch { return -1; } };
    if (at(theirs) > at(mine)) { fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(theirs, mine); }
  } catch (_) {}
  auth.init(dir);
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function fm(url, kind) {
  if (fixtures) {
    const f = path.join(fixtures, `${kind}.json.gz`);
    if (fs.existsSync(f)) return JSON.parse(require('zlib').gunzipSync(fs.readFileSync(f)).toString('utf8'));
    throw Object.assign(new Error('offline (test)'), { status: 0 });
  }
  if (process.env.ATOLL_FOTMOB_OFF) throw Object.assign(new Error('FotMob switched off for testing'), { status: 0 });
  return getJson(url);
}

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const meta = (r) => ({ ...r.value, _meta: { at: r.at, stale: !!r.stale, error: r.error || null } });
const matchTtl = (v) => (v.state === 'live' ? 20e3 : v.state === 'post' ? 30 * DAY : v.state === 'off' ? 6 * HOUR : (Date.parse(v.kickoff) - Date.now() < 2 * HOUR ? 2 * MIN : 30 * MIN));
const teamTtl = (v) => (v.fixtures.some((f) => f.state === 'live') ? 45e3 : 20 * MIN);

/** Today's (or a date's) matches, grouped by competition, most important first. */
async function day(date, { force = false } = {}) {
  const d = date || today();
  const past = d < today();
  if (!fixtures) {
    return meta(await cache.get(`es:day:${d}:${TZ}`, (v) => {
      if (v.leagues.some((l) => l.matches.some((m) => m.state === 'live'))) return 25e3;
      return past ? 14 * DAY : 2 * MIN;
    }, () => espn.matchDay(d), { force }));
  }
  try {
    const r = await cache.get(`fm:day:${d}:${TZ}`, (v) => {
      if (v.leagues.some((l) => l.matches.some((m) => m.state === 'live'))) return 25e3;
      return past ? 14 * DAY : 2 * MIN;
    }, async () => N.matchDay(await fm(`${FM}/matches?date=${d.replace(/-/g, '')}&timezone=${encodeURIComponent(TZ)}&ccode3=USA`, 'day')), { force });
    return { ...r.value, _meta: { at: r.at, stale: !!r.stale, error: r.error || null } };
  } catch (err) {
    if (fixtures) throw err;
    const backup = await espn.matchDay(d);
    return { ...backup, _meta: { at: Date.now(), backup: 'ESPN', error: err.message } };
  }
}

async function match(id, { force = false } = {}) {
  if (espn.isEspnId(id)) return meta(await cache.get(`es:match:${id}`, matchTtl, async () => espn.match(await getJson(`${SITE}/all/summary?event=${espn.raw(id)}`)), { force }));
  const r = await cache.get(`fm:match:${id}`, (v) => (v.state === 'live' ? 20e3 : v.state === 'post' ? 30 * DAY : v.state === 'off' ? 6 * HOUR : (Date.parse(v.kickoff) - Date.now() < 2 * HOUR ? 2 * MIN : 30 * MIN)),
    async () => N.match(await fm(`${FM}/matchDetails?matchId=${id}`, 'match')), { force });
  return { ...r.value, _meta: { at: r.at, stale: !!r.stale, error: r.error || null } };
}

async function team(id, { force = false } = {}) {
  if (espn.isEspnId(id)) return (await cache.get(`es:team:${id}`, teamTtl, () => espn.team(id), { force })).value;
  const r = await cache.get(`fm:team:${id}`, (v) => (v.fixtures.some((f) => f.state === 'live') ? 45e3 : 20 * MIN),
    async () => N.team(await fm(`${FM}/teams?id=${id}&ccode3=USA`, 'team')), { force });
  return r.value;
}

async function searchTeams(term) {
  const q = String(term || '').trim();
  if (q.length < 2) return [];
  if (!fixtures) return ((await cache.get(`es:search:${q.toLowerCase()}`, 6 * HOUR, () => espn.search(q))).value.teams || []).slice(0, 8);
  const r = await cache.get(`fm:search:${q.toLowerCase()}`, 6 * HOUR, async () => N.search(await fm(`${FM}/search/suggest?term=${encodeURIComponent(q)}&lang=en`, 'search')));
  return (r.value.teams || []).slice(0, 8);
}

/** A team followed before 0.3 (FotMob id) -> its ESPN twin, found by name. */
async function espnTeam(t) {
  if (fixtures || !t?.name) return null;
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const list = (await espn.search(t.name)).teams || [];
  return list.find((x) => norm(x.name) === norm(t.name)) || null;
}

module.exports = { init, day, match, team, searchTeams, espnTeam, today, TZ, img: N.img, auth: () => auth.status() };
