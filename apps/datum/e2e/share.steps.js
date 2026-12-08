// Presentation & sharing (2.2): look, targets, goal lines, number formats, notes, cover page, web page, Excel, PowerPoint.
const path = require('path'); const fs = require('fs');
const W = (ms) => `await new Promise((r) => setTimeout(r, ${ms}));`;
const WEEK = `D.dataSheets().find((x) => x.wsName === '10-11-26')`;
module.exports = {
  async setup(ctx) {
    ctx.wk = path.join(ctx.OUT, 'Weekly Sign-ups.xlsx'); await require('./fixtures/make-weekly')(ctx.wk);
    ctx.save = path.join(ctx.OUT, 'saved'); fs.mkdirSync(ctx.save, { recursive: true }); process.env.DATUM_TEST_SAVE_DIR = ctx.save;
  },
  steps: [
    { name: 'build', js: `D.state.dirty = false; await D.io.newProject('blank'); await D.io.importPaths([__ctx.wk]); const d = D.board.fromQuick(${WEEK}, D.links.autoRange(${WEEK}), { title: 'Weekly sign-ups' }); ${W(1500)} return d.widgets.length + ' widgets'` },
    { name: 'targets', js: `const d = D.active(); const k = d.widgets.find((w) => w.kind === 'kpi' && !w.span && !w.leader); k.target = 60; const k2 = d.widgets.find((w) => w.kind === 'kpi' && w.span === 'latest'); k2.target = 5; const c = d.widgets.find((w) => w.kind === 'chart' && w.by === '@date'); c.goal = 8; c.note = 'Goal: 8 sign-ups a day'; D.commit(); D.app.renderAll(); ${W(800)} const t = [...document.querySelectorAll('.db-target')].map((x) => x.className.replace('db-target ', '') + ': ' + x.textContent); return t.length === 2 && document.querySelector('.db-note') ? t.join(' // ') : 'FAIL ' + t.join(' // ')`, shot: true },
    { name: 'fmt', js: `const d = D.active(); const k = d.widgets.find((w) => w.kind === 'kpi' && !w.span && !w.leader); D.board.fmt(null, 1234567, { fmt: 'compact' }); return D.board.fmt(null, 1234.5, { fmt: 'money' }) + ' | ' + D.board.fmt(null, 0.4567, { fmt: 'pct', dec: 1 }) + ' | ' + D.board.fmt(null, 1234567, { fmt: 'compact' })` },
    { name: 'dark', js: `const d = D.active(); d.theme = { mode: 'dark', cards: 'flat', density: 'compact' }; D.commit(); D.app.renderAll(); ${W(800)} const bg = getComputedStyle(document.querySelector('.db-scroll')).backgroundColor; const card = getComputedStyle(document.querySelector('.db-card')).backgroundColor; return bg === 'rgb(11, 18, 32)' && card === 'rgb(18, 26, 46)' ? 'dark ok' : 'FAIL ' + bg + ' ' + card`, shot: true },
    { name: 'cover', js: `const d = D.active(); d.pdf = { size: 'letter', orient: 'landscape', cover: true }; const pp = D.sheetTypes.dash.printPages(d); d.pdf = { size: 'slides' }; const sl = D.sheetTypes.dash.printPages(d); d.pdf = null; return pp.length >= 3 && /Weekly sign-ups/.test(pp[0].html) && sl[0].w === 1280 ? 'cover + ' + (pp.length - 1) + ' pages; slides ' + sl[0].w + 'x' + sl[0].h : 'FAIL ' + pp.length + ' ' + sl[0].w`, wait: 200 },
    { name: 'brand', js: `const d = D.active(); d.theme = { mode: 'brand' }; D.commit(); D.app.renderAll(); ${W(600)} return getComputedStyle(document.querySelector('.db-scroll')).backgroundColor`, shot: true },
    { name: 'html', js: `const d = D.active(); d.theme = null; const used = [...D.share.usedColumns(d)]; const html = await D.share.html([d]); window.__html = html; return /Account #|Promo Code/.test(used.join()) ? 'FAIL leaked ' + used.join() : (Math.round(html.length / 1024) + ' KB · columns ' + used.join(', '))` },
    { name: 'html-save', js: `const d = D.active(); D.share.exportHtml(d); ${W(300)} [...document.querySelectorAll('.modal .btn')].find((b) => /Save web page/.test(b.textContent)).click(); ${W(2000)} return 'saved'` },
    { name: 'xlsx', js: `const d = D.active(); await D.share.exportXlsx(d); ${W(800)} const wb = D.share.workbook(d); const cells = wb.sheets[0].cells; const refs = cells.map((r, i) => [String(r[1] || ''), i]).filter(([f]) => f.includes(',$A')); const bad = refs.filter(([f, i]) => !f.endsWith('$A' + (i + 1) + ')')); return bad.length || !refs.length ? 'FAIL row refs ' + JSON.stringify(bad.slice(0, 3)) : refs.length + ' group formulas, rows line up'` },
    { name: 'editor', js: `const d = D.active(); const k = d.widgets.find((w) => w.kind === 'kpi' && !w.span && !w.leader); D.app.view().edit(k); ${W(500)} const labels = [...document.querySelectorAll('.modal .field label')].map((l) => l.textContent); document.querySelectorAll('.modal-back').forEach((x) => x.remove()); return ['Number format', 'Target', 'Note under the card'].every((x) => labels.includes(x)) ? 'editor has format, target, note' : 'FAIL ' + labels.join(',')`, shot: false },
    { name: 'pptx', js: `const d = D.active(); await D.share.exportPptx(d); ${W(500)} return 'ok'`, wait: 1500 },
  ]
};
