(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const st = { boot: null, ws: null, view: 'overview', range: { preset: '30d' }, syncDays: 90, sort: { k: 'spend', dir: -1 }, sum: null, chat: [], busy: false, guide: 'start', cal: null, posts: [], canPost: false };

  const fmt = {
    money: (n) => '$' + (Math.abs(n) >= 1000 ? Math.round(n).toLocaleString() : (+n).toFixed(2)),
    compact: (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(Math.round(n))),
    num: (n) => (+n).toLocaleString(undefined, { maximumFractionDigits: 1 }),
    pct: (n) => (+n).toFixed(2) + '%'
  };
  const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); };
  const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };


  // ---------- date range (shared by Overview, Analytics and Ask) ----------
  const PRESETS = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['14d', 'Last 14 days'], ['30d', 'Last 30 days'], ['90d', 'Last 90 days'], ['mtd', 'This month'], ['lastmonth', 'Last month'], ['ytd', 'This year'], ['custom', 'Custom']];
  const spanOf = (from, to) => Math.round((new Date(to + 'T00:00:00Z') - new Date(from + 'T00:00:00Z')) / 864e5) + 1;
  function presetRange(id, t) {
    const monthStart = t.slice(0, 8) + '01';
    switch (id) {
      case 'today': return { from: t, to: t };
      case 'yesterday': return { from: addDays(t, -1), to: addDays(t, -1) };
      case '7d': return { from: addDays(t, -6), to: t };
      case '14d': return { from: addDays(t, -13), to: t };
      case '90d': return { from: addDays(t, -89), to: t };
      case 'mtd': return { from: monthStart, to: t };
      case 'lastmonth': { const end = addDays(monthStart, -1); return { from: end.slice(0, 8) + '01', to: end }; }
      case 'ytd': return { from: t.slice(0, 4) + '-01-01', to: t };
      default: return { from: addDays(t, -29), to: t };
    }
  }
  const getRange = () => (st.range.preset === 'custom' && st.range.from ? { from: st.range.from, to: st.range.to } : presetRange(st.range.preset, st.boot.today));
  const spanDays = () => { const r = getRange(); return spanOf(r.from, r.to); };
  const shortDate = (s) => new Date(s + 'T00:00:00').toLocaleDateString([], { month: 'short', day: 'numeric', year: s.slice(0, 4) === st.boot.today.slice(0, 4) ? undefined : 'numeric' });
  function rangePicker() {
    const r = getRange(), label = (PRESETS.find((p) => p[0] === st.range.preset) || PRESETS[4])[1];
    return `<div class="rangepick"><button class="soft rpbtn" id="rpBtn" aria-haspopup="true"><b>${esc(st.range.preset === 'custom' ? 'Custom' : label)}</b> <span>${esc(shortDate(r.from))}${r.from === r.to ? '' : ' – ' + esc(shortDate(r.to))}</span> ▾</button>
      <div class="pop" id="rpPop" hidden><div class="presets">${PRESETS.filter((p) => p[0] !== 'custom').map(([id, l]) => `<button data-p="${id}" class="${id === st.range.preset ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="custom"><label>From</label><input type="date" id="rpFrom" value="${esc(r.from)}" max="${esc(st.boot.today)}"><label>To</label><input type="date" id="rpTo" value="${esc(r.to)}" max="${esc(st.boot.today)}"><div class="err" id="rpErr"></div><button class="primary" id="rpApply" style="margin-top:12px;width:100%">Apply custom range</button></div></div></div>`;
  }
  function wireRange(rerender) {
    const pop = $('#rpPop'); $('#rpBtn').onclick = (e) => { e.stopPropagation(); pop.hidden = !pop.hidden; };
    pop.onclick = (e) => { e.stopPropagation(); const p = e.target.closest('[data-p]'); if (p) { st.range = { preset: p.dataset.p }; rerender(); } };
    $('#rpApply').onclick = () => {
      const f = $('#rpFrom').value, t = $('#rpTo').value, err = $('#rpErr');
      if (!f || !t) { err.textContent = 'Pick both dates.'; return; }
      if (f > t) { err.textContent = 'The start date is after the end date.'; return; }
      if (spanOf(f, t) > 1100) { err.textContent = 'Pick a range under three years.'; return; }
      st.range = { preset: 'custom', from: f, to: t }; rerender();
    };
  }
  document.addEventListener('click', () => { const p = $('#rpPop'); if (p) p.hidden = true; });

  function applyTheme(t) { if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }

  async function init() {
    st.boot = await lumen.bootstrap();
    st.ws = st.boot.active;
    document.body.classList.add(st.boot.platform === 'darwin' ? 'mac' : 'other');
    applyTheme(st.boot.theme);
    renderWs();
    show('overview');
  }

  function renderWs() {
    const s = $('#ws');
    s.innerHTML = st.boot.workspaces.map((w) => `<option value="${esc(w.id)}" ${w.id === st.ws ? 'selected' : ''}>${esc(w.name)}</option>`).join('');
  }

  async function show(view) {
    st.view = view; chartReg.clear(); $('#main').scrollTop = 0;
    document.querySelectorAll('#rail [data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    try { await ({ overview, conversions, ads, calendar, inbox, analytics, connections, guide, settings })[view](); } catch (e) { $('#main').innerHTML = `<div class="wrap"><div class="note">${esc(e.message)}</div></div>`; }
  }

  // ---------- Overview ----------

  // ---------- Meta in depth (Overview) ----------
  const D = { tab: 'age', metric: 'spend', bar: 'spend', line: 'results', sort: { k: 'spend', dir: -1 }, showAll: false };
  const rt = (a, b, k = 1) => (b ? (a / b) * k : null);
  const MET = {
    spend: { l: 'Spend', t: 'm', v: (m) => m.spend }, impressions: { l: 'Impressions', t: 'n', v: (m) => m.impressions }, reach: { l: 'Reach', t: 'n', v: (m) => m.reach },
    frequency: { l: 'Frequency', t: 'x', v: (m) => rt(m.impressions, m.reach), note: 'Avg times each person saw your ads' },
    clicks: { l: 'Clicks (all)', t: 'n', v: (m) => m.clicks }, linkClicks: { l: 'Link clicks', t: 'n', v: (m) => m.linkClicks },
    ctr: { l: 'CTR (link)', t: 'p', v: (m) => rt(m.linkClicks, m.impressions, 100) }, ctrAll: { l: 'CTR (all)', t: 'p', v: (m) => rt(m.clicks, m.impressions, 100) },
    cpc: { l: 'CPC (link)', t: 'm', low: 1, v: (m) => rt(m.spend, m.linkClicks) }, cpcAll: { l: 'CPC (all)', t: 'm', low: 1, v: (m) => rt(m.spend, m.clicks) },
    cpm: { l: 'CPM', t: 'm', low: 1, v: (m) => rt(m.spend, m.impressions, 1000), note: 'Cost per 1,000 impressions' },
    results: { l: 'Results', t: 'n', v: (m) => m.results }, cpr: { l: 'Cost / result', t: 'm', low: 1, v: (m) => rt(m.spend, m.results) },
    convRate: { l: 'Result rate', t: 'p', v: (m) => rt(m.results, m.linkClicks, 100), note: 'Results per link click' },
    landingViews: { l: 'Landing page views', t: 'n', v: (m) => m.landingViews }, cpl: { l: 'Cost / landing view', t: 'm', low: 1, v: (m) => rt(m.spend, m.landingViews) },
    engagement: { l: 'Post engagements', t: 'n', v: (m) => m.engagement }, cpe: { l: 'Cost / engagement', t: 'm', low: 1, v: (m) => rt(m.spend, m.engagement) },
    reactions: { l: 'Reactions', t: 'n', v: (m) => m.reactions }, comments: { l: 'Comments', t: 'n', v: (m) => m.comments }, shares: { l: 'Shares', t: 'n', v: (m) => m.shares }, saves: { l: 'Saves', t: 'n', v: (m) => m.saves },
    videoViews: { l: 'Video views', t: 'n', v: (m) => m.videoViews },
    outbound: { l: 'Outbound clicks', t: 'n', v: (m) => m.outbound, note: 'Clicks that left Facebook/Instagram for your site' },
    uniqueClicks: { l: 'Unique clicks', t: 'n', v: (m) => m.uniqueClicks }, cpuc: { l: 'Cost / unique click', t: 'm', low: 1, v: (m) => rt(m.spend, m.uniqueClicks) },
    lpvRate: { l: 'Landing view rate', t: 'p', v: (m) => rt(m.landingViews, m.linkClicks, 100), note: 'Link clicks that waited for your page to load' },
    hook: { l: 'Hook rate', t: 'p', v: (m) => rt(m.videoViews, m.impressions, 100), note: '3-second video plays per impression' },
    hold: { l: 'Hold rate', t: 'p', v: (m) => rt(m.thruplays, m.videoViews, 100), note: 'ThruPlays per 3-second play' },
    thruplays: { l: 'ThruPlays', t: 'n', v: (m) => m.thruplays }, cptp: { l: 'Cost / ThruPlay', t: 'm', low: 1, v: (m) => rt(m.spend, m.thruplays) },
    cpmr: { l: 'Cost / 1,000 reached', t: 'm', low: 1, v: (m) => rt(m.spend, m.reach, 1000) }
  };
  const TILES = ['spend', 'impressions', 'reach', 'frequency', 'linkClicks', 'ctr', 'cpc', 'cpm', 'results', 'cpr', 'convRate', 'landingViews', 'lpvRate', 'cpl', 'outbound', 'uniqueClicks', 'cpuc', 'cpmr', 'engagement', 'cpe', 'clicks', 'cpcAll', 'reactions', 'comments', 'shares', 'saves', 'videoViews', 'hook', 'thruplays', 'hold', 'cptp'];
  const CORE = new Set(['spend', 'impressions', 'reach', 'frequency', 'linkClicks', 'ctr', 'cpc', 'cpm', 'results', 'cpr']);
  const PICK = ['spend', 'impressions', 'reach', 'linkClicks', 'ctr', 'cpc', 'cpm', 'results', 'cpr', 'convRate', 'engagement', 'landingViews', 'lpvRate', 'outbound', 'videoViews', 'hook', 'thruplays'];
  const mval = (k, m) => MET[k].v(m);
  const mfmt = (k, v) => v === null || v === undefined || !isFinite(v) ? '—' : MET[k].t === 'm' ? dm(v) : MET[k].t === 'p' ? v.toFixed(2) + '%' : MET[k].t === 'x' ? v.toFixed(2) : Math.round(v).toLocaleString();
  let dcur = 'USD';
  const dm = (v) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: dcur, maximumFractionDigits: v >= 100 ? 0 : 2 }).format(v); } catch (_) { return '$' + v.toFixed(2); } };
  const sumM = (rows) => rows.reduce((a, r) => { for (const k in r) if (typeof r[k] === 'number') a[k] = (a[k] || 0) + r[k]; return a; }, {});
  const GEN = { female: 'Women', male: 'Men', unknown: 'Unknown' };
  const prettyPlace = (k) => k.split('|').map((x) => x.replace(/_/g, ' ')).map((x) => x.replace(/^./, (c) => c.toUpperCase())).join(' · ');
  const REGION_CAP = 15;
  const TOPAD = { metric: 'results' };

  async function deepDive(force) {
    const host = $('#deep'); if (!host) return;
    const { from, to } = getRange();
    host.innerHTML = '<div class="card"><h2>Meta ads in depth</h2><p class="sub">Loading from Meta…</p></div>';
    let d; try { d = st.deep = await lumen.adsInsights(st.ws, from, to, !!force); } catch (e) { if ($('#deep')) $('#deep').innerHTML = `<div class="card"><h2>Meta ads in depth</h2><div class="note">${esc(e.message)}</div><button class="soft" id="deepRetry">Try again</button></div>`; const r = $('#deepRetry'); if (r) r.onclick = () => deepDive(true); return; }
    if (!$('#deep') || st.view !== 'overview') return;
    dcur = d.account.currency || 'USD'; drawDeep();
  }

  function drawDeep() {
    const host = $('#deep'), d = st.deep; if (!host || !d) return;
    const T = d.totals, P = d.prevTotals, hasPrev = P.spend > 0 || P.impressions > 0;
    const delta = (k) => { const a = mval(k, T), b = mval(k, P); if (!hasPrev || !b || a === null) return '<span class="d flat">—</span>'; const pc = ((a - b) / b) * 100; if (Math.abs(pc) < 0.5) return '<span class="d flat">flat</span>'; const up = pc > 0, good = k === 'spend' || k === 'frequency' ? null : (MET[k].low ? !up : up); return `<span class="d ${good === null ? 'flat' : good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(pc).toFixed(1)}%</span>`; };
    const lt = layout().metaTiles, tiles = lt && lt.length ? lt : TILES.filter((k) => CORE.has(k) || mval(k, T) > 0);
    const opts = (sel) => PICK.map((k) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${MET[k].l}</option>`).join('');
    host.innerHTML = `<div class="card deep"><div class="row between"><div><h2 style="margin:0">Meta ads in depth</h2><p class="sub" style="margin:2px 0 0">${esc(d.account.name)} · ${esc(dcur)} · compared with ${esc(shortDate(d.previous.since))} – ${esc(shortDate(d.previous.until))}</p>${d.conversion ? `<p class="sub" style="margin:2px 0 0;font-size:12px">Results = ${esc(d.conversion.plan.families.map((f) => f.label).join(' + ') || 'nothing yet')} <span class="noprint">· <a href="#" data-go="conversions">what counts?</a></span>${d.conversion.warnings.some((w) => w.level === 'bad' || w.level === 'warn') ? ' · <span class="badtxt">check needed</span>' : ''}</p>` : ''}</div><button class="soft noprint" id="deepRefresh">Refresh</button></div>
      ${d.warnings.length ? `<div class="note" style="margin-top:10px">Some parts could not load: ${esc(d.warnings.join(' · ').slice(0, 300))}</div>` : ''}
      <div class="mtiles">${tiles.map((k) => `<div class="mt" title="${esc(MET[k].note || '')}"><div class="l">${MET[k].l}</div><div class="v">${mfmt(k, mval(k, T))}</div>${delta(k)}<div class="sp" data-k="${k}"></div></div>`).join('')}</div>
      <div class="row between" style="margin-top:18px"><h3 style="margin:0">Trend</h3><div class="row"><label class="inl">Bars <select id="dBar">${opts(D.bar)}</select></label><label class="inl">Line <select id="dLine">${opts(D.line)}</select></label></div></div><div id="dChart" class="chartbox"></div>
      <div class="row between" style="margin-top:18px"><h3 style="margin:0">Breakdowns</h3><div class="seg" id="dTabs">${[['age', 'Age & gender'], ['placement', 'Placement'], ['device', 'Device'], ['region', 'Region'], ['hour', 'Time of day'], ['weekday', 'Day of week'], ['campaigns', 'Campaigns'], ['adsets', 'Ad sets'], ['ads', 'Ads'], ['actions', 'Conversions'], ['quality', 'Ad quality']].map(([k, l]) => `<button data-t="${k}" class="${D.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div id="dBody"></div></div>`;
    for (const sp of host.querySelectorAll('.sp')) sp.append(Charts.spark(d.daily.map((x) => mval(sp.dataset.k, x) || 0), 'var(--c1)'));
    const chart = () => { const A = D.bar, B = D.line, ser = d.daily.map((x) => ({ date: x.date, a: mval(A, x) || 0, b: mval(B, x) || 0 })); dailyChart($('#dChart'), ser, fmt, { a: { key: 'a', label: MET[A].l, fmt: (v) => mfmt(A, v) }, b: { key: 'b', label: MET[B].l, fmt: (v) => mfmt(B, v) } }); };
    if (d.daily.length) chart(); else $('#dChart').innerHTML = '<div class="empty">No daily data in this window.</div>';
    $('#dBar').onchange = (e) => { D.bar = e.target.value; chart(); }; $('#dLine').onchange = (e) => { D.line = e.target.value; chart(); };
    $('#deepRefresh').onclick = () => deepDive(true);
    $('#dTabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; D.tab = b.dataset.t; D.showAll = false; $('#dTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); drawBody(); };
    drawBody(); drawSideMeta();
  }

  function drawBody() {
    const d = st.deep, box = $('#dBody'); if (!box) return; const tab = D.tab;
    const picker = (id) => `<label class="inl">Show <select id="${id}">${PICK.map((k) => `<option value="${k}" ${k === D.metric ? 'selected' : ''}>${MET[k].l}</option>`).join('')}</select></label>`;
    if (tab === 'age') {
      const rows = d.age; if (!rows.length) { box.innerHTML = '<div class="empty">No demographic data for this window.</div>'; return; }
      const ages = [...new Set(rows.map((r) => r.key.age))].sort((a, b) => parseInt(a) - parseInt(b)), gens = ['female', 'male', 'unknown'].filter((g) => rows.some((r) => r.key.gender === g));
      const cell = (age, g) => { const sel = rows.filter((r) => (age === null || r.key.age === age) && (g === null || r.key.gender === g)); return sel.length ? sel.reduce((a, r) => { for (const k in r) if (typeof r[k] === 'number') a[k] = (a[k] || 0) + r[k]; return a; }, {}) : null; };
      const vals = ages.flatMap((a) => gens.map((g) => { const c = cell(a, g); return c ? mval(D.metric, c) : null; })).filter((v) => v !== null && isFinite(v)), max = Math.max(...vals, 1e-9);
      const tot = sumM(rows), share = (g) => { const c = cell(null, g); return c && tot.spend ? Math.round((c.spend / tot.spend) * 100) : 0; };
      box.innerHTML = `<div class="row between" style="margin:10px 0">${picker('dMetric')}<span class="sub" style="margin:0">${gens.map((g) => `${GEN[g]} ${share(g)}% of spend`).join(' · ')}</span></div>
        <table class="adtable heat"><thead><tr><th>Age</th>${gens.map((g) => `<th>${GEN[g]}</th>`).join('')}<th>All</th></tr></thead><tbody>${ages.map((a) => `<tr><td class="nm">${esc(a)}</td>${gens.map((g) => { const c = cell(a, g), v = c ? mval(D.metric, c) : null; const w = v !== null && isFinite(v) ? Math.max(0, v / max) : 0; return `<td><span class="hc" style="--w:${(w * 100).toFixed(0)}%">${mfmt(D.metric, v)}</span></td>`; }).join('')}<td><b>${mfmt(D.metric, mval(D.metric, cell(a, null) || {}))}</b></td></tr>`).join('')}
        <tr class="tot"><td class="nm">All ages</td>${gens.map((g) => `<td><b>${mfmt(D.metric, mval(D.metric, cell(null, g) || {}))}</b></td>`).join('')}<td><b>${mfmt(D.metric, mval(D.metric, tot))}</b></td></tr></tbody></table>
        <p class="sub" style="font-size:12px">Darker cells are higher values. Meta only reports age and gender for people who are signed in, so “Unknown” can be a large group.</p>`;
      $('#dMetric').onchange = (e) => { D.metric = e.target.value; drawBody(); }; return;
    }
    if (tab === 'hour' || tab === 'weekday') {
      let rows, note = '';
      const hl = (h) => (h === 0 ? '12a' : h < 12 ? h + 'a' : h === 12 ? '12p' : h - 12 + 'p');
      if (tab === 'hour') { rows = d.hour.map((r) => ({ m: r, h: parseInt(r.key, 10) })).filter((r) => !isNaN(r.h)).sort((a, b) => a.h - b.h).map((r) => ({ label: hl(r.h), show: r.h % 3 === 0, m: r.m })); note = `hours are in the ad account’s time zone (${esc(d.account.timezone || '')})`; }
      else { const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; const by = names.map(() => []); for (const x of d.daily) by[new Date(x.date + 'T12:00:00Z').getUTCDay()].push(x); rows = [1, 2, 3, 4, 5, 6, 0].map((k) => ({ label: names[k], show: true, m: by[k].length ? sumM(by[k]) : null, days: by[k].length })); note = 'totals for each weekday inside the selected dates'; }
      rows = rows.filter((r) => r.m); if (!rows.length) { box.innerHTML = '<div class="empty">No data for this window.</div>'; return; }
      const vs = rows.map((r) => mval(D.metric, r.m) || 0), max = Math.max(...vs, 1e-9), best = vs.indexOf(max);
      box.innerHTML = `<div class="row between" style="margin:10px 0">${picker('dMetric')}<span class="sub" style="margin:0">Best: ${esc(rows[best].label)} (${mfmt(D.metric, vs[best])}) · ${note}</span></div>
        <div class="hours ${tab}">${rows.map((r, i) => `<div class="hr" title="${esc(r.label)}: ${mfmt(D.metric, vs[i])}"><b>${tab === 'weekday' ? mfmt(D.metric, vs[i]) : ''}</b><i style="height:${Math.max(2, (vs[i] / max) * 100)}%"></i><span>${r.show ? esc(r.label) : ''}</span></div>`).join('')}</div>`;
      $('#dMetric').onchange = (e) => { D.metric = e.target.value; drawBody(); }; return;
    }
    if (tab === 'actions') {
      const rows = d.actions; if (!rows.length) { box.innerHTML = '<div class="empty">Meta reported no conversion actions for this window.</div>'; return; }
      const max = Math.max(...rows.map((r) => r.count), 1);
      box.innerHTML = `<p class="sub" style="margin:10px 0">Every action Meta attributes to your ads, not only the ones counted as “Results”. Names are Meta’s own.</p><table class="adtable"><thead><tr><th>Action</th><th>Count</th><th>Cost per action</th><th>Value</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="nm"><span class="nt">${esc(r.type.replace(/^onsite_conversion\./, 'on Meta · ').replace(/^offsite_conversion\.fb_pixel_/, 'pixel · ').replace(/_/g, ' '))}</span><div class="bar slim"><i style="width:${(r.count / max) * 100}%"></i></div></td><td>${Math.round(r.count).toLocaleString()}</td><td>${r.cost === null ? '—' : dm(r.cost)}</td><td>${r.value ? dm(r.value) : '—'}</td></tr>`).join('')}</tbody></table>`; return;
    }
    if (tab === 'quality') {
      const rows = d.rankings; if (!rows.length) { box.innerHTML = '<div class="empty">Meta only ranks ads after about 500 impressions. None of your ads have rankings for this window yet.</div>'; return; }
      const pill = (v) => { const t = String(v || '').toLowerCase(); if (!t || t === 'unknown') return '<span class="pill new">—</span>'; const cls = t.startsWith('above') ? 'ok' : t.includes('below') ? 'error' : 'new'; return `<span class="pill ${cls}">${esc(t.replace(/^below_average_(\d+)$/, 'below avg · bottom $1%').replace(/_/g, ' ').replace('above average', 'above avg'))}</span>`; };
      box.innerHTML = `<p class="sub" style="margin:10px 0">How Meta ranks each ad against others competing for the same audience. “Below” on any of the three is the quickest hint for what to fix in the creative.</p><table class="adtable"><thead><tr><th>Ad</th><th>Spend</th><th>Impr.</th><th>Quality</th><th>Engagement</th><th>Conversion</th></tr></thead><tbody>${[...rows].sort((a, b) => b.spend - a.spend).map((r) => `<tr><td class="nm"><span class="nt" title="${esc(r.name)}">${esc(r.name)}</span><span class="tag">${esc(r.campaign || '')}</span></td><td>${dm(r.spend)}</td><td>${r.impressions.toLocaleString()}</td><td>${pill(r.quality)}</td><td>${pill(r.engagement)}</td><td>${pill(r.conversion)}</td></tr>`).join('')}</tbody></table>`; return;
    }
    const src = tab === 'placement' ? d.placement.map((r) => ({ ...r, name: prettyPlace(r.key) })) : tab === 'device' ? d.device.map((r) => ({ ...r, name: String(r.key).replace(/^./, (c) => c.toUpperCase()) }))
      : tab === 'region' ? d.region.map((r) => ({ ...r, name: r.key })) : tab === 'campaigns' ? d.campaigns : tab === 'adsets' ? d.adsets : d.ads;
    const cols = ['spend', 'impressions', 'reach', 'linkClicks', 'ctr', 'cpc', 'cpm', 'results', 'cpr'];
    if (!src.length) { box.innerHTML = '<div class="empty">No data for this window.</div>'; return; }
    const num = (r) => { const v = mval(D.sort.k, r); return v === null || !isFinite(v) ? -1 : v; };
    let rows = [...src].sort((a, b) => (D.sort.k === 'name' ? String(a.name || '').localeCompare(String(b.name || '')) * -D.sort.dir : (num(a) - num(b)) * D.sort.dir));
    const total = rows.length, capped = tab === 'region' && !D.showAll && total > REGION_CAP; if (capped) rows = rows.slice(0, REGION_CAP);
    const maxS = Math.max(...rows.map((r) => r.spend), 1), tot = sumM(src), th = (k, l) => `<th data-s="${k}" class="srt ${D.sort.k === k ? 'on' : ''}">${l}${D.sort.k === k ? (D.sort.dir < 0 ? ' ↓' : ' ↑') : ''}</th>`;
    box.innerHTML = `<div class="row between" style="margin:10px 0"><span class="sub" style="margin:0">Click a column to sort.</span><button class="soft" id="dCopy">Copy table</button></div><table class="adtable"><thead><tr>${th('name', 'Name')}${cols.map((k) => th(k, MET[k].l)).join('')}</tr></thead><tbody>
      <tr class="tot"><td class="nm">All</td>${cols.map((k) => `<td>${mfmt(k, mval(k, tot))}</td>`).join('')}</tr>
      ${rows.map((r) => `<tr><td class="nm"><span class="nt" title="${esc(r.name)}">${esc(r.name || '(none)')}</span>${r.campaign ? `<span class="tag">${esc(r.campaign)}</span>` : ''}<div class="bar slim"><i style="width:${(r.spend / maxS) * 100}%"></i></div></td>${cols.map((k) => `<td>${mfmt(k, mval(k, r))}</td>`).join('')}</tr>`).join('')}</tbody></table>
      ${capped ? `<button class="ghost" id="dAll">Show all ${total} regions</button>` : ''}`;
    box.querySelector('thead').onclick = (e) => { const t = e.target.closest('[data-s]'); if (!t) return; D.sort = { k: t.dataset.s, dir: D.sort.k === t.dataset.s ? -D.sort.dir : -1 }; drawBody(); };
    const all = $('#dAll'); if (all) all.onclick = () => { D.showAll = true; drawBody(); };
    $('#dCopy').onclick = async () => { const tsv = [['Name', ...cols.map((k) => MET[k].l)], ...rows.map((r) => [r.name, ...cols.map((k) => { const v = mval(k, r); return v === null || !isFinite(v) ? '' : +v.toFixed(4); })])].map((x) => x.join('\t')).join('\n'); try { await navigator.clipboard.writeText(tsv); toast('Copied. Paste into a sheet.'); } catch (_) { toast('Copy was blocked.'); } };
  }



  // ---------- Google Analytics 4 in depth (Overview) ----------
  const G = { tab: 'channels', basis: 'all', sort: null, bar: 'sessions', line: 'keyEvents', showAll: false, d: null };
  const GM = {
    sessions: { l: 'Sessions', t: 'n', v: (m) => m.sessions }, users: { l: 'Users', t: 'n', v: (m) => m.users }, newUsers: { l: 'New users', t: 'n', v: (m) => m.newUsers },
    newShare: { l: 'New user share', t: 'p', v: (m) => rt(m.newUsers, m.users, 100) }, engaged: { l: 'Engaged sessions', t: 'n', v: (m) => m.engaged },
    engRate: { l: 'Engagement rate', t: 'p', v: (m) => rt(m.engaged, m.sessions, 100) }, keyEvents: { l: 'Conversions (key events)', t: 'n', v: (m) => m.keyEvents, note: 'Key events Lumen counts as conversions (browsing events like page_view are left out)' },
    keRate: { l: 'Key event rate', t: 'p', v: (m) => rt(m.keyEvents, m.sessions, 100), note: 'Key events per session' }, revenue: { l: 'Revenue', t: 'r', v: (m) => m.revenue },
    pageviews: { l: 'Page views', t: 'n', v: (m) => m.pageviews }, avgDuration: { l: 'Avg. session', t: 'd', v: (m) => m.avgDuration }, bounceRate: { l: 'Bounce rate', t: 'f', low: 1, v: (m) => m.bounceRate }
  };
  const gfmt = (k, v) => v === null || v === undefined || !isFinite(v) ? '—' : GM[k].t === 'p' ? v.toFixed(1) + '%' : GM[k].t === 'f' ? (v * 100).toFixed(1) + '%' : GM[k].t === 'r' ? '$' + (v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(2)) : GM[k].t === 'd' ? Math.floor(v / 60) + 'm ' + String(Math.round(v % 60)).padStart(2, '0') + 's' : Math.round(v).toLocaleString();
  const gnorm = (t) => ({ ...t, engaged: t.engaged, users: t.users });
  const GTILES = ['sessions', 'users', 'newUsers', 'newShare', 'engaged', 'engRate', 'keyEvents', 'keRate', 'revenue', 'pageviews', 'avgDuration', 'bounceRate'];
  const GPICK = ['sessions', 'users', 'newUsers', 'engaged', 'keyEvents', 'revenue'];

  async function ga4Dive(force) {
    const host = $('#ga'); if (!host) return; const { from, to } = getRange();
    host.innerHTML = '<div class="card"><h2>Website traffic (Google Analytics)</h2><p class="sub">Loading from Google Analytics…</p></div>';
    let d; try { d = G.d = await lumen.ga4Report(st.ws, from, to, !!force); } catch (e) { if ($('#ga')) $('#ga').innerHTML = `<div class="card"><h2>Website traffic (Google Analytics)</h2><div class="note">${esc(e.message)}</div><button class="soft" id="gaRetry">Try again</button></div>`; const r = $('#gaRetry'); if (r) r.onclick = () => ga4Dive(true); return; }
    if (!$('#ga') || st.view !== 'overview') return; drawGa(); drawSideChannels();
  }

  function drawGa() {
    const host = $('#ga'), d = G.d; if (!host || !d) return;
    const T = gnorm(d.totals), P = gnorm(d.prevTotals), hasPrev = P.sessions > 0;
    const gv = (k, m) => GM[k].v(m);
    const delta = (k) => { const a = gv(k, T), b = gv(k, P); if (!hasPrev || !b || a === null || a === undefined) return '<span class="d flat">—</span>'; const pc = ((a - b) / b) * 100; if (Math.abs(pc) < 0.5) return '<span class="d flat">flat</span>'; const up = pc > 0, good = GM[k].low ? !up : up; return `<span class="d ${good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(pc).toFixed(1)}%</span>`; };
    const lg = layout().gaTiles, tiles = lg && lg.length ? lg : GTILES.filter((k) => ['sessions', 'users', 'newUsers', 'newShare', 'engaged', 'engRate', 'keyEvents', 'keRate'].includes(k) || (gv(k, T) || 0) > 0);
    const opts = (sel) => GPICK.map((k) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${GM[k].l}</option>`).join('');
    const vis = d.visitors.find((x) => x.name === 'new') || {}, ret = d.visitors.find((x) => x.name === 'returning') || {}, vt = (vis.sessions || 0) + (ret.sessions || 0) || 1;
    const dly = (d.daily || []).map((x) => ({ ...x, users: x.users, engaged: x.engaged, revenue: x.revenue }));
    host.innerHTML = `<div class="card deep"><div class="row between"><div><h2 style="margin:0">Website traffic · Google Analytics</h2><p class="sub" style="margin:2px 0 0">Property ${esc(d.property)} · compared with ${esc(shortDate(d.previous.since))} – ${esc(shortDate(d.previous.until))}</p></div><button class="soft noprint" id="gaRefresh">Refresh</button></div>
      ${d.warnings.length ? `<div class="note" style="margin-top:10px">Some parts could not load: ${esc(d.warnings.join(' · ').slice(0, 300))}</div>` : ''}
      <div class="mtiles">${tiles.map((k) => `<div class="mt" title="${esc(GM[k].note || '')}"><div class="l">${GM[k].l}</div><div class="v">${gfmt(k, gv(k, T))}</div>${delta(k)}<div class="sp" data-k="${k}"></div></div>`).join('')}</div>
      ${vis.sessions || ret.sessions ? `<div class="nvr"><div><small>New visitors</small><b>${Math.round(vis.sessions || 0).toLocaleString()} sessions</b><span>${(((vis.sessions || 0) / vt) * 100).toFixed(0)}% · ${Math.round(vis.keyEvents || 0)} key events</span></div><div class="nvbar"><i style="width:${((vis.sessions || 0) / vt) * 100}%"></i></div><div><small>Returning visitors</small><b>${Math.round(ret.sessions || 0).toLocaleString()} sessions</b><span>${(((ret.sessions || 0) / vt) * 100).toFixed(0)}% · ${Math.round(ret.keyEvents || 0)} key events</span></div></div>` : ''}
      <div class="row between" style="margin-top:18px"><h3 style="margin:0">Trend</h3><div class="row"><label class="inl">Bars <select id="gBar">${opts(G.bar)}</select></label><label class="inl">Line <select id="gLine">${opts(G.line)}</select></label></div></div><div id="gChart" class="chartbox"></div>
      <div class="row between" style="margin-top:18px"><h3 style="margin:0">Breakdowns</h3><div class="row"><div class="seg" id="gBasis"><button data-b="all" class="${G.basis === 'all' ? 'on' : ''}">All traffic</button><button data-b="new" class="${G.basis === 'new' ? 'on' : ''}">New users</button></div></div></div>
      <div class="seg" id="gTabs" style="margin-top:10px">${[['channels', 'Channels'], ['cities', 'Cities'], ['regions', 'Regions'], ['sources', 'Source / medium'], ['campaigns', 'Campaigns'], ['pages', 'Landing pages'], ['devices', 'Devices'], ['events', 'Key events']].map(([k, l]) => `<button data-t="${k}" class="${G.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div id="gBody"></div></div>`;
    for (const sp of host.querySelectorAll('.sp')) sp.append(Charts.spark(dly.map((x) => gv(sp.dataset.k, x) || 0), 'var(--c2)'));
    const chart = () => { const A = G.bar, B = G.line, ser = dly.map((x) => ({ date: x.date, a: gv(A, x) || 0, b: gv(B, x) || 0 })); dailyChart($('#gChart'), ser, fmt, { a: { key: 'a', label: GM[A].l, fmt: (v) => gfmt(A, v) }, b: { key: 'b', label: GM[B].l, fmt: (v) => gfmt(B, v) } }); };
    if (dly.length) chart(); else $('#gChart').innerHTML = '<div class="empty">No daily data in this window.</div>';
    $('#gBar').onchange = (e) => { G.bar = e.target.value; chart(); }; $('#gLine').onchange = (e) => { G.line = e.target.value; chart(); };
    $('#gaRefresh').onclick = () => ga4Dive(true);
    $('#gBasis').onclick = (e) => { const b = e.target.closest('[data-b]'); if (!b) return; G.basis = b.dataset.b; G.sort = null; $('#gBasis').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); drawGaBody(); };
    $('#gTabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; G.tab = b.dataset.t; G.sort = null; G.showAll = false; $('#gTabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); drawGaBody(); };
    drawGaBody();
  }

  function drawGaBody() {
    const d = G.d, box = $('#gBody'); if (!box) return; const tab = G.tab, nw = G.basis === 'new';
    const f0 = (v) => Math.round(v || 0).toLocaleString(), pc = (a, b) => (b ? ((a / b) * 100).toFixed(1) + '%' : '—'), usd = (v) => (v ? gfmt('revenue', v) : '—');
    if (tab === 'events') {
      const ev = d.keyEventNames, tot = ev.reduce((a, x) => a + x.count, 0) || 1, ch = [...d.channels].sort((a, b) => b.keyEvents - a.keyEvents).filter((c) => c.keyEvents > 0);
      box.innerHTML = `<p class="sub" style="margin:10px 0">Key events are the actions you marked as conversions in GA4 (leads, sign-ups, purchases…). Event names are GA4’s own.</p>
        <div class="cols2" style="gap:18px;align-items:start"><div><h3 class="h3">By key event</h3>${ev.length ? `<table class="adtable"><thead><tr><th>Event</th><th>Count</th><th>Share</th><th>Value</th></tr></thead><tbody>${ev.map((x) => `<tr><td class="nm"><span class="nt">${esc(x.name)}</span><div class="bar slim"><i style="width:${(x.count / ev[0].count) * 100}%"></i></div></td><td>${f0(x.count)}</td><td>${pc(x.count, tot)}</td><td>${usd(x.revenue)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No key events in this window. Mark events as key events in GA4 Admin.</div>'}</div>
        <div><h3 class="h3">By channel</h3>${ch.length ? `<table class="adtable"><thead><tr><th>Channel</th><th>Key events</th><th>Rate</th><th>From new visitors</th></tr></thead><tbody>${ch.map((c) => `<tr><td class="nm"><span class="nt">${esc(c.name)}</span><div class="bar slim"><i style="width:${(c.keyEvents / ch[0].keyEvents) * 100}%"></i></div></td><td>${f0(c.keyEvents)}</td><td>${pc(c.keyEvents, c.sessions)}</td><td>${pc(c.newKeyEvents, c.keyEvents)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No key events.</div>'}</div></div>`;
      return;
    }
    let rows = { channels: d.channels, cities: d.cities.map((c) => ({ ...c, name: c.name + (c.region && c.region !== '(not set)' ? ', ' + c.region : '') })), regions: d.regions.map((c) => ({ ...c, name: c.name + (c.country ? ' · ' + c.country : '') })), sources: d.sources, campaigns: d.campaigns, pages: d.pages, devices: d.devices.map((c) => ({ ...c, name: String(c.name).replace(/^./, (x) => x.toUpperCase()) })) }[tab] || [];
    rows = rows.filter((r) => r.name && r.name !== '(not set)' && !/^\(not set\)/.test(r.name));
    const isCh = tab === 'channels';
    const COLS = nw
      ? (isCh ? [['newUsers', 'New users', (r) => f0(r.newUsers)], ['nshare', 'Share of new users', (r, t) => pc(r.newUsers, t.newUsers)], ['newSessions', 'New-visitor sessions', (r) => f0(r.newSessions)], ['newKeyEvents', 'Key events (new)', (r) => f0(r.newKeyEvents)], ['nkr', 'Key event rate (new)', (r) => pc(r.newKeyEvents, r.newSessions)], ['returningSessions', 'Returning sessions', (r) => f0(r.returningSessions)], ['sessions', 'All sessions', (r) => f0(r.sessions)]]
        : [['newUsers', 'New users', (r) => f0(r.newUsers)], ['nshare', 'Share of new users', (r, t) => pc(r.newUsers, t.newUsers)], ['nofusers', 'New % of users', (r) => pc(r.newUsers, r.users)], ['users', 'All users', (r) => f0(r.users)], ['sessions', 'Sessions', (r) => f0(r.sessions)], ['keyEvents', 'Key events (all)', (r) => f0(r.keyEvents)]])
      : [['sessions', 'Sessions', (r) => f0(r.sessions)], ['users', 'Users', (r) => f0(r.users)], ['newUsers', 'New users', (r) => f0(r.newUsers)], ['nofusers', 'New %', (r) => pc(r.newUsers, r.users)], ['engaged', 'Engaged', (r) => f0(r.engaged)], ['engRate', 'Eng. rate', (r) => pc(r.engaged, r.sessions)], ['keyEvents', 'Key events', (r) => f0(r.keyEvents)], ['keRate', 'Key event rate', (r) => pc(r.keyEvents, r.sessions)], ['revenue', 'Revenue', (r) => usd(r.revenue)]];
    const sortVal = (r, k) => ({ nshare: r.newUsers, nofusers: rt(r.newUsers, r.users) || 0, engRate: rt(r.engaged, r.sessions) || 0, keRate: rt(r.keyEvents, r.sessions) || 0, nkr: rt(r.newKeyEvents, r.newSessions) || 0 })[k] ?? r[k] ?? 0;
    const sk = G.sort ? G.sort.k : COLS[0][0], sd = G.sort ? G.sort.dir : -1;
    rows = [...rows].sort((a, b) => (sk === 'name' ? String(a.name).localeCompare(String(b.name)) * -sd : (sortVal(a, sk) - sortVal(b, sk)) * sd));
    const total = rows.length, cap = ['cities', 'regions', 'pages', 'sources', 'campaigns'].includes(tab) && !G.showAll && total > 20; if (cap) rows = rows.slice(0, 20);
    const all = (st.ga4tot = d.totals), mx = Math.max(...rows.map((r) => sortVal(r, COLS[0][0])), 1), T = { newUsers: d.totals.newUsers || 1 };
    if (!rows.length) { box.innerHTML = `<div class="empty">No ${tab} data in this window.</div>`; return; }
    box.innerHTML = `<div class="row between" style="margin:10px 0"><span class="sub" style="margin:0">${nw ? 'New users: people on their first visit. Click a column to sort.' : 'Click a column to sort.'}</span><button class="soft" id="gCopy">Copy table</button></div><table class="adtable"><thead><tr><th data-s="name" class="srt">Name</th>${COLS.map(([k, l]) => `<th data-s="${k}" class="srt ${sk === k ? 'on' : ''}">${l}${sk === k ? (sd < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><td class="nm"><span class="nt" title="${esc(r.name)}">${esc(r.name)}</span><div class="bar slim"><i style="width:${(sortVal(r, COLS[0][0]) / mx) * 100}%"></i></div></td>${COLS.map(([, , f]) => `<td>${f(r, T)}</td>`).join('')}</tr>`).join('')}</tbody></table>${cap ? `<button class="ghost" id="gAll">Show all ${total}</button>` : ''}`;
    box.querySelector('thead').onclick = (e) => { const t = e.target.closest('[data-s]'); if (!t) return; G.sort = { k: t.dataset.s, dir: sk === t.dataset.s ? -sd : -1 }; drawGaBody(); };
    const al = $('#gAll'); if (al) al.onclick = () => { G.showAll = true; drawGaBody(); };
    $('#gCopy').onclick = async () => { const tsv = [['Name', ...COLS.map((c) => c[1])], ...rows.map((r) => [r.name, ...COLS.map(([, , f]) => String(f(r, T)).replace(/,/g, ''))])].map((x) => x.join('\t')).join('\n'); try { await navigator.clipboard.writeText(tsv); toast('Copied. Paste into a sheet.'); } catch (_) { toast('Copy was blocked.'); } };
  }

  // ---------- Overview sidebar: funnel, video, top ads, Page/Instagram, after the click ----------
  const sc = (id, title, body, extra = '') => `<div class="card side" id="${id}"><div class="row between"><h2>${title}</h2>${extra}</div>${body}</div>`;
  function sideInit(conns, from, to) {
    const side = $('#side'); if (!side) return;
    const has = (k) => conns.some((c) => c.kind === k), L = layout();
    const html = { funnel: '<div id="sFunnel"></div>', video: '<div id="sVideo"></div>', top: '<div id="sTop"></div>',
      organic: has('meta-pages') ? sc('sOrg', 'Page &amp; Instagram', '<p class="sub">Loading…</p>') : '', after: has('ga4') || has('youtube') ? sc('sAfter', 'After the click', '<p class="sub">Loading…</p>') : '' };
    side.innerHTML = L.side.filter(shown).map((k) => html[k]).join('');
    if (has('meta-pages') && shown('organic')) organic(false);
    if ((has('ga4') || has('youtube')) && shown('after')) afterClick(from, to);
    drawSideMeta();
  }
  function drawSideMeta() {
    const d = st.deep; if (!d || !$('#side')) return; const T = d.totals;
    const put = (id, html) => { const el = $('#' + id); if (el) el.innerHTML = html; };
    const steps = [['Impressions', T.impressions], ['Link clicks', T.linkClicks], ['Landing page views', T.landingViews], ['Results', T.results]].filter(([, v], i) => i < 2 || v > 0);
    const lg = (v) => Math.log10(v + 1), top = lg(steps[0][1]) || 1;
    put('sFunnel', steps[0][1] ? sc('sf', 'Funnel', steps.map(([l, v], i) => { const prev = i ? steps[i - 1][1] : null; return `<div class="fn"><div class="row between"><span>${l}</span><b>${Math.round(v).toLocaleString()}</b></div><div class="bar"><i style="width:${Math.max(3, (lg(v) / top) * 100)}%"></i></div>${prev ? `<small>${((v / prev) * 100).toFixed(prev > 1e4 ? 2 : 1)}% of ${steps[i - 1][0].toLowerCase()}</small>` : ''}</div>`; }).join('') + '<p class="sub" style="font-size:11px;margin:8px 0 0">Bars use a log scale so every step stays visible. Results are real conversions only.</p>') : '');
    put('sVideo', T.videoViews > 0 || T.thruplays > 0 ? sc('sv', 'Video', (() => { const base = T.videoViews || T.thruplays || 1; const r = [['3-sec plays', T.videoViews], ['25% watched', T.p25], ['50% watched', T.p50], ['75% watched', T.p75], ['95% watched', T.p95], ['ThruPlays', T.thruplays]].filter(([, v]) => v > 0); return r.map(([l, v]) => `<div class="fn"><div class="row between"><span>${l}</span><b>${Math.round(v).toLocaleString()}</b></div><div class="bar"><i style="width:${Math.min(100, (v / base) * 100)}%"></i></div></div>`).join('') + (T.thruplays && T.spend ? `<p class="sub" style="font-size:12px;margin:8px 0 0">${dm(T.spend / T.thruplays)} per ThruPlay</p>` : ''); })()) : '');
    const TM = ['results', 'cpr', 'spend', 'impressions', 'reach', 'frequency', 'linkClicks', 'ctr', 'cpc', 'cpm', 'clicks', 'cpcAll', 'engagement', 'landingViews', 'cpl', 'convRate'];
    const m = TOPAD.metric, low = !!MET[m].low, minImp = 500;
    const pool = d.ads.filter((a) => a.spend > 0 && (!low || a.impressions >= minImp) && mval(m, a) !== null && isFinite(mval(m, a)) && (!low || mval(m, a) > 0));
    const ads = pool.sort((a, b) => (low ? mval(m, a) - mval(m, b) : mval(m, b) - mval(m, a))).slice(0, 8), mx = Math.max(...ads.map((a) => mval(m, a)), 1e-9);
    put('sTop', d.ads.length ? sc('st', 'Top ads', (ads.length ? ads.map((a) => { const v = mval(m, a); const w = low ? (1 - (v - mval(m, ads[0])) / (Math.max(...ads.map((x) => mval(m, x))) - mval(m, ads[0]) || 1) * .8) : v / mx; return `<div class="fn"><div class="row between"><span class="nt" title="${esc(a.name)}">${esc(a.name)}</span><b>${mfmt(m, v)}</b></div><div class="bar"><i style="width:${Math.max(4, w * 100)}%"></i></div><small>${dm(a.spend)} spent · ${Math.round(a.results)} results · ${a.linkClicks.toLocaleString()} link clicks · ${mfmt('ctr', mval('ctr', a))} CTR · ${mfmt('cpc', mval('cpc', a))} CPC</small></div>`; }).join('') : '<p class="sub">No ads with enough data for this metric.</p>') + (low ? `<p class="sub" style="font-size:11px;margin:6px 0 0">Lower is better. Ads under ${minImp} impressions are left out.</p>` : ''),
      `<label class="inl">Rank by <select id="topMetric">${TM.map((k) => `<option value="${k}" ${k === m ? 'selected' : ''}>${MET[k].l}</option>`).join('')}</select></label>`) : '');
    const tmSel = $('#topMetric'); if (tmSel) tmSel.onchange = (e) => { TOPAD.metric = e.target.value; drawSideMeta(); };
  }
  async function organic(force) {
    const box = $('#sOrg'); if (!box) return;
    let o; try { o = await lumen.adsOrganic(st.ws, !!force); } catch (e) { if ($('#sOrg')) $('#sOrg').innerHTML = `<div class="row between"><h2>Page &amp; Instagram</h2></div><div class="note">${esc(e.message.slice(0, 220))}</div><p class="sub" style="font-size:12px">Reading Page posts needs <b>pages_read_engagement</b> on the posting token.</p>`; return; }
    if (!$('#sOrg')) return;
    const age = (iso) => { const dd = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 864e5)); return dd === 0 ? 'today' : dd === 1 ? 'yesterday' : dd + ' days ago'; };
    const post = (p, ig) => `<a class="pp" href="#" data-u="${esc(p.url || '')}">${p.image ? `<img src="${esc(p.image)}" alt="">` : '<span class="ph"></span>'}<span class="pt"><b>${esc((p.text || '(no caption)').slice(0, 90))}</b><small>${age(p.at)} · ${ig ? `${p.likes} likes` : `${p.reactions} reactions`} · ${p.comments} comments${ig ? '' : ` · ${p.shares} shares`}</small></span></a>`;
    const stat = (l, v) => `<div class="mt"><div class="l">${l}</div><div class="v">${Number(v).toLocaleString()}</div></div>`;
    box.innerHTML = `<div class="row between"><h2>Page &amp; Instagram</h2><button class="ghost" id="orgRefresh" aria-label="Refresh">↻</button></div>
      <div class="mtiles two">${stat('Page followers', o.page.followers || o.page.fans || 0)}${o.instagram ? stat('Instagram followers · @' + esc(o.instagram.username), o.instagram.followers) : ''}${o.page.fans && o.page.fans !== o.page.followers ? stat('Page likes', o.page.fans) : ''}${o.instagram ? stat('Instagram posts', o.instagram.media) : ''}</div>
      ${o.warnings.length ? `<div class="note" style="margin-top:8px">${esc(o.warnings.join(' · ').slice(0, 240))}</div>` : ''}
      ${o.posts.length ? `<h3>Recent Facebook posts</h3>${o.posts.slice(0, 6).map((p) => post(p, false)).join('')}` : ''}${o.igPosts.length ? `<h3>Recent Instagram posts</h3>${o.igPosts.slice(0, 6).map((p) => post(p, true)).join('')}` : ''}`;
    box.onclick = (e) => { const a = e.target.closest('[data-u]'); if (a) { e.preventDefault(); if (a.dataset.u) lumen.open(a.dataset.u); } };
    $('#orgRefresh').onclick = () => { $('#sOrg').querySelector('h2').textContent = 'Refreshing…'; organic(true); };
  }
  // Channel list in the sidebar: all sessions, with the new-visitor share and key events (live GA4 data once it has loaded).
  function drawSideChannels() {
    const box = $('#sChan'), d = G.d; if (!box || !d || !d.channels.length) return;
    const rows = [...d.channels].sort((a, b) => b.sessions - a.sessions).slice(0, 7), mx = Math.max(...rows.map((r) => r.sessions), 1);
    box.innerHTML = `<h3>Sessions by channel</h3><div class="legend" style="margin:0 0 8px"><span><i style="background:var(--c2)"></i>New visitors</span><span><i style="background:var(--c1)"></i>Returning</span></div>${rows.map((r) => `<div class="fn"><div class="row between"><span>${esc(r.name)}</span><b>${Math.round(r.sessions).toLocaleString()}</b></div><div class="bar stack" style="width:${Math.max(6, (r.sessions / mx) * 100)}%"><i style="width:${r.sessions ? (r.newSessions / r.sessions) * 100 : 0}%;background:var(--c2)"></i><i style="flex:1;background:var(--c1)"></i></div><small>${Math.round(r.newUsers).toLocaleString()} new users · ${Math.round(r.keyEvents)} key events${r.sessions ? ' · ' + ((r.keyEvents / r.sessions) * 100).toFixed(1) + '% rate' : ''}</small></div>`).join('')}`;
  }
  async function afterClick(from, to) {
    let a; try { a = await lumen.analytics(st.ws, from, to); } catch (e) { return; } const box = $('#sAfter'); if (!box) return;
    const rows = [], tile = (l, v, d) => `<div class="mt"><div class="l">${l}</div><div class="v">${v}</div>${d || ''}</div>`;
    const gm = a.ga4 && a.ga4.metrics || {}, ym = a.youtube && a.youtube.metrics || {};
    const g = (k, l, f = fmt.num) => gm[k] && rows.push(tile(l, f(gm[k].total), chg(gm[k].total, gm[k].previous)));
    g('sessions', 'GA4 sessions'); g('engaged_sessions', 'Engaged sessions'); g('key_events', 'Key events'); g('revenue', 'Revenue', fmt.money);
    if (ym.views) { rows.push(tile('YouTube views', fmt.num(ym.views.total), chg(ym.views.total, ym.views.previous))); if (ym.watch_minutes) rows.push(tile('Watch hours', fmt.num(ym.watch_minutes.total / 60), chg(ym.watch_minutes.total, ym.watch_minutes.previous))); }
    const ch = (a.ga4 && a.ga4.dims && a.ga4.dims.sessions || []).slice(0, 5), mx = Math.max(...ch.map((x) => x.total), 1);
    box.innerHTML = `<div class="row between"><h2>After the click</h2><button class="ghost" id="goAn">Analytics →</button></div>${rows.length ? `<div class="mtiles two">${rows.join('')}</div>` : '<p class="sub">No synced GA4 or YouTube data in this window yet.</p>'}
      <div id="sChan">${ch.length ? `<h3>Sessions by channel</h3>${ch.map((x) => `<div class="fn"><div class="row between"><span>${esc(x.dim)}</span><b>${fmt.num(x.total)}</b></div><div class="bar"><i style="width:${(x.total / mx) * 100}%"></i></div></div>`).join('')}` : ''}</div>`;
    drawSideChannels();
    $('#goAn').onclick = () => show('analytics');
  }

  // ---------- Overview layout (Customize): sections, order, tiles; saved per workspace ----------
  const SECTIONS = { kpis: 'Headline numbers', trend: 'Daily spend & conversions + by source', meta: 'Meta ads in depth', ga4: 'Website traffic (Google Analytics)', reviews: 'Google reviews', campaigns: 'Campaigns table' };
  const SIDES = { funnel: 'Funnel', video: 'Video', top: 'Top ads', organic: 'Page & Instagram', after: 'After the click' };
  const KPI = {
    spend: { l: 'Spend', v: (c) => c.spend, f: (v) => fmt.money(v), neutral: true, color: 'var(--c1)', key: 'spend' },
    conversions: { l: 'Conversions', v: (c) => c.conversions, f: (v) => fmt.num(v), color: 'var(--c2)', key: 'conversions' },
    cpa: { l: 'Cost per conversion', v: (c) => (c.conversions ? c.spend / c.conversions : 0), f: (v) => (v ? fmt.money(v) : '—'), low: true, color: 'var(--c1)', ser: (d) => (d.conversions ? d.spend / d.conversions : 0) },
    ctr: { l: 'Click-through rate', v: (c) => (c.impressions ? (c.clicks / c.impressions) * 100 : 0), f: (v) => fmt.pct(v), color: 'var(--c2)', ser: (d) => (d.impressions ? (d.clicks / d.impressions) * 100 : 0) },
    impressions: { l: 'Impressions', v: (c) => c.impressions, f: (v) => fmt.num(v), color: 'var(--c1)', key: 'impressions' },
    clicks: { l: 'Clicks', v: (c) => c.clicks, f: (v) => fmt.num(v), color: 'var(--c2)', key: 'clicks' },
    cpc: { l: 'Cost per click', v: (c) => (c.clicks ? c.spend / c.clicks : 0), f: (v) => (v ? fmt.money(v) : '—'), low: true, color: 'var(--c1)', ser: (d) => (d.clicks ? d.spend / d.clicks : 0) },
    cvr: { l: 'Conversion rate', v: (c) => (c.clicks ? (c.conversions / c.clicks) * 100 : 0), f: (v) => fmt.pct(v), color: 'var(--c2)', ser: (d) => (d.clicks ? (d.conversions / d.clicks) * 100 : 0) },
    revenue: { l: 'Conversion value', v: (c) => c.revenue || 0, f: (v) => fmt.money(v), color: 'var(--c2)', key: 'revenue' },
    roas: { l: 'Return on ad spend', v: (c) => (c.spend ? (c.revenue || 0) / c.spend : 0), f: (v) => (v ? v.toFixed(2) + '×' : '—'), color: 'var(--c1)', ser: (d) => (d.spend ? (d.revenue || 0) / d.spend : 0) }
  };
  const LAYOUT0 = { main: ['kpis', 'trend', 'meta', 'ga4', 'reviews', 'campaigns'], side: ['funnel', 'video', 'top', 'organic', 'after'], hidden: [], kpis: ['spend', 'conversions', 'cpa', 'ctr'], metaTiles: null, gaTiles: null, sidebar: 'right' };
  function layout() {
    const L = { ...LAYOUT0, ...(st.layout || {}) };
    const fill = (list, all) => [...list.filter((k) => all.includes(k)), ...all.filter((k) => !list.includes(k))];
    L.main = fill(L.main || [], LAYOUT0.main); L.side = fill(L.side || [], LAYOUT0.side);
    L.kpis = (L.kpis || []).filter((k) => KPI[k]); if (!L.kpis.length) L.kpis = LAYOUT0.kpis;
    return L;
  }
  const shown = (k) => !layout().hidden.includes(k);

  async function overview() {
    const main = $('#main');
    if (!st.ws) { main.innerHTML = '<div class="wrap empty">Create a workspace to begin.</div>'; return; }
    const { from, to } = getRange();
    const [s, lay] = await Promise.all([lumen.summary(st.ws, from, to), st.layoutWs === st.ws ? Promise.resolve(st.layout) : lumen.layoutGet(st.ws).catch(() => null)]);
    st.sum = s; st.layout = lay; st.layoutWs = st.ws; chartReg.clear();
    const L = layout(), c = s.current, p = s.previous, hasData = s.campaigns.length > 0;
    const delta = (k, cur, prev) => {
      if (!prev) return '<span class="d flat">no prior period</span>';
      const pc = ((cur - prev) / prev) * 100; if (Math.abs(pc) < 0.5) return '<span class="d flat">flat vs previous</span>';
      const up = pc > 0, good = k.neutral ? null : (k.low ? !up : up);
      return `<span class="d ${good === null ? 'flat' : good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(pc).toFixed(1)}% vs previous ${s.span} day${s.span === 1 ? '' : 's'}</span>`;
    };
    const maxSpend = Math.max(...s.bySource.map((b) => b.spend), 1);
    const sources = s.bySource.map((b) => `<div class="src"><span>${esc(b.source === 'demo' ? 'Demo data' : b.source === 'meta' ? 'Meta' : b.source === 'google-ads' ? 'Google Ads' : b.source)}</span><b>${fmt.money(b.spend)}</b></div><div class="bar"><i style="width:${(b.spend / maxSpend) * 100}%"></i></div><div class="sub" style="font-size:12px;margin:2px 0 10px">${fmt.num(b.conversions || 0)} conversions${b.conversions ? ' · ' + fmt.money(b.spend / b.conversions) + ' each' : ''}</div>`).join('') || '<div class="sub">No sources yet.</div>';
    const block = {
      kpis: () => `<div class="kpis n${L.kpis.length}">${L.kpis.map((k, i) => { const K = KPI[k]; return `<div class="card kpi" ${k === 'conversions' || k === 'cpa' ? 'title="Only real conversions count (see the Conversions page)"' : ''}><div class="l">${K.l}${k === 'conversions' ? ' <a href="#" class="why" data-go="conversions">what counts?</a>' : ''}</div><div class="v">${K.f(K.v(c))}</div>${delta(K, K.v(c), K.v(p))}<div class="sp" data-i="${i}"></div></div>`; }).join('')}</div>`,
      trend: () => `<div class="grid2"><div class="card"><div class="row between"><h2>Daily spend &amp; conversions</h2><div class="legend"><span><i style="background:var(--c1)"></i>Spend</span><span><i style="background:var(--c2)"></i>Conversions</span></div></div><div class="chartbox" id="chart"></div></div><div class="card"><h2>By source</h2>${sources}</div></div>`,
      meta: () => '<div id="deep"></div>', ga4: () => '<div id="ga"></div>', reviews: () => '<div id="rev"></div>',
      campaigns: () => '<div class="card"><div class="row between"><h2>Campaigns</h2><button class="soft" id="campCopy">Copy table</button></div><div id="tbl"></div></div>'
    };
    const side = L.sidebar !== 'off' && L.side.some(shown);
    main.innerHTML = `<div class="wrap xl" id="report">
      <div class="printhead"><b>${esc((st.boot.workspaces.find((w) => w.id === st.ws) || {}).name || 'Lumen')}</b> · Overview · ${esc(shortDate(from))} – ${esc(shortDate(to))}<span>Generated ${esc(new Date().toLocaleString())}</span></div>
      <div class="row between pagehead"><div><h1>Overview</h1><p class="sub">${esc(from)} → ${esc(to)}${s.latestData ? ' · latest data ' + esc(s.latestData) : ''}</p></div>
        <div class="row noprint">${rangePicker()}<button class="soft" id="custBtn">Customize</button><button class="soft" id="pdfBtn">Export PDF</button></div></div>
      ${s.earliestData && from < s.earliestData ? `<div class="note">Synced data starts ${esc(shortDate(s.earliestData))}. To see earlier days, choose more history under Sources and sync again.</div>` : ''}
      ${hasData ? '' : '<div class="note">No data in this window yet. Add a source, or sync an existing one, in Sources.</div>'}
      ${(st.boot.workspaces.find((w) => w.id === st.ws) || {}).demo ? '<div class="note">This is generated demo data so you can see how Lumen looks. Create a new workspace and connect Meta to see your own numbers.</div>' : ''}
      <div class="ovgrid ${side ? 'side-' + L.sidebar : 'side-off'}"><div class="ovmain">${L.main.filter(shown).map((k) => block[k]()).join('')}</div>
      ${side ? '<aside class="ovside" id="side"></aside>' : ''}</div></div>`;
    if (shown('kpis')) L.kpis.forEach((k, i) => { const K = KPI[k]; $(`.sp[data-i="${i}"]`).append(Charts.spark(s.series.map((d) => (K.ser ? K.ser(d) : d[K.key] || 0)), K.color)); });
    if (shown('trend')) dailyChart($('#chart'), s.series, fmt);
    if (shown('campaigns')) drawTable();
    wireRange(overview);
    $('#custBtn').onclick = customize;
    $('#pdfBtn').onclick = () => exportPdf('Overview');
    main.onclick = (e) => { const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); show(g.dataset.go); } };
    const conns = await lumen.connections(st.ws); st.conns = conns;
    if (shown('meta') && conns.some((x) => x.kind === 'meta')) deepDive(); else if (side && conns.some((x) => x.kind === 'meta')) lumen.adsInsights(st.ws, from, to, false).then((d) => { st.deep = d; dcur = d.account.currency || 'USD'; drawSideMeta(); }).catch(() => {});
    if (shown('ga4') && conns.some((x) => x.kind === 'ga4')) ga4Dive();
    if (shown('reviews')) reviewsPanel(conns, from, to);
    if (side) sideInit(conns, from, to);
  }

  // Charts redraw at the new width when the window is resized.
  const chartReg = new Map();
  function dailyChart(box, ...args) { if (!box) return; Charts.daily(box, ...args); chartReg.set(box.id || box, () => { if (box.isConnected) Charts.daily(box, ...args); }); }
  let rsz; window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { for (const [k, f] of chartReg) { f(); if (typeof k !== 'string' && !k.isConnected) chartReg.delete(k); } }, 200); });

  // ---------- Customize the Overview ----------
  function customize() {
    const L = layout(), m = $('#modal'); m.hidden = false;
    const draft = { ...L, main: [...L.main], side: [...L.side], hidden: [...L.hidden], kpis: [...L.kpis], metaTiles: L.metaTiles ? [...L.metaTiles] : null, gaTiles: L.gaTiles ? [...L.gaTiles] : null };
    const list = (key, names) => draft[key].map((k, i) => `<div class="custrow"><label class="chk"><input type="checkbox" data-vis="${k}" ${draft.hidden.includes(k) ? '' : 'checked'}> ${esc(names[k])}</label><span><button class="ghost" data-mv="${key}|${i}|-1" ${i ? '' : 'disabled'} aria-label="Move up">↑</button><button class="ghost" data-mv="${key}|${i}|1" ${i < draft[key].length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button></span></div>`).join('');
    const tiles = (key, cat, def) => { const on = draft[key] || def; return `<div class="tilepick">${Object.keys(cat).map((k) => `<label class="chk"><input type="checkbox" data-tile="${key}|${k}" ${on.includes(k) ? 'checked' : ''}> ${esc(cat[k].l)}</label>`).join('')}</div>`; };
    const draw = () => {
      m.innerHTML = `<div class="sheet wide" role="dialog" aria-label="Customize the Overview"><div class="row between"><h2>Customize the Overview</h2><button class="ghost" id="cuClose" aria-label="Close">✕</button></div>
        <p class="sub" style="margin:0 0 12px">Pick what shows and in what order. Saved for this workspace.</p>
        <div class="cols2" style="gap:22px;align-items:start"><div>
          <h3 class="h3">Main column</h3>${list('main', SECTIONS)}
          <h3 class="h3">Sidebar</h3><div class="seg" id="cuSide">${[['right', 'On the right'], ['bottom', 'Below'], ['off', 'Hidden']].map(([k, l]) => `<button data-sb="${k}" class="${draft.sidebar === k ? 'on' : ''}">${l}</button>`).join('')}</div>
          <div style="margin-top:10px">${list('side', SIDES)}</div></div>
          <div><h3 class="h3">Headline numbers</h3>${tiles('kpis', KPI, LAYOUT0.kpis)}
          <h3 class="h3">Meta tiles <small class="sub">(none ticked = automatic)</small></h3>${tiles('metaTiles', MET, [])}
          <h3 class="h3">Google Analytics tiles <small class="sub">(none ticked = automatic)</small></h3>${tiles('gaTiles', GM, [])}</div></div>
        <div class="row end" style="margin-top:16px"><button class="ghost" id="cuReset">Reset to default</button><span class="grow"></span><button class="soft" id="cuCancel">Cancel</button><button class="primary" id="cuSave">Save</button></div></div>`;
    };
    draw();
    const close = () => { m.hidden = true; m.innerHTML = ''; };
    m.onclick = async (e) => {
      if (e.target === m || e.target.closest('#cuClose') || e.target.closest('#cuCancel')) return close();
      const mv = e.target.closest('[data-mv]'); if (mv) { const [key, i, d] = mv.dataset.mv.split('|'), a = draft[key], j = +i + +d; [a[+i], a[j]] = [a[j], a[+i]]; return draw(); }
      const sb = e.target.closest('[data-sb]'); if (sb) { draft.sidebar = sb.dataset.sb; return draw(); }
      if (e.target.closest('#cuReset')) { await lumen.layoutSet(st.ws, null); st.layout = null; close(); toast('Back to the default layout'); return overview(); }
      if (e.target.closest('#cuSave')) { if (draft.metaTiles && !draft.metaTiles.length) draft.metaTiles = null; if (draft.gaTiles && !draft.gaTiles.length) draft.gaTiles = null; if (!draft.kpis.length) draft.kpis = LAYOUT0.kpis; await lumen.layoutSet(st.ws, draft); st.layout = draft; close(); toast('Layout saved'); return overview(); }
    };
    m.onchange = (e) => {
      const v = e.target.dataset.vis; if (v) { draft.hidden = e.target.checked ? draft.hidden.filter((x) => x !== v) : [...draft.hidden, v]; return; }
      const t = e.target.dataset.tile; if (t) { const [key, k] = t.split('|'); let a = draft[key] || []; a = e.target.checked ? [...a.filter((x) => x !== k), k] : a.filter((x) => x !== k); const cat = key === 'kpis' ? KPI : key === 'metaTiles' ? MET : GM; draft[key] = Object.keys(cat).filter((x) => a.includes(x)); }
    };
  }

  // ---------- PDF export of the current page ----------
  async function exportPdf(page) {
    const ws = (st.boot.workspaces.find((w) => w.id === st.ws) || {}).name || 'Lumen', { from, to } = getRange();
    document.body.classList.add('printing');
    for (const f of chartReg.values()) f();
    await new Promise((r) => setTimeout(r, 120));
    try { const file = await lumen.exportPdf(`${ws} ${page} ${from} to ${to}`, { landscape: true }); if (file) toast('Saved ' + file.split(/[\\/]/).pop()); }
    catch (e) { toast(e.message.slice(0, 160)); }
    finally { document.body.classList.remove('printing'); for (const f of chartReg.values()) f(); }
  }

  // ---------- Google reviews panel ----------
  async function reviewsPanel(conns, from, to) {
    const box = $('#rev'); if (!box) return;
    if (!conns.some((c) => c.kind === 'google-reviews')) { box.innerHTML = `<div class="card"><div class="row between"><h2>Google reviews</h2><button class="soft noprint" data-go="connections">Connect</button></div><p class="sub" style="margin:0">Add Google reviews in Sources to see your star rating, review count and the latest reviews for each location. (Hide this card with Customize.)</p></div>`; return; }
    let r; try { r = await lumen.reviews(st.ws, from, to); } catch (e) { box.innerHTML = `<div class="card"><h2>Google reviews</h2><div class="note">${esc(e.message)}</div></div>`; return; }
    if (!$('#rev')) return;
    if (!r) { box.innerHTML = '<div class="card"><h2>Google reviews</h2><p class="sub">Not synced yet. Sync it in Sources.</p></div>'; return; }
    const stars = (v) => `<span class="stars" style="--v:${(v / 5) * 100}%" aria-label="${v.toFixed(1)} stars">★★★★★</span>`;
    const recent = r.places.flatMap((p) => p.reviews.map((x) => ({ ...x, place: p.name }))).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8);
    const newTotal = r.places.every((p) => p.newInWindow === null) ? null : r.places.reduce((a, p) => a + (p.newInWindow || 0), 0);
    box.innerHTML = `<div class="card"><div class="row between"><div><h2 style="margin:0">Google reviews</h2><p class="sub" style="margin:2px 0 0">${r.places.length} location${r.places.length === 1 ? '' : 's'} · updated ${esc(new Date(r.fetchedAt).toLocaleString())}</p></div></div>
      <div class="mtiles"><div class="mt"><div class="l">Average rating</div><div class="v">${r.rating.toFixed(2)}</div>${stars(r.rating)}</div><div class="mt"><div class="l">Total reviews</div><div class="v">${r.total.toLocaleString()}</div></div>
        <div class="mt"><div class="l">New in this window</div><div class="v">${newTotal === null ? '—' : '+' + newTotal}</div>${newTotal === null ? '<span class="d flat">needs a sync from before this window</span>' : ''}</div></div>
      <div class="cols2" style="gap:18px;align-items:start;margin-top:14px"><div><h3 class="h3">By location</h3><table class="adtable"><thead><tr><th>Location</th><th>Rating</th><th>Reviews</th><th>New</th></tr></thead><tbody>${r.places.sort((a, b) => b.count - a.count).map((p) => `<tr><td class="nm"><a href="#" data-u="${esc(p.url)}" class="nt">${esc(p.name)}</a><span class="tag">${esc(p.address.split(',').slice(-3, -1).join(',').trim())}</span></td><td>${p.rating.toFixed(1)} ${stars(p.rating)}</td><td>${p.count.toLocaleString()}</td><td>${p.newInWindow === null ? '—' : '+' + p.newInWindow}</td></tr>`).join('')}</tbody></table></div>
        <div><h3 class="h3">Latest reviews</h3>${recent.length ? recent.map((x) => `<div class="rv"><div class="row between"><b>${esc(x.author)}</b><span>${stars(x.rating)}</span></div><p>${esc(x.text.slice(0, 280))}${x.text.length > 280 ? '…' : ''}</p><small>${esc(x.place)} · ${esc(x.when || (x.at ? new Date(x.at).toLocaleDateString() : ''))}</small></div>`).join('') : '<p class="sub">Google returned no review text.</p>'}
        <p class="sub" style="font-size:11px">Google shares up to five recent reviews per location this way.</p></div></div></div>`;
    box.onclick = (e) => { const a = e.target.closest('[data-u]'); if (a) { e.preventDefault(); if (a.dataset.u) lumen.open(a.dataset.u); } };
  }

  function drawTable() {
    const s = st.sum, { k, dir } = st.sort;
    const rows = s.campaigns.map((r) => ({ ...r, cpl: r.conversions ? r.spend / r.conversions : Infinity, ctr: r.impressions ? r.clicks / r.impressions : 0 }));
    rows.sort((a, b) => (typeof a[k] === 'string' ? a[k].localeCompare(b[k]) : a[k] - b[k]) * dir);
    const cols = [['name', 'Campaign'], ['spend', 'Spend'], ['impressions', 'Impr.'], ['clicks', 'Clicks'], ['ctr', 'CTR'], ['conversions', 'Conv.'], ['cpl', 'Cost / conv.']];
    $('#tbl').innerHTML = rows.length ? `<table><thead><tr>${cols.map(([key, l]) => `<th data-k="${key}" class="${key === k ? 'sorted' : ''}">${l}${key === k ? (dir < 0 ? ' ↓' : ' ↑') : ''}</th>`).join('')}</tr></thead><tbody>${rows.map((r) =>
      `<tr><td>${esc(r.name)}<span class="tag">${esc(r.source === 'demo' ? 'demo' : r.source)}</span></td><td>${fmt.money(r.spend)}</td><td>${r.impressions.toLocaleString()}</td><td>${r.clicks.toLocaleString()}</td><td>${fmt.pct(r.ctr * 100)}</td><td>${fmt.num(r.conversions)}</td><td>${isFinite(r.cpl) ? fmt.money(r.cpl) : '—'}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">No campaigns in this window.</div>';
    const cc = $('#campCopy'); if (cc) cc.onclick = async () => { const tsv = [cols.map((x) => x[1]), ...rows.map((r) => [r.name, r.spend.toFixed(2), r.impressions, r.clicks, (r.ctr * 100).toFixed(2), r.conversions, isFinite(r.cpl) ? r.cpl.toFixed(2) : ''])].map((x) => x.join('\t')).join('\n'); try { await navigator.clipboard.writeText(tsv); toast('Copied. Paste into a sheet.'); } catch (_) { toast('Copy was blocked.'); } };
    $('#tbl').onclick = (e) => { const th = e.target.closest('th'); if (!th) return; const nk = th.dataset.k; st.sort = { k: nk, dir: nk === k ? -dir : (nk === 'name' ? 1 : -1) }; drawTable(); };
  }


  // ---------- Conversions: what each source counts, and checks for things counted by mistake ----------
  async function conversions(force) {
    const main = $('#main'), { from, to } = getRange();
    main.innerHTML = `<div class="wrap xl"><div class="row between pagehead"><div><h1>Conversions</h1><p class="sub">What Lumen counts as a conversion for each source, and anything that looks wrong · ${esc(shortDate(from))} – ${esc(shortDate(to))}</p></div><div class="row noprint">${rangePicker()}<button class="soft" id="cvRefresh">Recheck</button><button class="soft" id="pdfBtn">Export PDF</button></div></div><div id="cvBody"><div class="card"><p class="sub">Checking your sources…</p></div></div></div>`;
    wireRange(() => conversions()); $('#cvRefresh').onclick = () => conversions(true); $('#pdfBtn').onclick = () => exportPdf('Conversions');
    let secs; try { secs = await lumen.convCheck(st.ws, from, to, !!force); } catch (e) { $('#cvBody').innerHTML = `<div class="note">${esc(e.message)}</div>`; return; }
    if (st.view !== 'conversions' || !$('#cvBody')) return;
    if (!secs.length) { $('#cvBody').innerHTML = '<div class="card empty">Connect Meta Ads, Google Analytics or Google Ads in Sources to check their conversions.</div>'; return; }
    const lvl = { bad: 'Problem', warn: 'Check', info: 'Note' };
    const warnList = (ws) => (ws || []).length ? `<div class="cvwarn">${ws.map((w) => `<div class="w ${w.level}"><b>${lvl[w.level] || 'Note'}</b><span>${esc(w.text)}</span></div>`).join('')}</div>` : '<div class="cvwarn"><div class="w ok"><b>Looks right</b><span>Nothing counted here looks like a mistake.</span></div></div>';
    const n0 = (v) => Math.round(v || 0).toLocaleString();
    const sec = (x) => {
      if (x.error) return `<div class="card"><h2>${esc(x.label)}</h2><div class="note">${esc(x.error)}</div></div>`;
      if (x.kind === 'meta') {
        const fams = x.families || [];
        return `<div class="card cvsec" data-id="${esc(x.id)}" data-kind="meta"><div class="row between"><div><h2 style="margin:0">Meta Ads · ${esc(x.label)}</h2><p class="sub" style="margin:2px 0 0">Counting <b>${esc(x.plan.families.map((f) => f.label).join(' + ') || 'nothing')}</b> · ${esc(x.plan.source === 'auto' ? 'automatic: ' + x.plan.why.toLowerCase() : 'chosen by you')}</p></div><div class="row noprint"><button class="ghost" data-auto>Use automatic</button><button class="primary" data-save>Save</button></div></div>
          ${warnList(x.warnings)}
          <div class="cols2" style="gap:18px;align-items:start"><div><h3 class="h3">Conversion events</h3><table class="adtable"><thead><tr><th>Count it</th><th>Event</th><th>In this window</th></tr></thead><tbody>${fams.filter((f) => f.cls === 'conversion' || f.cls === 'messaging').map((f) => `<tr><td><input type="checkbox" data-f="${esc(f.key)}" ${f.counted ? 'checked' : ''}></td><td class="nm">${esc(f.label)}${f.cls === 'messaging' ? '<span class="tag">not a sign-up</span>' : ''}</td><td>${n0(f.count)}</td></tr>`).join('') || '<tr><td colspan="3" class="sub">Meta reported no conversion events in this window.</td></tr>'}</tbody></table>
            <p class="sub" style="font-size:12px">Each event counts once, even when Meta reports it under several names (pixel, form, roll-up). Clicks, landing page views and engagement are never counted.</p></div>
          <div><h3 class="h3">What your ad sets optimize for</h3>${(x.adsets || []).length ? `<table class="adtable"><thead><tr><th>Ad set</th><th>Optimizes for</th><th>Conversion?</th></tr></thead><tbody>${x.adsets.filter((a) => !/ARCHIVED|DELETED/.test(a.status || '')).slice(0, 40).map((a) => `<tr><td class="nm"><span class="nt" title="${esc(a.name)}">${esc(a.name)}</span><span class="tag">${esc(a.campaign || '')}${/ACTIVE/.test(a.status || '') ? '' : ' · ' + esc(String(a.status || '').toLowerCase().replace(/_/g, ' '))}</span></td><td>${esc(String(a.event || '').toLowerCase().replace(/_/g, ' '))}</td><td>${a.conversion ? '<span class="pill ok">yes</span>' : `<span class="pill new" title="${esc(a.note || '')}">no</span>`}</td></tr>`).join('')}</tbody></table>` : '<p class="sub">No ad sets found.</p>'}</div></div>
          <details style="margin-top:12px"><summary>Every action Meta reported (${(x.rows || []).length})</summary><table class="adtable"><thead><tr><th>Meta’s name</th><th>What it is</th><th>Count</th><th>Cost each</th><th>Counted</th></tr></thead><tbody>${(x.rows || []).map((r) => `<tr><td class="nm"><span class="nt">${esc(r.type)}</span></td><td>${esc(r.familyLabel || r.clsLabel)}${r.family && r.channel !== 'agg' ? `<span class="tag">${r.channel === 'onsite' ? 'on Facebook/Instagram' : 'website'}</span>` : ''}</td><td>${n0(r.count)}</td><td>${r.cost === null ? '—' : dmx(r.cost, x.currency)}</td><td>${r.counted ? '✓' : ''}</td></tr>`).join('')}</tbody></table></details></div>`;
      }
      if (x.kind === 'ga4') {
        const kindL = { noise: '<span class="pill error">browsing event</span>', check: '<span class="pill new">check</span>', conversion: '' };
        return `<div class="card cvsec" data-id="${esc(x.id)}" data-kind="ga4"><div class="row between"><div><h2 style="margin:0">Google Analytics · ${esc(x.label)}</h2><p class="sub" style="margin:2px 0 0">Counting <b>${esc(x.plan.counted.join(', ') || (x.plan.all.length ? 'nothing' : 'every key event'))}</b> · ${x.plan.source === 'auto' ? 'automatic: key events minus browsing events' : 'chosen by you'} · ${n0(x.keyEvents)} conversions in ${n0(x.sessions)} sessions</p></div><div class="row noprint"><button class="ghost" data-auto>Use automatic</button><button class="primary" data-save>Save</button></div></div>
          ${warnList(x.warnings)}
          <table class="adtable"><thead><tr><th>Count it</th><th>Key event</th><th>In this window</th><th>Per session</th><th>GA4 counts it</th></tr></thead><tbody>${(x.rows || []).map((r) => `<tr><td><input type="checkbox" data-f="${esc(r.name)}" ${r.counted ? 'checked' : ''}></td><td class="nm"><span class="nt">${esc(r.name)}</span>${kindL[r.kind] || ''}</td><td>${n0(r.count)}</td><td>${x.sessions ? ((r.count / x.sessions) * 100).toFixed(1) + '%' : '—'}</td><td>${r.counting === 'ONCE_PER_SESSION' ? 'once per session' : r.counting === 'ONCE_PER_EVENT' ? 'every time' : '—'}</td></tr>`).join('') || '<tr><td colspan="5" class="sub">No key events.</td></tr>'}</tbody></table>
          <p class="sub" style="font-size:12px">This only changes what Lumen adds up. To change GA4 itself, use GA4 Admin → Events.</p></div>`;
      }
      return `<div class="card cvsec" data-id="${esc(x.id)}" data-kind="google-ads"><div class="row between"><div><h2 style="margin:0">Google Ads · ${esc(x.label)}</h2><p class="sub" style="margin:2px 0 0">Counting primary conversion actions${x.plan.exclude.length ? `, except ${x.plan.exclude.length} left out` : ''} · ${x.plan.source === 'auto' ? 'automatic: page views, engagement and similar left out' : 'chosen by you'}</p></div><div class="row noprint"><button class="ghost" data-auto>Use automatic</button><button class="primary" data-save>Save</button></div></div>
        ${warnList(x.warnings)}
        <table class="adtable"><thead><tr><th>Count it</th><th>Conversion action</th><th>Category</th><th>Goal</th><th>Counts</th><th>Conversions</th><th>All conv.</th></tr></thead><tbody>${(x.rows || []).map((r) => `<tr><td><input type="checkbox" data-f="${esc(r.id)}" ${r.counted ? 'checked' : ''} ${r.primary ? '' : 'disabled title="Secondary actions are never in Conversions"'}></td><td class="nm"><span class="nt">${esc(r.name)}</span>${r.status !== 'ENABLED' ? `<span class="tag">${esc(String(r.status).toLowerCase())}</span>` : ''}</td><td>${esc(String(r.category || '').toLowerCase().replace(/_/g, ' '))}</td><td>${r.primary ? 'primary' : 'secondary'}</td><td>${r.counting === 'ONE_PER_CLICK' ? 'one' : r.counting === 'MANY_PER_CLICK' ? 'every' : '—'}</td><td>${fmt.num(r.conversions)}</td><td>${fmt.num(r.allConversions)}</td></tr>`).join('') || '<tr><td colspan="7" class="sub">No conversion actions.</td></tr>'}</tbody></table></div>`;
    };
    $('#cvBody').innerHTML = secs.map(sec).join('') + '<p class="sub noprint" style="font-size:12px">Changes only affect Lumen. After you save, Lumen re-syncs that source in the background so past days use the new rule too.</p>';
    $('#cvBody').onclick = async (e) => {
      const box = e.target.closest('.cvsec'); if (!box) return;
      const id = box.dataset.id, kind = box.dataset.kind;
      if (e.target.closest('[data-auto]')) { try { await lumen.convSet(st.ws, id, kind === 'google-ads' ? null : []); toast('Back to automatic. Re-syncing…'); } catch (err) { toast(err.message); } return conversions(true); }
      if (e.target.closest('[data-save]')) {
        const boxes = [...box.querySelectorAll('input[data-f]')];
        const val = kind === 'google-ads' ? boxes.filter((b) => !b.disabled && !b.checked).map((b) => b.dataset.f) : boxes.filter((b) => b.checked).map((b) => b.dataset.f);
        if (kind !== 'google-ads' && !val.length && !confirm('Nothing is ticked, so this source will count zero conversions. Save anyway?')) return;
        try { await lumen.convSet(st.ws, id, val); toast('Saved. Re-syncing this source…'); } catch (err) { toast(err.message); }
        return conversions(true);
      }
    };
  }
  const dmx = (v, cur) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: v >= 100 ? 0 : 2 }).format(v); } catch (_) { return '$' + (+v).toFixed(2); } };

  // ---------- Analytics ----------
  const tableHtml = (cols, rows, note) => `<table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>${note || ''}`;
  const chg = (cur, prev, good = true) => {
    if (!prev) return '<span class="d flat">no prior period</span>';
    const pc = ((cur - prev) / prev) * 100; if (Math.abs(pc) < 0.5) return '<span class="d flat">flat vs previous</span>';
    const up = pc > 0; return `<span class="d ${up === good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(pc).toFixed(1)}% vs previous ${spanDays()} day${spanDays() === 1 ? '' : 's'}</span>`;
  };
  const kpiCard = (l, v, d, i) => `<div class="card kpi"><div class="l">${l}</div><div class="v">${v}</div>${d}<div class="sp" data-i="${i}"></div></div>`;

  async function analytics() {
    const main = $('#main');
    if (!st.ws) { main.innerHTML = '<div class="wrap empty">Create a workspace to begin.</div>'; return; }
    const { from, to } = getRange();
    const [a, ad, conns] = await Promise.all([lumen.analytics(st.ws, from, to), lumen.summary(st.ws, from, to), lumen.connections(st.ws)]);
    const has = (k) => conns.some((c) => c.kind === k);
    const sparks = [];
    let html = `<div class="wrap xl"><div class="row between pagehead"><div><h1>Analytics</h1><p class="sub">What happened after the click · ${esc(from)} → ${esc(to)}</p></div>
      <div class="row noprint">${rangePicker()}<button class="soft" id="pdfBtn">Export PDF</button></div></div>`;
    if (!has('ga4') && !has('youtube') && !has('salesforce')) html += `<div class="card empty">Nothing here yet.<br>Connect Google Analytics, YouTube or Salesforce in <b>Sources</b>. The <b>Guide</b> walks through each one.</div>`;

    // GA4
    const g = a.ga4, gm = g.metrics;
    if (has('ga4')) {
      html += `<h2 class="sec">Google Analytics 4</h2>`;
      if (!gm.sessions) html += '<div class="note">No GA4 data in this window yet. Sync it in Sources.</div>';
      else {
        const k = [['Sessions', 'sessions', fmt.num], ['Engaged sessions', 'engaged_sessions', fmt.num], ['Key events', 'key_events', fmt.num], ['Revenue', 'revenue', fmt.money]].filter(([, m]) => gm[m] && (m !== 'revenue' || gm[m].total > 0));
        html += `<div class="kpis">${k.map(([l, m, f]) => kpiCard(l, f(gm[m].total), chg(gm[m].total, gm[m].previous), sparks.push({ vals: gm[m].daily.map((d) => d.value), color: 'var(--c1)' }) - 1)).join('')}</div>`;
        const daily = gm.sessions.daily.map((d, i) => ({ date: d.date, sessions: d.value, key_events: gm.key_events ? gm.key_events.daily[i].value : 0 }));
        const matched = (g.dims.campaign_key_events || []).map((c) => { const hit = ad.campaigns.find((x) => x.name.toLowerCase() === c.dim.toLowerCase()); const sess = (g.dims.campaign_sessions || []).find((x) => x.dim === c.dim); return [c.dim, fmt.num(sess ? sess.total : 0), fmt.num(c.total), hit ? fmt.num(hit.conversions) : '—']; });
        html += `<div class="grid2"><div class="card"><div class="row between"><h2>Sessions &amp; key events</h2><div class="legend"><span><i style="background:var(--c1)"></i>Sessions</span><span><i style="background:var(--c2)"></i>Key events</span></div></div><div class="chartbox" id="gaChart"></div></div>
          <div class="card"><h2>Sessions by channel</h2>${tableHtml(['Channel', 'Sessions'], (g.dims.sessions || []).slice(0, 8).map((x) => [x.dim, fmt.num(x.total)]))}</div></div>`;
        html += `<div class="card" style="margin-bottom:14px"><h2>Campaign check: GA4 vs ad platforms</h2>${matched.length ? tableHtml(['GA4 campaign (utm_campaign)', 'Sessions', 'GA4 key events', 'Ad platform conversions'], matched.slice(0, 15), '<p class="sub" style="margin:10px 0 0;font-size:12px">Matched by campaign name. A “—” means no ad campaign has exactly that name. Small gaps are normal; the two systems count differently.</p>') : '<div class="sub">No tagged campaigns yet. Add utm_campaign to your ad links so GA4 can tell them apart.</div>'}</div>`;
        sparks.gaDaily = daily;
      }
    }

    // YouTube
    const y = a.youtube, ym = y.metrics;
    if (has('youtube')) {
      html += `<h2 class="sec">YouTube</h2>`;
      if (!ym.views) html += '<div class="note">No YouTube data in this window yet. Sync it in Sources.</div>';
      else {
        const net = ym.subs_gained.daily.map((d, i) => ({ date: d.date, value: d.value - (ym.subs_lost ? ym.subs_lost.daily[i].value : 0) }));
        const netT = net.reduce((s, x) => s + x.value, 0);
        const k = [['Views', ym.views.total, chg(ym.views.total, ym.views.previous), ym.views.daily.map((d) => d.value), fmt.num], ['Watch hours', ym.watch_minutes.total / 60, chg(ym.watch_minutes.total, ym.watch_minutes.previous), ym.watch_minutes.daily.map((d) => d.value / 60), fmt.num],
          ['Net subscribers', netT, '<span class="d flat">gained minus lost</span>', net.map((d) => d.value), (n) => (n > 0 ? '+' : '') + fmt.num(n)], ['Likes', ym.likes.total, chg(ym.likes.total, ym.likes.previous), ym.likes.daily.map((d) => d.value), fmt.num]];
        html += `<div class="kpis">${k.map(([l, v, d, vals, f]) => kpiCard(l, f(v), d, sparks.push({ vals, color: 'var(--c2)' }) - 1)).join('')}</div>`;
        sparks.ytDaily = ym.views.daily.map((d, i) => ({ date: d.date, views: d.value, minutes: ym.watch_minutes.daily[i].value }));
        const top = a.snapshots.find((s) => s.source === 'youtube' && s.key === 'top-videos');
        html += `<div class="grid2"><div class="card"><div class="row between"><h2>Views &amp; watch time</h2><div class="legend"><span><i style="background:var(--c1)"></i>Views</span><span><i style="background:var(--c2)"></i>Minutes watched</span></div></div><div class="chartbox" id="ytChart"></div></div>
          <div class="card"><h2>Top videos</h2>${top && top.rows.length ? tableHtml(top.columns.slice(0, 2), top.rows.map((r) => [r[0], fmt.num(r[1])])) : '<div class="sub">No videos in this window.</div>'}</div></div>`;
      }
    }

    // Salesforce
    const sf = a.snapshots.filter((s) => s.source === 'salesforce');
    if (has('salesforce')) {
      html += `<h2 class="sec">Salesforce</h2>`;
      html += sf.length ? sf.map((r) => `<div class="card" style="margin-bottom:14px"><div class="row between"><h2>${esc(r.name)}</h2><span class="sub" style="margin:0;font-size:12px">as of ${esc(new Date(r.fetched_at).toLocaleString())}</span></div>
        ${(r.headline || []).length ? `<div class="chips">${r.headline.map((h) => `<span class="chip"><b>${esc(h.value)}</b> ${esc(h.label)}</span>`).join('')}</div>` : ''}
        ${r.rows.length ? tableHtml(r.columns, r.rows, r.truncated ? '<p class="sub" style="margin:10px 0 0;font-size:12px">Showing the first 200 rows.</p>' : '') : '<div class="sub">This report returned no rows.</div>'}</div>`).join('') : '<div class="note">No report results yet. Sync it in Sources. These are the latest results, not tied to the date range above.</div>';
    }
    html += '</div>';
    main.innerHTML = html;
    document.querySelectorAll('.sp[data-i]').forEach((el) => { const sp = sparks[+el.dataset.i]; if (sp) el.append(Charts.spark(sp.vals, sp.color)); });
    if ($('#gaChart')) dailyChart($('#gaChart'), sparks.gaDaily, fmt, { a: { key: 'sessions', label: 'Sessions', fmt: fmt.num }, b: { key: 'key_events', label: 'Key events', fmt: fmt.num } });
    if ($('#ytChart')) dailyChart($('#ytChart'), sparks.ytDaily, fmt, { a: { key: 'views', label: 'Views', fmt: fmt.num }, b: { key: 'minutes', label: 'Minutes watched', fmt: fmt.num } });
    wireRange(analytics); if ($('#pdfBtn')) $('#pdfBtn').onclick = () => exportPdf('Analytics');
  }

  // ---------- Sources ----------
  const BLURB = {
    meta: 'Needs the ad account ID and a token with ads_read.', 'meta-pages': 'Needs your Page ID and a token that can post to the Page and its Instagram account.', 'google-ads': 'Needs a developer token and your customer ID. Sign in to Google first.',
    ga4: 'Needs the numeric property ID. Sign in to Google first.', youtube: 'Nothing to type. Sign in with the account that owns the channel.',
    salesforce: 'Runs the reports you list. Needs an app with the client-credentials flow.',
    'google-reviews': 'Star rating, review count and the latest reviews for each location. Needs a Google Maps Platform API key with Places API (New) turned on. No Google sign-in needed.'
  };
  const GROUPS = [['ads', 'Advertising'], ['publishing', 'Posting'], ['reviews', 'Reputation']];
  const isAdv = (m) => m.google || m.category === 'crm';

  async function connections() {
    const list = await lumen.connections(st.ws);
    const meta = st.boot.connectors.ready, g = st.boot.google;
    const fieldHtml = (f, vals = {}, has = {}) => f.multiline ? `<label>${esc(f.label)}</label><textarea name="${esc(f.key)}" rows="4" placeholder="${esc(f.placeholder || '')}">${esc(vals[f.key] || '')}</textarea>`
      : `<label>${esc(f.label)}</label><input name="${esc(f.key)}" ${f.secret ? 'type="password" autocomplete="off"' : ''} value="${f.secret ? '' : esc(vals[f.key] || '')}" placeholder="${f.secret && has[f.key] ? 'Saved — leave blank to keep' : esc(f.placeholder || '')}">`;
    const googleCard = `<div class="card"><div class="row between"><h2>Google sign-in</h2><span class="pill ${g.signedIn ? 'ok' : 'new'}">${g.signedIn ? 'signed in' : g.hasClient ? 'ready to sign in' : 'not set up'}</span></div>
      <p class="sub" style="margin-bottom:6px">One sign-in for Analytics, Google Ads and YouTube.</p>
      ${g.signedIn ? '<div class="row"><button class="soft" data-g="out">Sign out</button><button class="ghost" data-g="guide">Setup guide</button></div>' : `<form id="gClient">${fieldHtml({ key: 'clientId', label: 'OAuth client ID', placeholder: '…apps.googleusercontent.com' }, { clientId: st.googleClientId || '' })}${fieldHtml({ key: 'clientSecret', label: 'OAuth client secret', secret: true }, {}, { clientSecret: g.hasClient })}
        <div class="row" style="margin-top:16px"><button class="soft" data-g="save">Save</button><button class="primary" type="button" data-g="in" ${g.hasClient ? '' : 'disabled'}>Sign in with Google</button><button class="ghost" type="button" data-g="guide">Setup guide</button></div></form>`}</div>`;
    const connCard = (c) => { const m = meta.find((x) => x.kind === c.kind) || { fields: [] };
      return `<div class="conn-wrap"><div class="conn"><div><b>${esc(c.label)}</b> <span class="pill ${esc(c.status)}">${esc(c.status === 'ok' ? (c.kind === 'meta-pages' ? 'connected' : 'synced') : c.status)}</span>
        <div class="sub" style="margin:2px 0 0">${c.kind === 'meta-pages' ? (c.status === 'ok' ? 'Ready to post from the Calendar' : 'Not checked yet') : c.last_sync ? 'Last sync ' + esc(new Date(c.last_sync).toLocaleString()) : 'Not synced yet'}</div>${c.last_error ? `<div class="err">${esc(c.last_error)}</div>` : ''}</div>
        <div class="row">${c.kind !== 'demo' ? `<button class="soft" data-a="test" data-id="${esc(c.id)}">Test</button>` : ''}${m.fields.length ? `<button class="soft" data-a="edit" data-id="${esc(c.id)}">Edit</button>` : ''}${c.kind === 'meta-pages' ? '' : `<button class="soft" data-a="sync" data-id="${esc(c.id)}">Sync ${st.syncDays}d</button>`}<button class="ghost danger" data-a="remove" data-id="${esc(c.id)}">Remove</button></div></div>
        ${m.fields.length ? `<form class="editform" data-edit="${esc(c.id)}" hidden>${m.fields.map((f) => fieldHtml(f, c.config, c.hasSecret)).join('')}<div style="margin:14px 0 4px"><button class="primary">Save changes</button></div></form>` : ''}</div>`; };
    const addCard = (m) => { const need = m.google && !g.signedIn;
      return `<div class="card"><h2>Add ${esc(m.name)}</h2><p class="sub" style="font-size:12px;margin-bottom:0">${esc(BLURB[m.kind] || '')}</p><form data-kind="${esc(m.kind)}">${m.fields.map((f) => fieldHtml(f)).join('')}
        <div class="row" style="margin-top:16px"><button class="primary" ${need ? 'disabled' : ''}>${need ? 'Sign in to Google first' : 'Connect &amp; sync'}</button><button class="ghost" type="button" data-guide="${esc(m.kind)}">How?</button></div></form></div>`; };

    $('#main').innerHTML = `<div class="wrap"><div class="row between"><div><h1>Sources</h1><p class="sub">Where Lumen pulls numbers from. Secrets are encrypted with your computer's keychain and never shown again.</p></div><div class="row"><label style="margin:0" for="hist">History</label><select id="hist" style="width:auto">${[30, 90, 180, 365].map((d) => `<option value="${d}" ${d === st.syncDays ? 'selected' : ''}>${d} days</option>`).join('')}</select><button class="soft" id="syncAll">Sync all</button></div></div>
      <div class="card"><h2>Connected</h2>${list.map(connCard).join('') || '<div class="sub">Nothing connected in this workspace.</div>'}</div>
      ${list.some((c) => c.kind !== 'demo') ? '<div class="card" id="health"><h2>Data health</h2><p class="sub">Checking tokens and syncs…</p></div>' : ''}
      ${GROUPS.map(([cat, label]) => { const ms = meta.filter((m) => m.category === cat && !isAdv(m)); return ms.length ? `<h2 class="sec">${label}</h2><div class="cols">${ms.map(addCard).join('')}</div>` : ''; }).join('')}
      <details class="adv" ${list.some((c) => meta.some((m) => m.kind === c.kind && isAdv(m))) || g.hasClient ? 'open' : ''}><summary>More sources: Google and Salesforce (advanced setup)</summary>
        <div style="margin:14px 0">${googleCard}</div><div class="cols">${meta.filter(isAdv).map(addCard).join('')}</div></details>
      <h2 class="sec">Coming next</h2><div class="card">${st.boot.connectors.planned.map((p) => `<div class="conn"><div><b>${esc(p.name)}</b><div class="sub" style="margin:2px 0 0">${esc(p.note)}</div></div><span class="pill planned">planned</span></div>`).join('')}</div></div>`;

    $('#main').onclick = async (e) => {
      const gb = e.target.closest('[data-g]'), gd = e.target.closest('[data-guide]');
      if (gd) { st.guide = gd.dataset.guide; return show('guide'); }
      if (gb) {
        const act = gb.dataset.g;
        if (act === 'guide') { st.guide = 'google'; return show('guide'); }
        if (act === 'save') { e.preventDefault(); const f = $('#gClient'); try { await lumen.setGoogleClient(f.clientId.value, f.clientSecret.value); st.googleClientId = f.clientId.value.trim(); await refreshBoot(); toast('Saved'); } catch (err) { toast(err.message); } return connections(); }
        if (act === 'in') { gb.disabled = true; gb.textContent = 'Waiting for Google…'; try { await lumen.googleSignIn(); toast('Signed in to Google'); } catch (err) { toast(err.message.slice(0, 140)); } await refreshBoot(); return connections(); }
        if (act === 'out') { await lumen.googleSignOut(); await refreshBoot(); return connections(); }
      }
      if (e.target.id === 'syncAll') { e.target.disabled = true; let ok = 0, bad = 0; for (const c of list) { try { await lumen.syncConnection(c.id, st.syncDays); ok++; } catch (_) { bad++; } } toast(`Synced ${ok}${bad ? `, ${bad} failed` : ''}`); return connections(); }
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const id = b.dataset.id;
      if (b.dataset.a === 'edit') { const f = document.querySelector(`form[data-edit="${id}"]`); f.hidden = !f.hidden; return; }
      b.disabled = true;
      try {
        if (b.dataset.a === 'test') { const r = await lumen.testConnection(id); toast('Connected: ' + r.detail); }
        if (b.dataset.a === 'sync') { const r = await lumen.syncConnection(id, st.syncDays); toast(r.warning ? 'Synced, with a warning: ' + r.warning.slice(0, 100) : `Synced ${r.rows} rows`); }
        if (b.dataset.a === 'remove' && confirm('Remove this source and the data it brought in?')) { await lumen.removeConnection(id); toast('Removed'); }
      } catch (err) { toast(err.message.slice(0, 120)); }
      connections();
    };
    document.querySelectorAll('form[data-edit]').forEach((f) => f.onsubmit = async (e) => {
      e.preventDefault(); const cfg = Object.fromEntries(new FormData(f).entries());
      try { await lumen.updateConnection(f.dataset.edit, null, cfg); await lumen.testConnection(f.dataset.edit); toast('Saved and tested'); } catch (err) { toast(err.message.slice(0, 140)); }
      connections();
    });
    $('#hist').onchange = (e) => { st.syncDays = +e.target.value; connections(); };
    if ($('#health')) lumen.health(st.ws).then((h) => {
      const box = $('#health'); if (!box) return;
      const ago = (iso) => { if (!iso) return 'never'; const m = (Date.now() - Date.parse(iso)) / 60000; return m < 60 ? Math.max(1, Math.round(m)) + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
      const rows = h.rows.map((r) => {
        const probs = [];
        if (r.error) probs.push(r.error);
        if (r.token) { if (r.token.valid === false) probs.push('The access token no longer works' + (r.token.error ? ': ' + r.token.error : '') + '. Paste a new one with Edit.'); else if (r.token.expires) { const d = (Date.parse(r.token.expires) - Date.now()) / 864e5; if (d < 14) probs.push(`The access token expires in ${Math.max(0, Math.round(d))} days. A System User token from Business Settings never expires.`); } }
        if (r.google === false) probs.push('Signed out of Google. Sign in again under More sources.');
        const stale = r.kind !== 'meta-pages' && (!r.lastSync || Date.now() - Date.parse(r.lastSync) > 2 * 864e5);
        if (stale && !r.error) probs.push('Not synced for a while.');
        return `<div class="hrow"><span class="dot ${probs.length ? (r.token && r.token.valid === false || r.error ? 'bad' : 'warn') : 'ok'}"></span><b>${esc(r.label)}</b><span class="sub" style="margin:0">${r.kind === 'meta-pages' ? 'posting and inbox' : 'synced ' + ago(r.lastSync)}${r.token && r.token.valid && !r.token.expires ? ' · token never expires' : r.token && r.token.expires ? ' · token expires ' + esc(new Date(r.token.expires).toLocaleDateString()) : ''}</span>${probs.length ? `<div class="err">${esc(probs.join(' '))}</div>` : ''}</div>`;
      }).join('');
      box.innerHTML = `<div class="row between"><h2>Data health</h2><span class="sub" style="margin:0">${h.autoSync ? 'Background sync is on' : 'Background sync is off (Settings)'}</span></div>${rows}`;
    }).catch(() => { const box = $('#health'); if (box) box.hidden = true; });
    const gc = $('#gClient'); if (gc) gc.onsubmit = (e) => e.preventDefault();
    document.querySelectorAll('form[data-kind]').forEach((f) => f.onsubmit = async (e) => {
      e.preventDefault(); const btn = f.querySelector('button.primary'); btn.disabled = true; btn.textContent = 'Connecting…';
      const cfg = Object.fromEntries(new FormData(f).entries()); let id;
      try {
        id = await lumen.addConnection(st.ws, f.dataset.kind, null, cfg);
        await lumen.testConnection(id);
        const r = await lumen.syncConnection(id, st.syncDays);
        toast(r.warning ? 'Connected. Warning: ' + r.warning.slice(0, 100) : 'Connected and synced');
      } catch (err) { toast(err.message.slice(0, 140)); }
      connections();
    });
  }

  // ---------- Calendar ----------
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const pad = (n) => String(n).padStart(2, '0');
  const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const localInput = (iso) => { if (!iso) return ''; const d = new Date(iso); return `${dkey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const clockShort = (iso) => { const d = new Date(iso), h = d.getHours() % 12 || 12; return h + (d.getMinutes() ? ':' + pad(d.getMinutes()) : '') + (d.getHours() < 12 ? 'a' : 'p'); };
  const whenFull = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const PLAT = { facebook: 'Facebook', instagram: 'Instagram' };
  const STATUS = { draft: 'Draft', scheduled: 'Scheduled', published: 'Posted', partial: 'Partly posted', failed: 'Needs attention' };
  const needsAttention = (p) => ['failed', 'partial'].includes(p.status) || (p.results.facebook && p.results.facebook.overdue && p.status === 'scheduled');
  const dots = (p) => p.platforms.map((x) => `<i class="pd ${x}" title="${PLAT[x]}"></i>`).join('');

  async function calendar() {
    if (!st.ws) { $('#main').innerHTML = '<div class="wrap empty">Create a workspace to begin.</div>'; return; }
    const [posts, conns] = await Promise.all([lumen.posts(st.ws), lumen.connections(st.ws)]);
    st.posts = posts; st.canPost = conns.some((c) => c.kind === 'meta-pages');
    const now = new Date(), cal = st.cal || (st.cal = { y: now.getFullYear(), m: now.getMonth() });
    const first = new Date(cal.y, cal.m, 1), start = new Date(cal.y, cal.m, 1 - first.getDay()), todayKey = dkey(now);
    const byDay = {};
    for (const p of posts) if (p.scheduled_at) (byDay[dkey(new Date(p.scheduled_at))] = byDay[dkey(new Date(p.scheduled_at))] || []).push(p);
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i), k = dkey(d), list = byDay[k] || [];
      cells += `<div class="day ${d.getMonth() === cal.m ? '' : 'other'} ${k === todayKey ? 'today' : ''}" data-day="${k}"><span class="dn">${d.getDate()}</span>
        ${list.slice(0, 3).map((p) => `<button class="chip-post s-${p.status}" data-post="${esc(p.id)}">${dots(p)}<span title="${esc(clock(p.scheduled_at) + ' · ' + (p.body || p.link || 'Photo post').slice(0, 80))}">${esc(clockShort(p.scheduled_at))} ${esc((p.body || p.link || 'Photo post').slice(0, 24))}</span></button>`).join('')}${list.length > 3 ? `<span class="more">+${list.length - 3} more</span>` : ''}</div>`;
    }
    const upcoming = posts.filter((p) => p.status === 'scheduled' && p.scheduled_at).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)).slice(0, 5);
    const attention = posts.filter(needsAttention), drafts = posts.filter((p) => p.status === 'draft');
    const row = (p) => `<button class="prow" data-post="${esc(p.id)}"><span>${dots(p)}</span><span class="pt">${esc((p.body || p.link || 'Photo post').slice(0, 60))}</span><span class="pw">${p.scheduled_at ? esc(whenFull(p.scheduled_at)) : 'No date yet'}</span></button>`;
    $('#main').innerHTML = `<div class="wrap"><div class="row between"><div><h1>Calendar</h1><p class="sub">Plan, schedule and publish to Facebook and Instagram.</p></div><button class="primary" id="newPost">New post</button></div>
      ${st.canPost ? '' : '<div class="note">You can plan drafts now. To publish, connect <b>Facebook &amp; Instagram posting</b> in Sources (the Guide shows how).</div>'}
      <div class="calwrap"><div class="card cal"><div class="row between calhead"><h2>${MONTHS[cal.m]} ${cal.y}</h2><div class="row"><button class="soft" id="calPrev" aria-label="Previous month">‹</button><button class="soft" id="calToday">Today</button><button class="soft" id="calNext" aria-label="Next month">›</button></div></div>
        <div class="dow">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => `<span>${x}</span>`).join('')}</div><div class="days">${cells}</div></div>
      <div class="side">
        ${attention.length ? `<div class="card attn"><h2>Needs attention</h2>${attention.map(row).join('')}</div>` : ''}
        <div class="card"><h2>Up next</h2>${upcoming.map(row).join('') || '<div class="sub" style="margin:0">Nothing scheduled.</div>'}</div>
        <div class="card"><h2>Drafts</h2>${drafts.map(row).join('') || '<div class="sub" style="margin:0">No drafts.</div>'}</div></div></div></div>`;
    const go = (dm) => { cal.m += dm; if (cal.m < 0) { cal.m = 11; cal.y--; } if (cal.m > 11) { cal.m = 0; cal.y++; } calendar(); };
    $('#calPrev').onclick = () => go(-1); $('#calNext').onclick = () => go(1); $('#calToday').onclick = () => { st.cal = null; calendar(); };
    $('#newPost').onclick = () => composer(null);
    $('#main').onclick = (e) => {
      const pb = e.target.closest('[data-post]'); if (pb) return composer(posts.find((p) => p.id === pb.dataset.post));
      const dd = e.target.closest('[data-day]'); if (dd) { const [y, m, d] = dd.dataset.day.split('-').map(Number); const t = new Date(y, m - 1, d, 10, 0); if (t < Date.now()) t.setTime(Date.now() + 3600e3 - (Date.now() % 3600e3)); composer(null, t.toISOString()); }
    };
  }

  function composer(post, presetIso) {
    const p = post || { id: null, body: '', link: '', media_path: '', media_url: '', platforms: ['facebook'], scheduled_at: presetIso || new Date(Date.now() + 3600e3 - (Date.now() % 3600e3) + 3600e3).toISOString(), status: 'draft', results: {} };
    const locked = p.status === 'scheduled', done = p.status === 'published';
    const m = $('#modal'); m.hidden = false;
    const res = p.platforms.map((x) => { const r = p.results[x]; if (!r) return ''; return `<div class="res ${esc(r.status)}"><b>${PLAT[x]}</b> ${esc(({ published: 'posted', scheduled: r.native ? 'scheduled with Meta' : 'scheduled', queued: 'waiting for its time (Lumen must be open)', failed: 'failed', missed: 'missed' })[r.status] || r.status)}${r.url ? ` · <a href="#" data-open="${esc(r.url)}">View ↗</a>` : ''}${r.error ? `<div class="err">${esc(r.error)}</div>` : ''}${r.overdue ? '<div class="err">This was due a while ago. Check Facebook to confirm it went out.</div>' : ''}</div>`; }).join('');
    m.innerHTML = `<div class="sheet" role="dialog" aria-label="Post"><div class="row between"><h2>${post ? 'Post' : 'New post'} <span class="pill ${p.status === 'published' ? 'ok' : p.status === 'failed' || p.status === 'partial' ? 'error' : 'new'}">${esc(STATUS[p.status] || p.status)}</span></h2><button class="ghost" id="mClose" aria-label="Close">✕</button></div>
      <fieldset ${locked || done ? 'disabled' : ''}><label>Post to</label><div class="row" id="plats">${Object.entries(PLAT).map(([k, v]) => `<label class="tog"><input type="checkbox" value="${k}" ${p.platforms.includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}</div>
        <label>Text</label><textarea id="pBody" rows="5" placeholder="What do you want to say?">${esc(p.body)}</textarea><div class="sub cnt" id="cnt"></div>
        <details id="aiBox"><summary>Draft captions with AI</summary><div class="aibox"><input id="brief" placeholder="What is the post about? (facts only; the AI won’t invent offers)"><div class="row" style="margin-top:8px"><button class="soft" type="button" id="draftBtn">Draft 3 options</button><span class="sub" id="draftMsg" style="margin:0"></span></div><div id="opts"></div></div></details>
        <label>Link (Facebook)</label><input id="pLink" value="${esc(p.link)}" placeholder="https://…">
        <label>Photo ${'<span class="sub" style="font-size:11px">JPEG; Instagram requires one</span>'}</label><div class="row"><button class="soft" type="button" id="pick">Choose photo…</button><button class="ghost" type="button" id="unpick" ${p.media_path ? '' : 'hidden'}>Remove</button><span class="sub" id="mname" style="margin:0"></span></div><img id="thumb" class="thumb" alt="" hidden>
        <details><summary>Or use a public image URL</summary><input id="pUrl" value="${esc(p.media_url)}" placeholder="https://… .jpg"></details>
        <label>Date &amp; time</label><input type="datetime-local" id="pWhen" value="${localInput(p.scheduled_at)}"><div class="sub" id="whenHint"></div></fieldset>
      ${res ? `<div class="results">${res}</div>` : ''}
      <div class="row end">${post && !done ? '<button class="ghost danger" id="del">Delete</button>' : ''}<span class="grow"></span>
        ${locked ? '<button class="soft" id="unsched">Unschedule to edit</button><button class="primary" id="now">Post now</button>' : done ? '<button class="soft" id="mClose2">Close</button>' : '<button class="soft" id="saveDraft">Save draft</button><button class="soft" id="sched">Schedule</button><button class="primary" id="now">Post now</button>'}</div></div>`;
    const close = () => { m.hidden = true; m.innerHTML = ''; if (st.view === 'calendar') calendar(); };
    const pb = $('#pBody', m); let media = p.media_path;
    const hint = () => {
      const t = $('#pWhen', m).value ? new Date($('#pWhen', m).value).getTime() : NaN, lead = t - Date.now(), plats = [...m.querySelectorAll('#plats input:checked')].map((x) => x.value), out = [];
      if (plats.includes('facebook')) out.push(lead >= 11 * 60e3 && lead <= 29 * 864e5 ? 'Facebook: Meta will publish this, even if Lumen is closed.' : 'Facebook: Lumen publishes this at the time, so keep Lumen open.');
      if (plats.includes('instagram')) out.push('Instagram: Lumen publishes this at the time, so keep Lumen open.');
      $('#whenHint', m).textContent = out.join(' ');
      $('#cnt', m).textContent = `${pb.value.length} characters${plats.includes('instagram') ? ' · Instagram allows up to 2,200' : ''}`;
    };
    const showThumb = async () => { const im = $('#thumb', m); $('#unpick', m).hidden = !media; if (!media) { im.hidden = true; $('#mname', m).textContent = ''; return; } try { im.src = await lumen.mediaThumb(media); im.hidden = false; $('#mname', m).textContent = 'Photo added'; } catch (_) { im.hidden = true; } };
    const gather = () => ({ id: p.id, body: pb.value, link: $('#pLink', m).value, media_path: media, media_url: $('#pUrl', m).value, platforms: [...m.querySelectorAll('#plats input:checked')].map((x) => x.value), scheduled_at: $('#pWhen', m).value ? new Date($('#pWhen', m).value).toISOString() : null });
    const act = async (btn, fn, okMsg) => { btn.disabled = true; try { const r = await fn(); toast(okMsg(r)); close(); } catch (err) { toast(err.message.slice(0, 160)); btn.disabled = false; } };
    hint(); showThumb();
    m.oninput = hint;
    $('#mClose', m).onclick = close; if ($('#mClose2', m)) $('#mClose2', m).onclick = close;
    m.onclick = (e) => { if (e.target === m) close(); const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); lumen.open(o.dataset.open); } };
    $('#pick', m).onclick = async () => { try { const r = await lumen.pickMedia(); if (r) { media = r.path; await showThumb(); } } catch (err) { toast(err.message); } };
    $('#unpick', m).onclick = () => { media = ''; showThumb(); };
    $('#draftBtn', m).onclick = async () => {
      const b = $('#draftBtn', m); b.disabled = true; $('#draftMsg', m).textContent = 'Drafting…';
      try {
        const opts = await lumen.draftCaptions({ ws: st.ws, brief: $('#brief', m).value, platforms: gather().platforms.length ? gather().platforms : ['facebook'] });
        $('#draftMsg', m).textContent = ''; const box = $('#opts', m); box.innerHTML = opts.map((o, i) => `<div class="opt"><div>${esc(o)}</div><button class="soft" type="button" data-use="${i}">Use this</button></div>`).join('');
        box.onclick = (e) => { const u = e.target.closest('[data-use]'); if (u) { pb.value = opts[+u.dataset.use]; hint(); } };
      } catch (err) { $('#draftMsg', m).textContent = err.message.slice(0, 140); }
      b.disabled = false;
    };
    if ($('#saveDraft', m)) $('#saveDraft', m).onclick = (e) => act(e.target, () => lumen.savePost(st.ws, gather()), () => 'Draft saved');
    if ($('#sched', m)) $('#sched', m).onclick = (e) => act(e.target, async () => { const s = await lumen.savePost(st.ws, gather()); return lumen.schedulePost(s.id); }, () => 'Scheduled');
    if ($('#unsched', m)) $('#unsched', m).onclick = (e) => act(e.target, () => lumen.unschedulePost(p.id), () => 'Unscheduled');
    if ($('#now', m)) $('#now', m).onclick = (e) => {
      const g = locked ? p : gather(); if (!confirm(`Post to ${g.platforms.map((x) => PLAT[x]).join(' and ') || 'nothing selected'} right now?`)) return;
      act(e.target, async () => { const s = locked ? p : await lumen.savePost(st.ws, g); return lumen.publishPostNow(s.id); }, (r) => (r.status === 'published' ? 'Posted' : r.status === 'partial' ? 'Posted to some platforms; see details' : 'Not posted; see details'));
    };
    if ($('#del', m)) $('#del', m).onclick = (e) => { if (confirm('Delete this post?')) act(e.target, () => lumen.deletePost(p.id), () => 'Deleted'); };
  }

  // ---------- Inbox (Messenger + Instagram DMs; nothing is sent until you press Approve & send) ----------
  const IBP = { messenger: 'Messenger', instagram: 'Instagram' };
  const ago = (iso) => { const s = (Date.now() - Date.parse(iso)) / 1000; if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h'; if (s < 7 * 86400) return Math.floor(s / 86400) + 'd'; return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' }); };
  const left = (ms) => (ms >= 2 * 864e5 ? Math.floor(ms / 864e5) + ' days' : ms >= 3600e3 ? Math.floor(ms / 3600e3) + 'h' : Math.max(1, Math.floor(ms / 60e3)) + ' min');
  const winText = (w) => !w ? '' : w.state === 'standard' ? `Reply window: ${left(w.msLeft)} left`
    : w.state === 'human' ? `Past 24 hours: you can still reply for ${left(w.msLeft)} (sent with Meta’s Human Agent tag, which is allowed because you approve every reply)`
    : 'Meta won’t allow a reply until they message again (it’s been more than 7 days).';
  const ib = { platform: 'all', filter: 'all', sel: null, data: null, after: {}, timer: null, saveT: null };

  async function inbox() {
    const main = $('#main');
    if (!st.ws) { main.innerHTML = '<div class="wrap empty">Create a workspace to begin.</div>'; return; }
    const conns = await lumen.connections(st.ws);
    if (!conns.some((c) => c.kind === 'meta-pages')) {
      main.innerHTML = `<div class="wrap"><h1>Inbox</h1><p class="sub">Messenger and Instagram messages, with AI drafts you approve before anything is sent.</p>
        <div class="card empty">Connect <b>Facebook &amp; Instagram posting</b> in Sources with a token that can read and send messages.<div class="row" style="justify-content:center;margin-top:14px"><button class="primary" id="ibGuide">Show me how</button><button class="soft" id="ibSrc">Open Sources</button></div></div></div>`;
      $('#ibGuide').onclick = () => { st.guide = 'inbox'; show('guide'); }; $('#ibSrc').onclick = () => show('connections');
      return;
    }
    main.innerHTML = `<div class="wrap xl"><div class="row between ibhead"><div><h1>Inbox</h1><p class="sub" id="ibSub">Loading conversations…</p></div>
      <div class="row"><div class="seg" id="ibPlat">${[['all', 'All'], ['messenger', 'Messenger'], ['instagram', 'Instagram']].map(([k, v]) => `<button data-p="${k}" class="${ib.platform === k ? 'on' : ''}">${v}</button>`).join('')}</div>
        <div class="seg" id="ibFilt">${[['all', 'Everything'], ['waiting', 'Needs reply']].map(([k, v]) => `<button data-f="${k}" class="${ib.filter === k ? 'on' : ''}">${v}</button>`).join('')}</div>
        <button class="soft" id="ibNotes">Reply notes</button><button class="soft" id="ibSentLog">Sent</button><button class="soft" id="ibRefresh">Refresh</button></div></div>
      <div id="ibWarn"></div>
      <div class="ibwrap"><div class="card iblist" id="ibList"><div class="sub" style="margin:8px">Loading…</div></div><div class="card ibthread" id="ibThread"><div class="empty">Pick a conversation.</div></div></div></div>`;
    $('#ibPlat').onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) { ib.platform = b.dataset.p; ib.after = {}; ib.sel = null; inbox(); } };
    $('#ibFilt').onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { ib.filter = b.dataset.f; $('#ibFilt').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); drawIbList(); } };
    $('#ibRefresh').onclick = () => loadIb(true, true);
    $('#ibNotes').onclick = ibNotes; $('#ibSentLog').onclick = ibSentLog;
    $('#ibList').onclick = (e) => {
      const r = e.target.closest('[data-conv]'); if (r) { ib.sel = r.dataset.conv; drawIbList(); return openThread(); }
      if (e.target.closest('#ibMore')) loadMore();
    };
    clearInterval(ib.timer); ib.timer = setInterval(() => { if (st.view === 'inbox' && document.visibilityState === 'visible') loadIb(true, false); else if (st.view !== 'inbox') clearInterval(ib.timer); }, 45000);
    await loadIb(false, true);
  }

  async function loadIb(force, reopen) {
    try {
      const before = ib.data && ib.sel && (ib.data.items.find((c) => c.id === ib.sel) || {}).updated;
      ib.data = await lumen.inboxList(st.ws, ib.platform, {}, force); ib.after = ib.data.next || {};
      if (st.view !== 'inbox' || !$('#ibList')) return;
      const p = ib.data.page;
      $('#ibSub').textContent = `${p.name || 'Your Page'}${p.igUser ? ' · @' + p.igUser : ''}. Nothing is sent until you approve it.`;
      $('#ibWarn').innerHTML = (ib.data.warnings || []).map((w) => `<div class="note">${esc(w)}</div>`).join('');
      updateBadge(ib.data.items.filter((c) => c.lastFromCustomer && c.window && c.window.state !== 'closed').length);
      drawIbList();
      const now = ib.sel && (ib.data.items.find((c) => c.id === ib.sel) || {}).updated;
      if (ib.sel && (reopen || now !== before)) openThread(true);
    } catch (e) { if ($('#ibList')) { $('#ibList').innerHTML = `<div class="note" style="margin:8px">${esc(e.message)}</div>`; $('#ibSub').textContent = 'Could not load messages.'; } }
  }

  async function loadMore() {
    try {
      const r = await lumen.inboxList(st.ws, ib.platform, ib.after, true);
      const seen = new Set(ib.data.items.map((c) => c.id));
      ib.data.items.push(...r.items.filter((c) => !seen.has(c.id))); ib.after = r.next || {}; drawIbList();
    } catch (e) { toast(e.message.slice(0, 160)); }
  }

  function drawIbList() {
    if (!ib.data || !$('#ibList')) return;
    const drafts = ib.data.drafts || {};
    const items = ib.data.items.filter((c) => ib.filter === 'all' || (c.lastFromCustomer && c.window && c.window.state !== 'closed'));
    $('#ibList').innerHTML = (items.map((c) => `<button class="ibrow ${c.id === ib.sel ? 'on' : ''}" data-conv="${esc(c.id)}">
        <span class="ibp ${c.platform}" title="${IBP[c.platform]}">${c.platform === 'instagram' ? 'IG' : 'M'}</span>
        <span class="ibn">${esc(c.customer.name)}</span><span class="ibt">${esc(ago(c.updated))}</span>
        <span class="ibs">${esc(c.snippet)}</span>
        <span class="ibb">${drafts[c.id] ? `<span class="pill new">${drafts[c.id].flag && drafts[c.id].flag.needsHuman ? 'Draft · check' : 'Draft'}</span>` : ''}${c.lastFromCustomer && c.window && c.window.state !== 'closed' ? `<span class="pill ${c.window.state === 'human' ? 'error' : 'ok'}">${c.window.state === 'human' ? 'Over 24h' : 'Needs reply'}</span>` : ''}</span></button>`).join('')
      || `<div class="empty">${ib.filter === 'waiting' ? 'Nobody is waiting on a reply.' : 'No conversations yet.'}</div>`)
      + (Object.keys(ib.after || {}).length ? '<button class="soft" id="ibMore" style="width:100%;margin-top:8px">Load more</button>' : '');
  }

  async function openThread(keepText) {
    const box = $('#ibThread'), id = ib.sel, conv = ib.data.items.find((c) => c.id === id); if (!box || !conv) return;
    const typed = keepText && $('#ibText') ? $('#ibText').value : null;
    if (!keepText) box.innerHTML = '<div class="empty">Loading…</div>';
    let t; try { t = await lumen.inboxThread(st.ws, id); } catch (e) { box.innerHTML = `<div class="note">${esc(e.message)}</div>`; return; }
    if (ib.sel !== id) return;
    const w = t.window, closed = w.state === 'closed', flag = t.draft && t.draft.flag;
    const text = typed !== null ? typed : (t.draft ? t.draft.text : '');
    box.innerHTML = `<div class="row between ibth"><div><h2 style="margin:0">${esc(t.customer.name)}</h2><span class="sub" style="margin:0;font-size:12px">${IBP[conv.platform]}</span></div>
        <a href="#" data-open="${esc(ib.data.page.url)}" class="sub" style="margin:0;font-size:12px">Open in Meta ↗</a></div>
      <div class="ibmsgs" id="ibMsgs">${t.messages.map((m) => `<div class="bub ${m.mine ? 'mine' : 'them'}"><div>${m.text ? esc(m.text) : '<i>Photo, sticker or story reply. Open in Meta to see it.</i>'}${m.text && m.attachment ? '<br><i>+ attachment</i>' : ''}</div><span>${esc(new Date(m.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span></div>`).join('') || '<div class="empty">No messages Meta can show (only the latest 20 are available).</div>'}</div>
      <div class="ibwin ${w.state}">${esc(winText(w))}</div>
      <fieldset class="ibcomp" ${closed ? 'disabled' : ''}>
        <div class="row"><input id="ibInstr" placeholder="Note for the AI (optional), e.g. “offer a callback tomorrow”"><button class="soft" type="button" id="ibAi">Draft with AI</button></div>
        <div id="ibFlag">${flag && flag.needsHuman ? `<div class="ibflag">Check before sending: ${esc(flag.reason || 'the AI could not answer this from your reply notes.')}</div>` : flag && flag.reason ? `<div class="sub" style="margin:6px 0 0;font-size:12px">${esc(flag.reason)}</div>` : ''}</div>
        <textarea id="ibText" rows="5" placeholder="${closed ? 'Reply window closed.' : 'Write a reply, or draft one with AI and edit it.'}">${esc(text)}</textarea>
        <div class="row between"><span class="sub" id="ibCnt" style="margin:0;font-size:12px"></span><div class="row"><button class="ghost" type="button" id="ibClear">Clear</button>${ib.data.copyMode
          ? '<button class="soft" type="button" id="ibSend" title="Meta blocks this until your app passes App Review">Approve &amp; send</button><button class="primary" type="button" id="ibCopy">Copy &amp; open in Meta</button>'
          : '<button class="soft" type="button" id="ibCopy" title="Copies the reply and opens this conversation in Meta Business Suite">Copy &amp; open in Meta</button><button class="primary" type="button" id="ibSend">Approve &amp; send</button>'}</div></div>
      </fieldset>`;
    const msgs = $('#ibMsgs'); msgs.scrollTop = 1e9;
    const ta = $('#ibText');
    const cnt = () => { const n = conv.platform === 'instagram' ? new TextEncoder().encode(ta.value).length : ta.value.length, max = conv.platform === 'instagram' ? 1000 : 2000; $('#ibCnt').textContent = `${ta.value.length} characters${n > max ? ' · too long for ' + IBP[conv.platform] : ''}`; };
    cnt();
    ta.oninput = () => { cnt(); clearTimeout(ib.saveT); ib.saveT = setTimeout(() => lumen.inboxSaveDraft(st.ws, id, ta.value).then(() => { if (ib.data.drafts) { if (ta.value.trim()) ib.data.drafts[id] = { text: ta.value, flag }; else delete ib.data.drafts[id]; drawIbList(); } }).catch(() => {}), 700); };
    box.onclick = (e) => { const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); lumen.open(o.dataset.open); } };
    $('#ibClear').onclick = () => { ta.value = ''; ta.oninput(); $('#ibFlag').innerHTML = ''; };
    $('#ibAi').onclick = async () => {
      const b = $('#ibAi'); b.disabled = true; b.textContent = 'Drafting…';
      try {
        const r = await lumen.inboxAiDraft(st.ws, { convId: id, platform: conv.platform, instruction: $('#ibInstr').value });
        if (ib.sel !== id) return;
        ta.value = r.reply; cnt();
        $('#ibFlag').innerHTML = r.needsHuman ? `<div class="ibflag">Check before sending: ${esc(r.reason || 'the AI could not answer this from your reply notes.')}</div>` : r.reason ? `<div class="sub" style="margin:6px 0 0;font-size:12px">${esc(r.reason)}</div>` : '';
        ib.data.drafts[id] = { text: r.reply, flag: { needsHuman: r.needsHuman, reason: r.reason } }; drawIbList();
      } catch (err) { toast(err.message.slice(0, 180)); }
      b.disabled = false; b.textContent = 'Draft with AI';
    };
    $('#ibSend').onclick = async () => {
      const body = ta.value.trim(); if (!body) return toast('Write a reply first.');
      const ok = await dialog({ title: 'Send this reply?', confirm: 'Send',
        body: `<p style="margin:0 0 8px">To <b>${esc(t.customer.name)}</b> on ${IBP[conv.platform]}:</p><div class="ibquote">${esc(body)}</div>${w.state === 'human' ? '<p class="sub" style="margin:8px 0 0;font-size:12px">Their last message was over 24 hours ago, so this goes out with Meta’s Human Agent tag.</p>' : ''}` });
      if (!ok) return;
      const b = $('#ibSend'); b.disabled = true;
      try {
        await lumen.inboxSend(st.ws, { convId: id, platform: conv.platform, text: body, approved: true });
        toast('Sent'); delete ib.data.drafts[id]; ta.value = '';
        await loadIb(true, true);
      } catch (err) {
        if (/App Review/.test(err.message)) { ib.data.copyMode = true; toast('Meta won’t let Lumen send to customers until your app passes App Review. Use Copy & open in Meta for now.'); openThread(true); return; }
        toast(err.message.slice(0, 200)); b.disabled = false;
      }
    };
    $('#ibCopy').onclick = async () => {
      const body = ta.value.trim(); if (!body) return toast('Write a reply first.');
      try { await lumen.inboxCopyOpen(st.ws, { convId: id, platform: conv.platform, text: body, userId: t.customer.id, name: t.customer.name }); toast('Reply copied. Paste it into the conversation in Meta (⌘V) and send.'); }
      catch (err) { toast(err.message.slice(0, 200)); }
    };
  }

  async function ibNotes() {
    const cur = await lumen.inboxNotes(st.ws), m = $('#modal'); m.hidden = false;
    m.innerHTML = `<div class="sheet" role="dialog" aria-label="Reply notes"><div class="row between"><h2>Reply notes</h2><button class="ghost" id="nClose" aria-label="Close">✕</button></div>
      <p class="sub" style="margin:0 0 10px">The AI drafts replies only from these notes and the conversation, and flags anything they don’t cover. Keep them factual: plans and prices, where you offer service, hours, how to sign up, who handles billing or outages, links, and the tone you want.</p>
      <textarea id="nText" rows="16" placeholder="Plans: …&#10;Service areas: …&#10;Sign up: https://…&#10;Hours: …&#10;Outages and billing: ask for their account address and pass to the support team.&#10;Tone: friendly, short, sign off with the first name of whoever is replying.">${esc(cur)}</textarea>
      <div class="row end" style="margin-top:12px"><span class="grow"></span><button class="soft" id="nCancel">Cancel</button><button class="primary" id="nSave">Save</button></div></div>`;
    const close = () => { m.hidden = true; m.innerHTML = ''; };
    $('#nClose', m).onclick = close; $('#nCancel', m).onclick = close; m.onclick = (e) => { if (e.target === m) close(); };
    $('#nSave', m).onclick = async () => { try { await lumen.inboxSetNotes(st.ws, $('#nText', m).value); toast('Reply notes saved'); close(); } catch (e) { toast(e.message); } };
  }

  async function ibSentLog() {
    const rows = await lumen.inboxSent(st.ws), m = $('#modal'); m.hidden = false;
    m.innerHTML = `<div class="sheet" role="dialog" aria-label="Sent replies"><div class="row between"><h2>Sent or copied from Lumen</h2><button class="ghost" id="sClose" aria-label="Close">✕</button></div>
      ${rows.length ? rows.map((r) => `<div class="ibsent"><div class="row between"><b>${esc(r.recipient_name || 'Someone')} · ${esc(IBP[r.platform] || r.platform)}</b><span class="sub" style="margin:0;font-size:12px">${esc(new Date(r.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}${r.tag === 'COPIED' ? ' · copied to Meta to send there' : r.tag ? ' · Human Agent tag' : ''}</span></div><div>${esc(r.text)}</div>${r.ok ? '' : `<div class="err">Not sent: ${esc(r.error || '')}</div>`}</div>`).join('') : '<div class="empty">Nothing sent from Lumen yet.</div>'}</div>`;
    const close = () => { m.hidden = true; m.innerHTML = ''; };
    $('#sClose', m).onclick = close; m.onclick = (e) => { if (e.target === m) close(); };
  }

  function updateBadge(n) { const b = $('#ibBadge'); if (!b) return; b.textContent = n > 9 ? '9+' : String(n); b.hidden = !n; }

  // ---------- Ads manager ----------
  const EFF = { ACTIVE: 'Active', PAUSED: 'Paused', CAMPAIGN_PAUSED: 'Campaign paused', ADSET_PAUSED: 'Ad set paused', WITH_ISSUES: 'Has issues', DISAPPROVED: 'Not approved', PENDING_REVIEW: 'In review', IN_PROCESS: 'Processing', ARCHIVED: 'Archived' };
  const effClass = (e) => (e === 'ACTIVE' ? 'ok' : ['WITH_ISSUES', 'DISAPPROVED'].includes(e) ? 'error' : 'new');
  const curFmt = () => { const c = (st.ads && st.ads.tree && st.ads.tree.account.currency) || 'USD'; try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: c, maximumFractionDigits: 2 }); } catch (_) { return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }); } };
  const cm = (n) => (n === null || n === undefined ? '—' : curFmt().format(n));

  // A small confirm / input dialog that returns a promise. fields: [{name,label,type,value,placeholder}]
  function dialog({ title, body = '', fields = [], confirm = 'Confirm', danger = false, typed = null, note = '' }) {
    return new Promise((resolve) => {
      const m = $('#modal2'); m.hidden = false;
      m.innerHTML = `<div class="sheet small" role="dialog" aria-label="${esc(title)}"><h2>${esc(title)}</h2>${body ? `<div class="dbody">${body}</div>` : ''}
        ${fields.map((f) => `<label>${esc(f.label)}</label><input name="${esc(f.name)}" type="${esc(f.type || 'text')}" value="${esc(f.value ?? '')}" placeholder="${esc(f.placeholder || '')}" ${f.step ? `step="${esc(f.step)}"` : ''} ${f.min !== undefined ? `min="${esc(f.min)}"` : ''}>`).join('')}
        ${typed ? `<label>Type <b>${esc(typed)}</b> to confirm</label><input name="__typed" autocomplete="off">` : ''}${note ? `<div class="sub" style="margin:10px 0 0">${esc(note)}</div>` : ''}<div class="err" id="dErr"></div>
        <div class="row end"><span class="grow"></span><button class="ghost" id="dNo">Cancel</button><button class="${danger ? 'primary danger-fill' : 'primary'}" id="dYes" ${typed ? 'disabled' : ''}>${esc(confirm)}</button></div></div>`;
      const done = (v) => { m.hidden = true; m.innerHTML = ''; resolve(v); };
      const first = m.querySelector('input'); if (first) { first.focus(); first.select && first.select(); }
      if (typed) m.querySelector('[name="__typed"]').addEventListener('input', (e) => { $('#dYes', m).disabled = e.target.value.trim() !== String(typed); });
      $('#dNo', m).onclick = () => done(null);
      m.onclick = (e) => { if (e.target === m) done(null); };
      $('#dYes', m).onclick = () => { const v = {}; m.querySelectorAll('input').forEach((i) => { v[i.name] = i.value; }); done(v); };
      m.onkeydown = (e) => { if (e.key === 'Escape') done(null); if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !$('#dYes', m).disabled) $('#dYes', m).click(); };
    });
  }

  const allNodes = () => { const t = st.ads.tree; return [...t.campaigns, ...t.adsets, ...t.ads]; };
  const nodeOf = (id) => allNodes().find((n) => n.id === id);
  const budgetOf = (n) => { if (n.dailyBudget !== null && n.dailyBudget !== undefined) return cm(n.dailyBudget) + '/day'; if (n.lifetimeBudget) return cm(n.lifetimeBudget) + ' lifetime'; return n.kind === 'ad' ? '' : '—'; };
  const sumMetrics = (rows) => rows.reduce((a, r) => ({ spend: a.spend + r.metrics.spend, impressions: a.impressions + r.metrics.impressions, clicks: a.clicks + r.metrics.clicks, conversions: a.conversions + r.metrics.conversions }), { spend: 0, impressions: 0, clicks: 0, conversions: 0 });

  async function ads() {
    const main = $('#main');
    if (!st.ws) { main.innerHTML = '<div class="wrap empty">Create a workspace to begin.</div>'; return; }
    const conns = await lumen.connections(st.ws);
    if (!conns.some((c) => c.kind === 'meta')) { main.innerHTML = '<div class="wrap"><h1>Ads</h1><p class="sub">Manage campaigns, budgets and ads.</p><div class="card empty">Connect <b>Meta Ads</b> in Sources first. The Guide shows how to create the token; for changes it needs the <b>ads_management</b> permission.</div></div>'; return; }
    const { from, to } = getRange();
    st.ads = st.ads || { tab: 'campaigns', open: new Set(), filter: 'all', q: '' };
    main.innerHTML = '<div class="wrap"><h1>Ads</h1><p class="sub">Loading from Meta…</p></div>';
    try { st.ads.tree = await lumen.adsTree(st.ws, from, to, !!st.adsForce); st.adsForce = false; } catch (e) { main.innerHTML = `<div class="wrap"><h1>Ads</h1><div class="note">${esc(e.message)}</div><button class="soft" id="retry">Try again</button></div>`; $('#retry').onclick = () => { st.adsForce = true; ads(); }; return; }
    renderAds();
  }

  function renderAds() {
    const a = st.ads, t = a.tree, { from, to } = getRange(), main = $('#main');
    const q = a.q.trim().toLowerCase(), match = (n) => !q || n.name.toLowerCase().includes(q);
    const stOk = (n) => a.filter === 'all' || (a.filter === 'active' ? n.effective === 'ACTIVE' : n.status === 'PAUSED');
    const camps = t.campaigns.filter((c) => stOk(c) && (match(c) || t.adsets.some((s) => s.campaignId === c.id && match(s)) || t.ads.some((x) => x.campaignId === c.id && match(x))));
    const tot = sumMetrics(t.campaigns);
    const row = (n, depth) => {
      const m = n.metrics, cpr = m.conversions ? m.spend / m.conversions : null, openable = n.kind !== 'ad';
      return `<tr class="ar ${n.kind}" data-id="${esc(n.id)}"><td class="sw"><label class="switch" title="${n.status === 'ACTIVE' ? 'Pause' : 'Turn on'}"><input type="checkbox" data-sw="${esc(n.id)}" ${n.status === 'ACTIVE' ? 'checked' : ''} ${n.status === 'ARCHIVED' ? 'disabled' : ''}><i></i></label></td>
        <td class="nm d${depth}">${openable ? `<button class="tw" data-tw="${esc(n.id)}" aria-label="Expand">${a.open.has(n.id) ? '▾' : '▸'}</button>` : '<span class="tw"></span>'}<span class="nt" title="${esc(n.name)}">${esc(n.name)}</span>
          ${n.kind === 'campaign' && n.objective ? `<span class="tag">${esc(n.objective.replace('OUTCOME_', '').toLowerCase())}</span>` : ''}</td>
        <td><span class="pill ${effClass(n.effective)}">${esc(EFF[n.effective] || n.effective || '')}</span></td><td>${esc(budgetOf(n))}</td><td>${cm(m.spend)}</td><td>${m.impressions.toLocaleString()}</td><td>${m.clicks.toLocaleString()}</td><td>${fmt.num(m.conversions)}</td><td>${cpr === null ? '—' : cm(cpr)}</td>
        <td class="mn"><button class="ghost" data-mn="${esc(n.id)}" aria-label="More actions">⋯</button></td></tr>`;
    };
    let body = '';
    for (const c of camps) {
      body += row(c, 0);
      if (a.open.has(c.id) || q) for (const s of t.adsets.filter((x) => x.campaignId === c.id)) { body += row(s, 1); if (a.open.has(s.id) || q) for (const x of t.ads.filter((y) => y.adsetId === s.id)) body += row(x, 2); }
    }
    main.innerHTML = `<div class="wrap xl"><div class="row between"><div><h1>Ads</h1><p class="sub">${esc(t.account.name)} · ${esc(t.account.currency)} · results for ${esc(shortDate(from))}${from === to ? '' : ' – ' + esc(shortDate(to))} · loaded ${esc(new Date(t.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</p></div>
      <div class="row">${rangePicker()}<button class="soft" id="adsRefresh">Refresh</button><button class="primary" id="newCamp">New campaign</button></div></div>
      <div class="row between" style="margin:6px 0 14px"><div class="seg" id="adsTabs"><button data-t="campaigns" class="${a.tab === 'campaigns' ? 'on' : ''}">Campaigns</button><button data-t="activity" class="${a.tab === 'activity' ? 'on' : ''}">Activity</button></div>
        ${a.tab === 'campaigns' ? `<div class="row"><input id="adsQ" placeholder="Search by name" value="${esc(a.q)}" style="width:220px"><div class="seg" id="adsFilter">${[['all', 'All'], ['active', 'Active'], ['paused', 'Paused']].map(([k, l]) => `<button data-f="${k}" class="${a.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>` : ''}</div>
      <div id="adsBody"></div></div>`;
    wireRange(() => { st.adsForce = false; ads(); });
    $('#adsRefresh').onclick = () => { st.adsForce = true; ads(); };
    $('#newCamp').onclick = () => campaignWizard();
    $('#adsTabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) { a.tab = b.dataset.t; renderAds(); } };
    if (a.tab === 'activity') return activityTab();
    $('#adsFilter').onclick = (e) => { const b = e.target.closest('[data-f]'); if (b) { a.filter = b.dataset.f; renderAds(); } };
    $('#adsQ').oninput = (e) => { a.q = e.target.value; const pos = e.target.selectionStart; renderAds(); const i = $('#adsQ'); i.focus(); i.setSelectionRange(pos, pos); };
    $('#adsBody').innerHTML = `<div class="card tight"><table class="adtable"><thead><tr><th></th><th>Name</th><th>Delivery</th><th>Budget</th><th>Spend</th><th>Impr.</th><th>Clicks</th><th>Results</th><th>Cost / result</th><th></th></tr></thead>
      <tbody>${camps.length ? `<tr class="tot"><td></td><td class="nm">All campaigns</td><td></td><td></td><td>${cm(tot.spend)}</td><td>${tot.impressions.toLocaleString()}</td><td>${tot.clicks.toLocaleString()}</td><td>${fmt.num(tot.conversions)}</td><td>${tot.conversions ? cm(tot.spend / tot.conversions) : '—'}</td><td></td></tr>${body}` : `<tr><td colspan="10" class="empty">${t.campaigns.length ? 'No campaigns match.' : 'No campaigns yet. Create one with New campaign.'}</td></tr>`}</tbody></table></div>
      <p class="sub" style="font-size:12px">Changes go straight to Meta and are logged under Activity, where most can be undone. Daily budgets are limited to ${cm(t.cap)} (change in Settings). New campaigns are always created paused.</p>`;
    $('#adsBody').onclick = (e) => {
      const tw = e.target.closest('[data-tw]'); if (tw) { const id = tw.dataset.tw; a.open.has(id) ? a.open.delete(id) : a.open.add(id); return renderAds(); }
      const an = e.target.closest('tr.ar.ad .nt'); if (an) return adEditor(nodeOf(an.closest('tr').dataset.id));
      const mn = e.target.closest('[data-mn]'); if (mn) { e.stopPropagation(); return openMenu(mn, mn.dataset.mn); }
    };
    $('#adsBody').onchange = (e) => { const sw = e.target.closest('[data-sw]'); if (sw) toggleStatus(sw.dataset.sw, sw.checked, sw); };
  }

  const refreshAds = async () => { st.adsForce = true; await ads(); };
  async function run(fn, okMsg) { try { await fn(); toast(okMsg); } catch (e) { toast(e.message.slice(0, 180)); } await refreshAds(); }

  async function toggleStatus(id, on, box) {
    const n = nodeOf(id), parentBudget = n.kind === 'campaign' ? n : n.kind === 'adset' ? st.ads.tree.campaigns.find((c) => c.id === n.campaignId) : null;
    const spendNote = on ? `This can start spending ${n.dailyBudget !== null ? 'up to ' + cm(n.dailyBudget) + ' per day' : parentBudget && parentBudget.dailyBudget !== null ? 'from its campaign budget of ' + cm(parentBudget.dailyBudget) + ' per day' : 'according to its budget'} as soon as Meta approves it.` : 'It stops delivering right away. You can turn it back on any time.';
    const r = await dialog({ title: `${on ? 'Turn on' : 'Pause'} “${n.name}”?`, body: `<p>${esc(spendNote)}</p>`, confirm: on ? 'Turn on' : 'Pause', danger: on });
    if (!r) { box.checked = !on; return; }
    await run(() => lumen.adsChange(st.ws, id, { status: on ? 'ACTIVE' : 'PAUSED' }, { confirmedActivate: on }), on ? 'Turned on' : 'Paused');
  }

  let openMenuEl = null;
  function openMenu(btn, id) {
    closeMenu(); const n = nodeOf(id); const items = n.kind === 'ad' ? [['edit', 'Preview & edit'], ['rename', 'Rename']] : [['rename', 'Rename']];
    if (n.dailyBudget !== null && n.dailyBudget !== undefined) items.push(['budget', 'Edit daily budget']);
    if (n.kind !== 'ad') items.push(['end', 'Edit end date']);
    if (n.kind === 'campaign') items.push(['copy', 'Duplicate (paused)']);
    items.push(['open', 'Open in Ads Manager ↗']); if (n.status !== 'ARCHIVED') items.push(['archive', 'Archive']);
    const m = document.createElement('div'); m.className = 'menu'; m.innerHTML = items.map(([k, l]) => `<button data-k="${k}" class="${k === 'archive' ? 'danger' : ''}">${l}</button>`).join('');
    document.body.append(m); const r = btn.getBoundingClientRect(); m.style.top = Math.min(r.bottom + 4, window.innerHeight - m.offsetHeight - 10) + 'px'; m.style.left = Math.max(8, r.right - m.offsetWidth) + 'px'; openMenuEl = m;
    m.onclick = (e) => { const k = e.target.closest('[data-k]'); if (!k) return; closeMenu(); menuAction(k.dataset.k, n); };
  }
  const closeMenu = () => { if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; } };
  document.addEventListener('click', closeMenu);

  async function menuAction(k, n) {
    const t = st.ads.tree;
    if (k === 'edit') return adEditor(n);
    if (k === 'open') { const acct = t.account.id.replace('act_', ''); return lumen.open(`https://adsmanager.facebook.com/adsmanager/manage/${n.kind === 'campaign' ? 'campaigns' : n.kind === 'adset' ? 'adsets' : 'ads'}?act=${acct}&selected_${n.kind === 'campaign' ? 'campaign' : n.kind === 'adset' ? 'adset' : 'ad'}_ids=${n.id}`); }
    if (k === 'rename') { const r = await dialog({ title: 'Rename', fields: [{ name: 'name', label: 'Name', value: n.name }], confirm: 'Save' }); if (r && r.name.trim() && r.name.trim() !== n.name) await run(() => lumen.adsChange(st.ws, n.id, { name: r.name.trim() }), 'Renamed'); return; }
    if (k === 'budget') {
      const r = await dialog({ title: 'Edit daily budget', body: `<p>Currently <b>${esc(cm(n.dailyBudget))}</b> per day. Lumen won’t set more than <b>${esc(cm(t.cap))}</b>.</p>`, fields: [{ name: 'v', label: 'New daily budget', type: 'number', value: n.dailyBudget, step: '0.01', min: '1' }], confirm: 'Review' });
      if (!r) return; const v = +r.v; if (!(v > 0)) return toast('Enter a budget above zero.');
      if (Math.abs(v - n.dailyBudget) < 0.005) return;
      const big = v > n.dailyBudget * 2 || v >= t.cap * 0.5;
      const c = await dialog({ title: 'Confirm budget change', body: `<p>${esc(n.name)}<br>${esc(cm(n.dailyBudget))} → <b>${esc(cm(v))}</b> per day (${v > n.dailyBudget ? '+' : ''}${Math.round((v / n.dailyBudget - 1) * 100)}%).</p>${big ? '<p class="warn">This is a large change.</p>' : ''}`, confirm: 'Change budget', danger: big, typed: big ? String(v) : null });
      if (c) await run(() => lumen.adsChange(st.ws, n.id, { dailyBudget: v }), 'Budget updated'); return;
    }
    if (k === 'end') {
      const cur = n.endTime ? n.endTime.slice(0, 10) : '';
      const r = await dialog({ title: 'Edit end date', body: n.kind === 'campaign' ? '<p>Sets the campaign stop time.</p>' : '<p>Leave empty to run with no end date.</p>', fields: [{ name: 'd', label: 'Ends on', type: 'date', value: cur, min: st.boot.today }], confirm: 'Save' });
      if (!r) return; let iso = null; if (r.d) { const [y, m, d] = r.d.split('-').map(Number); iso = new Date(y, m - 1, d, 23, 59).toISOString(); }
      if (!iso && n.kind === 'campaign') return toast('A campaign end date can’t be cleared here; change it in Ads Manager.');
      await run(() => lumen.adsChange(st.ws, n.id, { endTime: iso }), iso ? 'End date set' : 'End date cleared'); return;
    }
    if (k === 'copy') { const r = await dialog({ title: `Duplicate “${n.name}”?`, body: '<p>Makes a copy with its ad sets and ads. The copy is created <b>paused</b>.</p>', confirm: 'Duplicate' }); if (r) await run(() => lumen.adsCopy(st.ws, n.id), 'Copy created (paused)'); return; }
    if (k === 'archive') { const r = await dialog({ title: `Archive “${n.name}”?`, body: '<p>It stops delivering and leaves this list. You can restore it in Ads Manager.</p>', confirm: 'Archive', danger: true }); if (r) await run(() => lumen.adsChange(st.ws, n.id, { status: 'ARCHIVED' }), 'Archived'); }
  }

  const summ = (o) => !o ? '' : Object.entries(o).map(([k, v]) => `${({ status: 'Status', name: 'Name', dailyBudget: 'Daily budget', endTime: 'End' })[k] || k}: ${k === 'dailyBudget' && v !== null ? cm(v) : k === 'endTime' ? (v ? new Date(v).toLocaleDateString() : 'none') : v === null ? 'none' : typeof v === 'object' ? '' : v}`).filter(Boolean).join(' · ');
  async function activityTab() {
    const rows = await lumen.adsAudit(st.ws);
    const label = { creative: 'Edited ad', update: 'Changed', revert: 'Undone', copy: 'Duplicated', create: 'Created' };
    $('#adsBody').innerHTML = `<div class="card tight">${rows.length ? `<table class="adtable act"><thead><tr><th>When</th><th>What</th><th>Item</th><th>Details</th><th></th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(new Date(r.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</td>
      <td>${esc(label[r.action] || r.action)} ${r.ok ? '' : '<span class="pill error">failed</span>'}${r.reverted ? '<span class="pill new">undone</span>' : ''}</td><td class="nm"><span class="nt">${esc(r.target_name || '')}</span></td>
      <td class="det">${r.ok ? (r.action === 'creative' || (r.action === 'revert' && r.after && r.after.creativeId) ? crSumm(r) : r.action === 'update' || r.action === 'revert' ? `${esc(summ(r.before))} <b>→</b> ${esc(summ(r.after))}` : r.action === 'create' ? 'Campaign, ad set and ad created paused' : r.action === 'copy' ? 'Paused copy created' : '') : `<span class="err">${esc(r.error || '')}</span>`}</td>
      <td>${(r.action === 'update' || r.action === 'creative') && r.ok && !r.reverted && r.before ? `<button class="soft" data-undo="${r.id}">Undo</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nothing yet. Every change Lumen makes to your ads shows up here.</div>'}</div>`;
    $('#adsBody').onclick = async (e) => {
      const u = e.target.closest('[data-undo]'); if (!u) return; const r = rows.find((x) => x.id === +u.dataset.undo); const on = r.before && r.before.status === 'ACTIVE'; const cr = r.action === 'creative';
      const d = await dialog({ title: 'Undo this change?', body: `<p>${esc(r.target_name)}<br>${cr ? esc(crSumm(r)) : 'Restore: ' + esc(summ(r.before))}</p>${on ? '<p class="warn">This turns it back on and it can start spending again.</p>' : ''}`, confirm: 'Undo', danger: on });
      if (d) await run(() => lumen.adsRevert(st.ws, r.id, { confirmedActivate: on, confirmedLive: true }), 'Change undone');
    };
  }


  // ----- Preview & edit an existing ad -----
  const CTA_LABEL = (c) => ({ NO_BUTTON: 'No button' })[c] || String(c || '').replace(/_/g, ' ').toLowerCase().replace(/^./, (x) => x.toUpperCase());
  const FIELD = { message: 'Text', headline: 'Headline', description: 'Description', link: 'Link', cta: 'Button', image: 'Photo' };
  const crSumm = (r) => { const a = r.after || {}, b = r.before || {}; const keys = Object.keys(FIELD).filter((k) => k in a); return keys.length ? keys.map((k) => `${FIELD[k]}: “${String(k === 'cta' ? CTA_LABEL(b[k]) : b[k] === undefined ? '' : b[k]).slice(0, 60)}” → “${String(k === 'cta' ? CTA_LABEL(a[k]) : a[k]).slice(0, 60)}”`).join(' · ') : 'Creative restored'; };
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toUpperCase(); } catch (_) { return ''; } };

  async function adEditor(n) {
    const m = $('#modal'); m.hidden = false; const close = () => { m.hidden = true; m.innerHTML = ''; };
    m.innerHTML = `<div class="sheet adedit" role="dialog" aria-label="Ad"><div class="row between"><h2>${esc(n.name)}</h2><button class="ghost" id="eClose" aria-label="Close">✕</button></div><p class="sub">Loading the ad from Meta…</p></div>`;
    m.onclick = (e) => { if (e.target === m) close(); };
    let c; try { c = await lumen.adsCreative(st.ws, n.id); } catch (e) { m.innerHTML = `<div class="sheet"><h2>${esc(n.name)}</h2><div class="note">${esc(e.message)}</div><div class="row end"><button class="ghost" id="eClose">Close</button></div></div>`; $('#eClose', m).onclick = close; return; }
    const o = st.ads.tree.options, ctas = [...new Set([...(o.ctas || []), c.cta].filter(Boolean))]; if (!ctas.includes('NO_BUTTON')) ctas.push('NO_BUTTON');
    let newPhoto = null, view = 'feed';
    const page = (st.boot.workspaces.find((w) => w.id === st.ws) || {}).name || 'Your Page';
    const live = n.effective === 'ACTIVE';
    m.innerHTML = `<div class="sheet adedit" role="dialog" aria-label="Ad"><div class="row between"><div><h2>${esc(n.name)}</h2><p class="sub" style="margin:0">${esc(EFF[n.effective] || n.effective || '')} · ${esc(cm(n.metrics.spend))} spent · ${n.metrics.clicks.toLocaleString()} clicks</p></div><button class="ghost" id="eClose" aria-label="Close">✕</button></div>
      <div class="edcols"><div class="edform">
        ${c.editable ? '' : `<div class="note">${esc(c.reason)}</div>`}
        <label>Text</label><textarea id="eMsg" rows="5" maxlength="2000" ${c.editable ? '' : 'disabled'}>${esc(c.message)}</textarea>
        <label>Headline</label><input id="eHead" maxlength="255" value="${esc(c.headline)}" ${c.editable ? '' : 'disabled'}>
        <label>Description</label><input id="eDesc" maxlength="255" value="${esc(c.description)}" ${c.editable ? '' : 'disabled'}>
        <div class="two"><div><label>Website link</label><input id="eLink" value="${esc(c.link)}" ${c.editable ? '' : 'disabled'}></div><div><label>Button</label><select id="eCta" ${c.editable ? '' : 'disabled'}>${ctas.map((x) => `<option value="${esc(x)}" ${(c.cta || 'NO_BUTTON') === x ? 'selected' : ''}>${esc(CTA_LABEL(x))}</option>`).join('')}</select></div></div>
        ${c.editable ? '<label>Photo</label><div class="row"><button class="soft" type="button" id="ePick">Replace photo…</button><span class="sub" id="ePicked" style="margin:0"></span></div>' : ''}
        <div class="err" id="eErr"></div>
        <p class="sub" style="font-size:12px">${c.editable ? 'Saving creates a new version of the creative and sends it back through Meta’s review' + (live ? '; this ad is live, so it may pause delivery briefly. Undo is in Activity.' : '.') : ''}</p>
        <div class="row"><button class="soft" id="eMeta">Meta’s exact preview ↗</button><button class="soft" id="eAm">Ads Manager ↗</button><span class="grow"></span><button class="ghost" id="eCancel">Close</button>${c.editable ? '<button class="primary" id="eSave" disabled>Save changes</button>' : ''}</div>
        <div class="row" id="eLinks" style="margin-top:8px"></div></div>
      <div class="edprev"><div class="seg" id="eView"><button data-v="feed" class="on">Facebook</button><button data-v="ig">Instagram</button></div><div id="ePrev"></div><p class="sub" style="font-size:11px;text-align:center">Approximation of the placement. Use Meta’s exact preview for the real thing.</p></div></div></div>`;
    const g = (id) => $('#' + id, m);
    const val = () => ({ message: g('eMsg').value, headline: g('eHead').value, description: g('eDesc').value, link: g('eLink').value.trim(), cta: g('eCta').value });
    const orig = { message: c.message, headline: c.headline, description: c.description, link: c.link, cta: c.cta || 'NO_BUTTON' };
    const draw = () => {
      const v = val(), img = newPhoto ? newPhoto : c.image;
      const media = img ? `<img src="${esc(img)}" alt="">` : '<div class="pv-noimg">No image available</div>';
      const cta = v.cta && v.cta !== 'NO_BUTTON' ? `<span class="pv-cta">${esc(CTA_LABEL(v.cta))}</span>` : '';
      g('ePrev').innerHTML = view === 'feed'
        ? `<div class="pv fb"><div class="pv-h"><i>${esc(page[0] || 'L')}</i><div><b>${esc(page)}</b><span>Sponsored · 🌐</span></div></div><div class="pv-t">${esc(v.message)}</div>${media}<div class="pv-l"><div><small>${esc(host(v.link))}</small><b>${esc(v.headline)}</b><span>${esc(v.description)}</span></div>${cta}</div></div>`
        : `<div class="pv ig"><div class="pv-h"><i>${esc(page[0] || 'L')}</i><div><b>${esc(page.toLowerCase().replace(/\s+/g, ''))}</b><span>Sponsored</span></div></div>${media}${cta ? `<div class="pv-igcta">${esc(CTA_LABEL(v.cta))} ›</div>` : ''}<div class="pv-t"><b>${esc(page.toLowerCase().replace(/\s+/g, ''))}</b> ${esc(v.message)}</div></div>`;
    };
    const dirty = () => { const v = val(); return newPhoto !== null || Object.keys(orig).some((k) => (v[k] || '') !== (orig[k] || '')); };
    const upd = () => { draw(); if (c.editable) g('eSave').disabled = !dirty(); };
    for (const id of ['eMsg', 'eHead', 'eDesc', 'eLink', 'eCta']) g(id).addEventListener('input', upd);
    g('eCta').addEventListener('change', upd);
    g('eView').onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; view = b.dataset.v; g('eView').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
    g('eClose').onclick = close; g('eCancel').onclick = close;
    g('eAm').onclick = () => menuAction('open', n);
    g('eMeta').onclick = async () => {
      const b = g('eMeta'); b.disabled = true; b.textContent = 'Getting links…';
      try { const l = await lumen.adsPreview(st.ws, n.id); const names = { facebook: 'Facebook desktop', mobile: 'Facebook mobile', instagram: 'Instagram' };
        g('eLinks').innerHTML = Object.keys(l).length ? Object.entries(l).map(([k, u]) => `<a href="#" data-u="${esc(u)}">${names[k]} ↗</a>`).join(' · ') : '<span class="sub" style="margin:0">Meta did not return a preview for this ad.</span>';
        g('eLinks').onclick = (e) => { const a = e.target.closest('[data-u]'); if (a) { e.preventDefault(); lumen.open(a.dataset.u); } };
      } catch (e) { g('eLinks').textContent = e.message.slice(0, 160); }
      b.disabled = false; b.textContent = 'Meta’s exact preview ↗';
    };
    if (c.editable) {
      g('ePick').onclick = async () => { try { const r = await lumen.pickMedia(); if (r) { newPhoto = (await lumen.mediaThumb(r.path).catch(() => '')) || ''; g('ePicked').textContent = r.name; g('ePick').dataset.path = r.path; upd(); } } catch (e) { toast(e.message); } };
      g('eSave').onclick = async () => {
        const v = val(), patch = {}; for (const k of Object.keys(orig)) if ((v[k] || '') !== (orig[k] || '')) patch[k] = v[k];
        if (g('ePick').dataset.path) patch.mediaPath = g('ePick').dataset.path;
        const rows = Object.keys(patch).filter((k) => k !== 'mediaPath').map((k) => `<li><b>${FIELD[k]}</b>: ${esc(String(k === 'cta' ? CTA_LABEL(orig[k]) : orig[k] || '').slice(0, 70))} → <b>${esc(String(k === 'cta' ? CTA_LABEL(patch[k]) : patch[k]).slice(0, 70))}</b></li>`).join('') + (patch.mediaPath ? '<li><b>Photo</b>: replaced</li>' : '');
        const d = await dialog({ title: live ? 'Edit this live ad?' : 'Save changes?', body: `<ul class="chg">${rows}</ul>${live ? '<p class="warn">This ad is delivering now. The new version goes through Meta’s review first.</p>' : ''}`, confirm: 'Save changes', danger: live });
        if (!d) return; const b = g('eSave'); b.disabled = true; b.textContent = 'Saving…'; g('eErr').textContent = '';
        try { await lumen.adsEditCreative(st.ws, n.id, patch, { confirmedLive: live }); close(); toast('Ad updated. Meta may review it first.'); await refreshAds(); }
        catch (e) { g('eErr').textContent = e.message; b.disabled = false; b.textContent = 'Save changes'; }
      };
    }
    draw();
  }

  // ----- New campaign wizard -----
  async function campaignWizard() {
    const t = st.ads.tree, o = t.options, m = $('#modal'); m.hidden = false;
    const defaults = await lumen.adsDefaults(st.ws).catch(() => ({}));
    const S = { cities: [], regions: [], zips: [], media: '', results: [] };
    m.innerHTML = `<div class="sheet wiz" role="dialog" aria-label="New campaign"><div class="row between"><h2>New campaign</h2><button class="ghost" id="wClose" aria-label="Close">✕</button></div>
      <p class="sub" style="margin:-4px 0 10px">Creates one campaign, one ad set and one ad. Everything starts <b>paused</b>; nothing spends until you turn it on.</p>
      <details class="aibox-d" open><summary>Draft with AI</summary><div class="aibox"><textarea id="wBrief" rows="3" placeholder="Describe the campaign: who it is for, where, what the offer is, budget idea. The AI only uses the facts you give it."></textarea><div class="row" style="margin-top:8px"><button class="soft" type="button" id="wDraft">Fill in the form</button><span class="sub" id="wDraftMsg" style="margin:0"></span></div></div></details>
      <h3>Campaign</h3><label>Name</label><input id="wName"><div class="two"><div><label>Objective</label><select id="wObj">${o.objectives.map((x) => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('')}</select></div><div><label>Daily budget (${esc(t.account.currency)}, max ${esc(cm(t.cap))})</label><input id="wBudget" type="number" min="1" step="0.01" placeholder="20"></div></div>
      <div id="wPixelRow" hidden><label>Meta Pixel ID (for lead tracking)</label><input id="wPixel" placeholder="Numbers only"></div>
      <div class="two"><div><label>Start date (optional)</label><input id="wStart" type="date" min="${esc(st.boot.today)}"></div><div><label>End date (optional)</label><input id="wEnd" type="date" min="${esc(st.boot.today)}"></div></div>
      <label>Special ad category</label><select id="wSpecial">${o.special.map((x) => `<option value="${x}">${x === 'NONE' ? 'None (most ads)' : x.replace(/_/g, ' ').toLowerCase()}</option>`).join('')}</select><div class="sub" id="wSpecialNote" style="font-size:12px"></div>
      <h3>Audience</h3><label>Add locations</label><div class="row"><input id="wLoc" placeholder="City, region or ZIP, e.g. Kingsville"><button class="soft" type="button" id="wLocGo">Search</button></div><div id="wLocRes" class="locres"></div><div id="wChips" class="chips"></div>
      <div class="three"><div><label>Radius around cities (miles)</label><input id="wRad" type="number" min="1" max="50" value="10"></div><div><label>Age from</label><input id="wAgeMin" type="number" min="18" max="65" value="18"></div><div><label>Age to</label><input id="wAgeMax" type="number" min="18" max="65" value="65"></div></div>
      <label>Gender</label><select id="wGender"><option value="">Everyone</option><option value="1">Men</option><option value="2">Women</option></select>
      <h3>Ad</h3><div class="two"><div><label>Facebook Page ID</label><input id="wPage" value="${esc(defaults.pageId || '')}" placeholder="Numbers only"></div><div><label>Instagram account ID (optional)</label><input id="wIg" value="${esc(defaults.instagramUserId || '')}" placeholder="Auto-filled if linked"></div></div>
      <label>Headline</label><input id="wHead" maxlength="40"><label>Text</label><textarea id="wMsg" rows="3" maxlength="500"></textarea><label>Description (optional)</label><input id="wDesc" maxlength="30">
      <div class="two"><div><label>Website link</label><input id="wLink" placeholder="https://…"></div><div><label>Button</label><select id="wCta">${o.ctas.map((x) => `<option value="${x}" ${x === 'LEARN_MORE' ? 'selected' : ''}>${x.replace(/_/g, ' ').toLowerCase()}</option>`).join('')}</select></div></div>
      <label>Photo</label><div class="row"><button class="soft" type="button" id="wPick">Choose photo…</button><span class="sub" id="wPicked" style="margin:0"></span></div><div class="sub" style="font-size:12px">JPEG or PNG. Or paste a public image URL: <input id="wImgUrl" placeholder="https://… .jpg" style="margin-top:6px"></div>
      <div class="err" id="wErr"></div><div class="row end"><span class="grow"></span><button class="ghost" id="wCancel">Cancel</button><button class="primary" id="wCreate">Create paused</button></div></div>`;
    const g = (id) => $('#' + id, m), close = () => { m.hidden = true; m.innerHTML = ''; };
    const noteSpecial = () => { g('wSpecialNote').textContent = g('wSpecial').value === 'NONE' ? '' : 'Meta limits targeting for this category: no age or gender targeting, and the minimum age is 18.'; };
    const pixel = () => { const ob = o.objectives.find((x) => x.id === g('wObj').value); g('wPixelRow').hidden = !(ob && ob.needsPixel); };
    g('wObj').onchange = pixel; g('wSpecial').onchange = noteSpecial; pixel();
    const chips = () => { g('wChips').innerHTML = [...S.cities.map((c) => ['cities', c]), ...S.regions.map((c) => ['regions', c]), ...S.zips.map((c) => ['zips', c])].map(([k, c]) => `<span class="chip">${esc(c.label)} <button class="x" data-rm="${k}:${esc(c.key)}" aria-label="Remove">×</button></span>`).join(''); };
    g('wChips').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; const [k, key] = b.dataset.rm.split(':'); S[k] = S[k].filter((x) => x.key !== key); chips(); };
    const addLoc = (r) => { const k = r.type === 'city' ? 'cities' : r.type === 'region' ? 'regions' : 'zips'; if (!S[k].some((x) => x.key === r.key)) S[k].push(r); chips(); };
    const search = async () => { const q = g('wLoc').value.trim(); if (!q) return; g('wLocRes').textContent = 'Searching…'; try { S.results = await lumen.adsGeo(st.ws, q); g('wLocRes').innerHTML = S.results.length ? S.results.map((r, i) => `<button class="soft" data-loc="${i}">${esc(r.label)}</button>`).join('') : '<span class="sub">No matches.</span>'; } catch (e) { g('wLocRes').innerHTML = `<span class="err">${esc(e.message)}</span>`; } };
    g('wLocGo').onclick = search; g('wLoc').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
    g('wLocRes').onclick = (e) => { const b = e.target.closest('[data-loc]'); if (b) { addLoc(S.results[+b.dataset.loc]); g('wLocRes').innerHTML = ''; g('wLoc').value = ''; } };
    g('wPick').onclick = async () => { try { const r = await lumen.pickMedia(); if (r) { S.media = r.path; g('wPicked').textContent = r.name; } } catch (e) { toast(e.message); } };
    g('wDraft').onclick = async () => {
      const b = g('wDraft'); b.disabled = true; g('wDraftMsg').textContent = 'Drafting…';
      try {
        const d = await lumen.adsAiDraft(st.ws, g('wBrief').value);
        g('wName').value = d.name; g('wObj').value = d.objective; g('wBudget').value = d.dailyBudget; g('wRad').value = d.radiusMiles; g('wAgeMin').value = d.ageMin; g('wAgeMax').value = d.ageMax;
        g('wHead').value = d.headline; g('wMsg').value = d.message; g('wDesc').value = d.description; g('wCta').value = d.cta; g('wSpecial').value = d.special; pixel(); noteSpecial();
        g('wDraftMsg').textContent = (d.notes || 'Filled in. Check every field.') + ' Add the link and photo yourself.';
        for (const q of d.locations) { try { const r = await lumen.adsGeo(st.ws, q); if (r[0]) addLoc(r[0]); } catch (_) {} }
      } catch (e) { g('wDraftMsg').textContent = e.message.slice(0, 160); }
      b.disabled = false;
    };
    g('wClose').onclick = close; g('wCancel').onclick = close; m.onclick = (e) => { if (e.target === m) close(); };
    g('wCreate').onclick = async () => {
      const iso = (v, end) => { if (!v) return undefined; const [y, mo, d] = v.split('-').map(Number); return (end ? new Date(y, mo - 1, d, 23, 59) : new Date(y, mo - 1, d, 0, 0)).toISOString(); };
      const startIso = iso(g('wStart').value); const rad = +g('wRad').value || 10;
      const spec = { name: g('wName').value, objective: g('wObj').value, dailyBudget: +g('wBudget').value, pixelId: g('wPixel').value.trim(), special: g('wSpecial').value, startTime: startIso && Date.parse(startIso) > Date.now() ? startIso : undefined, endTime: iso(g('wEnd').value, true),
        audience: { cities: S.cities.map((c) => ({ key: c.key, radius: rad })), regions: S.regions.map((c) => ({ key: c.key })), zips: S.zips.map((c) => ({ key: c.key })), ageMin: +g('wAgeMin').value, ageMax: +g('wAgeMax').value, genders: g('wGender').value ? [+g('wGender').value] : [] },
        creative: { pageId: g('wPage').value.trim(), instagramUserId: g('wIg').value.trim(), headline: g('wHead').value, message: g('wMsg').value, description: g('wDesc').value, link: g('wLink').value.trim(), cta: g('wCta').value, mediaPath: S.media, imageUrl: g('wImgUrl').value.trim() } };
      const b = g('wCreate'); b.disabled = true; b.textContent = 'Creating…'; g('wErr').textContent = '';
      try { await lumen.adsCreate(st.ws, spec); close(); toast('Created, all paused. Review it, then turn it on.'); st.ads.filter = 'all'; await refreshAds(); }
      catch (e) { g('wErr').textContent = e.message; b.disabled = false; b.textContent = 'Create paused'; await refreshAds().catch(() => {}); }
    };
  }


  // ---------- Guide ----------
  async function guide() {
    const topics = window.GUIDE, cur = topics.find((t) => t.id === st.guide) || topics[0]; st.guide = cur.id;
    $('#main').innerHTML = `<div class="wrap narrow"><h1>Guide</h1><p class="sub">Step-by-step setup for every source. Screens at Meta, Google and Salesforce change now and then, so the steps say what to look for.</p>
      <div class="guide"><div class="gnav">${topics.map((t) => `<button data-t="${esc(t.id)}" class="${t.id === cur.id ? 'on' : ''}">${esc(t.title)}</button>`).join('')}</div>
      <div class="card gbody"><h2>${esc(cur.title)}</h2><p class="sub">${esc(cur.intro)}</p><ol class="steps">${cur.steps.map(([h, b, link]) => `<li><b>${esc(h)}</b><span>${esc(b)}</span>${link ? `<a href="#" data-open="${esc(link)}">Open ↗</a>` : ''}</li>`).join('')}</ol></div></div></div>`;
    $('#main').onclick = (e) => {
      const t = e.target.closest('[data-t]'); if (t) { st.guide = t.dataset.t; return guide(); }
      const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); lumen.open(o.dataset.open); }
    };
  }

  // ---------- Settings ----------
  async function settings() {
    const b = st.boot, prov = b.ai.provider, isCli = prov !== 'anthropic';
    $('#main').innerHTML = `<div class="wrap"><h1>Settings</h1><p class="sub">Everything stays on this computer.</p><div class="cols">
      <div class="card"><h2>Appearance</h2><div class="seg" id="theme">${['system', 'light', 'dark'].map((t) => `<button data-t="${t}" class="${t === b.theme ? 'on' : ''}">${t}</button>`).join('')}</div>
        <h2 style="margin-top:24px">Workspaces</h2><div class="row"><input id="wsName" placeholder="New workspace name"><button class="soft" id="wsAdd">Add</button></div>
        <div class="row" style="margin-top:10px"><button class="soft" id="wsRen">Rename current</button><button class="ghost danger" id="wsDel">Delete current</button></div>
        <div class="row" id="renRow" hidden style="margin-top:10px"><input id="renName" aria-label="Workspace name"><button class="primary" id="renSave">Save</button><button class="ghost" id="renCancel">Cancel</button></div>
        <h2 style="margin-top:24px">Syncing</h2><label class="chk"><input type="checkbox" id="autoSync" ${b.autoSync ? 'checked' : ''}> Keep sources up to date in the background (every few hours while Lumen is open)</label>
        <h2 style="margin-top:24px">Ad safety</h2><label>Largest daily budget Lumen will set</label><div class="row"><input id="cap" type="number" min="1" value="${esc(b.budgetCap)}"><button class="soft" id="capSave">Save</button></div><p class="sub" style="font-size:12px;margin:6px 0 0">Lumen refuses any daily budget above this, which also catches typos. New campaigns are always created paused.</p></div>
      <div class="card"><h2>AI</h2>
        <label>Power Ask Lumen with</label><select id="prov">${b.ai.providers.map((p) => `<option value="${esc(p.id)}" ${p.id === prov ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
        ${isCli ? `<p class="sub" style="font-size:12px;margin:8px 0 0">Uses the app you are already signed in to on this computer, so there is no API key and no API credits. Your plan's usage limits apply. See the Guide for setup.</p>
          <label>Model (optional)</label><input id="cliModel" value="${esc(b.ai.cliModel)}" placeholder="Blank uses the app's default">
          <label>Where it is (optional)</label><input id="cliPath" value="${esc((b.ai.cliPaths || {})[prov] || '')}" placeholder="Blank: Lumen finds it, including the copy inside the ${prov === 'codex-cli' ? 'ChatGPT' : 'Claude'} app">
          <div class="row" style="margin-top:14px"><button class="soft" id="aiCheck">Check install</button><button class="soft" id="aiTest">Send test</button><span class="sub" id="aiOut" style="margin:0"></span></div>`
        : `<label>Anthropic API key ${b.keys.anthropic ? '<span class="pill ok">saved</span>' : ''}</label><input id="kA" type="password" autocomplete="off" placeholder="${b.keys.anthropic ? 'Saved — paste a new one to replace' : 'sk-ant-…'}">
          <label>Model</label><input id="model" value="${esc(b.model)}">`}
        <label>OpenAI API key (for image generation, later) ${b.keys.openai ? '<span class="pill ok">saved</span>' : ''}</label><input id="kO" type="password" autocomplete="off" placeholder="${b.keys.openai ? 'Saved — paste a new one to replace' : 'sk-…'}">
        <div style="margin-top:16px" class="row"><button class="primary" id="saveAi">Save</button><button class="ghost danger" id="clearKeys">Clear keys</button></div></div></div></div>`;
    $('#theme').onclick = async (e) => { const t = e.target.dataset.t; if (!t) return; await lumen.setTheme(t); b.theme = t; applyTheme(t); settings(); };
    $('#wsAdd').onclick = async () => { const n = $('#wsName').value.trim(); if (!n) return; st.ws = await lumen.addWorkspace(n); await refreshBoot(); toast('Workspace created'); show('connections'); };
    // Electron has no window.prompt(), so rename happens inline.
    const renSave = async () => { const n = $('#renName').value.trim(); if (!n) return; try { await lumen.renameWorkspace(st.ws, n); await refreshBoot(); toast('Renamed'); settings(); } catch (e) { toast(e.message); } };
    $('#wsRen').onclick = () => { $('#renRow').hidden = false; const i = $('#renName'); i.value = (b.workspaces.find((w) => w.id === st.ws) || {}).name || ''; i.focus(); i.select(); };
    $('#renSave').onclick = renSave; $('#renCancel').onclick = () => { $('#renRow').hidden = true; };
    $('#renName').addEventListener('keydown', (e) => { if (e.key === 'Enter') renSave(); if (e.key === 'Escape') $('#renRow').hidden = true; });
    $('#wsDel').onclick = async () => { if (!confirm('Delete this workspace and all its data?')) return; await lumen.removeWorkspace(st.ws); await refreshBoot(); st.ws = st.boot.active; renderWs(); settings(); };
    const asy = $('#autoSync'); if (asy) asy.onchange = async () => { await lumen.setAutoSync(asy.checked); st.boot.autoSync = asy.checked; toast(asy.checked ? 'Background sync on' : 'Background sync off'); };
    $('#capSave').onclick = async () => { try { await lumen.setBudgetCap($('#cap').value); await refreshBoot(); toast('Saved'); } catch (e) { toast(e.message); } };
    $('#prov').onchange = async (e) => { await lumen.setProvider(e.target.value); await refreshBoot(); settings(); };
    if (isCli) {
      $('#aiCheck').onclick = async () => {
        $('#aiOut').textContent = 'Checking…';
        try { await lumen.setCliPath(prov, $('#cliPath').value); const r = await lumen.detectAi(prov);
          $('#aiOut').textContent = !r.installed ? r.error : r.error ? r.error : `Found${r.source && r.source !== 'installed' ? ' in ' + r.source : ''}${r.version ? ' · ' + r.version : ''}${r.copies && r.copies.length > 1 ? ` (${r.copies.length} copies; Lumen uses the first one that’s signed in: ${r.copies.join(' · ')})` : ''}. Now press Send test.`;
          $('#aiOut').title = r.path || ''; } catch (err) { $('#aiOut').textContent = err.message.slice(0, 200); }
      };
      $('#aiTest').onclick = async () => { $('#aiOut').textContent = 'Asking…'; await lumen.setCliPath(prov, $('#cliPath').value).catch(() => {}); try { $('#aiOut').textContent = 'Replied: ' + await lumen.testAi(); } catch (err) { $('#aiOut').textContent = err.message.slice(0, 160); } };
    }
    $('#saveAi').onclick = async () => {
      try {
        if (isCli) { await lumen.setCliModel($('#cliModel').value); await lumen.setCliPath(prov, $('#cliPath').value); } else { if ($('#kA').value.trim()) await lumen.setKey('anthropic', $('#kA').value); await lumen.setModel($('#model').value); }
        if ($('#kO').value.trim()) await lumen.setKey('openai', $('#kO').value);
        await refreshBoot(); toast('Saved'); settings();
      } catch (e) { toast(e.message); }
    };
    $('#clearKeys').onclick = async () => { await lumen.setKey('anthropic', ''); await lumen.setKey('openai', ''); await refreshBoot(); toast('Keys cleared'); settings(); };
  }

  async function refreshBoot() { st.boot = await lumen.bootstrap(); if (!st.boot.workspaces.find((w) => w.id === st.ws)) st.ws = st.boot.active; renderWs(); }

  // ---------- Ask panel ----------
  function logMsg(role, text) { const d = document.createElement('div'); d.className = 'msg ' + role; d.textContent = text; $('#askLog').append(d); $('#askLog').scrollTop = 1e9; return d; }
  $('#askBtn').onclick = () => { const a = $('#ask'); a.hidden = !a.hidden; if (!a.hidden) $('#askInput').focus(); };
  $('#askClose').onclick = () => { $('#ask').hidden = true; };
  $('#askInput').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#askForm').requestSubmit(); } });
  $('#askForm').onsubmit = async (e) => {
    e.preventDefault(); const q = $('#askInput').value.trim(); if (!q || st.busy) return;
    $('#askInput').value = ''; logMsg('user', q); st.busy = true; const wait = logMsg('bot', 'Thinking…');
    try {
      const { from, to } = getRange();
      const a = await lumen.ask({ question: q, history: st.chat, ws: st.ws, from, to });
      wait.textContent = a; st.chat.push({ role: 'user', text: q }, { role: 'assistant', text: a });
    } catch (err) { wait.className = 'msg err'; wait.textContent = err.message; }
    st.busy = false;
  };

  $('#ws').onchange = async (e) => { st.ws = e.target.value; ib.sel = null; ib.data = null; updateBadge(0); await lumen.setActive(st.ws); st.chat = []; $('#askLog').innerHTML = ''; show(st.view); };
  document.querySelectorAll('#rail [data-view]').forEach((b) => b.onclick = () => show(b.dataset.view));
  if (window.lumen.onSynced) lumen.onSynced((d) => { if (d.ws === st.ws && st.view === 'connections' && !document.querySelector('form[data-edit]:not([hidden])')) connections(); });
  if (window.lumen.onInbox) lumen.onInbox((d) => { if (d.ws === st.ws) updateBadge(d.waiting); });
  if (window.lumen.onPostsChanged) lumen.onPostsChanged(() => { if (st.view === 'calendar' && $('#modal').hidden) calendar(); });
  init().catch((e) => { $('#main').textContent = e.message; });
})();
