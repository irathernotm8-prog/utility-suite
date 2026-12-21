// Cel — the 2D pipeline. Every action in the app and every plugin tool goes through here, so the window and Claude/Codex
// do exactly the same things:
//   generate            prompt (+ reference pictures) → pictures, any model, any aspect ratio, see-through if asked
//   removeBackground    flat-colour key, on-device AI cut-out, or BiRefNet on fal.ai
//   characterSheet      one picture → turnaround / expressions / poses, cut into separate views
//   animate             a character → animation, with a video model (then frames) or as a sprite strip from an image model
//   split               a sheet (auto or grid) or a clip (frames at a rate, loop found) → an animation
//   exportAnimation     sprite sheet PNG + JSON (Phaser/Pixi/TexturePacker), Godot SpriteFrames, GIF, frame PNGs
'use strict';
const fs = require('fs');
const path = require('path');
const I = require('./core/img');
const png = require('./core/png');
const gif = require('./core/gif');
const M = require('./models');
const { buildInput, outputs } = require('./hub');
const { safe } = require('./library');

const BG = {
  white: 'isolated on a plain flat pure white background, no shadow on the ground, nothing else in the picture',
  green: 'isolated on a plain flat solid bright green (#00FF00) chroma-key background, no shadow on the ground, no green on the figure itself',
  magenta: 'isolated on a plain flat solid magenta (#FF00FF) background, no shadow on the ground, no magenta on the figure itself',
  native: 'isolated on a transparent background, no shadow on the ground, nothing else in the picture',
};
const SHEETS = {
  turnaround: { label: 'Turnaround', views: ['front view', 'three-quarter view', 'side view facing right', 'back view'], cols: 0, text: (v, n) => `Character turnaround sheet of the exact character in the reference picture: ${n} full-body views in one horizontal row, left to right: ${v.join(', ')}. The same character in every view — identical design, outfit, colours, proportions and scale — standing in a relaxed neutral pose with arms a little away from the body, feet on one shared baseline, evenly spaced with clear empty space between the views. No text, no labels, no grid lines, no frames.` },
  expressions: { label: 'Expressions', views: ['neutral', 'happy', 'angry', 'sad', 'surprised', 'determined'], cols: 3, text: (v, n, c) => `Expression sheet of the exact character in the reference picture: ${n} head-and-shoulders portraits in a grid of ${c} columns, reading order: ${v.join(', ')}. The same character, same design, colours and style in every portrait, the same size and framing, evenly spaced with clear empty space between them. No text, no labels, no grid lines.` },
  poses: { label: 'Poses', views: ['idle stance', 'walking', 'running', 'jumping', 'attacking', 'hurt'], cols: 3, text: (v, n, c) => `Pose sheet of the exact character in the reference picture: ${n} full-body poses in a grid of ${c} columns, reading order: ${v.join(', ')}. The same character, design, outfit, colours and scale in every pose, evenly spaced with clear empty space between them. No text, no labels, no grid lines, no frames.` },
};
const MOTIONS = {
  idle: { label: 'Idle', loop: true, seconds: 3, frames: 8, text: 'stands in place breathing calmly, a subtle weight shift, small natural movement of the arms and hair' },
  walk: { label: 'Walk', loop: true, seconds: 3, frames: 8, text: 'walks in place, a full walk cycle with arms swinging naturally, the feet stay on the same spot and the body does not travel' },
  run: { label: 'Run', loop: true, seconds: 3, frames: 8, text: 'runs in place, a full run cycle, arms pumping, the body stays on the same spot and does not travel' },
  attack: { label: 'Attack', loop: false, seconds: 3, frames: 8, text: 'performs a quick attack: a short wind-up, a fast strike, then returns to the starting pose' },
  cast: { label: 'Cast', loop: false, seconds: 3, frames: 10, text: 'casts a spell: raises a hand, energy gathers in the hand, releases it forward, then returns to the starting pose' },
  jump: { label: 'Jump', loop: false, seconds: 3, frames: 10, text: 'crouches, jumps straight up and lands back on the same spot' },
  hurt: { label: 'Hurt', loop: false, seconds: 2, frames: 6, text: 'flinches back from a hit, then recovers to the starting pose' },
  death: { label: 'Defeat', loop: false, seconds: 3, frames: 10, text: 'staggers and collapses to the ground' },
  wave: { label: 'Wave', loop: true, seconds: 3, frames: 8, text: 'waves one hand in a friendly greeting, the rest of the body stays still' },
  custom: { label: 'Custom', loop: false, seconds: 3, frames: 8, text: '' },
};
const VIDEO_GUARD = 'The camera does not move, pan or zoom. The plain flat green background stays exactly the same everywhere. No new shadows, no new objects, no text. The character keeps the same design, colours and size and stays fully inside the frame.';

