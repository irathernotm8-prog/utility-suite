// Cel — main process: the window, projects on disk, settings and the fal.ai key, the 2D pipeline, the on-device cut-out
// models, the Claude/Codex plugin bridge and Ask. Picture work that needs a browser (decoding WebP/AVIF, reading video
// frames, the AI cut-out on the GPU) is done by the window through `helper:*` calls.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, Menu, protocol, net, clipboard, nativeImage, safeStorage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Library, readJSON, writeJSON, safe } = require('./library');
const { Hub, BASE } = require('./hub');
const local = require('./local');
const { Ledger } = require('./ledger');
const { Pipeline, SHEETS, MOTIONS } = require('./pipeline');
const M = require('./models');
const connectors = require('./connectors');
const ai = require('./ai');
const { TOOLS } = require('../mcp/tools');
const { guide } = require('./guide');
const png = require('./core/png');

const IS_MAC = process.platform === 'darwin';
if (process.env.CEL_USER_DATA) app.setPath('userData', process.env.CEL_USER_DATA);
app.setName('Cel');
if (process.platform === 'win32') app.setAppUserModelId('com.bilal.cel');
let startHidden = process.argv.includes('--hidden');
if (!process.env.CEL_E2E && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
protocol.registerSchemesAsPrivileged([{ scheme: 'cel', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }]);

// ───────────────────────── settings
const USER = app.getPath('userData');
const SETTINGS = path.join(USER, 'settings.json');
const DEFAULTS = { theme: 'system', projectsDir: '', lastProject: null, imageModel: 'nano-banana-3', videoModel: 'kling-4-flash', cutoutModel: 'isnet-anime', aspect: '1:1', background: 'white', falKeyEnc: null, budgetMonthly: 0, aiPerCall: 1, aiPerDay: 5, customModels: [], favorites: [], askProvider: 'auto', localUrl: '', onboarded: false, lastBalance: null };
let settings = { ...DEFAULTS, ...readJSON(SETTINGS, {}) };
const saveSettings = () => writeJSON(SETTINGS, settings);
const projectsRoot = () => settings.projectsDir || process.env.CEL_PROJECTS || path.join(app.getPath('documents'), 'Cel');
const lib = new Library(projectsRoot());
function falKey() {
  if (process.env.CEL_FAL_KEY) return process.env.CEL_FAL_KEY;
  if (!settings.falKeyEnc) return null;
  try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(settings.falKeyEnc, 'base64')) : Buffer.from(settings.falKeyEnc, 'base64').toString(); } catch { return null; }
}
function setFalKey(k) { k = String(k || '').trim(); settings.falKeyEnc = k ? (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(k) : Buffer.from(k)).toString('base64') : null; saveSettings(); }
const hub = new Hub({ cacheDir: path.join(USER, 'cache'), getKey: falKey });
const ledger = new Ledger(path.join(USER, 'spend.json'));
local.setCustom(settings.localUrl);

let win = null;
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ───────────────────────── window helpers (picture decoding, video frames, on-device cut-out)
let hseq = 0; const hwait = new Map();
ipcMain.on('helper:reply', (e, { id, ok, data, error }) => { const w = hwait.get(id); if (w) { hwait.delete(id); ok ? w.res(data) : w.rej(new Error(error)); } });
ipcMain.on('helper:progress', (e, { id, p }) => { const w = hwait.get(id); if (w && w.onProgress) w.onProgress(p); });
async function helperCall(op, args, { timeout = 300000, onProgress } = {}) {
  if (!win || win.isDestroyed()) createWindow(); await windowReady;
  return new Promise((res, rej) => { const id = ++hseq; const t = setTimeout(() => { if (hwait.has(id)) { hwait.delete(id); rej(new Error('The window took too long')); } }, timeout); hwait.set(id, { res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); }, onProgress }); send('helper:call', { id, op, args }); });
}
const helper = {
  decode: async (bytes, mime) => { const r = await helperCall('decode', { bytes, mime }, { timeout: 60000 }); return { w: r.w, h: r.h, data: new Uint8ClampedArray(r.data.buffer || r.data) }; },
  frames: async (bytes, mime, opts) => { const r = await helperCall('frames', { bytes, mime, opts }, { timeout: 600000 }); return { ...r, frames: r.frames.map((f) => ({ w: f.w, h: f.h, data: new Uint8ClampedArray(f.data.buffer || f.data) })) }; },
  cutout: async (img, model, onProgress) => { await ensureModel(model); const r = await helperCall('cutout', { img: { w: img.w, h: img.h, data: img.data }, model }, { timeout: 600000, onProgress }); return new Uint8Array(r.buffer || r); },
};
const pipe = new Pipeline({ lib, hub, local, ledger, settings: () => settings, helper, emit: (ch, d) => send(ch, d), currentProject: () => settings.lastProject });

