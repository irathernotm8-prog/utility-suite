// Touchline — settings and follows, saved as one JSON file in the app-data folder.
'use strict';
const fs = require('fs');
const path = require('path');

// The competitions Football Hub covered. Seasons are never stored: every season
// comes from the competition itself, so nothing breaks at rollover.
// Since 0.3 a follow's id is the ESPN one where ESPN has it ("eng.1", "e359") and
// `alt` keeps the FotMob id, so both sources recognise it.
const { FOTMOB_TO_ESPN } = require('./data/espn');
const sameId = (x, id) => String(x.id) === String(id) || (x.alt != null && String(x.alt) === String(id));
const toEspnLeague = (l) => (FOTMOB_TO_ESPN[l.id] ? { ...l, id: FOTMOB_TO_ESPN[l.id], alt: Number(l.id) } : l);
const DEFAULT_LEAGUES = [
  [47, 'Premier League'], [87, 'LaLiga'], [55, 'Serie A'], [54, 'Bundesliga'], [53, 'Ligue 1'],
  [42, 'Champions League'], [73, 'Europa League'], [10216, 'Conference League'],
  [48, 'Championship'], [132, 'FA Cup'], [133, 'EFL Cup'], [130, 'MLS'], [57, 'Eredivisie'], [61, 'Liga Portugal'],
  [71, 'Süper Lig'], [40, 'Belgian Pro League'], [64, 'Premiership'], [135, 'Super League Greece'], [252, 'HNL'],
  [230, 'Liga MX'], [268, 'Serie A Brazil'], [112, 'Liga Profesional'], [536, 'Saudi Pro League'],
  [77, 'World Cup'], [9806, 'UEFA Nations League']
].map(([id, name]) => toEspnLeague({ id, name }));

const DEFAULTS = {
  theme: 'dark',
  startPage: 'today',
  scope: 'following',            // matchday shows followed competitions first ('following') or everything ('all')
  following: { leagues: DEFAULT_LEAGUES, teams: [], players: [] },
  alerts: { enabled: true, goals: true, kickoff: true, fulltime: true, redCards: false },
  xis: [],
  widget: { open: false, pinned: true, filter: 'today', bounds: null },
  recent: [],
  window: null
};

let file = null;
let data = null;

function load(dir) {
  file = path.join(dir, 'settings.json');
  try { data = { ...structuredClone(DEFAULTS), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch { data = structuredClone(DEFAULTS); }
  data.following = { ...structuredClone(DEFAULTS.following), ...(data.following || {}) };
  data.alerts = { ...DEFAULTS.alerts, ...(data.alerts || {}) };
  if ((data.idsV || 0) < 3) {
    // 0.3: competitions move to ESPN ids straight away; teams and players are
    // matched by name in the background (main.js → migrateFollows)
    data.following.leagues = data.following.leagues.map((l) => (/^\d+$/.test(String(l.id)) ? toEspnLeague(l) : l));
    data.idsV = 3;
    save();
  }
  return data;
}

let timer = null;
function save() {
  clearTimeout(timer);
  timer = setTimeout(flush, 250);
}
function flush() {
  clearTimeout(timer);
  if (!file || !data) return;
  try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2)); fs.renameSync(`${file}.tmp`, file); } catch {}
}

const get = () => data;
function set(patch) {
  for (const [k, v] of Object.entries(patch || {})) {
    if (k === 'window') continue;
    data[k] = v;
  }
  save();
  return publicState();
}

function toggleFollow(kind, item) {
  const list = data.following[kind] || (data.following[kind] = []);
  const i = list.findIndex((x) => sameId(x, item.id) || (item.alt != null && sameId(x, item.alt)));
  if (i >= 0) list.splice(i, 1);
  else list.push({ id: String(item.id), ...(item.alt != null ? { alt: String(item.alt) } : {}), name: item.name || '', extra: item.extra || null });
  save();
  return publicState();
}

function reorderFollow(kind, ids) {
  const list = data.following[kind] || [];
  const want = ids.map(String);
  const picked = want.map((id) => list.find((x) => sameId(x, id))).filter(Boolean);
  data.following[kind] = [...new Set(picked)].concat(list.filter((x) => !picked.includes(x)));
  save();
  return publicState();
}

/** Give FotMob-era team/player follows their ESPN id (keeps the FotMob one as alt). */
async function migrateFollows(findTwin) {
  let changed = false;
  for (const kind of ['teams', 'players']) {
    for (const f of data.following[kind] || []) {
      if (!/^\d+$/.test(String(f.id)) || f.noTwin) continue;
      try {
        const twin = await findTwin(kind === 'teams' ? 'team' : 'player', f.name, kind === 'players' ? f.extra?.team || '' : '');
        if (twin) { f.alt = String(f.id); f.id = twin.id; } else f.noTwin = true;
        changed = true;
      } catch {}
    }
  }
  if (changed) save();
  return changed;
}

function publicState() {
  const { window, ...rest } = data;
  return rest;
}

module.exports = { load, get, set, save, flush, toggleFollow, reorderFollow, migrateFollows, sameId, publicState, DEFAULTS, DEFAULT_LEAGUES };
