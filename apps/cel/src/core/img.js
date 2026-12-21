// Cel — the 2D image core: plain functions over pictures { w, h, data: Uint8ClampedArray RGBA }.
// Used by the main process, the plugin and the tests (no DOM, no dependencies).
//   key         take a flat background out (flood from the edges, soft edge, colour decontamination, holes, specks)
//   components  find the separate figures on a sheet, in reading order (small bits join the nearest figure)
//   grid        cut a sheet into rows × columns
//   normalize   put frames into same-size cells (feet on one line, centred, or keeping the original motion)
//   loopEnd     where a cycle in a clip comes back to its start
//   pack        lay frames out as a sprite sheet, with TexturePacker / Phaser JSON and a Godot SpriteFrames file
'use strict';

const create = (w, h, fill) => { const d = new Uint8ClampedArray(w * h * 4); if (fill) for (let i = 0; i < w * h; i++) { d[i * 4] = fill[0]; d[i * 4 + 1] = fill[1]; d[i * 4 + 2] = fill[2]; d[i * 4 + 3] = fill[3] ?? 255; } return { w, h, data: d }; };
const clone = (a) => ({ w: a.w, h: a.h, data: new Uint8ClampedArray(a.data) });
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function crop(img, x, y, w, h) {
  x = Math.round(x); y = Math.round(y); w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  const out = create(w, h);
  for (let j = 0; j < h; j++) {
    const sy = y + j; if (sy < 0 || sy >= img.h) continue;
    const x0 = Math.max(0, -x), x1 = Math.min(w, img.w - x); if (x1 <= x0) continue;
    out.data.set(img.data.subarray((sy * img.w + x + x0) * 4, (sy * img.w + x + x1) * 4), (j * w + x0) * 4);
  }
  return out;
}
// draw src over dst at (x, y) (source-over with alpha)
function paste(dst, src, x, y) {
  x = Math.round(x); y = Math.round(y);
  for (let j = 0; j < src.h; j++) {
    const dy = y + j; if (dy < 0 || dy >= dst.h) continue;
    for (let i = 0; i < src.w; i++) {
      const dx = x + i; if (dx < 0 || dx >= dst.w) continue;
      const s = (j * src.w + i) * 4, d = (dy * dst.w + dx) * 4; const sa = src.data[s + 3]; if (!sa) continue;
      if (sa === 255) { dst.data[d] = src.data[s]; dst.data[d + 1] = src.data[s + 1]; dst.data[d + 2] = src.data[s + 2]; dst.data[d + 3] = 255; continue; }
      const a = sa / 255, da = dst.data[d + 3] / 255, oa = a + da * (1 - a);
      for (let c = 0; c < 3; c++) dst.data[d + c] = (src.data[s + c] * a + dst.data[d + c] * da * (1 - a)) / oa;
      dst.data[d + 3] = oa * 255;
    }
  }
  return dst;
}
// resize: area average when shrinking, bilinear when growing (premultiplied, so edges don't pick up dark fringes); 'nearest' for pixel art
function resize(img, w, h, mode = 'smooth') {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (w === img.w && h === img.h) return clone(img);
  const out = create(w, h), S = img.data, D = out.data;
  if (mode === 'nearest') { for (let y = 0; y < h; y++) { const sy = Math.min(img.h - 1, Math.floor((y + 0.5) * img.h / h)); for (let x = 0; x < w; x++) { const sx = Math.min(img.w - 1, Math.floor((x + 0.5) * img.w / w)); D.set(S.subarray((sy * img.w + sx) * 4, (sy * img.w + sx) * 4 + 4), (y * w + x) * 4); } } return out; }
  const fx = img.w / w, fy = img.h / h;
  if (fx >= 1 && fy >= 1) { // box filter over the source footprint
    for (let y = 0; y < h; y++) {
      const y0 = y * fy, y1 = y0 + fy;
      for (let x = 0; x < w; x++) {
        const x0 = x * fx, x1 = x0 + fx; let r = 0, g = 0, b = 0, a = 0, n = 0;
        for (let sy = Math.floor(y0); sy < Math.ceil(y1) && sy < img.h; sy++) {
          const wy = Math.min(sy + 1, y1) - Math.max(sy, y0);
          for (let sx = Math.floor(x0); sx < Math.ceil(x1) && sx < img.w; sx++) {
            const wgt = wy * (Math.min(sx + 1, x1) - Math.max(sx, x0)); const i = (sy * img.w + sx) * 4; const al = S[i + 3] * wgt;
            r += S[i] * al; g += S[i + 1] * al; b += S[i + 2] * al; a += al; n += wgt;
          }
        }
        const o = (y * w + x) * 4; if (a > 0) { D[o] = r / a; D[o + 1] = g / a; D[o + 2] = b / a; } D[o + 3] = a / n;
      }
    }
    return out;
  }
  for (let y = 0; y < h; y++) {
    const sy = clamp((y + 0.5) * fy - 0.5, 0, img.h - 1), y0 = Math.floor(sy), y1 = Math.min(img.h - 1, y0 + 1), ty = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = clamp((x + 0.5) * fx - 0.5, 0, img.w - 1), x0 = Math.floor(sx), x1 = Math.min(img.w - 1, x0 + 1), tx = sx - x0;
      const ws = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty], ps = [(y0 * img.w + x0) * 4, (y0 * img.w + x1) * 4, (y1 * img.w + x0) * 4, (y1 * img.w + x1) * 4];
      let r = 0, g = 0, b = 0, a = 0; for (let k = 0; k < 4; k++) { const al = S[ps[k] + 3] * ws[k]; r += S[ps[k]] * al; g += S[ps[k] + 1] * al; b += S[ps[k] + 2] * al; a += al; }
      const o = (y * w + x) * 4; if (a > 0) { D[o] = r / a; D[o + 1] = g / a; D[o + 2] = b / a; } D[o + 3] = a;
    }
  }
  return out;
}
// fit inside w×h keeping the aspect ratio
function fit(img, w, h, mode) { const s = Math.min(w / img.w, h / img.h); return resize(img, img.w * s, img.h * s, mode); }

