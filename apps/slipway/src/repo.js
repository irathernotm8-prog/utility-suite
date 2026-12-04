// Everything Slipway does to the Utility Package folder: find it, run ./utility, edit versions and notes.
// The safety rules live in tools/utility.mjs (check / sync / publish), so the Terminal and this app agree.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');

const REPO_URL = 'https://github.com/irathernotm8-prog/utility-suite.git';
const DEFAULT_ROOT = path.join(os.homedir(), 'Downloads', 'Utility Package');

const isPackageRoot = (dir) => !!dir && fs.existsSync(path.join(dir, 'tools', 'utility.mjs')) && fs.existsSync(path.join(dir, 'suite.json'));

// Apps opened from Finder get a bare PATH (no Homebrew, no nvm). Borrow the login shell's.
let envCache = null;
function shellEnv() {
  if (envCache) return envCache;
  let p = process.env.PATH || '';
  if (process.platform === 'darwin') {
    const r = spawnSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "__P__%s__P__" "$PATH"'], { encoding: 'utf8', timeout: 6000 });
    const m = /__P__(.*)__P__/.exec(r.stdout || '');
    if (m) p = m[1];
  }
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  const parts = [...new Set([...p.split(':').filter(Boolean), ...extra])];
  envCache = { ...process.env, PATH: parts.join(':'), NO_COLOR: '1', FORCE_COLOR: '0' };
  return envCache;
}
function which(cmd) {
  for (const dir of shellEnv().PATH.split(':')) { const f = path.join(dir, cmd); try { fs.accessSync(f, fs.constants.X_OK); return f; } catch {} }
  return null;
}
// the tool needs real Node + npm for builds; fall back to Electron's built-in Node only to read checks
function nodeCmd() {
  const n = which('node');
  return n ? { cmd: n, env: shellEnv() } : { cmd: process.execPath, env: { ...shellEnv(), ELECTRON_RUN_AS_NODE: '1' } };
}

function runTool(root, args, { onLine, signal } = {}) {
  return new Promise((resolve) => {
    const { cmd, env } = nodeCmd();
    const child = spawn(cmd, [path.join(root, 'tools', 'utility.mjs'), ...args], { cwd: root, env });
    let out = '', err = '', buf = '';
    const feed = (chunk, isErr) => {
      const s = chunk.toString();
      if (isErr) err += s; else out += s;
      if (!onLine) return;
      buf += s;
      const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) onLine(l.replace(/\x1b\[[0-9;]*m/g, ''), isErr);
    };
    child.stdout.on('data', (c) => feed(c, false));
    child.stderr.on('data', (c) => feed(c, true));
    if (signal) signal.addEventListener('abort', () => child.kill('SIGINT'));
    child.on('close', (code) => { if (buf && onLine) onLine(buf, false); resolve({ code, out, err }); });
    child.on('error', (e) => resolve({ code: -1, out, err: String(e.message || e) }));
  });
}

async function check(root) {
  const r = await runTool(root, ['check', '--json']);
  try { return JSON.parse(r.out); } catch { return { error: lastLine(r.err || r.out) || 'The check didn\'t run.' }; }
}
const lastLine = (s) => String(s || '').trim().split('\n').filter(Boolean).pop()?.replace(/^✗\s*/, '') || '';

function git(root, args, { raw = false } = {}) {
  const r = spawnSync('git', args, { cwd: root, env: shellEnv(), encoding: 'utf8' });
  return { code: r.status, out: raw ? (r.stdout || '').trimEnd() : (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

function readJSON(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }

// "1.4.9" + "patch" → "1.4.10"
function bumpVersion(v, part) {
  const [core] = String(v || '0.0.0').split('-');
  const n = core.split('.').map((x) => parseInt(x, 10) || 0);
  while (n.length < 3) n.push(0);
  if (part === 'major') return `${n[0] + 1}.0.0`;
  if (part === 'minor') return `${n[0]}.${n[1] + 1}.0`;
  return `${n[0]}.${n[1]}.${n[2] + 1}`;
}
const validVersion = (v) => /^\d+\.\d+\.\d+$/.test(String(v || ''));

// Change only the version: keep package.json's own formatting, and keep package-lock.json in step.
function setVersion(root, id, version) {
  if (!validVersion(version)) throw new Error('Use a version like 1.2.3');
  const dir = path.join(root, 'apps', id);
  const pj = path.join(dir, 'package.json');
  const text = fs.readFileSync(pj, 'utf8');
  if (!/"version"\s*:\s*"[^"]*"/.test(text)) throw new Error(`apps/${id}/package.json has no version`);
  fs.writeFileSync(pj, text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`));
  const lockFile = path.join(dir, 'package-lock.json');
  const lock = readJSON(lockFile);
  if (lock) {
    lock.version = version;
    if (lock.packages && lock.packages['']) lock.packages[''].version = version;
    fs.writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
  }
  return version;
}

// CHANGELOG lines look like: - 2026-11-30 — **Lumen 0.4.1** (3 changed) — what changed
function notesFor(root, name) {
  let body = '';
  try { body = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'); } catch { return []; }
  const out = [];
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^- (.+?) — \\*\\*${esc} (\\d[^*\\s]*)\\*\\*(?: \\([^)]*\\))?(?: — (.*))?$`, 'gm');
  let m;
  while ((m = re.exec(body)) && out.length < 30) out.push({ date: m[1], version: m[2], text: m[3] || '' });
  return out;
}

function history(root) {
  const r = git(root, ['log', '-n', '60', '--format=%h\x1f%an\x1f%ad\x1f%s', '--date=iso-strict', '--grep=^Publish:']);
  if (r.code !== 0) return [];
  return r.out.split('\n').filter(Boolean).map((l) => { const [hash, author, date, subject] = l.split('\x1f'); return { hash, author, date, apps: subject.replace(/^Publish:\s*/, '') }; });
}

function cloneRepo(dest, onLine) {
  return new Promise((resolve) => {
    if (fs.existsSync(dest) && fs.readdirSync(dest).length) return resolve({ code: 1, err: `${dest} already exists and isn't empty.` });
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const child = spawn('git', ['clone', '--progress', REPO_URL, dest], { env: shellEnv() });
    let err = '';
    const feed = (c) => { const s = c.toString(); err += s; s.split(/[\r\n]+/).filter(Boolean).forEach((l) => onLine && onLine(l)); };
    child.stdout.on('data', feed); child.stderr.on('data', feed);
    child.on('close', (code) => resolve({ code, err: lastLine(err) }));
    child.on('error', (e) => resolve({ code: -1, err: String(e.message || e) }));
  });
}

function tools() {
  return { git: !!which('git'), node: !!which('node'), npm: !!which('npm'), gh: !!which('gh') };
}

module.exports = { DEFAULT_ROOT, REPO_URL, isPackageRoot, runTool, check, git, bumpVersion, validVersion, setVersion, notesFor, history, cloneRepo, tools, shellEnv, lastLine };
