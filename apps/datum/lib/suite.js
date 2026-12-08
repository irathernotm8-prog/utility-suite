// Datum — the Utility Suite link: other suite apps (Cadence, Trace) call Datum's tools, and Datum calls theirs.
// lib/suitelink.js is an unchanged copy of tools/suitelink.js from the Utility Package.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { app } = require('electron');
const { serve, connect } = require('./suitelink');

const links = new Map();
const linkTo = (id) => { if (!links.has(id)) links.set(id, connect(id, { retryMs: 1500, timeout: 10 * 60 * 1000 })); return links.get(id); };
const waitUp = (link, ms) => new Promise((res) => { if (link.up) return res(true); const t = setTimeout(() => { link.off('up', on); res(false); }, ms); const on = () => { clearTimeout(t); res(true); }; link.once('up', on); link.poke(); });

// where a suite app is installed (Utility Hub puts them in Applications, or Programs\Utility Suite on Windows)
function findApp(name) {
  const env = process.env[`DATUM_LAUNCH_${name.toUpperCase()}`];
  if (env) { try { return JSON.parse(env); } catch { return { exec: env, args: [] }; } }
  if (process.platform === 'darwin') {
    for (const d of ['/Applications', path.join(os.homedir(), 'Applications')]) { const p = path.join(d, `${name}.app`); if (fs.existsSync(p)) return { mac: p }; }
  } else if (process.platform === 'win32') {
    const la = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    for (const p of [path.join(la, 'Programs', 'Utility Suite', name, `${name}.exe`), path.join(la, 'Programs', name, `${name}.exe`), path.join(la, 'Programs', name.toLowerCase(), `${name}.exe`)]) if (fs.existsSync(p)) return { exec: p, args: [] };
  }
  return null;
}
function launch(name, { hidden = false } = {}) {
  const a = findApp(name);
  if (!a) throw new Error(`${name} isn’t installed on this computer. Install it from Utility Hub.`);
  if (a.mac) spawn('open', [...(hidden ? ['-g'] : []), '-a', a.mac, ...(hidden ? ['--args', '--hidden'] : [])], { detached: true, stdio: 'ignore' }).unref();
  else spawn(a.exec, [...(a.args || []), ...(hidden ? ['--hidden'] : [])], { detached: true, stdio: 'ignore', env: { ...process.env, ...(a.env || {}) } }).unref();
}

// call another app, starting it if it isn't running
async function call(appName, fn, args = [], { hidden = true } = {}) {
  const id = appName.toLowerCase();
  const link = linkTo(id);
  if (!(await waitUp(link, 1200))) {
    launch(appName, { hidden });
    if (!(await waitUp(link, 45000))) throw new Error(`${appName} didn’t start. Open it once, then try again.`);
  }
  return link.call(fn, ...args);
}
async function status(appName) {
  const link = linkTo(appName.toLowerCase());
  const up = await waitUp(link, 600);
  return { running: up, installed: up || !!findApp(appName), version: up && link.info ? link.info.version : null };
}

// Datum's own end: every tool the AI plugin has, for the other suite apps
function start(handle) {
  const SUITE_TOOLS = null; // all of them
  const server = serve('datum', {
    version: app.getVersion(),
    calls: {
      run: (name, args) => (SUITE_TOOLS && !SUITE_TOOLS.includes(name) ? { content: [{ type: 'text', text: 'Not available on the suite link' }], isError: true } : handle(String(name), args || {}, 'Utility Suite')),
      tools: () => require('../mcp/tools').TOOLS.map((t) => t.name),
      // Cadence started Datum in the background for a job: it may close it again, never a window someone is using
      quit: () => { const { BrowserWindow } = require('electron'); if (BrowserWindow.getAllWindows().some((w) => w.isVisible())) return false; setTimeout(() => app.quit(), 300); return true; },
    },
    onError: (e) => console.warn('suite link', e.message),
  });
  app.on('will-quit', () => { server.close(); for (const l of links.values()) l.stop(); });
  return server;
}

module.exports = { start, call, status, launch, findApp };
