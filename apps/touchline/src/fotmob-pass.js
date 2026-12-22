// Touchline — "Sync with FotMob".
//
// Since Dec 2026 FotMob only answers its API after a Cloudflare Turnstile check
// that runs in a real browser and proves a person is there. Touchline doesn't
// get around that check. Instead, when you click Sync, it opens fotmob.com in an
// ordinary visible window (its own browser session), you pass the check there
// as you would in Chrome, and FotMob issues its `turnstile_verified` pass for
// that session. Touchline then makes its FotMob requests from the same session
// until the pass runs out (FotMob decides how long: up to 7 days) or FotMob
// asks again. Without a pass, everything comes from ESPN.
'use strict';
const { BrowserWindow, session } = require('electron');

const PARTITION = 'persist:fotmob';
const COOKIE = 'turnstile_verified';
const TTL = { s: 7 * 86400e3, g: 86400e3 };

let ses = null;
let state = { valid: false, expiresAt: null, syncedAt: null, rejected: false };
let onChange = () => {};
let syncWin = null;

/** fotmob.com's own reading of the cookie: "3.<issued seconds>.<s|g>.<…>.<…>" */
function expiryOf(cookie) {
  const parts = String(cookie?.value || '').split('.');
  let exp = null;
  if (parts.length === 5 && parts[0] === '3' && TTL[parts[2]]) exp = Number(parts[1]) * 1000 + TTL[parts[2]];
  if (cookie?.expirationDate) exp = exp ? Math.min(exp, cookie.expirationDate * 1000) : cookie.expirationDate * 1000;
  return exp;
}

function chromeUA(s) {
  return s.getUserAgent().replace(/\s(Electron|touchline|Touchline)\/\S+/g, '');
}

async function readCookie() {
  try {
    const list = await ses.cookies.get({ name: COOKIE });
    const c = list.find((x) => /fotmob\.com$/.test(x.domain.replace(/^\./, '')));
    return c || null;
  } catch { return null; }
}

function set(next) {
  const before = JSON.stringify(status());
  state = { ...state, ...next };
  if (JSON.stringify(status()) !== before) onChange(status());
}

async function refresh() {
  const c = await readCookie();
  const exp = c ? expiryOf(c) : null;
  set({ valid: !!exp && exp > Date.now() && !state.rejected, expiresAt: exp });
}

function init(changed) {
  onChange = changed || onChange;
  ses = session.fromPartition(PARTITION);
  ses.setUserAgent(chromeUA(ses));
  ses.cookies.on('changed', (_e, cookie, _cause, removed) => {
    if (cookie.name !== COOKIE) return;
    if (removed) { refresh(); return; }
    const exp = expiryOf(cookie);
    if (exp && exp > Date.now()) {
      set({ valid: true, expiresAt: exp, syncedAt: Date.now(), rejected: false });
      if (syncWin && !syncWin.isDestroyed()) {
        const w = syncWin;
        w.setTitle('Synced with FotMob · you can close this window');
        setTimeout(() => { if (!w.isDestroyed()) w.close(); }, 1600);
      }
    }
  });
  refresh();
  setInterval(refresh, 10 * 60 * 1000); // notice when the pass runs out
}

function status() {
  const valid = !!state.valid && !!state.expiresAt && state.expiresAt > Date.now();
  return { valid, expiresAt: state.expiresAt, syncedAt: state.syncedAt, needsSync: !valid, rejected: state.rejected };
}

/** Open fotmob.com so the person can pass FotMob's check. Resolves when the window closes. */
function openSync(parent) {
  if (syncWin && !syncWin.isDestroyed()) { syncWin.show(); syncWin.focus(); return Promise.resolve(status()); }
  return new Promise((resolve) => {
    syncWin = new BrowserWindow({
      width: 1100, height: 820, minWidth: 600, minHeight: 500, title: 'Sync with FotMob · complete the check on the page',
      parent: undefined, show: true, autoHideMenuBar: true,
      webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    syncWin.on('page-title-updated', (e) => e.preventDefault());
    syncWin.webContents.setWindowOpenHandler(({ url }) => (/^https:\/\/([a-z0-9-]+\.)*(fotmob\.com|cloudflare\.com)\//.test(url) ? { action: 'allow' } : { action: 'deny' }));
    syncWin.loadURL('https://www.fotmob.com/');
    syncWin.on('closed', async () => { syncWin = null; await refresh(); resolve(status()); if (parent && !parent.isDestroyed()) parent.focus(); });
  });
}

/** FotMob answered "check again": stop using the pass until the next sync. */
function invalidate() { set({ valid: false, rejected: true }); }

async function disconnect() {
  try { await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'cachestorage'] }); } catch {}
  set({ valid: false, expiresAt: null, syncedAt: null, rejected: false });
}

/** FotMob API requests go through the synced session, so its cookies and browser identity match. */
function fetchWith(url, init = {}) {
  const headers = { ...(init.headers || {}) };
  delete headers['user-agent'];
  return ses.fetch(url, { ...init, headers, credentials: 'include' });
}

module.exports = { init, status, openSync, invalidate, disconnect, fetch: fetchWith, expiryOf, chromeUA, PARTITION };
