// The suite (2.1): Map it in Trace, a how-to guide in Trace, Schedule it with Cadence, and Cadence running it
// (Cadence → Datum over the suite link). Needs Trace and Cadence next to Datum:
//   SUITE_APPS=~/Downloads/Utility Package/apps  (default: ../ from this app), and their npm install done.
const path = require('path'); const fs = require('fs');
const W = (ms) => `await new Promise((r) => setTimeout(r, ${ms}));`;
const WEEK = `D.dataSheets().find((x) => x.wsName === '10-11-26')`;
module.exports = {
  async setup(ctx) {
    const apps = process.env.SUITE_APPS || path.join(__dirname, '..', '..');
    const electron = process.env.SUITE_ELECTRON || process.execPath;
    const extra = process.platform === 'linux' ? ['--no-sandbox'] : [];
    process.env.SUITELINK_DIR = path.join(ctx.OUT, 'link');
    process.env.DATUM_TEST_SAVE_DIR = path.join(ctx.OUT, 'saved'); fs.mkdirSync(process.env.DATUM_TEST_SAVE_DIR, { recursive: true });
    ctx.traceUD = path.join(ctx.OUT, 'trace-ud'); ctx.cadenceUD = path.join(ctx.OUT, 'cadence-ud');
    process.env.DATUM_LAUNCH_TRACE = JSON.stringify({ exec: electron, args: [path.join(apps, 'trace'), ...extra], env: { TRACE_USER_DATA: ctx.traceUD } });
    process.env.DATUM_LAUNCH_CADENCE = JSON.stringify({ exec: electron, args: [path.join(apps, 'cadence'), ...extra], env: { CADENCE_USER_DATA: ctx.cadenceUD, CADENCE_E2E: '1' } });
    ctx.wk = path.join(ctx.OUT, 'Weekly Sign-ups.xlsx'); await require('./fixtures/make-weekly')(ctx.wk);
    ctx.projects = path.join(ctx.OUT, 'projects'); fs.mkdirSync(ctx.projects, { recursive: true });
    ctx.exports = path.join(ctx.OUT, 'exports');
  },
  async teardown() {
    // close the apps this test started
    try { const { connect } = require('../lib/suitelink'); for (const id of ['trace', 'cadence']) { const l = connect(id); await new Promise((r) => setTimeout(r, 300)); l.stop(); } } catch { /* fine */ }
    const { execSync } = require('child_process'); try { execSync(`pkill -f "${process.env.SUITELINK_DIR ? '' : ''}trace-ud|cadence-ud"`); } catch { /* none */ }
  },
  steps: [
    { name: 'project', js: `D.state.dirty = false; await D.io.newProject('blank'); await D.io.importPaths([__ctx.wk]); D.board.fromQuick(${WEEK}, D.links.autoRange(${WEEK}), { title: 'Weekly sign-ups' }); ${W(1500)} const ok = await D.io.save(false, { parentDir: __ctx.projects, name: 'Suite test' }); return ok && D.project().dir ? 'saved to ' + D.project().dir : 'FAIL not saved'`, wait: 800 },
    { name: 'lineage', js: `const g = D.suite.lineage(); const live = g.nodes.filter((n) => n.live); return g.nodes.length > 5 && live.length >= 3 && g.edges.length >= 5 ? g.nodes.length + ' nodes, ' + g.edges.length + ' edges, ' + live.length + ' live numbers' : 'FAIL ' + JSON.stringify(g).slice(0, 300)` },
    { name: 'map-in-trace', js: `const r = await D.suite.mapInTrace(); ${W(500)} const list = await window.native.suite.call('Trace', 'listProjects', []); const p = list.find((x) => x.id === r.id); return p && p.counts.chart === 1 ? 'Trace made “' + p.name + '”' : 'FAIL ' + JSON.stringify(list)`, wait: 1500 },
    { name: 'guide-in-trace', js: `const d = D.project().sheets.find((x) => x.type === 'dash'); const r = await D.suite.guide(d); const list = await window.native.suite.call('Trace', 'listProjects', []); const p = list.find((x) => x.id === r.id); return p && p.counts.guide === 1 && p.counts.media >= 1 ? 'guide with ' + p.counts.media + ' pictures' : 'FAIL ' + JSON.stringify(p)`, wait: 1000 },
    { name: 'schedule', js: `const r = await D.agent.call('schedule_with_cadence', { formats: ['html', 'pdf'], folder: __ctx.exports, week_folder: false }); const t = r.content[0].text; if (r.isError) return 'FAIL ' + t; const o = JSON.parse(t); window.__flow = o.id; return (o.problems || []).length ? 'FAIL ' + JSON.stringify(o.problems) : 'Cadence: “' + o.name + '” ' + o.when`, wait: 500 },
    { name: 'cadence-runs-it', js: `const r = await window.native.suite.call('Cadence', 'run', ['run_automation', { id: window.__flow, wait_seconds: 180 }]); const o = JSON.parse(r.content[0].text); const st = o.steps.find((s) => s.id === 'datum'); return o.status === 'done' ? 'done · ' + (o.files || []).map((f) => f.split(/[\\\\/]/).pop()).join(', ') + ' · ' + JSON.stringify(o.outputs.datum && o.outputs.datum.values) : 'FAIL ' + o.status + ' ' + (o.error || '') + ' ' + JSON.stringify(st && st.log)`, wait: 500 },
    { name: 'trace-live', js: `return 'ok'` },
  ]
};
