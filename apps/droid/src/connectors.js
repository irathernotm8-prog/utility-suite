// Droid — the Claude / Codex plugin: installs Droid's MCP server into the Claude app, Claude Code and Codex, and
// runs the local bridge the MCP server talks to (127.0.0.1, random port, private token in the app-data folder).
// (Same design as Droid, Atrium and RO2.)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { app } = require('electron');

const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
let server = null, token = null, port = null, lastHello = 0, clientName = '', clients = {};

const bridgeFile = () => path.join(app.getPath('userData'), 'bridge.json');
const mcpDir = () => path.join(app.getPath('userData'), 'mcp');

function startBridge(handle, onStatus = () => {}) {
  token = crypto.randomBytes(24).toString('hex');
  server = http.createServer((req, res) => {
    const done = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.method !== 'POST') return done(405, { error: 'POST only' });
    if (req.headers.origin) return done(403, { error: 'no browsers' });
    const given = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /, '')); const want = Buffer.from(token);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return done(401, { error: 'bad token' });
    let body = ''; req.on('data', (c) => { body += c; if (body.length > 20e6) req.destroy(); });
    req.on('end', async () => {
      let msg; try { msg = JSON.parse(body || '{}'); } catch { return done(400, { error: 'bad json' }); }
      const was = connected();
      lastHello = Date.now(); if (msg.client) { clientName = msg.client; clients[msg.client] = Date.now(); }
      if (!was) onStatus(status());
      if (req.url === '/hello') return done(200, { ok: true, app: 'Droid', version: app.getVersion() });
      if (req.url === '/call') { try { done(200, await handle(msg.name, msg.args || {}, msg.client || clientName)); } catch (e) { done(200, { content: [{ type: 'text', text: 'Error: ' + (e.message || e) }], isError: true }); } return; }
      done(404, { error: 'not found' });
    });
  });
  server.requestTimeout = 0; server.headersTimeout = 60000;
  server.listen(0, '127.0.0.1', () => {
    port = server.address().port;
    fs.writeFileSync(bridgeFile(), JSON.stringify({ port, token, pid: process.pid, version: app.getVersion() }), { mode: 0o600 });
    try { fs.chmodSync(bridgeFile(), 0o600); } catch {}
  });
  setInterval(() => onStatus(status()), 15000).unref();
}
function stopBridge() { try { server && server.close(); } catch {} try { const b = JSON.parse(fs.readFileSync(bridgeFile(), 'utf8')); if (b.pid === process.pid) fs.unlinkSync(bridgeFile()); } catch {} }
const connected = () => Date.now() - lastHello < 45000;
const pretty = (n) => (/codex/i.test(n) ? 'Codex' : /claude[-_ ]?code/i.test(n) ? 'Claude Code' : n ? 'Claude' : '');
const status = () => ({ running: !!port, connected: connected(), client: pretty(clientName), lastSeen: lastHello || null, clients });

// ───────── finding the Claude Code / Codex command-line tools
function which(name) {
  const exts = IS_WIN ? ['.cmd', '.exe', '.bat', ''] : [''];
  const dirs = (process.env.PATH || '').split(path.delimiter).concat(IS_WIN ? [] : [path.join(os.homedir(), '.local', 'bin'), path.join(os.homedir(), '.claude', 'local'), '/opt/homebrew/bin', '/usr/local/bin']);
  for (const d of dirs) for (const e of exts) { const p = path.join(d, name + e); try { if (fs.statSync(p).isFile()) return p; } catch {} }
  return null;
}
const runCli = (bin, args, timeout = 30000) => new Promise((res, rej) => execFile(bin, args, { timeout, windowsHide: true, shell: IS_WIN && /\.(cmd|bat)$/i.test(bin) }, (e, out, err) => (e ? rej(new Error((err || e.message).toString().trim().split('\n').pop())) : res(out))));

