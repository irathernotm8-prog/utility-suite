// End-to-end runner: starts Datum (main.js) in Electron, runs a steps file in the window, saves screenshots.
//   STEPS=e2e/sources.steps.js OUT=/tmp/datum-e2e npx electron e2e/runner.js      (Linux: xvfb-run -a …)
// A steps file exports { setup?(ctx) (runs in the main process first), steps: [{ name, js, wait, shot }] }.
// Each step's js runs in the window as an async function body; returning 'FAIL…' or throwing marks it failed.
const path = require('path'); const fs = require('fs'); const os = require('os');
const { app, BrowserWindow } = require('electron');
const OUT = process.env.OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'datum-e2e-'));
fs.mkdirSync(OUT, { recursive: true });
process.env.DATUM_E2E = '1';
app.setPath('userData', process.env.UD || path.join(OUT, 'ud'));
const spec = require(path.resolve(process.env.STEPS));
const ctx = { OUT, fixtures: path.join(__dirname, 'fixtures') };
const ready = Promise.resolve(spec.setup ? spec.setup(ctx) : null);
require(path.join(__dirname, '..', 'main.js'));
app.whenReady().then(async () => {
  await ready;
  let win; for (let i = 0; i < 100 && !(win = BrowserWindow.getAllWindows()[0]); i++) await new Promise((r) => setTimeout(r, 100));
  win.webContents.on('console-message', (e) => { const level = e.level === 'error' ? 3 : e.level === 'warning' ? 2 : 0; if (level >= 3 || /\[T\]/.test(e.message)) console.log('[renderer]', String(e.message).slice(0, 400)); });
  await new Promise((r) => setTimeout(r, 2500));
  await win.webContents.executeJavaScript(`window.__ctx = ${JSON.stringify({ ...ctx, base: ctx.base || null })}; true`);
  let i = 0, failed = 0;
  for (const step of spec.steps) {
    let r;
    try { r = await win.webContents.executeJavaScript(`(async () => { ${step.js} })()`); }
    catch (e) { r = 'FAIL ' + e.message; }
    const txt = typeof r === 'string' ? r : JSON.stringify(r);
    if (/^FAIL/.test(txt)) failed++;
    console.log(`[${step.name}]`, txt);
    await new Promise((res) => setTimeout(res, step.wait || 300));
    if (step.shot) { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(OUT, String(i).padStart(2, '0') + '-' + step.name + '.png'), img.toPNG()); }
    i++;
  }
  console.log(failed ? `\n${failed} step(s) failed` : '\nall steps passed', '· screenshots in', OUT);
  if (spec.teardown) await spec.teardown(ctx);
  win.__forceClose = true; app.exit(failed ? 1 : 0);
});
