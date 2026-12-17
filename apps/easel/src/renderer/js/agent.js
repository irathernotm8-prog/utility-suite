// Easel — the plugin's tools, run inside the window so Claude draws with exactly the same engine as the user,
// live on the canvas. Every result is MCP content (text, plus a picture where useful).
'use strict';

const Agent = (() => {
  const txt = (o) => ({ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 1) });
  const ok = (...c) => ({ content: c.flat().filter(Boolean) });
  const fail = (m) => ({ content: [txt(m)], isError: true });
  const MUTATING = new Set(['new_drawing', 'open_drawing', 'set_canvas', 'add_layer', 'update_layer', 'delete_layer', 'clear_layer', 'draw_strokes', 'draw_svg', 'fill', 'edit_strokes', 'undo', 'add_reference', 'place_reference', 'save_character', 'export', 'timelapse']);
  const PILL = { draw_strokes: 'is drawing', draw_svg: 'is drawing', fill: 'is colouring', edit_strokes: 'is fixing lines', new_drawing: 'is starting a drawing', face_landmarks: 'is studying the face', look: 'is looking', timelapse: 'is making a timelapse', export: 'is exporting' };
  let pillT = null;
  function pill(client, name) { const t = PILL[name]; if (!t) return; $('#aiPill').hidden = false; $('#aiPillText').textContent = `${client || 'Claude'} ${t}`; clearTimeout(pillT); pillT = setTimeout(() => ($('#aiPill').hidden = true), 2500); }

  // ───────── pictures
  function picture(canvas, { max = 1024, region, grid, quality = 0.88 } = {}) {
    let src = canvas, sx = 0, sy = 0, sw = canvas.width, sh = canvas.height;
    if (region) { sx = Core.clamp(Math.round(region.x || 0), 0, canvas.width - 1); sy = Core.clamp(Math.round(region.y || 0), 0, canvas.height - 1); sw = Core.clamp(Math.round(region.w || canvas.width), 1, canvas.width - sx); sh = Core.clamp(Math.round(region.h || canvas.height), 1, canvas.height - sy); }
    const k = Math.min(4, max / Math.max(sw, sh)); const W = Math.max(1, Math.round(sw * k)), H = Math.max(1, Math.round(sh * k));
    const c = Core.canvas(W, H); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H); g.drawImage(src, sx, sy, sw, sh, 0, 0, W, H);
    if (grid) {
      g.strokeStyle = 'rgba(255,40,140,.45)'; g.fillStyle = 'rgba(255,40,140,.95)'; g.lineWidth = 1; g.font = '11px sans-serif';
      const step = niceStep(Math.max(sw, sh) / 10);
      for (let x = Math.ceil(sx / step) * step; x < sx + sw; x += step) { const X = (x - sx) * k; g.beginPath(); g.moveTo(X, 0); g.lineTo(X, H); g.stroke(); g.fillText(String(x), X + 2, 11); }
      for (let y = Math.ceil(sy / step) * step; y < sy + sh; y += step) { const Y = (y - sy) * k; g.beginPath(); g.moveTo(0, Y); g.lineTo(W, Y); g.stroke(); g.fillText(String(y), 2, Y - 2); }
    }
    return { type: 'image', data: c.toDataURL('image/jpeg', quality).split(',')[1], mimeType: 'image/jpeg' };
  }
  const niceStep = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p; };
  const lookAll = (opts = {}) => picture(Core.composite(S.doc, null, { hide: opts.hide, only: opts.only }), opts);

  // ───────── live drawing: each stroke grows on the canvas, then lands on the layer
  async function drawLive(L, strokes, { live = true, speed = 1 } = {}) {
    const lens = strokes.map((s) => { let n = 0; const p = s.points; for (let i = 1; i < p.length; i++) n += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return n; });
    const total = lens.reduce((a, b) => a + b, 0); const pxPerSec = Math.max(900, total / 22) * speed; // whole call stays under ~25 s
    for (let i = 0; i < strokes.length; i++) {
      const s = strokes[i];
      if (live && strokes.length <= 400 && lens[i] > 4) {
        const dur = Core.clamp(lens[i] / pxPerSec * 1000, 60, 2200); const t0 = performance.now();
        S.wet = { layer: L.id, strokes: [s], upto: 0 };
        await new Promise((res) => { const step = () => { const t = Math.min(1, (performance.now() - t0) / dur); S.wet.upto = easeInOut(t); drawView(); if (t < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); });
        S.wet = null;
      }
      Ops.commitStroke(L, s, { by: 'ai', noRecord: true });
    }
    requestDraw();
  }
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  // turn an SVG path "d" into points in canvas px
  function pathPoints(d, step = 4) {
    const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg'); svg.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px'; const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.appendChild(p); document.body.appendChild(svg);
    try { const L = p.getTotalLength(); const n = Math.max(2, Math.ceil(L / step)); const out = []; for (let i = 0; i <= n; i++) { const q = p.getPointAtLength(L * i / n); out.push([Math.round(q.x * 10) / 10, Math.round(q.y * 10) / 10]); } return out; } finally { svg.remove(); }
  }
  function cleanStroke(s, i) {
    if (!s || (!s.points && !s.path)) throw new Error(`Stroke ${i + 1} has no points or path`);
    const brush = s.brush && Core.BRUSHES[s.brush] ? s.brush : 'ink'; const B = Core.BRUSHES[brush];
    const points = s.path ? pathPoints(s.path) : s.points.map((p) => (Array.isArray(p) ? p : [p.x, p.y, p.p])).filter((p) => isFinite(p[0]) && isFinite(p[1])).map((p) => (p.length > 2 && p[2] != null ? [+p[0], +p[1], Core.clamp(+p[2], 0, 1)] : [+p[0], +p[1]]));
    if (!points.length) throw new Error(`Stroke ${i + 1} has no usable points`);
    if (points.length === 1) points.push([points[0][0] + 0.2, points[0][1] + 0.2]);
    const out = { brush, color: s.color ? Core.rgbToHex(s.color) : S.color, size: Core.clamp(+s.size || B.size, 0.3, 600), opacity: s.opacity == null ? B.opacity : Core.clamp(+s.opacity, 0, 1), points, seed: (Math.random() * 1e9) | 0 };
    if (!points.some((p) => p.length > 2) || s.pressure) out.pressure = s.pressure && Core.PRESSURE[s.pressure] ? s.pressure : 'taper';
    return out;
  }

  // pick sensible layers when the AI doesn't name one
  function inkLayer(ref, by = 'ai') {
    if (ref) { const L = layer(ref); return L; }
    const L = selLayer(); if (L && L.kind === 'ink' && L.visible && !L.locked) return L;
    const top = S.doc.layers.slice().reverse().find((l) => l.kind === 'ink' && l.visible && !l.locked); if (top) return top;
    return Ops.addLayer({ kind: 'ink', name: 'Ink', position: 'top', by });
  }
  function drawable(L, brush) { const why = L.kind === 'image' ? `"${L.name}" is a tracing picture; draw on an ink or paint layer` : L.locked ? `"${L.name}" is locked (update_layer locked:false)` : brush === 'smudge' && L.kind !== 'paint' ? 'Smudge only works on paint layers' : null; if (why) throw new Error(why); if (!L.visible) toastOnce(`${L.name} is hidden`); }
  const toastOnce = (m) => toast(m);

  function stateJSON() {
    const d = S.doc; if (!d) return { drawing: null, hint: 'No drawing is open. Use new_drawing or open_drawing.' };
    return {
      drawing: { id: d.id, name: d.name, w: d.w, h: d.h, background: d.background || 'transparent' },
      layers_top_to_bottom: d.layers.slice().reverse().map((L) => ({ id: L.id, name: L.name, kind: L.kind === 'image' ? 'tracing picture' : L.kind, visible: L.visible, locked: L.locked || undefined, opacity: L.opacity, blend: L.blend, lines: L.kind === 'ink' ? L.strokes.length : undefined, selected: L.id === S.sel || undefined })),
      selected_layer: (selLayer() || {}).name, current_colour: S.color, current_brush: S.brush,
      references: d.refs.map((r) => ({ id: r.id, name: r.name, placed: d.layers.some((l) => l.kind === 'image' && l.image && l.image.ref === r.file) })),
    };
  }

  // ───────── the tools
  const T = {
    async get_state(a) { const st = stateJSON(); try { st.characters = (await call('chars:list')).map((c) => c.name); } catch {} return ok(txt(st), a.look && S.doc ? lookAll() : null); },
    async new_drawing(a) { await createDoc({ name: a.name || 'Untitled drawing', w: Core.clamp(+a.width || 2048, 64, 8192), h: Core.clamp(+a.height || 2048, 64, 8192), background: a.background === 'none' ? 'none' : a.background ? Core.rgbToHex(a.background) : '#ffffff' }); return ok(txt({ created: stateJSON() })); },
    async open_drawing(a) { await flushSave(); await openDoc(await call('drawings:load', a.drawing)); return ok(txt(stateJSON()), lookAll({ max: 768 })); },
    async set_canvas(a) { Ops.setCanvas({ width: a.width, height: a.height, anchor: a.anchor, background: a.background == null ? undefined : a.background === 'none' ? 'none' : Core.rgbToHex(a.background), name: a.name }, 'ai'); return ok(txt(stateJSON().drawing)); },
    async add_layer(a) { const L = Ops.addLayer({ kind: a.kind === 'paint' ? 'paint' : 'ink', name: a.name, blend: a.blend || 'normal', opacity: a.opacity == null ? 1 : Core.clamp(+a.opacity, 0, 1), position: a.position, clip: !!a.clip, by: 'ai' }); return ok(txt({ added: { id: L.id, name: L.name, kind: L.kind }, layers_top_to_bottom: S.doc.layers.slice().reverse().map((l) => l.name) })); },
    async update_layer(a) { const L = layer(a.layer); Ops.updateLayer(L, { name: a.name, visible: a.visible, locked: a.locked, opacity: a.opacity, blend: a.blend, clip: a.clip, position: a.position, select: a.select }, 'ai'); return ok(txt({ updated: { id: L.id, name: L.name, visible: L.visible, opacity: L.opacity, blend: L.blend }, layers_top_to_bottom: S.doc.layers.slice().reverse().map((l) => l.name) })); },
    async delete_layer(a) { const L = layer(a.layer); Ops.deleteLayer(L, 'ai'); return ok(txt({ deleted: L.name })); },
    async clear_layer(a) { const L = layer(a.layer); Ops.clearLayer(L, 'ai'); return ok(txt({ cleared: L.name })); },

    async draw_strokes(a) {
      if (!Array.isArray(a.strokes) || !a.strokes.length) throw new Error('strokes is empty');
      const strokes = a.strokes.map(cleanStroke);
      const L = a.layer ? layer(a.layer) : strokes.some((s) => s.brush === 'smudge' || s.brush === 'airbrush' || s.brush === 'watercolor') && (selLayer() || {}).kind !== 'paint' ? Ops.paintBelow(inkLayer(null), 'ai') : inkLayer(null);
      for (const s of strokes) drawable(L, s.brush);
      record([L.id], 'Claude drew', true);
      await drawLive(L, strokes, { live: a.live !== false, speed: +a.speed || 1 });
      return ok(txt({ layer: L.name, drew: strokes.length, ids: L.kind === 'ink' ? strokes.map((s) => s.id) : undefined }), a.look === false ? null : lookAll({ max: 900 }));
    },

    async draw_svg(a) {
      const mode = a.mode || 'both';
      const probe = document.createElement('div'); probe.innerHTML = a.svg; const svgEl = probe.querySelector('svg'); if (!svgEl) throw new Error('Pass a complete <svg>…</svg>');
      const vb = svgEl.viewBox && svgEl.viewBox.baseVal && svgEl.viewBox.baseVal.width ? svgEl.viewBox.baseVal : null;
      const scale = a.width && vb ? +a.width / vb.width : a.width && svgEl.width.baseVal.value ? +a.width / svgEl.width.baseVal.value : 1;
      const x = +a.x || 0, y = +a.y || 0;
      const r = Core.svgToStrokes(a.svg, { brush: a.brush || 'ink', size: a.size, color: a.color, jitter: a.jitter == null ? 0.25 : Core.clamp(+a.jitter, 0, 1), x, y, scale, seed: (Math.random() * 1e6) | 0 });
      const res = { strokes: 0, fills: 0 };
      if (a.new_layers) { const n = String(a.new_layers).trim(); const P = Ops.addLayer({ kind: 'paint', name: `${n} colour`, position: 'top', by: 'ai' }); const L = Ops.addLayer({ kind: 'ink', name: `${n} ink`, position: 'top', by: 'ai' }); a.paint_layer = P.id; a.ink_layer = L.id; }
      if (mode !== 'ink' && r.fills.length) {
        const ink = mode === 'flats' ? selLayer() : inkLayer(a.ink_layer);
        const P = a.paint_layer ? layer(a.paint_layer) : Ops.paintBelow(ink && ink.kind === 'ink' ? ink : null, 'ai', 'Flats');
        if (P.kind !== 'paint') throw new Error(`"${P.name}" isn't a paint layer`);
        drawable(P); record([P.id], 'Claude coloured', true);
        for (const f of r.fills) { f.scale = scale; f.ox = x; f.oy = y; Core.fillPolygon(P, f, S.doc); logOp({ t: 'poly', l: P.id, f }); if (a.live !== false) { changed({ layer: P.id, quiet: true }); drawView(); await new Promise((r2) => setTimeout(r2, 60)); } }
        changed({ layer: P.id }); res.fills = r.fills.length; res.paint_layer = P.name;
      }
      if (mode !== 'flats' && r.strokes.length) {
        const L = inkLayer(a.ink_layer); drawable(L, a.brush); record([L.id], 'Claude drew', true);
        await drawLive(L, r.strokes, { live: a.live !== false });
        res.strokes = r.strokes.length; res.ink_layer = L.name; if (L.kind === 'ink') res.ids = r.strokes.map((s) => s.id);
      }
      if (!res.strokes && !res.fills) res.note = mode === 'flats' ? 'No filled shapes found (gradients are skipped; use flat colours).' : 'Nothing to draw: give shapes a stroke (ink) or a fill (flats).';
      return ok(txt(res), a.look === false ? null : lookAll({ max: 900 }));
    },

    async fill(a) {
      const target = a.layer ? layer(a.layer) : null; if (target && target.kind !== 'paint') throw new Error(`"${target.name}" isn't a paint layer`);
      const r = Ops.fillAt(+a.x, +a.y, Core.rgbToHex(a.color), { layer: target, by: 'ai', gap: a.gap == null ? 3 : +a.gap, tolerance: a.tolerance == null ? 32 : +a.tolerance });
      const out = { layer: r.layer.name, filled_pixels: r.pixels, box: r.box };
      if (r.leaked) out.warning = 'The fill covered most of the canvas: the area probably isn’t closed. Undo, then close the gap or raise "gap".';
      return ok(txt(out), a.look ? lookAll({ max: 900 }) : null);
    },

    async list_strokes(a) {
      const L = a.layer ? layer(a.layer) : S.doc.layers.slice().reverse().find((l) => l.kind === 'ink' && l.id === S.sel) || S.doc.layers.slice().reverse().find((l) => l.kind === 'ink');
      if (!L || L.kind !== 'ink') throw new Error('That isn’t an ink layer');
      let list = L.strokes.map((s) => { const b = Core.strokeBox(s); return { id: s.id, brush: s.brush, color: s.color, size: Math.round(s.size * 10) / 10, box: { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) }, points: s.points.length }; });
      if (a.region) { const R = a.region; list = list.filter((s) => s.box.x < R.x + R.w && s.box.x + s.box.w > R.x && s.box.y < R.y + R.h && s.box.y + s.box.h > R.y); }
      return ok(txt({ layer: L.name, count: list.length, strokes: list.slice(-300) }));
    },
    async edit_strokes(a) {
      const L = a.layer ? layer(a.layer) : selLayer(); if (!L || L.kind !== 'ink') throw new Error('edit_strokes works on ink layers (name one with "layer")');
      let ids = a.ids; if (ids === 'all') ids = L.strokes.map((s) => s.id); else if (typeof ids === 'string' && /^last:\d+$/.test(ids)) ids = L.strokes.slice(-+ids.split(':')[1]).map((s) => s.id); else if (typeof ids === 'string') ids = [ids];
      const n = Ops.editStrokes(L, ids, { color: a.color && Core.rgbToHex(a.color), size: a.size, opacity: a.opacity, brush: a.brush, move: a.move, scale: a.scale, delete: a.delete }, 'ai');
      return ok(txt({ layer: L.name, changed: n }), lookAll({ max: 900 }));
    },
    async undo(a) { const n = undo(Core.clamp(+a.steps || 1, 1, 50)); return ok(txt({ undone: n })); },
    async look(a) { return ok(lookAll({ max: Core.clamp(+a.max || 1024, 128, 2048), region: a.region, grid: a.grid, hide: (a.hide || []).map((r) => layer(r).id), only: a.only ? a.only.map((r) => layer(r).id) : undefined })); },

    // references & faces
    async list_references() { return ok(txt(S.doc.refs.map((r) => ({ id: r.id, name: r.name, size: refImage(r.file) ? `${refImage(r.file).naturalWidth}×${refImage(r.file).naturalHeight}` : undefined, placed: S.doc.layers.some((l) => l.kind === 'image' && l.image && l.image.ref === r.file) })))); },
    async add_reference(a) { const r = await Panels.addRefFile(a.path); return ok(txt({ added: { id: r.id, name: r.name } })); },
    async view_reference(a) { const r = findRef(a.reference); const im = refImage(r.file) || await loadRefImage(r.file); const c = Core.canvas(im.naturalWidth, im.naturalHeight); c.getContext('2d').drawImage(im, 0, 0); return ok(txt({ name: r.name, size: `${c.width}×${c.height}` }), picture(c, { max: Core.clamp(+a.max || 1024, 128, 2048) })); },
    async place_reference(a) { const r = findRef(a.reference); await loadRefImage(r.file); const L = Ops.placeReference(r, { x: a.x, y: a.y, width: a.width, opacity: a.opacity == null ? 0.35 : +a.opacity }, 'ai'); return ok(txt({ layer: L.name, placed_at: { x: L.image.x, y: L.image.y, w: L.image.w, h: L.image.h }, note: 'This tracing layer is left out of exports. Hide it with update_layer when you are done.' }), lookAll({ max: 768 })); },
    async face_landmarks(a) {
      let r; if (a.reference) r = findRef(a.reference); else { const placed = S.doc.layers.find((l) => l.kind === 'image' && l.image); r = placed ? S.doc.refs.find((x) => x.file === placed.image.ref) : S.doc.refs[0]; }
      if (!r) throw new Error('No reference picture. Ask the user to add one in the Reference panel, or use add_reference with a file path.');
      const f = await Face.find(r, { all: true }); if (!f) return ok(txt({ reference: r.name, found: false, note: 'No face found. It may be too small, turned away or covered.' }));
      S.showFace = f.placed ? f : null; requestDraw();
      let pic = null; if (a.look) { const im = refImage(r.file); const c = Core.canvas(im.naturalWidth, im.naturalHeight); const g = c.getContext('2d'); g.drawImage(im, 0, 0); if (!f.placed) drawFaceOverlay(g, f, Math.max(1, c.width / 800)); if (f.placed) { const cc = Core.composite(S.doc, null, {}); drawFaceOverlay(cc.getContext('2d'), f, Math.max(1, f.box.w / 300)); pic = picture(cc, { region: { x: f.box.x - f.box.w * 0.3, y: f.box.y - f.box.h * 0.3, w: f.box.w * 1.6, h: f.box.h * 1.6 }, max: 900 }); } else pic = picture(c, { max: 900 }); }
      return ok(txt(f), pic);
    },

    // characters
    async save_character(a) { const c = Core.composite(S.doc, null, { skipTrace: true }); let sheetC = c; if (a.region) { const R = a.region; sheetC = Core.canvas(R.w, R.h); sheetC.getContext('2d').drawImage(c, -R.x, -R.y); } const saved = await call('chars:save', { name: a.name, description: a.description, palette: a.palette || [], sheet: sheetC.toDataURL('image/png') }); if (!$('#tab-refs').hidden) Panels.refs(); return ok(txt({ saved: saved.name })); },
    async get_character(a) { const c = await call('chars:get', a.name); const pic = c.sheetData ? { type: 'image', data: await shrink(c.sheetData, 1024), mimeType: 'image/jpeg' } : null; return ok(txt({ name: c.name, description: c.description, palette: c.palette, notes: c.notes || undefined }), pic); },

    // output
    async export(a) {
      const fmt = ['png', 'jpg', 'webp'].includes(a.format) ? a.format : 'png'; const k = Core.clamp(+a.scale || 1, 0.05, 4);
      const R = a.region; const W = Math.round((R ? R.w : S.doc.w) * k), H = Math.round((R ? R.h : S.doc.h) * k);
      const full = Core.composite(S.doc, null, { skipTrace: true, background: a.transparent && fmt !== 'jpg' ? null : S.doc.background || (fmt === 'jpg' ? '#ffffff' : null) });
      const c = Core.canvas(W, H); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (fmt === 'jpg') { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); } g.drawImage(full, R ? R.x : 0, R ? R.y : 0, R ? R.w : S.doc.w, R ? R.h : S.doc.h, 0, 0, W, H);
      const f = await call('export:write', { data: c.toDataURL(fmt === 'jpg' ? 'image/jpeg' : 'image/' + fmt, 0.94), dest: a.path, base: S.doc.name, ext: fmt });
      return ok(txt({ saved: f, size: `${W}×${H}` }));
    },
    async timelapse(a) { toast('Making a timelapse…'); const bytes = await Timelapse.make({ seconds: Core.clamp(+a.seconds || 15, 3, 120), max: Core.clamp(+a.max || 1080, 240, 2160) }); const f = await call('export:write', { data: bytes, dest: a.path, base: S.doc.name + ' timelapse', ext: 'webm' }); return ok(txt({ saved: f, bytes: bytes.length })); },
  };
  function findRef(ref) { const d = S.doc; const r = d.refs.find((x) => x.id === ref || x.name === ref || x.file === ref) || d.refs.find((x) => x.name.toLowerCase() === String(ref || '').toLowerCase()); if (!r) throw new Error(`No reference called "${ref}". References: ${d.refs.map((x) => x.name).join(', ') || 'none'}`); return r; }
  async function shrink(url, max) { const im = new Image(); im.src = url; await im.decode(); const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)); const c = Core.canvas(im.naturalWidth * k, im.naturalHeight * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.88).split(',')[1]; }

  async function run(name, args, client) {
    const fn = T[name]; if (!fn) return fail(`Easel doesn't know the tool "${name}"`);
    const needsDoc = !['new_drawing', 'open_drawing', 'get_state', 'get_character'].includes(name);
    if (needsDoc && !S.doc) return fail('No drawing is open. Use new_drawing (or open_drawing) first.');
    S.ai.client = client || 'Claude'; pill(client, name);
    if (MUTATING.has(name) && S.doc && !['new_drawing', 'open_drawing', 'export', 'timelapse', 'save_character', 'add_reference'].includes(name)) aiWillChange(name);
    try { return await fn(args || {}); }
    catch (e) { return fail(e.message || String(e)); }
    finally { if (name !== 'look') { clearTimeout(pillT); pillT = setTimeout(() => ($('#aiPill').hidden = true), 900); } }
  }
  E.on('agent:call', async ({ id, name, args, client }) => { const result = await run(name, args, client); E.reply(id, result); });
  return { run, picture, T };
})();
