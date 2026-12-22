// Vendored from apps/touchline/src/data by `npm run sync-touchline`. Edit it in Touchline, not here.
// Touchline — ESPN, the main data source since FotMob put its API behind a
// browser check (Dec 2026). Fetches ESPN's public site API and maps it onto the
// same shapes normalize.js produces from FotMob, so the views don't care which
// source a page came from.
//
// IDs: ESPN numbers collide with FotMob's, so ESPN teams, players and matches
// are written "e<number>" everywhere in the app. Competitions use ESPN's slug
// ("eng.1", "uefa.champions"), which always contains a dot.
'use strict';
const { getJson } = require('./http');

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const WEB = 'https://site.web.api.espn.com/apis';
const CORE = 'https://sports.core.api.espn.com/v2/sports/soccer';

/* ---------- ids ---------- */
const isEspnId = (id) => /^e\d+$/.test(String(id ?? ''));
const isSlug = (id) => /^[a-z][a-z0-9_]*\.[a-z0-9_.]+$/i.test(String(id ?? ''));
const isEspn = (id) => isEspnId(id) || isSlug(id);
const eid = (n) => (n == null || n === '' ? null : `e${n}`);
const raw = (id) => String(id).replace(/^e/, '');

/* ---------- images ---------- */
const img = {
  team: (n) => (n ? `https://a.espncdn.com/i/teamlogos/soccer/500/${raw(n)}.png` : null),
  player: (n) => (n ? `https://a.espncdn.com/i/headshots/soccer/players/full/${raw(n)}.png` : null),
  // dark-theme artwork; the window swaps to the light one in light mode
  league: (alt) => (alt ? `https://a.espncdn.com/i/leaguelogos/soccer/500-dark/${alt}.png` : null),
  flag: (code) => (code ? `https://a.espncdn.com/i/teamlogos/countries/500/${String(code).toLowerCase()}.png` : null)
};

// FotMob competition id -> ESPN slug, for follows and the leagues Football Hub covered
const FOTMOB_TO_ESPN = {
  47: 'eng.1', 48: 'eng.2', 108: 'eng.3', 109: 'eng.4', 132: 'eng.fa', 133: 'eng.league_cup', 247: 'eng.charity',
  87: 'esp.1', 55: 'ita.1', 53: 'fra.1', 54: 'ger.1', 57: 'ned.1', 61: 'por.1', 71: 'tur.1', 40: 'bel.1', 135: 'gre.1',
  64: 'sco.1', 130: 'usa.1', 230: 'mex.1', 112: 'arg.1', 268: 'bra.1', 536: 'ksa.1',
  42: 'uefa.champions', 73: 'uefa.europa', 10216: 'uefa.europa.conf', 74: 'uefa.super_cup',
  77: 'fifa.world', 50: 'uefa.euro', 44: 'conmebol.america', 78: 'fifa.cwc', 9806: 'uefa.nations', 9134: 'usa.nwsl'
};
const ESPN_TO_FOTMOB = Object.fromEntries(Object.entries(FOTMOB_TO_ESPN).map(([k, v]) => [v, Number(k)]));

const POPULAR = ['eng.1', 'esp.1', 'ita.1', 'ger.1', 'fra.1', 'uefa.champions', 'uefa.europa', 'usa.1', 'eng.2', 'ned.1', 'por.1', 'fifa.world', 'eng.fa', 'uefa.europa.conf'];

const COUNTRY = {
  eng: 'England', esp: 'Spain', ita: 'Italy', ger: 'Germany', fra: 'France', ned: 'Netherlands', por: 'Portugal', tur: 'Türkiye',
  bel: 'Belgium', gre: 'Greece', sco: 'Scotland', usa: 'United States', mex: 'Mexico', arg: 'Argentina', bra: 'Brazil', ksa: 'Saudi Arabia',
  aut: 'Austria', sui: 'Switzerland', den: 'Denmark', nor: 'Norway', swe: 'Sweden', rus: 'Russia', jpn: 'Japan', chn: 'China', aus: 'Australia',
  col: 'Colombia', chi: 'Chile', uru: 'Uruguay', per: 'Peru', par: 'Paraguay', ecu: 'Ecuador', bol: 'Bolivia', ven: 'Venezuela', can: 'Canada',
  rsa: 'South Africa', nga: 'Nigeria', gha: 'Ghana', egy: 'Egypt', mar: 'Morocco', ind: 'India', irl: 'Ireland', wal: 'Wales', nir: 'Northern Ireland',
  isr: 'Israel', cyp: 'Cyprus', pol: 'Poland', cze: 'Czechia', rou: 'Romania', srb: 'Serbia', ukr: 'Ukraine', kor: 'South Korea', idn: 'Indonesia',
  mys: 'Malaysia', sgp: 'Singapore', tha: 'Thailand', crc: 'Costa Rica', gua: 'Guatemala', hon: 'Honduras', slv: 'El Salvador', jam: 'Jamaica', uae: 'UAE', qat: 'Qatar'
};
const INTL = /^(fifa|uefa|conmebol|concacaf|caf|afc|club|global|olympics|ofc)/;
const countryOf = (slug) => { const p = String(slug).split('.')[0]; return INTL.test(p) ? 'International' : COUNTRY[p] || p.toUpperCase(); };

