// Cel — the model hub: fal.ai with your own key. One balance pays for every model.
//   schema(endpoint)   reads the model's own input schema (cached a week), so any fal.ai model works without an update
//   buildInput(...)    turns Cel's request (prompt, pictures, aspect ratio, count, see-through…) into that model's fields
//   run(...)           fal's queue: submit, follow, fetch the result (Stop cancels it)
//   price / balance    what a model costs per unit, and the credits left on the account (Top up opens fal's billing page)
'use strict';
const fs = require('fs');
const path = require('path');
const M = require('./models');

const BASE = {
  queue: process.env.CEL_FAL_QUEUE || 'https://queue.fal.run',
  api: process.env.CEL_FAL_API || 'https://api.fal.ai/v1',
  schema: process.env.CEL_FAL_SCHEMA || 'https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=',
  billing: 'https://fal.ai/dashboard/billing', keys: 'https://fal.ai/dashboard/keys', models: 'https://fal.ai/models',
};
let fetchImpl = (...a) => { try { const { net } = require('electron'); if (net && net.fetch) return net.fetch(...a); } catch {} return fetch(...a); };
const setFetch = (f) => { fetchImpl = f; };

async function j(url, { method = 'GET', body, headers = {}, timeout = 30000, signal } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout); const onAbort = () => ctl.abort(); if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    const r = await fetchImpl(url, { method, signal: ctl.signal, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const txt = await r.text(); let v = null; try { v = JSON.parse(txt); } catch {}
    if (!r.ok) { const e = new Error(falError(r.status, v, txt)); e.status = r.status; e.body = v; throw e; }
    return v ?? txt;
  } catch (e) { if (e.name === 'AbortError') throw new Error(signal && signal.aborted ? 'Stopped' : 'fal.ai didn’t answer in time'); throw e; }
  finally { clearTimeout(t); if (signal) signal.removeEventListener('abort', onAbort); }
}
function falError(status, v, txt) {
  const d = v && (v.detail ?? v.error ?? v.message);
  let msg = typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => `${(x.loc || []).filter((p) => p !== 'body').join('.')}: ${x.msg || x.message || JSON.stringify(x)}`).join('; ') : d && d.message ? d.message : d ? JSON.stringify(d).slice(0, 400) : String(txt || '').slice(0, 300);
  if (status === 401) msg = 'fal.ai didn’t accept the key. Check it in Settings › fal.ai.';
  else if (status === 403 && /balance|credit|locked|exhausted/i.test(msg)) msg = 'Your fal.ai balance is too low. Top up in Settings › fal.ai, then try again.';
  else if (status === 404) msg = 'fal.ai doesn’t have this model (it may have been renamed). Pick another model or search for the new one.';
  else if (status === 429) msg = 'fal.ai is limiting requests right now. Wait a moment and try again.';
  return `${msg || 'fal.ai error'}${status && status !== 401 ? ` (${status})` : ''}`;
}

class Hub {
  constructor({ cacheDir, getKey }) { this.cacheDir = cacheDir; this.getKey = getKey; this.mem = new Map(); fs.mkdirSync(cacheDir, { recursive: true }); }
  auth() { const k = this.getKey(); if (!k) throw new Error('Add your fal.ai key first (Settings › fal.ai). One key covers every model.'); return { Authorization: `Key ${k}` }; }
  cacheFile(kind, id) { return path.join(this.cacheDir, `${kind}-${String(id).replace(/[^\w.-]+/g, '_')}.json`); }
  cached(kind, id, maxAge) { const m = this.mem.get(kind + id); if (m && Date.now() - m.t < maxAge) return m.v; try { const c = JSON.parse(fs.readFileSync(this.cacheFile(kind, id), 'utf8')); if (Date.now() - c.t < maxAge) { this.mem.set(kind + id, c); return c.v; } } catch {} return undefined; }
  store(kind, id, v) { const c = { t: Date.now(), v }; this.mem.set(kind + id, c); try { fs.writeFileSync(this.cacheFile(kind, id), JSON.stringify(c)); } catch {} return v; }

