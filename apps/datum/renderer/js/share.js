// Datum - sharing a dashboard: an interactive web page (one HTML file, filters work, opens in any browser),
// an Excel workbook (the data plus live summary tables), a PowerPoint deck (one slide per page), and the PDF.
(function () {
  const SH = (D.share = {});
  const h = D.h;
  const N = () => window.native;
  const F = () => D.f;
  const E = () => D.board;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------------------------------------------------------- what a dashboard actually uses
  // Only the columns its widgets and filters read go into a shared file, so names, emails and phone numbers in
  // the data stay behind unless a widget shows them.
  SH.usedColumns = (dash) => {
    const used = new Set();
    const add = (c) => { if (c && c !== '@date' && c !== '__sheet') used.add(c); };
    for (const w of dash.widgets || []) {
      [w.metric, w.metric2, w.by, w.split, w.leader, w.col, w.sortBy, w.dateCol].forEach(add);
      (w.metrics || []).forEach(add); (w.columns || []).forEach(add);
      if (w.where) add(w.where.col);
    }
    const f = E().filtersOf(dash);
    if (f.date) add(f.date.col);
    Object.keys(f.vals || {}).forEach(add);
    for (const d of dash.calcMetrics || []) { used.delete(d.name); add(d.a); add(d.b); }
    if (dash.dedupe) add(dash.dedupe);
    // a chart over time needs the date column even when none is named
    try { const t = E().table(dash); if ((dash.widgets || []).some((w) => w.by === '@date' || w.span === 'latest' || w.kind === 'daterange' || w.kind === 'insights' || w.compare) && t.dateCols[0]) add(t.dateCols[0].name); } catch { /* no data */ }
    return used;
  };

  // a Data Sheet reduced to values (formulas computed) and the given columns
  function slim(s, range, keep, all) {
    const g = F().parseRange(range); const a = g.areas[0];
    const last = Math.min(a.r2, F().usedRows(s) - 1);
    const header = [];
    for (let c = a.c1; c <= a.c2; c++) header.push({ c, name: String(F().cellValue(s, a.r1, c) ?? '').trim() });
    const cols = header.filter((x) => x.name && (all || keep.has(x.name)));
    const cells = [cols.map((x) => x.name)];
    const styles = {};
    cols.forEach((x, j) => { styles[`0,${j}`] = { b: true }; });
    for (let r = a.r1 + 1; r <= last; r++) {
      const row = cols.map((x, j) => {
        let v = F().cellValue(s, r, x.c);
        if (v && typeof v === 'object') v = v.code || '';
        const st = s.styles && s.styles[`${r},${x.c}`];
        if (st && st.fmt === 'date' && typeof v === 'number' && v > 0 && v < 2958466) return F().isoDate(F().fromSerial(v));
        if (st && st.fmt && st.fmt !== 'date' && r === a.r1 + 1) styles[`1,${j}`] = { fmt: st.fmt };
        return v == null ? '' : String(v);
      });
      if (row.some((v) => v !== '')) cells.push(row);
    }
    // number formats carry down the column
    cols.forEach((_, j) => { const st = styles[`1,${j}`]; if (st) for (let r = 2; r < cells.length; r++) styles[`${r},${j}`] = st; });
    // roles the person set (by column position) follow the column to its new position
    return { cells, styles, cols, range: `A1:${F().colName(Math.max(0, cols.length - 1))}${cells.length}` };
  }

  // the project a shared page carries: the dashboards and slimmed copies of the data they read
  SH.bundle = (dashes, { allColumns = false } = {}) => {
    const sheets = [];
    const seen = new Map();
    const out = [];
    for (const dash of dashes) {
      const d = D.clone(dash);
      const keep = SH.usedColumns(dash);
      d.ranges = {}; d.roles = {};
      for (const id of dash.sources || []) {
        const src = D.sheet(id); if (!src) continue;
        const range = (dash.ranges && dash.ranges[id]) || D.links.autoRange(src);
        const key = id + '|' + range;
        if (!seen.has(key)) {
          const sl = slim(src, range, keep, allColumns);
          const roles = {};
          const old = (dash.roles && dash.roles[id]) || {};
          sl.cols.forEach((x, j) => { if (old[x.c] != null) roles[j] = old[x.c]; });
          const copy = { id: D.uid(), type: 'data', name: src.name, wsName: src.wsName, cells: sl.cells, styles: sl.styles, colWidths: {}, merges: [], cf: [] };
          sheets.push(copy);
          seen.set(key, { id: copy.id, range: sl.range, roles });
        }
        const m = seen.get(key);
        d.sources = d.sources.map((x) => (x === id ? m.id : x));
        d.ranges[m.id] = m.range; d.roles[m.id] = m.roles;
      }
      // linked charts and live text become a snapshot of today's values
      for (const w of d.widgets || []) {
        if (w.kind === 'text' && w.text) w.text = F().resolveTokens(w.text);
        if (w.kind === 'element' && w.el) {
          if (w.el.link) { try { w.el.staticData = D.charts.dataFor(w.el); } catch { /* keep as is */ } delete w.el.link; }
          ['text', 'label'].forEach((k) => { if (typeof w.el[k] === 'string') w.el[k] = F().resolveTokens(w.el[k]); });
          if (w.el.expr) { try { w.el.value = F().displayExpr(w.el.expr); } catch { /* ignore */ } }
        }
      }
      delete d.quick; delete d.aiFor;
      out.push(d);
    }
    const p = D.project();
    return { name: p.name, brand: p.brand, sheets: [...sheets, ...out], activeId: out[0] && out[0].id, made: new Date().toISOString() };
  };

  // ---------------------------------------------------------------- the interactive web page
  const ASSETS = ['../node_modules/chart.js/dist/chart.umd.min.js', 'js/core.js', 'js/formula.js', 'js/functions.js', 'js/functions2.js', 'js/charts.js', 'js/canvas.js', 'js/links.js', 'js/sheets/dashboard.js', 'js/insights.js', 'js/boardsmart.js', 'js/dupes.js'];
  const CSS = ['css/elements.css', 'css/styles.css'];
  let cache = null;
  async function assets() {
    if (cache) return cache;
    const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`Couldn’t read ${u}`); return r.text(); };
    cache = { js: await Promise.all(ASSETS.map(get)), css: await Promise.all(CSS.map(get)) };
    return cache;
  }
  // the viewer: Datum's own dashboard code, read-only, with the data above
  const BOOT = `
(function(){
  var P = window.__DATUM__;
  D.readOnly = true;
  D.state.project = P; D.state.dirty = false;
  var host = document.getElementById('dv-host'), tabs = document.getElementById('dv-tabs'), cur = null;
  D.commit = function(){}; D.markDirty = function(){};
  D.app = { activate: function(id){ show(id); }, renderAll: function(){ if (cur) cur.render(); }, view: function(){ return cur; }, setStatus: function(){}, renderTop: function(){} };
  D.native = null;
  function show(id){
    if (cur && cur.destroy) cur.destroy();
    P.activeId = id;
    var s = D.sheet(id);
    [].forEach.call(tabs.children, function(b){ b.classList.toggle('on', b.dataset.id === id); });
    cur = D.sheetTypes.dash.mount(host, s);
  }
  var dashes = P.sheets.filter(function(s){ return s.type === 'dash'; });
  if (dashes.length > 1) dashes.forEach(function(s){ var b = document.createElement('button'); b.textContent = s.name; b.dataset.id = s.id; b.onclick = function(){ show(s.id); }; tabs.appendChild(b); });
  else tabs.style.display = 'none';
  show(P.activeId || dashes[0].id);
})();`;
  // </script> inside inlined code or data would end the tag early
  const safe = (s) => String(s).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

  SH.html = async (dashes, opts = {}) => {
    const a = await assets();
    const data = SH.bundle(dashes, opts);
    const title = opts.title || (dashes.length === 1 ? (dashes[0].header && dashes[0].header.title) || dashes[0].name : D.project().name);
    const made = new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Datum"><title>${esc(title)}</title>
<style>${a.css.join('\n')}
html,body{height:auto;overflow:auto;user-select:text}body{background:#EEF1F6;color:#1F2937}
#dv{display:flex;flex-direction:column;min-height:100vh}
#dv-top{display:flex;align-items:center;gap:14px;padding:10px 20px;background:#060A14;color:#E8EEFB;position:sticky;top:0;z-index:50}
#dv-top b{font-size:14px}#dv-top span{color:#74829F;font-size:12px}#dv-top .sp{flex:1}
#dv-tabs{display:flex;gap:4px;flex-wrap:wrap}#dv-tabs button{border:1px solid #25345A;background:#0D1527;color:#B3BFD8;border-radius:999px;padding:4px 12px;font:inherit;font-size:12px;cursor:pointer}
#dv-tabs button.on{background:#2F6BFF;border-color:#2F6BFF;color:#fff}
#dv-host{flex:1;display:flex;flex-direction:column;position:relative;min-height:80vh}
#dv-host .sheet-toolbar,#dv-host .db-filterbar{display:none !important}
#dv-host .db-scroll{overflow:visible}
@media print{#dv-top{display:none}}
</style></head>
<body><div id="dv"><div id="dv-top"><b>${esc(title)}</b><div id="dv-tabs"></div><div class="sp"></div><span>Shared ${esc(made)} from Datum · filters work, numbers are a snapshot</span></div>
<div id="dv-host"></div></div><div id="toasts"></div>
<script>window.__DATUM__ = ${safe(JSON.stringify(data))};</script>
${a.js.map((j) => `<script>${safe(j)}</script>`).join('\n')}
<script>${BOOT}</script>
</body></html>`;
  };

  // ---------------------------------------------------------------- Excel: the data and live summary tables
  // Each dashboard table and chart becomes a small table of SUMIFS / COUNTIFS formulas over the Data tab, so the
  // workbook keeps working in Excel (enter more rows, and the summaries follow).
  SH.workbook = (dash) => {
    const t = E().table(dash);
    const rows = E().rows(dash, t);
    const keep = new Set([...SH.usedColumns(dash)].filter((c) => t.byName[c] && !t.byName[c].calc));
    const cols = t.cols.filter((c) => keep.has(c.name) && c.name !== '__sheet');
    const L = (i) => F().colName(i);
    const dataCells = [cols.map((c) => E().label(c))];
    for (const r of rows) dataCells.push(cols.map((c) => { const v = r[c.name]; return v == null ? '' : c.type === 'date' ? F().isoDate(new Date(v)) : String(v); }));
    const n = dataCells.length;
    const dataStyles = {};
    cols.forEach((c, j) => { dataStyles[`0,${j}`] = { b: true, fill: '#EAF1FF' }; if (c.type === 'date') for (let r = 1; r < n; r++) dataStyles[`${r},${j}`] = { fmt: 'date' }; });
    const ref = (name) => { const j = cols.findIndex((c) => c.name === name); return j < 0 ? null : `Data!$${L(j)}$2:$${L(j)}$${Math.max(2, n)}`; };
    // the summary sheet
    const sum = [[(dash.header && dash.header.title) || dash.name], [E().subtitle(dash, t)], []];
    const sst = { '0,0': { b: true, size: 16 }, '1,0': { color: '#64748B' } };
    const block = (title, head, body) => { const r0 = sum.length; sum.push([title]); sst[`${r0},0`] = { b: true, size: 12 }; sum.push(head); head.forEach((_, j) => { sst[`${r0 + 1},${j}`] = { b: true, fill: '#EAF1FF' }; }); body.forEach((b) => sum.push(b)); sum.push([]); };
    const aggF = (m, how, crit) => {
      const mc = m ? ref(m.name) : null;
      if (!m || how === 'count') return crit.length ? `=COUNTIFS(${crit.join(',')})` : `=COUNTA(Data!$A$2:$A$${Math.max(2, n)})`;
      if (m.derived && t.byName[m.derived.a] && t.byName[m.derived.b]) { const A = ref(m.derived.a), B = ref(m.derived.b); if (A && B) return crit.length ? `=IFERROR(SUMIFS(${A},${crit.join(',')})/SUMIFS(${B},${crit.join(',')})*${m.derived.k || 1},0)` : `=IFERROR(SUM(${A})/SUM(${B})*${m.derived.k || 1},0)`; }
      if (!mc) return '';
      if (how === 'avg') return crit.length ? `=IFERROR(AVERAGEIFS(${mc},${crit.join(',')}),0)` : `=AVERAGE(${mc})`;
      return crit.length ? `=SUMIFS(${mc},${crit.join(',')})` : `=SUM(${mc})`;
    };
    const kpis = (dash.widgets || []).filter((w) => w.kind === 'kpi' && !w.leader && w.span !== 'latest');
    if (kpis.length) block('Headline numbers', ['Measure', 'Value'], kpis.map((w) => [E().titleFor(w, t), aggF(t.byName[w.metric], w.how === 'count' || !w.metric ? 'count' : w.how, [])]));
    for (const w of dash.widgets || []) {
      if (!(w.kind === 'chart' || (w.kind === 'table' && w.mode === 'summary'))) continue;
      const by = w.by && w.by !== '@date' ? t.byName[w.by] : null;
      if (!by || !ref(by.name)) continue;
      const ms = w.kind === 'table' ? (w.metrics || []).map((x) => t.byName[x]).filter(Boolean) : [t.byName[w.metric] || null];
      const groups = E().group(rows, t, by.name, {}).slice(0, w.top || 50);
      block(E().titleFor(w, t), [E().label(by), ...ms.map((m) => (m ? E().label(m) : 'Count'))], groups.map((g, i) => {
        const r = sum.length + 3 + i; // the Excel row this line lands on: below the block's title and header
        return [g.label, ...ms.map((m) => aggF(m, m ? w.how : 'count', [`${ref(by.name)},$A${r}`]))];
      }));
    }
    return { sheets: [
      { id: 'sum', type: 'data', name: 'Summary', cells: sum.map((r) => { const x = r.slice(); while (x.length < 6) x.push(''); return x; }), styles: sst, colWidths: { 0: 260, 1: 130, 2: 130, 3: 130 }, merges: [], cf: [] },
      { id: 'data', type: 'data', name: 'Data', cells: dataCells, styles: dataStyles, colWidths: {}, merges: [], cf: [], frozen: 1, filter: { range: `A1:${L(Math.max(0, cols.length - 1))}${n}`, cols: {} } }
    ] };
  };

  // ---------------------------------------------------------------- the Share menu
  SH.menu = (anchor, dash) => D.menu(anchor, [
    { header: 'Share this dashboard' },
    { label: 'Web page (interactive)…', icon: 'globe', onClick: () => SH.exportHtml(dash) },
    { label: 'PDF…', icon: 'pdf', onClick: () => D.app.view().exportPdf() },
    { label: 'PowerPoint (one slide per page)…', icon: 'slide', onClick: () => SH.exportPptx(dash) },
    { label: 'Excel (data + live summary tables)…', icon: 'data', onClick: () => SH.exportXlsx(dash) },
    { sep: true },
    { label: 'Schedule it with Cadence…', icon: 'calendar', onClick: () => D.suite.schedule(dash) },
    { label: 'Write a how-to guide in Trace', icon: 'docu', onClick: () => D.suite.guide(dash) },
    { label: 'Map the project in Trace', icon: 'map', onClick: () => D.suite.mapInTrace() }
  ]);

  SH.exportHtml = (dash) => {
    const dashes = D.project().sheets.filter((s) => s.type === 'dash');
    let all = false, every = false;
    const used = [...SH.usedColumns(dash)];
    const chk = (label, on) => { const c = h('input', { type: 'checkbox' }); c.addEventListener('change', () => on(c.checked)); return h('label', { class: 'chk' }, c, h('span', null, label)); };
    const body = h('div', { class: 'src-dlg' },
      h('p', { class: 'muted small' }, 'One .html file that opens in any browser - email it, put it on SharePoint or Teams. The filters, date ranges and charts all work; the numbers are a snapshot of now. Nobody needs Datum.'),
      h('p', { class: 'muted small' }, `It carries only the ${used.length} column${used.length === 1 ? '' : 's'} this dashboard uses: ${used.join(', ') || 'none'}. Other columns (names, emails, addresses…) stay out.`),
      dashes.length > 1 ? chk(`Include all ${dashes.length} dashboards (as tabs)`, (v) => { every = v; }) : null,
      chk('Include every column of the data (bigger file; only if people need them)', (v) => { all = v; }));
    D.modal({ title: 'Share as a web page', width: 560, body, actions: [{ label: 'Cancel' }, { label: 'Save web page…', primary: true, onClick: () => { setTimeout(async () => {
      const list = every ? dashes : [dash];
      try {
        const html = await SH.html(list, { allColumns: all });
        const fp = await N().saveFileDialog(`${(dash.header && dash.header.title) || dash.name}.html`, 'html');
        if (!fp) return;
        await N().writeText(fp, html);
        D.toast(`Saved ${fp.split(/[\\/]/).pop()} (${Math.round(html.length / 1024)} KB)`, 'ok', 5000, { label: 'Show', onClick: () => N().reveal(fp) });
      } catch (e) { console.error(e); D.toast('Couldn’t make the web page: ' + e.message, 'err', 7000); }
    }, 0); } }] });
  };

  SH.exportXlsx = async (dash) => {
    try {
      const wb = SH.workbook(dash);
      const fp = await N().saveFileDialog(`${dash.name}.xlsx`, 'xlsx');
      if (!fp) return;
      await N().writeWorkbook(fp, wb.sheets);
      D.toast(`Saved ${fp.split(/[\\/]/).pop()}: a Summary tab of live formulas and a Data tab`, 'ok', 5000, { label: 'Show', onClick: () => N().reveal(fp) });
    } catch (e) { console.error(e); D.toast('Couldn’t make the workbook: ' + e.message, 'err', 7000); }
  };

  // PowerPoint: the dashboard laid out on 16:9 pages, one picture per slide, with the title as real text
  SH.pptxPages = async (dash) => {
    const keep = dash.pdf;
    dash.pdf = { ...(dash.pdf || {}), size: 'slides', orient: 'landscape', cover: true };
    let pages;
    try { pages = D.sheetTypes.dash.printPages(dash); } finally { dash.pdf = keep; }
    const out = [];
    for (const pg of pages) out.push(await N().renderPng(await D.io.buildPrint([pg], dash.name), pg.w, pg.h));
    return out;
  };
  SH.exportPptx = async (dash) => {
    try {
      D.toast('Laying out the slides…', 'info', 2000);
      const imgs = await SH.pptxPages(dash);
      const fp = await N().saveFileDialog(`${dash.name}.pptx`, 'pptx');
      if (!fp) return;
      await N().writeImageDeck(fp, imgs, (dash.header && dash.header.title) || dash.name);
      D.toast(`Saved ${fp.split(/[\\/]/).pop()} · ${imgs.length} slides`, 'ok', 5000, { label: 'Show', onClick: () => N().reveal(fp) });
    } catch (e) { console.error(e); D.toast('Couldn’t make the deck: ' + e.message, 'err', 7000); }
  };

  // ---------------------------------------------------------------- the dashboard's look
  SH.look = (dash, onChange) => {
    const th = E().theme(dash);
    const seg = (key, opts) => h('div', { class: 'seg' }, opts.map(([v, l]) => { const b = h('button', { class: th[key] === v ? 'on' : '', onclick: () => { th[key] = v; dash.theme = { ...th }; b.parentNode.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); onChange && onChange(); } }, l); return b; }));
    const body = h('div', { class: 'src-dlg' },
      h('div', { class: 'field' }, h('label', null, 'Colours'), seg('mode', [['light', 'Light'], ['dark', 'Dark'], ['brand', 'Brand']])),
      h('div', { class: 'field' }, h('label', null, 'Cards'), seg('cards', [['raised', 'Raised'], ['outline', 'Outline'], ['flat', 'Flat']])),
      h('div', { class: 'field' }, h('label', null, 'Spacing'), seg('density', [['cozy', 'Comfortable'], ['compact', 'Compact']])),
      h('p', { class: 'muted small' }, 'Applies on screen, in the PDF, the web page and PowerPoint. Brand uses the project’s brand kit (Brand in the top bar).'));
    D.modal({ title: 'Dashboard look', width: 460, body, actions: [{ label: 'Done', primary: true }] });
  };
})();
