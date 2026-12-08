// Datum - working with the rest of the Utility Suite.
//   Cadence: "Schedule it" makes a Cadence automation that refreshes Datum's sources and exports dashboards on a
//            schedule, even when Datum is closed (Cadence starts it in the background).
//   Trace:   "Map it in Trace" sends how the project fits together (sources → sheets → dashboards, with live
//            numbers), and "Write a guide in Trace" turns a dashboard into a step-by-step how-to with pictures.
(function () {
  const SU = (D.suite = {});
  const h = D.h;
  const N = () => window.native;
  const E = () => D.board;
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clean = (m) => String((m && m.message) || m || '').replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '');
  const txt = (r) => (r && r.content ? r.content.map((c) => c.text || '').join('\n') : String(r));

  // ---------------------------------------------------------------- how the project fits together
  SU.lineage = () => {
    const p = D.project();
    const nodes = [], edges = [];
    const key = (s) => 's' + s.id;
    const data = p.sheets.filter((s) => s.type === 'data' && !s.calcOf);
    const usedBy = (s) => { try { return D.f.usages(s.id); } catch { return []; } };
    for (const s of data) {
      const f = s.feed;
      if (f) {
        nodes.push({ key: 'src' + s.id, type: 'start', title: D.sources.label(f), sub: D.sources.schedText(f), color: 'green',
          note: `<p><b>${esc(D.sources.KIND[f.kind || 'files'].label)}</b> · ${esc(D.sources.label(f))}</p><ul><li>Refresh: ${esc(D.sources.schedText(f))}</li><li>Last updated: ${esc(D.sources.ago(D.sources.lastOk(f)))}</li>${f.mode === 'append' ? '<li>Keeps every pull (a history under a Pulled column)</li>' : ''}${f.history !== false ? '<li>Snapshots kept in the Datum Library</li>' : ''}${f.lastError ? `<li>Last try failed: ${esc(f.lastError)}</li>` : ''}</ul>` });
        edges.push({ from: 'src' + s.id, to: key(s), label: f.kind === 'folder' || f.kind === 'files' ? 'combines' : 'pulls' });
      }
      const range = D.links.autoRange(s);
      const cols = (() => { try { const g = D.f.parseRange(range).areas[0]; const out = []; for (let c = g.c1; c <= Math.min(g.c2, g.c1 + 30); c++) { const v = D.f.cellValue(s, g.r1, c); if (v !== '' && v != null) out.push(String(v)); } return out; } catch { return []; } })();
      nodes.push({ key: key(s), type: 'file', title: s.name, sub: `${Math.max(0, D.f.usedRows(s) - 1).toLocaleString()} rows`, note: cols.length ? `<p>Columns: ${cols.map(esc).join(', ')}</p>` : '' });
    }
    // data sheets that read other data sheets (formulas across sheets)
    for (const a of data) for (const b of data) {
      if (a === b) continue;
      const nm = a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(^|[^\\w'])('${nm}'|${nm})!`, 'i');
      if (b.cells.some((row) => row.some((v) => typeof v === 'string' && v[0] === '=' && re.test(v)))) edges.push({ from: key(a), to: key(b), label: 'formulas' });
    }
    for (const d of p.sheets.filter((s) => ['dash', 'slide', 'docu', 'report'].includes(s.type))) {
      const isDash = d.type === 'dash';
      nodes.push({ key: key(d), type: 'end', title: d.name, sub: isDash ? `Dashboard · ${(d.widgets || []).length} cards` : D.TYPE_META[d.type].label, color: isDash ? 'blue' : 'violet' });
      const from = new Set(isDash ? d.sources || [] : []);
      for (const s of data) if (usedBy(s).some((u) => String(u.where).startsWith(d.name))) from.add(s.id);
      for (const id of from) if (D.sheet(id) && !D.sheet(id).calcOf) edges.push({ from: key(D.sheet(id)), to: key(d), label: isDash ? 'feeds' : 'linked' });
      // headline numbers hang off their dashboard, and stay live in Trace while Datum has the project open
      if (isDash && (d.sources || []).some((id) => D.sheet(id))) {
        let t = null; try { t = E().table(d); } catch { t = null; }
        if (t) for (const w of (d.widgets || []).filter((x) => x.kind === 'kpi').slice(0, 6)) {
          let shows = '';
          try { const body = h('div'); D.sheetTypes.dash.View.prototype.fill.call(Object.assign(Object.create(D.sheetTypes.dash.View.prototype), { sheet: d, static: true }), body, w, t, { width: 300, height: 140 }); shows = (body.querySelector('.db-kv') || {}).textContent || ''; } catch { shows = ''; }
          nodes.push({ key: 'k' + w.id, type: 'note', title: E().titleFor(w, t), sub: shows, live: { app: 'datum', project: p.dir || null, dashboard: d.name, widget: w.id } });
          edges.push({ from: key(d), to: 'k' + w.id });
        }
      }
    }
    return { title: `${p.name}: how it fits together`, nodes, edges };
  };

  // ---------------------------------------------------------------- what each card shows, in words
  SU.describeWidget = (w, t) => {
    const m = t.byName[w.metric];
    const what = !m || w.how === 'count' ? `counts ${String(t.recordsName || 'records').toLowerCase()}` : w.how === 'distinct' ? `counts the different ${E().label(m).toLowerCase()} values` : m.role === 'ratio' ? `${E().label(m)}, worked out from the totals` : `adds up ${E().label(m).toLowerCase()}`;
    const by = w.by === '@date' ? 'over time' : w.by && t.byName[w.by] ? `for each ${E().label(t.byName[w.by]).toLowerCase()}` : '';
    const bits = [];
    if (w.kind === 'kpi') bits.push(w.leader ? `Which ${E().label(t.byName[w.leader] || { name: 'group' }).toLowerCase()} is out in front, and its share.` : w.span === 'latest' ? `The latest week or month, against the one before (a period still running is compared with the same days).` : `One number: ${what}.${w.compare !== false ? ' The change is against the stretch of the same length before the date range.' : ''}`);
    if (w.kind === 'chart') bits.push(`${(D.charts.TYPES.find((c) => c.id === w.chartType) || { label: 'Chart' }).label} chart: ${what} ${by}.${w.top ? ` The top ${w.top}; the rest are grouped as Other.` : ''}${w.split ? ` Split by ${E().label(t.byName[w.split] || { name: w.split }).toLowerCase()}.` : ''}`);
    if (w.kind === 'table') bits.push(w.mode === 'rows' ? 'The records themselves.' : `A table ${by}${w.split ? ` by ${E().label(t.byName[w.split] || { name: w.split }).toLowerCase()}` : ''}.`);
    if (w.kind === 'insights') bits.push('Sentences Datum writes from the numbers. They’re rewritten whenever the filters or the data change.');
    if (w.kind === 'filter' || w.kind === 'daterange' || w.kind === 'sheetfilter') bits.push('A filter: every card on the dashboard follows it.');
    if (w.target != null && w.target !== '') bits.push(`Target: ${w.target}.`);
    if (w.where && w.where.col) bits.push(`Only rows where ${w.where.col} ${w.where.not ? 'is not' : 'is'} ${(w.where.vals || []).join(', ')}.`);
    if (w.note) bits.push(w.note);
    return bits.join(' ');
  };

  // ---------------------------------------------------------------- Trace
  async function sendToTrace(spec) {
    try {
      const r = await N().suite.call('Trace', 'importProject', [spec]);
      D.toast(`Sent to Trace: “${r.name}”`, 'ok', 5000);
      return r;
    } catch (e) { D.toast('Couldn’t reach Trace: ' + clean(e), 'err', 8000); throw e; }
  }
  SU.mapInTrace = async () => {
    const g = SU.lineage();
    return sendToTrace({ name: D.project().name, color: 'blue', charts: [{ title: g.title, orientation: 'horizontal', nodes: g.nodes, edges: g.edges }] });
  };
  SU.guide = async (dash) => {
    const t = (dash.sources || []).some((id) => D.sheet(id)) ? E().table(dash) : null;
    const title = (dash.header && dash.header.title) || dash.name;
    D.toast('Drawing the pages for the guide…', 'info', 2500);
    // the pictures: the dashboard laid out on 16:9 pages
    const keep = dash.pdf;
    dash.pdf = { size: 'slides', orient: 'landscape', cover: false };
    let pages;
    try { pages = D.sheetTypes.dash.printPages(dash); } finally { dash.pdf = keep; }
    const pics = [];
    for (const pg of pages) pics.push(await N().renderPng(await D.io.buildPrint([pg], dash.name), pg.w, pg.h));
    const feeds = E().feeds(dash);
    const steps = [];
    steps.push({ title: 'Where the numbers come from', html: feeds.length ? `<ul>${feeds.map((s) => `<li><b>${esc(s.name)}</b>: ${esc(D.sources.label(s.feed))}. Refreshes ${esc(D.sources.schedText(s.feed).toLowerCase())}.</li>`).join('')}</ul><p>Open <b>Sources</b> in Datum's top bar to refresh by hand or see earlier versions (History).</p>` : `<p>${(dash.sources || []).map((id) => (D.sheet(id) || {}).name).filter(Boolean).map(esc).join(', ') || 'No data yet'}.</p>`, image: null });
    // one step per page, with what every card on it shows
    const order = (dash.widgets || []).filter((w) => !['daterange', 'filter', 'sheetfilter'].includes(w.kind)).sort((a, b) => a.y - b.y || a.x - b.x);
    const per = Math.ceil(order.length / Math.max(1, pages.length));
    pages.forEach((_, i) => {
      const ws = order.slice(i * per, (i + 1) * per);
      steps.push({ title: pages.length > 1 ? `Page ${i + 1}: ${ws.slice(0, 2).map((w) => (t ? E().titleFor(w, t) : w.kind)).join(', ')}` : 'Reading the dashboard', image: pics[i],
        html: t ? `<ul>${ws.map((w) => `<li><b>${esc(E().titleFor(w, t))}</b>: ${esc(SU.describeWidget(w, t))}</li>`).join('')}</ul>` : '' });
    });
    const fl = t ? (dash.widgets || []).filter((w) => ['daterange', 'filter', 'sheetfilter'].includes(w.kind)) : [];
    if (fl.length) steps.push({ title: 'Filtering', html: `<p>Every card follows the filters:</p><ul>${fl.map((w) => `<li><b>${esc(E().titleFor(w, t))}</b></li>`).join('')}</ul><p>Click a bar, slice or table row to filter by it too. <b>Clear filters</b> in the toolbar resets them.</p>`, image: null });
    steps.push({ title: 'Sharing it', html: '<p><b>Share</b> (top right of the dashboard) saves it as an interactive web page anyone can open, a PDF, PowerPoint or Excel. <b>Present</b> shows it full screen and live, for a TV or a meeting.</p>', image: null });
    return sendToTrace({ name: `${title} · how-to`, color: 'teal', guides: [{ title: `How to read “${title}”`, intro: `<p>${esc(t ? E().subtitle(dash, t) : '')}</p>`, steps }] });
  };

  // ---------------------------------------------------------------- Cadence
  SU.automation = (dash, o) => {
    const p = D.project();
    const days = { day: [0, 1, 2, 3, 4, 5, 6], weekday: [1, 2, 3, 4, 5], week: [o.day == null ? 1 : +o.day] }[o.every] || [1];
    const exp = ['html', 'pdf', 'pptx', 'xlsx'].filter((k) => o[k]);
    const steps = [];
    if (o.weekFolder) steps.push({ id: 'folder', type: 'folder.make', name: 'Folder for the week', with: { path: `${o.folder}/{{week.label}}` } });
    steps.push({ id: 'datum', type: 'app.datum', name: `Refresh and export “${dash.name}”`, with: { project: p.dir, refresh: o.refresh ? 'all' : 'none', dashboard: dash.name, formats: exp.join(','), to: o.weekFolder ? '{{steps.folder.folder}}' : o.folder, fileName: '{{dashboard}} {{today | date:"YYYY-MM-DD"}}', save: true, afterwards: 'leave' } });
    if (o.notify) steps.push({ id: 'tell', type: 'logic.notify', name: 'Tell me', with: { title: `${dash.name} is ready`, body: '{{steps.datum.files | count}} files in {{steps.datum.folder}}' } });
    return { name: `Datum · ${dash.name}`, description: `Made in Datum: refreshes ${p.name} and saves “${dash.name}” as ${exp.join(', ').toUpperCase() || 'nothing (refresh only)'}.`, enabled: true,
      trigger: { type: 'schedule', every: o.every === 'week' ? 'week' : 'day', interval: 1, time: o.time || '08:00', days, catchUp: true }, steps, output: o.folder };
  };
  SU.schedule = async (dash) => {
    const p = D.project();
    if (!p.dir) { D.toast('Save the project first, so Cadence knows where it lives', 'warn', 5000); return D.io.save(); }
    if (D.state.dirty) await D.io.save();
    const o = { every: 'week', day: 1, time: '08:00', refresh: true, pdf: true, html: true, pptx: false, xlsx: false, notify: true, weekFolder: true, folder: `~/Documents/Datum Exports/${dash.name.replace(/[\\/:*?"<>|]+/g, '-')}` };
    const st = h('p', { class: 'muted small' }, 'Checking for Cadence…');
    N().suite.status('Cadence').then((s) => { st.textContent = s.running ? `Cadence ${s.version || ''} is running.` : s.installed ? 'Cadence will start in the background.' : 'Cadence isn’t installed. Get it from Utility Hub first.'; }).catch(() => {});
    const field = (l, c) => h('div', { class: 'field' }, h('label', null, l), c);
    const sel = (list, cur, on) => { const s = h('select', { class: 'input' }, list.map(([v, l]) => h('option', { value: v, selected: String(v) === String(cur) ? true : null }, l))); s.addEventListener('change', () => on(s.value)); return s; };
    const chk = (k, l) => { const c = h('input', { type: 'checkbox' }); c.checked = !!o[k]; c.addEventListener('change', () => { o[k] = c.checked; }); return h('label', { class: 'chk' }, c, h('span', null, l)); };
    const inp = (k, attrs = {}) => { const x = h('input', { class: 'input', value: o[k], ...attrs }); x.addEventListener('input', () => { o[k] = x.value; }); return x; };
    const body = h('div', { class: 'src-dlg' },
      h('p', { class: 'muted small' }, 'Cadence (the suite’s automation app) runs this on schedule, even when Datum is closed: it opens Datum in the background, refreshes the data, saves the files, and closes nothing you have open.'),
      h('div', { class: 'row3' },
        field('How often', sel([['week', 'Every week'], ['weekday', 'Every weekday'], ['day', 'Every day']], o.every, (v) => { o.every = v; })),
        field('Day (weekly)', sel(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => [i, d]), o.day, (v) => { o.day = +v; })),
        field('Time', inp('time', { type: 'time' }))),
      field('Save', h('div', { class: 'dash-checks' }, chk('html', 'Web page'), chk('pdf', 'PDF'), chk('pptx', 'PowerPoint'), chk('xlsx', 'Excel'))),
      field('Into', inp('folder')),
      h('div', { class: 'dash-checks col' }, chk('weekFolder', 'A new folder for each week inside it'), chk('refresh', 'Refresh every source first'), chk('notify', 'Tell me when it’s done')),
      st);
    D.modal({ title: `Schedule “${dash.name}”`, width: 620, body, actions: [{ label: 'Cancel' }, { label: 'Create in Cadence', primary: true, onClick: () => { setTimeout(async () => {
      try {
        const r = await N().suite.call('Cadence', 'run', ['create_automation', { automation: SU.automation(dash, o) }]);
        if (r.isError) throw new Error(txt(r));
        const info = JSON.parse(txt(r));
        if (info.problems && info.problems.length) D.toast(`Cadence saved “${info.name}” but needs attention: ${info.problems.map((x) => x.msg || x).join('; ')}`, 'warn', 9000);
        else D.toast(`Scheduled in Cadence: ${info.when}`, 'ok', 6000);
      } catch (e) { D.toast('Couldn’t reach Cadence: ' + clean(e), 'err', 8000); }
    }, 0); } }] });
  };
})();