// ───────────────────────── on-device cut-out models (shared with RO2 when it already downloaded them)
const CUTOUT = [
  { id: 'isnet-anime', name: 'Cut-out: illustrated characters', blurb: 'Made for drawn and anime-style characters (IS-Net anime).', url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-anime.onnx', size: 176069933, mean: 0.5 },
  { id: 'ormbg', name: 'Cut-out: photos and objects', blurb: 'People, pets, products (ORMBG). The same model RO2 uses.', url: 'https://huggingface.co/schirrmacher/ormbg/resolve/main/ormbg.onnx', size: 176182050, mean: 0 },
  { id: 'isnet', name: 'Cut-out: whole scenes', blurb: 'Keeps everything in the foreground (IS-Net general). The same model RO2 offers.', url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx', size: 178648008, mean: 0.5 },
];
const modelDirs = () => [path.join(USER, 'Models'), path.join(app.getPath('appData'), 'RO2', 'Models')];
function modelFile(id) { for (const d of modelDirs()) { const f = path.join(d, id, 'model.onnx'); const m = CUTOUT.find((x) => x.id === id); try { if (m && fs.statSync(f).size === m.size) return f; } catch {} } return null; }
const downloads = new Map();
function modelList() { return CUTOUT.map((m) => ({ ...m, installed: !!modelFile(m.id), shared: (modelFile(m.id) || '').includes(`${path.sep}RO2${path.sep}`), downloading: downloads.has(m.id), progress: downloads.get(m.id)?.progress || 0 })); }
async function ensureModel(id) {
  if (modelFile(id)) return modelFile(id); const m = CUTOUT.find((x) => x.id === id); if (!m) throw new Error('Unknown cut-out model ' + id);
  if (downloads.has(id)) return downloads.get(id).promise;
  const job = { progress: 0 }; job.promise = (async () => {
    const dest = path.join(USER, 'Models', id, 'model.onnx'); fs.mkdirSync(path.dirname(dest), { recursive: true }); const part = dest + '.part';
    for (let attempt = 0; ; attempt++) {
      let have = 0; try { have = fs.statSync(part).size; } catch {}
      try {
        const r = await net.fetch(m.url, { headers: have ? { Range: `bytes=${have}-` } : {} }); if (!(r.status === 200 || r.status === 206)) throw new Error(`HTTP ${r.status}`); if (r.status === 200) have = 0;
        const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' }); const rd = r.body.getReader(); let got = have, last = 0;
        try { for (;;) { const { done, value } = await rd.read(); if (done) break; if (!out.write(Buffer.from(value))) await new Promise((x) => out.once('drain', x)); got += value.length; if (Date.now() - last > 300) { last = Date.now(); job.progress = got / m.size; send('models:progress', { id, progress: job.progress }); } } } finally { await new Promise((x) => out.end(x)); }
        if (fs.statSync(part).size !== m.size) throw new Error('Download incomplete'); fs.renameSync(part, dest); send('models:progress', { id, progress: 1, done: true }); return dest;
      } catch (e) { if (attempt >= 3) { send('models:progress', { id, error: e.message }); throw new Error(`Couldn’t download ${m.name}: ${e.message}`); } await new Promise((x) => setTimeout(x, 1500 * (attempt + 1))); }
    }
  })().finally(() => downloads.delete(id));
  downloads.set(id, job); send('models:progress', { id, progress: 0 }); return job.promise;
}

// ───────────────────────── plugin tools
const ok = (obj, png) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 1) }, ...(png ? [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] : [])] });
const fail = (msg) => ({ content: [{ type: 'text', text: msg }], isError: true });
const brief = (a) => a && (a.frames ? { id: a.id, name: a.name, frames: a.frames.length, size: `${a.w}×${a.h}`, fps: a.fps, loop: a.loop } : { id: a.id, name: a.name, kind: a.kind, size: a.w ? `${a.w}×${a.h}` : undefined, transparent: a.transparent || undefined, group: a.group || undefined, prompt: a.source && a.source.prompt ? String(a.source.prompt).slice(0, 160) : undefined, cost: a.cost ? +a.cost.toFixed(3) : undefined });
function stateFor() {
  let p = null; try { p = settings.lastProject ? lib.find(settings.lastProject) : null; } catch {}
  return { project: p ? { id: p.id, name: p.name, folder: p.dir, latest: p.data.assets.slice(0, 12).map(brief), animations: p.data.animations.slice(0, 8).map(brief) } : null, defaults: { image: settings.imageModel, video: settings.videoModel, aspect: settings.aspect }, falConnected: !!falKey(), balance: settings.lastBalance, spending: { month: +ledger.month().toFixed(2), todayByPlugins: +ledger.today(true).toFixed(2), limits: { perCall: settings.aiPerCall, perDay: settings.aiPerDay, monthly: settings.budgetMonthly || null } }, jobs: pipe.jobList() };
}
let tagSeq = 0;
async function longCall(by, waitS, fn) { // run a pipeline call; if it isn't done in waitS, say it's still running (the job keeps going)
  const tag = 't' + ++tagSeq; const who = { name: by, tag }; const p = fn(who); p.catch(() => {});
  const t = await Promise.race([p.then((v) => ({ v }), (e) => ({ e })), new Promise((r) => setTimeout(() => r(null), waitS * 1000))]);
  if (t && t.e) throw t.e; if (t) return t.v;
  const j = pipe.jobByTag(tag); return { running: true, job: j && j.id, note: 'Still running. Check with the jobs tool (give job), don’t start it again.' };
}
async function handle(name, a = {}, client = 'Claude') {
  if (!TOOLS.some((t) => t.name === name)) return fail('Unknown tool: ' + name);
  if (!win || win.isDestroyed()) createWindow(); await windowReady;
  const by = client || 'Claude'; const proj = a.project;
  try {
    switch (name) {
      case 'cel_guide': { let p = null; try { p = settings.lastProject ? lib.find(settings.lastProject) : null; } catch {} return ok(guide({ models: M.MODELS, settings, project: p })); }
      case 'get_state': return ok(stateFor());
      case 'list_projects': return ok(lib.list().map((p) => ({ id: p.id, name: p.name, pictures: p.images, clips: p.clips, animations: p.animations, updated: new Date(p.updatedAt).toISOString() })));
      case 'open_project': { let p; try { p = lib.find(a.project); } catch (e) { if (!a.create) throw e; p = lib.create(a.project); } settings.lastProject = p.id; saveSettings(); send('project:open', p.id); return ok({ opened: p.name, id: p.id, folder: p.dir }); }
      case 'list_models': {
        const kinds = a.kind && a.kind !== 'all' ? [a.kind] : ['image', 'video'];
        const list = M.MODELS.filter((m) => kinds.includes(m.kind)); const eps = list.flatMap((m) => [m.t2i, m.edit, m.i2v]).filter(Boolean); const pr = falKey() ? await hub.prices(eps) : {};
        const out = { models: list.map((m) => ({ id: m.id, name: m.label, by: m.by, kind: m.kind, note: m.note, price: priceText(pr[m.t2i || m.i2v] || pr[m.edit]), canEdit: !!m.edit, isDefault: m.id === settings.imageModel || m.id === settings.videoModel })) };
        if (a.search) { const r = await hub.search({ q: a.search, category: a.kind === 'video' ? 'image-to-video' : a.kind === 'image' ? '' : '' }); out.search = r.models.slice(0, 20).map((m) => ({ model: 'fal:' + m.endpoint, name: m.name, category: m.category, about: (m.description || '').slice(0, 140) })); }
        return ok(out);
      }
      case 'generate_image': { const r = await longCall(by, a.wait_seconds || 600, (who) => pipe.generate({ project: proj, prompt: a.prompt, model: a.model, aspect: a.aspect_ratio || settings.aspect, count: Math.min(4, a.count || 1), refs: a.references, background: a.background || 'none', seed: a.seed, negative: a.negative_prompt, name: a.name, extra: a.settings }, who)); if (r.running) return ok(r); const p = pipe.project(proj); return ok({ made: r.assets.map(brief), notes: r.notes, cost: r.cost != null ? `~$${(+r.cost).toFixed(3)}` : 'unknown' }, pipe.preview({ project: p.id, ...(r.assets.length === 1 ? { asset: r.assets[0].id } : { group: undefined, limit: r.assets.length }) }).png); }
      case 'remove_background': { const r = await pipe.removeBackground({ project: proj, assets: a.assets, method: a.method, color: a.color, replace: a.replace }, by); const p = pipe.project(proj); return ok({ made: r.assets.map(brief) }, r.assets.length === 1 ? pipe.preview({ project: p.id, asset: r.assets[0].id }).png : null); }
      case 'character_sheet': { const r = await longCall(by, a.wait_seconds || 600, (who) => pipe.characterSheet({ project: proj, asset: a.asset, kind: a.kind, views: a.views, mode: a.mode, model: a.model, background: a.background, prompt: a.prompt, name: a.name }, who)); if (r.running) return ok(r); const p = pipe.project(proj); return ok({ sheet: brief(r.sheet), views: r.parts.map(brief), notes: r.notes }, pipe.preview({ project: p.id, asset: r.sheet.id }).png); }
      case 'animate': { const r = await longCall(by, a.wait_seconds || 540, (who) => pipe.animate({ project: proj, asset: a.asset, motion: a.motion, prompt: a.prompt, engine: a.engine, model: a.model, frames: a.frames, fps: a.fps, seconds: a.seconds, loop: a.loop, direction: a.direction, name: a.name }, who)); if (r.running) return ok(r); const p = pipe.project(proj); return ok({ animation: brief(r.animation), clip: r.clip ? brief(r.clip) : undefined, strip: r.strip ? brief(r.strip) : undefined, notes: r.notes, cost: r.cost != null ? `~$${(+r.cost).toFixed(3)}` : undefined }, pipe.preview({ project: p.id, animation: r.animation.id }).png); }
      case 'split': {
        const r0 = { project: proj, asset: a.asset, method: a.method, cols: a.cols, rows: a.rows, margin: a.margin, gap: a.gap, background: a.background, anchor: a.anchor, as: a.as, fps: a.fps, name: a.name, count: a.count, sampleFps: a.sample_fps, findLoop: a.find_loop, start: a.start, end: a.end };
        if (a.preview) { const p = pipe.project(proj); const as = p.asset(a.asset); if (as.kind === 'video') return ok('Clips have no preview; split it and look at the animation.'); const pv = await pipe.previewSplit(r0); return ok({ found: pv.boxes.length, boxes: pv.boxes.map((b) => [b.x, b.y, b.w, b.h]), gridGuess: pv.guess }, pipe.preview({ project: p.id, asset: as.id }).png); }
        const r = await pipe.split(r0, by); const p = pipe.project(proj); return r.animation ? ok({ animation: brief(r.animation) }, pipe.preview({ project: p.id, animation: r.animation.id }).png) : ok({ made: r.assets.map(brief) }, pipe.preview({ project: p.id, limit: r.assets.length }).png);
      }
      case 'edit_animation': { const an = await pipe.editAnimation({ project: proj, animation: a.animation, order: a.keep, fps: a.fps, loop: a.loop, name: a.name }); return ok({ animation: brief(an) }, pipe.preview({ project: proj, animation: an.id }).png); }
      case 'list_assets': {
        const p = pipe.project(proj); const q = String(a.search || '').toLowerCase(); const lim = a.limit || 40; const k = a.kind || 'all';
        const match = (x) => !q || x.name.toLowerCase().includes(q) || String(x.source && x.source.prompt || '').toLowerCase().includes(q);
        return ok({ project: p.name, pictures: k === 'all' || k === 'image' ? p.data.assets.filter((x) => x.kind === 'image' && match(x)).slice(0, lim).map(brief) : undefined, clips: k === 'all' || k === 'video' ? p.data.assets.filter((x) => x.kind === 'video' && match(x)).slice(0, lim).map(brief) : undefined, animations: k === 'all' || k === 'animation' ? p.data.animations.filter(match).slice(0, lim).map(brief) : undefined });
      }
      case 'view': { const v = pipe.preview({ project: proj, asset: a.asset, animation: a.animation, group: a.group, max: a.max }); return ok(v.text, v.png); }
      case 'export': { const r = a.animation ? pipe.exportAnimation({ project: proj, animation: a.animation, formats: a.formats, dest: a.dest, scale: a.scale, cols: a.cols, pad: a.pad }) : pipe.exportAsset({ project: proj, asset: a.asset, dest: a.dest }); return ok({ files: r.files }); }
      case 'import_files': { const r = await pipe.importFiles({ project: proj, paths: a.paths }); return ok({ imported: r.assets.map(brief) }); }
      case 'jobs': {
        if (a.job) { const j = pipe.jobs.get(a.job); if (!j) return ok('No such job (finished jobs are kept for a few minutes; check list_assets).'); if (a.stop) { pipe.stop(a.job); return ok('Stopping.'); } const full = j.full; return ok({ id: j.id, title: j.title, status: j.status, progress: Math.round(j.progress * 100) + '%', message: j.msg, error: j.error, result: full ? { animation: brief(full.animation), assets: (full.assets || full.parts || []).map(brief), sheet: brief(full.sheet), notes: full.notes } : undefined }); }
        return ok(pipe.jobList().map((j) => ({ id: j.id, title: j.title, status: j.status, progress: Math.round(j.progress * 100) + '%', by: j.by, error: j.error })));
      }
      case 'balance': { let b = null; try { b = await hub.balance(); settings.lastBalance = b; saveSettings(); send('balance', b); } catch (e) { b = { error: e.message }; } return ok({ fal: b, spent: ledger.summary(), topUp: BASE.billing }); }
    }
  } catch (e) { return fail(e.message || String(e)); }
  return fail('Not handled: ' + name);
}
const priceText = (p) => (p && p.unit_price != null ? `$${p.unit_price} per ${p.unit}` : undefined);

