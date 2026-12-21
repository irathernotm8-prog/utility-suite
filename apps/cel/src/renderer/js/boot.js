// Cel — start-up: theme, the title bar (projects, views, balance, jobs), live updates from the main process.
'use strict';
const VIEWS = { home: () => Home.render(), generate: () => Generate.render(), library: () => Library.render(), sheets: () => Sheets.render(), animate: () => Animate.render(), slicer: () => Slicer.render(), claude: () => Claude.render() };
function setView(v) {
  if (v !== 'home' && v !== 'claude' && !P()) v = 'home';
  if (window.Viewer && Viewer.isOpen()) Viewer.close();
  S.view = v; $$('main > .view').forEach((s) => (s.hidden = s.id !== 'v-' + v)); $$('#rail .rbtn').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  document.body.classList.toggle('noproj', !P()); try { VIEWS[v](); } catch (e) { console.error(e); toastErr(e); }
}
function updateTitle() { const p = P(); $('#projName').textContent = p ? p.name : 'Cel'; const n = p ? p.assets.filter((a) => a.kind === 'image').length : 0; $('#projMeta').textContent = p ? `${n} picture${n === 1 ? '' : 's'}${p.animations.length ? `, ${p.animations.length} animation${p.animations.length === 1 ? '' : 's'}` : ''}` : 'your projects'; document.title = p ? `${p.name} — Cel` : 'Cel'; }
window.addEventListener('project', () => updateTitle());
function applyTheme() { const t = S.settings.theme; const dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; $('#themeBtn').dataset.icon = dark ? 'sun' : 'moon'; hydrateIcons($('#titlebar')); }
function setBalance(b) {
  S.balance = b; const chip = $('#balanceChip');
  chip.classList.toggle('off', !S.settings.hasFalKey || !b || b.balance == null); chip.classList.toggle('low', !!(b && b.balance != null && b.balance < 2));
  $('#balanceText').textContent = !S.settings.hasFalKey ? 'Connect fal.ai' : b && b.balance != null ? `${money(b.balance)} on fal.ai` : 'fal.ai';
}
function jobsBadge() { const n = S.jobs.filter((j) => j.status === 'running').length; const b = $('#jobsBtn'); const d = b.querySelector('.jobs-dot'); if (n) { if (d) d.textContent = n; else b.insertAdjacentHTML('beforeend', `<span class="jobs-dot">${n}</span>`); } else if (d) d.remove(); }

(async () => {
  document.body.classList.add(window.cel.platform === 'darwin' ? 'mac' : window.cel.platform === 'win32' ? 'win' : 'linux');
  [S.info, S.settings, S.cat] = await Promise.all([call('app:info'), call('settings:get'), call('models:list')]);
  applyTheme(); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme); hydrateIcons(document);
  $$('#rail .rbtn').forEach((b) => (b.onclick = () => setView(b.dataset.view)));
  $('#projBtn').onclick = (e) => Home.switcher(e.currentTarget);
  $('#themeBtn').onclick = async () => { const dark = document.documentElement.dataset.theme === 'dark'; S.settings = await call('settings:set', { theme: dark ? 'light' : 'dark' }); applyTheme(); };
  $('#settingsBtn').onclick = () => Settings.open(); $('#jobsBtn').onclick = (e) => Pickers.jobsMenu(e.currentTarget);
  $('#balanceChip').onclick = () => Settings.open(S.settings.hasFalKey ? 'fal' : 'fal');
  setBalance(S.settings.lastBalance);
  if (S.settings.hasFalKey) call('fal:balance').then(setBalance).catch(() => {});
  setInterval(() => { if (S.settings.hasFalKey && document.visibilityState === 'visible') call('fal:balance').then(setBalance).catch(() => {}); }, 10 * 60 * 1000);

  E.on('jobs', (list) => { const was = new Map(S.jobs.map((j) => [j.id, j.status])); S.jobs = list; jobsBadge(); window.dispatchEvent(new CustomEvent('jobs')); if (list.some((j) => was.get(j.id) === 'running' && j.status !== 'running')) { reloadProject(); if (S.settings.hasFalKey) call('fal:balance').then(setBalance).catch(() => {}); } });
  E.on('changed', (d) => { if (P() && d && d.project === P().id) reloadProject(); });
  E.on('spend', (s) => { S.spend = s; });
  E.on('balance', setBalance);
  E.on('project:open', (id) => Home.openProject(id));
  E.on('bridge:status', (b) => { $('#aiDot').classList.toggle('on', !!(b && b.connected)); });
  window.addEventListener('settings', () => { setBalance(S.balance); if (S.view === 'generate') { Generate.reset(); Generate.render(); } });
  E.on('menu', (c) => {
    if (c === 'settings') Settings.open(); else if (c === 'home') setView('home'); else if (c === 'newProject') Home.newProject();
    else if (c === 'import') { if (!P()) return toast('Open a project first'); call('dialog:import').then(async (paths) => { if (paths) { await call('pipe:import', { project: P().id, paths }); await reloadProject(); setView('library'); } }).catch(toastErr); }
    else if (c.startsWith('view:')) setView(c.slice(5));
  });
  document.addEventListener('paste', async (e) => { if (!P() || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return; const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type)); if (!f) return; try { await call('pipe:addPicture', { project: P().id, bytes: await fileToBytes(f), mime: f.type, name: 'Pasted picture' }); await reloadProject(); toast('Picture pasted into the project'); } catch (er) { toastErr(er); } });

  if (S.settings.lastProject) { try { S.project = await call('projects:open', S.settings.lastProject); } catch {} }
  updateTitle(); setView(P() ? 'generate' : 'home');
  window.cel.ready();
})().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:60px;color:#f66">${esc(e.stack || e)}</pre>`); window.cel.ready(); });