// ───────── background
function transparency(img) { let n = 0; for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 250) n++; return n / (img.w * img.h); }
// the colour around the edge (median of a 2 px border) and how much of the border matches it
function borderColor(img, tol = 30) {
  const px = []; const push = (x, y) => { const i = (y * img.w + x) * 4; if (img.data[i + 3] > 200) px.push([img.data[i], img.data[i + 1], img.data[i + 2]]); };
  const step = Math.max(1, Math.floor((img.w + img.h) / 1200));
  for (let x = 0; x < img.w; x += step) for (const y of [0, 1, img.h - 2, img.h - 1]) if (y >= 0 && y < img.h) push(x, y);
  for (let y = 0; y < img.h; y += step) for (const x of [0, 1, img.w - 2, img.w - 1]) if (x >= 0 && x < img.w) push(x, y);
  if (!px.length) return { color: null, uniform: 0 };
  const med = [0, 1, 2].map((c) => px.map((p) => p[c]).sort((a, b) => a - b)[px.length >> 1]);
  const near = px.filter((p) => dist3(p, med) <= tol).length / px.length;
  return { color: med, uniform: near };
}
const dist3 = (a, b) => Math.sqrt(2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2) / 3;
const isGreenish = (c) => c[1] > 120 && c[1] > c[0] * 1.4 && c[1] > c[2] * 1.4;
const isMagentaish = (c) => c[0] > 150 && c[2] > 150 && c[1] < Math.min(c[0], c[2]) * 0.6;
// distance to the key colour; for a chroma screen, compare colour (not brightness) so shadows on the screen still key out
function distFn(k) {
  if (isGreenish(k) || isMagentaish(k) || (Math.max(...k) - Math.min(...k) > 90)) {
    const cb = (r, g, b) => -0.169 * r - 0.331 * g + 0.5 * b, cr = (r, g, b) => 0.5 * r - 0.419 * g - 0.081 * b; const kb = cb(...k), kr = cr(...k), ky = 0.299 * k[0] + 0.587 * k[1] + 0.114 * k[2];
    return (r, g, b) => { const y = 0.299 * r + 0.587 * g + 0.114 * b; return Math.hypot(cb(r, g, b) - kb, cr(r, g, b) - kr) * 1.25 + Math.max(0, Math.abs(y - ky) - 60) * 0.35; };
  }
  return (r, g, b) => dist3([r, g, b], k);
}

