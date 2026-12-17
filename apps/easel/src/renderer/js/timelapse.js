// Easel — timelapse: replays every operation the drawing went through (strokes drawn as they were made) into a
// WebM video. Uses the same engine as the studio, on a separate copy of the document.
'use strict';

const Timelapse = (() => {
  async function loadLog() {
    await flushSave(); const r = await call('drawings:load', S.doc.id); return r.log || [];
  }
  function imgFrom(url) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; }); }

  // apply op to the replay doc. strokes can be drawn partially (upto) for the animation.
  async function apply(R, op) {
    if (op.t === 'layers') {
      if (op.w && (op.w !== R.w || op.h !== R.h)) { R.w = op.w; R.h = op.h; for (const L of R.layers) { const c = Core.canvas(R.w, R.h); c.getContext('2d').drawImage(L.canvas, 0, 0); L.canvas = c; } }
      if ('bg' in op) R.background = op.bg;
      const by = new Map(R.layers.map((l) => [l.id, l]));
      R.layers = op.meta.map((m) => { const L = by.get(m.id) || { ...m, canvas: Core.canvas(R.w, R.h), strokes: m.kind === 'ink' ? [] : undefined }; Object.assign(L, { name: m.name, visible: m.visible, opacity: m.opacity, blend: m.blend, clip: m.clip, image: m.image, trace: m.trace }); if (L.kind === 'image') Core.redrawLayer(R, L, refImage); return L; });
    }
    const L = op.l && R.layers.find((x) => x.id === op.l); if (op.l && !L) return;
    if (op.t === 'stroke') { if (L.kind === 'ink') L.strokes.push(op.s); Core.applyStroke(L.canvas, op.s); }
    if (op.t === 'ink') { L.strokes = Core.cloneStrokes(op.strokes); Core.redrawLayer(R, L); }
    if (op.t === 'clear') L.canvas.getContext('2d').clearRect(0, 0, R.w, R.h);
    if (op.t === 'px') { const im = await imgFrom(op.url); const g = L.canvas.getContext('2d'); g.clearRect(0, 0, R.w, R.h); g.drawImage(im, 0, 0); }
    if (op.t === 'fill') { try { Core.fill(R, L, op.a); } catch {} }
    if (op.t === 'poly') Core.fillPolygon(L, op.f, R);
  }

  async function make({ seconds = 15, max = 1080, onProgress = () => {} } = {}) {
    const log = await loadLog(); if (!log.length) throw new Error('Nothing to replay yet. Draw something first.');
    const first = log.find((o) => o.t === 'layers'); const R = { w: (first && first.w) || S.doc.w, h: (first && first.h) || S.doc.h, background: first ? first.bg : S.doc.background, layers: [] };
    const k = Math.min(1, max / Math.max(S.doc.w, S.doc.h)); const W = Math.round(S.doc.w * k / 2) * 2, H = Math.round(S.doc.h * k / 2) * 2;
    const out = Core.canvas(W, H); const og = out.getContext('2d');
    const fps = 30; const frames = Math.max(30, Math.round(seconds * fps)); const hold = Math.round(fps * 1.2);
    // spread operations over the frames by how much drawing each one is (long strokes get more frames)
    const weight = log.map((o) => (o.t === 'stroke' ? Math.min(24, 1 + (o.s.points || []).length / 30) : o.t === 'fill' || o.t === 'poly' ? 1.5 : 0.15));
    const total = weight.reduce((a, b) => a + b, 0); const perFrame = total / Math.max(1, frames - hold);
    const stream = out.captureStream(0); const track = stream.getVideoTracks()[0];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }); const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => (rec.onstop = r)); rec.start();
    S.replaying = true;
    try {
      let i = 0, budget = 0, partial = null; const frameMs = 1000 / fps; let t0 = performance.now();
      for (let f = 0; f < frames; f++) {
        budget += perFrame;
        while (i < log.length && budget > 0) {
          const op = log[i], wgt = weight[i];
          if (op.t === 'stroke' && wgt > 1.5) { const have = partial ? partial.done : 0; const take = Math.min(wgt - have, budget); budget -= take; const now = have + take; if (now >= wgt - 1e-6) { await apply(R, op); partial = null; i++; } else { partial = { op, done: now, upto: now / wgt }; break; } }
          else { await apply(R, op); budget -= wgt; i++; }
        }
        const wet = partial ? { layer: partial.op.l, apply: (c) => Core.applyStroke(c, partial.op.s, partial.upto) } : null;
        if (R.layers.length) Core.composite(R, out, { skipTrace: true, wet, background: R.background || '#ffffff' }); else { og.fillStyle = R.background || '#fff'; og.fillRect(0, 0, W, H); }
        track.requestFrame(); onProgress(f / frames);
        const wait = t0 + (f + 1) * frameMs - performance.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
      while (i < log.length) await apply(R, log[i++]);
      Core.composite(R, out, { skipTrace: true, background: R.background || '#ffffff' }); track.requestFrame();
      await new Promise((r) => setTimeout(r, 300));
    } finally { S.replaying = false; rec.stop(); }
    await done; const blob = new Blob(chunks, { type: 'video/webm' }); return new Uint8Array(await blob.arrayBuffer());
  }

  function sheetUI() {
    const sh = sheet(`<div class="sh"><h2>Timelapse video</h2></div><div class="sb"><p class="hint" style="margin:0">Replays the drawing being made, stroke by stroke, as a WebM video.</p>
      <label class="field"><span>Length</span><select id="tlS"><option value="8">8 seconds</option><option value="15" selected>15 seconds</option><option value="30">30 seconds</option><option value="60">1 minute</option></select></label>
      <div class="progress" id="tlP" hidden><i></i></div></div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="tlGo">Make video</button></div>`);
    sh.querySelector('#tlGo').onclick = async () => {
      const b = sh.querySelector('#tlGo'); b.disabled = true; sh.querySelector('#tlP').hidden = false;
      try { const bytes = await make({ seconds: +sh.querySelector('#tlS').value, onProgress: (p) => (sh.querySelector('#tlP i').style.width = Math.round(p * 100) + '%') }); const f = await call('export:write', { data: bytes, base: S.doc.name + ' timelapse', ext: 'webm' }); sh.close(); toast('Timelapse saved', f.replace(S.info.home, '~')); call('shell:reveal', f); }
      catch (e) { toast('Couldn’t make the video', e.message, 'bad'); b.disabled = false; }
    };
  }
  return { make, sheetUI, apply };
})();
