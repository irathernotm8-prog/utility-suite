// Datum — online and app sources: web links (CSV, JSON, Excel, published Google / Microsoft sheets), REST APIs with a
// key, and Lumen's ad numbers. Every source comes back as one table: { header: [...], rows: [[...]], info }.
// Runs in the main process (no CORS, the system proxy applies, keys never reach the window).
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { parseDelimited } = require('./formats');

const MAX_ROWS = 150000;
const MAX_BYTES = 80 * 1024 * 1024;

// ------------------------------------------------------------------ links people paste
// A sharing link usually points at a web page, not the data. Turn the common ones into a download link.
function directUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { throw new Error('That isn’t a web address. It should start with https://'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https links are supported');
  const h = u.hostname.toLowerCase();
  // Google Sheets: .../spreadsheets/d/<id>/edit#gid=123  →  export as CSV (the sheet must be shared "anyone with the link" or published)
  let m = u.pathname.match(/^\/spreadsheets\/d\/(e\/)?([A-Za-z0-9_-]+)/);
  if (h === 'docs.google.com' && m) {
    const gid = (u.hash.match(/gid=(\d+)/) || u.search.match(/gid=(\d+)/) || [])[1];
    if (m[1]) return { url: `https://docs.google.com/spreadsheets/d/e/${m[2]}/pub?output=csv${gid ? '&gid=' + gid : ''}`, format: 'csv', note: 'Google Sheets (published)' };
    return { url: `https://docs.google.com/spreadsheets/d/${m[2]}/export?format=csv${gid ? '&gid=' + gid : ''}`, format: 'csv', note: 'Google Sheets' };
  }
  // OneDrive / SharePoint "anyone with the link": ask for the file itself
  if (/(^|\.)1drv\.ms$|onedrive\.live\.com$|sharepoint\.com$/.test(h) && !/download=1/.test(u.search)) {
    u.searchParams.set('download', '1');
    return { url: u.toString(), format: 'auto', note: 'OneDrive / SharePoint' };
  }
  // Dropbox share links
  if (/dropbox\.com$/.test(h)) { u.searchParams.set('dl', '1'); return { url: u.toString(), format: 'auto', note: 'Dropbox' }; }
  // GitHub file page → raw file
  m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
  if (h === 'github.com' && m) return { url: `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`, format: 'auto', note: 'GitHub' };
  return { url: u.toString(), format: 'auto', note: '' };
}

// ------------------------------------------------------------------ JSON → table
// Find the list of records: the path the person gave (data.items, results[0].rows…) or the biggest list of objects.
function getPath(obj, p) {
  if (!p) return obj;
  let cur = obj;
  for (const part of String(p).replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}
function findRecords(json, p) {
  if (p) {
    const v = getPath(json, p);
    if (!Array.isArray(v)) throw new Error(`Nothing is a list at “${p}”`);
    return { records: v, path: p };
  }
  if (Array.isArray(json)) return { records: json, path: '' };
  let best = null;
  const walk = (o, at, depth) => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    for (const [k, v] of Object.entries(o)) {
      const here = at ? `${at}.${k}` : k;
      if (Array.isArray(v) && v.length && v.some((x) => x && typeof x === 'object')) { if (!best || v.length > best.records.length) best = { records: v, path: here }; }
      else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, here, depth + 1);
    }
  };
  walk(json, '', 0);
  if (best) return best;
  // a single object: one row
  if (json && typeof json === 'object') return { records: [json], path: '' };
  throw new Error('The response has no list of records');
}
// {a: {b: 1}, tags: ['x','y']} → {'a.b': 1, tags: 'x, y'}
function flatten(rec, prefix = '', out = {}, depth = 0) {
  if (rec == null || typeof rec !== 'object') { out[prefix || 'value'] = rec; return out; }
  for (const [k, v] of Object.entries(rec)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && depth < 3) flatten(v, key, out, depth + 1);
    else if (Array.isArray(v)) out[key] = v.every((x) => x == null || typeof x !== 'object') ? v.join(', ') : JSON.stringify(v);
    else if (v && typeof v === 'object') out[key] = JSON.stringify(v);
    else out[key] = v;
  }
  return out;
}
const cell = (v) => (v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? String(v) : String(v));
function recordsToTable(records, fields) {
  const flat = records.map((r) => flatten(r));
  const header = [];
  const seen = new Set();
  for (const f of flat) for (const k of Object.keys(f)) if (!seen.has(k)) { seen.add(k); header.push(k); }
  const cols = fields && fields.length ? fields.filter((f) => seen.has(f)) : header;
  return { header: cols, rows: flat.map((f) => cols.map((c) => cell(f[c]))) };
}
function jsonToTable(json, o = {}) {
  const { records, path: at } = findRecords(json, o.recordsPath);
  const t = recordsToTable(records, o.fields);
  return { ...t, info: { recordsPath: at } };
}
function csvToTable(text, delim) {
  const rows = parseDelimited(String(text).replace(/^﻿/, ''), delim || null).filter((r) => r.some((v) => String(v).trim() !== ''));
  if (!rows.length) return { header: [], rows: [] };
  const width = Math.max(...rows.slice(0, 500).map((r) => r.length));
  const header = rows[0].map((h, i) => String(h).trim() || `Column ${i + 1}`);
  while (header.length < width) header.push(`Column ${header.length + 1}`);
  return { header, rows: rows.slice(1, MAX_ROWS + 1).map((r) => header.map((_, i) => (r[i] == null ? '' : String(r[i])))) };
}

