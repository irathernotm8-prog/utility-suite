// npm run test:app — every *.steps.js in this folder, each in a fresh Datum. On Linux without a display it uses xvfb-run.
const { spawnSync } = require('child_process');
const fs = require('fs'); const path = require('path'); const os = require('os');
const electron = require('electron');
const only = process.argv[2];
const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.steps.js') && (!only || f.includes(only)));
let failed = 0;
for (const f of files) {
  const OUT = fs.mkdtempSync(path.join(os.tmpdir(), `datum-${f.replace('.steps.js', '')}-`));
  const args = [path.join(__dirname, 'runner.js')];
  if (process.platform === 'linux') args.push('--no-sandbox');
  const env = { ...process.env, STEPS: path.join(__dirname, f), OUT };
  const headless = process.platform === 'linux' && !process.env.DISPLAY;
  console.log(`\n▶ ${f}`);
  const r = headless ? spawnSync('xvfb-run', ['-a', electron, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }) : spawnSync(electron, args, { env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  process.stdout.write((r.stdout || '').split('\n').filter((l) => /^\[|steps|passed|failed/.test(l)).join('\n') + '\n');
  if (r.status !== 0) { failed++; process.stdout.write((r.stderr || '').split('\n').filter((l) => !/dbus|GPU|gpu|viz|Fontconfig|NODE_OPTION/.test(l)).slice(-15).join('\n') + '\n'); }
}
console.log(failed ? `\n${failed} of ${files.length} suites failed` : `\nall ${files.length} suites passed`);
process.exit(failed ? 1 : 0);
