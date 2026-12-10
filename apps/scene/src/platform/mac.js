// macOS: windows are read and moved through System Events (Accessibility), apps are found by scanning the
// Applications folders, everything else is `open`, `osascript`, `shortcuts` and `ps`. No native modules.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { run, pool } = require('./run');
const { displayForRect } = require('../core/plan');

const jxa = (src, args = [], timeout = 20000) => run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', src, ...args], { timeout });
const as = (src, args = [], timeout = 15000) => run('/usr/bin/osascript', ['-e', src, ...args], { timeout });
const asLines = (lines, args = [], timeout = 15000) => run('/usr/bin/osascript', [...lines.flatMap((l) => ['-e', l]), ...args], { timeout });

// One pass over every regular app: its windows, with titles, frames and minimised / full-screen state.
// Bulk property reads (W.name(), W.position() ...) send one Apple Event per property instead of one per window.
const LIST_JXA = `
function run(argv) {
  var se = Application('System Events');
  var procs = se.applicationProcesses.whose({ backgroundOnly: false });
  var pids = procs.unixId(), names = procs.name(), bids = procs.bundleIdentifier(), fronts = procs.frontmost(), vis = procs.visible();
  var out = [];
  for (var i = 0; i < pids.length; i++) {
    var item = { pid: pids[i], name: names[i], bundleId: bids[i], frontmost: fronts[i], visible: vis[i], windows: [] };
    try {
      var p = se.applicationProcesses.whose({ unixId: pids[i] })[0];
      var W = p.windows;
      var wn = W.name();
      if (wn.length) {
        var pos = W.position(), sz = W.size(), sr = [];
        try { sr = W.subrole(); } catch (e) {}
        for (var j = 0; j < wn.length; j++) {
          var mini = false, full = false;
          try { mini = W[j].attributes.byName('AXMinimized').value(); } catch (e) {}
          try { full = W[j].attributes.byName('AXFullScreen').value(); } catch (e) {}
          item.windows.push({ index: j, title: wn[j] || '', x: pos[j] ? pos[j][0] : 0, y: pos[j] ? pos[j][1] : 0, w: sz[j] ? sz[j][0] : 0, h: sz[j] ? sz[j][1] : 0, subrole: sr[j] || '', minimized: !!mini, fullscreen: !!full });
        }
      }
    } catch (e) { item.error = String(e); }
    out.push(item);
  }
  return JSON.stringify(out);
}`;

// Move, resize, minimise or full-screen a batch of windows. Each op names the process (pid) and the window by its
// index at listing time, double-checked against the title; if the title moved, it looks the title up instead.
const PLACE_JXA = `
function run(argv) {
  var ops = JSON.parse(argv[0]); var se = Application('System Events'); var res = [];
  for (var i = 0; i < ops.length; i++) {
    var o = ops[i];
    try {
      var p = se.applicationProcesses.whose({ unixId: o.pid })[0];
      try { if (!p.visible()) { p.visible = true; delay(0.15); } } catch (e) {}
      var W = p.windows; var names = W.name(); var k = -1;
      if (o.index != null && o.index < names.length && names[o.index] === o.title) k = o.index;
      if (k < 0 && o.title) k = names.indexOf(o.title);
      if (k < 0 && o.index != null && o.index < names.length) k = o.index;
      if (k < 0) { res.push({ ok: false, error: 'window not found' }); continue; }
      var w = W[k]; var full = false, mini = false;
      try { full = w.attributes.byName('AXFullScreen').value(); } catch (e) {}
      try { mini = w.attributes.byName('AXMinimized').value(); } catch (e) {}
      if (o.state === 'minimized') { if (!mini) w.attributes.byName('AXMinimized').value = true; res.push({ ok: true }); continue; }
      if (mini) { w.attributes.byName('AXMinimized').value = false; delay(0.4); }
      if (full && o.state !== 'fullscreen') { w.attributes.byName('AXFullScreen').value = false; delay(1.1); }
      if (!(full && o.state === 'fullscreen')) {
        w.position = [o.x, o.y]; w.size = [o.w, o.h]; w.position = [o.x, o.y];
        if (o.state === 'fullscreen') { delay(0.25); w.attributes.byName('AXFullScreen').value = true; delay(0.6); }
      }
      res.push({ ok: true });
    } catch (e) { res.push({ ok: false, error: String(e) }); }
  }
  return JSON.stringify(res);
}`;

const HIDE_JXA = `
function run(argv) {
  var pids = JSON.parse(argv[0]); var se = Application('System Events'); var n = 0;
  for (var i = 0; i < pids.length; i++) { try { se.applicationProcesses.whose({ unixId: pids[i] })[0].visible = false; n++; } catch (e) {} }
  return String(n);
}`;