// ------------------------------------------------------------------ fetching
// {{secret:Name}} in a header, query value or body is swapped for the stored key at the last moment
function fill(s, secrets) {
  return String(s == null ? '' : s).replace(/\{\{\s*secret:([^}]+?)\s*\}\}/g, (_, n) => {
    const v = secrets(n.trim());
    if (v == null || v === '') throw new Error(`The key “${n.trim()}” isn’t saved on this computer. Add it in Sources › Keys.`);
    return v;
  });
}
const hide = (s, secrets, names) => { let out = String(s); for (const n of names) { const v = secrets(n); if (v) out = out.split(v).join('••••'); } return out; };

async function fetchBuf(fetchImpl, url, init = {}, timeoutMs = 60000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  let res;
  try { res = await fetchImpl(url, { ...init, signal: ac.signal, redirect: 'follow' }); }
  catch (e) { throw new Error(e.name === 'AbortError' ? 'The site took too long to answer' : `Couldn’t reach the site (${e.cause && e.cause.code ? e.cause.code : e.message})`); }
  finally { clearTimeout(t); }
  const len = +res.headers.get('content-length') || 0;
  if (len > MAX_BYTES) throw new Error('That file is too big (over 80 MB)');
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok) {
    const txt = buf.toString('utf8').slice(0, 300).replace(/\s+/g, ' ');
    const why = res.status === 401 || res.status === 403 ? 'the site said you aren’t allowed in (check the key, or that the link is shared)' : res.status === 404 ? 'nothing is at that address' : res.status === 429 ? 'too many requests; try again later' : `error ${res.status}`;
    const e = new Error(`${why}${txt ? ` · ${txt}` : ''}`); e.status = res.status; throw e;
  }
  return { buf, type: (res.headers.get('content-type') || '').toLowerCase(), headers: res.headers, url: res.url || url };
}

function sniff(buf, type, url, want) {
  if (want && want !== 'auto') return want;
  if (buf[0] === 0x50 && buf[1] === 0x4b) return 'xlsx';
  if (/json/.test(type)) return 'json';
  if (/csv|tab-separated/.test(type)) return /tab/.test(type) ? 'tsv' : 'csv';
  const head = buf.slice(0, 400).toString('utf8').trimStart();
  if (head[0] === '{' || head[0] === '[') return 'json';
  if (/^<!doctype html|^<html/i.test(head)) return 'html';
  if (/\.tsv(\?|$)/i.test(url)) return 'tsv';
  return 'csv';
}

// Web link: any URL serving CSV / TSV / JSON / Excel
async function fetchUrl(src, { fetchImpl = globalThis.fetch, secrets = () => null, importXlsx } = {}) {
  const d = directUrl(fill(src.url, secrets));
  const headers = {};
  for (const [k, v] of Object.entries(src.headers || {})) if (k) headers[k] = fill(v, secrets);
  const r = await fetchBuf(fetchImpl, d.url, { headers: { 'User-Agent': 'Datum', ...headers } });
  const fmt = sniff(r.buf, r.type, d.url, src.format && src.format !== 'auto' ? src.format : d.format !== 'auto' ? d.format : null);
  if (fmt === 'html') throw new Error(d.note ? `${d.note} sent a web page instead of the data. Share the file so “anyone with the link” can view it${d.note.startsWith('Google') ? ', or use File › Share › Publish to web › CSV' : ''}.` : 'That address is a web page, not data. Use the link to a .csv, .json or .xlsx file (or an API).');
  let t;
  if (fmt === 'json') t = jsonToTable(JSON.parse(r.buf.toString('utf8')), src);
  else if (fmt === 'xlsx') {
    if (!importXlsx) throw new Error('Excel links need the app');
    t = await importXlsx(r.buf, src);
  } else t = csvToTable(r.buf.toString('utf8'), fmt === 'tsv' ? '\t' : null);
  return { ...t, info: { ...(t.info || {}), format: fmt, via: d.note, bytes: r.buf.length } };
}