/* ---------- small helpers ---------- */
const clean = (s) => String(s ?? '').trim();
const n = (v) => { if (v == null || v === '') return null; const x = Number(String(v).replace(/[^\d.\-]/g, '')); return Number.isFinite(x) ? x : null; };
const color = (c) => (c && /^[0-9a-f]{6}$/i.test(c) ? `#${c}` : null);
const hex = (c) => (c ? `#${String(c).replace(/^#+/, '')}` : null);
const logoOf = (t = {}) => t.logo || (t.logos || []).find((l) => (l.rel || []).includes('default'))?.href || (t.logos || [])[0]?.href || img.team(t.id);
const seasonLabel = (year) => (year ? `${year}/${String(Number(year) + 1).slice(2)}` : null);
const yearOf = (label) => { const m = /(\d{4})/.exec(String(label || '')); return m ? Number(m[1]) : null; };
const ymd = (iso) => iso.replace(/-/g, '');

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch { out[k] = null; } }
  }));
  return out;
}

/* ---------- status ---------- */
function status(st = {}) {
  const t = st.type || {};
  const name = t.name || '';
  if (/POSTPONED|CANCELED|CANCELLED|SUSPENDED|ABANDONED|DELAYED/.test(name)) {
    const lbl = /POSTPONED/.test(name) ? 'Postponed' : /SUSPENDED|ABANDONED/.test(name) ? 'Abandoned' : /DELAYED/.test(name) && t.state === 'pre' ? 'Delayed' : 'Cancelled';
    return { state: 'off', label: lbl, detail: lbl };
  }
  if (t.state === 'post' || t.completed) {
    const short = /PEN|SHOOTOUT/.test(name) ? 'Pen' : /AET|EXTRA/.test(name) ? 'AET' : 'FT';
    return { state: 'post', label: short, detail: clean(t.description) || 'Full-time' };
  }
  if (t.state === 'in') {
    let label = clean(st.displayClock || t.shortDetail);
    if (/HALFTIME|HALF_TIME/.test(name) || /^HT$|half/i.test(t.shortDetail || '')) label = 'HT';
    label = label.replace(/'\+(\d+)'$/, "+$1'");
    return { state: 'live', label: label || 'Live', detail: label === 'HT' ? 'Half-time' : `Live · ${label}`, minute: n(st.displayClock) };
  }
  return { state: 'pre', label: '', detail: 'Not started' };
}

function competitor(c = {}, state) {
  const t = c.team || {};
  const score = state === 'pre' ? null : n(c.score?.value ?? c.score?.displayValue ?? c.score);
  return {
    id: eid(t.id ?? c.id), name: clean(t.displayName || t.name), short: clean(t.shortDisplayName || t.abbreviation || t.displayName),
    score, red: 0, logo: logoOf(t), color: color(t.color), shootout: c.shootoutScore ?? null, winner: !!c.winner
  };
}

/* ---------- a match from a scoreboard or schedule ---------- */
function eventRow(e, league = {}) {
  const c = e.competitions?.[0] || {};
  const st = status(c.status || e.status);
  const comps = c.competitors || [];
  const H = comps.find((x) => x.homeAway === 'home') || comps[0] || {};
  const A = comps.find((x) => x.homeAway === 'away') || comps[1] || {};
  const home = competitor(H, st.state), away = competitor(A, st.state);
  for (const d of c.details || []) {
    if (d.redCard) { const side = String(d.team?.id) === raw(home.id) ? home : away; side.red++; }
  }
  const slug = league.slug || e.league?.slug || null;
  const penalties = home.shootout != null && away.shootout != null ? [home.shootout, away.shootout] : null;
  if (penalties) { st.label = 'Pen'; }
  return {
    id: eid(e.id), source: 'espn', leagueId: slug, primaryLeagueId: slug, leagueName: clean(league.name || e.league?.name),
    kickoff: e.date || c.date || null, round: null, roundName: clean(c.notes?.[0]?.headline || e.seasonType?.name || ''),
    ...st, home, away, penalties, aggregate: null,
    venue: clean(c.venue?.fullName || e.venue?.displayName)
  };
}

/* ---------- catalog ---------- */
let catalogCache = null;
function catalogFrom(payload) {
  const leagues = (payload?.leagues || []).filter((l) => l.slug && !/^(club\.friendly|nfl|ncaa)/.test(l.slug)).map((l) => ({
    id: l.slug, espnId: l.id, name: clean(l.shortName || l.name), fullName: clean(l.name), country: countryOf(l.slug),
    ccode: '', logo: img.league(l.alternateId), alternateId: l.alternateId, tournament: !!l.isTournament
  }));
  return { leagues, popular: POPULAR, source: 'espn' };
}
async function catalog() {
  if (catalogCache) return catalogCache;
  catalogCache = catalogFrom(await getJson('https://site.api.espn.com/apis/site/v2/leagues/dropdown?sport=soccer&limit=500'));
  return catalogCache;
}
async function leagueInfo(slug) {
  const c = await catalog().catch(() => null);
  return c?.leagues.find((l) => l.id === slug) || { id: slug, name: slug, country: countryOf(slug), logo: null };
}

