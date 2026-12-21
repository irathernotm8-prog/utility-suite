// Cel — shared state and small UI pieces: sheets (dialogs), menus, toasts, the asset picker, money and time formatting.
'use strict';
window.__errors = []; window.addEventListener('error', (e) => window.__errors.push(String(e.message))); window.addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason && e.reason.message || e.reason)));
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const call = (ch, ...a) => window.cel.call(ch, ...a);
const E = { on: (ch, fn) => window.cel.on(ch, fn) };
const S = { info: null, settings: {}, project: null, view: 'home', cat: null, jobs: [], balance: null, spend: null, sel: new Set() };
const money = (v, d = 2) => (v == null || isNaN(v) ? '—' : v > 0 && v < 0.01 ? '<$0.01' : '$' + (+v).toFixed(d));
const ago = (t) => { const s = (Date.now() - t) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return new Date(t).toLocaleDateString(); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function toast(title, body, { bad = false, ms = 3800, action } = {}) {
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : '');
  t.innerHTML = `<b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ''}${action ? ` <span class="link">${esc(action.label)}</span>` : ''}`;
  if (action) t.querySelector('.link').onclick = () => { action.run(); t.remove(); };
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), bad ? Math.max(ms, 7000) : ms);
}
const toastErr = (e) => toast('Something went wrong', e && e.message ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e), { bad: true });

// sheet(html, { cls }) → element with .close(); [data-close] buttons close it
function sheet(html, { cls = '', onClose } = {}) {
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet ${cls}">${html}</div>`; $('#sheetHost').appendChild(bg);
  const el = bg.firstElementChild; let closed = false;
  el.close = () => { if (closed) return; closed = true; bg.remove(); document.removeEventListener('keydown', key); onClose && onClose(); };
  const key = (e) => { if (e.key === 'Escape') el.close(); }; document.addEventListener('keydown', key);
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) el.close(); });
  el.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => el.close()));
  hydrateIcons(el); return el;
}
function confirmSheet(title, body, okLabel = 'OK', { danger } = {}) {
  return new Promise((res) => { const s = sheet(`<div class="sh"><h2>${esc(title)}</h2></div><div class="sb"><p class="hint" style="margin:0;font-size:13px">${body}</p></div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" id="cfOk">${esc(okLabel)}</button></div>`, { onClose: () => res(false) }); s.querySelector('#cfOk').onclick = () => { res(true); s.close(); }; });
}
// menu(anchorEl, [{ label, icon, run, danger } | '-'])
function menu(anchor, items, { align = 'left' } = {}) {
  $('#popHost').innerHTML = ''; const m = document.createElement('div'); m.className = 'menu';
  m.innerHTML = items.map((it, i) => (it === '-' ? '<hr>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}" ${it.disabled ? 'disabled style="opacity:.4"' : ''}>${it.icon ? icon(it.icon, 15) : ''}${esc(it.label)}</button>`)).join('');
  $('#popHost').appendChild(m); const r = anchor.getBoundingClientRect();
  m.style.top = Math.min(window.innerHeight - m.offsetHeight - 8, r.bottom + 6) + 'px'; m.style.left = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, align === 'right' ? r.right - m.offsetWidth : r.left)) + 'px';
  m.querySelectorAll('button').forEach((b) => (b.onclick = () => { const it = items[+b.dataset.i]; close(); if (!it.disabled) it.run(); }));
  const close = () => { m.remove(); document.removeEventListener('mousedown', out, true); }; const out = (e) => { if (!m.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('mousedown', out, true)); return m;
}

// ───────── project data
const P = () => S.project;
const assetById = (id) => (P() ? P().assets.find((a) => a.id === id) : null);
const animById = (id) => (P() ? P().animations.find((a) => a.id === id) : null);
const pictures = () => (P() ? P().assets.filter((a) => a.kind === 'image') : []);
async function reloadProject() { if (!P()) return; try { S.project = await call('projects:open', P().id); window.dispatchEvent(new CustomEvent('project')); } catch (e) { toastErr(e); } }
const modelOf = (id) => (S.cat ? S.cat.models.find((m) => m.id === id) || (S.cat.custom || []).find((m) => m.id === id) : null) || (String(id || '').startsWith('fal:') ? { id, label: id.slice(4).split('/').slice(-2).join('/'), by: 'fal.ai', kind: 'image', custom: true } : null);
const logoText = (m) => (m ? (m.by || m.label || '?').replace(/[^A-Za-z]/g, '').slice(0, 2) : '?');
function kindLabel(a) { if (a.frames) return 'Animation'; if (a.kind === 'video') return 'Clip'; const t = a.source && a.source.type; return t === 'cutout' ? 'Cut-out' : t === 'split' ? 'Cut from sheet' : t === 'sheet' ? 'Sheet' : t === 'edit' ? 'From reference' : t === 'generate' ? 'Generated' : 'Imported'; }
function thumbUrl(a) { return a.frames ? a.urls[0] : a.kind === 'video' ? a.poster : a.url; }
function fileToBytes(file) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(new Uint8Array(r.result)); r.onerror = rej; r.readAsArrayBuffer(file); }); }