  // ───────── the model's input fields, from its OpenAPI schema
  async schema(endpoint, { fresh } = {}) {
    if (!fresh) { const c = this.cached('schema', endpoint, 7 * 864e5); if (c) return c; }
    let o; try { o = await j(BASE.schema + encodeURIComponent(endpoint), { timeout: 20000 }); } catch (e) { const stale = this.cached('schema', endpoint, Infinity); if (stale) return stale; if (e.status === 404 || e.status === 400) throw new Error(`fal.ai has no model "${endpoint}". Check the id on fal.ai/models.`); throw e; }
    return this.store('schema', endpoint, parseSchema(o, endpoint));
  }
  // ───────── prices: { endpoint: { unit_price, unit, currency } }
  async prices(endpoints) {
    const out = {}; const need = [];
    for (const e of endpoints.filter(Boolean)) { const c = this.cached('price', e, 864e5); if (c !== undefined) out[e] = c; else need.push(e); }
    if (need.length && this.getKey()) {
      for (let i = 0; i < need.length; i += 40) {
        const part = need.slice(i, i + 40);
        try { const r = await j(`${BASE.api}/models/pricing?${part.map((e) => 'endpoint_id=' + encodeURIComponent(e)).join('&')}`, { headers: this.auth(), timeout: 15000 }); for (const p of r.prices || []) out[p.endpoint_id] = this.store('price', p.endpoint_id, { unit_price: p.unit_price, unit: p.unit, currency: p.currency || 'USD' }); for (const e of part) if (!(e in out)) out[e] = this.store('price', e, null); } catch {}
      }
    }
    return out;
  }
  // rough cost of one request (the bill comes from fal; this is for the budget and the job list)
  estimate(price, { count = 1, width, height, seconds = 5, resolution } = {}) {
    if (!price || !(price.unit_price >= 0)) return null; const u = String(price.unit || '').toLowerCase(); const p = price.unit_price;
    if (/megapixel/.test(u)) return p * count * Math.max(1, ((width || 1024) * (height || 1024)) / 1e6);
    if (/second/.test(u)) return p * seconds * (resolution && /1080|4k/i.test(resolution) && /720/.test(u) ? 2 : 1);
    if (/minute/.test(u)) return p * seconds / 60;
    if (/video|request|call|generation/.test(u)) return p;
    return p * count; // image, unit, etc.
  }
  async balance() {
    const r = await j(`${BASE.api}/account/billing?expand=credits`, { headers: this.auth(), timeout: 15000 }).catch((e) => { if (e.status === 403) throw new Error('This key can’t read the balance. Make a key with “Billing” or “Full” access on fal.ai to see it here.'); throw e; });
    return { account: r.username || null, balance: r.credits ? r.credits.current_balance : null, currency: (r.credits && r.credits.currency) || 'USD', at: Date.now() };
  }
  async search({ q = '', category = '', cursor = null, limit = 40 } = {}) {
    const p = new URLSearchParams({ status: 'active', limit: String(limit) }); if (q) p.set('q', q); if (category) p.set('category', category); if (cursor) p.set('cursor', cursor);
    const headers = this.getKey() ? this.auth() : {};
    const r = await j(`${BASE.api}/models?${p}`, { headers, timeout: 20000 });
    return { models: (r.models || []).map((m) => ({ endpoint: m.endpoint_id, name: (m.metadata && m.metadata.display_name) || m.endpoint_id, category: m.metadata && m.metadata.category, description: m.metadata && m.metadata.description, thumb: m.metadata && m.metadata.thumbnail_url, date: m.metadata && m.metadata.date })), next: r.has_more ? r.next_cursor : null };
  }

