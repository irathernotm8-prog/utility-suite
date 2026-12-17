// Editing inside an HTML layer: every part of the page (headline, button, photo, card…) gets its own box on the
// canvas. Drag to move, pull the handles to resize, double-click text to retype it, and restyle it in the bar.
// Changes go into the HTML as hand edits (html-edits.js), so the layer stays live: it still animates, and an AI
// can keep changing the code without losing them.
import { app } from './app.js';
import { h, ico, esc, toast, toastErr, popover, slider, MOD } from './ui.js';
import { fabric } from './editor/fab.js';
import { applyEdits, elementsOf, posterTime } from './html-layer.js';
import { ensureId, signature, innerOf, setInner, cleanInline, describeEdit, editCount } from './html-edits.js';
import { ensureFont } from './fonts.js';

let S = null;
export const insideActive = () => !!S;
export const insideState = () => S;

// ───── enter / leave ─────
export async function enterInside(ed, o) {
  if (S) exitInside();
  if (!o || !o.ro2Html) return;
  if (o.ro2Locked) return toast('Unlock the layer to edit inside it.');
  const c = ed.canvas;
  S = { ed, o, oid: o.id, els: [], sel: null, selId: null, q: Promise.resolve(), busy: 0, listeners: [] };
  app.inside = S;
  ed.select(null);
  c.selection = false; c.skipTargetFind = true; c.defaultCursor = 'default';
  const root = h('div.inside-root'); const page = h('div.inside-page'); root.append(page);
  (c.wrapperEl || c.upperCanvasEl.parentNode).append(root);
  Object.assign(S, { root, page });
  const on = (type, fn) => { const f = (e) => fn(e.detail); ed.addEventListener(type, f); S.listeners.push(() => ed.removeEventListener(type, f)); };
  on('view', place);
  on('page', () => reacquire());
  on('modified', (list) => { if (S && !S.busy && (list || []).some((x) => x && x.id === S.oid)) reacquire(); });
  const down = (e) => { if (S && !e.target) exitInside(); };
  c.on('mouse:down', down); S.listeners.push(() => c.off('mouse:down', down));
  root.addEventListener('wheel', (e) => { c.upperCanvasEl.dispatchEvent(new WheelEvent('wheel', e)); e.preventDefault(); }, { passive: false });
  place(); bar();
  await load();
}
export function exitInside({ select = true } = {}) {
  if (!S) return; const { ed, o } = S; const c = ed.canvas;
  finishText();
  S.listeners.forEach((f) => f()); S.root.remove();
  c.selection = true; c.skipTargetFind = false; c.defaultCursor = 'default';
  S = null; app.inside = null;
  if (select && o && ed.canvas.getObjects().includes(o)) ed.select(o); else ed.emit('selection', ed.selected());
}
async function reacquire() {
  if (!S) return; const o = S.ed.userObjects().find((x) => x.id === S.oid);
  if (!o || !o.ro2Html) return exitInside({ select: false });
  S.o = o; place(); await load();
}
async function load() {
  const s = S; s.page.classList.add('loading');
  try { const els = await elementsOf(s.o); if (S !== s) return; s.els = els; draw(); }
  catch (e) { toastErr(e); } finally { s.page.classList.remove('loading'); }
}

// ───── geometry: page CSS px → screen ─────
function matrix() {
  const { ed, o } = S; const hl = o.ro2Html; const kk = o.width / hl.w;
  const m = fabric.util.multiplyTransformMatrices(ed.canvas.viewportTransform, fabric.util.multiplyTransformMatrices(o.calcTransformMatrix(), [kk, 0, 0, kk, -o.width / 2, -o.height / 2]));
  return m;
}
function place() {
  if (!S) return; const m = matrix(); const hl = S.o.ro2Html;
  S.m = m; S.k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  Object.assign(S.page.style, { width: hl.w + 'px', height: hl.h + 'px', transform: `matrix(${m.join(',')})` });
  S.page.style.setProperty('--k', S.k);
}
const toCss = (dx, dy) => { const [a, b, c, d] = S.m; const det = a * d - b * c || 1; return { x: (d * dx - c * dy) / det, y: (-b * dx + a * dy) / det }; };

