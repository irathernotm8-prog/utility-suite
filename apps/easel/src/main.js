// Easel — main process: the window, drawings on disk, settings, the Claude/Codex plugin bridge and Ask Claude.
// The drawing engine and the AI tools run in the window (src/renderer); main forwards tool calls to it.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, Menu, protocol, net, clipboard, nativeImage } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { Library, readJSON, writeJSON, fromDataUrl, safe } = require('./library');
const connectors = require('./connectors');
const ai = require('./ai');
const { TOOLS } = require('../mcp/tools');
const { guide } = require('./guide');

const IS_MAC = process.platform === 'darwin';
if (process.env.EASEL_USER_DATA) app.setPath('userData', process.env.EASEL_USER_DATA);
app.setName('Easel');
if (process.platform === 'win32') app.setAppUserModelId('com.bilal.easel');
let startHidden = process.argv.includes('--hidden');
const openArg = () => process.argv.find((a) => /\.easel$/i.test(a) || (a.endsWith('easel.json')));
if (!process.env.EASEL_E2E && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.commandLine.appendSwitch('enable-unsafe-swiftshader'); // face finding uses WebGL; keeps it working without a GPU

protocol.registerSchemesAsPrivileged([{ scheme: 'easel', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

// ───────────────────────── settings & library
const USER = app.getPath('userData');
const SETTINGS = path.join(USER, 'settings.json');
const DEFAULTS = { theme: 'system', drawingsDir: '', lastDrawing: null, askProvider: 'auto', recentColors: ['#1b1a22', '#ffffff', '#e8b896', '#ff6f61', '#ffc94a', '#4fb7a8', '#4a7bd6', '#8a5cc2'], brush: 'ink', stabilizer: 0.4, onboarded: false };
let settings = { ...DEFAULTS, ...readJSON(SETTINGS, {}) };
const saveSettings = () => writeJSON(SETTINGS, settings);
const drawingsRoot = () => settings.drawingsDir || process.env.EASEL_DRAWINGS || path.join(app.getPath('documents'), 'Easel');
const lib = new Library(drawingsRoot());

let win = null;
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };

// ───────────────────────── the plugin bridge: tool calls run in the window, one at a time
let seq = 0; const waiting = new Map(); let queue = Promise.resolve();
ipcMain.on('agent:reply', (e, { id, result }) => { const w = waiting.get(id); if (w) { waiting.delete(id); w(result); } });
function inWindow(name, args, client) {
  const run = () => new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve({ content: [{ type: 'text', text: 'Easel’s window isn’t open.' }], isError: true });
    const id = ++seq; const t = setTimeout(() => { if (waiting.has(id)) { waiting.delete(id); resolve({ content: [{ type: 'text', text: 'Easel took too long to answer.' }], isError: true }); } }, 600000);
    waiting.set(id, (r) => { clearTimeout(t); resolve(r); });
    send('agent:call', { id, name, args, client });
  });
  const p = queue.then(run, run); queue = p.catch(() => {}); return p;
}
let windowReady = null; let markReady;
function resetReady() { windowReady = new Promise((r) => { markReady = r; }); }
resetReady();
ipcMain.on('window:ready', () => markReady());
async function handle(name, args = {}, client = 'Claude') {
  if (!TOOLS.some((t) => t.name === name)) return { content: [{ type: 'text', text: 'Unknown tool: ' + name }], isError: true };
  if (!win || win.isDestroyed()) { createWindow(); }
  await windowReady;
  if (name === 'easel_guide') { const st = await inWindow('get_state', {}, client); let doc = null; try { doc = JSON.parse(st.content[0].text).drawing; } catch {} return { content: [{ type: 'text', text: guide({ doc, brushes: BRUSHES_INFO }) }] }; }
  if (name === 'list_drawings') return { content: [{ type: 'text', text: JSON.stringify(lib.list().map(({ id, name, w, h, layers, updatedAt }) => ({ id, name, size: `${w}×${h}`, layers, updated: new Date(updatedAt).toISOString() })), null, 1) }] };
  return inWindow(name, args, client);
}
const BRUSHES_INFO = { pencil: { size: 6, opacity: 0.85 }, ink: { size: 8, opacity: 1 }, brush: { size: 18, opacity: 1 }, marker: { size: 22, opacity: 0.55 }, airbrush: { size: 60, opacity: 0.6 }, watercolor: { size: 40, opacity: 0.45 }, smudge: { size: 34, opacity: 0.7 }, eraser: { size: 30, opacity: 1 } };

// ───────────────────────── window
function createWindow() {
  resetReady();
  win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1040, minHeight: 660, show: false, title: 'Easel',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0e0d12' : '#f4f2ee',
    titleBarStyle: IS_MAC ? 'hiddenInset' : 'hidden',
    titleBarOverlay: IS_MAC ? undefined : { color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#ecebf2' : '#1b1a22', height: 44 },
    trafficLightPosition: { x: 16, y: 15 },
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  win.loadURL('easel://app/renderer/index.html');
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  nativeTheme.on('updated', () => { if (!IS_MAC && win && !win.isDestroyed()) try { win.setTitleBarOverlay({ symbolColor: nativeTheme.shouldUseDarkColors ? '#ecebf2' : '#1b1a22' }); } catch {} });
}
function showWindow() { if (IS_MAC && app.dock) app.dock.show(); startHidden = false; if (!win || win.isDestroyed()) { createWindow(); return; } win.show(); win.focus(); }
function applyTheme() { nativeTheme.themeSource = ['light', 'dark'].includes(settings.theme) ? settings.theme : 'system'; }
function appMenu() {
  const cmd = (c) => () => { showWindow(); send('menu', c); };
  const t = [
    ...(IS_MAC ? [{ role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, { label: 'Settings…', accelerator: 'Cmd+,', click: cmd('settings') }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [{ label: 'New drawing…', accelerator: 'CmdOrCtrl+N', click: cmd('new') }, { label: 'All drawings', accelerator: 'CmdOrCtrl+O', click: cmd('home') }, { type: 'separator' }, { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: cmd('export') }, { label: 'Timelapse video…', click: cmd('timelapse') }, { type: 'separator' }, IS_MAC ? { role: 'close' } : { role: 'quit' }] },
    { label: 'Edit', submenu: [{ label: 'Undo', accelerator: 'CmdOrCtrl+Z', click: cmd('undo') }, { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', click: cmd('redo') }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ label: 'Fit to window', accelerator: 'CmdOrCtrl+0', click: cmd('fit') }, { label: 'Actual size', accelerator: 'CmdOrCtrl+1', click: cmd('actual') }, { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', click: cmd('zoomIn') }, { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: cmd('zoomOut') }, { type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

// ───────────────────────── IPC
function h(ch, fn) { ipcMain.handle(ch, async (e, ...a) => { try { return { ok: true, data: await fn(...a) }; } catch (err) { return { ok: false, error: err.message || String(err) }; } }); }

h('app:info', () => ({ version: app.getVersion(), platform: process.platform, home: os.homedir(), userData: USER, drawingsRoot: drawingsRoot(), downloads: app.getPath('downloads'), openFile: openArg() || null }));
h('settings:get', () => settings);
h('settings:set', (patch) => { settings = { ...settings, ...patch }; saveSettings(); if ('theme' in patch) applyTheme(); if ('drawingsDir' in patch) lib.setRoot(drawingsRoot()); return settings; });

h('drawings:list', () => lib.list().map((d) => ({ ...d, thumb: d.thumb ? `easel://app/@file/${encodeURIComponent(d.thumb)}?t=${d.updatedAt}` : null })));
h('drawings:create', (doc) => { const d = lib.create(doc); settings.lastDrawing = doc.id; saveSettings(); return { dir: d }; });
h('drawings:load', (id) => { const r = lib.load(lib.find(id)); settings.lastDrawing = r.doc.id; saveSettings(); return r; });
h('drawings:save', (id, payload) => lib.save(id, payload));
h('drawings:rename', (id, name) => lib.rename(id, name));
h('drawings:remove', async (id) => { const d = lib.dir(id); await shell.trashItem(d); lib.scan(); if (settings.lastDrawing === id) { settings.lastDrawing = null; saveSettings(); } return true; });
h('drawings:duplicate', (id) => { const src = lib.load(id); const doc = { ...src.doc, id: 'd' + Date.now().toString(36), name: src.doc.name + ' copy', createdAt: Date.now() }; const d = lib.create(doc); fs.cpSync(path.join(src.dir, 'layers'), path.join(d, 'layers'), { recursive: true }); fs.cpSync(path.join(src.dir, 'refs'), path.join(d, 'refs'), { recursive: true }); try { fs.copyFileSync(path.join(src.dir, 'thumb.png'), path.join(d, 'thumb.png')); } catch {} lib.scan(); return doc.id; });
h('drawings:reveal', (id) => { shell.openPath(id ? lib.dir(id) : drawingsRoot()); return true; });
h('refs:add', (id, file) => lib.addRef(id, file));
h('refs:addData', (id, name, url) => lib.addRefData(id, name, url));
h('refs:url', (id, file) => `easel://app/@file/${encodeURIComponent(lib.refPath(id, file))}`);
h('chars:list', () => lib.characters().map((c) => ({ ...c, sheetUrl: c.sheet ? `easel://app/@file/${encodeURIComponent(c.sheet)}?t=${c.updatedAt}` : null })));
h('chars:get', (name) => { const c = lib.character(name); return { ...c, sheetData: c.sheet ? 'data:image/png;base64,' + fs.readFileSync(c.sheet).toString('base64') : null, sheetUrl: c.sheet ? `easel://app/@file/${encodeURIComponent(c.sheet)}?t=${c.updatedAt}` : null }; });
h('chars:save', (c) => lib.saveCharacter(c));

// export: a data URL (or bytes) to a file; dest can be a folder, a file, or empty (Downloads)
function outFile(dest, base, ext) {
  let f;
  if (dest && path.extname(dest)) f = dest;
  else { const dir = dest || app.getPath('downloads'); fs.mkdirSync(dir, { recursive: true }); let n = path.join(dir, `${safe(base)}.${ext}`), i = 2; while (fs.existsSync(n)) n = path.join(dir, `${safe(base)} ${i++}.${ext}`); f = n; }
  fs.mkdirSync(path.dirname(f), { recursive: true }); return f;
}
h('export:write', ({ data, dest, base, ext }) => { const f = outFile(dest, base, ext); fs.writeFileSync(f, typeof data === 'string' ? fromDataUrl(data) : Buffer.from(data)); return f; });
h('export:ask', async ({ base, ext }) => { const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), `${safe(base)}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] }); return r.canceled ? null : r.filePath; });
h('dialog:pictures', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'heic', 'avif'] }] }); return r.canceled ? null : r.filePaths; });
h('dialog:folder', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
h('shell:reveal', (p) => { shell.showItemInFolder(p); return true; });
h('shell:open', (p) => (/^https?:/.test(p) ? shell.openExternal(p) : shell.openPath(p)));
h('clipboard:image', (url) => { clipboard.writeImage(nativeImage.createFromDataURL(url)); return true; });
h('file:exists', (p) => fs.existsSync(p));

// plugin & Ask
h('connectors:status', () => connectors.connectorStatus());
h('connectors:desktop', () => connectors.connectDesktop());
h('connectors:code', () => connectors.connectCode());
h('connectors:codex', () => connectors.connectCodex());
h('ai:status', () => ({ claude: ai.cli('claude'), codex: ai.cli('codex') }));
let asking = null;
h('ask:start', async (prompt, ctx = {}) => {
  if (asking) throw new Error('Claude is already drawing. Stop it first.');
  connectors.installScript(); const entry = connectors.connectorStatus().entry; const ctl = new AbortController(); asking = ctl;
  const full = `${prompt}\n\n(You're inside the Easel app${ctx.name ? `, in the drawing "${ctx.name}"` : ''}${ctx.selection ? `; the selected layer is "${ctx.selection}"` : ''}. The user is watching the canvas. Read easel_guide first if you haven't. Keep your final message short.)`;
  try { return await ai.askAgent({ prompt: full, entry, cwd: path.join(USER, 'ask'), signal: ctl.signal, provider: settings.askProvider, onEvent: (ev) => send('ask:event', ev) }); }
  finally { asking = null; }
});
h('ask:stop', () => { if (asking) asking.abort(); asking = null; return true; });

// ───────────────────────── the easel:// protocol: the app's own files, and drawing files (thumbnails, references)
function serveProtocol() {
  const root = path.join(__dirname);
  protocol.handle('easel', (req) => {
    const u = new URL(req.url);
    if (u.host === 'app' && u.pathname.startsWith('/@file/')) { // drawing files, same origin as the app so pictures can be read back
      const p = path.normalize(decodeURIComponent(u.pathname.slice('/@file/'.length)));
      const okRoots = [drawingsRoot(), USER];
      if (!okRoots.some((r) => p.startsWith(path.normalize(r)))) return new Response('no', { status: 403 });
      return net.fetch(pathToFileURL(p).toString());
    }
    if (u.host === 'app') {
      const p = path.normalize(path.join(root, decodeURIComponent(u.pathname)));
      if (!p.startsWith(root)) return new Response('no', { status: 403 });
      return net.fetch(pathToFileURL(p).toString());
    }
    return new Response('not found', { status: 404 });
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
