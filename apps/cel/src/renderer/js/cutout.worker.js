// Cel — the on-device cut-out, off the UI thread. IS-Net anime / IS-Net / ORMBG through onnxruntime-web (GPU via WebGPU when
// it can, else every CPU core), then the matte is snapped to the picture's real edges with a guided filter (as in RO2).
import * as ort from '../vendor/ort/ort.webgpu.bundle.min.mjs';
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1)) : 1;
ort.env.logLevel = 'error';
const MEAN = { 'isnet-anime': [0.485, 0.456, 0.406], isnet: [0.485, 0.456, 0.406], ormbg: [0, 0, 0] };
const sessions = new Map(); let gpuOk = null; let curId = 0;
const progress = (msg, p) => postMessage({ id: curId, progress: { msg, progress: p } });
async function hasGpu() { if (gpuOk !== null) return gpuOk; try { gpuOk = !!navigator.gpu && !!(await navigator.gpu.requestAdapter()); } catch { gpuOk = false; } return gpuOk; }
async function session(model, cpu) {
  const key = model + (cpu ? ':cpu' : ''); if (sessions.has(key)) return sessions.get(key);
  const url = new URL(`../../@models/${model}/model.onnx`, import.meta.url).href; const gpu = !cpu && (await hasGpu());
  progress(`Loading the cut-out model${gpu ? ' on the GPU' : ''}…`, 0.1);
  let s; try { if (!gpu) throw new Error('cpu'); s = { s: await ort.InferenceSession.create(url, { executionProviders: ['webgpu', 'wasm'], graphOptimizationLevel: 'all' }), gpu: true }; }
  catch { s = { s: await ort.InferenceSession.create(url, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }), gpu: false }; }
  sessions.set(key, s); return s;
}
function resizeRGBA(img, w, h) { const c0 = new OffscreenCanvas(img.w, img.h); c0.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0); const c1 = new OffscreenCanvas(w, h); const x = c1.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c0, 0, 0, w, h); return x.getImageData(0, 0, w, h).data; }
function resizeGray(src, sw, sh, w, h) { const c0 = new OffscreenCanvas(sw, sh); const id = new ImageData(sw, sh); for (let i = 0; i < sw * sh; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = src[i]; id.data[i * 4 + 3] = 255; } c0.getContext('2d').putImageData(id, 0, 0); const c1 = new OffscreenCanvas(w, h); const x = c1.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c0, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; const out = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) out[i] = d[i * 4]; return out; }
function boxMean(src, w, h, r) { const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let acc = 0; const row = y * w; for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[row + x] = acc / (2 * r + 1); acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { out[y * w + x] = acc / (2 * r + 1); acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  return out; }
function guided(rgba, alpha, w, h, r, eps) { const n = w * h; const I = new Float32Array(n), p = new Float32Array(n);
  for (let i = 0; i < n; i++) { I[i] = (rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114) / 255; p[i] = alpha[i] / 255; }
  const mI = boxMean(I, w, h, r), mp = boxMean(p, w, h, r); const Ip = new Float32Array(n), II = new Float32Array(n); for (let i = 0; i < n; i++) { Ip[i] = I[i] * p[i]; II[i] = I[i] * I[i]; }
  const mIp = boxMean(Ip, w, h, r), mII = boxMean(II, w, h, r); const a = Ip, b = II; for (let i = 0; i < n; i++) { const cov = mIp[i] - mI[i] * mp[i], v = mII[i] - mI[i] * mI[i]; a[i] = cov / (v + eps); b[i] = mp[i] - a[i] * mI[i]; }
  const ma = boxMean(a, w, h, r), mb = boxMean(b, w, h, r); const out = new Uint8Array(n); for (let i = 0; i < n; i++) { const q = ma[i] * I[i] + mb[i]; const o = alpha[i] / 255; const v = o > 0.97 || o < 0.03 ? o * 0.6 + q * 0.4 : q; out[i] = Math.max(0, Math.min(255, Math.round(v * 255))); } return out; }
async function cutout({ img, model }) {
  const S = 1024, n = S * S; const mean = MEAN[model] || [0, 0, 0]; const small = resizeRGBA(img, S, S);
  const x = new Float32Array(3 * n); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = small[i * 4 + c] / 255 - mean[c];
  let ses = await session(model); progress('Finding the figure…', 0.4); let out;
  try { out = await ses.s.run({ [ses.s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) }); } catch (e) { if (!ses.gpu) throw e; ses = await session(model, true); out = await ses.s.run({ [ses.s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, S, S]) }); }
  const t = out[ses.s.outputNames[0]].data; let mn = Infinity, mx = -Infinity; for (let i = 0; i < n; i++) { if (t[i] < mn) mn = t[i]; if (t[i] > mx) mx = t[i]; }
  const a8 = new Uint8Array(n); const k = 255 / Math.max(1e-6, mx - mn); for (let i = 0; i < n; i++) a8[i] = Math.round((t[i] - mn) * k);
  progress('Refining the edges…', 0.8); let alpha = resizeGray(a8, S, S, img.w, img.h);
  if (img.w * img.h <= 24e6) alpha = guided(img.data, alpha, img.w, img.h, Math.max(2, Math.round(Math.max(img.w, img.h) / 700)), 1e-4);
  return alpha;
}
self.onmessage = async (e) => { const { id, model, img } = e.data; curId = id; try { const a = await cutout({ img, model }); postMessage({ id, result: a }, [a.buffer]); } catch (err) { postMessage({ id, error: String(err && err.message || err) }); } };