// ───── the boxes ─────
const elBy = (n) => S.els.find((e) => e.n === n);
const curSel = () => (S.selId ? S.els.find((e) => e.id === S.selId) : null) || (S.sel != null ? elBy(S.sel) : null);
const inside = (a, b) => { for (let p = a; p; p = p.parent != null ? elBy(p.parent) : null) if (p === b) return true; return false; };
function label(e) {
  if (!e) return '';
  if (e.kind === 'text') return '“' + (e.text.length > 34 ? e.text.slice(0, 32) + '…' : e.text) + '”';
  const names = { img: 'Picture', svg: 'Icon', video: 'Video', canvas: 'Canvas', button: 'Button', a: 'Link', section: 'Section', header: 'Header', footer: 'Footer' };
  return names[e.tag] || (e.cls ? e.cls.split(/\s+/)[0].replace(/[-_]/g, ' ') : 'Box');
}
function draw() {
  const { page } = S; page.querySelectorAll('.ib, .ib-ghost, .ib-guide').forEach((x) => x.remove());
  const hl = S.o.ro2Html; const W = hl.w, H = hl.h;
  // biggest first, so a click lands on the smallest thing under the pointer; skip whole-page wrappers
  const list = S.els.filter((e) => !(e.kind === 'box' && e.w >= W * 0.98 && e.h >= H * 0.98)).sort((a, b) => b.w * b.h - a.w * a.h);
  const sel = curSel();
  for (const e of list) {
    const b = h('div.ib' + (e === sel ? '.sel' : '') + (e.hidden ? '.hid' : '') + '.' + e.kind, { style: { left: e.x + 'px', top: e.y + 'px', width: e.w + 'px', height: e.h + 'px' }, title: label(e) });
    b.addEventListener('pointerdown', (ev) => down(ev, e, null));
    b.addEventListener('dblclick', (ev) => { ev.stopPropagation(); if (e.kind === 'text') editText(e); });
    if (e === sel) {
      const hs = e.kind === 'text' ? ['w', 'e'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
      for (const hd of hs) { const k = h('i.ih.' + hd); k.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); down(ev, e, hd); }); b.append(k); }
      b.append(h('span.ib-tag', label(e)));
    }
    page.append(b);
  }
  bar();
}
function select(e) { S.sel = e ? e.n : null; S.selId = e ? e.id : null; draw(); }