// Desktops (Spaces) and every window on them. macOS has no public API for Spaces, so this uses the private
// CGS calls WindowServer answers for any app (no permission needed): the desktops and full-screen spaces of each
// display in Mission Control order, Split View tiles, and which space each window is on. Checked on macOS 27.2.
const SPACES_JXA = `
ObjC.import('CoreGraphics'); ObjC.import('Foundation');
function run(argv) {
  var ids = JSON.parse(argv[0] || '[]');
  var out = { ok: true, displays: [], windows: [], uuids: {} }; var cid = 0;
  try {
    ObjC.bindFunction('CGSMainConnectionID', ['int', []]);
    ObjC.bindFunction('CGSCopyManagedDisplaySpaces', ['id', ['int']]);
    ObjC.bindFunction('CGSCopySpacesForWindows', ['id', ['int', 'int', 'id']]);
    cid = $.CGSMainConnectionID();
    var raw = ObjC.deepUnwrap($.CGSCopyManagedDisplaySpaces(cid)) || [];
    out.displays = raw.map(function (d) {
      var cur = d['Current Space'] || {};
      return { uuid: d['Display Identifier'], current: cur.ManagedSpaceID || cur.id64 || 0, spaces: (d.Spaces || []).map(function (s) {
        var t = s.TileLayoutManager;
        return { id: s.ManagedSpaceID || s.id64, type: s.type, uuid: s.uuid || '', tiles: t ? (t.TileSpaces || []).map(function (x) { var r = x.TileRect || {}; return { wid: x.TileWindowID, pid: x.pid, x: r.X, y: r.Y, w: r.Width, h: r.Height }; }) : [] };
      }) };
    });
  } catch (e) { out.ok = false; out.error = String(e); }
  try {
    ObjC.bindFunction('CGDisplayCreateUUIDFromDisplayID', ['void *', ['unsigned int']]);
    ObjC.bindFunction('CFUUIDCreateString', ['id', ['void *', 'void *']]);
    for (var i = 0; i < ids.length; i++) { var u = $.CGDisplayCreateUUIDFromDisplayID(Number(ids[i])); if (u) out.uuids[ids[i]] = ObjC.unwrap($.CFUUIDCreateString(null, u)); }
  } catch (e) { out.uuidError = String(e); }
  var list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(16, 0))) || [];
  for (var j = 0; j < list.length; j++) {
    var w = list[j]; if (w.kCGWindowLayer !== 0) continue;
    var b = w.kCGWindowBounds || {}; if (!(b.Width >= 120 && b.Height >= 80)) continue;
    var sp = []; if (cid) { try { sp = ObjC.deepUnwrap($.CGSCopySpacesForWindows(cid, 7, $([w.kCGWindowNumber]))) || []; } catch (e) {} }
    out.windows.push({ wid: w.kCGWindowNumber, pid: w.kCGWindowOwnerPID, name: w.kCGWindowName || '', x: b.X, y: b.Y, w: b.Width, h: b.Height, on: !!w.kCGWindowIsOnscreen, alpha: w.kCGWindowAlpha, spaces: sp });
  }
  return JSON.stringify(out);
}`;

// Synthetic input for the few things macOS only does by hand: switching desktops (Control-arrow), picking the
// Split View partner, dragging in Mission Control. Needs the same Accessibility permission as moving windows.
const EVENTS_JXA = `
ObjC.import('CoreGraphics'); ObjC.import('Foundation');
function run(argv) {
  var ops = JSON.parse(argv[0]); var flags = { control: 262144, option: 524288, command: 1048576, shift: 131072 };
  function post(e) { $.CGEventPost(0, e); }
  function mouse(type, x, y) { post($.CGEventCreateMouseEvent(null, type, { x: x, y: y }, 0)); }
  for (var i = 0; i < ops.length; i++) {
    var o = ops[i];
    if (o.t === 'delay') delay(o.s);
    else if (o.t === 'warp') { $.CGWarpMouseCursorPosition({ x: o.x, y: o.y }); mouse(5, o.x, o.y); }
    else if (o.t === 'click') { mouse(5, o.x, o.y); delay(0.05); mouse(1, o.x, o.y); delay(0.06); mouse(2, o.x, o.y); }
    else if (o.t === 'drag') {
      mouse(5, o.x, o.y); delay(0.1); mouse(1, o.x, o.y); delay(0.25);
      for (var k = 1; k <= 12; k++) { mouse(6, o.x + (o.x2 - o.x) * k / 12, o.y + (o.y2 - o.y) * k / 12); delay(0.03); }
      delay(0.25); mouse(2, o.x2, o.y2);
    } else if (o.t === 'key') {
      var f = 0; (o.mods || []).forEach(function (m) { f |= flags[m] || 0; });
      var d = $.CGEventCreateKeyboardEvent(null, o.code, true); if (f) $.CGEventSetFlags(d, f); post(d);
      var u = $.CGEventCreateKeyboardEvent(null, o.code, false); if (f) $.CGEventSetFlags(u, f); post(u);
    }
  }
  return 'ok';
}`;

