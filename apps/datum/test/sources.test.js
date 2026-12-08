// Sources and the data library: links, JSON → table, paging, keys, Lumen and snapshots. No network: a local server.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../lib/sources');
const L = require('../lib/library');

const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `datum-${n}-`));

test('sharing links become download links', () => {
  assert.match(S.directUrl('https://docs.google.com/spreadsheets/d/abc123/edit#gid=77').url, /\/d\/abc123\/export\?format=csv&gid=77$/);
  assert.match(S.directUrl('https://docs.google.com/spreadsheets/d/e/2PACX-1x/pubhtml').url, /\/d\/e\/2PACX-1x\/pub\?output=csv$/);
  assert.match(S.directUrl('https://github.com/me/repo/blob/main/data/sales.csv').url, /^https:\/\/raw\.githubusercontent\.com\/me\/repo\/main\/data\/sales\.csv$/);
  assert.match(S.directUrl('https://www.dropbox.com/s/x/a.csv?dl=0').url, /dl=1/);
  assert.match(S.directUrl('https://contoso.sharepoint.com/:x:/g/abc').url, /download=1/);
  assert.throws(() => S.directUrl('file:///etc/passwd'));
  assert.throws(() => S.directUrl('not a link'));
});

test('JSON: finds the records, flattens nested fields', () => {
  const t = S.jsonToTable({ meta: { n: 2 }, data: { items: [{ id: 1, name: 'A', geo: { city: 'Houston' }, tags: ['x', 'y'] }, { id: 2, name: 'B', extra: true }] } });
  assert.deepStrictEqual(t.header, ['id', 'name', 'geo.city', 'tags', 'extra']);
  assert.deepStrictEqual(t.rows[0], ['1', 'A', 'Houston', 'x, y', '']);
  assert.deepStrictEqual(t.rows[1], ['2', 'B', '', '', 'TRUE']);
  assert.strictEqual(t.info.recordsPath, 'data.items');
  assert.deepStrictEqual(S.jsonToTable([{ a: 1 }], { fields: ['a'] }).rows, [['1']]);
  assert.throws(() => S.jsonToTable({ x: 1 }, { recordsPath: 'nope' }), /Nothing is a list/);
});

test('CSV: header, quotes, blank lines, BOM', () => {
  const t = S.csvToTable('\uFEFFName,Amount,Note\n"Smith, J",10,"line1\nline2"\n\n,5,\n');
  assert.deepStrictEqual(t.header, ['Name', 'Amount', 'Note']);
  assert.strictEqual(t.rows.length, 2);
  assert.strictEqual(t.rows[0][0], 'Smith, J');
  assert.strictEqual(t.rows[0][2], 'line1\nline2');
});

function server(handler) {
  return new Promise((resolve) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => resolve({ s, base: `http://127.0.0.1:${s.address().port}` })); });
}

test('web links: CSV, JSON, a web page instead of data, errors', async () => {
  const { s, base } = await server((req, res) => {
    if (req.url === '/a.csv') { res.setHeader('content-type', 'text/csv'); return res.end('Week,Sign-ups\n2026-11-02,10\n2026-11-09,14\n'); }
    if (req.url === '/a.json') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ rows: [{ w: 1 }, { w: 2 }] })); }
    if (req.url === '/page') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><html></html>'); }
    if (req.url === '/key') { res.statusCode = req.headers['x-key'] === 'sekret' ? 200 : 401; return res.end(res.statusCode === 200 ? 'a\n1\n' : 'denied'); }
    res.statusCode = 404; res.end('no');
  });
  try {
    const a = await S.fetchUrl({ url: `${base}/a.csv` });
    assert.deepStrictEqual(a.header, ['Week', 'Sign-ups']); assert.strictEqual(a.rows.length, 2); assert.strictEqual(a.info.format, 'csv');
    const b = await S.fetchUrl({ url: `${base}/a.json` });
    assert.deepStrictEqual(b.rows, [['1'], ['2']]);
    await assert.rejects(S.fetchUrl({ url: `${base}/page` }), /web page/);
    await assert.rejects(S.fetchUrl({ url: `${base}/missing` }), /nothing is at that address/);
    const secrets = (n) => (n === 'Key' ? 'sekret' : null);
    const c = await S.fetchUrl({ url: `${base}/key`, headers: { 'X-Key': '{{secret:Key}}' } }, { secrets });
    assert.strictEqual(c.rows.length, 1);
    await assert.rejects(S.fetchUrl({ url: `${base}/key`, headers: { 'X-Key': '{{secret:Other}}' } }, { secrets }), /isn’t saved/);
  } finally { s.close(); }
});

