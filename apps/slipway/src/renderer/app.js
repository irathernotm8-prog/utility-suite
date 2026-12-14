/* Slipway renderer: a departures board for app updates. The checks come from `./utility check --json`;
   this file only shows them and runs the commands. Look and feel borrowed from Concourse (board.css, flap.js). */
const api = window.slipway;
const $ = (id) => document.getElementById(id);
const S = { state: null, check: null, view: 'board', filter: 'ship', sel: null, picked: new Set(), pickTouched: false, busy: null, lastCheck: 0, history: [], run: null };
const OS = { mac: 'MAC', win: 'WIN', linux: 'LINUX' };
// status → what the board shows (flap text, tone) and a plain sentence for the hero/gate
const STATUS = {
  ready: ['READY', 'green'], new: ['NEW', 'green'], current: ['PUBLISHED', 'dim'], edited: ['EDITED', null],
  unbumped: ['NOT BUMPED', null], behind: ['BEHIND', 'red'], clash: ['CLASH', 'red'], missing: ['NO PACKAGE', 'red'],
};

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v; // only ever our own icon SVGs
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
}
const flapEl = (text, o = {}) => { const s = h('span'); flap(s, text, { ...o, instant: o.instant !== false }); return s; };
const btn = (label, onclick, cls = 'btn sm', icon) => h('button', { class: cls, onclick }, icon ? h('span', { html: ic(icon) }) : '', label);
function toast(msg, tone = '', ms = 3600) {
  const t = h('div', { class: `toast ${tone}`, text: msg });
  $('toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 320); }, ms);
}
const ago = (iso) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
const editsByApp = () => { const by = {}; for (const f of S.check?.git?.dirty || []) if (f.startsWith('apps/')) { const id = f.split('/')[1]; by[id] = (by[id] || 0) + 1; } return by; };
const appState = (a, edits) => (a.state === 'current' && edits[a.id] ? 'edited' : a.state);

// ───────────────────────── setup (a Mac without the folder yet)
function renderSetup() {
  setRail(false);
  const t = S.state.tools;
  const m = $('main'); m.className = ''; m.replaceChildren();
  const log = h('pre', { class: 'clonelog', hidden: true });
  const cloneBtn = btn('Download from GitHub', async () => {
    log.hidden = false; log.textContent = ''; cloneBtn.disabled = true;
    const off = api.onLine(({ kind, line }) => { if (kind === 'clone') { log.textContent += line + '\n'; log.scrollTop = log.scrollHeight; } });
    const r = await api.clone(); off(); cloneBtn.disabled = false;
    if (r.code === 0) { toast('Downloaded. Checking…', 'green'); boot(); } else toast(r.message || 'Couldn\'t download it.', 'red', 6000);
  }, 'btn lamp bigbtn', 'sync');
  m.append(h('div', { class: 'welcome' }, h('div', { class: 'wbrd' },
    h('div', { class: 'wt' }, flapEl('SLIPWAY', { instant: false })),
    h('p', { class: 'lede', text: 'Publish Utility Suite updates from this Mac. Slipway checks everything first, so two Macs never clash.' }),
    h('ol', { class: 'steps' },
      h('li', { class: t.git ? 'done' : 'bad' }, h('b', { text: 'git' }), t.git ? ' is installed.' : ' is missing. In Terminal, run xcode-select --install.'),
      h('li', { class: t.node && t.npm ? 'done' : 'bad' }, h('b', { text: 'Node.js and npm' }), t.node && t.npm ? ' are installed.' : ' are missing. Install them from nodejs.org; builds need them.'),
      h('li', {}, h('b', { text: 'The Utility Package folder. ' }), `Download it to ${S.state.defaultRoot.replace(/^\/Users\/[^/]+/, '~')}, or choose a copy that's already on this Mac.`),
      h('li', {}, h('b', { text: 'GitHub sign-in. ' }), 'Comes next: Slipway shows a button for it once the folder is here.')),
    h('div', { class: 'wbtns' }, cloneBtn, btn('Choose folder…', async () => { const r = await api.chooseRoot(); if (r.ok) boot(); else if (r.message) toast(r.message, 'red'); }, 'btn bigbtn')),
    log)));
  hydrateIcons(m);
  renderTicker();
}

// ───────────────────────── checks
async function runCheck({ quiet } = {}) {
  if (S.busy) return;
  S.lastCheck = Date.now();
  if (!quiet) { S.checking = true; if (S.view === 'board') renderHero(); }
  const r = await api.check();
  S.checking = false;
  if (r.error === 'no-root') return boot();
  if (r.error) { S.check = null; S.checkError = r.error; render(); return; }
  S.check = r; S.checkError = null;
  const ready = new Set(r.ready);
  for (const id of [...S.picked]) if (!ready.has(id)) S.picked.delete(id);
  if (!S.pickTouched) r.ready.forEach((id) => S.picked.add(id));
  if (!S.sel || !r.apps.find((a) => a.id === S.sel)) S.sel = r.ready[0] || (r.apps.find((a) => a.state !== 'current') || r.apps[0])?.id;
  S.history = await api.history();
  render();
}

// ───────────────────────── board view
function renderBoard() {
  const m = $('main'); m.className = 'boardview'; m.replaceChildren();
  const clock = h('span', { class: 'bigclock', id: 'clock' }), date = h('span', { class: 'bigdate', id: 'date' });
  m.append(h('header', { class: 'top' },
    h('div', { class: 'clockwrap' }, clock, h('div', { class: 'cl2' }, date, h('div', { class: 'where', id: 'where' }))),
    h('div', { class: 'hero', id: 'hero' })));
  m.append(h('div', { class: 'grid' },
    h('section', { class: 'board dep' }, h('header', {}, h('span', { class: 'title', text: 'Departures' }), h('span', { class: 'sub', id: 'depSub' }), filterSeg()), h('div', { class: 'body', id: 'depBody' })),
    h('section', { class: 'board checks' }, h('header', {}, h('span', { class: 'title', text: 'Pre-flight' }), h('span', { class: 'grow' }), h('span', { class: 'sub', id: 'checkedAt' }), btn('', () => runCheck(), 'btn ghost sm icon', 'sync')), h('div', { class: 'body', id: 'checksBody' })),
    h('section', { class: 'board gate' }, h('header', {}, h('span', { class: 'title', text: 'Gate' }), h('span', { class: 'sub', id: 'gateSub' })), h('div', { class: 'body', id: 'gateBody' }))));
  tickClock(true);
  renderHero(); renderWhere(); renderDepartures(); renderChecks(); renderGate();
  hydrateIcons(m);
}
function tickClock(instant) {
  const c = $('clock'); if (!c) return;
  flapClock(c, Date.now(), { instant });
  const d = new Date();
  flap($('date'), d.toLocaleDateString('en-US', { weekday: 'short', day: '2-digit', month: 'short' }).replace(',', ''), { tone: 'dim', instant });
}
function renderWhere() {
  const w = $('where'); if (!w) return;
  const g = S.check?.git;
  w.textContent = [S.state.machine, g?.branch ? `${g.branch} @ ${g.head}` : null].filter(Boolean).join(' · ');
  w.title = S.state.root || '';
}
function heroState() {
  const c = S.check;
  if (S.busy === 'publish') return { cls: 'go', flapText: 'PUBLISHING', tone: 'green', sub: 'Building for Mac and Windows, then uploading. Every Utility Hub sees it when this finishes.' };
  if (S.checking && !c) return { cls: 'idle', flapText: 'CHECKING', tone: null, sub: 'Comparing this Mac with GitHub…' };
  if (S.checkError) return { cls: 'hold', flapText: 'NO SIGNAL', tone: 'red', sub: S.checkError };
  if (!c) return { cls: 'idle', flapText: 'CHECKING', tone: null, sub: '' };
  const fails = c.items.filter((i) => i.state === 'fail');
  if (fails.length) return { cls: 'hold', flapText: 'HOLD', tone: 'red', sub: `${fails[0].label}: ${fails[0].detail}${fails.length > 1 ? `  (+${fails.length - 1} more)` : ''}` };
  if (!c.ready.length) return { cls: 'idle', flapText: 'NO DEPARTURES', tone: 'dim', sub: 'Every app is published. Bump an app\'s version at its gate to send it out.' };
  const warns = c.items.filter((i) => i.state === 'warn');
  return { cls: 'go', flapText: `READY ${S.picked.size}/${c.ready.length}`, tone: 'green', sub: warns.length ? `${warns[0].label}: ${warns[0].detail}` : 'All pre-flight checks passed. Mac and Windows.' };
}
function renderHero() {
  const el = $('hero'); if (!el) return;
  const s = heroState();
  el.className = `hero ${s.cls}`;
  const f = h('span');
  el.replaceChildren(h('div', { class: 'hl' }, f, h('div', { class: 'hm', text: s.sub, title: s.sub })),
    h('div', { class: 'hbtns' },
      btn('Dry run', dryRun, 'btn bigbtn', 'play'),
      Object.assign(btn(S.busy === 'publish' ? 'Publishing' : `Publish${S.picked.size ? ` ${S.picked.size}` : ''}`, confirmPublish, 'btn lamp bigbtn', 'depart'), { id: 'pubBtn' })));
  const can = S.check && S.check.ok && S.picked.size > 0 && !S.busy;
  el.querySelector('#pubBtn').disabled = !can;
  el.querySelectorAll('.btn')[0].disabled = !S.check || !S.picked.size || !!S.busy;
  flap(f, s.flapText, { tone: s.tone });
  updatePip();
}
function filterSeg() {
  const seg = h('div', { class: 'seg', id: 'filter' });
  for (const [k, l] of [['ship', 'To publish'], ['changed', 'Changed'], ['all', 'All']]) seg.append(h('button', { class: S.filter === k ? 'on' : '', onclick: () => { S.filter = k; seg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', ['ship', 'changed', 'all'][i] === k)); renderDepartures(); }, text: l }));
  return seg;
}
function renderDepartures() {
  const body = $('depBody'); if (!body) return;
  body.replaceChildren();
  const c = S.check;
  if (!c) { body.append(h('div', { class: 'empty', text: S.checkError ? 'No signal from the check' : 'Reading the board…' })); return; }
  const edits = editsByApp();
  const list = c.apps.filter((a) => S.filter === 'all' ? true : S.filter === 'ship' ? c.ready.includes(a.id) || ['behind', 'clash'].includes(a.state) : a.state !== 'current' || edits[a.id]);
  $('depSub').textContent = `${c.ready.length} ready · ${c.apps.length} apps`;
  if (!list.length) {
    body.append(h('div', { class: 'empty', text: S.filter === 'ship' ? 'No departures scheduled. Pick an app under All and bump its version.' : 'Nothing has changed since the last publish.' }));
    return;
  }
  const tb = h('tbody');
  for (const a of list) {
    const st = appState(a, edits);
    const ready = c.ready.includes(a.id);
    const tick = h('input', { type: 'checkbox', class: 'tick', title: ready ? 'Include in this publish' : 'Nothing new to publish', disabled: !ready || !!S.busy, onclick: (e) => e.stopPropagation(),
      onchange: (e) => { S.pickTouched = true; e.target.checked ? S.picked.add(a.id) : S.picked.delete(a.id); renderHero(); } });
    tick.checked = ready && S.picked.has(a.id);
    const pubs = [...new Set(Object.values(a.published || {}).filter(Boolean).map((p) => p.version))];
    const ver = h('span', { class: 'ver' }, ready && pubs.length ? [h('span', { class: 'from', text: pubs.join('/') }), h('span', { class: 'arr', text: '→' }), h('span', { class: 'to', text: a.version })] : h('span', { class: ready ? 'to' : 'from', text: a.version || '—' }));
    const [txt, tone] = STATUS[st] || [st.toUpperCase(), null];
    const status = h('span'); flap(status, txt, { tone, len: 10, instant: true });
    tb.append(h('tr', { class: `drow${S.sel === a.id ? ' sel' : ''}${st === 'current' ? ' gone' : ''}`, onclick: () => { S.sel = a.id; renderDepartures(); renderGate(); } },
      h('td', { class: 'cb' }, tick),
      h('td', {}, h('div', { class: 'appn', text: a.name }), a.detail && st !== 'current' ? h('div', { class: 'appd', text: a.detail, title: a.detail }) : ''),
      h('td', { class: 'time' }, ver),
      h('td', { class: 'gate' }, h('span', { class: 'plats' }, a.platforms.map((p) => h('span', { class: 'tag', text: OS[p] })))),
      h('td', { class: 'status' }, status)));
  }
  body.append(h('table', { class: 'rows' }, h('thead', {}, h('tr', {}, h('th', {}), h('th', { text: 'App' }), h('th', { text: 'Version' }), h('th', { text: 'Platform' }), h('th', { text: 'Status' }))), tb));
}
function renderChecks() {
  const body = $('checksBody'); if (!body) return;
  body.replaceChildren();
  const c = S.check;
  $('checkedAt').textContent = c ? ago(c.at) : '';
  if (!c) { body.append(h('div', { class: 'empty', text: S.checkError || 'Checking…' })); return; }
  const order = { fail: 0, warn: 1, info: 2, ok: 3 };
  const items = c.items.filter((i) => !i.id.startsWith('note-') && !(i.id.startsWith('app-') && i.state !== 'fail')).sort((a, b) => order[a.state] - order[b.state]);
  for (const i of items.filter((x) => x.state !== 'ok')) body.append(checkRow(i));
  const oks = items.filter((i) => i.state === 'ok');
  if (oks.length) body.append(h('div', { class: 'ck okline' }, h('span', { class: 'lampdot ok' }), h('div', {}, h('div', { class: 'lb', text: `${oks.length} clear` }), h('div', { class: 'dt', text: oks.map((i) => i.label).join(' · ') }))));
  const g = c.git || {};
  if (g.dirty?.length && g.ahead && g.behind) {
    const inp = h('input', { class: 'input', placeholder: 'Describe these edits, e.g. Lumen: new chart filters', maxlength: '120' });
    body.append(h('div', { class: 'commit' }, inp, btn('Commit', async () => { const r = await api.commit(inp.value); if (r.ok) { toast('Committed. Sync can combine them now.', 'green'); runCheck({ quiet: true }); } else toast(r.message, 'red'); }, 'btn sm', 'commit')));
  }
  hydrateIcons(body);
}
function checkRow(i) {
  const acts = h('div', { class: 'acts' });
  const g = S.check.git;
  if (i.id === 'sync' && i.state !== 'ok' && !(g.dirty.length && g.ahead)) acts.append(btn('Sync now', doSync, 'btn sm', 'sync'));
  if (i.id === 'gh' && i.state !== 'ok') acts.append(btn('Set up GitHub', async () => { const r = await api.githubSetup(); toast(r.ok ? 'Finish signing in in Terminal, then come back here.' : r.message, r.ok ? '' : 'red', 5000); }, 'btn sm'));
  if (i.id === 'lock' && i.state === 'fail') acts.append(btn('Clear lock…', clearLock, 'btn sm danger', 'lock'));
  if (i.id === 'unsaved' && i.state !== 'ok') acts.append(btn('Show edited apps', () => { S.filter = 'changed'; renderBoard(); }, 'btn ghost sm'));
  return h('div', { class: 'ck' }, h('span', { class: `lampdot ${i.state}` }),
    h('div', {}, h('div', { class: 'lb', text: i.label }), i.detail ? h('div', { class: 'dt', text: i.detail }) : '', i.fix && i.state !== 'ok' ? h('div', { class: 'fx', text: i.fix }) : '', acts.childNodes.length ? acts : ''));
}
async function renderGate() {
  const body = $('gateBody'); if (!body) return;
  const a = S.check?.apps.find((x) => x.id === S.sel);
  if (!a) { body.replaceChildren(h('div', { class: 'empty', text: 'Pick an app on the board' })); $('gateSub').textContent = ''; return; }
  const [notes, files] = await Promise.all([api.notes(a.name), api.changes(a.id)]);
  if (S.sel !== a.id) return; // the selection moved while reading
  body.replaceChildren();
  $('gateSub').textContent = a.platforms.map((p) => OS[p]).join(' · ');
  const edits = editsByApp();
  const st = appState(a, edits);
  const [txt, tone] = STATUS[st] || [st.toUpperCase(), null];
  body.append(h('div', { class: 'gname' }, flapEl(a.name, { tone: 'white' }), h('span', { class: 'grow' }), flapEl(txt, { tone })));
  const vg = h('div', { class: 'vgrid' }, h('div', { class: 'vbox' }, h('span', { class: 'eyebrow', text: 'This Mac' }), flapEl(a.version || '—')));
  for (const p of a.platforms) vg.append(h('div', { class: 'vbox' }, h('span', { class: 'eyebrow', text: `Out · ${OS[p]}` }), flapEl(a.published?.[p]?.version || 'NEVER', { tone: 'dim' })));
  body.append(vg);
  if (a.detail && ['behind', 'clash', 'missing'].includes(a.state)) body.append(h('div', { class: 'callout red', text: a.detail }));
  if (a.state === 'unbumped') body.append(h('div', { class: 'callout lamp', text: `${a.detail}. Bump it so Utility Hub offers the update.` }));

  const vin = h('input', { class: 'input ver-in', value: a.version || '', 'aria-label': 'Version' });
  const done = (r) => { if (r.ok) { toast(`${a.name} is now ${r.version}`, 'green'); runCheck({ quiet: true }); } else toast(r.message, 'red'); };
  const off = !!S.busy || !a.version;
  body.append(h('div', { class: 'sec' }, h('span', { class: 'eyebrow', text: 'Version' }),
    h('div', { class: 'row' },
      Object.assign(btn('Patch', async () => done(await api.bump(a.id, a.version, 'patch')), 'btn sm'), { disabled: off }),
      Object.assign(btn('Minor', async () => done(await api.bump(a.id, a.version, 'minor')), 'btn sm'), { disabled: off }),
      Object.assign(btn('Major', async () => done(await api.bump(a.id, a.version, 'major')), 'btn sm'), { disabled: off }),
      h('span', { class: 'grow' }), vin, Object.assign(btn('Set', async () => done(await api.setVersion(a.id, vin.value.trim())), 'btn ghost sm'), { disabled: !!S.busy })),
    h('div', { class: 'dim small', text: 'Patch for fixes, minor for new features. Utility Hub only offers an update when this goes up.' })));

  const current = notes.filter((n) => n.version === a.version);
  const ta = h('textarea', { class: 'input', rows: '2', placeholder: `What changed in ${a.version}? Utility Hub shows this under "What's new".`, maxlength: '400' });
  body.append(h('div', { class: 'sec' }, h('span', { class: 'eyebrow', text: `What's new in ${a.version || ''}` }),
    current.length ? h('div', { class: 'notes' }, current.map((n) => h('div', { class: 'note' }, n.text || h('span', { class: 'dim', text: '(no text)' }), h('span', { class: 'nd', text: n.date })))) : (a.ship.length ? h('div', { class: 'callout lamp', text: 'No note yet for this version.' }) : ''),
    ta, h('div', { class: 'row' }, Object.assign(btn('Add note', async () => {
      if (!ta.value.trim()) return toast('Write a line about what changed first.', 'red');
      const r = await api.note(a.id, ta.value); if (r.ok) { toast('Note added', 'green'); runCheck({ quiet: true }); } else toast(r.message || 'Couldn\'t add it.', 'red');
    }, 'btn sm'), { disabled: !!S.busy }))));

  if (files.length) body.append(h('div', { class: 'sec' }, h('span', { class: 'eyebrow', text: `Uncommitted edits · ${files.length}` }),
    h('div', { class: 'files' }, files.slice(0, 30).map((f) => h('div', {}, h('b', { text: f.state }), f.file)), files.length > 30 ? h('div', { text: `…and ${files.length - 30} more` }) : ''),
    h('div', { class: 'dim small', text: 'Publishing commits and pushes these with the update.' })));
  const older = notes.filter((n) => n.version !== a.version).slice(0, 6);
  if (older.length) body.append(h('div', { class: 'sec' }, h('span', { class: 'eyebrow', text: 'Earlier' }), h('div', { class: 'notes' }, older.map((n) => h('div', { class: 'note' }, h('span', { class: 'nv', text: n.version }), n.text, h('span', { class: 'nd', text: n.date }))))));
  body.append(h('div', {}, h('button', { class: 'linkbtn', onclick: () => api.openPath(`apps/${a.id}`), html: `${ic('folder')}<span>Open apps/${a.id}</span>` })));
}

// ───────────────────────── log view
function renderLog() {
  const m = $('main'); m.className = 'logview'; m.replaceChildren();
  const repo = S.check?.repo;
  m.append(h('header', { class: 'top' }, h('div', { class: 'hl' }, flapEl('DEPARTED', { instant: false }), h('div', { class: 'hm', text: 'Every publish from any Mac, newest first.' })), h('span', { class: 'grow' }),
    repo ? btn('Release page', () => api.openRelease(repo), 'btn', 'ext') : ''));
  const board = h('section', { class: 'board logboard' }, h('header', {}, h('span', { class: 'title', text: 'Log' }), h('span', { class: 'sub', text: `${S.history.length} publishes` })));
  const body = h('div', { class: 'body' });
  if (!S.history.length) body.append(h('div', { class: 'empty', text: 'No publishes yet' }));
  else {
    const tb = h('tbody');
    for (const x of S.history) {
      const d = new Date(x.date);
      const t = h('span'); flap(t, `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, { instant: true });
      tb.append(h('tr', { class: 'drow', onclick: () => repo && api.openCommit(repo, x.hash) },
        h('td', { class: 'time' }, t), h('td', { class: 'when gate', text: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase() }),
        h('td', {}, h('div', { class: 'appn', text: x.apps || '(nothing new)' })), h('td', { class: 'gate', text: x.author.toUpperCase() }), h('td', { class: 'act' }, h('span', { class: 'tag', text: x.hash }))));
    }
    body.append(h('table', { class: 'rows' }, h('thead', {}, h('tr', {}, h('th', { text: 'Time' }), h('th', { text: 'Date' }), h('th', { text: 'Apps' }), h('th', { text: 'By' }), h('th', { text: 'Commit' }))), tb));
  }
  board.append(body); m.append(board);
  hydrateIcons(m);
}

// ───────────────────────── ticker
function renderTicker(line) {
  const tape = $('tape'), label = $('tickLabel');
  if (S.busy) {
    label.textContent = { publish: 'PUBLISHING', sync: 'SYNCING', 'dry-run': 'DRY RUN', unlock: 'UNLOCKING' }[S.busy] || 'WORKING';
    label.className = 'label busy';
    tape.className = 'tape still';
    if (line != null) tape.replaceChildren(h('span', { class: 'led', text: line }));
    return;
  }
  label.className = `label${S.check && !S.check.ok ? ' red' : ''}`;
  label.textContent = S.check && !S.check.ok ? 'HOLD' : 'LIVE';
  tape.className = 'tape';
  const items = [];
  const c = S.check;
  if (c) {
    const g = c.git || {};
    items.push(['', g.behind ? `GITHUB IS ${g.behind} AHEAD — SYNC BEFORE EDITING` : `SOURCE IN STEP WITH GITHUB · ${g.head || ''}`]);
    if (c.ready.length) items.push(['green', `NOW BOARDING: ${c.apps.filter((a) => c.ready.includes(a.id)).map((a) => `${a.name} ${a.version}`).join(' · ')}`]);
    if (c.lock && !c.lock.mine) items.push(['red', `${c.lock.machine} IS PUBLISHING (${c.lock.ageMin} MIN)`]);
    for (const x of S.history.slice(0, 5)) items.push(['dim', `DEPARTED ${ago(x.date).toUpperCase()}: ${x.apps}`]);
  } else items.push(['', S.state?.root ? 'CHECKING WITH GITHUB…' : 'WELCOME TO SLIPWAY']);
  tape.replaceChildren(...items.map(([tone, t]) => h('span', { class: `led ${tone}`, text: t })));
}

// ───────────────────────── publish, dry run, sync
function confirmPublish() {
  const c = S.check;
  const apps = c.apps.filter((a) => S.picked.has(a.id));
  const scrim = h('div', { class: 'scrim', onclick: (e) => { if (e.target === scrim) scrim.remove(); } });
  const go = btn(`Publish ${apps.length}`, () => { scrim.remove(); doTask('publish', () => api.publish(selectedApps())); }, 'btn lamp', 'depart');
  scrim.append(h('div', { class: 'modal' },
    h('header', {}, flapEl('FINAL CALL', { instant: false })),
    h('div', { class: 'mbody' }, 'Slipway checks again, builds for Mac and Windows, uploads, then pushes the source. Every Utility Hub sees the update when it finishes.',
      h('ul', { class: 'mlist' }, apps.map((a) => h('li', {}, h('b', { text: a.name }), h('span', { class: 'ver' }, h('span', { class: 'from', text: [...new Set(Object.values(a.published || {}).filter(Boolean).map((p) => p.version))].join('/') || 'new' }), h('span', { class: 'arr', text: '→' }), h('span', { class: 'to', text: a.version }), h('span', { class: 'arr', text: ' ' }), h('span', { class: 'from', text: a.ship.map((p) => OS[p]).join(' + ') })))))),
    h('footer', {}, btn('Not yet', () => scrim.remove(), 'btn'), go)));
  $('layer').append(scrim);
  hydrateIcons(scrim);
  setTimeout(() => go.focus(), 50);
}
const selectedApps = () => (S.check && S.picked.size === S.check.ready.length ? [] : [...S.picked]);
const dryRun = () => doTask('dry-run', () => api.dryRun(selectedApps()));
const doSync = () => doTask('sync', () => api.sync());
async function clearLock() { const r = await api.clearLock(); if (!r.cancelled) { toast(r.code === 0 ? 'Lock cleared' : r.message, r.code === 0 ? 'green' : 'red'); runCheck({ quiet: true }); } }

// The run board's status flaps hold STEP_LEN letters. The build tool's step names are longer ("Checking before
// publishing", "Lumen → macOS (arm64)"), so each becomes a short label made of whole words; the full step stays in the log.
const STEP_LEN = 18;
const OS_SHORT = { macos: 'MAC', mac: 'MAC', windows: 'WIN', win: 'WIN', linux: 'LINUX' };
function stepLabel(full) {
  const t = String(full).trim();
  let m;
  if (/^checking|^checks$|^apps$/i.test(t)) return 'CHECKING';
  if (/^syncing/i.test(t)) return 'SYNCING';
  if (/^pushing/i.test(t)) return 'PUSHING';
  if (/^upload/i.test(t)) return 'UPLOADING';
  if ((m = /^(?:build\s+)?(.+?)\s*(?:→|\bfor\b)\s*(macOS|Mac|Windows|Win|Linux)\b/i.exec(t))) return fit(`${m[1]} · ${OS_SHORT[m[2].toLowerCase()]}`);
  return fit(t);
}
// Uppercase, plain letters, and cut at a word break so it never ends mid-word ("BEFOR").
function fit(text) {
  const clean = String(text).toUpperCase().replace(/[^A-Z0-9 ·:./-]/g, '').replace(/\s+/g, ' ').trim();
  if (clean.length <= STEP_LEN) return clean;
  const cut = clean.slice(0, STEP_LEN + 1).replace(/\s+\S*$/, '');
  return cut && cut.length >= 4 ? cut : clean.slice(0, STEP_LEN);
}
function openRun(kind) {
  const title = { publish: 'Publishing', 'dry-run': 'Dry run', sync: 'Syncing', unlock: 'Clearing lock' }[kind] || 'Working';
  $('layer').querySelector('.run')?.remove();
  const step = h('span', { class: 'stepflap' });
  const pre = h('pre');
  const stop = btn('Stop', () => { if (kind !== 'publish') return api.cancel(); askStop(); }, 'btn sm danger', 'stop');
  const close = btn('', () => run.remove(), 'btn ghost sm icon', 'x');
  close.hidden = true;
  const run = h('section', { class: 'board run' },
    h('header', {}, h('span', { class: 'title', text: title }), step, h('span', { class: 'grow' }), stop, close), h('div', { class: 'bar' }), pre);
  $('layer').append(run); hydrateIcons(run);
  flap(step, 'BOARDING', { tone: 'dim', len: STEP_LEN });
  S.run = { el: run, pre, step, stop, close, lines: 0 };
}
function askStop() {
  const scrim = h('div', { class: 'scrim', onclick: (e) => { if (e.target === scrim) scrim.remove(); } });
  scrim.append(h('div', { class: 'modal' }, h('header', {}, flapEl('STOP?', { tone: 'red' })),
    h('div', { class: 'mbody', text: 'Whatever finished uploading stays up, and the next publish carries on from there without rebuilding it.' }),
    h('footer', {}, btn('Keep going', () => scrim.remove(), 'btn'), btn('Stop publishing', () => { scrim.remove(); api.cancel(); }, 'btn danger', 'stop'))));
  $('layer').append(scrim); hydrateIcons(scrim);
}
function runLine(text, cls) {
  const r = S.run; if (!r) return;
  const near = r.pre.scrollHeight - r.pre.scrollTop - r.pre.clientHeight < 40;
  r.pre.append(h('div', { class: cls || '', text }));
  if (++r.lines > 4000) r.pre.firstChild.remove();
  if (near) r.pre.scrollTop = r.pre.scrollHeight;
}
async function doTask(kind, fn) {
  openRun(kind);
  const r = await fn();
  await new Promise((res) => setTimeout(res, 200)); // let the last log lines arrive before judging the result
  const run = S.run;
  if (run) {
    run.stop.hidden = true; run.close.hidden = false;
    if (r.cancelled) { runLine('Stopped.', 'er'); run.el.classList.add('failed'); flap(run.step, 'STOPPED', { tone: 'red', len: STEP_LEN }); }
    else if (r.code === 0) { runLine(kind === 'publish' ? 'Done. Every Utility Hub sees the update within 15 minutes.' : 'Done.', 'ok'); run.el.classList.add('done'); flap(run.step, kind === 'publish' ? 'DEPARTED' : 'DONE', { tone: 'green', len: STEP_LEN }); }
    else { if (!run.pre.textContent.includes(r.message || '\u0000')) runLine(r.message || 'It stopped with an error.', 'er'); run.el.classList.add('failed'); flap(run.step, 'HELD', { tone: 'red', len: STEP_LEN }); }
  }
  if (kind === 'publish') {
    if (r.code === 0) { toast('Published', 'green'); notify('Slipway', 'Publish finished.'); }
    else if (!r.cancelled) notify('Slipway', 'Publish stopped with a problem.');
  }
  await runCheck({ quiet: true });
}
function notify(title, body) { try { if (!document.hasFocus()) new Notification(title, { body }); } catch {} }

api.onLine(({ kind, line, isErr }) => {
  if (kind === 'clone') return;
  const t = line.trim(); if (!t) return;
  const cls = /^▸/.test(t) ? 's' : /^✓/.test(t) ? 'ok' : /^✗/.test(t) || (isErr && /error|fail/i.test(t)) ? 'er' : '';
  if (cls === 's' && S.run) { const full = t.replace(/^▸\s*/, ''); flap(S.run.step, stepLabel(full), { len: STEP_LEN }); S.run.step.title = full; }
  runLine(line, cls);
  renderTicker(t.replace(/^[▸✓✗•!]\s*/, ''));
});
api.onTaskStart((kind) => { S.busy = kind; setRail(true); renderTicker(''); if (S.view === 'board') { renderHero(); renderDepartures(); } });
api.onTaskEnd(() => { S.busy = null; setRail(true); renderTicker(); if (S.view === 'board') renderHero(); });
api.onFocus(() => { if (S.check && Date.now() - S.lastCheck > 60000) runCheck({ quiet: true }); });

// ───────────────────────── rail and shell
function setRail(on) {
  document.querySelectorAll('#rail .nav[data-view]').forEach((b) => { b.disabled = !on; b.classList.toggle('on', on && b.dataset.view === S.view); });
  $('navSync').disabled = !on || !!S.busy; $('navFolder').disabled = !on;
}
function updatePip() {
  const p = $('pipBoard'), c = S.check;
  const fail = c && !c.ok, n = c?.ready.length || 0;
  p.className = `pip${fail || n ? ' on' : ''}${fail ? ' red' : ''}`;
  p.textContent = fail ? '!' : n ? String(n) : '';
}
document.querySelectorAll('#rail .nav[data-view]').forEach((b) => b.addEventListener('click', () => { if (b.disabled) return; S.view = b.dataset.view; render(); }));
$('navSync').onclick = () => { if (!S.busy) doSync(); };
$('navFolder').onclick = () => api.openPath('');
function render() {
  if (!S.state?.root) return renderSetup();
  setRail(true);
  if (S.view === 'log') renderLog(); else renderBoard();
  updatePip(); renderTicker();
}
setInterval(() => { if (S.view === 'board') tickClock(false); }, 15000);

async function boot() {
  S.state = await api.state();
  hydrateIcons();
  render();
  if (S.state.root) runCheck();
}
boot();
