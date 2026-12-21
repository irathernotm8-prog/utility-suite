// Cel — the justified grid: every picture at its own shape (no square crops), rows filling the width, grouped by day.
// Also where things are sorted by source: generated (by a model), imported (from your computer) or made in Cel (cut-outs,
// pieces cut from sheets, sheets put together, animations).
'use strict';
const Grid = (() => {
  const GEN = new Set(['generate', 'edit', 'video']);
  function source(a) { const t = a.source && a.source.type; if (t === 'import') return 'imp'; if (GEN.has(t)) return 'gen'; return 'made'; }
  const SOURCES = [['all', 'Everything'], ['gen', 'Generated'], ['imp', 'Imported'], ['made', 'Made in Cel']];
  const sourceLabel = (a) => ({ gen: 'Generated', imp: 'Imported', made: 'Made in Cel' }[source(a)]);
  const ratio = (a) => { const r = a.w && a.h ? a.w / a.h : 1; return Math.max(0.3, Math.min(4, r)); };
  function dayOf(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dayLabel(t) { const today = dayOf(Date.now()); const d = dayOf(t); if (d === today) return 'Today'; if (d === today - 864e5) return 'Yesterday'; return new Date(t).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }); }
  // rows of items whose heights make each full row exactly the width
  function rows(items, width, rowH, gap) {
    const out = []; let row = [], sum = 0;
    for (const it of items) { row.push(it); sum += it.r; if (sum * rowH + gap * (row.length - 1) >= width) { out.push({ items: row, h: (width - gap * (row.length - 1)) / sum }); row = []; sum = 0; } }
    if (row.length) out.push({ items: row, h: Math.min(rowH, (width - gap * (row.length - 1)) / sum) });
    return out;
  }
  const kindTag = (a) => (a.frames ? `<span class="tag-k">${icon('film', 11)}${a.frames.length} frames</span>` : a.kind === 'video' ? `<span class="tag-k">${icon('video', 11)}Clip</span>` : a.transparent ? `<span class="tag-k">${icon('wand', 11)}See-through</span>` : '');
  function tileHtml(a, w, h, sel) {
    const meta = a.frames ? `${a.fps} fps · ${a.w}×${a.h}` : `${a.source?.modelLabel ? esc(a.source.modelLabel) : sourceLabel(a)} · ${a.w || '?'}×${a.h || '?'}`;
    return `<div class="jt ${sel ? 'sel' : ''} ${a.transparent || a.frames ? '' : 'opaque'}" data-id="${a.id}" tabindex="0" style="width:${w}px;height:${h}px">${thumbUrl(a) ? `<img src="${thumbUrl(a)}" loading="lazy" draggable="false">` : ''}${kindTag(a)}<button class="pick" title="Select">${icon('check', 13)}</button><div class="ov"><b>${esc(a.name)}</b><span>${meta}</span></div></div>`;
  }
  function jobHtml(j, w, h) {
    return `<div class="jt job" data-job="${j.id}" style="width:${w}px;height:${h}px"><div class="job-card ${j.status === 'failed' ? 'bad' : ''}">${j.status === 'running' ? '<div class="spin"></div>' : icon('info', 24)}<span>${esc(j.status === 'failed' ? j.error : j.msg || 'Starting…')}</span>${j.status === 'running' ? `<div class="progress"><i style="width:${Math.round(j.progress * 100)}%"></i></div><button class="btn sm" data-stop="${j.id}">Stop</button>` : `<button class="btn sm ghost" data-dismiss="${j.id}">Dismiss</button>`}</div></div>`;
  }
  // render(host, { items, jobs, selected, rowH, byDay, onOpen, onToggle })
  function render(host, opts) {
    host._grid = opts; host.classList.add('jgrid'); host.classList.toggle('selecting', !!(opts.selected && opts.selected.size));
    const width = host.clientWidth || 900; const gap = 10, rowH = opts.rowH || 230;
    const jobs = (opts.jobs || []).filter((j) => !(hidden.has(j.id))).map((j) => ({ job: j, r: j.ratio || 1 }));
    const items = opts.items.map((a) => ({ a, r: ratio(a) }));
    const groups = []; if (jobs.length) groups.push({ label: 'Working on it', list: jobs });
    if (opts.byDay !== false) { for (const it of items) { const k = dayLabel(it.a.createdAt); let g = groups.find((x) => x.label === k && !x.jobs); if (!g) groups.push(g = { label: k, list: [] }); g.list.push(it); } }
    else groups.push({ label: null, list: items });
    let html = '';
    for (const g of groups) {
      if (!g.list.length) continue;
      if (g.label) html += `<div class="day"><b>${esc(g.label)}</b><span>${g.list.length}</span></div>`;
      for (const r of rows(g.list, width, rowH, gap)) html += `<div class="jrow">${r.items.map((it) => (it.job ? jobHtml(it.job, Math.round(it.r * r.h), Math.round(r.h)) : tileHtml(it.a, Math.floor(it.r * r.h), Math.round(r.h), opts.selected && opts.selected.has(it.a.id)))).join('')}</div>`;
    }
    host.innerHTML = html || opts.empty || '';
    host.querySelectorAll('.jt[data-id]').forEach((t) => {
      const id = t.dataset.id;
      t.onclick = (e) => { if (e.target.closest('.pick') || e.metaKey || e.ctrlKey || e.shiftKey || (opts.selected && opts.selected.size && opts.onToggle)) { if (opts.onToggle) { e.stopPropagation(); opts.onToggle(id); } return; } opts.onOpen && opts.onOpen(id, opts.items.map((a) => a.id)); };
      t.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t.click(); } };
    });
    host.querySelectorAll('[data-stop]').forEach((b) => (b.onclick = () => call('jobs:stop', b.dataset.stop)));
    host.querySelectorAll('[data-dismiss]').forEach((b) => (b.onclick = () => { hidden.add(b.dataset.dismiss); render(host, host._grid); }));
    if (!host._ro) { let w = host.clientWidth; let raf = 0; host._ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (Math.abs(host.clientWidth - w) > 4) { w = host.clientWidth; if (host._grid) render(host, host._grid); } }); }); host._ro.observe(host); }
  }
  const hidden = new Set();
  // progress only: update the job tiles in place instead of drawing the grid again
  const jobKey = (jobs) => jobs.map((j) => j.id + j.status).join('|');
  function tick(host, jobs) { for (const j of jobs) { const t = host.querySelector(`[data-job="${j.id}"]`); if (!t) continue; const i = t.querySelector('.progress i'); if (i) i.style.width = Math.round(j.progress * 100) + '%'; const s = t.querySelector('.job-card span'); if (s && j.status === 'running') s.textContent = j.msg || 'Working…'; } }
  // the filter bar: type + source + search, with counts
  function counts(list) { const c = { all: list.length, gen: 0, imp: 0, made: 0 }; for (const a of list) c[source(a)]++; return c; }
  function sourceSeg(list, cur) { const c = counts(list); return `<div class="seg" data-seg="src">${SOURCES.map(([k, l]) => `<button data-v="${k}" class="${cur === k ? 'on' : ''}">${l}<span class="n">${c[k]}</span></button>`).join('')}</div>`; }
  return { render, tick, jobKey, source, sourceLabel, sourceSeg, counts, SOURCES, ratio };
})();