// ───── drag to move / resize ─────
function down(ev, e, handle) {
  if (ev.button !== 0) return; ev.preventDefault(); ev.stopPropagation(); finishText();
  if (ev.altKey && !handle && curSel() && e === curSel() && e.parent != null) e = elBy(e.parent) || e; // Alt: the part around it
  if (curSel() !== e) select(e);
  const sx = ev.clientX, sy = ev.clientY; let moved = false; let want = null;
  const box = S.page.querySelector('.ib.sel'); const ghost = makeGhost(e);
  const W = S.o.ro2Html.w, H = S.o.ro2Html.h; const T = 6 / S.k;
  const others = S.els.filter((x) => x !== e && !inside(x, e) && !inside(e, x) && !x.hidden);
  const move = (m) => {
    const d = toCss(m.clientX - sx, m.clientY - sy); if (!moved && Math.hypot(m.clientX - sx, m.clientY - sy) < 3) return; moved = true;
    let r = { x: e.x, y: e.y, w: e.w, h: e.h };
    if (!handle) { r.x += d.x; r.y += d.y; }
    else {
      if (handle.includes('e')) r.w = Math.max(4, e.w + d.x); if (handle.includes('w')) { r.w = Math.max(4, e.w - d.x); r.x = e.x + e.w - r.w; }
      if (handle.includes('s')) r.h = Math.max(4, e.h + d.y); if (handle.includes('n')) { r.h = Math.max(4, e.h - d.y); r.y = e.y + e.h - r.h; }
      if (e.kind === 'image' && handle.length === 2 && !m.shiftKey) { const k = Math.max(r.w / e.w, r.h / e.h); const nw = e.w * k, nh = e.h * k; if (handle.includes('w')) r.x = e.x + e.w - nw; if (handle.includes('n')) r.y = e.y + e.h - nh; r.w = nw; r.h = nh; }
    }
    const guides = m.altKey ? [] : snap(r, handle, others, W, H, T);
    want = r; showAt(box, r); if (ghost) { showAt(ghost, r); ghost.classList.toggle('on', !!(handle || moved)); }
    drawGuides(guides);
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up);
    drawGuides([]); if (!moved || !want) { ghost && ghost.remove(); return; }
    const r = want;
    change(e, (ed) => {
      if (!handle) { ed.dx = (ed.dx || 0) + (r.x - e.x); ed.dy = (ed.dy || 0) + (r.y - e.y); }
      else { if (r.w !== e.w) ed.w = r.w; if (r.h !== e.h && e.kind !== 'text') ed.h = r.h; ed.dx = (ed.dx || 0) + (r.x - e.x); ed.dy = (ed.dy || 0) + (r.y - e.y); }
    }, handle ? r : null).finally(() => ghost && ghost.remove());
  };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
}
function showAt(el, r) { Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); }
// the element's pixels, cut from the layer's picture, to drag around until the real render arrives
function makeGhost(e) {
  try {
    const img = S.o.getElement(); const k = (img.naturalWidth || img.width) / S.o.ro2Html.w;
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(e.w * k)); c.height = Math.max(1, Math.round(e.h * k));
    c.getContext('2d').drawImage(img, e.x * k, e.y * k, e.w * k, e.h * k, 0, 0, c.width, c.height);
    const g = h('div.ib-ghost'); g.append(c); showAt(g, e); S.page.append(g); return g;
  } catch { return null; }
}
// snap edges and centres to the page and to the other parts
function snap(r, handle, others, W, H, T) {
  const xs = [0, W / 2, W], ys = [0, H / 2, H];
  for (const o of others) { xs.push(o.x, o.x + o.w / 2, o.x + o.w); ys.push(o.y, o.y + o.h / 2, o.y + o.h); }
  const g = [];
  const best = (vals, cands) => { let b = null; for (const [v, kind] of vals) for (const c of cands) { const d = c - v; if (Math.abs(d) <= T && (!b || Math.abs(d) < Math.abs(b.d))) b = { d, c, kind }; } return b; };
  if (!handle) {
    const bx = best([[r.x, 'l'], [r.x + r.w / 2, 'c'], [r.x + r.w, 'r']], xs); if (bx) { r.x += bx.d; g.push({ x: bx.c }); }
    const by = best([[r.y, 't'], [r.y + r.h / 2, 'm'], [r.y + r.h, 'b']], ys); if (by) { r.y += by.d; g.push({ y: by.c }); }
  } else {
    if (/e/.test(handle)) { const b = best([[r.x + r.w, 'r']], xs); if (b) { r.w += b.d; g.push({ x: b.c }); } }
    if (/w/.test(handle)) { const b = best([[r.x, 'l']], xs); if (b) { r.x += b.d; r.w -= b.d; g.push({ x: b.c }); } }
    if (/s/.test(handle)) { const b = best([[r.y + r.h, 'b']], ys); if (b) { r.h += b.d; g.push({ y: b.c }); } }
    if (/n/.test(handle)) { const b = best([[r.y, 't']], ys); if (b) { r.y += b.d; r.h -= b.d; g.push({ y: b.c }); } }
  }
  return g;
}
function drawGuides(gs) {
  S.page.querySelectorAll('.ib-guide').forEach((x) => x.remove());
  for (const g of gs) S.page.append(h('div.ib-guide' + (g.x != null ? '.v' : '.h'), { style: g.x != null ? { left: g.x + 'px' } : { top: g.y + 'px' } }));
}

