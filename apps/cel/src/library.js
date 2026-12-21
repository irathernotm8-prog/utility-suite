// Cel — projects on disk. Each project is a folder in the projects folder (default ~/Documents/Cel):
//   cel.json        the project: assets (pictures and clips) and animations
//   images/<id>.png every picture is kept as a PNG (generated, imported, cut out, split)
//   clips/<id>.mp4  videos (from a video model or imported)
//   anims/<id>/     an animation's frames (000.png, 001.png…)
//   exports/        what you export (unless you pick another folder)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeJSON(f, v) { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.tmp-' + process.pid; fs.writeFileSync(tmp, JSON.stringify(v, null, 1)); fs.renameSync(tmp, f); }
const safe = (s) => String(s || 'Untitled').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
const uid = (p) => p + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
const fromDataUrl = (u) => Buffer.from(String(u).split(',')[1] || '', 'base64');

class Project {
  constructor(dir) { this.dir = dir; this.file = path.join(dir, 'cel.json'); this.data = readJSON(this.file, null); if (!this.data) throw new Error('Not a Cel project: ' + dir); this.data.assets ||= []; this.data.animations ||= []; }
  get id() { return this.data.id; } get name() { return this.data.name; }
  save() { this.data.updatedAt = Date.now(); writeJSON(this.file, this.data); try { this.mtime = fs.statSync(this.file).mtimeMs; } catch {} }
  // changed on disk by someone else (another Cel window, a sync tool)? read it again, keeping this same object
  refresh() { let m = 0; try { m = fs.statSync(this.file).mtimeMs; } catch { return this; } if (this.mtime && m <= this.mtime) return this; const d = readJSON(this.file, null); if (d) { d.assets ||= []; d.animations ||= []; this.data = d; } this.mtime = m; return this; }
  abs(rel) { const p = path.normalize(path.join(this.dir, rel)); if (!p.startsWith(path.normalize(this.dir))) throw new Error('Bad path'); return p; }
  asset(id) { const a = this.data.assets.find((x) => x.id === id || x.name === id); if (!a) throw new Error(`No picture or clip "${id}" in ${this.name}`); return a; }
  anim(id) { const a = this.data.animations.find((x) => x.id === id || x.name === id); if (!a) throw new Error(`No animation "${id}" in ${this.name}`); return a; }
  uniqueName(base, list = this.data.assets) { base = safe(base).slice(0, 60); let n = base, i = 2; while (list.some((a) => a.name === n)) n = `${base} ${i++}`; return n; }
  addImage(png, meta = {}) {
    const id = uid('i'); const rel = `images/${id}.png`; fs.mkdirSync(path.join(this.dir, 'images'), { recursive: true }); fs.writeFileSync(this.abs(rel), png);
    const a = { id, kind: 'image', name: this.uniqueName(meta.name || 'Picture'), file: rel, w: meta.w, h: meta.h, createdAt: Date.now(), source: meta.source || { type: 'import' }, cost: meta.cost || 0, tags: meta.tags || [], parent: meta.parent || null, group: meta.group || null, transparent: !!meta.transparent };
    this.data.assets.unshift(a); if (!this.data.cover) this.data.cover = a.id; this.save(); return a;
  }
  addVideo(buf, ext, meta = {}) {
    const id = uid('v'); const rel = `clips/${id}.${(ext || 'mp4').replace(/^\./, '')}`; fs.mkdirSync(path.join(this.dir, 'clips'), { recursive: true }); fs.writeFileSync(this.abs(rel), buf);
    const a = { id, kind: 'video', name: this.uniqueName(meta.name || 'Clip'), file: rel, w: meta.w || 0, h: meta.h || 0, duration: meta.duration || 0, poster: meta.poster || null, createdAt: Date.now(), source: meta.source || { type: 'import' }, cost: meta.cost || 0, tags: meta.tags || [], parent: meta.parent || null };
    this.data.assets.unshift(a); this.save(); return a;
  }
  setPoster(id, png) { const a = this.asset(id); const rel = `clips/${a.id}.poster.png`; fs.writeFileSync(this.abs(rel), png); a.poster = rel; this.save(); return a; }
  addAnimation(frames, meta = {}) { // frames: PNG Buffers, all the same size
    const id = uid('a'); const dir = `anims/${id}`; fs.mkdirSync(this.abs(dir), { recursive: true });
    const files = frames.map((b, i) => { const rel = `${dir}/${String(i).padStart(3, '0')}.png`; fs.writeFileSync(this.abs(rel), b); return rel; });
    const a = { id, name: this.uniqueName(meta.name || 'Animation', this.data.animations), frames: files, fps: meta.fps || 12, loop: meta.loop !== false, w: meta.w, h: meta.h, anchor: meta.anchor || 'bottom', createdAt: Date.now(), source: meta.source || { type: 'slice' }, cost: meta.cost || 0, parent: meta.parent || null };
    this.data.animations.unshift(a); this.save(); return a;
  }
  // replace an animation's frames (after editing: removed, reordered, re-cut)
  setFrames(id, frames, meta = {}) {
    const a = this.anim(id); const dir = `anims/${a.id}`; const old = a.frames.slice(); const stamp = Date.now().toString(36);
    const files = frames.map((b, i) => { const rel = `${dir}/${stamp}-${String(i).padStart(3, '0')}.png`; fs.writeFileSync(this.abs(rel), b); return rel; });
    for (const f of old) try { fs.unlinkSync(this.abs(f)); } catch {}
    Object.assign(a, meta, { frames: files }); this.save(); return a;
  }
  update(id, patch) {
    const a = this.data.assets.find((x) => x.id === id) || this.data.animations.find((x) => x.id === id); if (!a) throw new Error('Not found: ' + id);
    const list = a.frames ? this.data.animations : this.data.assets;
    if (patch.name && patch.name !== a.name) patch.name = this.uniqueName(patch.name, list.filter((x) => x !== a));
    for (const k of ['name', 'tags', 'fps', 'loop', 'favorite', 'note']) if (k in patch) a[k] = patch[k];
    this.save(); return a;
  }
  // forget an item; its files go to the project's .trash folder (the caller can move that to the system Trash)
  remove(id) {
    const ai = this.data.assets.findIndex((x) => x.id === id); const ni = this.data.animations.findIndex((x) => x.id === id);
    const item = ai >= 0 ? this.data.assets[ai] : ni >= 0 ? this.data.animations[ni] : null; if (!item) throw new Error('Not found: ' + id);
    const files = item.frames ? [path.dirname(item.frames[0] || `anims/${item.id}/x`)] : [item.file, item.poster].filter(Boolean);
    const tr = path.join(this.dir, '.trash'); fs.mkdirSync(tr, { recursive: true });
    for (const f of files) { try { fs.renameSync(this.abs(f), path.join(tr, path.basename(f) + '-' + Date.now())); } catch {} }
    if (ai >= 0) this.data.assets.splice(ai, 1); else this.data.animations.splice(ni, 1);
    if (this.data.cover === id) this.data.cover = (this.data.assets.find((a) => a.kind === 'image') || {}).id || null;
    this.save(); return true;
  }
  summary() {
    const cover = this.data.assets.find((a) => a.id === this.data.cover) || this.data.assets.find((a) => a.kind === 'image');
    return { id: this.id, name: this.name, dir: this.dir, createdAt: this.data.createdAt, updatedAt: this.data.updatedAt, images: this.data.assets.filter((a) => a.kind === 'image').length, clips: this.data.assets.filter((a) => a.kind === 'video').length, animations: this.data.animations.length, cover: cover ? path.join(this.dir, cover.file) : null, spent: this.data.assets.reduce((s, a) => s + (a.cost || 0), 0) + this.data.animations.reduce((s, a) => s + (a.cost || 0), 0) };
  }
}

