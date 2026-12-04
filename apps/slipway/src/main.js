const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const repo = require('./repo');

let win = null;
let task = null; // { kind, controller } — one tool run at a time
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const settings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
const saveSettings = (s) => { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); };
function root() {
  const s = settings();
  if (repo.isPackageRoot(s.root)) return s.root;
  if (repo.isPackageRoot(repo.DEFAULT_ROOT)) return repo.DEFAULT_ROOT;
  return null;
}
const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1120, height: 760, minWidth: 880, minHeight: 600, show: false,
    title: 'Slipway', backgroundColor: dark ? '#1a1e23' : '#e6e9ec',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 18, y: 19 },
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('focus', () => send('window:focus'));
  win.on('close', (e) => {
    if (task?.kind !== 'publish') return;
    const r = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Keep publishing', 'Stop and quit'], defaultId: 0, cancelId: 0, message: 'A publish is still running.', detail: 'Stopping now can leave a partly published update. The next publish picks up where this one stopped, and the lock clears itself after 3 hours (or with Clear lock).' });
    if (r === 0) e.preventDefault(); else task.controller.abort();
  });
}

async function runTask(kind, args) {
  const r0 = root();
  if (!r0) return { code: 1, message: 'Pick the Utility Package folder first.' };
  if (task) return { code: 1, message: `Busy: ${task.kind} is still running.` };
  const controller = new AbortController();
  task = { kind, controller };
  send('task:start', kind);
  try {
    const r = await repo.runTool(r0, args, { signal: controller.signal, onLine: (line, isErr) => send('task:line', { kind, line, isErr }) });
    const message = r.code === 0 ? '' : repo.lastLine(r.err) || repo.lastLine(r.out) || 'It stopped without saying why.';
    return { code: r.code, message, cancelled: controller.signal.aborted };
  } finally {
    task = null;
    send('task:end', kind);
  }
}

ipcMain.handle('state:get', () => {
  const r = root();
  return { root: r, defaultRoot: repo.DEFAULT_ROOT, machine: os.hostname().replace(/\.local$/i, ''), platform: process.platform, tools: repo.tools(), version: app.getVersion(), busy: task?.kind || null };
});
ipcMain.handle('root:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose the Utility Package folder', properties: ['openDirectory'], defaultPath: path.dirname(repo.DEFAULT_ROOT) });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const dir = r.filePaths[0];
  if (!repo.isPackageRoot(dir)) return { ok: false, message: 'That folder doesn\'t have tools/utility.mjs and suite.json in it.' };
  saveSettings({ ...settings(), root: dir });
  return { ok: true, root: dir };
});
ipcMain.handle('repo:clone', async (_e, dest) => {
  if (task) return { code: 1, message: 'Busy.' };
  const target = dest || repo.DEFAULT_ROOT;
  task = { kind: 'clone', controller: new AbortController() };
  try {
    const r = await repo.cloneRepo(target, (line) => send('task:line', { kind: 'clone', line }));
    if (r.code === 0) saveSettings({ ...settings(), root: target });
    return { code: r.code, message: r.err, root: target };
  } finally { task = null; }
});
ipcMain.handle('check:run', async () => {
  const r0 = root();
  if (!r0) return { error: 'no-root' };
  return repo.check(r0);
});
ipcMain.handle('sync:run', () => runTask('sync', ['sync']));
ipcMain.handle('publish:run', (_e, apps) => runTask('publish', ['publish', ...(apps && apps.length ? ['--apps', apps.join(',')] : [])]));
ipcMain.handle('publish:dry', (_e, apps) => runTask('dry-run', ['publish', '--dry-run', ...(apps && apps.length ? ['--apps', apps.join(',')] : [])]));
ipcMain.handle('lock:clear', async () => {
  const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', 'Clear lock'], defaultId: 0, cancelId: 0, message: 'Clear the publish lock?', detail: 'Only do this if the other Mac\'s publish crashed or was stopped. If it is still running, both publishes could overwrite each other\'s updates.' });
  if (r.response !== 1) return { code: 1, message: '', cancelled: true };
  return runTask('unlock', ['unlock']);
});
ipcMain.handle('task:cancel', () => { task?.controller.abort(); return true; });
ipcMain.handle('app:setVersion', (_e, id, version) => {
  try { return { ok: true, version: repo.setVersion(root(), id, version) }; } catch (e) { return { ok: false, message: e.message }; }
});
ipcMain.handle('app:bump', (_e, id, current, part) => {
  try { return { ok: true, version: repo.setVersion(root(), id, repo.bumpVersion(current, part)) }; } catch (e) { return { ok: false, message: e.message }; }
});
ipcMain.handle('app:note', async (_e, id, text) => {
  const r = await repo.runTool(root(), ['note', id, String(text || '').replace(/\s+/g, ' ').trim()]);
  return { ok: r.code === 0, message: repo.lastLine(r.err) };
});
ipcMain.handle('app:notes', (_e, name) => repo.notesFor(root(), name));
ipcMain.handle('app:changes', (_e, id) => {
  const r = repo.git(root(), ['status', '--porcelain', '-uall', '--', `apps/${id}`], { raw: true });
  return r.code === 0 ? r.out.split('\n').filter(Boolean).map((l) => ({ state: l.slice(0, 2).trim(), file: l.slice(3).replace(/^"|"$/g, '').replace(`apps/${id}/`, '') })) : [];
});
ipcMain.handle('git:commit', (_e, message) => {
  const r0 = root();
  const msg = String(message || '').trim();
  if (!msg) return { ok: false, message: 'Write a short description first.' };
  repo.git(r0, ['add', '-A']);
  const r = repo.git(r0, ['commit', '-q', '-m', msg]);
  return { ok: r.code === 0, message: r.code === 0 ? '' : repo.lastLine(r.err || r.out) };
});
ipcMain.handle('history:get', () => repo.history(root()));
ipcMain.handle('open:githubSetup', () => {
  const f = path.join(root() || repo.DEFAULT_ROOT, 'Set Up GitHub.command');
  if (!fs.existsSync(f)) return { ok: false, message: 'Set Up GitHub.command isn\'t in the Utility Package folder.' };
  shell.openPath(f);
  return { ok: true };
});
ipcMain.handle('open:path', (_e, rel) => { const r0 = root(); if (r0) shell.openPath(path.join(r0, rel || '')); });
ipcMain.handle('open:release', (_e, repoName) => shell.openExternal(`https://github.com/${repoName}/releases/tag/packages`));
ipcMain.handle('open:commit', (_e, repoName, hash) => /^[0-9a-f]{4,40}$/.test(hash) && shell.openExternal(`https://github.com/${repoName}/commit/${hash}`));

app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); }); });
app.on('window-all-closed', () => app.quit());