// pickAssets({ title, multi, kinds: ['image','video','animation'], filter }) → [items] | null
function pickAssets({ title = 'Pick a picture', multi = false, kinds = ['image'], filter } = {}) {
  return new Promise((resolve) => {
    let items = [...(kinds.includes('image') || kinds.includes('video') ? P().assets.filter((a) => kinds.includes(a.kind)) : []), ...(kinds.includes('animation') ? P().animations : [])];
    if (filter) items = items.filter(filter);
    const chosen = new Set();
    const s = sheet(`<div class="sh"><h2>${esc(title)}</h2></div><div class="sb">${items.length ? `<input type="search" id="pkQ" placeholder="Search names and prompts"><div class="gallery small" id="pkG" style="max-height:56vh;overflow:auto;padding:2px"></div>` : `<div class="empty"><b>Nothing here yet</b>Generate or import pictures first.</div>`}</div><div class="sf"><button class="btn" id="pkImport" data-icon="upload">Import…</button><span class="grow"></span><button class="btn" data-close>Cancel</button>${multi ? '<button class="btn primary" id="pkOk">Use selected</button>' : ''}</div>`, { cls: 'wide', onClose: () => resolve(null) });
    const draw = () => { const q = ($('#pkQ', s) || {}).value?.toLowerCase() || ''; const g = $('#pkG', s); if (!g) return; g.innerHTML = items.filter((a) => !q || a.name.toLowerCase().includes(q) || String(a.source?.prompt || '').toLowerCase().includes(q)).map((a) => `<div class="tile ${chosen.has(a.id) ? 'sel' : ''}" data-id="${a.id}"><div class="th">${thumbUrl(a) ? `<img src="${thumbUrl(a)}" loading="lazy">` : ''}</div><div class="check">${icon('check', 13)}</div><div class="meta"><b>${esc(a.name)}</b><span>${kindLabel(a)}${a.w ? ` · ${a.w}×${a.h}` : ''}</span></div></div>`).join(''); g.querySelectorAll('.tile').forEach((t) => (t.onclick = () => { const id = t.dataset.id; if (!multi) { resolve([items.find((x) => x.id === id)]); s.close(); return; } chosen.has(id) ? chosen.delete(id) : chosen.add(id); t.classList.toggle('sel'); })); };
    if ($('#pkQ', s)) $('#pkQ', s).oninput = draw; draw();
    $('#pkImport', s).onclick = async () => { const paths = await call('dialog:import'); if (!paths) return; try { const r = await call('pipe:import', { project: P().id, paths }); await reloadProject(); items = [...r.assets.filter((a) => kinds.includes(a.kind)), ...items]; draw(); if (!$('#pkG', s)) { resolve(r.assets.filter((a) => kinds.includes(a.kind)).slice(0, multi ? 99 : 1)); s.close(); } } catch (e) { toastErr(e); } };
    const okB = $('#pkOk', s); if (okB) okB.onclick = () => { const out = items.filter((a) => chosen.has(a.id)); resolve(out.length ? out : null); s.close(); };
  });
}
// a "source picture" control: shows the chosen picture, click to change
function srcControl(el, { get, set, title = 'Pick a picture', kinds = ['image'], empty = 'Pick a picture' }) {
  const draw = () => { const a = get() ? assetById(get()) || animById(get()) : null; el.innerHTML = `<div class="pick-src"><div class="ref">${a && thumbUrl(a) ? `<img src="${thumbUrl(a)}">` : `<div style="display:grid;place-items:center;height:100%;color:var(--mut)">${icon('picture', 20)}</div>`}</div><div><b>${a ? esc(a.name) : empty}</b><span>${a ? `${kindLabel(a)}${a.w ? ` · ${a.w}×${a.h}` : ''} · click to change` : 'From this project, or import one'}</span></div></div>`; el.firstElementChild.onclick = async () => { const r = await pickAssets({ title, kinds }); if (r) { set(r[0].id); draw(); } }; };
  draw(); return draw;
}
// drop pictures onto an element → imported into the project
function dropImport(el, onDone) {
  el.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); el.classList.add('drop-on'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop-on'));
  el.addEventListener('drop', async (e) => { e.preventDefault(); el.classList.remove('drop-on'); const paths = [...e.dataTransfer.files].map((f) => window.cel.pathFor(f)).filter(Boolean); if (!paths.length || !P()) return; try { const r = await call('pipe:import', { project: P().id, paths }); await reloadProject(); onDone && onDone(r.assets); toast(`Imported ${r.assets.length}`); } catch (er) { toastErr(er); } });
}
// popover(anchorEl, html) → a small panel above the anchor (below when there's no room); closes on Esc or a click outside
function popover(anchor, html) {
  $$('.pop').forEach((p) => p.close && p.close());
  const p = document.createElement('div'); p.className = 'pop'; p.innerHTML = html; document.body.appendChild(p); hydrateIcons(p);
  const r = anchor.getBoundingClientRect(); const h = p.offsetHeight, w = p.offsetWidth;
  p.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left)) + 'px';
  p.style.top = (r.top - h - 10 > 12 ? r.top - h - 10 : Math.min(window.innerHeight - h - 12, r.bottom + 10)) + 'px';
  const out = (e) => { if (!p.contains(e.target) && !anchor.contains(e.target)) p.close(); }; const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); p.close(); } };
  p.close = () => { p.remove(); document.removeEventListener('mousedown', out, true); document.removeEventListener('keydown', key, true); };
  setTimeout(() => { document.addEventListener('mousedown', out, true); document.addEventListener('keydown', key, true); });
  return p;
}