// Mission Control, read through the Dock's accessibility tree: the desktops bar ("Desktop 2", the add-desktop
// button) and the window thumbnails. mode 'add' presses add-desktop n times on the display at (x, y, w, h).
const MISSION_JXA = `
ObjC.import('Foundation'); ObjC.import('ApplicationServices'); ObjC.import('AppKit');
function run(argv) {
  var a = JSON.parse(argv[0]); var out = { items: [] };
  var pid = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('com.apple.dock').objectAtIndex(0).processIdentifier;
  var app = $.AXUIElementCreateApplication(pid);
  function attr(e, n) { var v = Ref(); return $.AXUIElementCopyAttributeValue(e, $(n), v) === 0 ? v[0] : null; }
  function s(x) { if (!x) return ''; try { var u = ObjC.unwrap(ObjC.castRefToObject(x)); return typeof u === 'string' ? u : ''; } catch (e) { return ''; } }
  function d(x) { if (!x) return ''; try { return ObjC.unwrap(ObjC.castRefToObject($.CFCopyDescription(x))); } catch (e) { return ''; } }
  function geom(e) { var p = d(attr(e, 'AXPosition')), z = d(attr(e, 'AXSize')); var m = p.match(/x:([-\\d.]+) y:([-\\d.]+)/), n = z.match(/w:([-\\d.]+) h:([-\\d.]+)/); return m && n ? [+m[1], +m[2], +n[1], +n[2]] : null; }
  var els = [];
  function walk(e, depth) {
    if (depth > 10 || els.length > 600) return;
    var role = s(attr(e, 'AXRole'));
    if (role !== 'AXDockItem') els.push({ e: e, role: role, title: s(attr(e, 'AXTitle')), desc: s(attr(e, 'AXDescription')), g: geom(e) });
    var k = attr(e, 'AXChildren'); if (!k) return; var arr = ObjC.castRefToObject(k);
    for (var i = 0; i < arr.count; i++) walk(arr.objectAtIndex(i), depth + 1);
  }
  walk(app, 0);
  var inside = function (g) { return g && g[0] + g[2] / 2 >= a.x && g[0] + g[2] / 2 <= a.x + a.w && g[1] + g[3] / 2 >= a.y && g[1] + g[3] / 2 <= a.y + a.h; };
  if (a.mode === 'add') {
    var btns = els.filter(function (x) { return /add desktop/i.test(x.desc + ' ' + x.title) && (inside(x.g) || a.shared); });
    out.found = btns.length; out.pressed = 0;
    if (btns.length) for (var n = 0; n < a.n; n++) { if ($.AXUIElementPerformAction(btns[0].e, $('AXPress')) === 0) out.pressed++; delay(0.7); }
  }
  out.items = els.filter(function (x) { return x.g && (x.title || x.desc); }).map(function (x) { return [x.role, x.title, x.desc, x.g]; });
  return JSON.stringify(out);
}`;

// Split View: put the left window into "Full Screen Tile > Left of Screen", then pick the right window from the
// chooser macOS shows on the other half. Other apps are hidden for that moment so the chooser only shows the partner;
// they come back afterwards. Scene checks the result through SPACES_JXA and backs out with Escape if it didn't join.
const SPLIT_JXA = `
ObjC.import('CoreGraphics');
function run(argv) {
  var a = JSON.parse(argv[0]); var se = Application('System Events'); var out = { hidden: [], menu: false };
  var procs = se.applicationProcesses.whose({ backgroundOnly: false });
  var pids = procs.unixId(), vis = procs.visible();
  for (var i = 0; i < pids.length; i++) {
    if (!vis[i] || a.keep.indexOf(pids[i]) >= 0) continue;
    try { se.applicationProcesses.whose({ unixId: pids[i] })[0].visible = false; out.hidden.push(pids[i]); } catch (e) {}
  }
  delay(0.4);
  var p = se.applicationProcesses.whose({ unixId: a.left })[0];
  try { p.frontmost = true; } catch (e) {} delay(0.5);
  var win = p.menuBars[0].menuBarItems.byName('Window').menus[0];
  try { win.menuItems.byName('Full Screen Tile').menus[0].menuItems.byName('Left of Screen').click(); out.menu = true; } catch (e) {
    try { win.menuItems.byName('Tile Window to Left of Screen').click(); out.menu = true; } catch (e2) { out.error = String(e2); }
  }
  if (out.menu) {
    delay(1.4);
    function mouse(type) { $.CGEventPost(0, $.CGEventCreateMouseEvent(null, type, { x: a.x, y: a.y }, 0)); }
    mouse(5); delay(0.1); mouse(1); delay(0.06); mouse(2);
    delay(1.8);
  }
  return JSON.stringify(out);
}`;
const UNHIDE_JXA = `
function run(argv) {
  var pids = JSON.parse(argv[0]); var se = Application('System Events');
  for (var i = 0; i < pids.length; i++) { try { se.applicationProcesses.whose({ unixId: pids[i] })[0].visible = true; } catch (e) {} }
  return 'ok';
}`;