// key(img, { color, tolerance, softness, holes, minHole, islands, decontaminate }) → new picture with the background see-through
//   Flood fills from the edges through background-coloured pixels, so the same colour inside the figure (white eyes on a white
//   background) stays. Enclosed background pockets (the gap between arm and body) go too when they're big enough (holes).
function key(img, o = {}) {
  const bc = o.color ? { color: o.color, uniform: 1 } : borderColor(img);
  if (!bc.color) return { img: clone(img), color: null, removed: 0 };
  const k = bc.color, tol = o.tolerance ?? (isGreenish(k) ? 34 : 18), soft = o.softness ?? (isGreenish(k) ? 26 : 14);
  const W = img.w, H = img.h, N = W * H, S = img.data, dist = distFn(k);
  const d = new Float32Array(N); for (let i = 0; i < N; i++) d[i] = S[i * 4 + 3] < 8 ? 0 : dist(S[i * 4], S[i * 4 + 1], S[i * 4 + 2]);
  const lim = tol + soft; const bg = new Uint8Array(N); const q = new Int32Array(N); let qh = 0, qt = 0;
  const seed = (i) => { if (!bg[i] && d[i] < lim) { bg[i] = 1; q[qt++] = i; } };
  for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); } for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
  while (qh < qt) { const i = q[qh++]; const x = i % W, y = (i / W) | 0; if (d[i] >= tol) continue; /* a soft edge pixel: the fill doesn't spread past it */ if (x > 0) seed(i - 1); if (x < W - 1) seed(i + 1); if (y > 0) seed(i - W); if (y < H - 1) seed(i + W); }
  // enclosed pockets of background colour
  const holes = o.holes ?? 'auto'; const minHole = o.minHole ?? (isGreenish(k) ? Math.max(24, Math.round(N * 0.00002)) : Math.max(64, Math.round(N * 0.0015)));
  if (holes) {
    const seen = new Uint8Array(N); const st = new Int32Array(N);
    for (let s = 0; s < N; s++) {
      if (bg[s] || seen[s] || d[s] >= tol) continue;
      let sp = 0, n = 0; st[sp++] = s; seen[s] = 1; const members = [];
      while (sp) { const i = st[--sp]; members.push(i); n++; const x = i % W, y = (i / W) | 0; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && !seen[j] && !bg[j] && d[j] < tol) { seen[j] = 1; st[sp++] = j; } }
      if (n >= minHole) for (const i of members) bg[i] = 1;
    }
    // soften around the pockets too
    for (let i = 0; i < N; i++) if (!bg[i] && d[i] < lim) { const x = i % W, y = (i / W) | 0; if ((x > 0 && bg[i - 1]) || (x < W - 1 && bg[i + 1]) || (y > 0 && bg[i - W]) || (y < H - 1 && bg[i + W])) bg[i] = 1; }
  }
  const out = clone(img), D = out.data; let removed = 0;
  for (let i = 0; i < N; i++) {
    if (!bg[i]) continue;
    const a = d[i] < tol ? 0 : clamp((d[i] - tol) / soft, 0, 1); const o4 = i * 4; const a0 = S[o4 + 3] / 255;
    if (a === 0) { D[o4 + 3] = 0; removed++; continue; }
    D[o4 + 3] = Math.round(a * a0 * 255);
    if (o.decontaminate !== false) for (let c = 0; c < 3; c++) D[o4 + c] = clamp((S[o4 + c] - (1 - a) * k[c]) / a, 0, 255); // unmix the screen colour
  }
  // chroma spill: green fringes left on solid pixels next to the cut
  if (isGreenish(k) && o.despill !== false) for (let i = 0; i < N; i++) { const o4 = i * 4; if (!D[o4 + 3]) continue; const x = i % W, y = (i / W) | 0; let edge = false; for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && D[(yy * W + xx) * 4 + 3] === 0) { edge = true; break; } } if (edge) { const m = Math.max(D[o4], D[o4 + 2]); if (D[o4 + 1] > m) D[o4 + 1] = m; } }
  if (o.islands !== false) dropSpecks(out, o.minIsland ?? Math.max(6, Math.round(N * 0.00004)));
  return { img: out, color: k, removed: removed / N, uniform: bc.uniform };
}
// remove tiny islands of leftover pixels
function dropSpecks(img, minArea) {
  const W = img.w, H = img.h, N = W * H, D = img.data; const lab = new Int32Array(N).fill(-1); const st = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (lab[s] !== -1 || D[s * 4 + 3] < 24) continue;
    let sp = 0; st[sp++] = s; lab[s] = s; const mem = [];
    while (sp) { const i = st[--sp]; mem.push(i); const x = i % W, y = (i / W) | 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const j = yy * W + xx; if (lab[j] === -1 && D[j * 4 + 3] >= 24) { lab[j] = s; st[sp++] = j; } } }
    if (mem.length < minArea) for (const i of mem) D[i * 4 + 3] = 0;
  }
  return img;
}
// apply an alpha matte (0..255, same size) — from the AI cut-out
function applyAlpha(img, alpha) { const out = clone(img); for (let i = 0; i < img.w * img.h; i++) out.data[i * 4 + 3] = Math.round(img.data[i * 4 + 3] * alpha[i] / 255); return out; }
// put a see-through picture on a flat colour
function flatten(img, rgb) { const out = clone(img); const D = out.data; for (let i = 0; i < D.length; i += 4) { const a = D[i + 3] / 255; D[i] = D[i] * a + rgb[0] * (1 - a); D[i + 1] = D[i + 1] * a + rgb[1] * (1 - a); D[i + 2] = D[i + 2] * a + rgb[2] * (1 - a); D[i + 3] = 255; } return out; }