// ───── changes ─────
// fn(editsForElement) changes the edits; want = the box the user drew (corrected after the render if CSS put it elsewhere)
function change(e, fn, want, { html: htmlFn } = {}) {
  const s = S;
  const job = s.q.then(async () => {
    if (S !== s) return;
    let src = s.o.ro2Html.html; let id = e.id;
    if (!id || !src.includes(`data-ro2="${id}"`)) { const r = ensureId(src, e.n); src = r.src; id = r.id; }
    const edits = { ...(s.o.ro2Html.edits || {}) }; const cur = { ...(edits[id] || {}) };
    const was = cur.sig ? cur.sig.was || cur.sig.text : (signature(src, id) || {}).text;
    fn(cur);
    if (htmlFn) src = htmlFn(src, id);
    cur.sig = { ...(signature(src, id) || {}), ...(was ? { was } : {}) }; // what it looks like now (and its first words), to find it again after a rewrite
    edits[id] = cur;
    s.busy++; s.page.classList.add('saving');
    try {
      let els = await applyEdits(s.ed, s.o, { html: src, edits });
      if (want) { // CSS can grow a box from its centre or right edge; nudge it to where the user put it
        const got = els.find((x) => x.id === id);
        if (got) {
          const fix = { dx: want.x - got.x, dy: want.y - got.y, dw: e.kind === 'text' ? 0 : want.w - got.w, dh: e.kind === 'text' ? 0 : want.h - got.h, dww: want.w - got.w };
          if ([fix.dx, fix.dy, fix.dh, fix.dww].some((v) => Math.abs(v) > 0.75)) {
            if (cur.w) cur.w += fix.dww; if (cur.h) cur.h += fix.dh; edits[id] = cur;
            els = await applyEdits(s.ed, s.o, { html: s.o.ro2Html.html, edits });
            const g2 = els.find((x) => x.id === id); if (g2) { cur.dx = (cur.dx || 0) + (want.x - g2.x); cur.dy = (cur.dy || 0) + (want.y - g2.y); edits[id] = cur; if (Math.abs(want.x - g2.x) > 0.5 || Math.abs(want.y - g2.y) > 0.5) els = await applyEdits(s.ed, s.o, { html: s.o.ro2Html.html, edits }); }
          }
        }
      }
      if (S !== s) return;
      s.els = els; s.selId = id; s.sel = (els.find((x) => x.id === id) || {}).n ?? s.sel;
      s.ed.commit(); draw();
    } catch (err) { toastErr(err); } finally { s.busy--; if (!s.busy) s.page.classList.remove('saving'); }
  });
  s.q = job.catch(() => {});
  return job;
}
const setOn = (props) => { const e = curSel(); if (e) return change(e, (x) => Object.assign(x, props)); };
function resetSel() { const e = curSel(); if (!e || !e.id) return; const s = S; const edits = { ...s.o.ro2Html.edits }; delete edits[e.id]; s.busy++; applyEdits(s.ed, s.o, { edits }).then((els) => { s.els = els; s.ed.commit(); draw(); }).catch(toastErr).finally(() => s.busy--); }
export async function resetAll() { const s = S; if (!s) return; s.busy++; try { s.els = await applyEdits(s.ed, s.o, { edits: {} }); s.ed.commit(); draw(); toast('Hand edits removed.'); } catch (e) { toastErr(e); } finally { s.busy--; } }

// ───── retyping text ─────
function editText(e) {
  finishText(); select(e);
  const s = S; let src = s.o.ro2Html.html; let id = e.id;
  if (!id) { const r = ensureId(src, e.n); src = r.src; id = r.id; }
  const inner = innerOf(src, id); if (inner == null) return toast('This text is made by a script, so change it in the code.');
  const st = e.style; const bg = sample(e);
  const box = h('div.ib-text', { contentEditable: 'true', spellcheck: false, style: {
    left: e.x + 'px', top: e.y + 'px', minWidth: e.w + 'px', minHeight: e.h + 'px', fontFamily: `"${st.font}"`, fontSize: st.size + 'px', fontWeight: st.weight, fontStyle: st.italic ? 'italic' : 'normal',
    lineHeight: st.lineHeight, letterSpacing: st.spacing + 'px', textAlign: st.align, color: st.color, background: bg, textTransform: st.transform || 'none' } });
  box.innerHTML = cleanInline(inner);
  s.page.append(box); box.focus(); document.getSelection().selectAllChildren(box);
  s.text = { box, e, id, src, before: box.innerHTML };
  box.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cancelText(); }
    else if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); finishText(); }
    ev.stopPropagation();
  });
  box.addEventListener('blur', () => setTimeout(finishText, 0));
  bar();
}
function cancelText() { if (!S || !S.text) return; S.text.box.remove(); S.text = null; bar(); }
function finishText() {
  if (!S || !S.text) return; const { box, e, id, src, before } = S.text; S.text = null; box.remove();
  const now = cleanInline(box.innerHTML.replace(/<div>/gi, '<br>').replace(/<\/div>/gi, ''));
  if (now === cleanInline(before)) return bar();
  change(e, () => {}, null, { html: (cur, id2) => setInner(cur, id2, now) });
}
function sample(e) { // the colour behind the text, so the typing box covers the old words
  try {
    const img = S.o.getElement(); const k = (img.naturalWidth || img.width) / S.o.ro2Html.w;
    const c = document.createElement('canvas'); c.width = 1; c.height = 1; const x = c.getContext('2d');
    x.drawImage(img, Math.max(0, (e.x - 3) * k), Math.max(0, (e.y + e.h / 2) * k), 1, 1, 0, 0, 1, 1); const d = x.getImageData(0, 0, 1, 1).data;
    return d[3] > 200 ? `rgb(${d[0]},${d[1]},${d[2]})` : 'var(--panel)';
  } catch { return 'var(--panel)'; }
}