const needsAx = (s) => /assistive|not allowed|-1719|-25211|-10827|1002/i.test(String(s || ''));

// ---------------------------------------------------------------- executable paths for pids (no permissions needed)
async function pidPaths(pids) {
  const out = {};
  if (!pids.length) return out;
  const r = await run('/bin/ps', ['-o', 'pid=,comm=', '-p', pids.join(',')], { timeout: 5000 });
  for (const line of r.stdout.split('\n')) { const m = line.match(/^\s*(\d+)\s+(.+)$/); if (m) out[m[1]] = bundleOf(m[2].trim()); }
  return out;
}
/** "/Applications/X.app/Contents/MacOS/X" -> "/Applications/X.app" (the outermost bundle, so helpers map to their app). */
function bundleOf(p) { const i = p.indexOf('.app/'); return i >= 0 ? p.slice(0, i + 4) : (/\.app$/.test(p) ? p : null); }

/** Parse the LIST_JXA answer into Scene's window shape. Exported for tests. */
function parseList(json, paths = {}, selfPid = 0) {
  let procs; try { procs = JSON.parse(json); } catch { return { windows: [], apps: [] }; }
  const windows = []; const apps = [];
  for (const p of procs) {
    if (p.pid === selfPid) continue;
    const app = { name: p.name, bundleId: p.bundleId || null, path: paths[p.pid] || null, pid: p.pid, hidden: p.visible === false };
    apps.push(app);
    let first = true;
    for (const w of p.windows || []) {
      if (w.subrole && !/AXStandardWindow|AXDialog/.test(w.subrole)) continue;   // skip panels, popovers, floating palettes
      if (!w.minimized && !w.fullscreen && (w.w < 80 || w.h < 50)) continue;
      windows.push({
        id: `${p.pid}:${w.index}:${w.title}`, pid: p.pid, index: w.index, app, title: w.title,
        bounds: { x: Math.round(w.x), y: Math.round(w.y), width: Math.round(w.w), height: Math.round(w.h) },
        state: w.fullscreen ? 'fullscreen' : w.minimized ? 'minimized' : 'normal', focused: !!(p.frontmost && first), hidden: p.visible === false
      });
      first = false;
    }
  }
  return { windows, apps };
}

async function axSnapshot() {
  const r = await jxa(LIST_JXA, [], 25000);
  if (!r.ok) { const e = new Error(needsAx(r.stderr + r.error) ? 'accessibility' : (r.stderr || r.error || 'System Events did not answer').trim()); e.code = needsAx(r.stderr + r.error) ? 'accessibility' : 'list'; throw e; }
  let pids = []; try { pids = JSON.parse(r.stdout).map((p) => p.pid); } catch (_) {}
  const parsed = parseList(r.stdout, await pidPaths(pids), process.pid);
  // System Events lists windows but returns empty lists when Accessibility is off; flag that so the UI can explain.
  if (!parsed.windows.length && /error/i.test(r.stdout) && needsAx(r.stdout)) { const e = new Error('accessibility'); e.code = 'accessibility'; throw e; }
  return parsed;
}

let displaysFn = () => [];
/** main.js hands over the current displays (Electron ids are CGDirectDisplayIDs, so they map to Space UUIDs). */
function setDisplays(fn) { displaysFn = fn; }

async function readSpaces(displays) {
  const r = await jxa(SPACES_JXA, [JSON.stringify(displays.map((d) => Number(d.id)).filter((x) => x > 0))], 20000);
  if (!r.ok) return null;
  try { const j = JSON.parse(r.stdout); return j.ok === false && !j.windows.length ? null : j; } catch { return null; }
}

/**
 * Pure: join the System Events windows (current desktops only, with titles) with the WindowServer's list (every
 * desktop) and the Spaces table. Returns { windows, spaces } where windows get `wid`, `space`, `away` and `tile`,
 * and windows on other desktops are added (titles may be blank there without Screen Recording permission).
 */
