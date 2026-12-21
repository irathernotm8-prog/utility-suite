// Cel — the free local model: the Stable Diffusion that Kiln (or any Forge / A1111 / ComfyUI with its API on) is running
// on this computer. Nothing leaves the computer and nothing is charged. Same approach as Dither's engine.js.
'use strict';
const PORTS = [7860, 7861, 8188, 8000, 7862, 9090];
let custom = '';
let fetchImpl = (...a) => { try { const { net } = require('electron'); if (net && net.fetch) return net.fetch(...a); } catch {} return fetch(...a); };

async function get(url, { timeout = 2500, method = 'GET', body } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try { const r = await fetchImpl(url, { method, signal: ctl.signal, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); const txt = await r.text(); let v = null; try { v = JSON.parse(txt); } catch {} if (!r.ok) throw new Error(v && (v.detail || v.error) ? JSON.stringify(v.detail || v.error).slice(0, 300) : `${r.status} ${txt.slice(0, 200)}`); return v ?? txt; }
  finally { clearTimeout(t); }
}
async function probe(base) {
  base = base.replace(/\/$/, '');
  try { const m = await get(base + '/sdapi/v1/sd-models'); if (Array.isArray(m)) return { kind: 'a1111', url: base, name: 'Forge / A1111' }; } catch {}
  try { const s = await get(base + '/system_stats'); if (s && (s.system || s.devices)) return { kind: 'comfy', url: base, name: 'ComfyUI' }; } catch {}
  return null;
}
async function detect() { for (const b of [custom, ...PORTS.map((p) => `http://127.0.0.1:${p}`)].filter(Boolean)) { const r = await probe(b); if (r) return r; } return null; }
const isXL = (n) => /xl|pony|illustrious|noob|juggernaut|realvis|animagine/i.test(n);
async function status() {
  const e = await detect(); if (!e) return { engine: null };
  try {
    if (e.kind === 'a1111') { const m = await get(e.url + '/sdapi/v1/sd-models', { timeout: 6000 }); const ck = (m || []).map((x) => x.title || x.model_name); return { engine: { ...e, checkpoints: ck, xl: ck.filter(isXL) } }; }
    const info = await get(e.url + '/object_info/CheckpointLoaderSimple', { timeout: 6000 }); const ck = info.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] || []; return { engine: { ...e, checkpoints: ck, xl: ck.filter(isXL) } };
  } catch (err) { return { engine: { ...e, error: err.message, checkpoints: [], xl: [] } }; }
}
const NEG = 'blurry, lowres, jpeg artifacts, watermark, signature, text, extra limbs, deformed, cropped';
// generate({ prompt, negative, width, height, seed, steps, cfg, checkpoint, init (PNG Buffer), denoise }) → { png, seed, engine }
async function generate(o, onProgress = () => {}) {
  const { engine: e } = await status();
  if (!e) throw new Error('No local image engine is running. Start Forge, A1111 or ComfyUI in Kiln (with its API on), then try again.');
  const ckpt = o.checkpoint || e.xl[0] || e.checkpoints[0]; if (!ckpt) throw new Error(`${e.name} has no checkpoints. Add one in Kiln › Models.`);
  const seed = o.seed >= 0 ? Math.floor(o.seed) : Math.floor(Math.random() * 2 ** 31); const W = o.width || 1024, H = o.height || 1024, steps = o.steps || 28, cfg = o.cfg || 6;
  const negative = [NEG, o.negative].filter(Boolean).join(', ');
  onProgress({ msg: `Generating with ${e.name} (${String(ckpt).split(/[\\/]/).pop()})…`, progress: 0.05 });
  if (e.kind === 'a1111') {
    const body = { prompt: o.prompt, negative_prompt: negative, steps, cfg_scale: cfg, width: W, height: H, seed, sampler_name: 'DPM++ 2M', override_settings: { sd_model_checkpoint: ckpt }, override_settings_restore_afterwards: true, batch_size: 1, n_iter: 1 };
    if (o.init) { body.init_images = [o.init.toString('base64')]; body.denoising_strength = o.denoise ?? 0.6; }
    const poll = setInterval(async () => { try { const p = await get(e.url + '/sdapi/v1/progress?skip_current_image=true', { timeout: 2000 }); onProgress({ progress: 0.05 + 0.9 * (p.progress || 0) }); } catch {} }, 1200);
    try { const r = await get(e.url + (o.init ? '/sdapi/v1/img2img' : '/sdapi/v1/txt2img'), { method: 'POST', body, timeout: 900000 }); return { png: Buffer.from(r.images[0], 'base64'), seed, engine: e.name, checkpoint: ckpt }; }
    finally { clearInterval(poll); }
  }
  const g = {}; let n = 1; const add = (class_type, inputs) => { const k = String(n++); g[k] = { class_type, inputs }; return k; };
  const ck = add('CheckpointLoaderSimple', { ckpt_name: ckpt });
  const pos = add('CLIPTextEncode', { text: o.prompt, clip: [ck, 1] }), neg = add('CLIPTextEncode', { text: negative, clip: [ck, 1] });
  const lat = add('EmptyLatentImage', { width: W, height: H, batch_size: 1 });
  const ks = add('KSampler', { model: [ck, 0], positive: [pos, 0], negative: [neg, 0], latent_image: [lat, 0], seed, steps, cfg, sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: 1 });
  const dec = add('VAEDecode', { samples: [ks, 0], vae: [ck, 2] }); add('SaveImage', { images: [dec, 0], filename_prefix: 'Cel/cel' });
  const q = await get(e.url + '/prompt', { method: 'POST', body: { prompt: g, client_id: 'cel' }, timeout: 15000 });
  if (q.node_errors && Object.keys(q.node_errors).length) throw new Error('ComfyUI rejected the workflow: ' + JSON.stringify(q.node_errors).slice(0, 300));
  for (let i = 0; i < 900; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    const h = (await get(e.url + '/history/' + q.prompt_id, { timeout: 4000 }).catch(() => ({})))[q.prompt_id];
    if (h?.status?.status_str === 'error') throw new Error('ComfyUI hit an error. See its console in Kiln.');
    const img = Object.values(h?.outputs || {}).flatMap((x) => x.images || [])[0];
    if (img) { const r = await fetchImpl(`${e.url}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder || '')}&type=${img.type || 'output'}`); return { png: Buffer.from(await r.arrayBuffer()), seed, engine: e.name, checkpoint: ckpt }; }
    onProgress({ progress: Math.min(0.95, 0.05 + i / 80) });
  }
  throw new Error('ComfyUI took too long');
}
module.exports = { status, detect, generate, setCustom: (u) => { custom = String(u || '').trim(); }, setFetch: (f) => { fetchImpl = f; } };