class Pipeline {
  constructor({ lib, hub, local, ledger, settings, helper, emit = () => {}, currentProject = () => null, secrets = {} }) {
    Object.assign(this, { lib, hub, local, ledger, settings, helper, emit, currentProject, secrets }); this.jobs = new Map(); this.seq = 0;
  }
  // ───────── helpers
  project(id) { const pid = id || this.currentProject(); if (!pid) throw new Error('Open or create a project first.'); return this.lib.find(pid); }
  job(kind, title, by = 'you') {
    const who = typeof by === 'object' && by ? by.name : by;
    const j = { id: 'j' + ++this.seq, kind, title, by: who, tag: typeof by === 'object' && by ? by.tag : null, status: 'running', progress: 0, msg: '', startedAt: Date.now(), cost: 0, abort: new AbortController() };
    this.jobs.set(j.id, j); const pub = () => this.emit('jobs', this.jobList());
    j.update = (p) => { if (p.msg) j.msg = p.msg; if (p.progress != null) j.progress = p.progress; pub(); };
    j.done = (ok, extra = {}) => { j.status = ok ? 'done' : extra.stopped ? 'stopped' : 'failed'; j.progress = 1; Object.assign(j, extra); j.endedAt = Date.now(); pub(); setTimeout(() => { this.jobs.delete(j.id); pub(); }, ok ? 20000 : 120000); };
    pub(); return j;
  }
  jobList() { return [...this.jobs.values()].map(({ abort, update, done, full, ...j }) => j); }
  jobByTag(tag) { return [...this.jobs.values()].find((j) => j.tag === tag) || null; }
  stop(id) { const j = this.jobs.get(id); if (j) j.abort.abort(); return !!j; }
  async wrap(kind, title, by, fn) {
    const j = this.job(kind, title, by);
    try { const r = await fn(j); j.full = r; j.done(true, { cost: j.cost, result: r && r.summary }); return r; }
    catch (e) { const stopped = /Stopped/.test(e.message); j.done(false, { error: e.message, stopped }); throw e; }
  }
  guard(est, by) {
    if (by && typeof by === 'object') by = by.name;
    const s = this.settings(); if (!(est > 0)) return;
    if (s.budgetMonthly > 0 && this.ledger.month() + est > s.budgetMonthly) throw new Error(`This would pass your monthly budget ($${s.budgetMonthly.toFixed(2)}; $${this.ledger.month().toFixed(2)} used). Raise it in Settings › Spending.`);
    if (by && by !== 'you') {
      if (s.aiPerCall > 0 && est > s.aiPerCall) throw new Error(`This costs about $${est.toFixed(2)}, more than the $${s.aiPerCall.toFixed(2)} a plugin may spend in one call. Ask the user to run it in Cel, or to raise the limit in Settings › Spending.`);
      if (s.aiPerDay > 0 && this.ledger.today(true) + est > s.aiPerDay) throw new Error(`AI plugins have used $${this.ledger.today(true).toFixed(2)} of their $${s.aiPerDay.toFixed(2)} daily limit. Ask the user to raise it in Settings › Spending.`);
    }
  }
  charge(j, est, row) { if (est > 0) { j.cost += est; this.ledger.add({ ...row, cost: est, by: j.by }); this.emit('spend', this.ledger.summary()); } }
  async decode(buf, mime) {
    const b = Buffer.from(buf);
    if (b.readUInt32BE(0) === 0x89504e47) { const im = png.decode(b); return { w: im.w, h: im.h, data: im.data }; }
    return this.helper.decode(b, mime || sniff(b));
  }
  enc(img) { return png.encode(img, { level: 6 }); }
  readImage(p, asset) { const a = typeof asset === 'string' ? p.asset(asset) : asset; if (a.kind !== 'image') throw new Error(`"${a.name}" is a clip, not a picture`); const im = png.decode(fs.readFileSync(p.abs(a.file))); return { w: im.w, h: im.h, data: im.data }; }
  dataUri(img, max = 1536) { const s = Math.min(1, max / Math.max(img.w, img.h)); const r = s < 1 ? I.resize(img, img.w * s, img.h * s) : img; return 'data:image/png;base64,' + this.enc(r).toString('base64'); }
  async refPictures(p, refs = []) {
    const out = [];
    for (const r of refs) {
      if (/^data:|^https?:/.test(r)) { out.push(r); continue; }
      if (fs.existsSync(r)) { out.push(this.dataUri(await this.decode(fs.readFileSync(r)))); continue; }
      const a = p.asset(r); let im = this.readImage(p, a); if (I.transparency(im) > 0.02) im = I.flatten(im, [255, 255, 255]); out.push(this.dataUri(im));
    }
    return out;
  }
  imageModel(id) { const s = this.settings(); const m = M.resolve(id || s.imageModel || 'nano-banana-3', 'image', s.customModels || []); if (!m || m.kind !== 'image') throw new Error(`Unknown picture model "${id}". Use list_models to see them, or fal:<endpoint id> for any fal.ai model.`); return m; }
  videoModel(id) { const s = this.settings(); const m = M.resolve(id || s.videoModel || 'kling-4-flash', 'video', s.customModels || []); if (!m || m.kind !== 'video') throw new Error(`Unknown video model "${id}".`); return m; }
  async price(endpoint) { return (await this.hub.prices([endpoint]))[endpoint] || null; }