function mergeSpaces(ax, sp, displays) {
  if (!sp || !sp.displays || !sp.displays.length) return { windows: ax.windows, apps: ax.apps, spaces: [] };
  const uuidToId = {}; for (const [id, u] of Object.entries(sp.uuids || {})) if (u) uuidToId[String(u).toUpperCase()] = String(id);
  const primary = displays.find((d) => d.primary) || displays[0];
  const entryOf = new Map();   // space id -> entry
  const shared = sp.displays.length === 1 && /^main$/i.test(sp.displays[0].uuid || '');
  const entries = sp.displays.map((e) => {
    let display = shared ? primary && primary.id : uuidToId[String(e.uuid || '').toUpperCase()];
    if (!display) {   // no UUID match: use where its full-screen tiles or its windows sit
      const rects = [];
      for (const s of e.spaces) for (const t of s.tiles || []) if (t.w) rects.push({ x: t.x, y: t.y, width: t.w, height: t.h });
      for (const w of sp.windows) if ((w.spaces || []).length === 1 && e.spaces.some((s) => s.id === w.spaces[0])) rects.push({ x: w.x, y: w.y, width: w.w, height: w.h });
      const votes = {}; for (const r of rects) { const d = displayForRect(r, displays); if (d) votes[d.id] = (votes[d.id] || 0) + 1; }
      display = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
    }
    let n = 0; let last = 0;
    const spaces = e.spaces.map((s, order) => {
      const full = s.type === 4 || (s.tiles && s.tiles.length > 0);
      if (!full) { n++; last = n; }
      return { id: s.id, kind: full ? 'full' : 'desktop', n: full ? null : n, after: full ? last : null, order, tiles: (s.tiles || []).length, tileWids: (s.tiles || []).map((t) => t.wid), uuid: s.uuid };
    });
    const ent = { display: display || null, uuid: e.uuid, current: e.current, shared, spaces };
    for (const s of spaces) entryOf.set(s.id, ent);
    return ent;
  });
  // the display without its own entry gets the leftover one (by order)
  const unassigned = entries.filter((e) => !e.display); const free = displays.filter((d) => !entries.some((e) => e.display === d.id));
  unassigned.forEach((e, i) => { if (free[i]) e.display = free[i].id; });

  const spaceInfo = (sid) => {
    const ent = entryOf.get(sid); if (!ent) return null;
    const s = ent.spaces.find((x) => x.id === sid);
    return { id: sid, display: ent.display, n: s.n, full: s.kind === 'full', after: s.after, order: s.order, current: ent.current === sid, tiles: s.tiles };
  };
  const pidApp = new Map(ax.apps.map((a) => [a.pid, a]));
  const used = new Set();
  const windows = ax.windows.map((w) => {
    if (w.state === 'minimized') return w;
    const c = sp.windows.find((x) => !used.has(x.wid) && x.pid === w.pid && Math.abs(x.x - w.bounds.x) + Math.abs(x.y - w.bounds.y) + Math.abs(x.w - w.bounds.width) + Math.abs(x.h - w.bounds.height) <= 8);
    if (!c) return w;
    used.add(c.wid);
    const si = (c.spaces || []).length === 1 ? spaceInfo(c.spaces[0]) : null;
    const out = { ...w, wid: c.wid };
    if (si) { out.space = si; if (si.full) out.state = 'fullscreen'; if (si.full && si.tiles >= 2) out.tile = { space: si.id, count: si.tiles }; }
    return out;
  });
  for (const c of sp.windows) {
    if (used.has(c.wid) || !pidApp.has(c.pid) || c.pid === process.pid || c.alpha === 0) continue;
    if ((c.spaces || []).length !== 1) continue;
    const si = spaceInfo(c.spaces[0]); if (!si || si.current) continue;   // same-desktop leftovers are helper windows
    const app = pidApp.get(c.pid);
    windows.push({
      id: 'cg:' + c.wid, wid: c.wid, pid: c.pid, index: null, app, title: c.name || '', away: true,
      bounds: { x: Math.round(c.x), y: Math.round(c.y), width: Math.round(c.w), height: Math.round(c.h) },
      state: si.full ? 'fullscreen' : 'normal', space: si, ...(si.full && si.tiles >= 2 ? { tile: { space: si.id, count: si.tiles } } : {})
    });
  }
  return { windows, apps: ax.apps, spaces: entries.filter((e) => e.display) };
}

async function snapshot() {
  const displays = displaysFn();
  const [ax, sp] = await Promise.all([axSnapshot(), readSpaces(displays).catch(() => null)]);
  return mergeSpaces(ax, sp, displays);
}

/** Regular apps that are running (no permissions needed): every process inside an .app bundle that isn't a helper. */
async function runningApps(index) {
  const r = await run('/bin/ps', ['-axo', 'pid=,comm='], { timeout: 5000 });
  const seen = new Map();
  for (const line of r.stdout.split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.+)$/); if (!m) continue;
    const b = bundleOf(m[2].trim()); if (!b || !/\.app\/Contents\/MacOS\//.test(m[2])) continue;
    if (/^\/System\/Library\/|\/Library\/(Apple|Developer|PrivateFrameworks)|\.framework\//.test(b)) continue;
    if (seen.has(b)) continue;
    const known = index && index.get(b);
    seen.set(b, { name: known ? known.name : path.basename(b, '.app'), bundleId: known ? known.bundleId : null, path: b, pid: Number(m[1]) });
  }
  return [...seen.values()];
}

