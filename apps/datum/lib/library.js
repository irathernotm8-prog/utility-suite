// Datum — the data library: every time a source refreshes and its data changed, a dated CSV snapshot is kept in
// <library>/<source>/2026-12-08 0915.csv. That is the source's history: week-over-week comparisons, "what changed
// since Monday", and putting back an older version all read from here. Plain CSV files, so the folder can live in
// OneDrive and nothing is locked into Datum.
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { parseDelimited } = require('./formats');

const KEEP = 500; // snapshots per source

const slug = (s) => String(s || 'Source').replace(/[\\/:*?"<>|#%]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Source';
const q = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const toCsv = (t) => [t.header, ...t.rows].map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
const stamp = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
const fromStamp = (f) => { const m = f.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2})(\d{2})(\d{2})?/); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime() : 0; };

function create(rootFn) {
  const root = () => rootFn();
  // a source's folder is found by its id (stored in source.json), so renaming the source never loses its history
  async function dirFor(id, name, make) {
    const r = root();
    if (!fs.existsSync(r)) { if (!make) return null; await fsp.mkdir(r, { recursive: true }); }
    for (const d of await fsp.readdir(r, { withFileTypes: true }).catch(() => [])) {
      if (!d.isDirectory()) continue;
      try { const m = JSON.parse(await fsp.readFile(path.join(r, d.name, 'source.json'), 'utf8')); if (m.id === id) return path.join(r, d.name); } catch {}
    }
    if (!make) return null;
    let base = slug(name), dir = path.join(r, base), i = 2;
    while (fs.existsSync(dir)) dir = path.join(r, `${base} (${i++})`);
    await fsp.mkdir(dir, { recursive: true });
    return dir;
  }

  // keep a snapshot when the data changed; returns { saved, file, rows, changed }
  async function snapshot(id, name, table, meta = {}) {
    const csv = toCsv(table);
    const hash = crypto.createHash('sha1').update(csv).digest('hex');
    const dir = await dirFor(id, name, true);
    const mf = path.join(dir, 'source.json');
    let m = {};
    try { m = JSON.parse(await fsp.readFile(mf, 'utf8')); } catch {}
    if (m.lastHash === hash) {
      m.checkedAt = Date.now();
      await fsp.writeFile(mf, JSON.stringify(m, null, 2));
      return { saved: false, file: m.lastFile, rows: table.rows.length, changed: false };
    }
    let file = `${stamp()}.csv`;
    for (let i = 2; fs.existsSync(path.join(dir, file)); i++) file = `${stamp()}-${i}.csv`;
    const tmp = path.join(dir, `.${file}.tmp`);
    await fsp.writeFile(tmp, '﻿' + csv, 'utf8');
    await fsp.rename(tmp, path.join(dir, file));
    Object.assign(m, { id, name, kind: meta.kind || m.kind, lastHash: hash, lastFile: file, checkedAt: Date.now(), columns: table.header });
    await fsp.writeFile(mf, JSON.stringify(m, null, 2));
    // trim the oldest beyond KEEP
    const all = (await fsp.readdir(dir)).filter((f) => /\.csv$/i.test(f)).sort();
    for (const f of all.slice(0, Math.max(0, all.length - KEEP))) await fsp.unlink(path.join(dir, f)).catch(() => {});
    return { saved: true, file, rows: table.rows.length, changed: true };
  }

  async function list(id) {
    const dir = await dirFor(id, '', false);
    if (!dir) return { dir: null, snapshots: [] };
    const out = [];
    for (const f of (await fsp.readdir(dir)).filter((x) => /\.csv$/i.test(x)).sort().reverse()) {
      const st = await fsp.stat(path.join(dir, f)).catch(() => null);
      if (st) out.push({ file: f, at: fromStamp(f) || st.mtimeMs, mtime: st.mtimeMs, bytes: st.size });
    }
    // newest first (two snapshots in the same second: the later write wins)
    out.sort((a, b) => b.at - a.at || b.mtime - a.mtime);
    return { dir, snapshots: out.map(({ mtime, ...x }) => x) };
  }

  async function read(id, file) {
    const dir = await dirFor(id, '', false);
    if (!dir || !/^[\w .()-]+\.csv$/i.test(file)) throw new Error('No such snapshot');
    const rows = parseDelimited((await fsp.readFile(path.join(dir, file), 'utf8')).replace(/^﻿/, ''), ',').filter((r) => r.some((v) => v !== ''));
    return { header: rows[0] || [], rows: rows.slice(1), at: fromStamp(file) };
  }

  return { snapshot, list, read, root, toCsv };
}

module.exports = { create, toCsv, slug };
