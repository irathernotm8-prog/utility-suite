/* Slipway renderer. The checks come from `./utility check --json`; this file only shows them. */
const api = window.slipway;
const $ = (id) => document.getElementById(id);
const S = { state: null, check: null, filter: 'ship', tab: 'app', sel: null, picked: new Set(), busy: null, lastCheck: 0, lines: 0 };
const STATE_LABEL = { ready: 'Ready', new: 'New', current: 'Published', unbumped: 'Changed, not bumped', behind: 'Older than GitHub', clash: 'Version clash', missing: 'No package.json', edited: 'Edited' };
const OS = { mac: 'Mac', win: 'Windows', linux: 'Linux' };

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
function toast(msg, ms = 3200) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms); }
const ago = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString(); };

// ── edits per app, from the check's git status ──
function editsByApp() {
  const by = {};
  for (const f of S.check?.git?.dirty || []) if (f.startsWith('apps/')) { const id = f.split('/')[1]; by[id] = (by[id] || 0) + 1; }
  return by;
}

// ── setup ──
async function showSetup() {
  $('main').hidden = true; $('publishbar').hidden = true; $('setup').hidden = false;
  $('btn-sync').hidden = true; $('btn-check').hidden = true;
  $('clone-dest').textContent = `Downloads to ${S.state.defaultRoot}`;
  const t = S.state.tools;
  const list = $('setup-tools'); list.replaceChildren();
  const item = (good, label, fix) => list.append(h('li', {}, good ? '✓ ' : '✗ ', h('strong', { text: label }), good ? '' : h('span', { class: 'muted', text: ` — ${fix}` })));
  item(t.git, 'git', 'run xcode-select --install in Terminal');
  item(t.node && t.npm, 'Node.js and npm', 'install from nodejs.org (builds need them)');
  list.append(h('li', {}, '• ', h('strong', { text: 'GitHub sign-in' }), h('span', { class: 'muted', text: ' — comes next; Slipway walks you through it once the folder is here' })));
}
$('btn-choose').onclick = async () => {
  const r = await api.chooseRoot();
  if (r.ok) return boot();
  if (r.message) toast(r.message);
};
$('btn-clone').onclick = async () => {
  const log = $('setup-log'); log.hidden = false; log.textContent = '';
  $('btn-clone').disabled = true;
  const off = api.onLine(({ line }) => { log.textContent += line + '\n'; log.scrollTop = log.scrollHeight; });
  const r = await api.clone();
  off(); $('btn-clone').disabled = false;
  if (r.code === 0) { toast('Downloaded. Checking…'); boot(); } else toast(r.message || 'Couldn\'t download it.', 6000);
};

