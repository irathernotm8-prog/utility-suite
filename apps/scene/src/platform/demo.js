// A pretend computer for development on Linux and for the end-to-end test (SCENE_DEMO=1).
// Two displays, a dozen apps and their windows; launching, placing, hiding and quitting all change this state.
'use strict';

const DISPLAYS = [
  { id: 1, label: 'Built-in Retina Display', bounds: { x: 0, y: 0, width: 1512, height: 982 }, workArea: { x: 0, y: 33, width: 1512, height: 949 }, scaleFactor: 2, internal: true, primary: true },
  { id: 2, label: 'LG UltraFine', bounds: { x: 1512, y: -458, width: 2560, height: 1440 }, workArea: { x: 1512, y: -433, width: 2560, height: 1415 }, scaleFactor: 1, internal: false, primary: false }
];
const APPS = [
  { name: 'Google Chrome', bundleId: 'com.google.Chrome', path: '/Applications/Google Chrome.app' },
  { name: 'Slack', bundleId: 'com.tinyspeck.slackmacgap', path: '/Applications/Slack.app' },
  { name: 'Visual Studio Code', bundleId: 'com.microsoft.VSCode', path: '/Applications/Visual Studio Code.app' },
  { name: 'Spotify', bundleId: 'com.spotify.client', path: '/Applications/Spotify.app' },
  { name: 'Steam', bundleId: 'com.valvesoftware.steam', path: '/Applications/Steam.app' },
  { name: 'Discord', bundleId: 'com.hnc.Discord', path: '/Applications/Discord.app' },
  { name: 'Touchline', bundleId: 'com.bilal.touchline', path: '/Applications/Touchline.app' },
  { name: 'Docket', bundleId: 'com.bilal.docket', path: '/Applications/Docket.app' },
  { name: 'Datum', bundleId: 'com.bilal.datum', path: '/Applications/Datum.app' },
  { name: 'Lumen', bundleId: 'com.bilal.lumen', path: '/Applications/Lumen.app' },
  { name: 'Relay', bundleId: 'com.bilal.relay', path: '/Applications/Relay.app' },
  { name: 'Messages', bundleId: 'com.apple.MobileSMS', path: '/System/Applications/Messages.app' },
  { name: 'Notes', bundleId: 'com.apple.Notes', path: '/System/Applications/Notes.app' },
  { name: 'Finder', bundleId: 'com.apple.finder', path: '/System/Library/CoreServices/Finder.app' },
  { name: 'Adobe Photoshop 2025', bundleId: 'com.adobe.Photoshop', path: '/Applications/Adobe Photoshop 2025/Adobe Photoshop 2025.app' },
  { name: 'CapCut', bundleId: 'com.lemon.lvoverseas', path: '/Applications/CapCut.app' },
  { name: 'Safari', bundleId: 'com.apple.Safari', path: '/Applications/Safari.app' },
  { name: 'Mail', bundleId: 'com.apple.mail', path: '/System/Applications/Mail.app' },
  { name: 'Calendar', bundleId: 'com.apple.iCal', path: '/System/Applications/Calendar.app' },
  { name: 'Microsoft Outlook', bundleId: 'com.microsoft.Outlook', path: '/Applications/Microsoft Outlook.app' },
  { name: 'Microsoft Teams', bundleId: 'com.microsoft.teams2', path: '/Applications/Microsoft Teams.app' }
];
// Desktops: the built-in display has two, the LG has one plus a Split View (Outlook + Teams), like a real Mac.
let nextSpace = 300, nextWid = 1000;
const SP = { 1: [{ id: 101, kind: 'desktop' }, { id: 102, kind: 'desktop' }], 2: [{ id: 201, kind: 'desktop' }, { id: 202, kind: 'full' }] };
const CUR = { 1: 101, 2: 201 };
const dispAt = (x) => (x >= 1512 ? '2' : '1');
const find = (n) => APPS.find((a) => a.name === n);
let nextPid = 500; const pidOf = new Map();
const pid = (a) => { if (!pidOf.has(a.name)) pidOf.set(a.name, nextPid++); return pidOf.get(a.name); };
let wins = [];
const W = (name, title, x, y, w, h, state = 'normal', front = false, sp = null) => { const a = find(name); const disp = dispAt(x); const win = { id: 'w' + Math.random().toString(36).slice(2, 8), wid: nextWid++, pid: pid(a), index: 0, app: { ...a, pid: pid(a) }, title, bounds: { x, y, width: w, height: h }, state, disp, sp: sp || CUR[disp] }; wins[front ? 'unshift' : 'push'](win); return win; };
W('Google Chrome', 'Inbox (3) - bilal@lytefiber.com - Gmail - Google Chrome', 1512, -433, 1280, 1415);
W('Google Chrome', 'Lyte Fiber — GA4 Reports - Google Chrome', 2792, -433, 1280, 1415);
W('Slack', 'Slack — Lyte Fiber', 40, 70, 980, 860);
W('Visual Studio Code', 'main.js — scene', 300, 90, 1180, 860);
W('Spotify', 'Spotify Premium', 160, 160, 1000, 700, 'minimized');
W('Finder', 'Downloads', 120, 120, 900, 560);
W('Notes', 'Notes', 260, 120, 820, 600);
W('Docket', 'Docket — Standup notes', 220, 110, 1000, 700, 'normal', false, 102);
W('Microsoft Outlook', 'Inbox - Outlook', 1512, -458, 1274, 1440, 'fullscreen', false, 202);
W('Microsoft Teams', 'Chat | Microsoft Teams', 2798, -458, 1274, 1440, 'fullscreen', false, 202);
let front = 'Slack';
let volume = { volume: 45, muted: false }; let appearance = 'dark';
const log = [];