/* ---------- matches by day ---------- */
// ESPN's day is US Eastern; fetch the neighbouring day too and keep matches whose
// local date is the one asked for.
function dayFrom(payloads, day, infoById) {
  const groups = new Map();
  const seen = new Set();
  for (const p of payloads) for (const e of p?.events || []) {
    if (seen.has(e.id)) continue; seen.add(e.id);
    const d = new Date(e.date);
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (local !== day) continue;
    const lid = (/~l:(\d+)/.exec(e.uid || '') || [])[1];
    const info = infoById.get(lid) || { id: null, name: e.season?.slug?.replace(/^\d{4}-\d{2}-/, '').replace(/-/g, ' ') || 'Other', logo: null };
    const key = info.id || `x${lid}`;
    if (!groups.has(key)) groups.set(key, { id: info.id, primaryId: info.id, name: info.name, ccode: '', country: info.country || '', logo: info.logo, rank: POPULAR.includes(info.id) ? POPULAR.indexOf(info.id) : 500, matches: [], source: 'espn' });
    groups.get(key).matches.push(eventRow(e, { slug: info.id, name: info.name }));
  }
  const leagues = [...groups.values()].filter((g) => g.id).map((g) => ({ ...g, matches: g.matches.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)) }));
  return { date: day, leagues, source: 'espn' };
}
async function scoreboardDay(dateYmd) {
  return getJson(`${SITE}/all/scoreboard?dates=${dateYmd}&limit=500`);
}
async function matchDay(day, fetchDay = scoreboardDay) {
  const cat = await catalog().catch(() => ({ leagues: [] }));
  const infoById = new Map(cat.leagues.map((l) => [String(l.espnId), l]));
  const next = new Date(`${day}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
  const prev = new Date(`${day}T12:00:00Z`); prev.setUTCDate(prev.getUTCDate() - 1);
  const offsetH = -new Date(`${day}T12:00:00`).getTimezoneOffset() / 60; // local UTC offset
  const days = [ymd(day)];
  if (offsetH < -5) days.push(ymd(next.toISOString().slice(0, 10)));      // west of New York
  if (offsetH > -4) days.unshift(ymd(prev.toISOString().slice(0, 10)));  // east of New York
  const payloads = await Promise.all(days.map((d, i) => fetchDay(d).catch((err) => { if (d === ymd(day)) throw err; return null; })));
  return dayFrom(payloads, day, infoById);
}

/* ---------- competition ---------- */
function tableFrom(st) {
  const groups = st?.children?.length ? st.children : st?.standings ? [st] : [];
  return groups.map((g) => {
    const entries = g.standings?.entries || [];
    const legend = new Map();
    const rows = entries.map((en, i) => {
      const s = Object.fromEntries((en.stats || []).map((x) => [x.name, x.value ?? n(x.displayValue)]));
      const t = en.team || {};
      if (en.note?.description) legend.set(en.note.description, hex(en.note.color));
      return {
        pos: s.rank || i + 1, team: { id: eid(t.id), name: clean(t.displayName || t.name), short: clean(t.shortDisplayName || t.abbreviation), logo: logoOf(t) },
        p: s.gamesPlayed ?? null, w: s.wins ?? null, d: s.ties ?? null, l: s.losses ?? null, gf: s.pointsFor ?? null, ga: s.pointsAgainst ?? null,
        gd: s.pointDifferential ?? null, pts: s.points ?? null, deduction: s.deductions ? `-${s.deductions}` : null,
        qual: en.note ? { color: hex(en.note.color), label: en.note.description } : null, xg: null, live: false
      };
    });
    const name = (st.children?.length > 1) ? clean(g.name || g.abbreviation) : '';
    return { name, legend: [...legend].map(([label, c]) => ({ label, color: c })), views: rows.length ? { all: rows } : {} };
  }).filter((t) => Object.keys(t.views).length);
}

const weekKey = (iso) => { const d = new Date(iso); const day = (d.getDay() + 6) % 7; d.setDate(d.getDate() - day); d.setHours(0, 0, 0, 0); return d; };
const fmtWeek = (start) => { const end = new Date(start); end.setDate(end.getDate() + 6); const o = { month: 'short', day: 'numeric' }; return `${start.toLocaleDateString('en-US', o)} – ${end.toLocaleDateString('en-US', start.getMonth() === end.getMonth() ? { day: 'numeric' } : o)}`; };

function fixturesFrom(events, slug, name) {
  const all = events.map((e) => eventRow(e, { slug, name })).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  const rounds = [];
  for (const m of all) {
    const w = weekKey(m.kickoff);
    const key = w.toISOString().slice(0, 10);
    m.round = key; m.roundName = fmtWeek(w);
    if (!rounds.includes(key)) rounds.push(key);
  }
  const now = Date.now();
  const nextUp = all.find((m) => m.state === 'live') || all.find((m) => Date.parse(m.kickoff) > now - 3 * 3600e3) || all[all.length - 1];
  return { fixtures: all, rounds, activeRound: nextUp ? nextUp.round : null };
}

function leadersFrom(stats) {
  const titles = { goalsLeaders: 'Top scorer', assistsLeaders: 'Assists' };
  return (stats?.stats || []).filter((s) => titles[s.name]).map((s) => {
    const list = (s.leaders || []).map((x, i) => ({
      rank: i + 1, id: eid(x.athlete?.id), name: clean(x.athlete?.displayName), teamId: eid(x.team?.id ?? x.athlete?.team?.id),
      team: clean(x.team?.displayName || x.athlete?.team?.displayName || ''), value: x.value, ccode: null, photo: img.player(x.athlete?.id),
      apps: n((/M(?:atches)?: ?(\d+)/.exec(x.displayValue || '') || [])[1]), mins: null
    }));
    return { key: s.name, title: titles[s.name], top: list.slice(0, 3), all: list, url: null };
  }).filter((s) => s.top.length);
}

async function seasonEvents(slug, year) {
  // a season spans two calendar years; ESPN's scoreboard takes one year at a time
  const want = `${year}-${String(year + 1).slice(2)}`;
  const [a, b] = await Promise.all([year, year + 1].map((y) => getJson(`${SITE}/${slug}/scoreboard?dates=${y}&limit=1000`).catch(() => null)));
  const events = [...(a?.events || []), ...(b?.events || [])];
  const inSeason = events.filter((e) => !e.season?.slug || e.season.slug.startsWith(want) || String(e.season?.year) === String(year));
  // tournaments with single-year seasons (World Cup 2026) use just that year
  const seen = new Set();
  return (inSeason.length ? inSeason : (a?.events || [])).filter((e) => !seen.has(e.id) && seen.add(e.id));
}

async function league(slug, seasonLabelArg) {
  const info = await leagueInfo(slug);
  const st = await getJson(`${WEB}/v2/sports/soccer/${slug}/standings${seasonLabelArg ? `?season=${yearOf(seasonLabelArg)}` : ''}`).catch(() => null);
  const seasons = (st?.seasons || []).map((s) => seasonLabel(s.year)).filter(Boolean);
  const year = yearOf(seasonLabelArg) || st?.season?.year || st?.children?.[0]?.standings?.season || new Date().getFullYear() - (new Date().getMonth() < 6 ? 1 : 0);
  const [events, stats] = await Promise.all([
    seasonEvents(slug, year).catch(() => []),
    seasonLabelArg ? null : getJson(`${SITE}/${slug}/statistics`).catch(() => null)
  ]);
  const fx = fixturesFrom(events, slug, info.name);
  return {
    id: slug, source: 'espn', name: info.name, short: info.name, country: info.country, type: info.tournament ? 'cup' : 'league', color: null, logo: info.logo,
    season: seasonLabel(year), latestSeason: seasons[0] || seasonLabel(year), seasons: seasons.length ? seasons : [seasonLabel(year)],
    tables: tableFrom(st), ...fx, bracket: null, leaders: { players: leadersFrom(stats), teams: [] },
    honours: [], honoursLazy: seasons.length > 1, tabs: []
  };
}

/** Roll of honour from each past season's final table (fetched on demand). */
async function honours(slug) {
  const st = await getJson(`${WEB}/v2/sports/soccer/${slug}/standings`);
  const years = (st?.seasons || []).map((s) => s.year).filter((y) => y < (st.season?.year ?? 9999)).slice(0, 24);
  const rows = await pool(years, 6, async (y) => {
    const s = await getJson(`${WEB}/v2/sports/soccer/${slug}/standings?season=${y}`);
    const t = tableFrom(s)[0]?.views.all || [];
    if (t.length < 2 || !t[0].p) return null;
    return { season: seasonLabel(y), winner: { id: t[0].team.id, name: t[0].team.name, logo: t[0].team.logo }, runnerUp: { id: t[1].team.id, name: t[1].team.name, logo: t[1].team.logo } };
  });
  return { honours: rows.filter(Boolean) };
}

/* ---------- match ---------- */
const DEPTH = (abbr) => {
  const a = String(abbr || '').toUpperCase();
  if (a === 'G' || a === 'GK') return 0;
  if (/^(CD|CB|RB|LB|D|SW|RWB|LWB|DF)/.test(a)) return 1;
  if (/^(DM|CDM)/.test(a)) return 2;
  if (/^(CM|M|LM|RM|MF)/.test(a)) return 3;
  if (/^(AM|CAM|LW|RW|LAM|RAM)/.test(a)) return 4;
  return 5; // F, CF, ST, LF, RF
};
// wide positions (LB, RW, LM…) sit outside left/right-of-centre ones (CD-L, CM-R…)
const SIDE = (abbr) => { const a = String(abbr || '').toUpperCase(); if (/^L(?!$)/.test(a) && !/-/.test(a)) return -2; if (/^R(?!$)/.test(a) && !/-/.test(a)) return 2; if (/-L$/.test(a)) return -1; if (/-R$/.test(a)) return 1; return 0; };

/** Place a starting XI on the pitch from the formation and each player's position. */
function placeXI(starters, formation) {
  const lines = String(formation || '').split('-').map(Number).filter((x) => x > 0);
  const gk = starters.filter((p) => DEPTH(p.pos) === 0);
  const out = starters.filter((p) => DEPTH(p.pos) !== 0).sort((a, b) => DEPTH(a.pos) - DEPTH(b.pos) || n(a.place) - n(b.place));
  const rows = [gk.length ? gk : out.splice(0, 1)];
  if (lines.reduce((a, b) => a + b, 0) === out.length) { let k = 0; for (const c of lines) { rows.push(out.slice(k, k + c)); k += c; } }
  else { const groups = new Map(); for (const p of out) { const d = DEPTH(p.pos); if (!groups.has(d)) groups.set(d, []); groups.get(d).push(p); } rows.push(...groups.values()); }
  const R = rows.length;
  rows.forEach((row, r) => {
    row.sort((a, b) => SIDE(a.pos) - SIDE(b.pos) || n(a.place) - n(b.place));
    row.forEach((p, i) => { p.x = (i + 1) / (row.length + 1); p.y = R === 1 ? 0.1 : 0.1 + (r / (R - 1)) * 0.76; /* same range FotMob uses */ });
  });
  return starters;
}

const STAT_GROUPS = [
  ['Top stats', [['possessionPct', 'Ball possession', '%'], ['totalShots', 'Total shots'], ['shotsOnTarget', 'Shots on target'], ['wonCorners', 'Corners'], ['offsides', 'Offsides'], ['saves', 'Keeper saves']]],
  ['Passes', [['totalPasses', 'Passes'], ['accuratePasses', 'Accurate passes'], ['passPct', 'Pass accuracy', 'pct'], ['totalCrosses', 'Crosses'], ['accurateCrosses', 'Accurate crosses'], ['totalLongBalls', 'Long balls'], ['accurateLongBalls', 'Accurate long balls']]],
  ['Defence', [['totalTackles', 'Tackles'], ['effectiveTackles', 'Tackles won'], ['interceptions', 'Interceptions'], ['blockedShots', 'Blocked shots'], ['totalClearance', 'Clearances']]],
  ['Discipline', [['foulsCommitted', 'Fouls'], ['yellowCards', 'Yellow cards'], ['redCards', 'Red cards']]]
];
function statsFrom(box, homeRawId) {
  const teams = box?.teams || [];
  const H = teams.find((t) => String(t.team?.id) === homeRawId) || teams[0];
  const A = teams.find((t) => t !== H) || teams[1];
  if (!H || !A) return [];
  const get = (t, k) => (t.statistics || []).find((s) => s.name === k)?.displayValue;
  return STAT_GROUPS.map(([title, keys]) => ({
    title,
    stats: keys.map(([k, label, fmt]) => {
      let h = get(H, k), a = get(A, k);
      if (h == null || a == null) return null;
      let hv = n(h), av = n(a);
      if (fmt === 'pct') { hv = Math.round(hv * 100); av = Math.round(av * 100); h = `${hv}%`; a = `${av}%`; }
      if (fmt === '%') { hv = Math.round(hv); av = Math.round(av); h = `${hv}%`; a = `${av}%`; }
      return { key: k, title: label, home: h, away: a, hv, av };
    }).filter(Boolean)
  })).filter((g) => g.stats.length);
}

const minuteOf = (clock) => {
  const m = /(\d+)'?\s*(?:\+\s*(\d+))?/.exec(String(clock?.displayValue || ''));
  return m ? { minute: Number(m[1]), added: m[2] ? Number(m[2]) : null } : { minute: Math.round((clock?.value || 0) / 60), added: null };
};

function eventsFrom(keyEvents, homeRawId) {
  let hs = 0, as = 0;
  const out = [];
  for (const e of keyEvents || []) {
    const t = e.type?.type || '';
    const home = String(e.team?.id) === homeRawId;
    const { minute, added } = minuteOf(e.clock);
    const p = (i) => (e.participants?.[i]?.athlete ? { id: eid(e.participants[i].athlete.id), name: clean(e.participants[i].athlete.displayName) } : null);
    if (e.shootout) { if (/goal|scored/.test(t)) out.push({ minute, added, home, kind: 'shootout', player: p(0) || { name: '' } }); continue; }
    if (t.startsWith('goal') || /^penalty---scored|own-goal/.test(t)) {
      const own = /own/.test(t) || /own goal/i.test(e.text || '');
      if (home) hs++; else as++;
      out.push({ minute, added, home, kind: 'goal', player: p(0) || { name: '' }, assist: own ? null : p(1), ownGoal: own, penalty: /penalty/.test(t) || /penalty/i.test(e.type?.text || ''), score: [hs, as], xg: null });
    } else if (/penalty---missed|penalty---saved/.test(t)) out.push({ minute, added, home, kind: 'missedPen', player: p(0) || { name: '' } });
    else if (t === 'yellow-card') out.push({ minute, added, home, kind: 'yellow', player: p(0) || { name: '' }, reason: '' });
    else if (t === 'red-card') out.push({ minute, added, home, kind: /second/i.test(e.type?.text || '') ? 'secondYellow' : 'red', player: p(0) || { name: '' }, reason: '' });
    else if (t === 'substitution') out.push({ minute, added, home, kind: 'sub', on: p(0), off: p(1), injury: /injury/i.test(e.text || '') });
    else if (t === 'halftime') out.push({ minute: 45, added: null, home, kind: 'period', label: 'HT', score: [hs, as] });
    else if (/^end-regular-time|^full-time/.test(t)) out.push({ minute: 90, added: null, home, kind: 'period', label: 'FT', score: [hs, as] });
  }
  return out;
}

function lineupFrom(r, events) {
  if (!r) return null;
  const subTimes = new Map();
  for (const e of events) if (e.kind === 'sub') { if (e.on) subTimes.set(e.on.id, { in: e.minute }); if (e.off) subTimes.set(e.off.id, { ...(subTimes.get(e.off.id) || {}), out: e.minute }); }
  const evByPlayer = new Map();
  for (const e of events) {
    const id = e.player?.id; if (!id) continue;
    const tag = e.kind === 'goal' ? (e.ownGoal ? 'ownGoal' : 'goal') : e.kind === 'yellow' ? 'yellowCard' : (e.kind === 'red' || e.kind === 'secondYellow') ? 'redCard' : null;
    if (tag) { if (!evByPlayer.has(id)) evByPlayer.set(id, []); evByPlayer.get(id).push(tag); }
  }
  const person = (x) => {
    const a = x.athlete || {}; const id = eid(a.id);
    return {
      id, name: clean(a.displayName), first: clean(a.firstName), last: clean(a.lastName || a.displayName), number: x.jersey ?? null, ccode: null, age: null,
      rating: null, captain: false, events: evByPlayer.get(id) || [], subIn: subTimes.get(id)?.in ?? null, subOut: subTimes.get(id)?.out ?? null,
      pos: x.position?.abbreviation || '', place: x.formationPlace, x: null, y: null, position: null, photo: img.player(a.id), shots: 0
    };
  };
  const starters = (r.roster || []).filter((x) => x.starter).map(person);
  placeXI(starters, r.formation);
  return {
    id: eid(r.team?.id), name: clean(r.team?.displayName), formation: r.formation || null, rating: null,
    starters, subs: (r.roster || []).filter((x) => !x.starter).map(person), coach: null, unavailable: [], avgAge: null, value: null
  };
}

function match(s) {
  const comp = s.header?.competitions?.[0] || {};
  const lg = s.header?.league || {};
  const st = status(comp.status);
  const comps = comp.competitors || [];
  const H = comps.find((x) => x.homeAway === 'home') || comps[0] || {};
  const A = comps.find((x) => x.homeAway === 'away') || comps[1] || {};
  const home = competitor(H, st.state), away = competitor(A, st.state);
  const homeRaw = raw(home.id);
  const events = eventsFrom(s.keyEvents, homeRaw);
  for (const e of events) if (e.kind === 'red' || e.kind === 'secondYellow') (e.home ? home : away).red++;
  const rosters = s.rosters || [];
  const rH = rosters.find((x) => x.homeAway === 'home'), rA = rosters.find((x) => x.homeAway === 'away');
  const gi = s.gameInfo || {};
  const penalties = home.shootout != null && away.shootout != null ? [home.shootout, away.shootout] : null;
  const form = (s.lastFiveGames || []).length === 2
    ? [rH ? s.lastFiveGames.find((g) => String(g.team?.id) === homeRaw) : s.lastFiveGames[0], s.lastFiveGames.find((g) => String(g.team?.id) !== homeRaw)].map((g) => (g?.events || []).slice(0, 5).map((ev) => ({ r: ev.gameResult, score: ev.score, opp: clean(ev.opponent?.displayName) })))
    : [];
  return {
    id: eid(comp.id || s.header?.id), source: 'espn',
    league: { id: lg.slug, parentId: lg.slug, name: clean(lg.name || lg.abbreviation), round: clean(comp.notes?.[0]?.headline || ''), season: s.header?.season?.year ? seasonLabel(s.header.season.year) : null, logo: (lg.logos || [])[0]?.href || null },
    kickoff: comp.date || null, ...st, ...(penalties ? { label: 'Pen' } : {}),
    home, away, penalties, aggregate: null, events,
    potm: null,
    venue: gi.venue ? { name: clean(gi.venue.fullName), city: clean(gi.venue.address?.city), country: clean(gi.venue.address?.country), capacity: gi.venue.capacity || null, surface: gi.venue.grass === false ? 'artificial' : null } : null,
    referee: gi.officials?.[0] ? { name: clean(gi.officials[0].displayName || gi.officials[0].fullName), country: '' } : null,
    attendance: gi.attendance || null, weather: null, highlights: null,
    stats: statsFrom(s.boxscore, homeRaw),
    lineups: rH && rA && (rH.roster || []).length ? { home: lineupFrom(rH, events), away: lineupFrom(rA, events), confirmed: true } : null,
    shots: [], momentum: [], h2h: null, form,
    commentary: (s.commentary || []).map((c) => ({ minute: clean(c.time?.displayValue), text: clean(c.text) })).filter((c) => c.text).reverse(),
    teamColors: { darkMode: { home: home.color, away: away.color } },
    tableLeagueId: lg.slug || null
  };
}

/* ---------- team ---------- */
const POS_GROUP = (abbr, name) => { const a = `${abbr} ${name}`.toUpperCase(); if (/\bG\b|GOAL/.test(a)) return 'keepers'; if (/\bD\b|DEFEN/.test(a)) return 'defenders'; if (/\bM\b|MIDF/.test(a)) return 'midfielders'; return 'attackers'; };

function squadFrom(roster) {
  const groups = { keepers: [], defenders: [], midfielders: [], attackers: [] };
  for (const a of roster?.athletes || []) {
    const g = POS_GROUP(a.position?.abbreviation, a.position?.name);
    groups[g].push({
      id: eid(a.id), name: clean(a.displayName), number: a.jersey ?? null, ccode: null, country: clean(a.citizenship), flag: a.flag?.href || null,
      age: a.age ?? null, height: a.height ? Math.round(a.height * 2.54) : null, pos: a.position?.abbreviation === 'G' ? 'GK' : clean(a.position?.name || ''), role: '',
      rating: null, goals: null, assists: null, injury: a.injuries?.length ? clean(a.injuries[0].status || a.injuries[0].details?.type || 'Injured') : null,
      value: null, photo: a.headshot?.href || img.player(a.id)
    });
  }
  const coach = (roster?.coach || [])[0];
  const out = [];
  if (coach) out.push({ title: 'coach', members: [{ id: null, name: clean(`${coach.firstName || ''} ${coach.lastName || ''}`), number: null, country: '', age: null, pos: '', role: 'Coach', photo: null }] });
  for (const k of ['keepers', 'defenders', 'midfielders', 'attackers']) if (groups[k].length) out.push({ title: k, members: groups[k] });
  return out;
}

async function scoreRef(ref) {
  const r = await getJson(String(ref).replace('.pvt/', '.com/').replace(/^http:/, 'https:'), { retries: 1, timeout: 12000 });
  return r?.value ?? n(r?.displayValue);
}

async function team(id, resolveScores = true) {
  const t = (await getJson(`${SITE}/all/teams/${raw(id)}`)).team || {};
  const slug = t.defaultLeague?.slug || null;
  const [roster, past, upcoming, st] = await Promise.all([
    slug ? getJson(`${SITE}/${slug}/teams/${raw(id)}/roster`).catch(() => null) : null,
    getJson(`${SITE}/all/teams/${raw(id)}/schedule`).catch(() => null),
    getJson(`${SITE}/all/teams/${raw(id)}/schedule?fixture=true`).catch(() => null),
    slug ? getJson(`${WEB}/v2/sports/soccer/${slug}/standings`).catch(() => null) : null
  ]);
  const evs = [...(past?.events || []), ...(upcoming?.events || [])];
  const seen = new Set();
  let rows = evs.filter((e) => !seen.has(e.id) && seen.add(e.id)).map((e) => ({ e, m: eventRow(e, { slug: e.league?.slug, name: e.league?.name }) }));
  // schedule scores are links; fill finished ones (each saved by the caller's cache)
  if (resolveScores) {
    const need = rows.filter(({ m }) => m.state === 'post' && (m.home.score == null || m.away.score == null)).slice(-24);
    await pool(need, 8, async ({ e, m }) => {
      const cs = e.competitions?.[0]?.competitors || [];
      for (const c of cs) {
        if (!c.score?.$ref) continue;
        const v = await scoreRef(c.score.$ref).catch(() => null);
        const side = String(c.id ?? c.team?.id) === raw(m.home.id) ? m.home : m.away;
        side.score = v;
      }
    });
  }
  const fixtures = rows.map(({ m }) => ({ ...m, league: m.leagueName, result: m.state === 'post' && m.home.score != null ? Math.sign(((m.home.id === eid(t.id)) ? 1 : -1) * (m.home.score - m.away.score)) : null }))
    .sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  const form = fixtures.filter((f) => f.state === 'post' && f.home.score != null && f.leagueId !== 'club.friendly').slice(-5).map((f) => ({ r: f.result > 0 ? 'W' : f.result < 0 ? 'L' : 'D', score: `${f.home.score}-${f.away.score}` }));
  const info = slug ? await leagueInfo(slug) : null;
  return {
    id: eid(t.id), source: 'espn', name: clean(t.displayName), short: clean(t.shortDisplayName || t.displayName), country: '', national: !slug || !/\./.test(t.slug || 'x.'),
    logo: logoOf(t), color: color(t.color), colors: null,
    primaryLeague: slug ? { id: slug, name: info?.name || clean(t.defaultLeague?.name) } : null,
    season: null, venue: null, standingSummary: clean(t.standingSummary),
    tables: tableFrom(st), form, next: fixtures.find((f) => f.state === 'pre' || f.state === 'live') || null, fixtures,
    squad: squadFrom(roster), top: { rating: [], goals: [], assists: [] }, trophies: [], ranks: [], divisions: [], coaches: [], seasons: []
  };
}

/* ---------- player ---------- */
async function player(id) {
  const [a, ov, stats, log] = await Promise.all([
    getJson(`${WEB}/common/v3/sports/soccer/athletes/${raw(id)}`),
    getJson(`${WEB}/common/v3/sports/soccer/athletes/${raw(id)}/overview`).catch(() => null),
    getJson(`${WEB}/common/v3/sports/soccer/athletes/${raw(id)}/stats`).catch(() => null),
    getJson(`${WEB}/common/v3/sports/soccer/athletes/${raw(id)}/gamelog`).catch(() => null)
  ]);
  return playerFrom(a, ov, stats, log);
}

function playerFrom(a, ov, stats, log) {
  const p = a?.athlete || {};
  const t = p.team || {};
  const cat = stats?.categories?.[0] || {};
  const names = (cat.names || []).map((x) => String(x).toUpperCase());
  const ALIAS = { starts: ['STARTS', 'STRT'], subIns: ['SUBINS', 'SUB', 'SUBIN'], appearances: ['APPEARANCES', 'APP'], totalGoals: ['TOTALGOALS', 'G'], goalAssists: ['GOALASSISTS', 'A'] };
  const idx = (k) => { for (const a of ALIAS[k] || [k.toUpperCase()]) { const i = names.indexOf(a); if (i >= 0) return i; } return -1; };
  const val = (row, k) => (idx(k) >= 0 ? n(row.stats?.[idx(k)]) : null);
  const teams = stats?.teams || {};
  const leagues = stats?.leagues || {};
  const seasonsBy = new Map();
  for (const row of cat.statistics || []) {
    const y = row.season?.year; const tm = teams[row.teamSlug] || {}; const lg = leagues[row.leagueSlug] || {};
    const nat = !String(row.teamSlug || '').includes('.');
    const key = `${nat ? 'n' : 'c'}:${y}:${row.teamId}`;
    if (!seasonsBy.has(key)) seasonsBy.set(key, { nat, season: seasonLabel(y), year: y, teamId: eid(row.teamId), team: clean(tm.displayName || tm.name || row.teamSlug), logo: img.team(row.teamId), apps: 0, goals: 0, assists: 0, rating: null, loan: false, comps: [] });
    const s = seasonsBy.get(key);
    const apps = (val(row, 'starts') || 0) + (val(row, 'subIns') || 0) || val(row, 'appearances') || 0;
    const g = val(row, 'totalGoals') || 0, as = val(row, 'goalAssists') || 0;
    s.apps += apps; s.goals += g; s.assists += as;
    s.comps.push({ leagueId: row.leagueSlug, league: clean(lg.displayName || lg.name || row.leagueSlug), apps, goals: g, assists: as, rating: null, friendly: /friendly/.test(row.leagueSlug || '') });
  }
  const all = [...seasonsBy.values()].sort((x, y) => (y.year || 0) - (x.year || 0));
  const section = (nat) => ({ clubs: [], seasons: all.filter((s) => s.nat === nat) });
  const sum = p.statsSummary || {};
  const events = log?.events || {};
  const order = (log?.seasonTypes || []).flatMap((st) => (st.categories || []).flatMap((c) => (c.events || []).map((e) => ({ ...e, league: st.displayName }))));
  const glNames = log?.names || [];
  const recent = order.slice(0, 12).map((row) => {
    const e = events[row.eventId] || {};
    const home = String(e.homeTeamId) === String(e.team?.id);
    const gv = (k) => { const i = glNames.indexOf(k); return i >= 0 ? n(row.stats?.[i - (glNames.length - row.stats.length)]) : null; };
    return {
      id: eid(row.eventId), kickoff: e.gameDate, league: clean(e.leagueShortName || e.leagueName || row.league), leagueId: null,
      team: '', teamId: eid(e.team?.id), opp: clean(e.opponent?.displayName), oppId: eid(e.opponent?.id), oppLogo: e.opponent?.logo || null, home,
      hs: n(e.homeTeamScore), as: n(e.awayTeamScore), mins: null, goals: gv('totalGoals'), assists: gv('goalAssists'), yc: gv('yellowCards'), rc: gv('redCards'),
      rating: null, potm: false, bench: false, result: e.gameResult || null
    };
  });
  const height = p.displayHeight ? (() => { const m = /(\d+)' ?(\d+)/.exec(p.displayHeight); return m ? `${Math.round((Number(m[1]) * 12 + Number(m[2])) * 2.54)} cm` : p.displayHeight; })() : null;
  const born = p.displayDOB ? (() => { const [d, m, y] = p.displayDOB.split('/').map(Number); return y ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T12:00:00` : null; })() : null; // local noon: no day shift in any time zone
  return {
    id: eid(p.id), source: 'espn', name: clean(p.displayName), photo: p.headshot?.href || img.player(p.id), isCoach: false, birthDate: born,
    team: t.id ? { id: eid(t.id), name: clean(t.displayName || t.name), loan: false, color: color(t.color), logo: logoOf(t) } : null,
    position: clean(p.position?.displayName || p.position?.name), positions: [], height, shirt: p.jersey ?? null, age: p.age ?? null, foot: null,
    country: clean(p.citizenship), ccode: p.citizenshipCountry?.abbreviation || null, flag: p.flag?.href || null, value: null, contractEnd: null,
    injury: (p.injuries || []).length ? clean(p.injuries[0].status || 'Injured') : null,
    season: (sum.statistics || []).length ? { league: clean(sum.displayName).replace(/ Stats$/, ''), leagueId: a?.league?.slug || null, season: null, stats: sum.statistics.map((s) => ({ title: clean(s.displayName).replace('Starts-Substitute Appearances', 'Starts (sub)'), value: s.displayValue })) } : null,
    career: { senior: section(false), national: section(true), youth: { clubs: [], seasons: [] }, coach: { clubs: [], seasons: [] } },
    trophies: [], recent, traits: null, marketValues: [], statSeasons: [], deep: null
  };
}