// ── checks ──
async function runCheck({ quiet } = {}) {
  if (S.busy) return;
  S.lastCheck = Date.now();
  if (!quiet) setBanner('busy', 'Checking with GitHub…');
  $('btn-check').disabled = true;
  const r = await api.check();
  $('btn-check').disabled = false;
  if (r.error === 'no-root') return boot();
  if (r.error) { S.check = null; setBanner('fail', 'The check couldn\'t run', r.error); renderChecks(); renderApps(); renderPublishbar(); return; }
  S.check = r;
  const readyIds = new Set(r.ready);
  for (const id of [...S.picked]) if (!readyIds.has(id)) S.picked.delete(id);
  if (!S.pickTouched) r.ready.forEach((id) => S.picked.add(id));
  if (!S.sel || !r.apps.find((a) => a.id === S.sel)) S.sel = r.ready[0] || (r.apps.find((a) => a.state !== 'current') || r.apps[0])?.id;
  renderAll();
}
function setBanner(kind, title, sub = '') {
  const b = $('banner'); b.className = `banner ${kind}`;
  b.replaceChildren(h('span', { class: 'dot' }), h('span', {}, title, sub ? h('span', { class: 'sub', text: `  ${sub}` }) : ''));
}
function renderBanner() {
  const c = S.check;
  if (!c) return;
  const fails = c.items.filter((i) => i.state === 'fail');
  if (fails.length) return setBanner('fail', `Not safe to publish from this Mac yet`, `${fails[0].label}: ${fails[0].detail}${fails.length > 1 ? ` (+${fails.length - 1} more)` : ''}`);
  const warns = c.items.filter((i) => i.state === 'warn');
  if (!c.ready.length) return setBanner(warns.length ? 'warn' : 'ok', 'Nothing new to publish', warns.length ? `${warns[0].label}: ${warns[0].detail}` : 'Bump an app\'s version to publish it.');
  setBanner(warns.length ? 'warn' : 'ok', `Ready to publish ${c.ready.length} app${c.ready.length === 1 ? '' : 's'}`, warns.length ? `${warns.length} thing${warns.length === 1 ? '' : 's'} to look at below` : 'All checks passed');
}
function renderWhere() {
  const w = $('where'); w.replaceChildren();
  w.append(h('span', { class: 'chip', title: 'This Mac', text: S.state.machine }));
  if (S.state.root) w.append(h('span', { class: 'chip', title: S.state.root, text: S.state.root.replace(/^\/Users\/[^/]+/, '~') }));
  if (S.check?.repo) w.append(h('span', { class: 'chip', text: S.check.git?.branch ? `${S.check.git.branch} @ ${S.check.git.head}` : S.check.repo }));
}
function renderChecks() {
  const ul = $('check-list'); ul.replaceChildren();
  const c = S.check;
  $('checked-at').textContent = c ? `checked ${ago(c.at)}` : '';
  if (!c) return;
  const order = { fail: 0, warn: 1, info: 2, ok: 3 };
  const items = c.items.filter((i) => !i.id.startsWith('app-') && !i.id.startsWith('note-')).sort((a, b) => order[a.state] - order[b.state]);
  const oks = items.filter((i) => i.state === 'ok');
  for (const i of items.filter((x) => x.state !== 'ok')) ul.append(checkRow(i));
  if (oks.length) ul.append(h('li', { class: 'collapsed-ok' }, h('span', { class: 'ico ok', text: '✓' }), h('span', {}, oks.map((i) => i.label + (i.id === 'sync' ? ` (${i.detail})` : '')).join(' · '))));
  const appIssues = c.items.filter((i) => i.id.startsWith('app-') && i.state === 'fail');
  for (const i of appIssues) ul.append(checkRow(i));
  const g = c.git || {};
  $('commit').hidden = !(g.dirty && g.dirty.length && g.ahead && g.behind);
}
function checkRow(i) {
  const icon = { ok: '✓', fail: '✕', warn: '!', info: 'i' }[i.state];
  const act = h('div', { class: 'act' });
  if (i.id === 'sync' && i.state !== 'ok' && !(S.check.git.dirty.length && S.check.git.ahead)) act.append(h('button', { class: 'btn small', onclick: doSync, text: 'Sync now' }));
  if (i.id === 'gh' && i.state !== 'ok') act.append(h('button', { class: 'btn small', onclick: async () => { const r = await api.githubSetup(); toast(r.ok ? 'Finish signing in in Terminal, then come back here.' : r.message, 5000); }, text: 'Set up GitHub' }));
  if (i.id === 'lock' && i.state === 'fail') act.append(h('button', { class: 'btn ghost small', onclick: clearLock, text: 'Clear lock…' }));
  if (i.id === 'unsaved' && i.state !== 'ok') act.append(h('button', { class: 'link', onclick: () => { S.filter = 'changed'; renderFilter(); renderApps(); }, text: 'Show edited apps' }));
  return h('li', {}, h('span', { class: `ico ${i.state}`, text: icon }),
    h('div', {}, h('span', { class: 'label', text: i.label }), i.detail ? h('span', { class: 'detail', text: `  ${i.detail}` }) : '', i.fix && i.state !== 'ok' ? h('span', { class: 'fix', text: i.fix }) : '', act.childNodes.length ? act : ''));
}

