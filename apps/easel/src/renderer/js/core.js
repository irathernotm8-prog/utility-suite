// Easel — the drawing engine: documents, layers, the brush engine, fill, compositing and the operation log.
// Plain functions over a document object so the window, the AI tools and the timelapse replay all share them.
'use strict';

const Core = (() => {
  const uid = (p = 'x') => p + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };

  // ───────────────────────── brushes
  // size = diameter at full pressure. curve maps pressure 0..1 to a fraction of the radius.
  const BRUSHES = {
    pencil:     { label: 'Pencil',     size: 6,  opacity: 0.85, curve: (p) => 0.55 + 0.45 * p, grain: 0.55, alphaByPressure: true, smooth: 0.25 },
    ink:        { label: 'Ink pen',    size: 8,  opacity: 1,    curve: (p) => 0.12 + 0.88 * Math.pow(p, 0.9), smooth: 0.45 },
    brush:      { label: 'Brush',      size: 18, opacity: 1,    curve: (p) => 0.04 + 0.96 * Math.pow(p, 1.25), rough: 0.12, smooth: 0.4 },
    marker:     { label: 'Marker',     size: 22, opacity: 0.55, curve: (p) => 0.85 + 0.15 * p, smooth: 0.3 },
    airbrush:   { label: 'Airbrush',   size: 60, opacity: 0.6,  curve: (p) => 0.6 + 0.4 * p, soft: true, flow: 0.07, smooth: 0.3 },
    watercolor: { label: 'Watercolour', size: 40, opacity: 0.45, curve: (p) => 0.45 + 0.55 * p, wet: true, smooth: 0.35 },
    smudge:     { label: 'Smudge',     size: 34, opacity: 0.7,  curve: (p) => 0.6 + 0.4 * p, smudge: true, paintOnly: true, smooth: 0.2 },
    eraser:     { label: 'Eraser',     size: 30, opacity: 1,    curve: (p) => 0.6 + 0.4 * p, erase: true, smooth: 0.2 },
  };
  const BLENDS = { normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', 'color-dodge': 'color-dodge', 'color-burn': 'color-burn', 'soft-light': 'soft-light', 'hard-light': 'hard-light', difference: 'difference', color: 'color', hue: 'hue', saturation: 'saturation', luminosity: 'luminosity' };

  // pressure presets for strokes that come without pressure (the AI's, SVG ink passes)
  const PRESSURE = {
    taper: (t) => Math.pow(Math.sin(Math.PI * clamp(t, 0, 1)), 0.55) * 0.92 + 0.08,
    start: (t) => 1 - 0.85 * Math.pow(t, 1.6),
    end: (t) => 0.15 + 0.85 * Math.pow(t, 0.7),
    even: () => 1,
    swell: (t) => 0.55 + 0.45 * Math.sin(Math.PI * t),
  };

  let noiseTile = null;
  function grain() {
    if (noiseTile) return noiseTile;
    const c = canvas(160, 160), g = c.getContext('2d'), im = g.createImageData(160, 160);
    let s = 1234567; const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < im.data.length; i += 4) { const v = rnd(); im.data[i] = im.data[i + 1] = im.data[i + 2] = 0; im.data[i + 3] = Math.round(255 * (v < 0.25 ? 0.25 + v : 0.55 + 0.45 * v)); }
    g.putImageData(im, 0, 0); noiseTile = c; return c;
  }

  // stroke → points with pressure [x, y, p]
  function strokePoints(s) {
    const pts = s.points || [];
    if (!pts.length) return [];
    const hasP = pts.some((p) => p.length > 2 && p[2] != null);
    if (hasP && !s.pressure) return pts.map((p) => [p[0], p[1], p.length > 2 && p[2] != null ? clamp(+p[2], 0, 1) : 0.5]);
    const pre = PRESSURE[s.pressure || 'taper'] || PRESSURE.taper;
    let total = 0; const d = [0];
    for (let i = 1; i < pts.length; i++) { total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); d.push(total); }
    return pts.map((p, i) => [p[0], p[1], pre(total ? d[i] / total : 0.5) * (hasP && p[2] != null ? clamp(+p[2], 0, 1) : 1)]);
  }

  // Catmull-Rom resample so lines come out smooth however few points they have
  function resample(pts, step = 1.5) {
    if (pts.length < 2) return pts.slice();
    const out = [];
    const P = (i) => pts[clamp(i, 0, pts.length - 1)];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]); const n = Math.max(1, Math.ceil(len / step));
      for (let k = 0; k < n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), p1[2] + (p2[2] - p1[2]) * t]);
      }
    }
    out.push(pts[pts.length - 1].slice());
    return out;
  }

  function strokeBox(s) {
    const pts = s.points || []; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
    const r = (s.size || 8) / 2 + 3;
    return { x: x0 - r, y: y0 - r, w: x1 - x0 + 2 * r, h: y1 - y0 + 2 * r };
  }

  // a stroke drawn at full strength into its own canvas (no build-up where it crosses itself)
  function strokeMask(s, upto) {
    const B = BRUSHES[s.brush] || BRUSHES.ink;
    let pts = resample(strokePoints(s), s.brush === 'airbrush' ? 2 : 1.2);
    if (upto != null && upto < 1) pts = pts.slice(0, Math.max(1, Math.round(pts.length * upto)));
    if (!pts.length) return null;
    const box = strokeBox(s); const pad = B.wet ? (s.size || B.size) * 0.4 : 2;
    const ox = Math.floor(box.x - pad), oy = Math.floor(box.y - pad);
    const c = canvas(box.w + 2 * pad + 2, box.h + 2 * pad + 2), g = c.getContext('2d');
    g.translate(-ox, -oy);
    const size = s.size || B.size; const R = (p) => Math.max(0.35, (size / 2) * B.curve(p));
    g.fillStyle = s.color || '#000';
    if (B.soft) {
      const flow = B.flow * (s.flow || 1);
      for (let i = 0; i < pts.length; i += 1) {
        const [x, y, p] = pts[i]; const r = R(p);
        const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(s.color, flow * p)); gr.addColorStop(1, rgba(s.color, 0));
        g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
    } else {
      // capsules: a circle at every point and the hull between neighbours
      const rough = B.rough || 0; let seed = (s.seed || 7) >>> 0; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      g.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const [x, y, p] = pts[i]; const r = R(p) * (rough ? 1 - rough * 0.5 + rough * rnd() : 1);
        g.moveTo(x + r, y); g.arc(x, y, r, 0, Math.PI * 2);
        if (i) {
          const [px, py, pp] = pts[i - 1]; const pr = R(pp); const dx = x - px, dy = y - py, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
          const q = [[px + nx * pr, py + ny * pr], [x + nx * r, y + ny * r], [x - nx * r, y - ny * r], [px - nx * pr, py - ny * pr]];
          let A = 0; for (let k = 0; k < 4; k++) { const u = q[k], v = q[(k + 1) % 4]; A += u[0] * v[1] - v[0] * u[1]; }
          if (A < 0) q.reverse(); // same winding as the circles, so overlaps never cancel out under nonzero
          g.moveTo(q[0][0], q[0][1]); g.lineTo(q[1][0], q[1][1]); g.lineTo(q[2][0], q[2][1]); g.lineTo(q[3][0], q[3][1]); g.closePath();
        }
      }
      g.fill('nonzero');
      if (B.alphaByPressure) { // pencil: lighter where pressure is light, plus paper grain
        g.globalCompositeOperation = 'destination-in'; g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = g.createPattern(grain(), 'repeat'); g.fillRect(0, 0, c.width, c.height);
        g.setTransform(1, 0, 0, 1, -ox, -oy);
      }
      if (B.wet) { // watercolour: soften, then darken the edge a little where pigment pools
        const soft = canvas(c.width, c.height), sg = soft.getContext('2d');
        sg.filter = `blur(${Math.max(1, size * 0.08)}px)`; sg.drawImage(c, 0, 0); sg.filter = 'none';
        const edge = canvas(c.width, c.height), eg = edge.getContext('2d');
        eg.drawImage(soft, 0, 0); eg.globalCompositeOperation = 'destination-out'; eg.filter = `blur(${Math.max(2, size * 0.22)}px)`; eg.drawImage(c, 0, 0); eg.filter = 'none';
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
        g.globalAlpha = 0.75; g.drawImage(soft, 0, 0); g.globalAlpha = 0.5; g.drawImage(edge, 0, 0); g.globalAlpha = 1;
        g.globalCompositeOperation = 'destination-in'; g.globalAlpha = 0.85; g.fillStyle = g.createPattern(grain(), 'repeat'); g.fillRect(0, 0, c.width, c.height); g.globalAlpha = 1;
      }
    }
    return { canvas: c, x: ox, y: oy };
  }

  function rgba(hex, a) { const c = parseColor(hex); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
  function parseColor(v) {
    v = String(v || '#000').trim();
    if (v[0] === '#') { let h = v.slice(1); if (h.length === 3 || h.length === 4) h = h.split('').map((x) => x + x).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1]; }
    const m = /rgba?\(([^)]+)\)/.exec(v); if (m) { const p = m[1].split(',').map((x) => parseFloat(x)); return [p[0], p[1], p[2], p[3] == null ? 1 : p[3]]; }
    const c = canvas(1, 1).getContext('2d'); c.fillStyle = v; const r = c.fillStyle; return r[0] === '#' ? parseColor(r) : parseColor(r);
  }
  const toHex = (r, g, b) => '#' + [r, g, b].map((x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('');

  // apply one stroke to a layer canvas. upto (0..1) draws only part of it (for live drawing).
  function applyStroke(target, s, upto) {
    const B = BRUSHES[s.brush] || BRUSHES.ink; const g = target.getContext('2d');
    if (B.smudge) return smudge(target, s, upto);
    const m = strokeMask(s, upto); if (!m) return;
    g.save();
    g.globalAlpha = clamp(s.opacity == null ? B.opacity : s.opacity, 0, 1);
    g.globalCompositeOperation = B.erase ? 'destination-out' : B.wet ? 'multiply' : 'source-over';
    g.drawImage(m.canvas, m.x, m.y);
    if (B.wet) { g.globalCompositeOperation = 'destination-over'; g.globalAlpha *= 0.6; g.drawImage(m.canvas, m.x, m.y); } // multiply over nothing leaves nothing, so lay it under too
    g.restore();
  }

  // smudge: drag the paint already on the layer along the stroke
  function smudge(target, s, upto) {
    const B = BRUSHES.smudge; let pts = resample(strokePoints(s), 2);
    if (upto != null && upto < 1) pts = pts.slice(0, Math.max(1, Math.round(pts.length * upto)));
    const g = target.getContext('2d'); const size = s.size || B.size; const strength = clamp(s.opacity == null ? B.opacity : s.opacity, 0, 1);
    const D = Math.ceil(size) + 4; const dab = canvas(D, D), dg = dab.getContext('2d');
    const mask = canvas(D, D), mg = mask.getContext('2d'); const gr = mg.createRadialGradient(D / 2, D / 2, 0, D / 2, D / 2, D / 2); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(0.6, 'rgba(0,0,0,.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); mg.fillStyle = gr; mg.fillRect(0, 0, D, D);
    for (let i = 1; i < pts.length; i++) {
      const [px, py] = pts[i - 1], [x, y, p] = pts[i];
      dg.globalCompositeOperation = 'copy'; dg.drawImage(target, px - D / 2, py - D / 2, D, D, 0, 0, D, D);
      dg.globalCompositeOperation = 'destination-in'; dg.drawImage(mask, 0, 0);
      g.globalAlpha = strength * (0.5 + 0.5 * p); g.drawImage(dab, x - D / 2, y - D / 2); g.globalAlpha = 1;
    }
  }

  // ───────────────────────── documents and layers
  function newDoc({ name = 'Untitled drawing', w = 2048, h = 2048, background = '#ffffff' } = {}) {
    const d = { v: 1, id: uid('d'), name, w: Math.round(w), h: Math.round(h), background, layers: [], refs: [], log: [], createdAt: Date.now(), updatedAt: Date.now() };
    addLayer(d, { kind: 'paint', name: 'Colour' });
    addLayer(d, { kind: 'ink', name: 'Ink' });
    return d;
  }
  function addLayer(d, { kind = 'ink', name, blend = 'normal', opacity = 1, index, id, image, clip } = {}) {
    const n = d.layers.filter((l) => l.kind === kind).length + 1;
    const L = { id: id || uid('l'), kind, name: name || (kind === 'ink' ? `Ink ${n}` : kind === 'paint' ? `Paint ${n}` : `Picture ${n}`), visible: true, locked: false, opacity, blend, clip: !!clip, strokes: kind === 'ink' ? [] : undefined, canvas: canvas(d.w, d.h), dirty: true };
    if (kind === 'image') { L.image = image; L.trace = image && image.trace != null ? image.trace : true; }
    if (index == null) d.layers.push(L); else d.layers.splice(clamp(index, 0, d.layers.length), 0, L);
    return L;
  }
  const layerById = (d, id) => d.layers.find((l) => l.id === id || l.name === id) || null;

  // ink layers are redrawn from their strokes; image layers from their picture
  function redrawLayer(d, L, images) {
    const g = L.canvas.getContext('2d');
    if (L.kind === 'ink') { g.clearRect(0, 0, d.w, d.h); for (const s of L.strokes) if (!s.hidden) applyStroke(L.canvas, s); }
    if (L.kind === 'image' && L.image) { g.clearRect(0, 0, d.w, d.h); const im = images && images(L.image.ref); if (im) { const p = L.image; g.drawImage(im, p.x, p.y, p.w, p.h); } }
    L.dirty = false;
  }

  // flatten the visible layers. opts: { background, skipTrace, only:[ids], hide:[ids], wet:{layer, apply(canvas)} }
  function composite(d, out, opts = {}) {
    out = out || canvas(d.w, d.h); const g = out.getContext('2d'); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, out.width, out.height);
    const sx = out.width / d.w, sy = out.height / d.h; g.scale(sx, sy);
    const bg = opts.background === undefined ? d.background : opts.background; if (bg) { g.fillStyle = bg; g.fillRect(0, 0, d.w, d.h); }
    const skip = (L) => !L.visible || (opts.only && !opts.only.includes(L.id)) || (opts.hide && opts.hide.includes(L.id)) || (opts.skipTrace && L.kind === 'image' && L.trace);
    d.layers.forEach((L, i) => {
      if (skip(L)) return;
      g.globalAlpha = L.opacity; g.globalCompositeOperation = BLENDS[L.blend] || 'source-over';
      let src = L.canvas;
      if (opts.wet && opts.wet.layer === L.id) { const t = scratch(d); const tg = t.getContext('2d'); tg.globalCompositeOperation = 'copy'; tg.drawImage(L.canvas, 0, 0); tg.globalCompositeOperation = 'source-over'; opts.wet.apply(t); src = t; }
      const base = clipBase(d, i); if (base) { if (skip(base)) return; src = clipped(d, src, base); }
      g.drawImage(src, 0, 0);
    });
    g.restore(); return out;
  }
  // clipping: a clip layer only shows where the nearest non-clip layer below it has paint
  function clipBase(d, i) { const L = d.layers[i]; if (!L.clip) return null; for (let k = i - 1; k >= 0; k--) if (!d.layers[k].clip) return d.layers[k]; return null; }
  let _clp = null;
  function clipped(d, src, base) { if (!_clp || _clp.width !== d.w || _clp.height !== d.h) _clp = canvas(d.w, d.h); const g = _clp.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(src, 0, 0); g.globalCompositeOperation = 'destination-in'; g.globalAlpha = 1; g.drawImage(base.canvas, 0, 0); g.globalCompositeOperation = 'source-over'; return _clp; }
  let _scr = null; function scratch(d) { if (!_scr || _scr.width !== d.w || _scr.height !== d.h) _scr = canvas(d.w, d.h); return _scr; }

  // ───────────────────────── fill (gap-closing flood fill over what's visible)
  function fill(d, L, { x, y, color, tolerance = 32, gap = 3, sample = 'all', grow = 2 }) {
    x = Math.round(x); y = Math.round(y); const W = d.w, H = d.h;
    if (x < 0 || y < 0 || x >= W || y >= H) throw new Error(`(${x}, ${y}) is outside the canvas (${W}×${H})`);
    const src = sample === 'layer' ? L.canvas : composite(d, null, { background: null });
    const px = src.getContext('2d').getImageData(0, 0, W, H).data;
    const i0 = (y * W + x) * 4; const r0 = px[i0], g0 = px[i0 + 1], b0 = px[i0 + 2], a0 = px[i0 + 3];
    const tol = tolerance * tolerance * 3;
    const barrier = new Uint8Array(W * H);
    for (let i = 0, j = 0; j < W * H; i += 4, j++) { const dr = px[i] - r0, dg = px[i + 1] - g0, db = px[i + 2] - b0, da = px[i + 3] - a0; if (dr * dr + dg * dg + db * db + da * da > tol) barrier[j] = 1; }
    const wall = gap > 0 ? dilate(barrier, W, H, gap) : barrier;
    if (wall[y * W + x]) { if (barrier[y * W + x]) throw new Error('That spot is on a line. Pick a point inside the area to fill.'); }
    const region = new Uint8Array(W * H); const stack = [y * W + x]; region[y * W + x] = 1; let count = 0;
    const seedWall = wall[y * W + x] ? barrier : wall; // seed inside a gap halo: fall back to plain barrier
    while (stack.length) { const j = stack.pop(); count++; const cx = j % W, cy = (j / W) | 0;
      if (cx > 0 && !region[j - 1] && !seedWall[j - 1]) { region[j - 1] = 1; stack.push(j - 1); }
      if (cx < W - 1 && !region[j + 1] && !seedWall[j + 1]) { region[j + 1] = 1; stack.push(j + 1); }
      if (cy > 0 && !region[j - W] && !seedWall[j - W]) { region[j - W] = 1; stack.push(j - W); }
      if (cy < H - 1 && !region[j + W] && !seedWall[j + W]) { region[j + W] = 1; stack.push(j + W); } }
    const grown = dilate(region, W, H, (seedWall === wall ? gap : 0) + grow);
    const c = parseColor(color); const g = L.canvas.getContext('2d'); const im = g.getImageData(0, 0, W, H); const o = im.data; const A = Math.round(255 * (c[3] == null ? 1 : c[3]));
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let j = 0, i = 0; j < W * H; j++, i += 4) if (grown[j]) {
      o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = Math.max(o[i + 3], A);
      const cx = j % W, cy = (j / W) | 0; if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy;
    }
    g.putImageData(im, 0, 0);
    return { pixels: count, box: { x: x0, y: y0, w: Math.max(0, x1 - x0 + 1), h: Math.max(0, y1 - y0 + 1) }, leaked: count > W * H * 0.6 };
  }
  function dilate(m, W, H, r) { // square-ish dilation in two separable passes (fast enough for big canvases)
    if (r <= 0) return m; r = Math.round(r);
    const a = new Uint8Array(W * H), b = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) { let run = -1e9; const row = y * W; for (let x = 0; x < W; x++) { if (m[row + x]) run = x; if (x - run <= r) a[row + x] = 1; } run = 1e9; for (let x = W - 1; x >= 0; x--) { if (m[row + x]) run = x; if (run - x <= r) a[row + x] = 1; } }
    for (let x = 0; x < W; x++) { let run = -1e9; for (let y = 0; y < H; y++) { if (a[y * W + x]) run = y; if (y - run <= r) b[y * W + x] = 1; } run = 1e9; for (let y = H - 1; y >= 0; y--) { if (a[y * W + x]) run = y; if (run - y <= r) b[y * W + x] = 1; } }
    return b;
  }

  // ───────────────────────── SVG → strokes ("ink pass") and fills
  // Each SVG shape with a stroke becomes brush strokes sampled along its outline; shapes with a fill can be filled.
  function svgToStrokes(svgText, { brush = 'ink', size, color, jitter = 0.25, x = 0, y = 0, scale = 1, pressure = 'taper', seed = 1 } = {}) {
    const host = document.createElement('div'); host.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden'; host.innerHTML = svgText; document.body.appendChild(host);
    const svg = host.querySelector('svg'); if (!svg) { host.remove(); throw new Error('No <svg> element found'); }
    const strokes = [], fills = [];
    let sd = seed >>> 0 || 1; const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296 - 0.5);
    const vb = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width ? svg.viewBox.baseVal : null;
    if (vb) { svg.setAttribute('width', vb.width); svg.setAttribute('height', vb.height); svg.setAttribute('preserveAspectRatio', 'none'); }
    const ns = 'http://www.w3.org/2000/svg';
    for (const el of svg.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse')) {
      if (el.closest('defs,clipPath,mask')) continue;
      const cs = getComputedStyle(el);
      let geom = el;
      if (el.tagName !== 'path') { geom = document.createElementNS(ns, 'path'); geom.setAttribute('d', shapeToPath(el)); el.parentNode.appendChild(geom); }
      const ctm = el.getCTM(); const total = geom.getTotalLength(); if (!total || !isFinite(total)) continue;
      const strokeCol = cs.stroke && cs.stroke !== 'none' ? cs.stroke : null; const fillCol = cs.fill && cs.fill !== 'none' && !/url\(/.test(cs.fill) ? cs.fill : null;
      const sw = parseFloat(cs.strokeWidth) || 1; const k = (ctm ? Math.hypot(ctm.a, ctm.b) : 1) * scale;
      const subs = subpaths(geom.getAttribute('d') || '');
      const map = (p) => { const q = ctm ? p.matrixTransform(ctm) : p; return [x + q.x * scale, y + q.y * scale]; };
      if (fillCol && cs.fillOpacity !== '0') { const poly = []; const n = Math.max(24, Math.ceil(total * k / 3)); for (let i = 0; i <= n; i++) poly.push(map(geom.getPointAtLength(total * i / n)).map((v) => Math.round(v * 10) / 10)); fills.push({ color: rgbToHex(fillCol), opacity: +cs.fillOpacity * +cs.opacity, rule: cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero', points: poly, d: geom.getAttribute('d'), ctm: ctm ? [ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f] : null }); }
      if (strokeCol) {
        // one stroke per subpath, split long closed shapes into two overlapping hand-drawn halves
        for (const sp of subs.length ? subs : [geom.getAttribute('d')]) {
          const pe = document.createElementNS(ns, 'path'); pe.setAttribute('d', sp); el.parentNode.appendChild(pe);
          const L = pe.getTotalLength(); if (!L) { pe.remove(); continue; }
          const n = Math.max(4, Math.ceil(L * k / 6)); const pts = [];
          const wob = jitter * Math.min(3, sw * k * 0.35 + 0.6);
          for (let i = 0; i <= n; i++) { const q = map(pe.getPointAtLength(L * i / n)); const w = Math.sin(i / n * Math.PI * (2 + (seed % 3))) * wob; pts.push([Math.round((q[0] + w * 0.6 + rnd() * wob * 0.5) * 10) / 10, Math.round((q[1] + w * 0.4 + rnd() * wob * 0.5) * 10) / 10]); }
          strokes.push({ brush, color: color || rgbToHex(strokeCol), size: size || Math.max(1, sw * k * 1.15), opacity: +cs.strokeOpacity * +cs.opacity, pressure: el.dataset.pressure || pressure, points: pts });
          pe.remove();
        }
      }
      if (geom !== el) geom.remove();
    }
    host.remove();
    return { strokes, fills, viewBox: vb ? { w: vb.width, h: vb.height } : null };
  }
  function shapeToPath(el) {
    const a = (n) => parseFloat(el.getAttribute(n)) || 0;
    switch (el.tagName) {
      case 'line': return `M${a('x1')} ${a('y1')}L${a('x2')} ${a('y2')}`;
      case 'polyline': case 'polygon': { const p = (el.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number); let d = ''; for (let i = 0; i + 1 < p.length; i += 2) d += (i ? 'L' : 'M') + p[i] + ' ' + p[i + 1]; return d + (el.tagName === 'polygon' ? 'Z' : ''); }
      case 'rect': { const x = a('x'), y = a('y'), w = a('width'), h = a('height'); let rx = a('rx') || a('ry'); rx = Math.min(rx, w / 2, h / 2); if (!rx) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`; return `M${x + rx} ${y}H${x + w - rx}A${rx} ${rx} 0 0 1 ${x + w} ${y + rx}V${y + h - rx}A${rx} ${rx} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${rx} 0 0 1 ${x} ${y + h - rx}V${y + rx}A${rx} ${rx} 0 0 1 ${x + rx} ${y}Z`; }
      case 'circle': { const cx = a('cx'), cy = a('cy'), r = a('r'); return `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`; }
      case 'ellipse': { const cx = a('cx'), cy = a('cy'), rx = a('rx'), ry = a('ry'); return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`; }
    }
    return '';
  }
  function subpaths(d) { // split at every M/m (relative m after the first is turned absolute by keeping the pen position simple: we only split on absolute M)
    const parts = String(d).split(/(?=M)/).map((s) => s.trim()).filter(Boolean);
    return parts.length > 1 && !/m/.test(d.replace(/^m/, 'M')) ? parts : [];
  }
  function rgbToHex(v) { const c = parseColor(v); return toHex(c[0], c[1], c[2]); }

  // fill a polygon (from an SVG fill) onto a paint layer
  function fillPolygon(L, f, d) {
    const g = L.canvas.getContext('2d'); g.save(); g.globalAlpha = f.opacity == null ? 1 : f.opacity; g.fillStyle = f.color;
    if (f.d && f.ctm && d && d.svgFill !== false) { const p = new Path2D(f.d); const t = f.ctm; g.setTransform(t[0] * (f.scale || 1), t[1] * (f.scale || 1), t[2] * (f.scale || 1), t[3] * (f.scale || 1), (f.ox || 0) + t[4] * (f.scale || 1), (f.oy || 0) + t[5] * (f.scale || 1)); g.fill(p, f.rule || 'nonzero'); }
    else { g.beginPath(); f.points.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(f.rule || 'nonzero'); }
    g.restore();
  }

  // ───────────────────────── stroke hit-testing (for selecting ink lines)
  function hitStroke(L, x, y, tol = 6) {
    for (let i = L.strokes.length - 1; i >= 0; i--) { const s = L.strokes[i]; if (s.hidden) continue; const b = strokeBox(s); if (x < b.x - tol || y < b.y - tol || x > b.x + b.w + tol || y > b.y + b.h + tol) continue; const r = (s.size || 8) / 2 + tol; const pts = s.points; for (let k = 0; k < pts.length; k++) { const a = pts[k], c = pts[Math.min(k + 1, pts.length - 1)]; if (segDist(x, y, a[0], a[1], c[0], c[1]) <= r) return s; } }
    return null;
  }
  function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy; let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; t = clamp(t, 0, 1); return Math.hypot(px - ax - t * dx, py - ay - t * dy); }

  // ───────────────────────── saving
  function serialize(d) {
    return { v: 1, id: d.id, name: d.name, w: d.w, h: d.h, background: d.background, refs: d.refs, createdAt: d.createdAt, updatedAt: Date.now(),
      layers: d.layers.map((L) => ({ id: L.id, kind: L.kind, name: L.name, visible: L.visible, locked: L.locked, opacity: L.opacity, blend: L.blend, clip: L.clip || undefined, strokes: L.strokes, image: L.image, trace: L.trace })) };
  }
  const cloneStrokes = (a) => (a ? JSON.parse(JSON.stringify(a)) : a);
  const mirrorStroke = (s, d, axis = 'x') => ({ ...cloneStrokes(s), id: uid('s'), points: s.points.map((p) => (axis === 'x' ? [d.w - p[0], p[1], p[2]] : [p[0], d.h - p[1], p[2]])) });

  return { clipBase, clipped, uid, clamp, canvas, BRUSHES, BLENDS, PRESSURE, strokePoints, resample, strokeBox, strokeMask, applyStroke, newDoc, addLayer, layerById, redrawLayer, composite, fill, dilate, svgToStrokes, fillPolygon, hitStroke, serialize, cloneStrokes, mirrorStroke, parseColor, toHex, rgbToHex };
})();
