// Sources (2.1): web link, API with a key and paging, Lumen, keep-every-pull, history, schedule, migration, Present.
const http = require('http'); const fs = require('fs'); const path = require('path');
let server, pull = 0;
const W = (ms) => `await new Promise((r) => setTimeout(r, ${ms}));`;
const until = (cond, ms = 8000) => `{ const t0 = Date.now(); while (!(${cond}) && Date.now() - t0 < ${ms}) await new Promise((r) => setTimeout(r, 100)); }`;
module.exports = {
  async setup(ctx) {
    const { app } = require('electron');
    const ud = app.getPath('userData');
    fs.mkdirSync(ud, { recursive: true });
    fs.writeFileSync(path.join(ud, 'datum-settings.json'), JSON.stringify({ libraryDir: path.join(ctx.OUT, 'library') }));
    // a fake Lumen database
    const { DatabaseSync } = require('node:sqlite');
    const fp = path.join(ctx.OUT, 'lumen.db'); try { fs.unlinkSync(fp); } catch {}
    const db = new DatabaseSync(fp);
    db.exec(`CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT, demo INTEGER, created_at TEXT);
      CREATE TABLE connections (id TEXT, workspace_id TEXT, kind TEXT, label TEXT, config TEXT, status TEXT, last_sync TEXT, last_error TEXT);
      CREATE TABLE facts (workspace_id TEXT, source TEXT, connection_id TEXT, campaign_id TEXT, campaign_name TEXT, date TEXT, spend REAL, impressions INTEGER, clicks INTEGER, conversions REAL, revenue REAL);
      CREATE TABLE series (workspace_id TEXT, source TEXT, connection_id TEXT, metric TEXT, dim TEXT, date TEXT, value REAL);`);
    db.prepare('INSERT INTO workspaces VALUES (?,?,?,?)').run('w1', 'Marketing', 0, '2026-01-01');
    db.prepare('INSERT INTO connections VALUES (?,?,?,?,?,?,?,?)').run('c1', 'w1', 'meta', 'Main', '{}', 'ok', null, null);
    db.prepare('INSERT INTO connections VALUES (?,?,?,?,?,?,?,?)').run('c2', 'w1', 'google-ads', 'Search', '{}', 'ok', null, null);
    const ins = db.prepare('INSERT INTO facts VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    const today = new Date();
    for (let d = 0; d < 60; d++) {
      const day = new Date(today.getTime() - d * 864e5).toISOString().slice(0, 10);
      ins.run('w1', 'meta', 'c1', 'm1', 'Sinton Sales', day, 40 + (d % 7) * 3, 5000 + d * 10, 90 + (d % 5), 3 + (d % 3), 0);
      ins.run('w1', 'meta', 'c1', 'm2', 'Beeville Awareness', day, 25, 9000, 60, 1, 0);
      ins.run('w1', 'google-ads', 'c2', 'g1', 'Brand Search', day, 30, 1200, 140, 6, 0);
    }
    db.close();
    process.env.LUMEN_DB = fp;
    // a fake website + API
    const orders = Array.from({ length: 57 }, (_, i) => ({ id: 1000 + i, created: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`, market: ['Sinton', 'Beeville', 'Marshall', 'Uvalde'][i % 4], plan: i % 3 ? '500 Mbps' : '1 Gig', amount: 50 + (i % 4) * 20, customer: { tier: i % 5 ? 'Residential' : 'Business' } }));
    server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/weekly.csv') { res.setHeader('content-type', 'text/csv'); return res.end('Week,Market,Sign-ups,Spend\n2026-11-02,Sinton,10,400\n2026-11-02,Beeville,7,250\n2026-11-09,Sinton,14,420\n2026-11-09,Beeville,9,260\n2026-11-16,Sinton,12,410\n2026-11-16,Beeville,11,270\n'); }
      if (u.pathname === '/counts.json') { pull++; res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ markets: [{ market: 'Sinton', active: 400 + pull * 5 }, { market: 'Beeville', active: 300 + pull * 3 }] })); }
      if (u.pathname === '/api/orders') {
        if (req.headers.authorization !== 'Bearer test-key-123') { res.statusCode = 401; return res.end('{"error":"no"}'); }
        const p = +u.searchParams.get('page') || 1, n = +u.searchParams.get('per_page') || 20;
        res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: orders.slice((p - 1) * n, p * n), page: p }));
      }
      res.statusCode = 404; res.end('nope');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    ctx.base = `http://127.0.0.1:${server.address().port}`;
  },
  teardown() { server && server.close(); },
  steps: [
    { name: 'new', js: `D.state.dirty = false; await D.io.newProject('blank'); return D.project().sheets.length` },
    { name: 'url-ui', js: `D.sources.add('url'); ${W(400)} const m = document.querySelector('.modal'); const ins = m.querySelectorAll('input.input'); ins[0].value = 'Weekly'; ins[0].dispatchEvent(new Event('input')); ins[1].value = __ctx.base + '/weekly.csv'; ins[1].dispatchEvent(new Event('input')); [...m.querySelectorAll('button')].find((b) => /Preview/.test(b.textContent)).click(); ${until("document.querySelector('.src-preview')")} return document.querySelector('.src-preview') ? document.querySelector('.src-preview').innerText.split('\\n')[0] : 'FAIL no preview: ' + m.innerText.slice(0, 300)`, shot: true },
    { name: 'url-create', js: `[...document.querySelectorAll('.modal button')].find((b) => /Create/.test(b.textContent)).click(); ${until("D.project().sheets.some((s) => s.type === 'dash')", 10000)} const s = D.project().sheets.find((x) => x.name === 'Weekly'); if (!s) return 'FAIL no sheet'; return s.feed.kind + ' rows ' + s.feed.rows + ' cells ' + s.cells[1].slice(0, 4).join('|') + ' dash ' + D.project().sheets.filter((x) => x.type === 'dash').length`, wait: 1500, shot: true },
    { name: 'api-key', js: `await window.native.sources.setKey('Orders API', 'test-key-123'); const ks = await window.native.sources.keys(); return ks.map((k) => k.name + ' ' + k.hint).join(',')` },
    { name: 'api', js: `const s = D.app.addSheet('data', { activate: false, name: 'Orders' }); s.feed = { id: D.uid(), kind: 'api', method: 'GET', url: __ctx.base + '/api/orders', headers: { Authorization: 'Bearer {{secret:Orders API}}' }, query: {}, paging: { mode: 'page', param: 'page', sizeParam: 'per_page', size: 20 }, schedule: '1h', history: true }; const ok = await D.sources.refresh(s); return ok ? s.feed.rows + ' rows · ' + s.cells[0].slice(0, 6).join('|') : 'FAIL ' + s.feed.lastError` },
    { name: 'api-badkey', js: `const s = D.project().sheets.find((x) => x.name === 'Orders'); const keep = s.feed.headers.Authorization; s.feed.headers.Authorization = 'Bearer {{secret:Missing}}'; const ok = await D.sources.refresh(s, { quiet: true }); s.feed.headers.Authorization = keep; return ok === false && /isn’t saved/.test(s.feed.lastError) && s.feed.rows === 57 ? 'kept rows: ' + s.feed.lastError : 'FAIL ' + ok + ' ' + s.feed.lastError` },
    { name: 'lumen', js: `const info = await window.native.sources.lumenInfo(); const s = D.app.addSheet('data', { activate: false, name: 'Ads' }); s.feed = { id: D.uid(), kind: 'lumen', what: 'campaigns', days: 30, schedule: 'open', history: true }; const ok = await D.sources.refresh(s); return ok ? info.workspaces[0].connections.map((c) => c.source).join('+') + ' · ' + s.feed.rows + ' rows · ' + s.cells[0].slice(0, 9).join('|') : 'FAIL ' + s.feed.lastError` },
    { name: 'append', js: `const s = D.app.addSheet('data', { activate: false, name: 'Active customers' }); s.feed = { id: D.uid(), kind: 'url', url: __ctx.base + '/counts.json', mode: 'append', schedule: 'daily', at: '07:00', history: true }; await D.sources.refresh(s, { quiet: true }); await D.sources.refresh(s, { quiet: true }); const rows = s.cells.slice(0, 4).map((r) => r.slice(0, 3).join('|')); return s.feed.rows === 2 && rows[0].startsWith('Pulled') ? 'same day replaced: ' + rows.join(' / ') : 'FAIL ' + s.feed.rows + ' ' + rows.join(' / ')` },
    { name: 'append-older', js: `const s = D.project().sheets.find((x) => x.name === 'Active customers'); s.cells[1][0] = '2026-12-01'; s.cells[2][0] = '2026-12-01'; await D.sources.refresh(s, { quiet: true }); return s.feed.rows === 4 ? 'kept older pull: ' + s.cells.slice(1, 5).map((r) => r.slice(0, 3).join('|')).join(' / ') : 'FAIL ' + s.feed.rows` },
    { name: 'due', js: `const S = D.sources; const now = new Date(2026, 11, 7, 9, 0).getTime(); const daily = { kind: 'url', schedule: 'daily', at: '08:00', lastRun: new Date(2026, 11, 7, 7, 0).getTime() }; const weekly = { kind: 'url', schedule: 'weekly', day: 1, at: '08:00', lastRun: new Date(2026, 11, 6, 9, 0).getTime() }; const hourly = { kind: 'api', schedule: '1h', lastRun: now - 30 * 60e3 }; const r = [S.due(daily, now), S.due({ ...daily, lastRun: now - 60e3 }, now), S.due(weekly, now), S.due(hourly, now), S.due({ ...hourly, lastRun: now - 61 * 60e3 }, now), S.due({ kind: 'folder', schedule: 'watch' }, now)]; return JSON.stringify(r) === '[true,false,true,false,true,false]' ? 'schedule ok' : 'FAIL ' + JSON.stringify(r)` },
    { name: 'history', js: `${W(800)} const s = D.project().sheets.find((x) => x.name === 'Active customers'); const h = await window.native.sources.history(s.feed.id); if (h.snapshots.length < 2) return 'FAIL snapshots ' + h.snapshots.length; await D.sources.history(s); ${W(400)} [...document.querySelectorAll('.modal button')].find((b) => b.textContent === 'Compare').click(); ${W(500)} return h.snapshots.length + ' snapshots · ' + document.querySelector('.src-cmp').innerText.replace(/\\s+/g, ' ').slice(0, 160)`, shot: true },
    { name: 'panel', js: `document.querySelectorAll('.modal-back').forEach((x) => x.remove()); D.sources.panel(); ${W(700)} return [...document.querySelectorAll('.src-row b')].map((b) => b.textContent).join(', ')`, shot: true },
    { name: 'migrate', js: `document.querySelectorAll('.modal-back').forEach((x) => x.remove()); const p = D.templates.build('blank'); p.sheets[0].dataset = { mode: 'folder', dir: '/nowhere', files: [], opts: {}, width: 3, builtAt: 1, auto: false }; D.state.dirty = false; D.io.load(p); const s = D.project().sheets[0]; return !s.dataset && s.feed && s.feed.kind === 'folder' && s.feed.schedule === 'off' && s.feed.id ? 'data set → source ok' : 'FAIL ' + JSON.stringify(s.feed)` },
  ]
};