// ── apps ──
function appState(a, edits) { return a.state === 'current' && edits[a.id] ? 'edited' : a.state; }
function renderFilter() { for (const b of $('filter').children) b.setAttribute('aria-selected', String(b.dataset.f === S.filter)); }
function renderApps() {
  const ul = $('app-list'); ul.replaceChildren();
  if (!S.check) return;
  const edits = editsByApp();
  const list = S.check.apps.filter((a) => S.filter === 'all' ? true : S.filter === 'ship' ? S.check.ready.includes(a.id) || ['behind', 'clash'].includes(a.state) : a.state !== 'current' || edits[a.id]);
  if (!list.length) {
    ul.append(h('li', { class: 'empty', text: S.filter === 'ship' ? 'No app has a new version yet. Pick one under All and bump it.' : 'Nothing has changed since the last publish.' }));
    return;
  }
  for (const a of list) {
    const st = appState(a, edits);
    const ready = S.check.ready.includes(a.id);
    const box = ready ? h('input', { type: 'checkbox', title: 'Include in this publish', onclick: (e) => e.stopPropagation(), onchange: (e) => { S.pickTouched = true; e.target.checked ? S.picked.add(a.id) : S.picked.delete(a.id); renderPublishbar(); } }) : h('span');
    if (ready) box.checked = S.picked.has(a.id);
    const pub = Object.entries(a.published || {}).filter(([, p]) => p).map(([, p]) => p.version);
    const was = [...new Set(pub)].join('/');
    ul.append(h('li', { class: `app-row${S.sel === a.id ? ' sel' : ''}`, onclick: () => { S.sel = a.id; S.tab = 'app'; renderTabs(); renderApps(); renderDetail(); } },
      box,
      h('div', {}, h('div', { class: 'nm', text: a.name }), h('div', { class: 'vv num', text: ready && was ? `${was} → ${a.version}` : (a.version || '—') + (a.platforms.length === 1 ? ` · ${OS[a.platforms[0]]} only` : '') })),
      h('span', { class: `badge b-${st}`, text: STATE_LABEL[st] || st })));
  }
}

// ── detail ──
async function renderDetail() {
  const pane = $('pane-app'); pane.replaceChildren();
  const a = S.check?.apps.find((x) => x.id === S.sel);
  if (!a) { pane.append(h('p', { class: 'empty', text: 'Pick an app on the left.' })); return; }
  const edits = editsByApp();
  const st = appState(a, edits);
  pane.append(h('div', { class: 'detail-head' }, h('h1', { text: a.name }), h('span', { class: `badge b-${st}`, text: STATE_LABEL[st] || st })));
  const vers = h('div', { class: 'vers' }, h('div', { class: 'ver' }, h('div', { class: 'k', text: 'This Mac' }), h('div', { class: 'v num', text: a.version || '—' })));
  for (const t of a.platforms) vers.append(h('div', { class: 'ver' }, h('div', { class: 'k', text: `Published · ${OS[t]}` }), h('div', { class: 'v num', text: a.published?.[t]?.version || 'never' })));
  pane.append(vers);
  if (a.detail && ['behind', 'clash', 'unbumped', 'missing'].includes(a.state)) pane.append(h('div', { class: `callout ${a.state === 'unbumped' || a.state === 'missing' ? 'warn' : 'fail'}`, text: a.detail }));

  // version
  const vin = h('input', { type: 'text', value: a.version || '', 'aria-label': 'Version', class: 'num' });
  const bump = (part) => async () => { const r = await api.bump(a.id, a.version, part); r.ok ? (toast(`${a.name} is now ${r.version}`), runCheck({ quiet: true })) : toast(r.message); };
  pane.append(h('div', { class: 'section' }, h('h2', { text: 'Version' }),
    h('p', { class: 'muted small', text: 'Utility Hub only offers an update when this goes up. Use patch for fixes, minor for new features.' }),
    h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: bump('patch'), disabled: S.busy || !a.version, text: 'Bump patch' }), h('button', { class: 'btn ghost small', onclick: bump('minor'), disabled: S.busy || !a.version, text: 'Minor' }), h('button', { class: 'btn ghost small', onclick: bump('major'), disabled: S.busy || !a.version, text: 'Major' }),
      h('span', { class: 'muted small', text: 'or set' }), vin, h('button', { class: 'btn ghost small', disabled: S.busy, onclick: async () => { const r = await api.setVersion(a.id, vin.value.trim()); r.ok ? (toast(`${a.name} is now ${r.version}`), runCheck({ quiet: true })) : toast(r.message); }, text: 'Set' }))));

  // what's new
  const notes = await api.notes(a.name);
  const current = notes.filter((n) => n.version === a.version);
  const ta = h('textarea', { placeholder: `What changed in ${a.name} ${a.version}? This is what Utility Hub shows under "What's new".`, maxlength: '400' });
  pane.append(h('div', { class: 'section' }, h('h2', { text: `What's new in ${a.version || ''}` }),
    current.length ? h('ul', { class: 'note-list' }, current.map((n) => h('li', {}, n.text || h('span', { class: 'muted', text: '(no text)' }), h('div', { class: 'when', text: n.date })))) : h('p', { class: 'muted small', text: a.ship.length ? 'No note yet for this version.' : 'Notes are added to the version on this Mac.' }),
    ta, h('div', { class: 'row gap-top' }, h('button', { class: 'btn small', disabled: S.busy, onclick: async () => { if (!ta.value.trim()) return toast('Write a line about what changed first.'); const r = await api.note(a.id, ta.value); r.ok ? (toast('Note added'), runCheck({ quiet: true })) : toast(r.message || 'Couldn\'t add it.'); }, text: 'Add note' }))));

  // edits
  const files = await api.changes(a.id);
  if (files.length) pane.append(h('div', { class: 'section' }, h('h2', { text: `Uncommitted edits (${files.length})` }),
    h('p', { class: 'muted small', text: 'Publishing commits and pushes these with the update.' }),
    h('ul', { class: 'file-list' }, files.slice(0, 40).map((f) => h('li', {}, h('b', { text: f.state }), f.file))), files.length > 40 ? h('p', { class: 'muted small', text: `…and ${files.length - 40} more` }) : ''));
  if (notes.length > current.length) pane.append(h('div', { class: 'section' }, h('h2', { text: 'Earlier versions' }), h('ul', { class: 'note-list' }, notes.filter((n) => n.version !== a.version).slice(0, 8).map((n) => h('li', {}, h('strong', { class: 'num', text: `${n.version}  ` }), n.text, h('div', { class: 'when', text: n.date }))))));
  pane.append(h('div', { class: 'section' }, h('button', { class: 'link', onclick: () => api.openPath(`apps/${a.id}`), text: `Open apps/${a.id} in Finder` })));
}