  // ───────── running a model
  async run(endpoint, input, { onProgress = () => {}, signal } = {}) {
    const headers = this.auth();
    onProgress({ msg: 'Sending to fal.ai…', progress: 0.02 });
    const sub = await j(`${BASE.queue}/${endpoint}`, { method: 'POST', body: input, headers, timeout: 120000, signal });
    const statusUrl = sub.status_url || `${BASE.queue}/${endpoint}/requests/${sub.request_id}/status`, respUrl = sub.response_url || `${BASE.queue}/${endpoint}/requests/${sub.request_id}`;
    const cancel = () => j((sub.cancel_url || respUrl + '/cancel'), { method: 'PUT', headers, timeout: 8000 }).catch(() => {});
    const t0 = Date.now(); let wait = 900, misses = 0;
    for (;;) {
      if (signal && signal.aborted) { cancel(); throw new Error('Stopped'); }
      await new Promise((r) => setTimeout(r, wait)); wait = Math.min(3000, wait * 1.25);
      let s; try { s = await j(statusUrl, { headers, timeout: 15000, signal }); misses = 0; } catch (e) { if (e.message === 'Stopped') { cancel(); throw e; } if (++misses > 6) throw e; continue; }
      if (s.status === 'COMPLETED') break;
      if (s.status === 'FAILED' || s.status === 'ERROR') throw new Error('fal.ai: ' + (s.error || 'the job failed'));
      const el = (Date.now() - t0) / 1000;
      onProgress({ msg: s.status === 'IN_QUEUE' ? `Waiting in the queue${s.queue_position != null ? ` (position ${s.queue_position + 1})` : ''}…` : 'Generating…', progress: Math.min(0.9, 0.05 + el / (el + 40)), requestId: sub.request_id });
      if (el > 3600) { cancel(); throw new Error('fal.ai took longer than an hour'); }
    }
    onProgress({ msg: 'Fetching the result…', progress: 0.92 });
    const res = await j(respUrl, { headers, timeout: 120000, signal });
    return { result: res, requestId: sub.request_id, seconds: (Date.now() - t0) / 1000 };
  }
  async download(url, signal) {
    if (/^data:/.test(url)) return Buffer.from(url.split(',')[1], 'base64');
    const r = await fetchImpl(url, { signal }); if (!r.ok) throw new Error(`Couldn’t download the result (${r.status})`); return Buffer.from(await r.arrayBuffer());
  }
}

// ───────── schema → field list
function parseSchema(o, endpoint) {
  const comps = (o.components && o.components.schemas) || {}; let input = null, output = null;
  for (const [p, v] of Object.entries(o.paths || {})) {
    if (v.post && !input) { const s = v.post.requestBody && v.post.requestBody.content && v.post.requestBody.content['application/json'] && v.post.requestBody.content['application/json'].schema; if (s) input = deref(s, comps); }
    if (v.get && /requests\/\{request_id\}$/.test(p) && !output) { const s = v.get.responses && v.get.responses['200'] && v.get.responses['200'].content && v.get.responses['200'].content['application/json'] && v.get.responses['200'].content['application/json'].schema; if (s) output = deref(s, comps); }
  }
  if (!input) throw new Error(`Couldn’t read the settings of "${endpoint}"`);
  const required = input.required || []; const fields = {};
  for (const [name, raw] of Object.entries(input.properties || {})) {
    const s = deref(raw, comps); const alts = (s.anyOf || s.oneOf || s.allOf || []).map((a) => deref(a, comps));
    const types = new Set([s.type, ...alts.map((a) => a.type)].filter(Boolean)); const enums = [...(s.enum || []), ...alts.flatMap((a) => a.enum || [])];
    const obj = alts.find((a) => a.type === 'object' || a.properties) || (s.properties ? s : null);
    fields[name] = {
      name, required: required.includes(name), type: types.has('integer') ? 'integer' : types.has('number') ? 'number' : types.has('boolean') ? 'boolean' : types.has('array') ? 'array' : types.has('string') ? 'string' : obj ? 'object' : [...types][0] || 'string',
      enum: enums.length ? [...new Set(enums)] : null, object: obj ? Object.keys(obj.properties || {}) : null, nullable: types.has('null'),
      min: s.minimum ?? alts.find((a) => a.minimum != null)?.minimum, max: s.maximum ?? alts.find((a) => a.maximum != null)?.maximum,
      default: s.default, title: s.title || name, description: (s.description || '').slice(0, 300), items: s.items ? (deref(s.items, comps).type || 'string') : null,
    };
  }
  return { endpoint, fields, output: output ? Object.keys(output.properties || {}) : [], at: Date.now() };
}
function deref(s, comps, depth = 0) { if (!s || depth > 6) return s || {}; if (s.$ref) return deref(comps[s.$ref.split('/').pop()] || {}, comps, depth + 1); return s; }