// ───── keys (called from main.js before anything else) ─────
export function insideKey(ev) {
  if (!S) return false;
  const k = ev.key; const mod = ev.metaKey || ev.ctrlKey;
  if (k === 'Escape') { ev.preventDefault(); if (curSel()) select(null); else exitInside(); return true; }
  if (mod) return false; // undo, redo, save…: the usual
  const e = curSel(); if (!e) return k === 'Delete' || k === 'Backspace';
  if (k.startsWith('Arrow')) {
    ev.preventDefault(); const st = ev.shiftKey ? 10 : 1; const d = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[k];
    S.nudge = S.nudge || { e, dx: 0, dy: 0 }; S.nudge.dx += d[0]; S.nudge.dy += d[1];
    const b = S.page.querySelector('.ib.sel'); if (b) showAt(b, { x: e.x + S.nudge.dx, y: e.y + S.nudge.dy, w: e.w, h: e.h });
    clearTimeout(S.nudgeT); S.nudgeT = setTimeout(() => { const n = S && S.nudge; if (!n) return; S.nudge = null; change(n.e, (x) => { x.dx = (x.dx || 0) + n.dx; x.dy = (x.dy || 0) + n.dy; }); }, 350);
    return true;
  }
  if (k === 'Delete' || k === 'Backspace') { ev.preventDefault(); setOn({ hidden: !e.hidden }); return true; }
  if (k === 'Enter' && e.kind === 'text') { ev.preventDefault(); editText(e); return true; }
  return false;
}