  // ───────── generate
  // r: { project, prompt, model, aspect, size, count, refs, seed, background: none|white|green|magenta|transparent, negative, resolution, extra, name, group, tags }
  async generate(r, by = 'you') {
    const p = this.project(r.project); const model = this.imageModel(r.model);
    if (!r.prompt || !String(r.prompt).trim()) throw new Error('Write a prompt first.');
    const count = Math.max(1, Math.min(8, Math.round(r.count || 1)));
    return this.wrap('generate', `${model.label}: ${String(r.prompt).slice(0, 60)}`, by, async (j) => {
      if (model.local) return this.generateLocal(p, model, r, j, count);
      const refs = await this.refPictures(p, r.refs || []);
      const endpoint = refs.length ? model.edit : model.t2i;
      if (!endpoint) throw new Error(refs.length ? `${model.label} can’t use reference pictures. Pick a model with editing (Nano Banana, GPT Image, Seedream, FLUX).` : `${model.label} needs a reference picture.`);
      const schema = await this.hub.schema(endpoint);
      const wantClear = r.background === 'transparent'; const native = wantClear && !!(schema.fields.background && (schema.fields.background.enum || []).includes('transparent'));
      const bgKey = !r.background || r.background === 'none' ? null : wantClear ? (native ? 'native' : 'white') : r.background;
      const prompt = [String(r.prompt).trim().replace(/[.,\s]+$/, ''), bgKey ? BG[bgKey] : ''].filter(Boolean).join(', ');
      const built = buildInput(schema, { prompt, images: refs, aspect: r.aspect || '1:1', size: r.size, exact: !!r.size, count, seed: r.seed, transparent: native, negative: r.negative, resolution: r.resolution, extra: r.extra });
      if (built.missing.length) throw new Error(`${model.label} also needs: ${built.missing.join(', ')} (set it under More settings).`);
      const perCall = built.input.num_images || built.input.n || 1; const calls = Math.min(4, Math.ceil(count / perCall));
      const size = built.input.image_size && built.input.image_size.width ? built.input.image_size : built.input.width ? { width: built.input.width, height: built.input.height } : M.sizeFor(built.input.aspect_ratio || r.aspect || '1:1');
      const est = this.hub.estimate(await this.price(endpoint), { count: perCall * calls, ...size }); this.guard(est, by);
      j.update({ msg: `Asking ${model.label}…`, progress: 0.03 });
      const runs = await Promise.all(Array.from({ length: calls }, (_, k) => this.hub.run(endpoint, k ? { ...built.input, seed: built.input.seed != null ? built.input.seed + k : undefined } : built.input, { signal: j.abort.signal, onProgress: (x) => k === 0 && j.update(x) })));
      this.charge(j, est, { endpoint, model: model.label, project: p.name });
      const got = runs.flatMap((x) => outputs(x.result).images); if (!got.length) throw new Error(`${model.label} sent back no pictures${runs[0].result && runs[0].result.description ? `: “${String(runs[0].result.description).slice(0, 200)}”` : ''}.`);
      j.update({ msg: 'Saving…', progress: 0.95 });
      const assets = []; const name = r.name || nameFrom(r.prompt);
      for (const [i, o] of got.entries()) {
        let im = await this.decode(await this.hub.download(o.url, j.abort.signal), o.type);
        let cleared = I.transparency(im) > 0.01;
        if (wantClear && !cleared) { const k = I.key(im); if (k.uniform > 0.6) { im = k.img; cleared = true; } }
        assets.push(p.addImage(this.enc(im), { name: got.length > 1 ? `${name} ${i + 1}` : name, w: im.w, h: im.h, cost: est / got.length, transparent: cleared, group: r.group, tags: r.tags, parent: (r.refs || []).find((x) => !/^data:|^https?:|[\\/]/.test(x)) || null, source: { type: refs.length ? 'edit' : 'generate', model: model.id, modelLabel: model.label, endpoint, prompt: r.prompt, aspect: built.input.aspect_ratio || r.aspect, seed: runs[0].result.seed ?? built.input.seed ?? null, background: r.background || 'none', refs: (r.refs || []).filter((x) => !/^data:/.test(x)) } }));
      }
      this.emit('changed', { project: p.id });
      return { assets, notes: built.notes, cost: est, summary: `${assets.length} picture${assets.length > 1 ? 's' : ''}` };
    });
  }
  async generateLocal(p, model, r, j, count) {
    const size = r.size || M.sizeFor(r.aspect || '1:1', 1.0, 64, 1536); const assets = [];
    const bg = r.background && r.background !== 'none' ? BG[r.background === 'transparent' ? 'white' : r.background] : '';
    let init = null; if (r.refs && r.refs.length) { const a = p.asset(r.refs[0]); init = this.enc(I.resize(this.readImage(p, a), size.width, size.height)); }
    for (let i = 0; i < count; i++) {
      if (j.abort.signal.aborted) throw new Error('Stopped');
      const out = await this.local.generate({ prompt: [r.prompt, bg].filter(Boolean).join(', '), negative: r.negative, width: size.width, height: size.height, seed: r.seed != null ? +r.seed + i : -1, init, denoise: r.denoise }, (x) => j.update({ ...x, progress: (i + (x.progress || 0)) / count }));
      let im = await this.decode(out.png); let cleared = false; if (r.background === 'transparent') { const k = I.key(im); if (k.uniform > 0.6) { im = k.img; cleared = true; } }
      assets.push(p.addImage(this.enc(im), { name: (r.name || nameFrom(r.prompt)) + (count > 1 ? ` ${i + 1}` : ''), w: im.w, h: im.h, transparent: cleared, group: r.group, source: { type: init ? 'edit' : 'generate', model: 'local', modelLabel: `${out.engine} · ${String(out.checkpoint).split(/[\\/]/).pop()}`, prompt: r.prompt, aspect: r.aspect, seed: out.seed, background: r.background || 'none' } }));
    }
    this.emit('changed', { project: p.id }); return { assets, notes: [], cost: 0, summary: `${assets.length} picture${assets.length > 1 ? 's' : ''}` };
  }