// ───────── Cel's request → the model's fields
// req: { prompt, negative, images: [url], endImage, aspect, size: {width,height}, count, seed, transparent, seconds, resolution, extra }
const IMAGE_ARRAY = ['image_urls', 'reference_image_urls', 'input_image_urls', 'images'];
const IMAGE_ONE = ['image_url', 'start_image_url', 'input_image_url', 'first_frame_url', 'reference_image_url', 'image'];
const END_IMAGE = ['end_image_url', 'tail_image_url', 'last_frame_url', 'last_image_url'];
function buildInput(schema, req, { video = false } = {}) {
  const F = schema.fields; const input = {}; const notes = []; const has = (k) => !!F[k];
  if (req.prompt != null) { if (has('prompt')) input.prompt = req.prompt; else if (has('text')) input.text = req.prompt; }
  if (req.negative && has('negative_prompt')) input.negative_prompt = req.negative;
  const imgs = (req.images || []).filter(Boolean);
  if (imgs.length) {
    const arr = IMAGE_ARRAY.find(has); const one = IMAGE_ONE.find(has);
    if (arr) input[arr] = imgs; else if (one) { input[one] = imgs[0]; if (imgs.length > 1) notes.push('This model takes one reference picture; the first was used.'); }
    else notes.push('This model doesn’t take reference pictures; they were left out.');
  }
  if (req.endImage) { const e = END_IMAGE.find(has); if (e) input[e] = req.endImage; else if (req.loop) notes.push('This model can’t be given an end frame, so the loop may not close perfectly (Cel finds the loop point instead).'); }
  // aspect ratio / size
  const want = req.aspect || (req.size ? req.size.width / req.size.height : null);
  if (want) {
    const ar = F.aspect_ratio; const is = F.image_size;
    if (ar) {
      const opts = (ar.enum || []).map(String);
      if (!opts.length) input.aspect_ratio = typeof want === 'number' ? `${Math.round(want * 100)}:100` : want;
      else if (opts.includes(String(want))) input.aspect_ratio = String(want);
      else { const n = M.nearestAspect(opts, want); if (n.value) { input.aspect_ratio = n.value; if (n.off > 0.02) notes.push(`This model doesn’t do ${want}; used ${n.value}.`); } }
    } else if (is) {
      if (is.object && is.object.includes('width')) input.image_size = req.size && req.exact ? { width: req.size.width, height: req.size.height } : M.sizeFor(want, req.megapixels || 1.05);
      else if (is.enum) { const named = is.enum.filter((e) => M.NAMED_SIZES[e]); const n = M.nearestAspect(named.map((e) => M.NAMED_SIZES[e]), want); const pick = named.find((e) => M.NAMED_SIZES[e] === n.value && /hd|_/.test(e)) || named.find((e) => M.NAMED_SIZES[e] === n.value); if (pick) { input.image_size = pick; if (n.off > 0.02) notes.push(`This model doesn’t do ${want}; used ${n.value}.`); } }
    } else if (has('width') && has('height')) { const s = req.size || M.sizeFor(want, req.megapixels || 1.05, 64); input.width = s.width; input.height = s.height; }
    else if (!video) notes.push('This model picks its own shape; the aspect ratio wasn’t sent.');
  }
  if (req.resolution && F.resolution) { const opts = (F.resolution.enum || []).map(String); if (!opts.length || opts.includes(req.resolution)) input.resolution = req.resolution; }
  else if (video && F.resolution && F.resolution.enum) { const lowest = F.resolution.enum.map(String).filter((r) => /^\d+p$/i.test(r)).sort((a, b) => parseInt(a) - parseInt(b))[0]; if (lowest) input.resolution = lowest; }
  if (req.count > 1) { const k = ['num_images', 'n', 'batch_size'].find(has); if (k) input[k] = Math.max(1, Math.min(req.count, F[k].max || req.count)); }
  if (req.seed != null && req.seed !== '' && has('seed')) input.seed = Math.floor(+req.seed);
  if (F.output_format && F.output_format.enum && F.output_format.enum.includes('png')) input.output_format = 'png';
  if (req.transparent) { if (F.background && F.background.enum && F.background.enum.includes('transparent')) input.background = 'transparent'; }
  if (video) {
    const d = F.duration || F.duration_seconds || F.seconds; const dk = F.duration ? 'duration' : F.duration_seconds ? 'duration_seconds' : F.seconds ? 'seconds' : null;
    if (d && req.seconds) {
      if (d.enum) { const nums = d.enum.map(String).filter((x) => /^\d+(\.\d+)?s?$/.test(x)); const pick = nums.map((x) => [x, parseFloat(x)]).sort((a, b) => a[1] - b[1]).find(([, v]) => v >= req.seconds) || nums.map((x) => [x, parseFloat(x)]).sort((a, b) => b[1] - a[1])[0]; if (pick) input[dk] = d.type === 'integer' ? Math.round(pick[1]) : pick[0]; }
      else { let v = Math.round(req.seconds); if (d.min != null) v = Math.max(d.min, v); if (d.max != null) v = Math.min(d.max, v); input[dk] = d.type === 'string' ? String(v) : v; }
    }
    for (const k of ['generate_audio', 'audio', 'enable_audio', 'with_audio']) if (F[k] && F[k].type === 'boolean') input[k] = false;
    if (F.enable_prompt_expansion && F.enable_prompt_expansion.type === 'boolean') input.enable_prompt_expansion = false;
    if (F.prompt_optimizer && F.prompt_optimizer.type === 'boolean') input.prompt_optimizer = false;
  }
  for (const [k, v] of Object.entries(req.extra || {})) if (F[k] && v !== '' && v != null) input[k] = v;
  const missing = Object.values(F).filter((f) => f.required && !(f.name in input));
  if (missing.length) notes.push(`This model also needs: ${missing.map((f) => f.name).join(', ')}.`);
  return { input, notes, missing: missing.map((f) => f.name) };
}
// pictures and clips in a result, wherever the model put them
function outputs(res) {
  const images = [], videos = [];
  const add = (x, into) => { if (!x) return; if (typeof x === 'string') into.push({ url: x }); else if (x.url) into.push({ url: x.url, w: x.width, h: x.height, type: x.content_type }); };
  for (const k of ['images', 'image', 'output', 'data']) { const v = res && res[k]; if (Array.isArray(v)) v.forEach((x) => add(x, /video/.test((x && x.content_type) || '') ? videos : images)); else if (v && typeof v === 'object' && v.url) add(v, /video/.test(v.content_type || '') ? videos : images); }
  for (const k of ['video', 'videos']) { const v = res && res[k]; if (Array.isArray(v)) v.forEach((x) => add(x, videos)); else add(v, videos); }
  return { images, videos, seed: res && res.seed, description: res && (res.description || res.revised_prompt) };
}

module.exports = { Hub, BASE, buildInput, parseSchema, outputs, setFetch, falError };