// ── history ──
async function renderHistory() {
  const pane = $('pane-history'); pane.replaceChildren();
  const list = await api.history();
  const repo = S.check?.repo;
  if (repo) pane.append(h('p', { class: 'small' }, h('button', { class: 'link', onclick: () => api.openRelease(repo), text: 'Open the release page on GitHub' })));
  if (!list.length) { pane.append(h('p', { class: 'empty', text: 'No publishes yet.' })); return; }
  pane.append(h('ul', { class: 'hist' }, list.map((x) => h('li', {},
    h('div', {}, h('div', { class: 'apps-l', text: x.apps || '(nothing new)' }), h('div', { class: 'meta', text: `${new Date(x.date).toLocaleString()} · ${x.author}` })),
    repo ? h('a', { onclick: () => api.openCommit(repo, x.hash), text: x.hash }) : h('span', { class: 'meta', text: x.hash })))));
}
function renderTabs() {
  for (const b of $('tabs').children) b.setAttribute('aria-selected', String(b.dataset.t === S.tab));
  $('pane-app').hidden = S.tab !== 'app'; $('pane-history').hidden = S.tab !== 'history';
}

// ── publish ──
function renderPublishbar() {
  const c = S.check;
  const bar = $('publishbar'); bar.hidden = false;
  const n = S.picked.size;
  const sum = $('pb-summary'); sum.replaceChildren();
  if (!c) sum.append('Run the checks to see what can be published.');
  else if (!c.ready.length) sum.append('Nothing has a new version yet.');
  else {
    const names = c.apps.filter((a) => S.picked.has(a.id)).map((a) => `${a.name} ${a.version}`);
    sum.append(h('strong', { text: n ? `${n} of ${c.ready.length} selected: ` : 'Nothing selected. ' }), names.join(', '), n ? h('span', { text: ' — Mac and Windows' }) : '');
  }
  const can = !!c && c.ok && n > 0 && !S.busy;
  $('btn-publish').disabled = !can;
  $('btn-publish').textContent = S.busy === 'publish' ? 'Publishing…' : n ? `Publish ${n} app${n === 1 ? '' : 's'}` : 'Publish';
  $('btn-dry').disabled = !c || !n || !!S.busy;
  $('btn-sync').disabled = !!S.busy; $('btn-check').disabled = !!S.busy;
}
function selectedApps() { return S.check && S.picked.size === S.check.ready.length ? [] : [...S.picked]; }
async function doTask(kind, fn, title) {
  openDrawer(title);
  const r = await fn();
  if (r.cancelled) logLine('Stopped.', 'err');
  else if (r.code === 0) logLine(kind === 'publish' ? 'Done. Every Utility Hub will see the update within 15 minutes.' : 'Done.', 'ok');
  else if (!($('log').textContent || '').includes(r.message || '\u0000')) logLine(r.message || 'It stopped with an error.', 'err');
  $('drawer-step').textContent = r.code === 0 ? 'Finished' : r.cancelled ? 'Stopped' : 'Stopped with a problem';
  if (r.code === 0 && kind === 'publish') { toast('Published'); notify('Slipway', 'Publish finished.'); }
  else if (r.code !== 0 && !r.cancelled && kind === 'publish') notify('Slipway', 'Publish stopped with a problem.');
  await runCheck({ quiet: true });
  if (S.tab === 'history') renderHistory();
  return r;
}
function notify(title, body) { try { if (!document.hasFocus()) new Notification(title, { body }); } catch {} }
const doSync = () => doTask('sync', () => api.sync(), 'Syncing with GitHub');
async function clearLock() { const r = await api.clearLock(); if (!r.cancelled) { toast(r.code === 0 ? 'Lock cleared' : r.message); runCheck({ quiet: true }); } }