// ---------------------------------------------------------------- installed apps
const APP_DIRS = ['/Applications', '/Applications/Utilities', '/System/Applications', '/System/Applications/Utilities', path.join(os.homedir(), 'Applications')];
async function listApps() {
  const found = [];
  for (const d of APP_DIRS) {
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.name.endsWith('.app')) found.push(p);
      else if (e.isDirectory() && d === '/Applications' && e.name !== 'Utilities') {
        try { for (const f of fs.readdirSync(p)) if (f.endsWith('.app')) found.push(path.join(p, f)); } catch (_) {}
      }
    }
  }
  const info = await pool(found, 8, async (p) => {
    const r = await run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path.join(p, 'Contents', 'Info.plist')], { timeout: 5000 });
    let j = {}; try { j = JSON.parse(r.stdout); } catch (_) {}
    if (j.LSBackgroundOnly === true || j.LSBackgroundOnly === '1') return null;
    return { name: j.CFBundleDisplayName || j.CFBundleName || path.basename(p, '.app'), bundleId: j.CFBundleIdentifier || null, path: p, agent: j.LSUIElement === true || j.LSUIElement === '1' };
  });
  const out = info.filter(Boolean).map((a) => ({ ...a, name: path.basename(a.path, '.app') || a.name }));
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

// ---------------------------------------------------------------- launching
const CHROMIUM = /^(com\.google\.chrome(\.beta|\.canary)?|com\.microsoft\.edgemac|com\.brave\.browser|com\.vivaldi\.vivaldi|org\.chromium\.chromium|com\.operasoftware\.opera)$/i;
const FIREFOX = /^org\.mozilla\.firefox/i;
const splitArgs = (s) => (String(s || '').match(/"[^"]*"|'[^']*'|\S+/g) || []).map((a) => a.replace(/^["']|["']$/g, ''));

/** Launch (or bring forward) an app, optionally opening URLs or files with it. Browsers get a new window. */
async function launch(app, { open = [], args = '', newWindow = true } = {}) {
  const target = app.bundleId ? ['-b', app.bundleId] : app.path ? ['-a', app.path] : ['-a', app.name];
  const extra = splitArgs(args);
  if (open.length && newWindow && app.bundleId && CHROMIUM.test(app.bundleId)) {
    return run('/usr/bin/open', ['-n', ...target, '--args', '--new-window', ...open, ...extra], { timeout: 20000 });
  }
  if (open.length && newWindow && app.bundleId && FIREFOX.test(app.bundleId)) {
    return run('/usr/bin/open', [...target, '--args', '--new-window', ...open, ...extra], { timeout: 20000 });
  }
  return run('/usr/bin/open', [...target, ...open, ...(extra.length ? ['--args', ...extra] : [])], { timeout: 20000 });
}

async function place(ops) {
  if (!ops.length) return [];
  const r = await jxa(PLACE_JXA, [JSON.stringify(ops.map((o) => ({ pid: o.win.pid, index: o.win.index, title: o.win.title, x: Math.round(o.rect.x), y: Math.round(o.rect.y), w: Math.round(o.rect.width), h: Math.round(o.rect.height), state: o.state || 'normal' })))], 30000 + ops.length * 2500);
  if (!r.ok) return ops.map(() => ({ ok: false, error: needsAx(r.stderr) ? 'accessibility' : (r.stderr || r.error || 'failed').trim() }));
  try { return JSON.parse(r.stdout); } catch { return ops.map(() => ({ ok: false, error: 'bad answer' })); }
}

/** Ask apps to quit the normal way (they can still ask to save). Doesn't wait for their answer. */
async function quit(apps) {
  const lines = [];
  for (const a of apps) {
    const t = a.bundleId ? `application id "${a.bundleId.replace(/"/g, '')}"` : `application "${String(a.name).replace(/"/g, '')}"`;
    lines.push(`try`, `ignoring application responses`, `tell ${t} to quit`, `end ignoring`, `end try`);
  }
  if (!lines.length) return { ok: true };
  return asLines(lines, [], 15000);
}
async function hide(apps) {
  const pids = apps.map((a) => a.pid).filter(Boolean);
  if (!pids.length) return { ok: true };
  return jxa(HIDE_JXA, [JSON.stringify(pids)], 15000);
}
async function focus(app) {
  const t = app.bundleId ? `application id "${app.bundleId.replace(/"/g, '')}"` : `application "${String(app.name).replace(/"/g, '')}"`;
  return as(`tell ${t} to activate`, [], 8000);
}

// ---------------------------------------------------------------- system settings
async function getVolume() {
  const r = await as('set s to get volume settings\nreturn ((output volume of s) as text) & "," & ((output muted of s) as text)');
  const [v, m] = r.stdout.trim().split(','); return { volume: Number(v), muted: m === 'true' };
}
const setVolume = (v) => as(`set volume output volume ${Math.round(Math.max(0, Math.min(100, Number(v) || 0)))}`);
const setMute = (m) => as(`set volume output muted ${m ? 'true' : 'false'}`);
async function getAppearance() { const r = await as('tell application "System Events" to tell appearance preferences to return dark mode'); return r.stdout.trim() === 'true' ? 'dark' : 'light'; }
const setAppearance = (mode) => as(`tell application "System Events" to tell appearance preferences to set dark mode to ${mode === 'dark' ? 'true' : 'false'}`);
const setWallpaper = (p) => asLines(['on run argv', 'tell application "System Events" to tell every desktop to set picture to (item 1 of argv)', 'end run'], [p]);
async function listShortcuts() { const r = await run('/usr/bin/shortcuts', ['list'], { timeout: 10000 }); return r.stdout.split('\n').map((s) => s.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b)); }
const runShortcut = (name) => run('/usr/bin/shortcuts', ['run', name], { timeout: 120000 });
const runCommand = (cmd) => run('/bin/zsh', ['-lc', cmd], { timeout: 120000 });

