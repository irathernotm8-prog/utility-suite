// Droid — finding Claude Code and Codex on this computer, and running them with Droid's plugin attached for the
// in-app AI tab. Uses the person's own sign-in (Claude / ChatGPT); prompts go in on stdin.
// Finds the CLIs where they really are: Terminal's PATH and the usual install folders, then the copies inside the
// desktop apps (ChatGPT.app's codex uses the ChatGPT sign-in; the Claude app's claude-code is a last resort).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const IS_WIN = process.platform === 'win32';
const exists = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const subdirs = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name)); } catch { return []; } };
const byVersionDesc = (a, b) => path.basename(b).localeCompare(path.basename(a), undefined, { numeric: true });

let shellPath = null;
function searchPath() {
  const extra = []; const home = os.homedir();
  if (IS_WIN) {
    const ad = process.env.APPDATA || path.join(home, 'AppData', 'Roaming'); const la = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    extra.push(path.join(home, '.local', 'bin'), path.join(ad, 'npm'), path.join(la, 'Programs', 'claude'), path.join(la, 'Microsoft', 'WinGet', 'Links'), path.join(home, '.bun', 'bin'), path.join(home, 'scoop', 'shims'));
  } else {
    if (shellPath === null) { shellPath = ''; try { const sh = process.env.SHELL || '/bin/zsh'; shellPath = execFileSync(sh, ['-ilc', 'printf %s "$PATH"'], { timeout: 4000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').pop(); } catch {} }
    extra.push(...(shellPath ? shellPath.split(':') : []), path.join(home, '.local', 'bin'), path.join(home, '.claude', 'local'), path.join(home, '.npm-global', 'bin'), path.join(home, '.bun', 'bin'), path.join(home, '.volta', 'bin'), path.join(home, 'Library', 'pnpm'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin');
    for (const v of subdirs(path.join(home, '.nvm', 'versions', 'node')).sort(byVersionDesc)) extra.push(path.join(v, 'bin'));
  }
  return [...new Set([...extra, ...(process.env.PATH || '').split(path.delimiter)].filter(Boolean))].join(path.delimiter);
}
function which(name) { const exts = IS_WIN ? ['.exe', '.cmd', '.bat', ''] : ['']; for (const dir of searchPath().split(path.delimiter)) for (const e of exts) { const p = path.join(dir, name + e); if (exists(p)) return p; } return null; }

// copies bundled inside the desktop apps
function bundled(name) {
  const h = os.homedir(), out = [];
  if (name === 'codex') {
    if (IS_WIN) { for (const base of [path.join(process.env.LOCALAPPDATA || '', 'Programs'), process.env.ProgramFiles || '']) for (const a of ['ChatGPT', 'Codex']) out.push(path.join(base, a, 'resources', 'codex-cli', 'bin', 'codex.exe')); }
    else for (const root of ['/Applications', path.join(h, 'Applications')]) for (const a of ['ChatGPT.app', 'Codex.app']) out.push(path.join(root, a, 'Contents', 'Resources', 'codex-cli', 'bin', 'codex'));
    return out.map((p) => ({ path: p, source: 'the ChatGPT app' }));
  }
  const base = IS_WIN ? path.join(process.env.APPDATA || '', 'Claude', 'claude-code') : path.join(h, 'Library', 'Application Support', 'Claude', 'claude-code');
  for (const ver of subdirs(base).sort(byVersionDesc)) {
    const here = [path.join(ver, IS_WIN ? 'claude.exe' : 'claude')];
    for (const build of subdirs(ver)) here.push(IS_WIN ? path.join(build, 'claude.exe') : path.join(build, 'claude.app', 'Contents', 'MacOS', 'claude'), path.join(build, IS_WIN ? 'claude.exe' : 'claude'));
    if (here.some(exists)) { out.push(...here); break; }
  }
  return out.map((p) => ({ path: p, source: 'the Claude app' }));
}

const cache = {};
function cli(name) {
  if (cache[name] && Date.now() - cache[name].t < 60000) return cache[name].v;
  const env = name === 'claude' ? process.env.DROID_CLAUDE : name === 'codex' ? process.env.DROID_CODEX : null;
  let found = null;
  if (env) found = exists(env) ? { path: env, source: 'DROID_' + name.toUpperCase() } : null;
  else { const p = which(name); found = p ? { path: p, source: 'installed' } : (bundled(name).find((b) => exists(b.path)) || null); }
  let v = null;
  if (found) {
    let version = null;
    try { version = execFileSync(found.path, ['--version'], { timeout: 8000, encoding: 'utf8', env: { ...process.env, PATH: searchPath() }, shell: IS_WIN && /\.(cmd|bat)$/i.test(found.path), stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')[0]; } catch {}
    v = { ...found, version };
  }
  cache[name] = { t: Date.now(), v };
  return v;
}

function run(bin, args, { input, cwd, timeout = 1800, signal, onLine } = {}) {
  return new Promise((resolve, reject) => {
    const qa = (a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a); const useShell = IS_WIN && /\.(cmd|bat)$/i.test(bin);
    const env = { ...process.env, PATH: [path.dirname(bin), searchPath()].join(path.delimiter), NO_COLOR: '1', CI: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(useShell ? qa(bin) : bin, useShell ? args.map(qa) : args, { cwd: cwd || os.homedir(), env, shell: useShell, windowsHide: true });
    let out = '', err = '', done = false, buf = '';
    const kill = () => { try { if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); else child.kill('SIGTERM'); } catch {} };
    const timer = setTimeout(() => { if (!done) { kill(); finish(new Error(`No answer after ${timeout} seconds`)); } }, timeout * 1000);
    const onAbort = () => { kill(); finish(new Error('Stopped')); }; if (signal) signal.addEventListener('abort', onAbort, { once: true });
    function finish(e, v) { if (done) return; done = true; clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); e ? reject(e) : resolve(v); }
    child.stdout.on('data', (d) => { out += d; if (onLine) { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (l.trim()) onLine(l); } } });
    child.stderr.on('data', (d) => { err += d; if (err.length > 200000) err = err.slice(-100000); });
    child.on('error', (e) => finish(new Error(`Couldn’t start ${path.basename(bin)}: ${e.message}`)));
    child.on('close', (code) => { if (code === 0) finish(null, { out, err }); else finish(new Error(explain((err || out).trim().split('\n').slice(-6).join(' ').slice(0, 600)) || `${path.basename(bin)} stopped (exit ${code})`)); });
    child.stdin.on('error', () => {});
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}
function explain(msg) {
  if (/not logged in|please run \/login|authenticat|invalid api key|401/i.test(msg)) return /codex/i.test(msg) ? 'Codex isn’t signed in. Open the ChatGPT app and sign in (or run "codex login" in Terminal), then try again.' : 'Claude Code isn’t signed in. Run "claude" in Terminal once and sign in, or add an Anthropic API key below.';
  return msg;
}

// "Ask" from inside Droid: a headless Claude Code (or Codex) session with only Droid's tools, streamed.
async function askAgent({ prompt, entry, cwd, signal, onEvent = () => {}, provider = 'auto', resume = null }) {
  const claude = cli('claude'), codex = cli('codex');
  const who = provider === 'codex' ? (codex ? 'codex' : null) : provider === 'claude' ? (claude ? 'claude' : null) : claude ? 'claude' : codex ? 'codex' : null;
  if (!who) throw new Error(provider === 'codex' ? 'Codex isn’t on this computer. Install the ChatGPT app (it includes Codex) and sign in, or add an OpenAI API key.' : 'Claude Code isn’t on this computer. Install it (claude.com/download), or add an Anthropic API key.');
  fs.mkdirSync(cwd, { recursive: true });
  if (who === 'claude') {
    const cfg = path.join(cwd, 'droid-mcp.json'); fs.writeFileSync(cfg, JSON.stringify({ mcpServers: { droid: { type: 'stdio', ...entry } } }));
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--mcp-config', cfg, '--strict-mcp-config', '--allowedTools', 'mcp__droid'];
    if (resume) args.push('--resume', resume);
    let final = '', session = resume;
    await run(claude.path, args, { input: prompt, cwd, signal, onLine: (l) => {
      let m; try { m = JSON.parse(l); } catch { return; }
      if (m.type === 'assistant') for (const c of m.message?.content || []) { if (c.type === 'text' && c.text.trim()) onEvent({ kind: 'text', text: c.text }); if (c.type === 'tool_use') onEvent({ kind: 'tool', name: String(c.name).replace(/^mcp__droid__/, ''), args: brief(c.input) }); }
      if (m.session_id) session = m.session_id;
      if (m.type === 'user') for (const c of m.message?.content || []) if (c.type === 'tool_result' && Array.isArray(c.content)) for (const b of c.content) if (b.type === 'image' && b.source && b.source.data) onEvent({ kind: 'image', data: b.source.data });
      if (m.type === 'result') final = m.result || final;
    } });
    return { who: 'Claude', text: final, session };
  }
  const outFile = path.join(cwd, `codex-${Date.now()}.txt`);
  const env = Object.entries(entry.env).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(',');
  const args = ['exec', '--skip-git-repo-check', '-C', cwd, '-c', `mcp_servers.droid.command=${JSON.stringify(entry.command)}`, '-c', `mcp_servers.droid.args=${JSON.stringify(entry.args)}`, '-c', `mcp_servers.droid.env={${env}}`, '-c', 'mcp_servers.droid.tool_timeout_sec=3600', '--output-last-message', outFile, '-'];
  await run(codex.path, args, { input: prompt, cwd, signal, onLine: (l) => { const t = l.replace(/\x1b\[[0-9;]*m/g, '').trim(); const tm = t.match(/droid[.:](\w+)/); if (tm) onEvent({ kind: 'tool', name: tm[1] }); else if (t && !/^(tokens used|\[\d{4}-)/i.test(t)) onEvent({ kind: 'log', text: t.slice(0, 300) }); } });
  return { who: 'Codex', text: fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : '' };
}
const brief = (a) => { const s = JSON.stringify(a || {}); return s.length > 140 ? s.slice(0, 140) + '…' : s; };

module.exports = { cli, run, which, searchPath, askAgent, bundled };
