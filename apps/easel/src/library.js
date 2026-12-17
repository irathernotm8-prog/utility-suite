// Easel — drawings and characters on disk. One folder per drawing under ~/Documents/Easel:
//   easel.json (layers, ink strokes, references), layers/<id>.png (paint layers), refs/ (pictures),
//   thumb.png, timelapse.json (every operation, for the replay).
// Characters live in ~/Documents/Easel/Characters/<name>/ (character.json + sheet.png).
'use strict';
const fs = require('fs');
const path = require('path');

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, f); };
const safe = (s) => String(s || 'Untitled').replace(/[\\/:*?"<>|#%&{}$!'@`=+~^\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Untitled';
const fromDataUrl = (u) => Buffer.from(String(u).replace(/^data:[^,]+,/, ''), 'base64');

class Library {
  constructor(root) { this.setRoot(root); }
  setRoot(root) { this.root = root; fs.mkdirSync(root, { recursive: true }); this._map = null; }
  scan() {
    const map = {};
    for (const n of fs.readdirSync(this.root)) {
      if (n === 'Characters' || n.startsWith('.')) continue;
      const f = path.join(this.root, n, 'easel.json'); if (!fs.existsSync(f)) continue;
      const j = readJSON(f, null); if (j && j.id) map[j.id] = path.join(this.root, n);
    }
    this._map = map; return map;
  }
  dir(id) { let d = (this._map || this.scan())[id]; if (!d || !fs.existsSync(d)) d = this.scan()[id]; if (!d) throw new Error('No drawing with id ' + id); return d; }
  find(ref) { // id or exact name
    const map = this._map || this.scan(); if (map[ref]) return ref;
    const hit = this.list().find((x) => x.name.toLowerCase() === String(ref).toLowerCase()); if (hit) return hit.id;
    throw new Error(`No drawing called "${ref}"`);
  }
  list() {
    const map = this.scan();
    return Object.entries(map).map(([id, dir]) => { const j = readJSON(path.join(dir, 'easel.json'), {}); const th = path.join(dir, 'thumb.png'); return { id, name: j.name, w: j.w, h: j.h, layers: (j.layers || []).length, updatedAt: j.updatedAt || 0, createdAt: j.createdAt || 0, thumb: fs.existsSync(th) ? th : null, dir }; }).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  uniqueDir(name) { let base = safe(name), d = path.join(this.root, base), i = 2; while (fs.existsSync(d)) d = path.join(this.root, `${base} ${i++}`); return d; }
  create(doc) { const d = this.uniqueDir(doc.name); fs.mkdirSync(path.join(d, 'layers'), { recursive: true }); fs.mkdirSync(path.join(d, 'refs'), { recursive: true }); writeJSON(path.join(d, 'easel.json'), doc); this._map = null; return d; }
  load(id) {
    const d = this.dir(id); const doc = readJSON(path.join(d, 'easel.json'), null); if (!doc) throw new Error('That drawing couldn’t be read');
    const pngs = {}; for (const L of doc.layers || []) { const f = path.join(d, 'layers', L.id + '.png'); if (L.kind === 'paint' && fs.existsSync(f)) pngs[L.id] = 'data:image/png;base64,' + fs.readFileSync(f).toString('base64'); }
    const log = readJSON(path.join(d, 'timelapse.json'), []);
    return { doc, pngs, log, dir: d };
  }
  // save: doc json, changed paint layers (data URLs), thumbnail, and new timelapse operations
  save(id, { doc, pngs = {}, thumb, logAppend, logReplace }) {
    let d; try { d = this.dir(id); } catch { d = this.create(doc); }
    fs.mkdirSync(path.join(d, 'layers'), { recursive: true });
    for (const [lid, url] of Object.entries(pngs)) fs.writeFileSync(path.join(d, 'layers', lid + '.png'), fromDataUrl(url));
    const keep = new Set((doc.layers || []).map((l) => l.id + '.png'));
    for (const f of fs.readdirSync(path.join(d, 'layers'))) if (!keep.has(f)) { try { fs.unlinkSync(path.join(d, 'layers', f)); } catch {} }
    writeJSON(path.join(d, 'easel.json'), doc);
    if (thumb) fs.writeFileSync(path.join(d, 'thumb.png'), fromDataUrl(thumb));
    if (logReplace) writeJSON(path.join(d, 'timelapse.json'), logReplace);
    else if (logAppend && logAppend.length) { const f = path.join(d, 'timelapse.json'); const cur = readJSON(f, []); writeJSON(f, cur.concat(logAppend)); }
    return { id, dir: d, savedAt: Date.now() };
  }
  rename(id, name) { const f = path.join(this.dir(id), 'easel.json'); const j = readJSON(f, {}); j.name = name; j.updatedAt = Date.now(); writeJSON(f, j); return j; }
  addRef(id, file) {
    const d = this.dir(id); fs.mkdirSync(path.join(d, 'refs'), { recursive: true });
    let base = path.basename(file).replace(/[^\w. -]/g, '_'), out = path.join(d, 'refs', base), i = 2;
    while (fs.existsSync(out)) out = path.join(d, 'refs', base.replace(/(\.[^.]+)?$/, ` ${i++}$1`));
    fs.copyFileSync(file, out); return path.basename(out);
  }
  addRefData(id, name, dataUrl) { const d = this.dir(id); fs.mkdirSync(path.join(d, 'refs'), { recursive: true }); const out = path.join(d, 'refs', safe(name) + '.png'); fs.writeFileSync(out, fromDataUrl(dataUrl)); return path.basename(out); }
  refPath(id, file) { const p = path.join(this.dir(id), 'refs', path.basename(file)); if (!fs.existsSync(p)) throw new Error('Reference not found: ' + file); return p; }

  // characters
  charDir() { const d = path.join(this.root, 'Characters'); fs.mkdirSync(d, { recursive: true }); return d; }
  characters() {
    return fs.readdirSync(this.charDir()).map((n) => { const f = path.join(this.charDir(), n, 'character.json'); const j = readJSON(f, null); if (!j) return null; const s = path.join(this.charDir(), n, 'sheet.png'); return { ...j, sheet: fs.existsSync(s) ? s : null }; }).filter(Boolean).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  character(name) { const c = this.characters().find((x) => x.name.toLowerCase() === String(name).toLowerCase() || x.id === name); if (!c) throw new Error(`No character called "${name}"`); return c; }
  saveCharacter({ name, description = '', palette = [], notes = '', sheet }) {
    if (!name) throw new Error('A character needs a name');
    let existing = null; try { existing = this.character(name); } catch {}
    const d = existing ? path.dirname(path.join(this.charDir(), safe(existing.name), 'x')) : path.join(this.charDir(), safe(name));
    fs.mkdirSync(d, { recursive: true });
    const j = { id: existing ? existing.id : 'c' + Date.now().toString(36), name, description, palette, notes, createdAt: existing ? existing.createdAt : Date.now(), updatedAt: Date.now() };
    writeJSON(path.join(d, 'character.json'), j);
    if (sheet) fs.writeFileSync(path.join(d, 'sheet.png'), fromDataUrl(sheet));
    return { ...j, sheet: fs.existsSync(path.join(d, 'sheet.png')) ? path.join(d, 'sheet.png') : null };
  }
}

module.exports = { Library, readJSON, writeJSON, safe, fromDataUrl };