// ---------------------------------------------------------------- desktops and Split View
const events = (ops, timeout = 20000) => jxa(EVENTS_JXA, [JSON.stringify(ops)], timeout);
async function spaces() { return (await snapshot()).spaces; }
const centre = (d) => ({ x: d.bounds.x + d.bounds.width / 2, y: d.bounds.y + d.bounds.height / 2 });
const displayById = (id) => displaysFn().find((d) => String(d.id) === String(id));
async function missionControl(args) {
  await run('/usr/bin/open', ['-a', 'Mission Control'], { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 1300));
  const r = await jxa(MISSION_JXA, [JSON.stringify(args)], 30000);
  await events([{ t: 'key', code: 53 }, { t: 'delay', s: 0.8 }]);   // Escape closes Mission Control
  try { return JSON.parse(r.stdout); } catch { return { error: (r.stderr || r.error || '').trim() }; }
}
/** Add `n` desktops on a display through Mission Control's add-desktop button. */
async function addDesktops(displayId, n) {
  const d = displayById(displayId); if (!d) return { ok: false, error: 'display not found' };
  const ent = (await spaces()).find((e) => String(e.display) === String(displayId));
  const res = await missionControl({ mode: 'add', n, x: d.bounds.x, y: d.bounds.y, w: d.bounds.width, h: d.bounds.height, shared: !!(ent && ent.shared) });
  return { ok: (res.pressed || 0) >= n, pressed: res.pressed || 0, found: res.found || 0, error: res.error };
}
/** Show a desktop on one display: Control-arrow steps from where it is now (the shortcuts macOS has on by default). */
async function switchDesktop(displayId, spaceId) {
  const ent = (await spaces()).find((e) => String(e.display) === String(displayId)); if (!ent) return { ok: false, error: 'no desktops' };
  const from = ent.spaces.findIndex((s) => s.id === ent.current), to = ent.spaces.findIndex((s) => s.id === spaceId);
  if (to < 0) return { ok: false, error: 'desktop not found' };
  if (from === to) return { ok: true };
  const d = displayById(displayId); const c = centre(d);
  const ops = [{ t: 'warp', x: c.x, y: c.y }, { t: 'delay', s: 0.15 }];
  for (let i = 0; i < Math.abs(to - from); i++) ops.push({ t: 'key', code: to > from ? 124 : 123, mods: ['control'] }, { t: 'delay', s: 0.75 });
  await events(ops, 30000);
  const after = (await spaces()).find((e) => String(e.display) === String(displayId));
  return { ok: !!after && after.current === spaceId };
}
const SLS_MOVE_JXA = `
ObjC.import('CoreGraphics');
function run(argv) { var a = JSON.parse(argv[0]);
  ObjC.bindFunction('CGSMainConnectionID', ['int', []]); ObjC.bindFunction('CGSMoveWindowsToManagedSpace', ['void', ['int', 'id', 'unsigned long long']]);
  $.CGSMoveWindowsToManagedSpace($.CGSMainConnectionID(), $([a.wid]), a.space); return 'ok'; }`;
/**
 * Move a window to another desktop. First the direct WindowServer call (recent macOS usually ignores it for other
 * apps' windows, but it's instant when it works), then the way a person does it: drag its thumbnail onto the
 * desktop in Mission Control. Checks the result either way.
 */