// ───── the bar ─────
function bar() { if (S) import('./ctxbar.js').then((m) => m.renderCtx()); }
export async function renderInsideBar(el) {
  const { cbtn, colorDot, sep, fontPicker } = await import('./ctxbar.js');
  if (!S) return; el.innerHTML = '';
  const e = curSel(); const edits = S.o.ro2Html.edits || {}; const mine = e && e.id && edits[e.id] && !edits[e.id].lost;
  el.append(h('span.inside-chip', { html: ico('square-dashed-mouse-pointer') + '<span>Inside HTML</span>' }));
  if (!e) {
    el.append(h('div.cb-hint', h('span', 'Click any part to select it · drag to move · double-click text to retype · ', h('kbd', 'Alt'), ' turns snapping off')));
  } else {
    el.append(h('span.inside-name', label(e)));
    if (e.kind === 'text') {
      el.append(colorDot(e.style.color, (v, f) => { if (f) setOn({ color: v }); }, { kind: 'text', noGradient: true, title: 'Text colour' }));
      const fb = h('button.cb-font', { title: 'Font' }, h('span', { style: { fontFamily: `"${e.style.font}"` } }, e.style.font), h('span', { html: ico('chevron-down') }));
      fb.onclick = () => fontPicker(fb, e.style.font, async (fam) => { await ensureFont(fam, e.style.weight).catch(() => {}); setOn({ font: fam }); });
      el.append(fb);
      const size = h('input.cb-size', { type: 'number', min: 4, max: 2000, step: 1, value: Math.round(e.style.size), title: 'Size (px)', on: { change: (ev) => { const v = +ev.target.value; if (v > 0) setOn({ size: v }); }, keydown: (ev) => ev.stopPropagation() } });
      el.append(size);
      el.append(cbtn('', () => setOn({ weight: e.style.weight >= 600 ? 400 : 700 }), { icon: 'bold', title: 'Bold', on: e.style.weight >= 600 }));
      el.append(cbtn('', () => setOn({ italic: !e.style.italic }), { icon: 'italic', title: 'Italic', on: e.style.italic }));
      const aligns = ['left', 'center', 'right']; const aIcon = { left: 'text-align-start', center: 'text-align-center', right: 'text-align-end', justify: 'text-align-justify' };
      el.append(cbtn('', () => setOn({ align: aligns[(aligns.indexOf(e.style.align) + 1) % 3] }), { icon: aIcon[e.style.align] || 'text-align-start', title: 'Alignment' }));
      el.append(cbtn('', () => editText(e), { icon: 'text-cursor-input', title: 'Edit the text (or double-click it)' }));
    } else {
      el.append(colorDot(e.style.bgImage ? '#888888' : e.style.bg, (v, f) => { if (f) setOn({ bg: v }); }, { noGradient: true, allowNone: true, title: e.kind === 'image' ? 'Background colour' : 'Fill colour' }));
      if (e.kind !== 'image' || e.style.radius) el.append(cbtn('', (ev, b) => popover(b, h('div', { style: { width: '240px' } }, slider('Corner radius', { min: 0, max: Math.round(Math.min(e.w, e.h) / 2), value: e.style.radius, onChange: (v) => setOn({ radius: v }) }))), { icon: 'square-round-corner', title: 'Corner radius' }));
    }
    el.append(cbtn('', (ev, b) => popover(b, h('div', { style: { width: '240px' } }, slider('Opacity', { min: 0, max: 100, value: Math.round((e.style.opacity ?? 1) * 100), fmt: (v) => v + '%', onChange: (v) => setOn({ opacity: v / 100 }) }))), { icon: 'blend', title: 'Opacity' }));
    el.append(cbtn('', () => setOn({ hidden: !e.hidden }), { icon: e.hidden ? 'eye' : 'eye-off', title: e.hidden ? 'Show this part' : 'Hide this part (Delete)', on: e.hidden }));
    if (e.parent != null && elBy(e.parent)) el.append(cbtn('', () => select(elBy(e.parent)), { icon: 'arrow-up-left', title: 'Select the part around it (Alt-click)' }));
    if (mine) el.append(cbtn('', resetSel, { icon: 'rotate-ccw', title: 'Reset: undo all your changes to this part' }));
  }
  el.append(h('div', { style: { flex: '1 0 8px' } }));
  const n = editCount(edits);
  if (n && !e) el.append(cbtn(`Reset all (${n})`, resetAll, { icon: 'rotate-ccw', title: 'Remove every hand edit in this layer' }));
  const lost = Object.entries(edits).filter(([, x]) => x.lost);
  if (lost.length) el.append(cbtn(`${lost.length} edit${lost.length > 1 ? 's' : ''} lost`, () => toast(`These hand edits no longer match anything in the code: ${lost.map(([id, x]) => describeEdit(id, x)).join(', ')}. They come back if the code puts those parts back.`, { ms: 8000 }), { icon: 'triangle-alert', title: 'Hand edits whose part is no longer in the code' }));
  el.append(cbtn('', () => { const o = S.o; exitInside(); import('./modals/html-editor.js').then((m) => m.openHtmlEditor(o)); }, { icon: 'code-xml', title: 'Edit the code' }));
  el.append(h('button.btn.primary.sm.inside-done', { html: ico('check') + '<span>Done</span>', title: 'Finish editing inside (Esc)', on: { click: () => exitInside() } }));
}
// For the AI: what the user is pointing at inside the layer
export function insideContext() {
  if (!S) return null; const e = curSel();
  return { layer: S.oid, element: e ? { id: e.id || null, tag: e.tag, kind: e.kind, text: e.text || undefined, box: { x: Math.round(e.x), y: Math.round(e.y), width: Math.round(e.w), height: Math.round(e.h) } } : null };
}
export { MOD, esc };