// ───────── finding things
function bbox(img, thr = 10) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.data[(y * img.w + x) * 4 + 3] > thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
function trim(img, pad = 0) { const b = bbox(img); if (!b) return { img: clone(img), box: { x: 0, y: 0, w: img.w, h: img.h } }; return { img: crop(img, b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2), box: { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 } }; }
// centre of mass of the visible pixels
function centroid(img) { let sx = 0, sy = 0, n = 0; for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) { const a = img.data[(y * img.w + x) * 4 + 3]; if (a > 10) { sx += x * a; sy += y * a; n += a; } } return n ? { x: sx / n, y: sy / n } : { x: img.w / 2, y: img.h / 2 }; }

// components(img, { threshold, mergeGap, minShare }) → [{ x, y, w, h, area }] in reading order (rows top to bottom, then left to right)
function components(img, o = {}) {
  const thr = o.threshold ?? 24; const W = img.w, H = img.h, N = W * H, D = img.data;
  // label on a reduced grid for speed (each cell = s×s pixels), then refine boxes at full resolution
  const s = Math.max(1, Math.floor(Math.max(W, H) / 700)); const gw = Math.ceil(W / s), gh = Math.ceil(H / s);
  const m = new Uint8Array(gw * gh); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (D[(y * W + x) * 4 + 3] > thr) m[((y / s) | 0) * gw + ((x / s) | 0)] = 1;
  const lab = new Int32Array(gw * gh).fill(-1); const st = new Int32Array(gw * gh); const boxes = [];
  for (let s0 = 0; s0 < gw * gh; s0++) {
    if (!m[s0] || lab[s0] !== -1) continue; let sp = 0; st[sp++] = s0; lab[s0] = boxes.length; let x0 = gw, y0 = gh, x1 = 0, y1 = 0, area = 0;
    while (sp) { const i = st[--sp]; area++; const x = i % gw, y = (i / gw) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue; const j = yy * gw + xx; if (m[j] && lab[j] === -1) { lab[j] = boxes.length; st[sp++] = j; } } }
    boxes.push({ x: x0 * s, y: y0 * s, w: Math.min(W, (x1 + 1) * s) - x0 * s, h: Math.min(H, (y1 + 1) * s) - y0 * s, area: area * s * s });
  }
  if (!boxes.length) return [];
  const big = Math.max(...boxes.map((b) => b.area)); const minShare = o.minShare ?? 0.35; const gap = o.mergeGap ?? Math.round(Math.hypot(W, H) * 0.02);
  const gapOf = (a, b) => Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
  const join = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, area: a.area + b.area }; };
  let main = boxes.filter((b) => b.area >= big * minShare); const small = boxes.filter((b) => b.area < big * minShare);
  // parts well under the biggest figure's size (an arm drawn apart, a sword, a head over a gap, loose hair) join the nearest
  // figure when close; specks far from everything are dropped. Whole figures (frames, views) are about the same size, so they stay apart.
  small.sort((a, b) => b.area - a.area);
  for (const b of small) { let best = -1, bd = Infinity; main.forEach((mb, i) => { const g = gapOf(mb, b); if (g < bd) { bd = g; best = i; } }); if (best >= 0 && bd <= gap) main[best] = join(main[best], b); }
  // two big parts of one figure stacked with a small gap (head over body) or overlapping boxes
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) {
      const a = main[i], b = main[j]; const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      const overlapBoxes = ox > 0 && oy > 0 && ox * oy > 0.35 * Math.min(a.w * a.h, b.w * b.h);
      const stacked = ox > 0.6 * Math.min(a.w, b.w) && gapOf(a, b) <= gap * 0.6 && Math.min(a.area, b.area) < 0.5 * Math.max(a.area, b.area);
      if (overlapBoxes || stacked) { main[i] = join(a, b); main.splice(j, 1); changed = true; break outer; }
    }
  }
  // tighten at full resolution
  main = main.map((b) => { const t = bbox(crop(img, b.x, b.y, b.w, b.h), thr); return t ? { x: b.x + t.x, y: b.y + t.y, w: t.w, h: t.h, area: b.area } : b; });
  return readingOrder(main);
}
function readingOrder(boxes) {
  const sorted = boxes.slice().sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2)); const rows = [];
  for (const b of sorted) { const r = rows.find((row) => Math.min(row.y1, b.y + b.h) - Math.max(row.y0, b.y) >= 0.5 * Math.min(b.h, row.y1 - row.y0)); if (r) { r.items.push(b); r.y0 = Math.min(r.y0, b.y); r.y1 = Math.max(r.y1, b.y + b.h); } else rows.push({ y0: b.y, y1: b.y + b.h, items: [b] }); }
  rows.sort((a, b) => a.y0 - b.y0); return rows.flatMap((r) => r.items.sort((a, b) => a.x - b.x));
}
// grid(img, { cols, rows, margin, gap }) or { cellW, cellH } → boxes
function grid(img, o = {}) {
  const mx = o.marginX ?? o.margin ?? 0, my = o.marginY ?? o.margin ?? 0, gx = o.gapX ?? o.gap ?? 0, gy = o.gapY ?? o.gap ?? 0;
  let cols = o.cols, rows = o.rows, cw = o.cellW, ch = o.cellH;
  if (cw && ch) { cols = Math.max(1, Math.floor((img.w - 2 * mx + gx) / (cw + gx))); rows = Math.max(1, Math.floor((img.h - 2 * my + gy) / (ch + gy))); }
  cols = Math.max(1, cols || 1); rows = Math.max(1, rows || 1);
  if (!cw) cw = (img.w - 2 * mx - gx * (cols - 1)) / cols; if (!ch) ch = (img.h - 2 * my - gy * (rows - 1)) / rows;
  const out = []; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: Math.round(mx + c * (cw + gx)), y: Math.round(my + r * (ch + gy)), w: Math.round(cw), h: Math.round(ch) });
  return out;
}
// guess a sheet's grid from the figures on it: rows of figures, and the most figures in one row
function guessGrid(img) {
  let im = img; if (transparency(im) < 0.01) { const k = key(im); if (k.uniform > 0.6) im = k.img; }
  const boxes = components(im); if (!boxes.length) return { cols: 1, rows: 1 };
  const rows = []; for (const b of boxes.slice().sort((x, y) => x.y - y.y)) { const r = rows.find((row) => Math.min(row.y1, b.y + b.h) - Math.max(row.y0, b.y) >= 0.5 * Math.min(b.h, row.y1 - row.y0)); if (r) { r.n++; r.y0 = Math.min(r.y0, b.y); r.y1 = Math.max(r.y1, b.y + b.h); } else rows.push({ y0: b.y, y1: b.y + b.h, n: 1 }); }
  return { cols: Math.max(...rows.map((r) => r.n)), rows: rows.length };
}
// normalize(frames, { anchor: 'bottom' | 'center' | 'union' | 'none', pad, cell: [w, h] }) → { frames, w, h }
//   bottom: feet on one line, centred on the body's mass (less jitter than the box centre when arms swing)
//   union:  frames from one clip keep their motion (a jump still rises); all are cut to the box that holds every frame
function normalize(frames, o = {}) {
  const anchor = o.anchor || 'bottom', pad = o.pad ?? 4; if (!frames.length) return { frames: [], w: 0, h: 0 };
  let out, W, H;
  if (anchor === 'union' || anchor === 'none') {
    const fw = frames[0].w, fh = frames[0].h; let x0 = fw, y0 = fh, x1 = -1, y1 = -1;
    for (const f of frames) { const b = bbox(f); if (b) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); } }
    if (anchor === 'none' || x1 < 0) { out = frames.map(clone); W = fw; H = fh; }
    else { W = x1 - x0 + pad * 2; H = y1 - y0 + pad * 2; out = frames.map((f) => crop(f, x0 - pad, y0 - pad, W, H)); }
  } else {
    const parts = frames.map((f) => { const t = trim(f); const c = centroid(t.img); return { img: t.img, cx: c.x, cy: c.y }; });
    const left = Math.max(...parts.map((p) => p.cx)), right = Math.max(...parts.map((p) => p.img.w - p.cx));
    if (anchor === 'center') { const up = Math.max(...parts.map((p) => p.cy)), down = Math.max(...parts.map((p) => p.img.h - p.cy)); W = Math.ceil(Math.max(left, right) * 2) + pad * 2; H = Math.ceil(Math.max(up, down) * 2) + pad * 2; out = parts.map((p) => paste(create(W, H), p.img, W / 2 - p.cx, H / 2 - p.cy)); }
    else { W = Math.ceil(Math.max(left, right) * 2) + pad * 2; H = Math.max(...parts.map((p) => p.img.h)) + pad * 2; out = parts.map((p) => paste(create(W, H), p.img, W / 2 - p.cx, H - pad - p.img.h)); }
  }
  if (o.cell && o.cell[0] && o.cell[1]) { // same scale for every frame, then into the cell (feet at the bottom for 'bottom')
    const [cw, ch] = o.cell; const s = Math.min(cw / W, ch / H); const sw = Math.max(1, Math.round(W * s)), sh = Math.max(1, Math.round(H * s));
    out = out.map((f) => { const r = resize(f, sw, sh, o.pixel ? 'nearest' : 'smooth'); return paste(create(cw, ch), r, (cw - sw) / 2, anchor === 'bottom' ? ch - sh : (ch - sh) / 2); }); W = cw; H = ch;
  }
  return { frames: out, w: W, h: H };
}