$('btn-publish').onclick = () => {
  const names = S.check.apps.filter((a) => S.picked.has(a.id)).map((a) => `${a.name} ${a.version}`);
  if (!confirm(`Publish ${names.join(', ')} to every Utility Hub?\n\nSlipway checks again, builds for Mac and Windows, uploads, then pushes the source.`)) return;
  doTask('publish', () => api.publish(selectedApps()), 'Publishing');
};
$('btn-dry').onclick = () => doTask('dry-run', () => api.dryRun(selectedApps()), 'Dry run (nothing is built or uploaded)');
$('btn-sync').onclick = doSync;
$('btn-check').onclick = () => runCheck();
$('btn-commit').onclick = async () => { const r = await api.commit($('commit-msg').value); if (r.ok) { $('commit-msg').value = ''; toast('Committed. Sync can combine now.'); runCheck({ quiet: true }); } else toast(r.message); };
$('filter').onclick = (e) => { if (e.target.dataset.f) { S.filter = e.target.dataset.f; renderFilter(); renderApps(); } };
$('tabs').onclick = (e) => { if (e.target.dataset.t) { S.tab = e.target.dataset.t; renderTabs(); S.tab === 'history' ? renderHistory() : renderDetail(); } };

// ── log drawer ──
function openDrawer(title) { $('drawer').hidden = false; $('btn-log').hidden = false; $('drawer-title').textContent = title; $('drawer-step').textContent = ''; $('log').replaceChildren(); S.lines = 0; }
function logLine(text, cls) {
  const log = $('log');
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.append(h('div', { class: cls || '', text }));
  if (++S.lines > 4000) log.firstChild.remove();
  if (near) log.scrollTop = log.scrollHeight;
}
api.onLine(({ kind, line, isErr }) => {
  if (kind === 'clone') return;
  const t = line.trim();
  if (!t) return;
  const cls = /^▸/.test(t) ? 'step' : /^✓/.test(t) ? 'ok' : /^✗/.test(t) || (isErr && /error|fail/i.test(t)) ? 'err' : '';
  if (cls === 'step') $('drawer-step').textContent = t.replace(/^▸\s*/, '');
  logLine(line, cls);
});
api.onTaskStart((kind) => { S.busy = kind; $('btn-cancel').hidden = false; renderPublishbar(); });
api.onTaskEnd(() => { S.busy = null; $('btn-cancel').hidden = true; renderPublishbar(); });
$('btn-hide').onclick = () => { $('drawer').hidden = true; };
$('btn-log').onclick = () => { $('drawer').hidden = !$('drawer').hidden; };
$('btn-cancel').onclick = () => { if (S.busy !== 'publish' || confirm('Stop publishing? Whatever finished uploading stays; the next publish carries on from there.')) api.cancel(); };

api.onFocus(() => { if (S.check && Date.now() - S.lastCheck > 60000) runCheck({ quiet: true }); });

function renderAll() { renderWhere(); renderBanner(); renderChecks(); renderFilter(); renderApps(); renderTabs(); S.tab === 'app' ? renderDetail() : renderHistory(); renderPublishbar(); }

async function boot() {
  S.state = await api.state();
  document.body.classList.toggle('mac', S.state.platform === 'darwin');
  renderWhere();
  if (!S.state.root) return showSetup();
  $('setup').hidden = true; $('main').hidden = false; $('btn-sync').hidden = false; $('btn-check').hidden = false;
  renderPublishbar();
  runCheck();
}
boot();
