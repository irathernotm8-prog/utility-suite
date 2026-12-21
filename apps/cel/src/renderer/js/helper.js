// Cel — work the main process hands to the window: decoding any picture format, reading frames from video and GIFs,
// and the on-device AI cut-out (in a worker: onnxruntime-web, WebGPU when it can, else every CPU core).
'use strict';
const Helper = (() => {
  async function decode({ bytes, mime }) {
    const bmp = await createImageBitmap(new Blob([bytes], { type: mime || 'image/png' }));
    const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, bmp.width, bmp.height);
    return { w: d.width, h: d.height, data: d.data };
  }
  // frames({ bytes, mime, opts: { fps, maxFrames, maxSize, start, end } }) → { frames: [{w,h,data}], fps, duration, w, h }
  async function frames({ bytes, mime, opts = {} }) {
    const fps = opts.fps || 24, maxFrames = opts.maxFrames || 240, maxSize = opts.maxSize || 768;
    const fit = (w, h) => { const s = Math.min(1, maxSize / Math.max(w, h)); return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))]; };
    if (/gif|webp|apng/.test(mime) && typeof ImageDecoder !== 'undefined') {
      const dec = new ImageDecoder({ data: bytes, type: mime }); await dec.tracks.ready; const n = Math.min(maxFrames, dec.tracks.selectedTrack.frameCount); const out = []; let dur = 0;
      for (let i = 0; i < n; i++) { const { image } = await dec.decode({ frameIndex: i }); const [w, h] = fit(image.displayWidth, image.displayHeight); const c = new OffscreenCanvas(w, h); const x = c.getContext('2d'); x.drawImage(image, 0, 0, w, h); out.push({ w, h, data: x.getImageData(0, 0, w, h).data }); dur += (image.duration || 100000) / 1e6; image.close(); }
      return { frames: out, fps: n ? Math.round(n / Math.max(0.01, dur)) || 10 : 10, duration: dur };
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: mime || 'video/mp4' })); const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = url;
    try {
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('This video can’t be read here (codec?). MP4 (H.264) and WebM work.')); });
      if (!isFinite(v.duration)) { v.currentTime = 1e7; await new Promise((r) => (v.onseeked = r)); v.currentTime = 0; await new Promise((r) => (v.onseeked = r)); }
      const [w, h] = fit(v.videoWidth, v.videoHeight); const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
      const t0 = Math.max(0, opts.start || 0), t1 = Math.min(v.duration, opts.end || v.duration);
      const n = Math.max(1, Math.min(maxFrames, Math.floor((t1 - t0) * fps))); const out = [];
      for (let i = 0; i < n; i++) { v.currentTime = Math.min(v.duration - 0.001, t0 + (i + 0.5) / fps); await new Promise((r) => (v.onseeked = r)); x.drawImage(v, 0, 0, w, h); out.push({ w, h, data: x.getImageData(0, 0, w, h).data }); }
      return { frames: out, fps, duration: v.duration, w: v.videoWidth, h: v.videoHeight };
    } finally { URL.revokeObjectURL(url); }
  }
  let worker = null, seq = 0; const waits = new Map();
  function cutout({ img, model }, progress) {
    if (!worker) { worker = new Worker('js/cutout.worker.js', { type: 'module' }); worker.onmessage = (e) => { const { id, result, error, progress: p } = e.data; const w = waits.get(id); if (!w) return; if (p) { w.progress(p); return; } waits.delete(id); error ? w.rej(new Error(error)) : w.res(result); }; worker.onerror = (e) => { for (const w of waits.values()) w.rej(new Error(e.message || 'The cut-out stopped unexpectedly')); waits.clear(); worker = null; }; }
    return new Promise((res, rej) => { const id = ++seq; waits.set(id, { res, rej, progress }); worker.postMessage({ id, model, img }, [img.data.buffer]); });
  }
  E.on('helper:call', async ({ id, op, args }) => {
    try {
      let data;
      if (op === 'decode') data = await decode(args);
      else if (op === 'frames') data = await frames(args);
      else if (op === 'cutout') data = await cutout(args, (p) => window.cel.helperProgress(id, p));
      else throw new Error('Unknown helper ' + op);
      window.cel.helperReply({ id, ok: true, data });
    } catch (e) { window.cel.helperReply({ id, ok: false, error: e.message || String(e) }); }
  });
  return { decode, frames, cutout };
})();