// ───────── clips
// small grey thumbnails for comparing frames (alpha-weighted, on a fixed background)
function thumb(f, n = 32) { const r = resize(f, n, n); const t = new Float32Array(n * n); for (let i = 0; i < n * n; i++) { const a = r.data[i * 4 + 3] / 255; t[i] = ((r.data[i * 4] * 0.3 + r.data[i * 4 + 1] * 0.59 + r.data[i * 4 + 2] * 0.11) * a + 128 * (1 - a)) / 255; } return t; }
const tdiff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
// loopEnd(frames, { minLen }) → { end, score }: frames[0..end) is one cycle (end is the frame that looks like frame 0 again)
function loopEnd(frames, o = {}) {
  const n = frames.length; if (n < 4) return { end: n, score: 1 };
  const th = frames.map((f) => thumb(f)); const minLen = Math.max(3, o.minLen ?? Math.round(n * 0.3));
  let best = n, bs = Infinity;
  for (let e = minLen; e < n; e++) { const w = Math.min(3, n - e); let s = 0; for (let k = 0; k < w; k++) s += tdiff(th[k], th[e + k]); s /= w; s *= 1 + 0.15 * (1 - e / n); if (s < bs) { bs = s; best = e; } }
  const base = tdiff(th[0], th[Math.floor(n / 2)]) || 1;
  return { end: bs < base * 0.6 ? best : n, score: bs / base };
}
// pick n frames evenly from [start, end)
function pickEven(frames, n, start = 0, end = frames.length) { const len = Math.max(1, end - start); n = Math.max(1, Math.min(n, len)); const out = []; for (let i = 0; i < n; i++) out.push(frames[start + Math.floor(i * len / n)]); return out; }

