// Datum — main-process side of Sources: fetching web links, APIs and Lumen, the keys those need (encrypted with the
// system keychain, never sent to the window or saved in a project), and the data library of snapshots.
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { app, ipcMain, safeStorage, net, shell } = require('electron');
const sources = require('./sources');
const library = require('./library');

const ud = (...p) => path.join(app.getPath('userData'), ...p);
const readJson = (fp, dflt) => { try { return JSON.parse(fs.readFileSync(fp, 'utf8')); } catch { return dflt; } };
const writeJson = (fp, v, mode) => { fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, JSON.stringify(v, null, 2), mode ? { mode } : undefined); };

// ---------------- settings
const settingsFile = () => ud('datum-settings.json');
const settings = () => ({ libraryDir: path.join(app.getPath('documents'), 'Datum Library'), ...readJson(settingsFile(), {}) });
const setSettings = (patch) => { const s = { ...settings(), ...patch }; writeJson(settingsFile(), s); return s; };

// ---------------- keys
const keysFile = () => ud('source-keys.json');
const enc = (v) => (safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(v).toString('base64') : 'p:' + Buffer.from(v).toString('base64'));
const dec = (v) => { try { return v.startsWith('p:') ? Buffer.from(v.slice(2), 'base64').toString() : safeStorage.decryptString(Buffer.from(v, 'base64')); } catch { return null; } };
const keys = () => readJson(keysFile(), {});
const secret = (name) => { const k = keys()[name]; return k ? dec(k.v) : null; };

// Electron's fetch uses the system proxy and certificates (company networks), Node's is the fallback in tests
const fetchImpl = (url, init) => (net && net.fetch ? net.fetch(url, { ...init, bypassCustomProtocolHandlers: true }) : fetch(url, init));

function setup() {
  const lib = library.create(() => settings().libraryDir);
  const h = (ch, fn) => ipcMain.handle(ch, (_e, ...a) => fn(...a));

  h('source:fetch', async (src) => {
    const t = await sources.fetchSource(src, {
      fetchImpl, secrets: secret,
      // an Excel file from the web: saved in Datum's cache and read by the window like any workbook
      importXlsx: async (buf) => { const fp = ud('source-cache', `${String(src.id || 'link').replace(/[^\w-]/g, '')}.xlsx`); await fsp.mkdir(path.dirname(fp), { recursive: true }); await fsp.writeFile(fp, buf); return { header: [], rows: [], file: fp }; }
    });
    return t;
  });
  h('source:lumen-info', () => sources.lumenInfo());
  h('source:keys', () => Object.entries(keys()).map(([name, k]) => ({ name, savedAt: k.at, hint: k.hint })));
  h('source:set-key', (name, value) => {
    name = String(name || '').trim();
    if (!/^[\w .-]{1,40}$/.test(name)) throw new Error('Key names can use letters, numbers, spaces, dots and dashes');
    const all = keys();
    if (value == null || value === '') delete all[name];
    else all[name] = { v: enc(String(value)), at: Date.now(), hint: String(value).length > 8 ? '…' + String(value).slice(-4) : '' };
    writeJson(keysFile(), all, 0o600);
    return true;
  });

  h('library:settings', () => settings());
  h('library:set', (patch) => setSettings({ libraryDir: patch && patch.libraryDir ? String(patch.libraryDir) : settings().libraryDir }));
  h('library:snapshot', (id, name, table, meta) => lib.snapshot(id, name, table, meta));
  h('library:list', (id) => lib.list(id));
  h('library:read', (id, file) => lib.read(id, file));
  h('library:reveal', async (id) => { const l = id ? await lib.list(id) : null; const d = (l && l.dir) || settings().libraryDir; await fsp.mkdir(d, { recursive: true }).catch(() => {}); return shell.openPath(d); });
  return { fetch: (src) => sources.fetchSource(src, { fetchImpl, secrets: secret }) };
}

module.exports = { setup, settings };