async function moveToSpace(win, spaceId, displayId) {
  const where = async () => { const s = await readSpaces(displaysFn()); const w = s && s.windows.find((x) => x.wid === win.wid); return w ? w.spaces : []; };
  if (!win.wid) return { ok: false, error: 'no window id' };
  if ((await where()).includes(spaceId)) return { ok: true, how: 'already' };
  await jxa(SLS_MOVE_JXA, [JSON.stringify({ wid: win.wid, space: spaceId })], 8000);
  await new Promise((r) => setTimeout(r, 300));
  if ((await where()).includes(spaceId)) return { ok: true, how: 'direct' };
  const d = displayById(displayId); const ent = (await spaces()).find((e) => String(e.display) === String(displayId));
  if (!d || !ent) return { ok: false, error: 'display not found' };
  const target = ent.spaces.find((s) => s.id === spaceId);
  const mc = await missionControlDrag(win, target, d);
  await new Promise((r) => setTimeout(r, 500));
  if ((await where()).includes(spaceId)) return { ok: true, how: 'mission control' };
  return { ok: false, error: mc.error || 'macOS did not move it' };
}
async function missionControlDrag(win, target, d) {
  await run('/usr/bin/open', ['-a', 'Mission Control'], { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 1300));
  const r = await jxa(MISSION_JXA, [JSON.stringify({ mode: 'read', x: d.bounds.x, y: d.bounds.y, w: d.bounds.width, h: d.bounds.height })], 30000);
  let items = []; try { items = JSON.parse(r.stdout).items || []; } catch (_) {}
  const plan = mcTargets(items, win, target, d);
  if (!plan) { await events([{ t: 'key', code: 53 }]); return { error: 'Mission Control did not show the window or the desktop' }; }
  await events([{ t: 'drag', x: plan.from.x, y: plan.from.y, x2: plan.to.x, y2: plan.to.y }, { t: 'delay', s: 0.6 }, { t: 'key', code: 53 }, { t: 'delay', s: 0.8 }]);
  return { ok: true };
}
/** Pure: in Mission Control's element list, find the window's thumbnail and the target desktop. Exported for tests. */
function mcTargets(items, win, target, d) {
  const inD = (g) => g && g[0] + g[2] / 2 >= d.bounds.x && g[0] + g[2] / 2 <= d.bounds.x + d.bounds.width && g[1] + g[3] / 2 >= d.bounds.y && g[1] + g[3] / 2 <= d.bounds.y + d.bounds.height;
  const mid = (g) => ({ x: Math.round(g[0] + g[2] / 2), y: Math.round(g[1] + g[3] / 2) });
  const label = (it) => `${it[1] || ''} ${it[2] || ''}`.trim();
  const desk = items.find((it) => inD(it[3]) && target && target.n && new RegExp(`^desktop\\s*${target.n}$`, 'i').test(label(it).replace(/\s+/g, ' ').trim()))
    || items.find((it) => inD(it[3]) && target && target.n && new RegExp(`\\bdesktop\\s*${target.n}\\b`, 'i').test(label(it)));
  if (!desk) return null;
  const barBottom = desk[3][1] + desk[3][3];
  const lc = (x) => String(x || '').toLowerCase();
  const cands = items.filter((it) => inD(it[3]) && it[3][1] > barBottom && it[3][2] > 40 && it[3][3] > 30);
  const t = lc(win.title).trim(), a = lc(win.app && win.app.name).trim();
  const thumb = (t && cands.find((it) => lc(label(it)) === t)) || (t.length >= 4 && cands.find((it) => lc(label(it)).includes(t)))
    || (a && cands.find((it) => lc(label(it)).includes(a)));
  if (!thumb) return null;
  return { from: mid(thumb[3]), to: mid(desk[3]) };
}
/** Join two windows into a Split View on a display. Both should be ordinary windows on that display's current desktop. */
async function splitView(left, right, displayId, keepPids = []) {
  const d = displayById(displayId); if (!d) return { ok: false, error: 'display not found' };
  // the chooser shows the partner on the right half, roughly where it was; a right-half window lands around here
  const pt = { x: Math.round(d.bounds.x + d.bounds.width * 0.75), y: Math.round(d.bounds.y + d.bounds.height * 0.7) };
  const r = await jxa(SPLIT_JXA, [JSON.stringify({ left: left.pid, keep: [left.pid, right.pid, process.pid, ...keepPids], x: pt.x, y: pt.y })], 40000);
  let res = {}; try { res = JSON.parse(r.stdout); } catch (_) { res = { error: (r.stderr || r.error || '').trim() }; }
  const ok = await joined(left.pid, right.pid);
  if (!ok && res.menu) { await events([{ t: 'key', code: 53 }, { t: 'delay', s: 1.2 }]); }   // back out of the chooser
  if (res.hidden && res.hidden.length) await jxa(UNHIDE_JXA, [JSON.stringify(res.hidden)], 15000);
  return { ok, error: ok ? null : res.error || (res.menu ? 'macOS did not join them' : 'no Full Screen Tile menu') };
}
/** Are two apps' windows tiled together in one full-screen space? */
async function joined(pidA, pidB) {
  const sp = await readSpaces(displaysFn()); if (!sp) return false;
  for (const e of sp.displays) for (const s of e.spaces) { const pids = (s.tiles || []).map((t) => t.pid); if (pids.includes(pidA) && pids.includes(pidB)) return true; }
  return false;
}

module.exports = {
  name: 'mac', snapshot, runningApps, listApps, launch, place, quit, hide, focus,
  getVolume, setVolume, setMute, getAppearance, setAppearance, setWallpaper, listShortcuts, runShortcut, runCommand,
  spaces, addDesktops, switchDesktop, moveToSpace, splitView, joined, setDisplays,
  supports: { fullscreen: true, shortcuts: true, wallpaper: true, appearance: true, volume: true, hide: true, spaces: true, split: true },
  parseList, bundleOf, mergeSpaces, mcTargets, LIST_JXA, PLACE_JXA, SPACES_JXA, EVENTS_JXA, MISSION_JXA, SPLIT_JXA
};