// ───────── install the MCP script where the AI apps can always find it (outside the app bundle, survives updates)
function installScript() {
  fs.mkdirSync(mcpDir(), { recursive: true });
  for (const f of ['droid-mcp.js', 'tools.js']) {
    let src = path.join(__dirname, '..', 'mcp', f);
    const unpacked = src.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
    if (fs.existsSync(unpacked)) src = unpacked;
    fs.copyFileSync(src, path.join(mcpDir(), f));
  }
}
// What the AI apps run. Normally Droid's own program in Node mode (ELECTRON_RUN_AS_NODE). On a Mac that only works
// when Droid's program isn't inside a folder macOS guards (Downloads, Desktop, Documents, iCloud Drive, other drives):
// the Claude app has no permission there, so macOS refuses to start it and Claude just shows no plugin. That's the
// case when Droid runs from its source folder (npm start in ~/Downloads/Utility Package). Then use Node.js if this
// computer has it; otherwise say so in the AI tab.
function guarded(p) {
  if (!IS_MAC || !p) return false;
  const h = os.homedir();
  return ['Downloads', 'Desktop', 'Documents', path.join('Library', 'Mobile Documents'), path.join('Library', 'CloudStorage')].some((d) => p.startsWith(path.join(h, d) + path.sep)) || p.startsWith('/Volumes/');
}
let _node;
function findNode() {
  if (_node !== undefined) return _node;
  const h = os.homedir(); const c = [];
  const w = which('node'); if (w) c.push(w);
  c.push('/opt/homebrew/bin/node', '/usr/local/bin/node', path.join(h, '.volta', 'bin', 'node'));
  for (const base of [path.join(h, '.nvm', 'versions', 'node'), path.join(h, '.local', 'share', 'fnm', 'node-versions'), path.join(h, '.fnm', 'node-versions')]) {
    try { for (const v of fs.readdirSync(base).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) c.push(path.join(base, v, 'bin', 'node'), path.join(base, v, 'installation', 'bin', 'node')); } catch {}
  }
  if (IS_WIN) c.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'));
  _node = null;
  for (const p of c) {
    try {
      const real = fs.realpathSync(p); if (guarded(real)) continue;
      const v = require('child_process').execFileSync(p, ['-v'], { timeout: 5000, encoding: 'utf8', windowsHide: true }).trim();
      if (parseInt(v.replace(/^v/, ''), 10) >= 18) { _node = p; break; }
    } catch {}
  }
  return _node;
}
function runtime() {
  if (!guarded(process.execPath)) return { command: process.execPath, node: false, problem: null };
  const n = findNode();
  if (n) return { command: n, node: true, problem: null };
  return { command: process.execPath, node: false, problem: 'Droid is running from ' + (app.isPackaged ? process.execPath.split('.app/')[0] + '.app' : app.getAppPath()).replace(os.homedir(), '~') + ', a folder macOS doesn’t let the Claude app open, so Claude can’t start the plugin. Install Droid from Utility Hub (it goes into Applications) and connect again, or install Node.js.' };
}
function entry() {
  const r = runtime();
  const launch = app.isPackaged ? [process.execPath, '--hidden'] : [process.execPath, app.getAppPath(), '--hidden'];
  const env = { DROID_BRIDGE: bridgeFile(), DROID_LAUNCH: JSON.stringify(launch) };
  if (!r.node) env.ELECTRON_RUN_AS_NODE = '1';
  return { command: r.command, args: [path.join(mcpDir(), 'droid-mcp.js')], env };
}
// Start the plugin exactly the way an AI app will (same command, arguments and settings) and ask it for its tools.
// This is what "Connected" means in the AI tab: Droid saw it answer, not just that a settings file was written.
function verify() {
  const e = entry(); const r = runtime();
  return new Promise((resolve) => {
    let out = '', err = '', done = false;
    const finish = (res) => { if (done) return; done = true; try { ch.kill(); } catch {} resolve({ ...res, command: e.command, at: Date.now(), problem: r.problem }); };
    let ch;
    try { ch = require('child_process').spawn(e.command, e.args, { env: { ...process.env, ...e.env, DROID_LAUNCH: '[]' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); }
    catch (x) { return finish({ ok: false, error: 'Couldn’t start it: ' + x.message }); }
    const t = setTimeout(() => finish({ ok: false, error: 'It started but didn’t answer within 15 seconds.' + (err ? ' ' + err.trim().split('\n').pop() : '') }), 15000);
    ch.on('error', (x) => { clearTimeout(t); finish({ ok: false, error: 'Couldn’t start it: ' + x.message }); });
    ch.on('exit', (code) => { clearTimeout(t); finish({ ok: false, error: 'It stopped right away (code ' + code + ').' + (err ? ' ' + err.trim().split('\n').pop() : '') }); });
    ch.stderr.on('data', (d) => { err += d; });
    ch.stdout.on('data', (d) => {
      out += d;
      for (const line of out.split('\n')) { try { const m = JSON.parse(line); if (m.id === 2 && m.result && Array.isArray(m.result.tools)) { clearTimeout(t); return finish({ ok: !r.problem, tools: m.result.tools.length, error: r.problem }); } } catch {} }
    });
    const send = (o) => ch.stdin.write(JSON.stringify(o) + '\n');
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'droid-check', version: '1' } } });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  });
}
// Every config file the Claude app might read. The Microsoft Store (MSIX) install of Claude doesn't read
// %APPDATA%\Claude: Windows gives it a private copy under %LOCALAPPDATA%\Packages\Claude_<id>\LocalCache\Roaming\Claude.
// Droid writes to each one that exists, so it works with either install (and both, if a PC has both).
function claudeDesktopConfigs() {
  if (IS_MAC) return [path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json')];
  const roaming = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  const pkgs = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Packages');
  let store = [];
  try { store = fs.readdirSync(pkgs).filter((d) => /^(Claude|Anthropic)[^\\/]*_[a-z0-9]+$/i.test(d)).map((d) => path.join(pkgs, d, 'LocalCache', 'Roaming', 'Claude', 'claude_desktop_config.json')); } catch {}
  const list = [...store];
  if (!store.length || fs.existsSync(path.dirname(roaming))) list.push(roaming); // the regular install (or nothing installed yet)
  return list;
}
const claudeDesktopConfig = () => claudeDesktopConfigs()[0];
const claudeCodeConfig = () => path.join(os.homedir(), '.claude.json');
const codexConfig = () => path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml');
const q = (s) => `"${String(s).replace(/"/g, '\\"')}"`;

function connectorStatus() {
  const e = entry();
  const readJsonEntry = (p) => { try { const c = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); const x = c.mcpServers && c.mcpServers.droid; return { added: !!x, current: !!x && x.command === e.command && Array.isArray(x.args) && x.args[0] === e.args[0] && (x.env || {}).DROID_BRIDGE === e.env.DROID_BRIDGE }; } catch { return { added: false, current: false }; } };
  const deskAll = claudeDesktopConfigs().map((p) => ({ p, ...readJsonEntry(p) }));
  const desk = { added: deskAll.every((x) => x.added), current: deskAll.every((x) => x.current) };
  const code = readJsonEntry(claudeCodeConfig());
  const codex = (() => { try { const t = fs.readFileSync(codexConfig(), 'utf8'); const added = /^\s*\[mcp_servers\.("droid"|droid)\]/m.test(t); return { added, current: added && t.includes(JSON.stringify(e.args[0])) && t.includes(JSON.stringify(e.command)) }; } catch { return { added: false, current: false }; } })();
  const claudeCli = which('claude'); const codexCli = which('codex');
  return {
    bridge: status(),
    desktop: { ...desk, extension: extensionDirs().length > 0, installed: deskAll.some((x) => fs.existsSync(path.dirname(x.p))), path: claudeDesktopConfig(), paths: deskAll.map((x) => x.p), store: deskAll.some((x) => /[\\/]Packages[\\/]/.test(x.p)), json: JSON.stringify({ mcpServers: { droid: e } }, null, 2) },
    code: { ...code, installed: !!claudeCli, cmd: `claude mcp add droid --scope user ${Object.entries(e.env).map(([k, v]) => `-e ${k}=${q(v)}`).join(' ')} -- ${q(e.command)} ${q(e.args[0])}` },
    codex: { ...codex, installed: !!codexCli || fs.existsSync(path.dirname(codexConfig())), path: codexConfig(), cmd: `codex mcp add droid ${Object.entries(e.env).map(([k, v]) => `--env ${k}=${q(v)}`).join(' ')} -- ${q(e.command)} ${q(e.args[0])}` },
    entry: e,
    problem: runtime().problem,
  };
}