class Library {
  constructor(root) { this.setRoot(root); }
  setRoot(root) { this.root = root; this.cache = new Map(); fs.mkdirSync(root, { recursive: true }); }
  dirs() { try { return fs.readdirSync(this.root, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && fs.existsSync(path.join(this.root, d.name, 'cel.json'))).map((d) => path.join(this.root, d.name)); } catch { return []; } }
  // one object per project folder, so jobs running side by side never save over each other's changes
  load(dir) { const c = this.cache.get(dir); if (c) return c.refresh(); const p = new Project(dir); try { p.mtime = fs.statSync(p.file).mtimeMs; } catch {} this.cache.set(dir, p); return p; }
  list() { return this.dirs().map((d) => { try { return this.load(d).summary(); } catch { return null; } }).filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)); }
  find(idOrName) {
    for (const d of this.dirs()) { try { const p = this.load(d); if (p.id === idOrName || p.name === idOrName || p.name.toLowerCase() === String(idOrName).toLowerCase()) return p; } catch {} }
    throw new Error(`No project "${idOrName}"`);
  }
  create(name) {
    name = safe(name || 'New project'); let dir = path.join(this.root, name), i = 2; while (fs.existsSync(dir)) dir = path.join(this.root, `${name} ${i++}`);
    const data = { id: uid('p'), name: path.basename(dir), createdAt: Date.now(), updatedAt: Date.now(), assets: [], animations: [], cover: null, app: 'Cel' };
    writeJSON(path.join(dir, 'cel.json'), data); for (const sub of ['images', 'clips', 'anims', 'exports']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
    return this.load(dir);
  }
  rename(id, name) { const p = this.find(id); name = safe(name); const nd = path.join(this.root, name); if (nd !== p.dir) { if (fs.existsSync(nd)) throw new Error('A project with that name already exists'); fs.renameSync(p.dir, nd); this.cache.delete(p.dir); p.dir = nd; p.file = path.join(nd, 'cel.json'); this.cache.set(nd, p); } const q = this.load(nd); q.data.name = name; q.save(); return q.summary(); }
}

module.exports = { Library, Project, readJSON, writeJSON, safe, uid, fromDataUrl };