  // ───────── background
  // r: { project, assets: [id], method: auto|key|ai|cloud, color: '#hex', tolerance, model: ormbg|isnet-anime|isnet, replace }
  async removeBackground(r, by = 'you') {
    const p = this.project(r.project); const ids = r.assets || (r.asset ? [r.asset] : []); if (!ids.length) throw new Error('Pick a picture.');
    return this.wrap('cutout', `Background remover: ${ids.length} picture${ids.length > 1 ? 's' : ''}`, by, async (j) => {
      const out = [];
      for (const [n, id] of ids.entries()) {
        const a = p.asset(id); const im = this.readImage(p, a); j.update({ msg: `Cutting out “${a.name}”…`, progress: n / ids.length });
        const cut = await this.cutout(im, r, j, p);
        const b = p.addImage(this.enc(cut.img), { name: `${a.name} cut-out`, w: cut.img.w, h: cut.img.h, transparent: true, parent: a.id, group: a.group, tags: a.tags, cost: cut.cost || 0, source: { type: 'cutout', method: cut.method, parent: a.id, model: cut.model } });
        if (r.replace) { p.remove(a.id); } out.push(b);
      }
      this.emit('changed', { project: p.id }); return { assets: out, summary: `${out.length} cut-out${out.length > 1 ? 's' : ''}` };
    });
  }
  async cutout(im, r = {}, j, p) {
    let method = r.method || 'auto';
    if (method === 'auto') { if (I.transparency(im) > 0.05) return { img: im, method: 'already' }; const bc = I.borderColor(im); method = bc.uniform > 0.85 ? 'key' : 'ai'; }
    if (method === 'key') { const k = I.key(im, { color: r.color ? I.hex(r.color) : undefined, tolerance: r.tolerance, holes: r.holes }); return { img: k.img, method: 'key' }; }
    if (method === 'ai') { const model = r.model || this.settings().cutoutModel || 'isnet-anime'; const alpha = await this.helper.cutout(im, model, (x) => j && j.update(x)); return { img: I.applyAlpha(im, alpha), method: 'ai', model }; }
    if (method === 'cloud') {
      const ep = 'fal-ai/birefnet/v2'; const schema = await this.hub.schema(ep); const built = buildInput(schema, { images: [this.dataUri(im, 2048)] });
      const est = this.hub.estimate(await this.price(ep), { count: 1 }); this.guard(est, j && j.by);
      const res = await this.hub.run(ep, built.input, { signal: j && j.abort.signal, onProgress: (x) => j && j.update(x) }); if (j) this.charge(j, est, { endpoint: ep, model: 'BiRefNet', project: p && p.name });
      const o = outputs(res.result).images[0]; if (!o) throw new Error('BiRefNet sent back nothing.');
      let cut = await this.decode(await this.hub.download(o.url)); if (cut.w !== im.w || cut.h !== im.h) cut = I.resize(cut, im.w, im.h);
      return { img: cut, method: 'cloud', model: 'birefnet', cost: est };
    }
    throw new Error('Unknown method: ' + method);
  }

  // ───────── character sheets
  // r: { project, asset, kind: turnaround|expressions|poses|custom, views: [..], mode: one|each, model, background, prompt (custom/extra), name }
  async characterSheet(r, by = 'you') {
    const p = this.project(r.project); const src = p.asset(r.asset); const kind = SHEETS[r.kind] ? r.kind : 'turnaround'; const T = SHEETS[kind];
    const views = (r.views && r.views.length ? r.views : T.views).map(String); const n = views.length; const mode = r.mode === 'each' ? 'each' : 'one';
    const charName = r.name || src.name.replace(/ (cut-out|\d+)$/i, '');
    const background = r.background || 'white'; const group = 'g' + Date.now().toString(36);
    return this.wrap('sheet', `${T.label} sheet: ${charName}`, by, async (j) => {
      if (mode === 'each') {
        const parts = [];
        for (const [i, v] of views.entries()) {
          if (j.abort.signal.aborted) throw new Error('Stopped');
          j.update({ msg: `${v} (${i + 1} of ${n})…`, progress: i / n });
          const prompt = kind === 'expressions' ? `Head-and-shoulders portrait of the exact character in the reference picture with a ${v} expression; same design, colours and art style. ${r.prompt || ''}` : `The exact character in the reference picture, ${v}, full body, same design, outfit, colours, proportions and art style. ${r.prompt || ''}`;
          const g = await this.generate({ project: p.id, prompt, model: r.model, refs: [src.id], aspect: kind === 'expressions' ? '1:1' : '2:3', background, name: `${charName} – ${v}`, group, tags: ['sheet', kind] }, by);
          j.cost += g.cost || 0; parts.push(...g.assets);
        }
        const imgs = parts.map((a) => { const im = this.readImage(p, a); return I.transparency(im) > 0.01 ? im : I.key(im).img; });
        const norm = I.normalize(imgs, { anchor: kind === 'expressions' ? 'center' : 'bottom', pad: 16 }); const sheet = I.pack(norm.frames, { cols: T.cols || n, pad: 16 });
        const sh = p.addImage(this.enc(sheet.img), { name: `${charName} – ${T.label.toLowerCase()}`, w: sheet.img.w, h: sheet.img.h, transparent: true, group, tags: ['sheet', kind], parent: src.id, source: { type: 'sheet', kind, views, mode, parent: src.id } });
        this.emit('changed', { project: p.id }); return { sheet: sh, parts, notes: [], summary: `${T.label} sheet with ${parts.length} views` };
      }
      const cols = kind === 'turnaround' ? n : Math.min(n, r.cols || T.cols || 3); const rows = Math.ceil(n / cols);
      const aspect = kind === 'turnaround' ? `${Math.max(1, Math.round(n * 0.55 * 10))}:10` : `${cols * (kind === 'expressions' ? 10 : 7)}:${rows * 10}`;
      const prompt = (kind === 'custom' ? r.prompt : T.text(views, n, cols) + (r.prompt ? ' ' + r.prompt : ''));
      const g = await this.generate({ project: p.id, prompt, model: r.model, refs: [src.id], aspect, background, name: `${charName} – ${T.label.toLowerCase()}`, group, tags: ['sheet', kind] }, by);
      j.cost += g.cost || 0; const sheetAsset = g.assets[0];
      j.update({ msg: 'Cutting the sheet into views…', progress: 0.96 });
      const parts = this.cutSheet(p, sheetAsset, { names: views.map((v) => `${charName} – ${v}`), expect: n, group, tags: ['sheet', kind], parent: src.id });
      const notes = [...(g.notes || [])]; if (parts.length !== n) notes.push(`Expected ${n} views and found ${parts.length}. Open the sheet in Slicer to cut it by hand.`);
      this.emit('changed', { project: p.id }); return { sheet: sheetAsset, parts, notes, summary: `${T.label} sheet, ${parts.length} views` };
    });
  }
  cutSheet(p, sheetAsset, { names = [], expect, group, tags, parent } = {}) {
    let im = this.readImage(p, sheetAsset); if (I.transparency(im) < 0.01) im = I.key(im).img;
    let boxes = I.components(im); if (expect && boxes.length > expect) boxes = boxes.sort((a, b) => b.area - a.area).slice(0, expect); boxes = I.readingOrder(boxes);
    return boxes.map((b, i) => { const c = I.crop(im, b.x - 4, b.y - 4, b.w + 8, b.h + 8); return p.addImage(this.enc(c), { name: names[i] || `${sheetAsset.name} ${i + 1}`, w: c.w, h: c.h, transparent: true, group, tags, parent: parent || sheetAsset.id, source: { type: 'split', parent: sheetAsset.id, box: b } }); });
  }

