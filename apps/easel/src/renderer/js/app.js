// Easel — the studio: state, the canvas view, pointer input and tools, undo, autosave and the layer operations
// that the panels and the AI tools both use.
'use strict';

const E = window.easel;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const call = (ch, ...a) => E.call(ch, ...a);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

const S = {
  settings: {}, info: {}, doc: null, sel: null, tool: 'brush', brush: 'ink', color: '#1b1a22',
  sizes: {}, opac: {}, stabilizer: 0.4, mirror: false, fill: { gap: 3, tolerance: 32 },
  view: { x: 0, y: 0, z: 1 }, wet: null, selStrokes: new Set(), undo: [], redo: [],
  dirtyPx: new Set(), logPending: [], saveT: null, saving: false, refImages: new Map(),
  ai: { active: false, checkpoint: null, lastAt: 0, userSince: false, compare: null, redo: null }, faces: new Map(), showFace: null,
};
Object.keys(Core.BRUSHES).forEach((k) => { S.sizes[k] = Core.BRUSHES[k].size; S.opac[k] = Core.BRUSHES[k].opacity; });

// ───────────────────────── small UI helpers
function toast(msg, sub, kind = '', ms = 3200) { const t = h(`<div class="toast ${kind}"><b>${esc(msg)}</b>${sub ? `<span class="mut">${esc(sub)}</span>` : ''}</div>`); $('#toasts').appendChild(t); setTimeout(() => t.remove(), ms); }
function sheet(html, { onClose } = {}) {
  const bg = h(`<div class="sheet-bg"><div class="sheet">${html}</div></div>`); $('#sheetHost').appendChild(bg); hydrateIcons(bg);
  const close = () => { bg.remove(); onClose && onClose(); }; bg.addEventListener('pointerdown', (e) => { if (e.target === bg) close(); });
  bg.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close)); const sh = bg.firstElementChild; sh.close = close; return sh;
}
function menu(anchor, items) {
  $('#popHost').innerHTML = ''; const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, right: anchor.x };
  const m = h(`<div class="menu">${items.map((it, i) => (it === '-' ? '<hr>' : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon ? icon(it.icon, 15) : ''}${esc(it.label)}</button>`)).join('')}</div>`);
  $('#popHost').appendChild(m); const W = m.offsetWidth, H = m.offsetHeight;
  m.style.left = Math.min(innerWidth - W - 8, Math.max(8, r.right - W)) + 'px'; m.style.top = Math.min(innerHeight - H - 8, r.bottom + 4) + 'px';
  m.querySelectorAll('button').forEach((b) => (b.onclick = () => { $('#popHost').innerHTML = ''; items[+b.dataset.i].run(); }));
  setTimeout(() => addEventListener('pointerdown', function off(e) { if (!m.contains(e.target)) { m.remove(); removeEventListener('pointerdown', off, true); } }, true));
}
function ask(title, fields, okLabel = 'OK') {
  return new Promise((resolve) => {
    const sh = sheet(`<div class="sh"><h2>${esc(title)}</h2></div><div class="sb">${fields.map((f, i) => `<label class="field"><span>${esc(f.label)}</span>${f.long ? `<textarea data-f="${i}" rows="4">${esc(f.value || '')}</textarea>` : `<input type="text" data-f="${i}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}">`}</label>`).join('')}</div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="okB">${esc(okLabel)}</button></div>`, { onClose: () => resolve(null) });
    const first = sh.querySelector('[data-f]'); first && setTimeout(() => { first.focus(); first.select && first.select(); });
    const ok = () => { const v = fields.map((f, i) => sh.querySelector(`[data-f="${i}"]`).value); sh.querySelector('#okB').onclick = null; resolve(v); sh.parentNode.remove(); };
    sh.querySelector('#okB').onclick = ok; sh.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') ok(); if (e.key === 'Escape') sh.close(); });
  });
}

// ───────────────────────── document access
const D = () => S.doc;
const layer = (ref) => { if (!S.doc) throw new Error('No drawing is open'); if (ref == null || ref === '') return Core.layerById(S.doc, S.sel); const L = Core.layerById(S.doc, ref) || S.doc.layers.find((l) => l.name.toLowerCase() === String(ref).toLowerCase()); if (!L) throw new Error(`No layer called "${ref}". Layers: ${S.doc.layers.map((l) => l.name).join(', ')}`); return L; };
const selLayer = () => (S.doc ? Core.layerById(S.doc, S.sel) : null);
const refImage = (file) => S.refImages.get(file) || null;
async function loadRefImage(file) {
  if (S.refImages.has(file)) return S.refImages.get(file);
  const url = await call('refs:url', S.doc.id, file); const im = new Image(); im.src = url; await im.decode(); S.refImages.set(file, im); return im;
}

// ───────────────────────── history (undo / redo)
// An entry holds the layer list and the content of the layers it touched, as they were before the change.
function snapshot(ids, label) {
  const d = S.doc; const data = {};
  for (const id of ids || d.layers.map((l) => l.id)) { const L = Core.layerById(d, id); if (!L) continue; if (L.kind === 'ink') data[id] = { strokes: Core.cloneStrokes(L.strokes) }; else if (L.kind === 'paint') { const c = Core.canvas(d.w, d.h); c.getContext('2d').drawImage(L.canvas, 0, 0); data[id] = { px: c }; } }
  return { label, meta: d.layers.map((L) => ({ ...L, strokes: undefined, canvas: L.canvas })), size: { w: d.w, h: d.h, background: d.background }, data, sel: S.sel };
}
function restore(e) {
  const d = S.doc;
  if (e.size && (e.size.w !== d.w || e.size.h !== d.h)) { d.w = e.size.w; d.h = e.size.h; }
  if (e.size) d.background = e.size.background;
  const byId = new Map(d.layers.map((L) => [L.id, L]));
  d.layers = e.meta.map((m) => { const L = byId.get(m.id) || { ...m }; Object.assign(L, { name: m.name, visible: m.visible, locked: m.locked, opacity: m.opacity, blend: m.blend, clip: m.clip, kind: m.kind, image: m.image, trace: m.trace }); L.canvas = m.canvas || L.canvas; if (L.kind === 'ink' && !L.strokes) L.strokes = []; return L; });
  for (const [id, v] of Object.entries(e.data)) { const L = Core.layerById(d, id); if (!L) continue;
    if (v.strokes) { L.strokes = Core.cloneStrokes(v.strokes); L.dirty = true; logOp({ t: 'ink', l: id, strokes: L.strokes }); }
    if (v.px) { if (L.canvas.width !== d.w || L.canvas.height !== d.h) { L.canvas = Core.canvas(d.w, d.h); } const g = L.canvas.getContext('2d'); g.clearRect(0, 0, d.w, d.h); g.drawImage(v.px, 0, 0); S.dirtyPx.add(id); logOp({ t: 'px', l: id, url: L.canvas.toDataURL('image/png') }); } }
  for (const L of d.layers) { if (L.canvas.width !== d.w || L.canvas.height !== d.h) { const c = Core.canvas(d.w, d.h); c.getContext('2d').drawImage(L.canvas, 0, 0); L.canvas = c; L.dirty = true; } if (L.dirty) Core.redrawLayer(d, L, refImage); }
  logOp({ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background });
  if (!Core.layerById(d, e.sel || S.sel)) S.sel = (d.layers[d.layers.length - 1] || {}).id; else S.sel = e.sel || S.sel;
  S.selStrokes.clear();
}
function record(ids, label, byAI) {
  const e = snapshot(ids, label); S.undo.push(e); if (S.undo.length > 60) S.undo.shift(); S.redo = [];
  if (!byAI && S.ai.checkpoint) S.ai.userSince = true;
  updateUndoButtons(); return e;
}
function undo(n = 1) {
  let done = 0;
  while (done < n && S.undo.length) { const e = S.undo.pop(); const ids = new Set(Object.keys(e.data)); const cur = snapshot([...ids], e.label); S.redo.push(cur); restore(e); done++; }
  if (done) { changed({ structure: true }); }
  updateUndoButtons(); return done;
}
function redo() { if (!S.redo.length) return; const e = S.redo.pop(); const cur = snapshot(Object.keys(e.data), e.label); S.undo.push(cur); restore(e); changed({ structure: true }); updateUndoButtons(); }
function updateUndoButtons() { $('#undoBtn').disabled = !S.undo.length; $('#redoBtn').disabled = !S.redo.length; }

// ───────────────────────── timelapse log (replayed by timelapse.js)
const layerMeta = () => S.doc.layers.map((L) => ({ id: L.id, kind: L.kind, name: L.name, visible: L.visible, opacity: L.opacity, blend: L.blend, clip: L.clip, image: L.image, trace: L.trace }));
function logOp(op) { if (!S.doc || S.replaying) return; op.at = Date.now(); S.logPending.push(op); }

// ───────────────────────── changes → redraw, panels, autosave
let drawQueued = false;
function requestDraw() { if (drawQueued) return; drawQueued = true; requestAnimationFrame(() => { drawQueued = false; drawView(); }); }
function changed({ structure, px, layer: lid, quiet } = {}) {
  if (px) S.dirtyPx.add(px);
  if (lid) { const L = Core.layerById(S.doc, lid); if (L && L.kind === 'paint') S.dirtyPx.add(lid); }
  requestDraw(); if (typeof Panels !== 'undefined') Panels.layersSoon(structure);
  if (!quiet) scheduleSave();
}
function scheduleSave() { $('#saveState').textContent = 'Edited'; clearTimeout(S.saveT); S.saveT = setTimeout(save, 1200); }
async function save() {
  if (!S.doc) return; if (S.saving) { scheduleSave(); return; } S.saving = true; clearTimeout(S.saveT);
  try {
    const d = S.doc; const pngs = {};
    for (const id of S.dirtyPx) { const L = Core.layerById(d, id); if (L && L.kind === 'paint') pngs[id] = L.canvas.toDataURL('image/png'); }
    for (const L of d.layers) if (L.kind === 'paint' && !L.saved) { pngs[L.id] = L.canvas.toDataURL('image/png'); L.saved = true; }
    S.dirtyPx.clear(); const logAppend = S.logPending.splice(0);
    const tw = 480, th = Math.round(tw * d.h / d.w); const thumb = Core.composite(d, Core.canvas(tw, Math.min(th, 480)), { skipTrace: true }).toDataURL('image/png');
    await call('drawings:save', d.id, { doc: Core.serialize(d), pngs, thumb, logAppend });
    $('#saveState').textContent = 'Saved';
  } catch (e) { $('#saveState').textContent = 'Not saved'; toast('Couldn’t save', e.message, 'bad'); }
  finally { S.saving = false; }
}

// ───────────────────────── opening drawings
async function openDoc(payload) {
  const { doc: j, pngs = {}, log = [] } = payload; S.refImages.clear(); S.faces.clear(); S.showFace = null;
  const d = { ...j, layers: [], log };
  for (const m of j.layers) {
    const L = { ...m, canvas: Core.canvas(d.w, d.h), strokes: m.kind === 'ink' ? (m.strokes || []) : undefined, saved: true };
    d.layers.push(L);
    if (m.kind === 'paint' && pngs[m.id]) { const im = new Image(); im.src = pngs[m.id]; await im.decode(); L.canvas.getContext('2d').drawImage(im, 0, 0); }
  }
  S.doc = d; S.undo = []; S.redo = []; S.selStrokes.clear(); S.dirtyPx.clear(); S.logPending = []; S.ai.checkpoint = null; hideAiChip();
  for (const L of d.layers) if (L.kind === 'image' && L.image) { try { await loadRefImage(L.image.ref); } catch {} }
  for (const L of d.layers) Core.redrawLayer(d, L, refImage);
  S.sel = (d.layers.slice().reverse().find((l) => l.kind === 'ink') || d.layers[d.layers.length - 1] || {}).id;
  $('#docName').value = d.name; $('#saveState').textContent = 'Saved';
  showStudio(); fit(); updateUndoButtons(); Panels.all();
  call('settings:set', { lastDrawing: d.id });
}
async function createDoc({ name, w, h: hh, background }) {
  await flushSave();
  const d = Core.newDoc({ name, w, h: hh, background: background === 'none' ? null : background });
  await call('drawings:create', Core.serialize(d));
  d.layers.forEach((L) => (L.saved = false));
  S.doc = d; S.undo = []; S.redo = []; S.selStrokes.clear(); S.logPending = [{ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background, at: Date.now() }]; S.ai.checkpoint = null; hideAiChip(); S.refImages.clear(); S.faces.clear();
  S.sel = d.layers[d.layers.length - 1].id; $('#docName').value = d.name;
  showStudio(); fit(); updateUndoButtons(); Panels.all(); await save();
  return d;
}
async function flushSave() { if (S.doc && (S.saveT || S.dirtyPx.size || S.logPending.length)) { clearTimeout(S.saveT); S.saveT = null; await save(); } }

// ───────────────────────── layer operations (shared with the AI tools)
const Ops = {
  addLayer({ kind = 'ink', name, blend = 'normal', opacity = 1, position, by, clip } = {}) {
    record(null, 'Add layer', by === 'ai'); const d = S.doc; const cur = selLayer();
    let index = cur ? d.layers.indexOf(cur) + 1 : d.layers.length;
    if (position) index = Ops._pos(position, null, index);
    const L = Core.addLayer(d, { kind, name, blend, opacity, index, clip }); L.saved = false; S.sel = L.id;
    logOp({ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background }); changed({ structure: true }); return L;
  },
  _pos(position, L, fallback) {
    const d = S.doc; const ls = d.layers.filter((x) => x !== L); const p = String(position);
    if (p === 'top') return ls.length; if (p === 'bottom') return 0;
    const m = /^(above|below):(.+)$/.exec(p); if (m) { const t = layer(m[2]); const i = ls.indexOf(t); return m[1] === 'above' ? i + 1 : i; }
    if (L && (p === 'up' || p === 'down')) { const i = d.layers.indexOf(L); return Core.clamp(p === 'up' ? i + 1 : i - 1, 0, ls.length); }
    if (/^\d+$/.test(p)) return Core.clamp(+p, 0, ls.length);
    return fallback;
  },
  updateLayer(L, patch, by) {
    record([], 'Change layer', by === 'ai'); const d = S.doc;
    for (const k of ['name', 'visible', 'locked', 'opacity', 'blend', 'clip']) if (patch[k] != null) L[k] = k === 'opacity' ? Core.clamp(+patch[k], 0, 1) : patch[k];
    if (patch.position != null) { const i = Ops._pos(patch.position, L, d.layers.indexOf(L)); d.layers.splice(d.layers.indexOf(L), 1); d.layers.splice(i, 0, L); }
    if (patch.select) S.sel = L.id;
    logOp({ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background }); changed({ structure: true }); return L;
  },
  deleteLayer(L, by) {
    record([L.id], 'Delete layer', by === 'ai'); const d = S.doc; const i = d.layers.indexOf(L); d.layers.splice(i, 1);
    if (S.sel === L.id) S.sel = (d.layers[Math.max(0, i - 1)] || {}).id;
    logOp({ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background }); changed({ structure: true });
  },
  clearLayer(L, by) {
    record([L.id], 'Clear layer', by === 'ai');
    if (L.kind === 'ink') { L.strokes = []; logOp({ t: 'ink', l: L.id, strokes: [] }); } else { L.canvas.getContext('2d').clearRect(0, 0, S.doc.w, S.doc.h); logOp({ t: 'clear', l: L.id }); }
    Core.redrawLayer(S.doc, L, refImage); changed({ layer: L.id, structure: true });
  },
  duplicateLayer(L) {
    record(null, 'Duplicate layer'); const d = S.doc; const N = Core.addLayer(d, { kind: L.kind, name: L.name + ' copy', blend: L.blend, opacity: L.opacity, index: d.layers.indexOf(L) + 1 });
    N.saved = false; if (L.kind === 'ink') N.strokes = Core.cloneStrokes(L.strokes).map((s) => ({ ...s, id: Core.uid('s') })); if (L.kind === 'image') { N.image = { ...L.image }; N.trace = L.trace; }
    if (L.kind === 'paint') N.canvas.getContext('2d').drawImage(L.canvas, 0, 0); else Core.redrawLayer(d, N, refImage);
    S.sel = N.id; logOp({ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background }); if (N.kind === 'ink') logOp({ t: 'ink', l: N.id, strokes: N.strokes }); if (N.kind === 'paint') logOp({ t: 'px', l: N.id, url: N.canvas.toDataURL() });
    changed({ structure: true, px: N.kind === 'paint' ? N.id : null });
  },
  // ink → paint (or merge down into a paint layer)
  mergeDown(L) {
    const d = S.doc; const i = d.layers.indexOf(L); const below = d.layers[i - 1];
    if (!below || below.kind !== 'paint') throw new Error('Merge down needs a paint layer underneath');
    record([L.id, below.id], 'Merge down'); const g = below.canvas.getContext('2d'); g.save(); g.globalAlpha = L.opacity; g.globalCompositeOperation = Core.BLENDS[L.blend] || 'source-over'; g.drawImage(L.canvas, 0, 0); g.restore();
    d.layers.splice(i, 1); S.sel = below.id; logOp({ t: 'px', l: below.id, url: below.canvas.toDataURL() }); logOp({ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background }); changed({ structure: true, px: below.id });
  },
  // a stroke lands on a layer (ink: kept; paint: painted in)
  commitStroke(L, s, { by, noRecord } = {}) {
    if (!noRecord) record([L.id], 'Stroke', by === 'ai');
    s.id = s.id || Core.uid('s'); s.seed = s.seed || ((Math.random() * 1e9) | 0);
    if (L.kind === 'ink') { L.strokes.push(s); Core.applyStroke(L.canvas, s); } else Core.applyStroke(L.canvas, s);
    logOp({ t: 'stroke', l: L.id, s }); changed({ layer: L.id }); return s;
  },
  // the paint layer that colour for an ink layer should go on (the nearest paint layer below it, made if missing)
  paintBelow(L, by, name = 'Colour') {
    const d = S.doc; if (L && L.kind === 'paint') return L;
    const i = L ? d.layers.indexOf(L) : d.layers.length;
    for (let k = i - 1; k >= 0; k--) if (d.layers[k].kind === 'paint') return d.layers[k];
    const keep = S.sel; const P = Ops.addLayer({ kind: 'paint', name, position: String(Math.max(0, i)), by }); S.sel = keep; return P;
  },
  fillAt(x, y, color, { layer: target, by, gap = S.fill.gap, tolerance = S.fill.tolerance } = {}) {
    const L = target || Ops.paintBelow(selLayer(), by);
    if (L.kind !== 'paint') throw new Error('Fill paints onto a paint layer');
    record([L.id], 'Fill', by === 'ai'); const r = Core.fill(S.doc, L, { x, y, color, gap, tolerance });
    logOp({ t: 'fill', l: L.id, a: { x, y, color, gap, tolerance } }); changed({ layer: L.id });
    if (r.leaked && by !== 'ai') toast('That fill covered most of the canvas', 'The area may not be closed. Undo and add a line, or raise the gap.');
    return { ...r, layer: L };
  },
  setCanvas({ width, height, anchor = 'top-left', background, name }, by) {
    const d = S.doc; record(null, 'Canvas', by === 'ai');
    if (name) { d.name = name; $('#docName').value = name; }
    if (background !== undefined) d.background = background === 'none' ? null : background;
    if (width || height) {
      const W = Math.round(width || d.w), H = Math.round(height || d.h); const dx = anchor === 'center' ? Math.round((W - d.w) / 2) : 0, dy = anchor === 'center' ? Math.round((H - d.h) / 2) : 0;
      for (const L of d.layers) { const c = Core.canvas(W, H); if (L.kind === 'paint') c.getContext('2d').drawImage(L.canvas, dx, dy); L.canvas = c; if (L.kind === 'ink' && (dx || dy)) L.strokes.forEach((s) => (s.points = s.points.map((p) => [p[0] + dx, p[1] + dy, p[2]]))); if (L.kind === 'image' && L.image) { L.image.x += dx; L.image.y += dy; } S.dirtyPx.add(L.id); }
      d.w = W; d.h = H; for (const L of d.layers) if (L.kind !== 'paint') Core.redrawLayer(d, L, refImage);
    }
    logOp({ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background }); for (const L of d.layers) { if (L.kind === 'ink') logOp({ t: 'ink', l: L.id, strokes: L.strokes }); if (L.kind === 'paint') logOp({ t: 'px', l: L.id, url: L.canvas.toDataURL() }); }
    changed({ structure: true }); fit();
  },
  editStrokes(L, ids, patch, by) {
    record([L.id], 'Edit lines', by === 'ai'); const set = new Set(ids); let n = 0;
    const hit = L.strokes.filter((s) => set.has(s.id));
    let cx = 0, cy = 0; if (patch.scale) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const s of hit) { const b = Core.strokeBox(s); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); } cx = (x0 + x1) / 2; cy = (y0 + y1) / 2; }
    if (patch.delete) { L.strokes = L.strokes.filter((s) => !set.has(s.id)); n = hit.length; }
    else for (const s of hit) {
      if (patch.color) s.color = patch.color; if (patch.size) s.size = +patch.size; if (patch.opacity != null) s.opacity = +patch.opacity; if (patch.brush) s.brush = patch.brush;
      if (patch.move) s.points = s.points.map((p) => [p[0] + (+patch.move.dx || 0), p[1] + (+patch.move.dy || 0), p[2]]);
      if (patch.scale) { const k = +patch.scale; s.points = s.points.map((p) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k, p[2]]); if (s.size) s.size *= Math.sqrt(k); }
      n++;
    }
    Core.redrawLayer(S.doc, L, refImage); logOp({ t: 'ink', l: L.id, strokes: L.strokes }); changed({ layer: L.id }); return n;
  },
  placeReference(ref, { x, y, width, opacity = 0.35 } = {}, by) {
    const d = S.doc; const im = refImage(ref.file); if (!im) throw new Error('That reference picture isn’t loaded');
    const w = Math.round(width || Math.min(d.w * 0.9, (d.h * 0.9) * im.naturalWidth / im.naturalHeight)); const hh = Math.round(w * im.naturalHeight / im.naturalWidth);
    const px = Math.round(x == null ? (d.w - w) / 2 : x), py = Math.round(y == null ? (d.h - hh) / 2 : y);
    record(null, 'Place reference', by === 'ai');
    let L = d.layers.find((l) => l.kind === 'image' && l.image && l.image.ref === ref.file);
    if (!L) { L = Core.addLayer(d, { kind: 'image', name: `Tracing: ${ref.name}`, opacity, index: d.layers.findIndex((l) => l.kind === 'ink') >= 0 ? d.layers.findIndex((l) => l.kind === 'ink') : d.layers.length, image: { ref: ref.file, x: px, y: py, w, h: hh, trace: true } }); L.locked = true; }
    else { L.image = { ...L.image, x: px, y: py, w, h: hh }; L.opacity = opacity; L.visible = true; }
    Core.redrawLayer(d, L, refImage); logOp({ t: 'layers', meta: layerMeta(), w: d.w, h: d.h, bg: d.background }); changed({ structure: true }); return L;
  },
};

// ───────────────────────── the view
const view = $('#view'); const vctx = view.getContext('2d');
let checker = null;
function checkerPattern() { if (checker) return checker; const c = Core.canvas(16, 16), g = c.getContext('2d'); const cs = getComputedStyle(document.documentElement); g.fillStyle = cs.getPropertyValue('--check-a').trim() || '#fff'; g.fillRect(0, 0, 16, 16); g.fillStyle = cs.getPropertyValue('--check-b').trim() || '#eee'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8); checker = vctx.createPattern(c, 'repeat'); return checker; }
function resizeView() { const r = $('#stage').getBoundingClientRect(); const dpr = devicePixelRatio || 1; view.width = Math.round(r.width * dpr); view.height = Math.round(r.height * dpr); requestDraw(); }
function fit() { if (!S.doc) return; const r = $('#stage').getBoundingClientRect(); const z = Math.min((r.width - 80) / S.doc.w, (r.height - 80) / S.doc.h); S.view.z = Core.clamp(z, 0.02, 8); S.view.x = (r.width - S.doc.w * S.view.z) / 2; S.view.y = (r.height - S.doc.h * S.view.z) / 2; zoomLabel(); requestDraw(); }
function zoomAt(z, sx, sy) { const r = $('#stage').getBoundingClientRect(); if (sx == null) { sx = r.width / 2; sy = r.height / 2; } z = Core.clamp(z, 0.02, 32); const dx = (sx - S.view.x) / S.view.z, dy = (sy - S.view.y) / S.view.z; S.view.z = z; S.view.x = sx - dx * z; S.view.y = sy - dy * z; zoomLabel(); requestDraw(); }
function zoomLabel() { $('#zoomPct').textContent = Math.round(S.view.z * 100) + '%'; }
const toDoc = (cx, cy) => { const r = view.getBoundingClientRect(); return [(cx - r.left - S.view.x) / S.view.z, (cy - r.top - S.view.y) / S.view.z]; };
let cursor = { x: -1, y: -1, in: false };

function drawView() {
  const g = vctx; const dpr = devicePixelRatio || 1; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, view.width, view.height);
  const d = S.doc; if (!d) return;
  g.setTransform(dpr * S.view.z, 0, 0, dpr * S.view.z, dpr * S.view.x, dpr * S.view.y);
  g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = 24 / S.view.z; g.fillStyle = '#fff'; g.fillRect(0, 0, d.w, d.h); g.shadowBlur = 0; g.shadowColor = 'transparent';
  if (!d.background) { g.save(); g.setTransform(dpr, 0, 0, dpr, dpr * S.view.x, dpr * S.view.y); g.fillStyle = checkerPattern(); g.fillRect(0, 0, d.w * S.view.z, d.h * S.view.z); g.restore(); }
  g.imageSmoothingEnabled = S.view.z < 2; g.imageSmoothingQuality = 'high';
  // layers composed straight into the view, clipped to the page
  g.save(); g.beginPath(); g.rect(0, 0, d.w, d.h); g.clip();
  if (S.ai.compare) { g.drawImage(S.ai.compare, 0, 0, d.w, d.h); }
  else {
    if (d.background) { g.fillStyle = d.background; g.fillRect(0, 0, d.w, d.h); }
    d.layers.forEach((L, i) => {
      if (!L.visible) return; g.globalAlpha = L.opacity; g.globalCompositeOperation = Core.BLENDS[L.blend] || 'source-over';
      let src = S.wet && S.wet.layer === L.id ? wetCanvas(L) : L.canvas;
      const base = Core.clipBase(d, i); if (base) { if (!base.visible) return; src = Core.clipped(d, src, base); }
      g.drawImage(src, 0, 0);
    });
  }
  g.restore(); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  const px = 1 / S.view.z;
  // overlays: selected lines, mirror line, face points, brush cursor
  if (S.selStrokes.size) { const L = selLayer(); if (L && L.kind === 'ink') { g.lineWidth = 1.5 * px; g.strokeStyle = cssVar('--acc'); g.setLineDash([5 * px, 4 * px]); for (const s of L.strokes) if (S.selStrokes.has(s.id)) { const b = Core.strokeBox(s); g.strokeRect(b.x, b.y, b.w, b.h); } g.setLineDash([]); } }
  if (S.mirror) { g.strokeStyle = cssVar('--acc'); g.globalAlpha = 0.55; g.lineWidth = px; g.setLineDash([8 * px, 6 * px]); g.beginPath(); g.moveTo(d.w / 2, 0); g.lineTo(d.w / 2, d.h); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
  if (S.showFace) { const T = d.layers.find((l) => l.kind === 'image' && l.image && l.image.ref === S.showFace.file); if (T && T.visible) drawFaceOverlay(g, S.showFace, px); }
  if (cursor.in && (S.tool === 'brush') && !S.panning) {
    const [x, y] = toDoc(cursor.x, cursor.y); const B = Core.BRUSHES[S.brush]; const r = Math.max(1.5 * px, (S.sizes[S.brush] / 2) * B.curve(0.75));
    g.lineWidth = 1.2 * px; g.strokeStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(x, y, r + 1.2 * px, 0, Math.PI * 2); g.stroke();
    if (S.mirror) { g.globalAlpha = 0.45; g.beginPath(); g.arc(d.w - x, y, r, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; }
  }
}
function drawFaceOverlay(g, f, px) {
  g.save(); g.fillStyle = '#ff4fa3'; g.strokeStyle = 'rgba(255,79,163,.7)'; g.lineWidth = 1.5 * px;
  for (const [k, v] of Object.entries(f.features)) { if (Array.isArray(v) && Array.isArray(v[0])) { g.beginPath(); v.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); if (/outline|eye|lips|oval/.test(k)) g.closePath(); g.stroke(); } else if (Array.isArray(v)) { g.beginPath(); g.arc(v[0], v[1], 4 * px, 0, Math.PI * 2); g.fill(); } }
  g.restore();
}
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
let _wet = null;
function wetCanvas(L) {
  const d = S.doc; if (!_wet || _wet.width !== d.w || _wet.height !== d.h) _wet = Core.canvas(d.w, d.h);
  const g = _wet.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(L.canvas, 0, 0); g.globalCompositeOperation = 'source-over';
  for (const s of S.wet.strokes) Core.applyStroke(_wet, s, S.wet.upto);
  return _wet;
}

// ───────────────────────── pointer input
const stage = $('#stage');
let drag = null; let spaceDown = false; let altDown = false;
function canDrawOn(L) {
  if (!L) return 'Add a layer first';
  if (!L.visible) return `“${L.name}” is hidden`;
  if (L.locked) return `“${L.name}” is locked`;
  if (L.kind === 'image') return 'That’s a picture layer. Pick an ink or paint layer to draw on.';
  if (S.brush === 'smudge' && L.kind !== 'paint') return 'Smudge works on paint layers';
  return null;
}
function pointerPressure(e, last) {
  if (e.pointerType === 'pen' || (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5)) return Core.clamp(e.pressure || 0.5, 0.05, 1);
  if (!last) return 0.6; const dt = Math.max(1, e.timeStamp - last.t); const v = Math.hypot(e.clientX - last.cx, e.clientY - last.cy) / dt; // px/ms
  const target = Core.clamp(1.05 - v * 0.35, 0.35, 1); return last.p + (target - last.p) * 0.3;
}
stage.addEventListener('pointerdown', (e) => {
  if (!S.doc || e.button === 2 || e.target !== view) return; stage.setPointerCapture(e.pointerId); $('#popHost').innerHTML = '';
  const [x, y] = toDoc(e.clientX, e.clientY);
  const tool = spaceDown || e.button === 1 || S.tool === 'hand' ? 'hand' : (altDown || e.altKey) && S.tool === 'brush' ? 'pick' : S.tool;
  if (tool === 'hand') { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: S.view.x, vy: S.view.y }; stage.classList.add('down'); return; }
  if (tool === 'pick') { pickAt(x, y); drag = { kind: 'pick' }; return; }
  if (tool === 'fill') { const L = selLayer(); try { Ops.fillAt(x, y, S.color, { layer: L && L.kind === 'paint' ? L : null }); Panels.rememberColor(S.color); } catch (err) { toast(err.message); } return; }
  if (tool === 'select') { selectAt(x, y, e.shiftKey); const L = selLayer(); if (S.selStrokes.size && L && L.kind === 'ink') drag = { kind: 'move', sx: x, sy: y, dx: 0, dy: 0, L, before: snapshot([L.id], 'Move lines'), orig: new Map(L.strokes.filter((s) => S.selStrokes.has(s.id)).map((s) => [s.id, s.points.map((p) => p.slice())])) }; return; }
  const L = selLayer(); const why = canDrawOn(L); if (why) { toast(why); return; }
  const B = Core.BRUSHES[S.brush];
  const s = { brush: S.brush, color: S.color, size: S.sizes[S.brush], opacity: S.opac[S.brush], points: [], seed: (Math.random() * 1e9) | 0 };
  const p = pointerPressure(e, null); s.points.push([round1(x), round1(y), round2(p)]);
  const strokes = [s]; if (S.mirror) strokes.push({ ...s, points: s.points, mirrorOf: true });
  S.wet = { layer: L.id, strokes, upto: 1 };
  drag = { kind: 'draw', L, s, last: { t: e.timeStamp, cx: e.clientX, cy: e.clientY, p }, sm: [x, y], smooth: Core.clamp(S.stabilizer * (B.smooth / 0.4), 0, 0.92) };
  requestDraw();
});
stage.addEventListener('pointermove', (e) => {
  cursor = { x: e.clientX, y: e.clientY, in: true };
  if (!drag) { if (S.tool === 'brush') requestDraw(); return; }
  if (drag.kind === 'pan') { S.view.x = drag.vx + (e.clientX - drag.sx); S.view.y = drag.vy + (e.clientY - drag.sy); requestDraw(); return; }
  if (drag.kind === 'pick') { const [x, y] = toDoc(e.clientX, e.clientY); pickAt(x, y); return; }
  if (drag.kind === 'move') { const [x, y] = toDoc(e.clientX, e.clientY); const dx = x - drag.sx, dy = y - drag.sy; for (const s of drag.L.strokes) { const o = drag.orig.get(s.id); if (o) s.points = o.map((p) => [p[0] + dx, p[1] + dy, p[2]]); } drag.dx = dx; drag.dy = dy; Core.redrawLayer(S.doc, drag.L, refImage); requestDraw(); return; }
  if (drag.kind === 'draw') {
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) {
      const [x, y] = toDoc(ev.clientX, ev.clientY); const k = drag.smooth; drag.raw = [x, y]; drag.sm = [drag.sm[0] + (x - drag.sm[0]) * (1 - k), drag.sm[1] + (y - drag.sm[1]) * (1 - k)];
      const p = pointerPressure(ev, drag.last); drag.last = { t: ev.timeStamp, cx: ev.clientX, cy: ev.clientY, p };
      const pts = drag.s.points; const lp = pts[pts.length - 1]; if (Math.hypot(drag.sm[0] - lp[0], drag.sm[1] - lp[1]) * S.view.z < 1.2) continue;
      pts.push([round1(drag.sm[0]), round1(drag.sm[1]), round2(p)]);
    }
    if (S.mirror) S.wet.strokes[1] = Core.mirrorStroke(drag.s, S.doc);
    requestDraw();
  }
});
const round1 = (v) => Math.round(v * 10) / 10, round2 = (v) => Math.round(v * 100) / 100;
function endDrag() {
  if (!drag) return; const dr = drag; drag = null; stage.classList.remove('down');
  if (dr.kind === 'move') { if (Math.abs(dr.dx) + Math.abs(dr.dy) > 0.5) { S.undo.push(dr.before); S.redo = []; updateUndoButtons(); if (S.ai.checkpoint) S.ai.userSince = true; logOp({ t: 'ink', l: dr.L.id, strokes: dr.L.strokes }); changed({ layer: dr.L.id }); } return; }
  if (dr.kind !== 'draw') return;
  const s = dr.s; const L = dr.L; S.wet = null;
  if (dr.raw && s.points.length > 1) { const lp = s.points[s.points.length - 1]; if (Math.hypot(dr.raw[0] - lp[0], dr.raw[1] - lp[1]) > 0.5) s.points.push([round1(dr.raw[0]), round1(dr.raw[1]), lp[2]]); }
  if (s.points.length === 1) s.points.push([s.points[0][0] + 0.1, s.points[0][1] + 0.1, s.points[0][2]]); // a dot
  // ease pressure into the last few points so lifting off tapers instead of snapping
  record([L.id], 'Stroke'); Ops.commitStroke(L, s, { noRecord: true });
  if (S.mirror) Ops.commitStroke(L, Core.mirrorStroke(s, S.doc), { noRecord: true });
  if (S.brush !== 'eraser' && S.brush !== 'smudge') Panels.rememberColor(S.color);
}
stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
stage.addEventListener('pointerleave', () => { cursor.in = false; requestDraw(); });
stage.addEventListener('wheel', (e) => {
  e.preventDefault(); if (!S.doc) return; const r = stage.getBoundingClientRect();
  if (e.ctrlKey || e.metaKey) zoomAt(S.view.z * Math.exp(-e.deltaY * (e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 50 ? 0.012 : 0.0025)), e.clientX - r.left, e.clientY - r.top);
  else { S.view.x -= e.deltaX; S.view.y -= e.deltaY; requestDraw(); }
}, { passive: false });
stage.addEventListener('contextmenu', (e) => { e.preventDefault(); });

function pickAt(x, y) {
  if (!S.doc || x < 0 || y < 0 || x >= S.doc.w || y >= S.doc.h) return;
  const c = Core.composite(S.doc, null, {}); const p = c.getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
  if (p[3] < 8) return; setColor(Core.toHex(p[0], p[1], p[2]));
}
function selectAt(x, y, add) {
  const d = S.doc; let L = selLayer(); let s = L && L.kind === 'ink' && L.visible ? Core.hitStroke(L, x, y, 6 / S.view.z) : null;
  if (!s) for (const K of d.layers.slice().reverse()) { if (K.kind !== 'ink' || !K.visible || K.locked) continue; const hit = Core.hitStroke(K, x, y, 6 / S.view.z); if (hit) { L = K; s = hit; if (S.sel !== K.id) { S.sel = K.id; S.selStrokes.clear(); } break; } }
  if (!add) S.selStrokes.clear(); if (s) { if (add && S.selStrokes.has(s.id)) S.selStrokes.delete(s.id); else S.selStrokes.add(s.id); }
  Panels.layers(); Panels.ctx(); requestDraw();
}
function setColor(c) {
  S.color = c; $('#swatchFill').style.background = c; if (typeof Picker !== 'undefined') Picker.set(c);
  const L = selLayer(); if (S.tool === 'select' && S.selStrokes.size && L && L.kind === 'ink') Ops.editStrokes(L, [...S.selStrokes], { color: c });
}

// keyboard
addEventListener('keydown', (e) => {
  if (e.target.closest('input,textarea,select')) return;
  const mod = e.metaKey || e.ctrlKey;
  if (e.code === 'Space') { spaceDown = true; stage.classList.add('panning'); e.preventDefault(); return; }
  if (e.key === 'Alt') { altDown = true; return; }
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
  if (mod) return;
  const k = e.key.toLowerCase();
  const brushKeys = { b: 'brush', p: 'pencil', n: 'ink', m: null, a: 'airbrush', w: 'watercolor', k: 'marker', s: 'smudge', e: 'eraser' };
  if (k in brushKeys && brushKeys[k]) { setBrush(brushKeys[k]); return; }
  if (k === 'g') return setTool('fill'); if (k === 'v') return setTool('select'); if (k === 'i') return setTool('pick'); if (k === 'h') return setTool('hand');
  if (k === 'm') { S.mirror = !S.mirror; Panels.ctx(); requestDraw(); return; }
  if (k === '[' || k === ']') { const f = k === ']' ? 1.15 : 1 / 1.15; S.sizes[S.brush] = Core.clamp(Math.round(S.sizes[S.brush] * f * 10) / 10, 1, 500); Panels.ctx(); requestDraw(); return; }
  if ((k === 'delete' || k === 'backspace') && S.selStrokes.size) { const L = selLayer(); if (L && L.kind === 'ink') { Ops.editStrokes(L, [...S.selStrokes], { delete: true }); S.selStrokes.clear(); requestDraw(); } return; }
  if (k === 'escape') { S.selStrokes.clear(); requestDraw(); }
});
addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; stage.classList.remove('panning'); } if (e.key === 'Alt') altDown = false; });
addEventListener('blur', () => { spaceDown = false; altDown = false; stage.classList.remove('panning'); });

function setTool(t) { S.tool = t; if (t !== 'select') S.selStrokes.clear(); stage.className = t === 'brush' ? '' : t; $$('#tools .tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === t && (t !== 'brush' || b.dataset.brush === S.brush))); Panels.ctx(); requestDraw(); }
function setBrush(b) { S.brush = b; S.tool = 'brush'; setTool('brush'); call('settings:set', { brush: b }); }

// ───────────────────────── home / studio
function showStudio() { $('#home').hidden = true; $('#studio').hidden = false; document.body.classList.remove('home'); requestAnimationFrame(resizeView); }
async function showHome() {
  await flushSave(); $('#home').hidden = false; $('#studio').hidden = true; document.body.classList.add('home');
  $('#homeRoot').textContent = S.info.drawingsRoot.replace(S.info.home, '~');
  const list = await call('drawings:list'); const grid = $('#homeGrid'); grid.innerHTML = '';
  grid.appendChild(h(`<div class="card new" id="cardNew"><div class="thumb">${icon('plus', 34)}</div><div class="meta"><b>New drawing</b><span>Pick a size</span></div></div>`));
  for (const d of list) {
    const c = h(`<div class="card"><div class="thumb">${d.thumb ? `<img src="${esc(d.thumb)}" alt="">` : ''}</div><div class="meta"><b>${esc(d.name)}</b><span>${d.w}×${d.h} · ${ago(d.updatedAt)}</span></div><button class="icon-btn more" data-icon="dots"></button></div>`);
    c.onclick = async (e) => { if (e.target.closest('.more')) return; openDoc(await call('drawings:load', d.id)); };
    c.querySelector('.more').onclick = (e) => menu(e.currentTarget, [
      { label: 'Open', icon: 'picture', run: async () => openDoc(await call('drawings:load', d.id)) },
      { label: 'Duplicate', icon: 'dup', run: async () => { await call('drawings:duplicate', d.id); showHome(); } },
      { label: 'Show in folder', icon: 'folder', run: () => call('drawings:reveal', d.id) },
      '-', { label: 'Move to Trash', icon: 'trash', danger: true, run: async () => { await call('drawings:remove', d.id); if (S.doc && S.doc.id === d.id) S.doc = null; showHome(); } },
    ]);
    grid.appendChild(c);
  }
  hydrateIcons(grid); $('#cardNew').onclick = () => newDocSheet();
}
const ago = (t) => { const s = (Date.now() - t) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return new Date(t).toLocaleDateString(); };

const PRESETS = [
  { n: 'Square', w: 2048, h: 2048, s: 'Characters, posts' }, { n: 'Portrait', w: 1600, h: 2000, s: '4:5, Instagram' }, { n: 'Landscape', w: 2400, h: 1600, s: 'Scenes, 3:2' },
  { n: 'Story', w: 1080, h: 1920, s: '9:16' }, { n: 'Sticker', w: 1024, h: 1024, s: 'Transparent', bg: 'none' }, { n: 'Sheet', w: 3000, h: 2000, s: 'Character sheet' },
];
function newDocSheet() {
  let pick = PRESETS[0]; let bg = '#ffffff';
  const sh = sheet(`<div class="sh"><h2>New drawing</h2></div><div class="sb">
    <label class="field"><span>Name</span><input type="text" id="ndName" value="Untitled drawing"></label>
    <div class="field"><span>Size</span><div class="presets">${PRESETS.map((p, i) => `<button class="preset ${i ? '' : 'on'}" data-i="${i}"><b>${p.n}</b><span>${p.w}×${p.h} · ${p.s}</span></button>`).join('')}</div></div>
    <div class="row"><label class="field"><span>Width</span><input type="number" id="ndW" value="2048" min="64" max="8192"></label><label class="field"><span>Height</span><input type="number" id="ndH" value="2048" min="64" max="8192"></label>
    <div class="field"><span>Paper</span><div class="bgs">${[['#ffffff', 'White'], ['#f6f1e7', 'Cream'], ['#1d1b22', 'Dark'], ['none', 'Transparent']].map(([c, t], i) => `<button data-bg="${c}" title="${t}" class="${i ? '' : 'on'}" style="background:${c === 'none' ? 'repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 0 0/8px 8px' : c}"></button>`).join('')}</div></div></div>
  </div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="ndGo">Create</button></div>`);
  sh.querySelectorAll('.preset').forEach((b) => (b.onclick = () => { pick = PRESETS[+b.dataset.i]; sh.querySelectorAll('.preset').forEach((x) => x.classList.toggle('on', x === b)); sh.querySelector('#ndW').value = pick.w; sh.querySelector('#ndH').value = pick.h; if (pick.bg) { bg = pick.bg; sh.querySelectorAll('.bgs button').forEach((x) => x.classList.toggle('on', x.dataset.bg === bg)); } }));
  sh.querySelectorAll('.bgs button').forEach((b) => (b.onclick = () => { bg = b.dataset.bg; sh.querySelectorAll('.bgs button').forEach((x) => x.classList.toggle('on', x === b)); }));
  setTimeout(() => sh.querySelector('#ndName').select());
  sh.querySelector('#ndGo').onclick = async () => { const name = sh.querySelector('#ndName').value.trim() || 'Untitled drawing'; const w = Core.clamp(+sh.querySelector('#ndW').value || 2048, 64, 8192), hh = Core.clamp(+sh.querySelector('#ndH').value || 2048, 64, 8192); sh.close(); await createDoc({ name, w, h: hh, background: bg }); };
}

// ───────────────────────── AI changes: one checkpoint per burst, undo all, hold to compare
function aiWillChange(label) {
  if (!S.doc) return;
  const fresh = !S.ai.checkpoint || S.ai.userSince || Date.now() - S.ai.lastAt > 120000;
  if (fresh) { S.ai.checkpoint = { undoDepth: S.undo.length, image: Core.composite(S.doc, Core.canvas(S.doc.w, S.doc.h), { skipTrace: false }), count: 0 }; S.ai.userSince = false; S.ai.redo = null; }
  S.ai.lastAt = Date.now(); S.ai.checkpoint.count++;
  $('#aiChip').hidden = false; $('#aiUndo').hidden = false; $('#aiHold').hidden = false; $('#aiRedo').hidden = true; $('#aiChipText').textContent = `${S.ai.client || 'Claude'}’s changes`;
}
function hideAiChip() { $('#aiChip').hidden = true; }
function undoAi() {
  const cp = S.ai.checkpoint; if (!cp) return;
  const doUndo = () => { const n = S.undo.length - cp.undoDepth; if (n > 0) { undo(n); S.ai.redo = n; } S.ai.checkpoint = null; $('#aiUndo').hidden = true; $('#aiHold').hidden = true; $('#aiRedo').hidden = false; $('#aiChipText').textContent = 'Undid Claude’s changes'; };
  if (S.ai.userSince) { const sh = sheet(`<div class="sh"><h2>Undo Claude’s changes?</h2></div><div class="sb"><p class="mut">You’ve also changed things since Claude started. Undoing goes back to before Claude’s first change, so your edits since then are undone too (Redo brings them back).</p></div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="yes">Undo</button></div>`); sh.querySelector('#yes').onclick = () => { sh.close(); doUndo(); }; return; }
  doUndo();
}
$('#aiUndo').onclick = undoAi;
$('#aiRedo').onclick = () => { const n = S.ai.redo || 0; for (let i = 0; i < n; i++) redo(); S.ai.redo = null; hideAiChip(); };
$('#aiClose').onclick = () => { hideAiChip(); };
const hold = $('#aiHold');
hold.addEventListener('pointerdown', () => { if (S.ai.checkpoint) { S.ai.compare = S.ai.checkpoint.image; requestDraw(); } });
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => hold.addEventListener(ev, () => { if (S.ai.compare) { S.ai.compare = null; requestDraw(); } }));

addEventListener('resize', resizeView);