// ───────────────────────── window
let windowReady, markReady; const resetReady = () => { windowReady = new Promise((r) => { markReady = r; }); }; resetReady();
ipcMain.on('window:ready', () => markReady());
function createWindow() {
  resetReady();
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1080, minHeight: 680, show: false, title: 'Cel',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0d0e12' : '#f4f3f0',
    titleBarStyle: IS_MAC ? 'hiddenInset' : 'hidden',
    titleBarOverlay: IS_MAC ? undefined : { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#ecebf2' : '#1b1a22', height: 44 },
    trafficLightPosition: { x: 16, y: 15 },
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  win.loadURL('cel://app/renderer/index.html');
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  win.on('closed', () => { win = null; for (const [, w] of hwait) w.rej(new Error('The window closed')); hwait.clear(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('cel://')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  nativeTheme.on('updated', () => { if (!IS_MAC && win && !win.isDestroyed()) try { win.setTitleBarOverlay({ symbolColor: nativeTheme.shouldUseDarkColors ? '#ecebf2' : '#1b1a22' }); } catch {} });
  if (process.env.CEL_E2E) win.webContents.once('did-finish-load', () => setTimeout(() => require(path.resolve(process.env.CEL_E2E))({ win, app, handle, pipe, lib, settings: () => settings }).catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => app.exit(process.exitCode || 0)), 800));
}
function showWindow() { if (IS_MAC && app.dock) app.dock.show(); startHidden = false; if (!win || win.isDestroyed()) { createWindow(); return; } win.show(); win.focus(); }
function applyTheme() { nativeTheme.themeSource = ['light', 'dark'].includes(settings.theme) ? settings.theme : 'system'; }
function appMenu() {
  const cmd = (c) => () => { showWindow(); send('menu', c); };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(IS_MAC ? [{ role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, { label: 'Settings…', accelerator: 'Cmd+,', click: cmd('settings') }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [{ label: 'New project…', accelerator: 'CmdOrCtrl+Shift+N', click: cmd('newProject') }, { label: 'All projects', accelerator: 'CmdOrCtrl+O', click: cmd('home') }, { type: 'separator' }, { label: 'Import pictures or clips…', accelerator: 'CmdOrCtrl+I', click: cmd('import') }, { type: 'separator' }, ...(IS_MAC ? [] : [{ label: 'Settings…', accelerator: 'Ctrl+,', click: cmd('settings') }]), IS_MAC ? { role: 'close' } : { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'Go', submenu: [['Generate', '1', 'generate'], ['Library', '2', 'library'], ['Characters', '3', 'sheets'], ['Animate', '4', 'animate'], ['Slicer', '5', 'slicer'], ['Claude', '6', 'claude']].map(([label, k, v]) => ({ label, accelerator: 'CmdOrCtrl+' + k, click: cmd('view:' + v) })) },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]));
}

// ───────────────────────── IPC
function h(ch, fn) { ipcMain.handle(ch, async (e, ...a) => { try { return { ok: true, data: await fn(...a) }; } catch (err) { return { ok: false, error: err.message || String(err) }; } }); }
const fileUrl = (p, t) => (p ? `cel://app/@file/${encodeURIComponent(p)}${t ? `?t=${t}` : ''}` : null);
const withUrls = (p) => { const d = p.data; return { ...d, dir: p.dir, assets: d.assets.map((a) => ({ ...a, url: fileUrl(p.abs(a.file), a.createdAt), poster: a.poster ? fileUrl(p.abs(a.poster)) : null })), animations: d.animations.map((a) => ({ ...a, urls: a.frames.map((f) => fileUrl(p.abs(f))) })) }; };

h('app:info', () => ({ version: app.getVersion(), platform: process.platform, home: os.homedir(), userData: USER, projectsRoot: projectsRoot(), downloads: app.getPath('downloads'), billing: BASE.billing, keysPage: BASE.keys, modelsPage: BASE.models }));
h('settings:get', () => ({ ...settings, falKeyEnc: undefined, hasFalKey: !!falKey(), falKeyHint: falKey() ? '••••' + falKey().slice(-4) : '' }));
h('settings:set', (patch) => { const p = { ...patch }; delete p.falKeyEnc; settings = { ...settings, ...p }; saveSettings(); if ('theme' in p) applyTheme(); if ('projectsDir' in p) lib.setRoot(projectsRoot()); if ('localUrl' in p) local.setCustom(p.localUrl); return { ...settings, falKeyEnc: undefined, hasFalKey: !!falKey() }; });
h('fal:setKey', async (k) => { setFalKey(k); if (!k) return { ok: true, cleared: true }; try { const b = await hub.balance(); settings.lastBalance = b; saveSettings(); return { ok: true, balance: b }; } catch (e) { if (/can’t read the balance/.test(e.message)) return { ok: true, note: e.message }; if (/didn’t accept/.test(e.message)) { setFalKey(''); throw e; } return { ok: true, note: e.message }; } });
h('fal:balance', async () => { const b = await hub.balance(); settings.lastBalance = b; saveSettings(); return b; });
h('fal:search', (q) => hub.search(q));
h('fal:schema', (ep) => hub.schema(ep));
h('fal:prices', (eps) => hub.prices(eps));
h('spend:summary', () => ledger.summary());
h('models:list', () => ({ models: M.MODELS, custom: settings.customModels || [], aspects: M.ASPECTS, sheets: Object.fromEntries(Object.entries(SHEETS).map(([k, v]) => [k, { label: v.label, views: v.views }])), motions: Object.fromEntries(Object.entries(MOTIONS).map(([k, v]) => [k, { label: v.label, loop: v.loop, frames: v.frames, seconds: v.seconds, text: v.text }])) }));
h('local:status', () => local.status());
h('cutout:models', () => modelList());
h('cutout:download', (id) => ensureModel(id).then(() => modelList()));

h('projects:list', () => lib.list().map((p) => ({ ...p, cover: fileUrl(p.cover, p.updatedAt) })));
h('projects:create', (name) => { const p = lib.create(name); settings.lastProject = p.id; saveSettings(); return withUrls(p); });
h('projects:open', (id) => { const p = lib.find(id); settings.lastProject = p.id; saveSettings(); return withUrls(p); });
h('projects:rename', (id, name) => lib.rename(id, name));
h('projects:reveal', (id) => { shell.openPath(id ? lib.find(id).dir : projectsRoot()); return true; });
h('projects:remove', async (id) => { const p = lib.find(id); await shell.trashItem(p.dir); if (settings.lastProject === p.id) { settings.lastProject = null; saveSettings(); } return true; });
h('asset:update', (pid, id, patch) => { const p = lib.find(pid); p.update(id, patch); return withUrls(p); });
h('asset:remove', async (pid, ids) => { const p = lib.find(pid); for (const id of [].concat(ids)) p.remove(id); try { const tr = path.join(p.dir, '.trash'); if (fs.existsSync(tr)) { for (const f of fs.readdirSync(tr)) await shell.trashItem(path.join(tr, f)).catch(() => {}); } } catch {} return withUrls(p); });
h('asset:reveal', (pid, id) => { const p = lib.find(pid); const a = p.data.assets.find((x) => x.id === id); const an = p.data.animations.find((x) => x.id === id); shell.showItemInFolder(a ? p.abs(a.file) : p.abs(an.frames[0])); return true; });
h('asset:copy', (pid, id) => { const p = lib.find(pid); const a = p.asset(id); clipboard.writeImage(nativeImage.createFromPath(p.abs(a.file))); return true; });

const run = (fn) => (r) => fn(r, 'you');
h('pipe:generate', run((r) => pipe.generate(r)));
h('pipe:cutout', run((r) => pipe.removeBackground(r)));
h('pipe:sheet', run((r) => pipe.characterSheet(r)));
h('pipe:animate', run((r) => pipe.animate(r)));
h('pipe:split', run((r) => pipe.split(r)));
h('pipe:previewSplit', (r) => pipe.previewSplit(r));
h('pipe:editAnimation', (r) => pipe.editAnimation(r));
h('pipe:animFromPictures', (r) => pipe.animFromPictures(r));
h('pipe:exportAnimation', (r) => pipe.exportAnimation(r));
h('pipe:exportAsset', (r) => pipe.exportAsset(r));
h('pipe:import', (r) => pipe.importFiles(r));
h('pipe:addPicture', (r) => pipe.addPicture(r));
h('pipe:cutSheet', (r) => { const p = lib.find(r.project); const out = pipe.cutSheet(p, p.asset(r.asset), { names: r.names, expect: r.expect }); send('changed', { project: p.id }); return out; });
h('jobs:list', () => pipe.jobList());
h('jobs:stop', (id) => pipe.stop(id));

h('dialog:import', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pictures and clips', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'mp4', 'webm', 'mov', 'm4v'] }] }); return r.canceled ? null : r.filePaths; });
h('dialog:folder', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
h('shell:reveal', (p) => { shell.showItemInFolder(p); return true; });
h('shell:open', (p) => (/^https?:/.test(p) ? shell.openExternal(p) : shell.openPath(p)));

// plugin & Ask
h('connectors:status', () => connectors.connectorStatus());
h('connectors:desktop', () => connectors.connectDesktop());
h('connectors:code', () => connectors.connectCode());
h('connectors:codex', () => connectors.connectCodex());
let asking = null;
h('ask:start', async (prompt) => {
  if (asking) throw new Error('Claude is already working. Stop it first.');
  connectors.installScript(); const entry = connectors.connectorStatus().entry; const ctl = new AbortController(); asking = ctl;
  let pn = ''; try { pn = settings.lastProject ? lib.find(settings.lastProject).name : ''; } catch {}
  const full = `${prompt}\n\n(You're inside the Cel app${pn ? `, in the project "${pn}"` : ''}. The user is watching new pictures appear. Read cel_guide first if you haven't. Things you make cost the user's fal.ai credits, so keep counts small. Keep your final message short.)`;
  try { return await ai.askAgent({ prompt: full, entry, cwd: path.join(USER, 'ask'), signal: ctl.signal, provider: settings.askProvider, onEvent: (ev) => send('ask:event', ev) }); }
  finally { asking = null; }
});
h('ask:stop', () => { if (asking) asking.abort(); asking = null; return true; });

// ───────────────────────── cel:// — the app's files, project files, cut-out models (cross-origin isolated so WASM can use every core)
const RENDERER = path.join(__dirname);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.onnx': 'application/octet-stream', '.woff2': 'font/woff2' };
function serveFile(file, roots, range) {
  const r = path.resolve(file); if (!roots.some((root) => r.startsWith(path.resolve(root) + path.sep))) return new Response('Forbidden', { status: 403 });
  let st; try { st = fs.statSync(r); } catch { return new Response('Not found', { status: 404 }); } if (st.isDirectory()) return new Response('Not found', { status: 404 });
  const headers = { 'Content-Type': MIME[path.extname(r).toLowerCase()] || 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless', 'Cross-Origin-Resource-Policy': 'same-origin', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  const m = range && /bytes=(\d*)-(\d*)/.exec(range); const size = st.size;
  if (m) { const start = m[1] ? +m[1] : Math.max(0, size - +m[2]); const end = m[1] && m[2] ? Math.min(size - 1, +m[2]) : size - 1; if (start >= size) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } }); headers['Content-Range'] = `bytes ${start}-${end}/${size}`; headers['Content-Length'] = String(end - start + 1); return new Response(require('stream').Readable.toWeb(fs.createReadStream(r, { start, end })), { status: 206, headers }); }
  headers['Content-Length'] = String(size); return new Response(require('stream').Readable.toWeb(fs.createReadStream(r)), { status: 200, headers });
}
function serveProtocol() {
  protocol.handle('cel', (req) => {
    const u = new URL(req.url); const rel = decodeURIComponent(u.pathname);
    if (u.host !== 'app') return new Response('not found', { status: 404 });
    if (rel.startsWith('/@file/')) return serveFile(rel.slice('/@file/'.length), [projectsRoot(), USER], req.headers.get('range'));
    if (rel.startsWith('/@models/')) { const id = rel.split('/')[2]; const f = modelFile(id); return f ? serveFile(f, modelDirs()) : new Response('Not found', { status: 404 }); }
    return serveFile(path.join(RENDERER, rel), [RENDERER]);
  });
}

// ───────────────────────── lifecycle
app.on('second-instance', (e, argv) => { if (!argv.includes('--hidden')) showWindow(); });
app.on('activate', () => showWindow());
app.on('will-quit', () => connectors.stopBridge());
app.on('window-all-closed', () => { if (!IS_MAC) app.quit(); });
app.whenReady().then(() => {
  try { if (IS_MAC && app.getLoginItemSettings().wasOpenedAsHidden) startHidden = true; } catch {}
  serveProtocol(); applyTheme(); appMenu();
  connectors.startBridge((name, args, client) => { send('ai:client', client); return handle(name, args, client); }, (st) => send('bridge:status', st));
  connectors.refreshInstalled();
  createWindow();
  if (startHidden && IS_MAC && app.dock) app.dock.hide();
});
module.exports = { handle };