// REST API: method, URL, query, headers and body (with {{secret:…}} keys), the records path, and paging
async function fetchApi(src, { fetchImpl = globalThis.fetch, secrets = () => null } = {}) {
  const names = [];
  const sec = (n) => { names.push(n); return secrets(n); };
  const method = (src.method || 'GET').toUpperCase();
  const pg = src.paging || { mode: 'none' };
  const maxPages = Math.max(1, Math.min(200, +pg.maxPages || 20));
  const all = [];
  let url = null, page = +pg.start || (pg.mode === 'offset' ? 0 : 1), cursor = null, pages = 0, lastPath = '';
  const build = () => {
    const u = new URL(fill(src.url, sec));
    for (const [k, v] of Object.entries(src.query || {})) if (k) u.searchParams.set(k, fill(v, sec));
    if (pg.mode === 'page') { u.searchParams.set(pg.param || 'page', String(page)); if (pg.sizeParam) u.searchParams.set(pg.sizeParam, String(pg.size || 100)); }
    if (pg.mode === 'offset') { u.searchParams.set(pg.param || 'offset', String(page)); if (pg.sizeParam) u.searchParams.set(pg.sizeParam, String(pg.size || 100)); }
    if (pg.mode === 'cursor' && cursor) u.searchParams.set(pg.param || 'cursor', cursor);
    return u.toString();
  };
  try {
    for (;;) {
      const target = url || build();
      const headers = { Accept: 'application/json', 'User-Agent': 'Datum' };
      for (const [k, v] of Object.entries(src.headers || {})) if (k) headers[k] = fill(v, sec);
      let body;
      if (method !== 'GET' && method !== 'HEAD' && src.body) { body = fill(src.body, sec); if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json'; }
      const r = await fetchBuf(fetchImpl, target, { method, headers, body });
      let json;
      try { json = JSON.parse(r.buf.toString('utf8')); } catch { throw new Error('The API didn’t answer with JSON'); }
      const { records, path: at } = findRecords(json, src.recordsPath);
      lastPath = at;
      all.push(...records);
      pages++;
      if (all.length >= MAX_ROWS || pages >= maxPages || !records.length) break;
      if (pg.mode === 'page') page++;
      else if (pg.mode === 'offset') page += records.length;
      else if (pg.mode === 'cursor') { cursor = getPath(json, pg.cursorPath || 'next_cursor'); if (!cursor) break; }
      else if (pg.mode === 'link') {
        let next = pg.nextPath ? getPath(json, pg.nextPath) : null;
        if (!next) { const lh = r.headers.get('link') || ''; const m = lh.match(/<([^>]+)>\s*;\s*rel="?next"?/i); next = m && m[1]; }
        if (!next) break;
        url = new URL(next, target).toString();
      } else break;
      if (pg.mode === 'page' && pg.size && records.length < +pg.size) break;
    }
  } catch (e) { throw new Error(hide(e.message, secrets, names)); }
  const t = recordsToTable(all.slice(0, MAX_ROWS), src.fields);
  return { ...t, info: { pages, recordsPath: lastPath } };
}

// ------------------------------------------------------------------ Lumen (the suite's ads app)
// Read-only, straight from Lumen's own database on this computer, so it works whether or not Lumen is open.
function lumenDbPath() {
  if (process.env.LUMEN_DB) return process.env.LUMEN_DB;
  const base = process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support')
    : process.platform === 'win32' ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'))
    : (process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'));
  return path.join(base, 'Lumen', 'lumen.db');
}
function openLumen() {
  const fp = lumenDbPath();
  if (!fs.existsSync(fp)) throw new Error('Lumen isn’t set up on this computer (no Lumen data found). Install Lumen from Utility Hub and connect an ad account first.');
  const { DatabaseSync } = require('node:sqlite');
  return new DatabaseSync(fp, { readOnly: true });
}
const SOURCE_NAMES = { meta: 'Meta Ads', 'google-ads': 'Google Ads', ga4: 'GA4', youtube: 'YouTube', salesforce: 'Salesforce', demo: 'Demo' };
function lumenInfo() {
  const db = openLumen();
  try {
    const ws = db.prepare('SELECT id, name, demo FROM workspaces ORDER BY created_at').all().map((w) => ({ ...w }));
    const conns = db.prepare('SELECT id, workspace_id, kind, label, last_sync, status FROM connections').all().map((c) => ({ ...c }));
    const range = db.prepare('SELECT workspace_id, MIN(date) a, MAX(date) b, COUNT(*) n FROM facts GROUP BY workspace_id').all().map((r) => ({ ...r }));
    const metrics = db.prepare('SELECT workspace_id, source, metric, COUNT(*) n FROM series GROUP BY workspace_id, source, metric').all().map((r) => ({ ...r }));
    return {
      path: lumenDbPath(),
      workspaces: ws.map((w) => ({ id: w.id, name: w.name, demo: !!w.demo, connections: conns.filter((c) => c.workspace_id === w.id).map((c) => ({ id: c.id, kind: c.kind, source: SOURCE_NAMES[c.kind] || c.kind, label: c.label, lastSync: c.last_sync, status: c.status })), facts: range.find((r) => r.workspace_id === w.id) || null, metrics: metrics.filter((m) => m.workspace_id === w.id).map((m) => ({ source: m.source, metric: m.metric, rows: m.n })) })),
    };
  } finally { db.close(); }
}
const isoDay = (d) => d.toISOString().slice(0, 10);
function lumenWindow(o) {
  if (o.from || o.to) return [o.from || '0000-01-01', o.to || '9999-12-31'];
  const days = Math.max(1, +o.days || 90);
  const end = new Date(); const start = new Date(end.getTime() - (days - 1) * 864e5);
  return [isoDay(start), isoDay(end)];
}
// what: 'campaigns' (daily spend, impressions, clicks, results, revenue per campaign) or 'metrics' (GA4 / YouTube / Salesforce series)
function fetchLumen(src) {
  const db = openLumen();
  try {
    const ws = src.workspace || (db.prepare('SELECT id FROM workspaces WHERE demo = 0 ORDER BY created_at').get() || db.prepare('SELECT id FROM workspaces ORDER BY created_at').get() || {}).id;
    if (!ws) throw new Error('Lumen has no workspace yet');
    const [a, b] = lumenWindow(src);
    const srcs = (src.sources || []).filter(Boolean);
    const inSrc = srcs.length ? ` AND source IN (${srcs.map(() => '?').join(',')})` : '';
    if ((src.what || 'campaigns') === 'metrics') {
      const rows = db.prepare(`SELECT date, source, metric, dim, value FROM series WHERE workspace_id = ? AND date BETWEEN ? AND ?${inSrc} ORDER BY date, source, metric, dim`).all(ws, a, b, ...srcs);
      return { header: ['Date', 'Source', 'Metric', 'Breakdown', 'Value'], rows: rows.map((r) => [r.date, SOURCE_NAMES[r.source] || r.source, r.metric, r.dim || '', cell(r.value)]), info: { workspace: ws, from: a, to: b } };
    }
    const rows = db.prepare(`SELECT date, source, campaign_name, campaign_id, spend, impressions, clicks, conversions, revenue FROM facts WHERE workspace_id = ? AND date BETWEEN ? AND ?${inSrc} ORDER BY date, source, campaign_name`).all(ws, a, b, ...srcs);
    return { header: ['Date', 'Platform', 'Campaign', 'Campaign ID', 'Spend', 'Impressions', 'Clicks', 'Results', 'Revenue'], rows: rows.map((r) => [r.date, SOURCE_NAMES[r.source] || r.source, r.campaign_name, r.campaign_id, cell(Math.round(r.spend * 100) / 100), cell(r.impressions), cell(r.clicks), cell(r.conversions), cell(Math.round(r.revenue * 100) / 100)]), info: { workspace: ws, from: a, to: b } };
  } finally { db.close(); }
}

// one call for every kind (files and folders are read by the window's own importer)
async function fetchSource(src, deps = {}) {
  if (src.kind === 'url') return fetchUrl(src, deps);
  if (src.kind === 'api') return fetchApi(src, deps);
  if (src.kind === 'lumen') return fetchLumen(src);
  throw new Error(`Unknown source kind ${src.kind}`);
}

module.exports = { directUrl, findRecords, flatten, recordsToTable, jsonToTable, csvToTable, fetchUrl, fetchApi, fetchLumen, lumenInfo, lumenDbPath, fetchSource, getPath };