function backup(p) { if (fs.existsSync(p)) fs.copyFileSync(p, p + '.droid-backup'); }
function connectDesktop() {
  installScript();
  for (const p of claudeDesktopConfigs()) {
    let cfg = {};
    if (fs.existsSync(p)) { const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''); try { cfg = raw.trim() ? JSON.parse(raw) : {}; } catch { throw new Error('Claude’s settings file has a formatting problem, so Droid left it alone: ' + p + '. In Claude, open Settings › Developer › Edit Config to fix it, then try again.'); } backup(p); } else fs.mkdirSync(path.dirname(p), { recursive: true });
    cfg.mcpServers = { ...(cfg.mcpServers || {}), droid: entry() };
    fs.writeFileSync(p, JSON.stringify(cfg, null, 2));
  }
  return connectorStatus();
}
// Claude Code keeps user-scope MCP servers in ~/.claude.json. Use its own CLI when installed, else edit the file.
async function connectCode() {
  installScript();
  const e = entry(); const c = which('claude');
  if (c) {
    try { await runCli(c, ['mcp', 'remove', 'droid', '--scope', 'user']); } catch {}
    const args = ['mcp', 'add', 'droid', '--scope', 'user']; for (const [k, v] of Object.entries(e.env)) args.push('-e', `${k}=${v}`); args.push('--', e.command, ...e.args);
    await runCli(c, args);
    return connectorStatus();
  }
  const p = claudeCodeConfig(); let cfg = {};
  if (fs.existsSync(p)) { try { cfg = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { throw new Error('~/.claude.json has a formatting problem, so Droid left it alone'); } backup(p); }
  cfg.mcpServers = { ...(cfg.mcpServers || {}), droid: { type: 'stdio', ...e } };
  fs.writeFileSync(p, JSON.stringify(cfg, null, 2));
  return connectorStatus();
}
// Codex (CLI, IDE extension and the Codex app) reads ~/.codex/config.toml
function connectCodex() {
  installScript();
  const p = codexConfig(); let raw = '';
  if (fs.existsSync(p)) { raw = fs.readFileSync(p, 'utf8'); backup(p); } else fs.mkdirSync(path.dirname(p), { recursive: true });
  const out = []; let skip = false;
  for (const line of raw.split(/\r?\n/)) { const h = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line); if (h) skip = /^mcp_servers\.("droid"|droid)(\.|$)/.test(h[1].replace(/\s+/g, '')); if (!skip) out.push(line); }
  const e = entry(); const s = (v) => JSON.stringify(v);
  const block = ['', '# Droid — virtual Android phones (added by Droid)', '[mcp_servers.droid]', `command = ${s(e.command)}`, `args = [${e.args.map(s).join(', ')}]`, 'startup_timeout_sec = 30', 'tool_timeout_sec = 3600', '', '[mcp_servers.droid.env]', ...Object.entries(e.env).map(([k, v]) => `${k} = ${s(v)}`), ''];
  fs.writeFileSync(p, out.join('\n').trimEnd() + '\n' + block.join('\n'));
  return connectorStatus();
}
function disconnect(which) {
  if (which === 'desktop' || which === 'code') {
    for (const p of which === 'desktop' ? claudeDesktopConfigs() : [claudeCodeConfig()]) {
      try { const cfg = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); if (cfg.mcpServers && cfg.mcpServers.droid) { backup(p); delete cfg.mcpServers.droid; fs.writeFileSync(p, JSON.stringify(cfg, null, 2)); } } catch {}
    }
  } else if (which === 'codex') {
    const p = codexConfig(); try { const raw = fs.readFileSync(p, 'utf8'); backup(p); const out = []; let skip = false; for (const line of raw.split(/\r?\n/)) { const h = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line); if (h) skip = /^mcp_servers\.("droid"|droid)(\.|$)/.test(h[1].replace(/\s+/g, '')); if (!skip && !/^# Droid — virtual Android phones/.test(line)) out.push(line); } fs.writeFileSync(p, out.join('\n')); } catch {}
  }
  return connectorStatus();
}
// On start: keep the installed plugin current, and rewrite any entry that points somewhere old (a moved app, or the
// program changed — see runtime()), so an update fixes existing connections without a click.
async function refreshInstalled() {
  try {
    const st = connectorStatus(); if (!(st.desktop.added || st.code.added || st.codex.added)) return;
    installScript();
    if (st.desktop.added && !st.desktop.current) { try { connectDesktop(); } catch {} }
    if (st.codex.added && !st.codex.current) { try { connectCodex(); } catch {} }
    if (st.code.added && !st.code.current) { try { await connectCode(); } catch {} }
  } catch {}
}

// ───────── what's actually happening on this computer (for the AI tab's "Details", and for support)
function claudeLogDirs() {
  if (IS_MAC) return [path.join(os.homedir(), 'Library', 'Logs', 'Claude')];
  return claudeDesktopConfigs().map((p) => path.join(path.dirname(p), 'logs'));
}
function tail(file, n, filter) {
  try { let lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean); if (filter) lines = lines.filter(filter); return lines.slice(-n); } catch { return null; }
}
async function diagnose() {
  const e = entry(); const check = await verify();
  const out = [`Droid ${app.getVersion()} · ${process.platform} ${process.arch} · ${app.isPackaged ? 'installed' : 'from source'}`, `Program: ${process.execPath}`, `Plugin check: ${check.ok ? 'works, ' + check.tools + ' tools' : 'FAILED: ' + check.error}`, `Command given to AI apps: ${e.command} ${e.args.join(' ')}`, ''];
  for (const p of claudeDesktopConfigs()) {
    let line = `Claude settings: ${p}\n  `;
    if (!fs.existsSync(p)) line += 'file does not exist';
    else { try { const c = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')); const names = Object.keys(c.mcpServers || {}); const d = (c.mcpServers || {}).droid; line += `servers: ${names.join(', ') || 'none'}`; if (d) line += `\n  droid → ${d.command} ${(d.args || []).join(' ')}${fs.existsSync(d.command) ? '' : '  (THAT PROGRAM DOES NOT EXIST)'}${d.args && d.args[0] && !fs.existsSync(d.args[0]) ? '  (SCRIPT MISSING)' : ''}`; } catch (x) { line += 'cannot be read: ' + x.message; } }
    out.push(line);
  }
  const ext = extensionDirs().filter((d) => fs.existsSync(d)); if (ext.length) out.push('Droid as a Claude extension: installed (' + ext.join(', ') + ')');
  out.push('');
  for (const d of claudeLogDirs()) {
    const own = tail(path.join(d, 'mcp-server-droid.log'), 25) || tail(path.join(d, 'mcp-server-Droid.log'), 25);
    const main = tail(path.join(d, 'mcp.log'), 20, (l) => /droid/i.test(l));
    if (own == null && main == null) { out.push(`Claude logs (${d}): none found`); continue; }
    out.push(`Claude logs (${d}):`);
    if (main && main.length) out.push('  mcp.log:', ...main.map((l) => '    ' + l.slice(0, 400)));
    else if (main) out.push('  mcp.log: Claude has never mentioned Droid. It is not reading this settings file, or it hasn\u2019t been restarted since Droid was added.');
    if (own) out.push('  mcp-server-droid.log:', ...own.map((l) => '    ' + l.slice(0, 400)));
  }
  return { ok: check.ok, text: out.join('\n'), check };
}

// ───────── Droid as a Claude extension (.mcpb). Claude installs it itself and runs it with its own built-in Node.js,
// so nothing depends on which settings file Claude reads or on starting Droid's program in Node mode.
function extensionDirs() {
  const dirs = claudeDesktopConfigs().map((p) => path.join(path.dirname(p), 'Claude Extensions'));
  return dirs.map((d) => { try { return fs.readdirSync(d).filter((n) => /droid/i.test(n)).map((n) => path.join(d, n)); } catch { return []; } }).flat();
}
function zip(files) { // [{name, data:Buffer}] → Buffer (deflate)
  const zlib = require('zlib'); const parts = []; const central = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name); const comp = zlib.deflateRawSync(f.data); const crc = zlib.crc32(f.data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt32LE(0, 10); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(f.data.length, 22); h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(0, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, name, comp); central.push(c, name); off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
function buildExtension() {
  const { TOOLS } = require('../mcp/tools');
  const src = (f) => { const a = path.join(__dirname, '..', 'mcp', f); const u = a.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep); return fs.readFileSync(fs.existsSync(u) ? u : a); };
  const launch = app.isPackaged ? [process.execPath, '--hidden'] : [process.execPath, app.getAppPath(), '--hidden'];
  const manifest = {
    manifest_version: '0.2', name: 'droid', display_name: 'Droid', version: app.getVersion(),
    description: 'Use your Droid virtual Android phones: see the screen, tap and type, install apps, look inside apps and games.',
    author: { name: 'Bilal' },
    server: { type: 'node', entry_point: 'server/droid-mcp.js', mcp_config: { command: 'node', args: ['${__dirname}/server/droid-mcp.js'], env: { DROID_BRIDGE: bridgeFile(), DROID_LAUNCH: JSON.stringify(launch) } } },
    tools: TOOLS.map((t) => ({ name: t.name, description: String(t.description || '').split('. ')[0].slice(0, 200) })),
    compatibility: { platforms: ['darwin', 'win32'], runtimes: { node: '>=18.0.0' } },
  };
  const icon = path.join(__dirname, '..', 'build', 'icon.png');
  const files = [{ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2)) }, { name: 'server/droid-mcp.js', data: src('droid-mcp.js') }, { name: 'server/tools.js', data: src('tools.js') }];
  if (fs.existsSync(icon)) { files.push({ name: 'icon.png', data: fs.readFileSync(icon) }); manifest.icon = 'icon.png'; files[0].data = Buffer.from(JSON.stringify(manifest, null, 2)); }
  const out = path.join(app.getPath('userData'), 'Droid.mcpb');
  fs.writeFileSync(out, zip(files));
  return out;
}

module.exports = { diagnose, buildExtension, verify, startBridge, stopBridge, status, connectorStatus, connectDesktop, connectCode, connectCodex, disconnect, refreshInstalled, installScript, bridgeFile };