const isAway = (w) => w.state !== 'minimized' && CUR[w.disp] !== w.sp;
function reindex() { const n = {}; for (const w of wins) { if (isAway(w)) { w.index = null; continue; } n[w.pid] = n[w.pid] || 0; w.index = n[w.pid]++; } }
function spaceTable() {
  return Object.keys(SP).map((d) => {
    let n = 0, last = 0;
    const spaces = SP[d].map((s, order) => { if (s.kind === 'desktop') { n++; last = n; } const tiles = s.kind === 'full' ? wins.filter((w) => w.sp === s.id).length : 0; return { id: s.id, kind: s.kind, n: s.kind === 'desktop' ? n : null, after: s.kind === 'full' ? last : null, order, tiles }; });
    return { display: d, current: CUR[d], shared: false, spaces };
  });
}
async function snapshot() {
  reindex();
  const table = spaceTable();
  const info = (w) => { const e = table.find((x) => x.display === w.disp); const s = e && e.spaces.find((x) => x.id === w.sp); return s ? { id: s.id, display: w.disp, n: s.n, full: s.kind === 'full', after: s.after, order: s.order, current: CUR[w.disp] === s.id, tiles: s.tiles } : null; };
  const windows = wins.map((w) => {
    const sp = info(w); const away = isAway(w);
    const o = { ...w, bounds: { ...w.bounds }, focused: w.app.name === front && w.index === 0, space: sp, away };
    if (sp && sp.full && sp.tiles >= 2) o.tile = { space: sp.id, count: sp.tiles };
    delete o.disp; delete o.sp; delete o.from;
    return o;
  });
  const apps = []; for (const w of windows) if (!apps.some((a) => a.name === w.app.name)) apps.push(w.app);
  return { windows, apps, spaces: table };
}
const D = (d) => DISPLAYS.find((x) => String(x.id) === String(d));
function dropEmptyFull() { for (const d of Object.keys(SP)) SP[d] = SP[d].filter((s) => s.kind !== 'full' || wins.some((w) => w.sp === s.id)); }
function newFull(d) { const i = SP[d].findIndex((s) => s.id === CUR[d]); const s = { id: nextSpace++, kind: 'full' }; SP[d].splice(i + 1, 0, s); return s.id; }
async function runningApps() { return (await snapshot()).apps; }
async function listApps() { return APPS.filter((a) => a.name !== 'Finder').map((a) => ({ ...a })); }
async function launch(app, { open = [] } = {}) {
  log.push(['launch', app.name, open]);
  const a = APPS.find((x) => x.name === app.name || x.bundleId === app.bundleId) || { ...app };
  const has = wins.some((w) => w.app.name === a.name);
  setTimeout(() => {
    if (!has || open.length) {
      const title = open.length ? `${String(open[0]).replace(/^https?:\/\/(www\.)?/, '').split('/')[0]} - ${a.name}` : a.name;
      W(a.name, title, 200 + Math.random() * 200, 140, 900, 640, 'normal', true);
    }
    front = a.name;
  }, 450);
  return { ok: true };
}
async function place(ops) {
  return ops.map((o) => {
    const w = wins.find((x) => x.id === o.win.id); if (!w) return { ok: false, error: 'window closed' };
    if (isAway(w)) return { ok: false, error: 'window not found' };   // like macOS: only windows on screen can be moved
    const inFull = (SP[w.disp].find((s) => s.id === w.sp) || {}).kind === 'full';
    if (o.state === 'fullscreen') {
      if (!inFull) { w.from = w.sp; w.sp = newFull(w.disp); CUR[w.disp] = w.sp; }
      const b = D(w.disp).bounds; w.bounds = { ...b, width: b.width, height: b.height }; w.state = 'fullscreen';
      return { ok: true };
    }
    if (inFull) { const back = SP[w.disp].find((s) => s.id === w.from) ? w.from : SP[w.disp].find((s) => s.kind === 'desktop').id; w.sp = back; CUR[w.disp] = back; dropEmptyFull(); }
    w.state = o.state === 'maximized' ? 'maximized' : o.state || 'normal';
    if (o.state !== 'minimized') { w.bounds = { x: Math.round(o.rect.x), y: Math.round(o.rect.y), width: Math.round(o.rect.width), height: Math.round(o.rect.height) }; const nd = dispAt(w.bounds.x); if (nd !== w.disp) { w.disp = nd; w.sp = CUR[nd]; } }
    return { ok: true };
  });
}
async function quit(apps) { log.push(['quit', apps.map((a) => a.name)]); wins = wins.filter((w) => !apps.some((a) => a.name === w.app.name)); return { ok: true }; }
async function hide(apps) { log.push(['hide', apps.map((a) => a.name)]); for (const w of wins) if (apps.some((a) => a.name === w.app.name)) w.state = 'minimized'; return { ok: true }; }
async function addDesktops(d, n) { const i = SP[d].map((s) => s.kind).lastIndexOf('desktop'); for (let k = 0; k < n; k++) SP[d].splice(i + 1 + k, 0, { id: nextSpace++, kind: 'desktop' }); log.push(['add-desktops', d, n]); return { ok: true, pressed: n }; }
async function switchDesktop(d, id) { if (!SP[d] || !SP[d].some((s) => s.id === id)) return { ok: false }; CUR[d] = id; log.push(['switch', d, id]); return { ok: true }; }
async function moveToSpace(win, id, d) { const w = wins.find((x) => x.wid === win.wid); if (!w) return { ok: false, error: 'gone' }; w.sp = id; w.disp = String(d); log.push(['move', w.app.name, id]); return { ok: true, how: 'demo' }; }
async function splitView(l, r, d) {
  const a = wins.find((x) => x.wid === l.wid), b = wins.find((x) => x.wid === r.wid);
  if (!a || !b || isAway(a) || isAway(b)) return { ok: false, error: 'not on screen' };
  const id = newFull(String(d)); const bd = D(d).bounds; const half = Math.round(bd.width / 2);
  for (const [w, i] of [[a, 0], [b, 1]]) { w.from = w.sp; w.sp = id; w.disp = String(d); w.state = 'fullscreen'; w.bounds = { x: bd.x + i * half, y: bd.y, width: half, height: bd.height }; }
  CUR[d] = id; log.push(['split', a.app.name, b.app.name]); return { ok: true };
}
async function focus(app) { front = app.name; const mine = wins.filter((w) => w.app.name === app.name); wins = [...mine, ...wins.filter((w) => w.app.name !== app.name)]; return { ok: true }; }
module.exports = {
  name: 'demo', DISPLAYS, snapshot, runningApps, listApps, launch, place, quit, hide, focus,
  getVolume: async () => ({ ...volume }), setVolume: async (v) => { volume.volume = v; return { ok: true }; }, setMute: async (m) => { volume.muted = m; return { ok: true }; },
  getAppearance: async () => appearance, setAppearance: async (m) => { appearance = m; return { ok: true }; },
  setWallpaper: async (p) => { log.push(['wallpaper', p]); return { ok: true }; },
  listShortcuts: async () => ['Do Not Disturb On', 'Focus: Work', 'Focus: Gaming', 'Lights: Movie'],
  runShortcut: async (n) => { log.push(['shortcut', n]); return { ok: true }; },
  runCommand: async (c) => { log.push(['command', c]); return { ok: true, stdout: '' }; },
  addDesktops, switchDesktop, moveToSpace, splitView, spaces: async () => spaceTable(),
  supports: { fullscreen: true, shortcuts: true, wallpaper: true, appearance: true, volume: true, hide: true, spaces: true, split: true },
  log, _state: () => ({ SP, CUR, wins })
};
