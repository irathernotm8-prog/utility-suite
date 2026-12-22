// Touchline — drives the real window through every page and saves screenshots.
// Run (Linux): TOUCHLINE_E2E=/tmp/shots TOUCHLINE_USER_DATA=/tmp/tl-ud xvfb-run -s "-screen 0 1440x960x24" npx electron .
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = function drive(win, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const errors = [];
  win.webContents.on('console-message', (e) => { const m = e.message ?? e; const lvl = e.level ?? ''; if (/error|warn/i.test(String(lvl)) || /Error/.test(String(m))) errors.push(String(m)); });
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shotWin = async (w, name) => { const img = await w.webContents.capturePage(); fs.writeFileSync(path.join(outDir, `${name}.png`), img.toPNG()); };
  const widgetWin = () => require('electron').BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'Touchline Live');
  const shot = async (name) => { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(outDir, `${name}.png`), img.toPNG()); };
  const go = (r, p = []) => js(`App.go(${JSON.stringify(r)}, ${JSON.stringify(p)})`);
  const tab = (seg, v) => js(`(document.querySelector('[data-seg="${seg}"] button[data-v="${v}"]')||{click(){}}).click()`);
  const pass = require('../../src/fotmob-pass');
  const steps = [
    ['01-today', async () => { await wait(7000); }],
    ['02-today-all', async () => { await tab('scope', 'all'); await wait(800); }],
    ['03-leagues', async () => { await go('leagues'); await wait(4000); }],
    ['04-epl-table', async () => { await go('league', ['eng.1']); await wait(6000); }],
    ['06-epl-matches', async () => { await tab('ltab', 'matches'); await wait(600); }],
    ['07-epl-stats', async () => { await tab('ltab', 'stats'); await wait(1000); }],
    ['08-epl-leaders-sheet', async () => { await js(`document.querySelector('[data-leaders]').click()`); await wait(1000); }],
    ['09-epl-history', async () => { await js(`document.querySelector('#overlay').innerHTML=''`); await tab('ltab', 'history'); await wait(14000); }],
    ['10-ucl', async () => { await go('league', ['uefa.champions']); await wait(6000); }],
    ['11-wc2022', async () => { await go('league', ['fifa.world', '2022/23']); await wait(6000); }],
    ['12-match-facts', async () => { await go('match', ['e401878739']); await wait(4500); }],
    ['13-match-lineups', async () => { await tab('mtab', 'lineups'); await wait(2500); }],
    ['14-match-stats', async () => { await tab('mtab', 'stats'); await wait(600); }],
    ['15-match-commentary', async () => { await tab('mtab', 'commentary'); await wait(600); }],
    ['17-match-table', async () => { await tab('mtab', 'table'); await wait(3000); }],
    ['18-team-overview', async () => { await go('team', ['e364']); await wait(9000); }],
    ['19-team-matches', async () => { await tab('ttab', 'matches'); await wait(800); }],
    ['20-team-squad', async () => { await tab('ttab', 'squad'); await wait(2500); }],
    ['23-player-overview', async () => { await go('player', ['e253989']); await wait(6000); }],
    ['25-player-career', async () => { await tab('ptab', 'career'); await wait(9000); }],
    ['26-fotmob-page-needs-sync', async () => { await go('team', ['8650']); await wait(2500); }],
    ['30-follow-team', async () => { await js(`window.tl.store.follow('teams',{id:'e364',name:'Liverpool'}).then(s=>{UI.store=s;App.renderRail()})`); await go('following'); await wait(6000); }],
    ['31-builder', async () => { await go('builder'); await wait(800); await tab('src', 'team'); await wait(5000); await js(`[...document.querySelectorAll('[data-pick]')].slice(0,3).forEach(e=>e.click())`); await wait(1500); }],
    ['32-palette', async () => { await js(`Palette.open()`); await wait(300); await js(`(()=>{const i=document.querySelector('#pal-q');i.value='saka';i.dispatchEvent(new Event('input'))})()`); await wait(4000); }],
    ['33-settings', async () => { await js(`document.querySelector('#overlay').innerHTML=''`); await go('settings'); await wait(1500); }],
    // sync plumbing without contacting FotMob (TOUCHLINE_FOTMOB_OFF keeps data on ESPN):
    // put a pass cookie in the sync session and check the app notices it, then disconnect
    ['33b-settings-synced', async () => {
      const ses = require('electron').session.fromPartition(pass.PARTITION);
      const now = Math.floor(Date.now() / 1000);
      await ses.cookies.set({ url: 'https://www.fotmob.com/', domain: '.fotmob.com', name: 'turnstile_verified', value: `3.${now}.s.e2e.e2e`, expirationDate: now + 7 * 86400, secure: true });
      await wait(1500);
      console.log('pass after cookie', JSON.stringify(pass.status()));
    }],
    ['33d-settings-sources', async () => { await js(`document.querySelector('.main').scrollTop = 2000`); await wait(600); }],
    ['33c-disconnected', async () => { await pass.disconnect(); await wait(1200); console.log('pass after disconnect', JSON.stringify(pass.status())); }],
    ['34-light-today', async () => { await js(`window.tl.store.set({theme:'light'}).then(s=>{UI.store=s;UI.applyTheme(false)})`); await go('today'); await wait(3000); }],
    ['35-light-match', async () => { await go('match', ['e401878739', 'lineups']); await wait(3000); }],
    ['37-widget-open', async () => { await js(`window.tl.store.set({theme:'dark'}).then(s=>{UI.store=s;UI.applyTheme(true)})`); await js(`window.tl.widget.toggle()`); await wait(6000); }],
    ['38-widget', async () => { const w = widgetWin(); if (w) await shotWin(w, '38-widget-today'); await w.webContents.executeJavaScript(`document.querySelector('#w-prev').click()`); await wait(5000); await shotWin(w, '38-widget-yesterday'); }]
  ];
  (async () => {
    await wait(1500);
    const only = process.env.TOUCHLINE_E2E_ONLY ? new RegExp(process.env.TOUCHLINE_E2E_ONLY) : null;
    for (const [name, fn] of steps) {
      if (only && !only.test(name)) continue;
      try { await fn(); await shot(name); console.log('shot', name); }
      catch (err) { console.log('step failed', name, err.message); }
    }
    const pageErrors = await js(`window.__errors || []`).catch(() => []);
    fs.writeFileSync(path.join(outDir, 'errors.json'), JSON.stringify({ console: errors, page: pageErrors }, null, 2));
    console.log('E2E DONE', errors.length, 'console errors');
    require('electron').app.exit(0);
  })();
};
