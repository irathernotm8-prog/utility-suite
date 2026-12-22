// Touchline — the data API the window talks to. Every call goes through the
// cache, picks a lifetime that suits the data (a finished match never changes;
// a live one changes every minute), and serves saved copies when offline.
//
// Sources (0.3): ESPN is the main source. FotMob is used while the app holds a
// FotMob pass from "Sync with FotMob" (see ../fotmob-pass.js). Each id says where
// it came from: ESPN teams/players/matches are "e123", ESPN competitions are
// slugs like "eng.1", and plain numbers are FotMob's.
'use strict';
const path = require('path');
const fs = require('fs');
const { Cache, MIN, HOUR, DAY } = require('./cache');
const { getJson } = require('./http');
const N = require('./normalize');
const espn = require('./espn');
const wiki = require('./wikidata');
const http = require('./http');

const FM = 'https://www.fotmob.com/api/data';
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();

// Bump SCHEMA whenever a normalizer changes the shape of what it returns, so
// saved copies from an older version of Touchline are fetched again.
const SCHEMA = 3;
let cache = null;
let synced = () => false;           // main.js: is there a valid FotMob pass?
const status = { fotmob: 'unknown', lastError: null, lastOk: null, get auth() { return require('./fotmob-auth').status(); } };

function init(dir, { fotmobSynced } = {}) {
  cache = new Cache(path.join(dir, 'cache', `data-v${SCHEMA}`)); cleanOld(dir);
  require('./fotmob-auth').init(dir);
  if (fotmobSynced) synced = fotmobSynced;
}
const useFotmob = () => !process.env.TOUCHLINE_FOTMOB_OFF && synced();

function cleanOld(dir) {
  try { for (const n of fs.readdirSync(path.join(dir, 'cache'))) if (/^data(-v\d+)?$/.test(n) && n !== `data-v${SCHEMA}`) fs.rmSync(path.join(dir, 'cache', n), { recursive: true, force: true }); } catch {}
}

const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function fm(url) {
  try {
    const v = await getJson(url);
    status.fotmob = 'ok'; status.lastOk = Date.now();
    return v;
  } catch (err) {
    if (err.status !== 404) { status.fotmob = err.code === 'NEEDS_SYNC' ? 'sync' : 'down'; status.lastError = err.message; }
    throw err;
  }
}

const meta = (r, extra = {}) => ({ ...r.value, _meta: { at: r.at, stale: !!r.stale, error: r.error || null, source: r.value?.source || 'fotmob', ...extra } });
const isFm = (id) => /^\d+$/.test(String(id));

/* ---------- matches ---------- */
const dayTtl = (day) => (v) => {
  const isPast = day < todayStr(), isFuture = day > todayStr();
  const live = v.leagues.some((l) => l.matches.some((m) => m.state === 'live'));
  if (live) return 25 * 1000;
  if (isPast) { const pending = v.leagues.some((l) => l.matches.some((m) => m.state === 'pre')); return pending ? 30 * MIN : 14 * DAY; }
  return isFuture ? 20 * MIN : 2 * MIN;
};

async function espnDay(day, force) {
  return meta(await cache.get(`es:day:${day}:${TZ}`, dayTtl(day), () => espn.matchDay(day), { force }));
}

async function matchDay(date, { force = false } = {}) {
  const day = date || todayStr();
  if (!useFotmob()) return espnDay(day, force);
  try {
    const r = await cache.get(`fm:day:${day}:${TZ}`, dayTtl(day),
      async () => N.matchDay(await fm(`${FM}/matches?date=${day.replace(/-/g, '')}&timezone=${encodeURIComponent(TZ)}&ccode3=USA`)), { force });
    return meta(r);
  } catch (err) {
    const backup = await espnDay(day, force);
    return { ...backup, _meta: { ...backup._meta, backup: 'ESPN', error: err.message } };
  }
}

const matchTtl = (v) => (v.state === 'live' ? 20 * 1000 : v.state === 'post' ? 30 * DAY : v.state === 'off' ? 6 * HOUR : (Date.parse(v.kickoff) - Date.now() < 2 * HOUR ? 2 * MIN : 30 * MIN));

async function match(id, { force = false } = {}) {
  if (espn.isEspnId(id)) {
    return meta(await cache.get(`es:match:${id}`, matchTtl, async () => espn.match(await getJson(`${SITE}/all/summary?event=${espn.raw(id)}`)), { force }));
  }
  return meta(await cache.get(`fm:match:${id}`, matchTtl, async () => N.match(await fm(`${FM}/matchDetails?matchId=${id}`)), { force }));
}

/* ---------- competitions ---------- */
async function catalog({ force = false } = {}) {
  if (useFotmob()) {
    try { return meta(await cache.get('fm:catalog', 7 * DAY, async () => N.catalog(await fm(`${FM}/allLeagues?locale=en&country=USA`)), { force })); } catch {}
  }
  return meta(await cache.get('es:catalog', 7 * DAY, () => espn.catalog(), { force }));
}

