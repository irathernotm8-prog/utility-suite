// Cadence — the Datum step: refresh a Datum project, add rows, export dashboards. It talks to Datum over the Utility
// Suite link (src/suitelink.js, a copy of tools/suitelink.js) using the same tools Datum gives Claude and Codex, so
// nothing is clicked. If Datum isn't running it is started in the background (--hidden) and, if asked, quit after.
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { connect } = require('../../suitelink');

const waitUp = (link, ms, signal) => new Promise((res) => {
  if (link.up) return res(true);
  const done = (v) => { clearTimeout(t); link.off('up', on); if (signal) signal.removeEventListener('abort', ab); res(v); };
  const on = () => done(true); const ab = () => done(false);
  const t = setTimeout(() => done(false), ms);
  link.once('up', on); if (signal) signal.addEventListener('abort', ab, { once: true });
  link.poke();
});

function startDatum() {
  // tests and development: CADENCE_DATUM='{"exec":"/path/electron","args":["/path/datum"]}'
  if (process.env.CADENCE_DATUM) { const a = JSON.parse(process.env.CADENCE_DATUM); spawn(a.exec, [...(a.args || []), '--hidden'], { detached: true, stdio: 'ignore', env: { ...process.env, ...(a.env || {}) } }).unref(); return; }
  const app = require('../../apps').findApp('Datum');
  if (process.platform === 'darwin') spawn('open', ['-g', '-a', app.path, '--args', '--hidden'], { detached: true, stdio: 'ignore' }).unref();
  else spawn(app.exec, ['--hidden'], { detached: true, stdio: 'ignore' }).unref();
}

const textOf = (r) => (r && r.content ? r.content.map((c) => c.text || '').join('\n') : String(r ?? ''));
const parse = (s) => { try { return JSON.parse(s); } catch { return s; } };

async function runDatumStep(w, x) {
  const timeout = (Number(w.timeout) || 600) * 1000;
  const link = connect('datum', { retryMs: 500, timeout });
  let started = false;
  try {
    if (!(await waitUp(link, 1500, x.signal))) {
      x.log('Starting Datum in the background…');
      startDatum(); started = true;
      if (!(await waitUp(link, 60000, x.signal))) throw new Error('Datum didn’t start (is Datum 2.1 or newer installed?)');
    }
    const call = async (name, args = {}) => {
      if (x.signal.aborted) throw new Error('Cancelled');
      const r = await link.call('run', name, args);
      const t = textOf(r);
      if (r && r.isError) throw new Error(t);
      return parse(t);
    };
    // the project
    const want = x.resolvePath(String(w.project || '').trim());
    if (!want) throw new Error('Choose the Datum project folder');
    const ctx = await call('project_context');
    const same = ctx.project && ctx.project.folder && path.resolve(ctx.project.folder) === path.resolve(want);
    if (!same) {
      if (!fs.existsSync(want)) throw new Error(`No Datum project at ${want}`);
      if (ctx.project && ctx.project.unsavedChanges) throw new Error(`Datum has “${ctx.project.name}” open with unsaved changes, so Cadence won’t switch projects. Save it in Datum (or close it), then run again.`);
      x.log(`Opening ${path.basename(want)} in Datum`);
      await call('open_project', { path: want });
    }
    // fresh data
    let sources = [];
    if (w.refresh === 'all' || w.refresh === 'sheet') {
      x.log(w.refresh === 'all' ? 'Refreshing every source' : `Refreshing ${w.refreshSheet}`);
      try { sources = (await call('refresh_sources', w.refresh === 'sheet' ? { sheets: [w.refreshSheet] } : {})).refreshed || []; }
      catch (e) { if (!/No sources/.test(e.message)) throw e; x.log('The project has no sources to refresh', 'warn'); }
      for (const s of sources) if (s.lastError) x.log(`${s.sheet}: ${s.lastError} (kept its last rows)`, 'warn');
    }
    // rows from an earlier step
    if (w.rows && typeof w.rows === 'object' && Array.isArray(w.rows.rows)) {
      const cols = w.rows.columns || Object.keys(w.rows.rows[0] || {});
      const to = String(w.rowsTo || 'Cadence rows').trim();
      const msg = await call('append_rows', { sheet: to, header: cols, rows: w.rows.rows.map((r) => cols.map((c) => (r[c] == null ? '' : r[c]))), mode: w.rowsMode === 'replace' ? 'replace' : 'append' });
      x.log(typeof msg === 'string' ? msg : `Added rows to ${to}`);
    }
    // the dashboards and their files
    const now = await call('project_context');
    const all = (now.sheets || []).filter((s) => s.type === 'dashboard').map((s) => s.name);
    const dashes = w.dashboard ? [String(w.dashboard)] : all;
    if (w.dashboard && !all.includes(String(w.dashboard))) throw new Error(`No dashboard called “${w.dashboard}”. Dashboards: ${all.join(', ') || 'none'}`);
    const formats = String(w.formats || '').split(/[,\s]+/).map((f) => f.toLowerCase().replace('web', 'html').replace('excel', 'xlsx').replace('powerpoint', 'pptx')).filter((f) => ['pdf', 'html', 'pptx', 'xlsx'].includes(f));
    const folder = formats.length ? x.resolvePath(w.to || path.join(x.dir, 'datum')) : null;
    if (folder) fs.mkdirSync(folder, { recursive: true });
    const files = [], values = {}, rows = [];
    for (const d of dashes) {
      for (const fmt of formats) {
        const base = String(x.renderText ? x.renderText(w.fileName || '{{dashboard}}', { dashboard: d }) : (w.fileName || d).replace(/\{\{\s*dashboard\s*\}\}/g, d)).replace(/[\\/:*?"<>|]+/g, '-').trim() || d;
        const fp = path.join(folder, `${base}.${fmt}`);
        x.log(`Saving ${path.basename(fp)}`);
        const r = await call('export_dashboard', { dashboard: d, format: fmt, path: fp });
        files.push(r.saved || fp);
      }
      // the headline numbers, for later steps (emails, slides, comparisons)
      try {
        const data = await call('dashboard_data', { dashboard: d });
        for (const wd of data.widgets || []) {
          if (wd.shows == null) continue;
          const val = String(wd.shows).split(' | ')[0];
          values[dashes.length > 1 ? `${d} · ${wd.title}` : wd.title] = val;
          rows.push({ Dashboard: d, Card: wd.title, Value: val, Detail: String(wd.shows).split(' | ').slice(1).join(' · ') });
        }
      } catch (e) { x.log(`Couldn’t read ${d}’s numbers: ${e.message}`, 'warn'); }
    }
    if (w.save !== false) { try { await call('save_project'); } catch (e) { x.log(`Not saved: ${e.message}`, 'warn'); } }
    if (started && w.afterwards === 'quit') { try { await link.call('quit'); } catch { /* it may close before answering */ } }
    return { files, file: files[0] || null, folder, values, table: { columns: ['Dashboard', 'Card', 'Value', 'Detail'], rows }, sources: { columns: ['sheet', 'kind', 'label', 'rows', 'lastRefresh', 'lastError'], rows: sources.map((s) => ({ sheet: s.sheet, kind: s.kind, label: s.label, rows: s.rows, lastRefresh: s.lastRefresh, lastError: s.lastError || '' })) } };
  } finally { link.stop(); }
}

module.exports = { 'app.datum': runDatumStep, _: { runDatumStep, startDatum } };
