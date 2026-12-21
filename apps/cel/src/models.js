// Cel — the models it knows by name, and aspect-ratio helpers. Every model runs on fal.ai with your own key (one balance for
// all of them), except "Kiln (local)", which uses the Stable Diffusion that Kiln runs on this computer (free).
// Any other fal.ai model can be added by its endpoint id (Generate › Model › Any fal.ai model…); its settings are read from
// its own schema, so new models work without an update. Endpoint ids change when providers ship new versions: if one stops
// working, Generate says so, and you can swap it in Settings › Models.
'use strict';

// kind: 'image' (text → picture, with an edit endpoint for reference pictures) | 'video' (picture → clip) | 'cutout'
const MODELS = [
  { id: 'nano-banana-3', label: 'Nano Banana 3', by: 'Google', kind: 'image', t2i: 'google/nano-banana-3', edit: 'google/nano-banana-3/edit', note: 'Best all-rounder; keeps characters consistent from references; see-through backgrounds; wide strips up to 8:1', tags: ['consistent', 'transparent'] },
  { id: 'nano-banana-pro', label: 'Nano Banana Pro', by: 'Google', kind: 'image', t2i: 'fal-ai/nano-banana-pro', edit: 'fal-ai/nano-banana-pro/edit', note: 'The previous Nano Banana; strong at turnarounds and sheets' },
  { id: 'gpt-image-2.6', label: 'GPT Image 2.6', by: 'OpenAI', kind: 'image', t2i: 'openai/gpt-image-2.6/flare/text-to-image', edit: 'openai/gpt-image-2.6/flare/edit', note: 'Follows long, exact prompts; see-through backgrounds', tags: ['transparent'] },
  { id: 'gpt-image-2', label: 'GPT Image 2', by: 'OpenAI', kind: 'image', t2i: 'openai/gpt-image-2', edit: 'openai/gpt-image-2/edit' },
  { id: 'seedream-5.5', label: 'Seedream 5.5', by: 'ByteDance', kind: 'image', t2i: 'bytedance/seedream/v5.5/text-to-image', edit: 'bytedance/seedream/v5.5/edit', note: 'Crisp illustration, up to 6 at once; see-through backgrounds', tags: ['transparent'] },
  { id: 'flux-2-pro', label: 'FLUX 2 Pro', by: 'Black Forest Labs', kind: 'image', t2i: 'fal-ai/flux-2-pro', edit: 'fal-ai/flux-2-pro/edit', note: 'Any exact size' },
  { id: 'flux-2-flash', label: 'FLUX 2 Flash', by: 'Black Forest Labs', kind: 'image', t2i: 'fal-ai/flux-2/flash', edit: 'fal-ai/flux-2/flash/edit', note: 'Fast and cheap for drafts' },
  { id: 'kontext-pro', label: 'FLUX Kontext Pro', by: 'Black Forest Labs', kind: 'image', t2i: 'fal-ai/flux-pro/kontext/text-to-image', edit: 'fal-ai/flux-pro/kontext', note: 'Precise edits of one picture' },
  { id: 'qwen-image-3-edit', label: 'Qwen Image 3 Edit', by: 'Alibaba', kind: 'image', t2i: null, edit: 'alibaba/qwen-image-3/edit', note: 'Edits only (needs a reference picture)' },
  { id: 'local', label: 'Kiln (local)', by: 'This computer', kind: 'image', local: true, note: 'Free: the Stable Diffusion Kiln runs (Forge, A1111 or ComfyUI with its API on)' },

  { id: 'kling-4', label: 'Kling 4.0', by: 'Kuaishou', kind: 'video', i2v: 'kling/v4/image-to-video', note: 'Smooth, stable motion; start + end frame for loops', tags: ['loop'] },
  { id: 'kling-4-flash', label: 'Kling 4.0 Flash', by: 'Kuaishou', kind: 'video', i2v: 'kling/v4/flash/image-to-video', note: 'Faster and cheaper Kling', tags: ['loop'] },
  { id: 'seedance-2.6-flash', label: 'Seedance 2.6 Flash', by: 'ByteDance', kind: 'video', i2v: 'bytedance/seedance-2.6/flash/image-to-video', note: 'Quick; start + end frame for loops', tags: ['loop'] },
  { id: 'seedance-2.6', label: 'Seedance 2.6', by: 'ByteDance', kind: 'video', i2v: 'bytedance/seedance-2.6/image-to-video', note: 'Detailed action', tags: ['loop'] },
  { id: 'wan-3', label: 'Wan 3.0', by: 'Alibaba', kind: 'video', i2v: 'alibaba/wan-3.0/image-to-video', note: 'Good value; start + end frame', tags: ['loop'] },
  { id: 'hailuo-2.3-fast', label: 'Hailuo 2.3 Fast', by: 'MiniMax', kind: 'video', i2v: 'fal-ai/minimax/hailuo-2.3-fast/standard/image-to-video', note: 'Cheap, 6 s clips' },

  { id: 'birefnet', label: 'BiRefNet v2 (cloud)', by: 'fal.ai', kind: 'cutout', endpoint: 'fal-ai/birefnet/v2', note: 'Cloud background remover for hard pictures' },
];
const byId = (id) => MODELS.find((m) => m.id === id) || null;
// a model from its id, or any fal.ai endpoint written as "fal:<endpoint id>"
function resolve(id, kind, custom = []) {
  if (!id) return null;
  const m = byId(id) || custom.find((c) => c.id === id); if (m) return m;
  const ep = String(id).replace(/^fal:/, '');
  if (/^[\w.-]+\/[\w./-]+$/.test(ep)) return kind === 'video' ? { id: 'fal:' + ep, label: ep, by: 'fal.ai', kind: 'video', i2v: ep, custom: true } : { id: 'fal:' + ep, label: ep, by: 'fal.ai', kind: 'image', t2i: ep, edit: ep, custom: true };
  return null;
}

// ───────── aspect ratios
const ASPECTS = ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '5:4', '4:5', '21:9', '2:1', '1:2', '3:1', '4:1', '1:4', '8:1'];
const ratio = (a) => { if (typeof a === 'number') return a; const m = /^(\d+(?:\.\d+)?)\s*[:x×/]\s*(\d+(?:\.\d+)?)$/.exec(String(a || '').trim()); return m ? +m[1] / +m[2] : 1; };
function nearestAspect(options, want) {
  const r = ratio(want); let best = null, bd = Infinity;
  for (const o of options) { if (!/^\d/.test(String(o))) continue; const d = Math.abs(Math.log(ratio(o) / r)); if (d < bd) { bd = d; best = o; } }
  return { value: best, off: bd };
}
// pixel size for a ratio at about `mp` megapixels, multiples of `step`
function sizeFor(want, mp = 1.05, step = 16, max = 4096) {
  const r = ratio(want); let w = Math.sqrt(mp * 1e6 * r), h = w / r;
  const s = Math.min(1, max / Math.max(w, h)); w *= s; h *= s;
  return { width: Math.max(step, Math.round(w / step) * step), height: Math.max(step, Math.round(h / step) * step) };
}
const NAMED_SIZES = { square_hd: '1:1', square: '1:1', portrait_4_3: '3:4', portrait_16_9: '9:16', landscape_4_3: '4:3', landscape_16_9: '16:9' };

module.exports = { MODELS, byId, resolve, ASPECTS, ratio, nearestAspect, sizeFor, NAMED_SIZES };