/* ---------- search ---------- */
async function search(q) {
  const [pl, tm] = await Promise.all(['player', 'team'].map((type) => getJson(`${WEB}/common/v3/search?query=${encodeURIComponent(q)}&limit=12&type=${type}`).catch(() => ({ items: [] }))));
  const soccer = (x) => (x.sport || 'soccer') === 'soccer';
  const cat = await catalog().catch(() => ({ leagues: [] }));
  const ql = q.toLowerCase();
  return {
    players: (pl.items || []).filter(soccer).filter((x) => x.league !== 'club.friendly' || x.isActive).map((x) => ({ id: eid(x.id), name: clean(x.displayName), team: clean((x.teamRelationships || [])[0]?.displayName || '').replace(/\s*\(.*\)$/, ''), coach: false, photo: img.player(x.id) })),
    teams: (tm.items || []).filter(soccer).map((x) => ({ id: eid(x.id), name: clean(x.displayName), country: countryOf(x.league || ''), logo: img.team(x.id) })),
    leagues: cat.leagues.filter((l) => `${l.name} ${l.fullName} ${l.country}`.toLowerCase().includes(ql)).slice(0, 6).map((l) => ({ id: l.id, name: l.name, country: l.country, logo: l.logo }))
  };
}

module.exports = {
  isEspn, isEspnId, isSlug, eid, raw, img, FOTMOB_TO_ESPN, ESPN_TO_FOTMOB, POPULAR,
  status, eventRow, catalogFrom, catalog, dayFrom, matchDay, scoreboardDay, tableFrom, fixturesFrom, leadersFrom, league, honours,
  match, placeXI, statsFrom, eventsFrom, team, squadFrom, player, playerFrom, search, countryOf, seasonLabel, yearOf
};