  // ───────── animation
  // r: { project, asset, motion, prompt, engine: video|strip, model, frames, fps, seconds, loop, direction, name }
  async animate(r, by = 'you') {
    const p = this.project(r.project); const src = p.asset(r.asset); const mo = MOTIONS[r.motion] || (r.prompt ? MOTIONS.custom : MOTIONS.idle);
    const loop = r.loop ?? mo.loop; const frames = Math.max(2, Math.min(48, Math.round(r.frames || mo.frames))); const fps = r.fps || 12; const action = [mo.text, r.prompt].filter(Boolean).join('. ');
    if (!action) throw new Error('Describe the motion.'); const name = r.name || `${src.name.replace(/ cut-out$/i, '')} – ${(mo.label === 'Custom' ? nameFrom(r.prompt) : mo.label).toLowerCase()}`;
    const engine = r.engine === 'strip' ? 'strip' : 'video';
    return this.wrap('animate', `Animate: ${name}`, by, async (j) => {
      let base = this.readImage(p, src); if (I.transparency(base) < 0.02) { const c = await this.cutout(base, { method: 'auto' }, j, p); base = c.img; }
      if (engine === 'strip') {
        const cols = frames <= 8 ? frames : Math.ceil(frames / 2); const rows = Math.ceil(frames / cols);
        const prompt = `Animation sprite sheet of the exact character in the reference picture: ${frames} frames of the character who ${action}${r.direction ? `, facing ${r.direction}` : ''}. ${rows > 1 ? `${rows} rows of ${cols} frames` : `${frames} frames in one horizontal row`}, in time order left to right${rows > 1 ? ' then the next row' : ''}. Every frame shows the whole body at the same scale with the feet on one baseline, evenly spaced with clear empty space between frames. Same design, outfit and colours in every frame.${loop ? ' The last frame leads smoothly back into the first (a seamless loop).' : ''} No text, no numbers, no frame borders.`;
        const g = await this.generate({ project: p.id, prompt, model: r.model, refs: [src.id], aspect: `${Math.round(cols * 6)}:${rows * 10}`, background: 'white', name: `${name} strip`, tags: ['strip'] }, by);
        j.cost += g.cost || 0; let im = this.readImage(p, g.assets[0]); if (I.transparency(im) < 0.01) im = I.key(im).img;
        let boxes = I.components(im); if (boxes.length > frames) boxes = I.readingOrder(boxes.sort((a, b) => b.area - a.area).slice(0, frames));
        const fr = boxes.map((b) => I.crop(im, b.x, b.y, b.w, b.h)); if (fr.length < 2) throw new Error('Couldn’t find separate frames in the strip. Open it in Slicer and cut it as a grid.');
        const norm = I.normalize(fr, { anchor: 'bottom', pad: 6 });
        const anim = p.addAnimation(norm.frames.map((f) => this.enc(f)), { name, fps, loop, w: norm.w, h: norm.h, anchor: 'bottom', cost: 0, parent: src.id, source: { type: 'strip', motion: r.motion, prompt: r.prompt, model: r.model, strip: g.assets[0].id } });
        const notes = [...(g.notes || [])]; if (fr.length !== frames) notes.push(`Asked for ${frames} frames and found ${fr.length}.`);
        this.emit('changed', { project: p.id }); return { animation: anim, strip: g.assets[0], notes, cost: j.cost, summary: `${fr.length}-frame animation` };
      }
      const model = this.videoModel(r.model); const ep = model.i2v; const schema = await this.hub.schema(ep);
      const staged = I.stage(base, { w: 1024, h: 1024, bg: [0, 255, 0] }); const uri = this.dataUri(staged, 1024);
      const seconds = r.seconds || mo.seconds;
      const prompt = `The character ${action}.${loop ? ' Seamless loop: the last frame matches the first.' : ''} ${VIDEO_GUARD}`;
      const built = buildInput(schema, { prompt, images: [uri], endImage: loop ? uri : null, loop, aspect: '1:1', seconds, extra: r.extra }, { video: true });
      if (built.missing.length) throw new Error(`${model.label} also needs: ${built.missing.join(', ')}.`);
      const secs = parseFloat(built.input.duration || built.input.duration_seconds || seconds) || seconds;
      const est = this.hub.estimate(await this.price(ep), { seconds: secs, resolution: built.input.resolution }); this.guard(est, by);
      const res = await this.hub.run(ep, built.input, { signal: j.abort.signal, onProgress: (x) => j.update({ ...x, progress: (x.progress || 0) * 0.8 }) });
      this.charge(j, est, { endpoint: ep, model: model.label, project: p.name });
      const v = outputs(res.result).videos[0]; if (!v) throw new Error(`${model.label} sent back no video.`);
      j.update({ msg: 'Downloading the clip…', progress: 0.84 }); const bytes = await this.hub.download(v.url, j.abort.signal);
      const clip = p.addVideo(bytes, /webm/.test(v.type || v.url) ? 'webm' : /mov|quicktime/.test(v.type || '') ? 'mov' : 'mp4', { name: `${name} clip`, cost: est, parent: src.id, source: { type: 'video', model: model.id, modelLabel: model.label, endpoint: ep, prompt: action, motion: r.motion } });
      j.update({ msg: 'Turning the clip into frames…', progress: 0.88 });
      const anim = await this.clipToAnimation(p, clip, { count: frames, fps, loop, name, sampleFps: 24, parent: src.id, source: { type: 'video', motion: r.motion, prompt: r.prompt, model: model.id, clip: clip.id } }, j);
      this.emit('changed', { project: p.id }); return { animation: anim, clip, notes: built.notes, cost: est, summary: `${anim.frames.length}-frame animation from ${model.label}` };
    });
  }
  // clip → frames → key → loop → even pick → same-size cells (keeping the motion)
  async clipToAnimation(p, clip, o = {}, j) {
    const bytes = fs.readFileSync(p.abs(clip.file)); const ext = path.extname(clip.file).slice(1);
    const got = await this.helper.frames(bytes, ext === 'gif' ? 'image/gif' : ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4', { fps: o.sampleFps || 24, maxSize: o.maxSize || 768, maxFrames: 360, start: o.start, end: o.end });
    let frames = got.frames; if (!frames.length) throw new Error('No frames could be read from the clip.');
    if (!clip.poster) { try { p.setPoster(clip.id, this.enc(frames[0])); } catch {} }
    if (!clip.w) { clip.w = frames[0].w; clip.h = frames[0].h; clip.duration = got.duration || frames.length / (o.sampleFps || 24); p.save(); }
    if (o.key !== false) { const bc = I.borderColor(frames[0]); if (bc.uniform > 0.5) frames = frames.map((f) => I.key(f, { color: bc.color }).img); }
    let start = 0, end = frames.length; if (o.loop) { const L = I.loopEnd(frames); end = L.end; }
    const count = o.count || Math.min(end - start, Math.round((end - start) * (o.fps || 12) / (o.sampleFps || 24)));
    const picked = I.pickEven(frames, count, start, end); const norm = I.normalize(picked, { anchor: o.anchor || 'union', pad: 6 });
    if (j) j.update({ msg: 'Saving frames…', progress: 0.97 });
    return p.addAnimation(norm.frames.map((f) => this.enc(f)), { name: o.name || `${clip.name} frames`, fps: o.fps || 12, loop: o.loop !== false, w: norm.w, h: norm.h, anchor: o.anchor || 'union', parent: o.parent || clip.id, source: o.source || { type: 'slice', clip: clip.id } });
  }

  // ───────── splitting
  // r: { project, asset, method: auto|grid, cols, rows, margin, gap, background: auto|key|none, anchor, name, fps, loop, as: animation|pictures,
  //      (clips:) sampleFps, start, end, count, findLoop }
  async split(r, by = 'you') {
    const p = this.project(r.project); const a = p.asset(r.asset);
    return this.wrap('split', `Slice: ${a.name}`, by, async (j) => {
      if (a.kind === 'video') {
        const anim = await this.clipToAnimation(p, a, { count: r.count, fps: r.fps || 12, sampleFps: r.sampleFps || 24, loop: !!r.findLoop || !!r.loop, start: r.start, end: r.end, key: r.background !== 'none', anchor: r.anchor || 'union', name: r.name || `${a.name} frames`, source: { type: 'slice', clip: a.id } }, j);
        this.emit('changed', { project: p.id }); return { animation: anim, summary: `${anim.frames.length} frames` };
      }
      let im = this.readImage(p, a); const bgMode = r.background || 'auto';
      if (bgMode !== 'none' && I.transparency(im) < 0.01) { const bc = I.borderColor(im); if (bgMode === 'key' || bc.uniform > 0.7) im = I.key(im, { color: r.color ? I.hex(r.color) : undefined }).img; }
      const boxes = r.method === 'grid' ? I.grid(im, r).filter((b) => { const t = I.bbox(I.crop(im, b.x, b.y, b.w, b.h)); return t || r.keepEmpty; }) : (r.boxes || I.components(im, { mergeGap: r.mergeGap }));
      if (!boxes.length) throw new Error('Nothing found to cut. Try Grid, or check the background.');
      const parts = boxes.map((b) => I.crop(im, b.x, b.y, b.w, b.h));
      if (r.as === 'pictures') { const out = parts.map((c, i) => { const t = I.trim(c, 4).img; return p.addImage(this.enc(t), { name: `${a.name} ${i + 1}`, w: t.w, h: t.h, transparent: true, parent: a.id, group: a.group, source: { type: 'split', parent: a.id, box: boxes[i] } }); }); this.emit('changed', { project: p.id }); return { assets: out, summary: `${out.length} pictures` }; }
      const anchor = r.anchor || (r.method === 'grid' ? 'none' : 'bottom'); const norm = anchor === 'none' && r.method === 'grid' ? { frames: parts.map((c) => I.crop(c, 0, 0, Math.round(boxes[0].w), Math.round(boxes[0].h))), w: Math.round(boxes[0].w), h: Math.round(boxes[0].h) } : I.normalize(parts, { anchor, pad: r.pad ?? 4 });
      const anim = p.addAnimation(norm.frames.map((f) => this.enc(f)), { name: r.name || `${a.name} animation`, fps: r.fps || 12, loop: r.loop !== false, w: norm.w, h: norm.h, anchor, parent: a.id, source: { type: 'slice', parent: a.id, method: r.method || 'auto', boxes } });
      this.emit('changed', { project: p.id }); return { animation: anim, summary: `${norm.frames.length} frames` };
    });
  }
  // what split would find, without saving (for the Slicer's preview and the plugin)
  async previewSplit(r) {
    const p = this.project(r.project); const a = p.asset(r.asset); let im = this.readImage(p, a);
    if ((r.background || 'auto') !== 'none' && I.transparency(im) < 0.01) { const bc = I.borderColor(im); if (r.background === 'key' || bc.uniform > 0.7) im = I.key(im).img; }
    const boxes = r.method === 'grid' ? I.grid(im, r) : I.components(im, { mergeGap: r.mergeGap });
    return { boxes, w: im.w, h: im.h, guess: I.guessGrid(im) };
  }
  // r: { project, assets: [ids in order], anchor, fps, name } → an animation from separate pictures
  animFromPictures(r) {
    const p = this.project(r.project); const imgs = (r.assets || []).map((id) => { let im = this.readImage(p, id); if (I.transparency(im) < 0.01) { const k = I.key(im); if (k.uniform > 0.6) im = k.img; } return im; });
    if (imgs.length < 2) throw new Error('Pick at least two pictures.');
    const norm = I.normalize(imgs, { anchor: r.anchor || 'bottom', pad: 6 }); const first = p.asset(r.assets[0]);
    const anim = p.addAnimation(norm.frames.map((f) => this.enc(f)), { name: r.name || `${first.name} animation`, fps: r.fps || 8, loop: true, w: norm.w, h: norm.h, anchor: r.anchor || 'bottom', parent: first.id, source: { type: 'pictures', assets: r.assets } });
    this.emit('changed', { project: p.id }); return anim;
  }
  // r: { project, animation, order: [frame indices to keep, in order], fps, loop, name, background: key|ai|none (re-cut all frames) }
  async editAnimation(r) {
    const p = this.project(r.project); const a = p.anim(r.animation); const meta = {}; if (r.fps) meta.fps = +r.fps; if (r.loop != null) meta.loop = !!r.loop; if (r.name) p.update(a.id, { name: r.name });
    if (r.order) { const keep = r.order.map((i) => a.frames[i]).filter(Boolean); if (!keep.length) throw new Error('An animation needs at least one frame.'); p.setFrames(a.id, keep.map((f) => fs.readFileSync(p.abs(f))), meta); }
    else if (Object.keys(meta).length) { Object.assign(a, meta); p.save(); }
    this.emit('changed', { project: p.id }); return p.anim(a.id);
  }
  frames(p, a) { return a.frames.map((f) => { const im = png.decode(fs.readFileSync(p.abs(f))); return { w: im.w, h: im.h, data: im.data }; }); }

  // ───────── export
  // r: { project, animation, formats: [sheet, json, godot, gif, frames], dest, cols, pad, scale, pixel }
  exportAnimation(r) {
    const p = this.project(r.project); const a = p.anim(r.animation); let frames = this.frames(p, a);
    const scale = +r.scale || 1; if (scale !== 1) frames = frames.map((f) => I.resize(f, f.w * scale, f.h * scale, r.pixel ? 'nearest' : 'smooth'));
    const formats = new Set(r.formats && r.formats.length ? r.formats : ['sheet', 'json', 'gif']); const base = safe(a.name);
    const dir = r.dest || path.join(p.dir, 'exports'); fs.mkdirSync(dir, { recursive: true }); const files = [];
    const unique = (f) => { let n = path.join(dir, f), i = 2; const ext = path.extname(f); while (fs.existsSync(n) && !r.overwrite) n = path.join(dir, `${path.basename(f, ext)} ${i++}${ext}`); return n; };
    const stem = path.basename(unique(base + '.png'), '.png');
    if (formats.has('sheet') || formats.has('json') || formats.has('godot')) {
      const pk = I.pack(frames, { cols: r.cols, pad: r.pad ?? 0 }); const img = `${stem}.png`;
      fs.writeFileSync(path.join(dir, img), this.enc(pk.img)); files.push(path.join(dir, img));
      if (formats.has('json')) { fs.writeFileSync(path.join(dir, `${stem}.json`), JSON.stringify(I.sheetJSON({ name: base.replace(/\s+/g, '_'), image: img, rects: pk.rects, size: { w: pk.img.w, h: pk.img.h }, fps: a.fps, loop: a.loop }), null, 1)); files.push(path.join(dir, `${stem}.json`)); }
      if (formats.has('godot')) { fs.writeFileSync(path.join(dir, `${stem}.tres`), I.godotTres({ name: base.replace(/\s+/g, '_'), image: img, rects: pk.rects, fps: a.fps, loop: a.loop })); files.push(path.join(dir, `${stem}.tres`)); }
    }
    if (formats.has('gif')) { const f = path.join(dir, `${stem}.gif`); fs.writeFileSync(f, gif.encode(frames.map((x) => ({ data: x.data, delay: 1000 / a.fps })), frames[0].w, frames[0].h, { loop: a.loop !== false, background: r.background ? I.hex(r.background) : null })); files.push(f); }
    if (formats.has('frames')) { const fd = path.join(dir, `${stem} frames`); fs.mkdirSync(fd, { recursive: true }); frames.forEach((f, i) => fs.writeFileSync(path.join(fd, `${base.replace(/\s+/g, '_')}_${String(i).padStart(3, '0')}.png`), this.enc(f))); files.push(fd); }
    return { files, dir };
  }
  exportAsset(r) { const p = this.project(r.project); const a = p.asset(r.asset); const dir = r.dest && !path.extname(r.dest) ? r.dest : r.dest ? path.dirname(r.dest) : path.join(p.dir, 'exports'); fs.mkdirSync(dir, { recursive: true }); const ext = path.extname(a.file); let f = r.dest && path.extname(r.dest) ? r.dest : path.join(dir, safe(a.name) + ext), i = 2; while (!r.dest && fs.existsSync(f)) f = path.join(dir, `${safe(a.name)} ${i++}${ext}`); fs.copyFileSync(p.abs(a.file), f); return { files: [f] }; }

  // ───────── import
  async importFiles(r) {
    const p = this.project(r.project); const out = [];
    for (const f of r.paths || []) {
      const ext = path.extname(f).toLowerCase().slice(1); const buf = fs.readFileSync(f); const name = path.basename(f, path.extname(f));
      if (['mp4', 'webm', 'mov', 'm4v'].includes(ext)) { const v = p.addVideo(buf, ext, { name, source: { type: 'import', from: f } }); try { const fr = await this.helper.frames(buf, ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4', { fps: 1, maxFrames: 1, maxSize: 640, info: true }); if (fr.frames[0]) { p.setPoster(v.id, this.enc(fr.frames[0])); v.w = fr.w || fr.frames[0].w; v.h = fr.h || fr.frames[0].h; v.duration = fr.duration || 0; p.save(); } } catch {} out.push(v); continue; }
      if (ext === 'gif') { const v = p.addVideo(buf, 'gif', { name, source: { type: 'import', from: f } }); try { const fr = await this.helper.frames(buf, 'image/gif', { maxFrames: 1, maxSize: 640 }); if (fr.frames[0]) { p.setPoster(v.id, this.enc(fr.frames[0])); v.w = fr.frames[0].w; v.h = fr.frames[0].h; p.save(); } } catch {} out.push(v); continue; }
      const im = await this.decode(buf, mimeOf(ext)); out.push(p.addImage(this.enc(im), { name, w: im.w, h: im.h, transparent: I.transparency(im) > 0.01, source: { type: 'import', from: f } }));
    }
    this.emit('changed', { project: p.id }); return { assets: out };
  }
  async addPicture(r) { const p = this.project(r.project); const im = await this.decode(r.bytes, r.mime); const a = p.addImage(this.enc(im), { name: r.name || 'Pasted picture', w: im.w, h: im.h, transparent: I.transparency(im) > 0.01, source: { type: 'import' } }); this.emit('changed', { project: p.id }); return a; }

  // ───────── looking (plugin previews): a picture, an animation's frames, a group, or the latest pictures
  preview(r) {
    const p = this.project(r.project);
    if (r.animation) { const a = p.anim(r.animation); const fr = this.frames(p, a); return { png: this.enc(I.contact(fr, { cell: r.cell || 192 })), text: `${a.name}: ${fr.length} frames, ${a.w}×${a.h}, ${a.fps} fps${a.loop ? ', loops' : ''}` }; }
    if (r.asset) { const a = p.asset(r.asset); if (a.kind === 'video') { if (!a.poster) return { text: `${a.name} is a clip (${a.duration ? a.duration.toFixed(1) + ' s' : 'length unknown'}). Use split to get its frames.` }; const im = png.decode(fs.readFileSync(p.abs(a.poster))); return { png: this.enc(I.fit({ w: im.w, h: im.h, data: im.data }, 768, 768)), text: `${a.name} (clip, first frame)` }; } const im = this.readImage(p, a); const big = Math.max(im.w, im.h) > (r.max || 1024); return { png: this.enc(big ? I.fit(im, r.max || 1024, r.max || 1024) : im), text: `${a.name}: ${a.w}×${a.h}${a.transparent ? ', see-through background' : ''}` }; }
    const list = (r.group ? p.data.assets.filter((a) => a.group === r.group) : p.data.assets).filter((a) => a.kind === 'image').slice(0, r.limit || 12);
    if (!list.length) return { text: 'No pictures yet.' };
    return { png: this.enc(I.contact(list.map((a) => this.readImage(p, a)), { cell: r.cell || 200 })), text: list.map((a, i) => `${i + 1}. ${a.name} (${a.id})`).join('\n') };
  }
}
const nameFrom = (s) => String(s || 'Picture').replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ').replace(/[,.;:!?]+$/, '').replace(/^./, (c) => c.toUpperCase()) || 'Picture';
const sniff = (b) => (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp' : b.toString('ascii', 0, 3) === 'GIF' ? 'image/gif' : b.toString('ascii', 4, 8) === 'ftyp' ? 'video/mp4' : 'application/octet-stream');
const mimeOf = (ext) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', png: 'image/png', bmp: 'image/bmp', avif: 'image/avif', heic: 'image/heic', tif: 'image/tiff', tiff: 'image/tiff' }[ext] || 'application/octet-stream');

module.exports = { Pipeline, SHEETS, MOTIONS, BG, nameFrom };
