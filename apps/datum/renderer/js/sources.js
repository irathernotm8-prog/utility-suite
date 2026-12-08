// Datum - Sources: where a Data Sheet's rows come from, and how they stay current.
// A source lives on its Data Sheet as sheet.feed. Kinds: files and folders (read by the data-set engine in
// dataset.js), web links, APIs and Lumen (fetched by the main process, lib/sources.js). Every refresh that changes the
// data keeps a dated CSV snapshot in the data library (lib/library.js): that is the source's history.
(function () {
  const SRC = (D.sources = {});
  const h = D.h;
  const N = () => window.native;
  const F = () => D.f;
  const clean = (m) => String((m && m.message) || m || '').replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');

  const KIND = {
    files: { label: 'Files', icon: 'fileUp', sub: 'Spreadsheets you pick (.xlsx, .csv), combined into one table. A workbook with a tab per week works too.' },
    folder: { label: 'Folder', icon: 'folderOpen', sub: 'Every spreadsheet in a folder. Drop next week’s export in and it’s picked up on its own.' },
    url: { label: 'Web link', icon: 'globe', sub: 'A link to a CSV, JSON or Excel file, or a shared Google, OneDrive, SharePoint or Dropbox sheet.' },
    api: { label: 'API', icon: 'plug', sub: 'Any web API that answers with JSON. Keys are kept in your keychain, never in the project.' },
    lumen: { label: 'Lumen', icon: 'chart', sub: 'Ad spend, clicks and results (and analytics) from Lumen on this computer.' }
  };
  SRC.KIND = KIND;
  const isFileKind = (f) => !f.kind || f.kind === 'files' || f.kind === 'folder';
  SRC.isFileKind = isFileKind;

  const SCHED = [['off', 'Only when I refresh'], ['open', 'When the project opens'], ['15m', 'Every 15 minutes'], ['1h', 'Every hour'], ['6h', 'Every 6 hours'], ['daily', 'Every day at…'], ['weekly', 'Every week on…']];
  const FILE_SCHED = [['watch', 'When the files change'], ['off', 'Only when I refresh']];
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const EVERY = { '15m': 15 * 60e3, '1h': 60 * 60e3, '6h': 6 * 60 * 60e3 };

  SRC.list = () => (D.project() ? D.project().sheets.filter((s) => s.type === 'data' && s.feed) : []);
  SRC.of = (sheet) => (sheet && sheet.feed) || null;
  SRC.label = (f) => {
    if (!f) return '';
    if (f.kind === 'folder') return `Folder · ${String(f.dir || '').split(/[\\/]/).filter(Boolean).pop() || ''}`;
    if (isFileKind(f)) { const n = new Set((f.files || []).map((x) => x.path)).size; return `${n} file${n === 1 ? '' : 's'}`; }
    if (f.kind === 'url') { try { return `Web link · ${new URL(f.url).hostname.replace(/^www\./, '')}`; } catch { return 'Web link'; } }
    if (f.kind === 'api') { try { return `API · ${new URL(String(f.url).replace(/\{\{[^}]+\}\}/g, 'x')).hostname}`; } catch { return 'API'; } }
    if (f.kind === 'lumen') return `Lumen · ${f.what === 'metrics' ? 'analytics metrics' : 'campaigns by day'}`;
    return f.kind;
  };
  const ago = (t) => {
    if (!t) return 'never';
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`;
    return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };
  SRC.ago = ago;
  SRC.lastOk = (f) => (f ? f.lastOk || f.builtAt || null : null);
  SRC.schedText = (f) => {
    const s = f.schedule || (isFileKind(f) ? 'watch' : 'off');
    if (s === 'daily') return `Daily at ${f.at || '08:00'}`;
    if (s === 'weekly') return `${DAYS[f.day == null ? 1 : f.day]}s at ${f.at || '08:00'}`;
    return (SCHED.concat(FILE_SCHED).find(([k]) => k === s) || [s, s])[1];
  };

  // ---------------------------------------------------------------- refreshing
  const running = new Set();
  const stamp = (f) => { const d = new Date(); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return ['15m', '1h', '6h'].includes(f.schedule) ? `${day} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : day; };
  // what the main process needs (nothing that only matters to the window)
  const wire = (f) => { const { files, columns, lastError, lastRun, lastOk, builtAt, rows, width, opts, ...rest } = f; return rest; };

  // "keep every pull": the new rows are added under a Pulled column; a second pull on the same day (or slot) replaces that day's
  function appendTo(sheet, f, t) {
    const s = stamp(f);
    const prevW = f.width || 0;
    const had = prevW && sheet.cells[0] && sheet.cells[0][0] === 'Pulled';
    const header = ['Pulled', ...t.header];
    const old = [];
    if (had) {
      const oldHead = sheet.cells[0].slice(1, prevW);
      const idx = t.header.map((c) => oldHead.indexOf(c));
      const last = F().usedRows ? F().usedRows(sheet) : sheet.cells.length;
      for (let r = 1; r < last; r++) {
        const row = sheet.cells[r] || [];
        if (!row[0] || row[0] === s) continue;
        // columns line up by name, so a field the API adds later doesn't shift older rows
        const vals = row.slice(1, prevW);
        old.push([row[0], ...t.header.map((c, i) => (idx[i] >= 0 ? vals[idx[i]] : ''))]);
      }
    }
    return { header, rows: [...old, ...t.rows.map((r) => [s, ...r])] };
  }

  // an Excel file from a link: read it like any workbook (formulas computed), first table that has data
  async function fromWorkbook(fp, f) {
    const E = D.dataset.engine;
    const files = [{ path: fp, name: fp.split(/[\\/]/).pop(), mtime: Date.now() }];
    const loaded = await E.analyse(files, {});
    const o = { sheetMode: f.sheet || 'auto', match: 'name', skipTotals: true, headerRow: null, source: false, period: false };
    const res = E.combine(loaded, o);
    if (res.report.some((r) => r.error) && !res.records.length) throw new Error(res.report.find((r) => r.error).error);
    const t = E.table(res, o);
    return { header: t.header, rows: t.rows };
  }

  SRC.fetch = async (f) => {
    let t = await N().sources.fetch(wire(f));
    if (t.file) t = { ...(await fromWorkbook(t.file, f)), info: t.info };
    return t;
  };

  SRC.refresh = async (sheet, how = {}) => {
    const f = SRC.of(sheet);
    if (!f) return;
    if (isFileKind(f)) return D.dataset.refresh(sheet, how);
    if (running.has(f.id)) return;
    running.add(f.id); D.emit('sources');
    let t;
    try { t = await SRC.fetch(f); }
    catch (e) {
      const msg = clean(e);
      const was = f.lastError;
      f.lastError = msg; f.lastRun = Date.now();
      running.delete(f.id); D.emit('sources');
      D.commit({ data: false });
      // a scheduled refresh only speaks up the first time it fails; the sheet keeps its last good rows
      if (!how.quiet || was !== msg) D.toast(`“${sheet.name}” couldn’t refresh: ${msg}. It kept its last rows.`, 'warn', 8000);
      return false;
    }
    if (!t.header.length) { running.delete(f.id); f.lastError = 'The source sent no columns'; D.emit('sources'); D.toast(`“${sheet.name}”: the source sent no data`, 'warn'); return false; }
    if (f.mode === 'append') t = appendTo(sheet, f, t);
    if (!D.project() || !D.project().sheets.includes(sheet)) { running.delete(f.id); return; }
    const before = f.rows;
    D.dataset.fillTable(sheet, t, { label: sheet.name });
    Object.assign(f, { width: t.header.length, rows: t.rows.length, columns: t.header, lastRun: Date.now(), lastOk: Date.now(), builtAt: Date.now(), lastError: null });
    running.delete(f.id);
    SRC.afterRefresh(sheet, t, how);
    D.dataVersion++;
    D.commit();
    D.app.renderAll();
    if (!how.quiet) D.toast(`“${sheet.name}” refreshed · ${t.rows.length.toLocaleString()} rows${before != null && before !== t.rows.length ? ` (was ${before.toLocaleString()})` : ''}`, 'ok', 4000);
    return true;
  };

  // after any refresh (files included): keep a snapshot when the data changed
  SRC.afterRefresh = (sheet, t, how = {}) => {
    const f = SRC.of(sheet);
    if (!f) return;
    if (isFileKind(f)) { f.lastRun = f.lastOk = Date.now(); f.rows = t.rows.length; f.lastError = null; }
    D.emit('sources');
    if (f.history === false || !N() || !N().sources) return;
    N().sources.snapshot(f.id, sheet.name, { header: t.header, rows: t.rows }, { kind: f.kind })
      .then((r) => { if (r && r.saved) { f.lastSnapshot = r.file; f.snapshots = (f.snapshots || 0) + 1; } })
      .catch((e) => console.warn('snapshot', e));
  };

  SRC.refreshAll = async (sheets, how = {}) => { let n = 0; for (const s of sheets) { if ((await SRC.refresh(s, how)) !== false) n++; } return n; };

  // ---------------------------------------------------------------- the schedule (runs while the project is open)
  function slot(f, now) {
    const at = String(f.at || '08:00').split(':');
    const d = new Date(now); d.setHours(+at[0] || 0, +at[1] || 0, 0, 0);
    if (f.schedule === 'weekly') { const want = f.day == null ? 1 : +f.day; d.setDate(d.getDate() - ((d.getDay() - want + 7) % 7)); if (d.getTime() > now) d.setDate(d.getDate() - 7); }
    else if (d.getTime() > now) d.setDate(d.getDate() - 1);
    return d.getTime();
  }
  SRC.due = (f, now = Date.now()) => {
    if (!f || isFileKind(f)) return false;
    const last = f.lastRun || 0;
    if (EVERY[f.schedule]) return now - last >= EVERY[f.schedule];
    if (f.schedule === 'daily' || f.schedule === 'weekly') return last < slot(f, now);
    return false;
  };
  SRC.nextRun = (f, now = Date.now()) => {
    if (!f || isFileKind(f)) return null;
    if (EVERY[f.schedule]) return (f.lastRun || now) + EVERY[f.schedule];
    if (f.schedule === 'daily') return slot(f, now) + 864e5;
    if (f.schedule === 'weekly') return slot(f, now) + 7 * 864e5;
    return null;
  };
  let ticking = false;
  SRC.tick = async (force) => {
    if (ticking || !D.project()) return;
    const v = D.app.view && D.app.view();
    if (!force && (document.querySelector('.modal-back') || (v && v.editor))) return;
    // live dashboards (presenting) refresh online sources at least every 5 minutes
    const live = D.present && D.present.on ? new Set(D.present.sourceIds()) : null;
    const due = SRC.list().filter((s) => SRC.due(s.feed) || (live && live.has(s.id) && !isFileKind(s.feed) && Date.now() - (s.feed.lastRun || 0) > 5 * 60e3));
    if (!due.length) return;
    ticking = true;
    try { for (const s of due) await SRC.refresh(s, { quiet: true }); } finally { ticking = false; }
  };
  setInterval(() => SRC.tick(), 30000);
  // when a project opens: sources set to refresh on open, and any whose scheduled time passed while Datum was closed
  D.on && D.on('project-loaded', () => setTimeout(() => {
    const list = SRC.list().filter((s) => !isFileKind(s.feed) && (s.feed.schedule === 'open' || SRC.due(s.feed)));
    if (list.length) SRC.refreshAll(list, { quiet: true });
  }, 1500));

  // ---------------------------------------------------------------- UI helpers
  const field = (label, ctl, hint) => h('div', { class: 'field' }, h('label', null, label), ctl, hint ? h('div', { class: 'muted small' }, hint) : null);
  const input = (v, on, attrs = {}) => { const x = h('input', { class: 'input', value: v == null ? '' : v, ...attrs }); x.addEventListener('input', () => on(x.value)); return x; };
  const select = (list, cur, on) => { const s = h('select', { class: 'input' }, list.map(([v, l]) => h('option', { value: v, selected: String(v) === String(cur) ? true : null }, l))); s.addEventListener('change', () => on(s.value)); return s; };
  const check = (v, label, on) => { const c = h('input', { type: 'checkbox' }); c.checked = !!v; c.addEventListener('change', () => on(c.checked)); return h('label', { class: 'chk' }, c, h('span', null, label)); };

  // key/value rows (headers, query)
  function pairs(obj, on, { keyPh = 'Name', valPh = 'Value', withKeys = false } = {}) {
    const list = Object.entries(obj || {});
    if (!list.length) list.push(['', '']);
    const box = h('div', { class: 'src-pairs' });
    const emit = () => { const o = {}; list.forEach(([k, v]) => { if (String(k).trim()) o[String(k).trim()] = v; }); on(o); };
    const draw = () => {
      box.innerHTML = '';
      list.forEach((p, i) => {
        const k = input(p[0], (v) => { p[0] = v; emit(); }, { placeholder: keyPh });
        const val = input(p[1], (v) => { p[1] = v; emit(); }, { placeholder: valPh });
        box.append(h('div', { class: 'src-pair' }, k, val,
          withKeys ? h('button', { class: 'btn sm ghost', title: 'Use a saved key', html: D.icon('key', 14), onclick: async (e) => {
            const ks = await N().sources.keys();
            D.menu(e.currentTarget, [{ header: 'Saved keys' }, ...ks.map((x) => ({ label: x.name, icon: 'key', onClick: () => { p[1] = (/^bearer\s*$/i.test(p[1].trim()) || p[0].toLowerCase() === 'authorization' ? 'Bearer ' : '') + `{{secret:${x.name}}}`; val.value = p[1]; emit(); } })), { sep: true }, { label: 'Save a new key…', icon: 'plus', onClick: () => SRC.keys() }]);
          } }) : null,
          h('button', { class: 'btn sm ghost', html: D.icon('x', 14), title: 'Remove', onclick: () => { list.splice(i, 1); if (!list.length) list.push(['', '']); draw(); emit(); } })));
      });
      box.append(h('button', { class: 'btn sm ghost', html: D.icon('plus', 13) + '<span>Add</span>', onclick: () => { list.push(['', '']); draw(); } }));
    };
    draw();
    return box;
  }

  function previewTable(t) {
    const cols = t.header.slice(0, 12);
    return h('div', { class: 'src-preview' },
      h('div', { class: 'muted small' }, `${t.rows.length.toLocaleString()} rows · ${t.header.length} columns${t.info && t.info.recordsPath ? ` · records at “${t.info.recordsPath}”` : ''}${t.info && t.info.pages > 1 ? ` · ${t.info.pages} pages` : ''}${t.info && t.info.via ? ` · ${t.info.via}` : ''}`),
      h('div', { class: 'src-pv-scroll' }, h('table', { class: 'db-table' },
        h('thead', null, h('tr', null, cols.map((c) => h('th', null, c)))),
        h('tbody', null, t.rows.slice(0, 8).map((r) => h('tr', null, cols.map((_, i) => h('td', null, String(r[i] == null ? '' : r[i]).slice(0, 40)))))))));
  }

  function scheduleFields(f, fileKind) {
    const box = h('div', { class: 'row3' });
    const draw = () => {
      box.innerHTML = '';
      box.append(field('Refresh', select(fileKind ? FILE_SCHED : SCHED, f.schedule || (fileKind ? 'watch' : 'off'), (v) => { f.schedule = v; draw(); })));
      if (f.schedule === 'weekly') box.append(field('Day', select(DAYS.map((d, i) => [i, d]), f.day == null ? 1 : f.day, (v) => { f.day = +v; })));
      if (f.schedule === 'daily' || f.schedule === 'weekly') box.append(field('Time', input(f.at || '08:00', (v) => { f.at = v; }, { type: 'time' })));
    };
    draw();
    return box;
  }

  // ---------------------------------------------------------------- the Sources panel
  SRC.panel = () => {
    if (!D.project()) return SRC.add();
    const listBox = h('div', { class: 'src-list' });
    const libLine = h('div', { class: 'src-lib muted small' });
    const draw = async () => {
      listBox.innerHTML = '';
      const list = SRC.list();
      if (!list.length) listBox.append(h('div', { class: 'src-empty' }, h('p', null, 'No sources yet. A source fills a Data Sheet and keeps it current.'), kindCards((k) => { close(); SRC.add(k); })));
      for (const s of list) {
        const f = s.feed;
        const st = running.has(f.id) ? h('span', { class: 'pill' }, 'Refreshing…') : f.lastError ? h('span', { class: 'pill err', title: f.lastError }, 'Failed - ' + ago(f.lastRun)) : h('span', { class: 'pill ok' }, `Updated ${ago(SRC.lastOk(f))}`);
        const next = SRC.nextRun(f);
        listBox.append(h('div', { class: 'src-row' },
          h('span', { class: 'src-ic', html: D.icon((KIND[f.kind] || KIND.files).icon, 18) }),
          h('div', { class: 'src-main' }, h('b', null, s.name), h('span', { class: 'muted small' }, `${SRC.label(f)} · ${(f.rows || 0).toLocaleString()} rows · ${SRC.schedText(f)}${next ? ` · next ${new Date(next).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}${f.mode === 'append' ? ' · keeps every pull' : ''}`)),
          st,
          h('div', { class: 'src-acts' },
            h('button', { class: 'btn sm', html: D.icon('refresh', 14), title: 'Refresh now', onclick: async () => { await SRC.refresh(s); draw(); } }),
            h('button', { class: 'btn sm', html: D.icon('history', 14), title: 'History: earlier versions of this data', onclick: () => SRC.history(s) }),
            h('button', { class: 'btn sm', html: D.icon('edit', 14), title: 'Settings', onclick: () => { close(); SRC.edit(s); } }),
            h('button', { class: 'btn sm ghost', html: D.icon('right', 14), title: 'Open the sheet', onclick: () => { close(); D.app.activate(s.id, true); } }))));
      }
      const st = await N().sources.librarySettings().catch(() => null);
      libLine.innerHTML = '';
      if (st) libLine.append(h('span', { html: D.icon('database', 14) }), h('span', null, `History is kept in ${st.libraryDir}`), h('a', { href: '#', onclick: (e) => { e.preventDefault(); N().sources.revealLibrary(); } }, 'Show'), h('a', { href: '#', onclick: async (e) => { e.preventDefault(); const d = await N().openFolder(); if (d) { await N().sources.setLibrary({ libraryDir: d }); draw(); } } }, 'Change'));
    };
    const off = D.on ? D.on('sources', () => draw()) : null;
    const body = h('div', { class: 'src-panel' }, listBox, libLine);
    const close = D.modal({ title: 'Sources', width: 820, body, onClose: () => off && off(),
      actions: [{ label: 'Keys…', onClick: () => { SRC.keys(); return false; } }, { label: 'Close' }, { label: 'Add a source', primary: true, onClick: () => { close(); SRC.add(); } }] });
    draw();
  };

  function kindCards(on) {
    return h('div', { class: 'src-kinds' }, Object.entries(KIND).map(([k, m]) => h('button', { class: 'src-kind', onclick: () => on(k) }, h('span', { class: 'dp-ic', html: D.icon(m.icon, 22) }), h('b', null, m.label), h('span', null, m.sub))));
  }

  SRC.add = (kind) => {
    if (!kind) {
      let close;
      close = D.modal({ title: 'Add a source', width: 720, body: h('div', null, h('p', { class: 'muted' }, 'Where should the data come from? It becomes a Data Sheet you can chart, filter and build dashboards from, and it stays current on its own.'), kindCards((k) => { close(); SRC.add(k); })), actions: [{ label: 'Cancel' }] });
      return;
    }
    if (kind === 'files' || kind === 'folder') return D.dataset.pick(kind);
    return SRC.edit(null, kind);
  };

  // settings for a web link / API / Lumen source (new, or an existing sheet's)
  SRC.edit = async (sheet, kind) => {
    if (sheet && isFileKind(sheet.feed)) return D.dataset.info(sheet);
    const f = sheet ? D.clone(sheet.feed) : { id: D.uid(), kind, schedule: kind === 'lumen' ? 'open' : '1h', at: '08:00', day: 1, mode: 'replace', history: true, headers: {}, query: {}, method: 'GET', paging: { mode: 'none' }, days: 90, what: 'campaigns' };
    kind = f.kind;
    let name = sheet ? sheet.name : kind === 'lumen' ? 'Ads (Lumen)' : '';
    let board = !sheet;
    const form = h('div', { class: 'src-form' });
    const pv = h('div', { class: 'src-pv' });
    let lumen = null;
    if (kind === 'lumen') { try { lumen = await N().sources.lumenInfo(); } catch (e) { lumen = { error: clean(e) }; } }
    const draw = () => {
      form.innerHTML = '';
      form.append(field('Name', input(name, (v) => { name = v; }, { placeholder: kind === 'url' ? 'e.g. Weekly sign-ups' : 'e.g. Orders' })));
      if (kind === 'url') {
        form.append(field('Link', input(f.url, (v) => { f.url = v.trim(); }, { placeholder: 'https://…' }), 'Google Sheets: share as “anyone with the link can view” (or File › Share › Publish to web). OneDrive and SharePoint links must be shared with anyone who has the link.'),
          h('div', { class: 'row2' },
            field('Format', select([['auto', 'Work it out'], ['csv', 'CSV'], ['tsv', 'Tab-separated'], ['json', 'JSON'], ['xlsx', 'Excel']], f.format || 'auto', (v) => { f.format = v; })),
            field('Records path (JSON)', input(f.recordsPath, (v) => { f.recordsPath = v.trim(); }, { placeholder: 'Automatic, e.g. data.items' }))),
          h('details', { class: 'src-more' }, h('summary', null, 'Headers (for links that need a key)'), pairs(f.headers, (o) => { f.headers = o; }, { keyPh: 'Header', valPh: 'Value', withKeys: true })));
      }
      if (kind === 'api') {
        const pg = (f.paging ||= { mode: 'none' });
        const pgBox = h('div', { class: 'row3' });
        const drawPg = () => {
          pgBox.innerHTML = '';
          pgBox.append(field('Pages', select([['none', 'One request'], ['page', 'Page numbers'], ['offset', 'Offset'], ['cursor', 'Cursor / next token'], ['link', 'Next link']], pg.mode, (v) => { pg.mode = v; drawPg(); })));
          if (pg.mode === 'page' || pg.mode === 'offset') pgBox.append(field('Parameter', input(pg.param || (pg.mode === 'page' ? 'page' : 'offset'), (v) => { pg.param = v; })), field('Page size parameter', input(pg.sizeParam, (v) => { pg.sizeParam = v; }, { placeholder: 'e.g. per_page' })));
          if (pg.mode === 'cursor') pgBox.append(field('Next token is at', input(pg.cursorPath || 'next_cursor', (v) => { pg.cursorPath = v; })), field('Send it as', input(pg.param || 'cursor', (v) => { pg.param = v; })));
          if (pg.mode === 'link') pgBox.append(field('Next link is at', input(pg.nextPath, (v) => { pg.nextPath = v; }, { placeholder: 'e.g. links.next (or the Link header)' })));
          if (pg.mode !== 'none') pgBox.append(field('At most', input(pg.maxPages || 20, (v) => { pg.maxPages = +v || 20; }, { type: 'number', min: 1, max: 200 })));
        };
        drawPg();
        form.append(h('div', { class: 'row-url' }, select([['GET', 'GET'], ['POST', 'POST']], f.method || 'GET', (v) => { f.method = v; draw(); }), input(f.url, (v) => { f.url = v.trim(); }, { placeholder: 'https://api.example.com/v1/orders' })),
          field('Query', pairs(f.query, (o) => { f.query = o; }, { keyPh: 'Parameter', valPh: 'Value', withKeys: true })),
          field('Headers', pairs(f.headers, (o) => { f.headers = o; }, { keyPh: 'Header (e.g. Authorization)', valPh: 'Value', withKeys: true }), 'Put keys in with the key button: {{secret:Name}} is swapped for the saved key when Datum asks, so the key never sits in the project.'),
          f.method === 'POST' ? field('Body (JSON)', (() => { const t = h('textarea', { class: 'input', rows: 4 }); t.value = f.body || ''; t.addEventListener('input', () => { f.body = t.value; }); return t; })()) : null,
          h('div', { class: 'row2' }, field('Records path', input(f.recordsPath, (v) => { f.recordsPath = v.trim(); }, { placeholder: 'Automatic, e.g. data' })), field('Only these fields', input((f.fields || []).join(', '), (v) => { f.fields = v.split(',').map((x) => x.trim()).filter(Boolean); }, { placeholder: 'All fields' }))),
          pgBox);
      }
      if (kind === 'lumen') {
        if (lumen && lumen.error) form.append(h('p', { class: 'ai-warn' }, lumen.error));
        else if (lumen) {
          const ws = lumen.workspaces || [];
          if (!f.workspace && ws.length) f.workspace = (ws.find((w) => !w.demo) || ws[0]).id;
          const w = ws.find((x) => x.id === f.workspace) || {};
          const plats = [...new Set((w.connections || []).map((c) => c.kind))];
          form.append(h('div', { class: 'row2' },
            field('Lumen workspace', select(ws.map((x) => [x.id, x.name + (x.demo ? ' (demo)' : '')]), f.workspace, (v) => { f.workspace = v; f.sources = []; draw(); })),
            field('Numbers', select([['campaigns', 'Campaigns by day (spend, impressions, clicks, results, revenue)'], ['metrics', 'Analytics metrics (GA4, YouTube, Salesforce)']], f.what || 'campaigns', (v) => { f.what = v; }))),
            h('div', { class: 'row2' },
              field('Period', select([[30, 'Last 30 days'], [90, 'Last 90 days'], [180, 'Last 180 days'], [365, 'Last 12 months'], [3650, 'Everything Lumen has']], f.days || 90, (v) => { f.days = +v; })),
              field('Platforms', h('div', { class: 'dash-checks' }, plats.length ? plats.map((k) => check(!(f.sources || []).length || f.sources.includes(k), (w.connections.find((c) => c.kind === k) || {}).source || k, (on) => { const all = (f.sources || []).length ? f.sources : plats.slice(); f.sources = on ? [...new Set([...all, k])] : all.filter((x) => x !== k); if (f.sources.length === plats.length) f.sources = []; })) : h('span', { class: 'muted small' }, 'No accounts connected in Lumen yet')))),
            h('p', { class: 'muted small' }, `Read straight from Lumen’s data on this computer${w.facts ? ` (${w.facts.n.toLocaleString()} campaign-days, ${w.facts.a} to ${w.facts.b})` : ''}. Lumen doesn’t need to be open; refresh Lumen to get newer numbers.`));
        }
      }
      form.append(scheduleFields(f, false),
        h('div', { class: 'row2' },
          field('Each refresh', select([['replace', 'Replaces the rows'], ['append', 'Adds its rows under a “Pulled” date (builds a history)']], f.mode || 'replace', (v) => { f.mode = v; })),
          field('History', check(f.history !== false, 'Keep a snapshot in the data library whenever the data changes', (v) => { f.history = v; }))),
        !sheet ? check(board, 'Build a dashboard from it next', (v) => { board = v; }) : null);
    };
    draw();
    const preview = async () => {
      pv.innerHTML = '';
      pv.append(h('div', { class: 'muted small' }, 'Fetching…'));
      try { const t = await SRC.fetch(f); pv.innerHTML = ''; pv.append(previewTable(t)); return t; }
      catch (e) { pv.innerHTML = ''; pv.append(h('p', { class: 'ai-warn' }, clean(e))); return null; }
    };
    const body = h('div', { class: 'src-dlg' }, h('p', { class: 'muted small' }, KIND[kind].sub), form, h('div', { class: 'row-btns' }, h('button', { class: 'btn sm', html: D.icon('eye', 14) + '<span>Preview</span>', onclick: preview })), pv);
    const save = async () => {
      if ((kind === 'url' || kind === 'api') && !f.url) { D.toast('Add the link first', 'warn'); return false; }
      if (sheet) {
        const changed = JSON.stringify(wire(sheet.feed)) !== JSON.stringify(wire(f));
        sheet.feed = { ...sheet.feed, ...f };
        if (name && name !== sheet.name && !D.project().sheets.some((x) => x !== sheet && x.name.toLowerCase() === name.toLowerCase())) D.app.renameSheet(sheet, name);
        D.commit({ data: false });
        if (changed) SRC.refresh(sheet);
        return;
      }
      if (!D.project()) { await D.io.newProject('blank'); if (!D.project()) return; D.project().sheets = []; D.project().name = name || 'Data'; }
      const s = D.app.addSheet('data', { activate: false, name: D.uniqueSheetName(name || (kind === 'lumen' ? 'Ads' : 'Data')) });
      s.feed = f;
      const ok = await SRC.refresh(s);
      D.app.activate(s.id, true);
      if (ok && board) setTimeout(() => D.sheetTypes.dash.createFor([s.id], `${s.name} Dashboard`), 200);
    };
    D.modal({ title: sheet ? `${sheet.name} · source` : `New source · ${KIND[kind].label}`, width: 760, body, actions: [{ label: 'Cancel' }, { label: sheet ? 'Save' : 'Create', primary: true, onClick: () => { const r = save(); return r === false ? false : undefined; } }] });
  };

  // ---------------------------------------------------------------- keys
  SRC.keys = async () => {
    const list = h('div', { class: 'src-list' });
    let nm = '', val = '';
    const nameIn = input('', (v) => { nm = v; }, { placeholder: 'Name, e.g. Shopify' });
    const valIn = input('', (v) => { val = v; }, { placeholder: 'The key or token', type: 'password' });
    const draw = async () => {
      const ks = await N().sources.keys();
      list.innerHTML = '';
      if (!ks.length) list.append(h('p', { class: 'muted small' }, 'No keys saved.'));
      ks.forEach((k) => list.append(h('div', { class: 'src-row' }, h('span', { class: 'src-ic', html: D.icon('key', 16) }), h('div', { class: 'src-main' }, h('b', null, k.name), h('span', { class: 'muted small' }, `${k.hint || ''} · saved ${new Date(k.savedAt).toLocaleDateString()} · use as {{secret:${k.name}}}`)), h('span'), h('div', { class: 'src-acts' }, h('button', { class: 'btn sm ghost', html: D.icon('trash', 14), title: 'Forget this key', onclick: async () => { await N().sources.setKey(k.name, null); draw(); } })))));
    };
    const body = h('div', { class: 'src-dlg' },
      h('p', { class: 'muted small' }, 'Keys for APIs and private links. They’re encrypted with your system keychain on this computer and never saved in a project, so sharing a project never shares a key. On another computer, add the key again under the same name.'),
      list, h('div', { class: 'row2' }, nameIn, valIn));
    draw();
    D.modal({ title: 'Keys', width: 600, body, actions: [{ label: 'Close' }, { label: 'Save key', primary: true, keepOpen: true, onClick: async () => { if (!nm.trim() || !val) { D.toast('Give the key a name and a value', 'warn'); return false; } try { await N().sources.setKey(nm.trim(), val); nameIn.value = valIn.value = ''; nm = val = ''; draw(); D.toast('Key saved', 'ok'); } catch (e) { D.toast(clean(e), 'err'); } return false; } }] });
  };

  // ---------------------------------------------------------------- history
  const num = (v) => { if (/^\d{4}-\d{2}/.test(String(v))) return null; const n = parseFloat(String(v).replace(/[$,%\s]/g, '')); return isFinite(n) ? n : null; };
  SRC.compare = (a, b) => {
    // a = older, b = newer: rows and the total of every numeric column, then and now
    const cols = b.header.filter((c) => a.header.includes(c));
    const out = [];
    for (const c of cols) {
      const ia = a.header.indexOf(c), ib = b.header.indexOf(c);
      const va = a.rows.map((r) => num(r[ia])).filter((x) => x != null), vb = b.rows.map((r) => num(r[ib])).filter((x) => x != null);
      if (va.length < a.rows.length * 0.6 || vb.length < b.rows.length * 0.6 || !vb.length) continue;
      const sa = va.reduce((x, y) => x + y, 0), sb = vb.reduce((x, y) => x + y, 0);
      out.push({ col: c, then: sa, now: sb });
    }
    return { rowsThen: a.rows.length, rowsNow: b.rows.length, added: b.header.filter((c) => !a.header.includes(c)), removed: a.header.filter((c) => !b.header.includes(c)), totals: out };
  };
  const snapName = (at) => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  SRC.history = async (sheet) => {
    const f = SRC.of(sheet);
    const r = await N().sources.history(f.id).catch(() => ({ snapshots: [] }));
    const box = h('div', { class: 'src-list' });
    const cmp = h('div');
    if (!r.snapshots.length) box.append(h('p', { class: 'muted' }, f.history === false ? 'History is switched off for this source (turn it on in its settings).' : 'No snapshots yet. One is kept each time the data changes.'));
    r.snapshots.forEach((sn, i) => box.append(h('div', { class: 'src-row' },
      h('span', { class: 'src-ic', html: D.icon(i ? 'history' : 'check', 16) }),
      h('div', { class: 'src-main' }, h('b', null, snapName(sn.at)), h('span', { class: 'muted small' }, `${i ? '' : 'Latest · '}${(sn.bytes / 1024).toFixed(sn.bytes > 1e5 ? 0 : 1)} KB`)),
      h('span'),
      h('div', { class: 'src-acts' },
        i ? h('button', { class: 'btn sm', onclick: async () => {
          const [a, b] = await Promise.all([N().sources.readSnapshot(f.id, sn.file), N().sources.readSnapshot(f.id, r.snapshots[0].file)]);
          const c = SRC.compare(a, b);
          cmp.innerHTML = '';
          cmp.append(h('div', { class: 'src-cmp' }, h('b', null, `${snapName(sn.at)} → latest`),
            h('table', { class: 'db-table' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'num' }, 'Then'), h('th', { class: 'num' }, 'Now'), h('th', { class: 'num' }, 'Change'))),
              h('tbody', null, [['Rows', c.rowsThen, c.rowsNow], ...c.totals.map((x) => [`Total ${x.col}`, x.then, x.now])].map(([l, a1, b1]) => h('tr', null, h('td', null, l), h('td', { class: 'num' }, D.f.fmtNum ? D.f.fmtNum(a1) : a1.toLocaleString()), h('td', { class: 'num' }, b1.toLocaleString()), h('td', { class: `num ${b1 > a1 ? 'up' : b1 < a1 ? 'down' : ''}` }, a1 ? `${b1 >= a1 ? '+' : ''}${(((b1 - a1) / Math.abs(a1)) * 100).toFixed(1)}%` : '-'))))),
            c.added.length || c.removed.length ? h('p', { class: 'muted small' }, [c.added.length ? `New columns: ${c.added.join(', ')}` : '', c.removed.length ? `Gone: ${c.removed.join(', ')}` : ''].filter(Boolean).join(' · ')) : null));
        } }, 'Compare') : null,
        h('button', { class: 'btn sm', title: 'Open this version as its own Data Sheet', onclick: async () => {
          const t = await N().sources.readSnapshot(f.id, sn.file);
          const s = D.app.addSheet('data', { activate: false, name: D.uniqueSheetName(`${sheet.name} · ${new Date(sn.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`) });
          D.dataset.fillTable(s, t, {});
          D.dataVersion++; D.commit(); D.app.activate(s.id, true);
        } }, 'Open as sheet')))));
    D.modal({ title: `${sheet.name} · history`, width: 680, body: h('div', { class: 'src-dlg' }, r.dir ? h('p', { class: 'muted small' }, `Snapshots are CSV files in ${r.dir}`) : null, box, cmp),
      actions: [{ label: 'Show folder', onClick: () => { N().sources.revealLibrary(f.id); return false; } }, { label: 'Close', primary: true }] });
  };

  // for the AI tools and the suite link
  SRC.describe = (s) => { const f = s.feed; return { sheet: s.name, id: s.id, kind: f.kind || 'files', label: SRC.label(f), rows: f.rows || 0, schedule: SRC.schedText(f), lastRefresh: SRC.lastOk(f) ? new Date(SRC.lastOk(f)).toISOString() : null, lastError: f.lastError || null, keepsEveryPull: f.mode === 'append', history: f.history !== false, nextRun: SRC.nextRun(f) ? new Date(SRC.nextRun(f)).toISOString() : null }; };
})();