test('APIs: page, cursor and next-link paging; keys never appear in errors', async () => {
  const data = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, v: (i + 1) * 2 }));
  const { s, base } = await server((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'application/json');
    if (u.pathname === '/paged') { const p = +u.searchParams.get('page'), n = +u.searchParams.get('per'); return res.end(JSON.stringify({ items: data.slice((p - 1) * n, p * n) })); }
    if (u.pathname === '/cursor') { const c = +(u.searchParams.get('after') || 0); return res.end(JSON.stringify({ data: data.slice(c, c + 10), next: c + 10 < data.length ? String(c + 10) : null })); }
    if (u.pathname === '/link') { const c = +(u.searchParams.get('o') || 0); return res.end(JSON.stringify({ results: data.slice(c, c + 10), links: { next: c + 10 < data.length ? `/link?o=${c + 10}` : null } })); }
    if (u.pathname === '/auth') { res.statusCode = 403; return res.end(JSON.stringify({ error: 'bad token ' + req.headers.authorization })); }
    res.statusCode = 404; res.end('{}');
  });
  try {
    const a = await S.fetchApi({ url: `${base}/paged`, paging: { mode: 'page', param: 'page', sizeParam: 'per', size: 10 } });
    assert.strictEqual(a.rows.length, 25); assert.strictEqual(a.info.pages, 3);
    const b = await S.fetchApi({ url: `${base}/cursor`, paging: { mode: 'cursor', param: 'after', cursorPath: 'next' } });
    assert.strictEqual(b.rows.length, 25);
    const c = await S.fetchApi({ url: `${base}/link`, recordsPath: 'results', paging: { mode: 'link', nextPath: 'links.next' } });
    assert.strictEqual(c.rows.length, 25); assert.deepStrictEqual(c.header, ['id', 'v']);
    const secrets = (n) => (n === 'Token' ? 'tok-123456' : null);
    await assert.rejects(S.fetchApi({ url: `${base}/auth`, headers: { Authorization: 'Bearer {{secret:Token}}' } }, { secrets }), (e) => /allowed/.test(e.message) && !e.message.includes('tok-123456'));
  } finally { s.close(); }
});

test('Lumen: campaigns and metrics read from its database', { skip: (() => { try { require('node:sqlite'); return false; } catch { return 'node:sqlite not available'; } })() }, () => {
  const { DatabaseSync } = require('node:sqlite');
  const dir = tmp('lumen');
  const fp = path.join(dir, 'lumen.db');
  const db = new DatabaseSync(fp);
  db.exec(`CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT, demo INTEGER, created_at TEXT);
    CREATE TABLE connections (id TEXT, workspace_id TEXT, kind TEXT, label TEXT, config TEXT, status TEXT, last_sync TEXT, last_error TEXT);
    CREATE TABLE facts (workspace_id TEXT, source TEXT, connection_id TEXT, campaign_id TEXT, campaign_name TEXT, date TEXT, spend REAL, impressions INTEGER, clicks INTEGER, conversions REAL, revenue REAL);
    CREATE TABLE series (workspace_id TEXT, source TEXT, connection_id TEXT, metric TEXT, dim TEXT, date TEXT, value REAL);`);
  db.prepare('INSERT INTO workspaces VALUES (?,?,?,?)').run('w1', 'Lyte', 0, '2026-01-01');
  db.prepare('INSERT INTO connections VALUES (?,?,?,?,?,?,?,?)').run('c1', 'w1', 'meta', 'Main account', '{}', 'ok', '2026-12-01', null);
  db.prepare('INSERT INTO facts VALUES (?,?,?,?,?,?,?,?,?,?,?)').run('w1', 'meta', 'c1', 'k1', 'Sinton Sales', '2026-12-01', 12.345, 1000, 20, 2, 0);
  db.prepare('INSERT INTO facts VALUES (?,?,?,?,?,?,?,?,?,?,?)').run('w1', 'meta', 'c1', 'k1', 'Sinton Sales', '2020-01-01', 1, 1, 1, 1, 0);
  db.prepare('INSERT INTO series VALUES (?,?,?,?,?,?,?)').run('w1', 'ga4', 'c2', 'sessions', '', '2026-12-01', 345);
  db.close();
  process.env.LUMEN_DB = fp;
  try {
    const info = S.lumenInfo();
    assert.strictEqual(info.workspaces[0].connections[0].source, 'Meta Ads');
    const a = S.fetchLumen({ kind: 'lumen', from: '2026-11-01', to: '2026-12-31' });
    assert.deepStrictEqual(a.header.slice(0, 3), ['Date', 'Platform', 'Campaign']);
    assert.deepStrictEqual(a.rows, [['2026-12-01', 'Meta Ads', 'Sinton Sales', 'k1', '12.35', '1000', '20', '2', '0']]);
    const b = S.fetchLumen({ kind: 'lumen', what: 'metrics', from: '2026-11-01' });
    assert.deepStrictEqual(b.rows[0], ['2026-12-01', 'GA4', 'sessions', '', '345']);
  } finally { delete process.env.LUMEN_DB; }
});

test('library: snapshots only when data changed, history, read back', async () => {
  const root = path.join(tmp('lib'), 'Datum Library');
  const lib = L.create(() => root);
  const t1 = { header: ['A', 'B'], rows: [['1', 'x, "y"'], ['2', '']] };
  const r1 = await lib.snapshot('s1', 'Weekly sign-ups', t1, { kind: 'url' });
  assert.ok(r1.saved);
  const r2 = await lib.snapshot('s1', 'Weekly sign-ups', t1);
  assert.ok(!r2.saved);
  await new Promise((r) => setTimeout(r, 1100));
  const r3 = await lib.snapshot('s1', 'Renamed', { header: ['A', 'B'], rows: [['3', '']] });
  assert.ok(r3.saved);
  const l = await lib.list('s1');
  assert.strictEqual(l.snapshots.length, 2);
  assert.ok(l.dir.endsWith('Weekly sign-ups'));
  const back = await lib.read('s1', l.snapshots[1].file);
  assert.deepStrictEqual(back.header, ['A', 'B']);
  assert.deepStrictEqual(back.rows, t1.rows);
  await assert.rejects(lib.read('s1', '../x.csv'));
});