// ───────── sheets
// pack(frames, { cols, pad }) → { img, rects } (frames are the same size)
function pack(frames, o = {}) {
  const n = frames.length; const fw = frames[0].w, fh = frames[0].h; const pad = o.pad ?? 0;
  const cols = Math.max(1, Math.min(n, o.cols || (fw * n <= 4096 ? n : Math.ceil(Math.sqrt(n))))); const rows = Math.ceil(n / cols);
  const img = create(cols * fw + (cols + 1) * pad, rows * fh + (rows + 1) * pad); const rects = [];
  frames.forEach((f, i) => { const x = pad + (i % cols) * (fw + pad), y = pad + Math.floor(i / cols) * (fh + pad); paste(img, f, x, y); rects.push({ x, y, w: fw, h: fh }); });
  return { img, rects, cols, rows };
}
// TexturePacker "JSON (Hash)" — read by Phaser, PixiJS, Unity importers and most engines; frameTags like Aseprite's
function sheetJSON({ name, image, rects, size, fps = 12, loop = true, tags }) {
  const frames = {}; const keys = rects.map((r, i) => `${name}_${String(i).padStart(3, '0')}`);
  rects.forEach((r, i) => { frames[keys[i]] = { frame: { x: r.x, y: r.y, w: r.w, h: r.h }, rotated: false, trimmed: false, spriteSourceSize: { x: 0, y: 0, w: r.w, h: r.h }, sourceSize: { w: r.w, h: r.h }, duration: Math.round(1000 / fps) }; });
  return { frames, animations: { [name]: keys }, meta: { app: 'Cel', version: '1', image, format: 'RGBA8888', size: { w: size.w, h: size.h }, scale: '1', frameTags: tags || [{ name, from: 0, to: rects.length - 1, direction: loop ? 'forward' : 'forward' }], fps, loop } };
}
// Godot 4 SpriteFrames (.tres) using regions of the sheet
function godotTres({ name, image, rects, fps = 12, loop = true }) {
  const lines = [`[gd_resource type="SpriteFrames" load_steps=${rects.length + 2} format=3]`, '', `[ext_resource type="Texture2D" path="res://${image}" id="1_sheet"]`, ''];
  rects.forEach((r, i) => lines.push(`[sub_resource type="AtlasTexture" id="AtlasTexture_${i}"]`, 'atlas = ExtResource("1_sheet")', `region = Rect2(${r.x}, ${r.y}, ${r.w}, ${r.h})`, ''));
  const fr = rects.map((r, i) => `{\n"duration": 1.0,\n"texture": SubResource("AtlasTexture_${i}")\n}`).join(', ');
  lines.push('[resource]', `animations = [{\n"frames": [${fr}],\n"loop": ${loop},\n"name": &"${String(name).replace(/[^\w-]/g, '_')}",\n"speed": ${Number(fps).toFixed(1)}\n}]`, '');
  return lines.join('\n');
}
// a contact sheet for looking at many pictures at once (plugin previews)
function contact(imgs, o = {}) {
  const cell = o.cell || 256, gap = o.gap ?? 8, cols = Math.max(1, Math.min(imgs.length, o.cols || Math.ceil(Math.sqrt(imgs.length)))); const rows = Math.ceil(imgs.length / cols);
  const bg = o.bg || [40, 38, 48]; const out = create(cols * cell + (cols + 1) * gap, rows * cell + (rows + 1) * gap, [...bg, 255]);
  const check = [[60, 58, 70], [48, 46, 56]];
  imgs.forEach((im, i) => {
    const x = gap + (i % cols) * (cell + gap), y = gap + Math.floor(i / cols) * (cell + gap);
    if (o.checker !== false) for (let yy = 0; yy < cell; yy++) for (let xx = 0; xx < cell; xx++) { const c = check[((xx >> 4) + (yy >> 4)) & 1]; const p = ((y + yy) * out.w + x + xx) * 4; out.data[p] = c[0]; out.data[p + 1] = c[1]; out.data[p + 2] = c[2]; }
    const r = fit(im, cell, cell); paste(out, r, x + (cell - r.w) / 2, y + (cell - r.h) / 2);
  });
  return out;
}
// put a figure on a flat square canvas for a video model: the figure fills `fill` of the height, feet at `feet`
function stage(img, o = {}) {
  const W = o.w || 1024, H = o.h || 1024, bg = o.bg || [0, 255, 0]; const t = trim(img).img;
  const s = Math.min((H * (o.fill ?? 0.62)) / t.h, (W * 0.8) / t.w); const r = resize(t, t.w * s, t.h * s);
  const out = create(W, H, [...bg, 255]); paste(out, r, (W - r.w) / 2, H * (o.feet ?? 0.86) - r.h); return out;
}
const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); return m ? [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)] : null; };

module.exports = { create, clone, crop, paste, resize, fit, transparency, borderColor, key, dropSpecks, applyAlpha, flatten, bbox, trim, centroid, components, readingOrder, grid, guessGrid, normalize, thumb, loopEnd, pickEven, pack, sheetJSON, godotTres, contact, stage, hex, isGreenish };