const leagueTtl = (season) => (v) => {
  if (season && v.latestSeason && season !== v.latestSeason) return 60 * DAY;        // past seasons don't change
  return v.fixtures.some((m) => m.state === 'live') ? 45 * 1000 : 10 * MIN;
};

async function espnLeague(slug, season, force) {
  return meta(await cache.get(`es:league:${slug}:${season || 'current'}`, leagueTtl(season), () => espn.league(slug, season), { force }));
}

async function league(id, season, { force = false } = {}) {
  if (!isFm(id)) return espnLeague(String(id), season, force);
  const alt = espn.FOTMOB_TO_ESPN[id];
  if (!useFotmob() && alt) return espnLeague(alt, null, force);
  try {
    return meta(await cache.get(`fm:league:${id}:${season || 'current'}`, leagueTtl(season),
      async () => N.league(await fm(`${FM}/leagues?id=${id}&ccode3=USA${season ? `&season=${encodeURIComponent(season)}` : ''}`)), { force }));
  } catch (err) {
    if (!alt) throw err;
    const b = await espnLeague(alt, null, force);
    return { ...b, _meta: { ...b._meta, backup: 'ESPN', error: err.message } };
  }
}

/** slug -> logo for every ESPN competition (the rail and follows use it). */
async function leagueLogos() {
  const r = await cache.get('es:catalog', 7 * DAY, () => espn.catalog());
  return Object.fromEntries(r.value.leagues.map((l) => [l.id, l.logo]));
}

async function honours(slug, { force = false } = {}) {
  return meta(await cache.get(`es:honours:${slug}`, 30 * DAY, () => espn.honours(slug), { force }));
}

async function leaders(url, { force = false } = {}) {
  if (!/^https:\/\/data\.fotmob\.com\/stats\//.test(url)) throw new Error('Unsupported stats link');
  const r = await cache.get(`fm:leaders:${url}`, 3 * HOUR, async () => ({ list: N.leaderList(await getJson(url)) }), { force });
  return meta(r);
}

/* ---------- teams & players ---------- */
const teamTtl = (v) => (v.fixtures.some((f) => f.state === 'live') ? 45 * 1000 : 20 * MIN);

async function team(id, { force = false } = {}) {
  if (espn.isEspnId(id)) return meta(await cache.get(`es:team:${id}`, teamTtl, () => espn.team(id), { force }));
  return meta(await cache.get(`fm:team:${id}`, teamTtl, async () => N.team(await fm(`${FM}/teams?id=${id}&ccode3=USA`)), { force }));
}

async function player(id, { force = false } = {}) {
  if (espn.isEspnId(id)) return meta(await cache.get(`es:player:${id}`, 4 * HOUR, () => espn.player(id), { force }));
  return meta(await cache.get(`fm:player:${id}`, 4 * HOUR, async () => N.player(await fm(`${FM}/playerData?id=${id}`)), { force }));
}

async function playerSeason(id, entry, { force = false } = {}) {
  if (!isFm(id)) return { deep: null };
  const r = await cache.get(`fm:pstats:${id}:${entry}`, (v) => (String(entry).startsWith('0-') ? 4 * HOUR : 60 * DAY),
    async () => ({ deep: N.deepStats(await fm(`${FM}/playerStats?playerId=${id}&seasonId=${encodeURIComponent(entry)}&isFirstSeason=false`)) }), { force });
  return meta(r);
}

async function search(term) {
  const q = String(term || '').trim();
  if (q.length < 2) return { players: [], teams: [], leagues: [] };
  if (useFotmob()) {
    try { return (await cache.get(`fm:search:${q.toLowerCase()}`, 6 * HOUR, async () => N.search(await fm(`${FM}/search/suggest?term=${encodeURIComponent(q)}&lang=en`)))).value; } catch {}
  }
  return (await cache.get(`es:search:${q.toLowerCase()}`, 6 * HOUR, () => espn.search(q))).value;
}

/** Find the ESPN twin of a FotMob team or player by name (used when moving follows over). */
async function espnTwin(kind, name, hint = '') {
  const r = await espn.search(name).catch(() => null);
  const list = (kind === 'team' ? r?.teams : r?.players) || [];
  const norm = wiki.norm;
  return list.find((x) => norm(x.name) === norm(name) && (!hint || norm(x.team || x.country || '').includes(norm(hint)))) || list.find((x) => norm(x.name) === norm(name)) || null;
}

/* ---------- history (Wikidata) ---------- */
async function history(name, birthYear, { force = false } = {}) {
  const key = `wd:career:${wiki.norm(name)}:${birthYear || ''}`;
  const r = await cache.get(key, 30 * DAY, async () => {
    const qid = await wiki.findPlayer(name, birthYear);
    if (!qid) return { qid: null, clubs: [], national: [], youthNational: [] };
    return wiki.career(qid);
  }, { force });
  return meta(r);
}

function cacheInfo() { return cache.size(); }
function clearCache() { cache.clear(); }

module.exports = { init, matchDay, match, catalog, league, leagueLogos, honours, leaders, team, player, playerSeason, search, espnTwin, history, cacheInfo, clearCache, status, TZ, todayStr, useFotmob, http };
