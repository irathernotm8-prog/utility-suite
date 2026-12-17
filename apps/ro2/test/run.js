// RO2 quick checks (no window): every icon name exists, the model catalog is sound, shapes parse, the vendor files are there.
'use strict';
const fs = require('fs'); const path = require('path'); const assert = require('assert');
const R = path.join(__dirname, '..', 'src', 'renderer');
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; console.log('  ✗ ' + name + ' · ' + e.message); } };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
const src = walk(R).filter((f) => f.endsWith('.js')).map((f) => [f, fs.readFileSync(f, 'utf8')]);

t('vendor files present', () => {
  for (const f of ['vendor/fabric/fabric.min.mjs', 'vendor/ort/ort.webgpu.bundle.min.mjs', 'vendor/ort/ort-wasm-simd-threaded.asyncify.wasm', 'vendor/lucide/icons.json', 'vendor/fonts/fonts.json']) assert(fs.existsSync(path.join(R, f)), f);
});
const icons = JSON.parse(fs.readFileSync(path.join(R, 'vendor/lucide/icons.json'), 'utf8'));
t('every icon name used in the UI exists', () => {
  const names = new Set();
  for (const [, s] of src) {
    for (const m of s.matchAll(/(?:ico|svgIcon)\('([a-z0-9-]+)'\)/g)) names.add(m[1]);
    for (const m of s.matchAll(/\bicon: '([a-z0-9-]+)'/g)) names.add(m[1]);
    for (const m of s.matchAll(/name: '([a-z0-9-]+)', color/g)) names.add(m[1]);
  }
  const el = src.find(([f]) => f.endsWith(path.sep + 'elements.js'))[1];
  for (const m of el.match(/POPULAR_ICONS = \[([\s\S]*?)\]/)[1].matchAll(/'([a-z0-9-]+)'/g)) names.add(m[1]);
  const ctx = src.find(([f]) => f.endsWith('ctxbar.js'))[1];
  for (const m of ctx.match(/aIcon = \{([^}]*)\}/)[1].matchAll(/'([a-z0-9-]+)'/g)) names.add(m[1]);
  const lay = src.find(([f]) => f.endsWith(path.sep + 'panels' + path.sep + 'layers.js'))[1];
  for (const m of lay.match(/KIND_ICON = \{([^}]*)\}/)[1].matchAll(/'([a-z0-9-]+)'/g)) names.add(m[1]);
  const missing = [...names].filter((n) => !icons[n]);
  assert(!missing.length, 'missing: ' + missing.join(', '));
  console.log(`    (${names.size} icons checked)`);
});
t('fonts: every family has files', () => {
  const f = JSON.parse(fs.readFileSync(path.join(R, 'vendor/fonts/fonts.json'), 'utf8'));
  assert(f.length >= 30); for (const x of f) { assert(Object.keys(x.files).length, x.family); for (const file of Object.values(x.files)) assert(fs.existsSync(path.join(R, 'vendor/fonts', file)), file); }
});
t('fonts used by templates and pairings are bundled', () => {
  const fams = new Set(JSON.parse(fs.readFileSync(path.join(R, 'vendor/fonts/fonts.json'), 'utf8')).map((x) => x.family));
  for (const [f, s] of src) for (const m of s.matchAll(/(?:font|fontFamily): '([A-Z][^'",]+)'/g)) assert(fams.has(m[1]), `${m[1]} in ${path.basename(f)}`);
});
t('model catalog: unique ids, sizes, files', () => {
  const Module = require('module'); const orig = Module._load;
  Module._load = function (req, ...a) { if (req === 'electron') return { net: {} }; return orig.call(this, req, ...a); };
  const { CATALOG } = require('../src/models.js'); Module._load = orig;
  const ids = new Set(); for (const m of CATALOG) { assert(!ids.has(m.id)); ids.add(m.id); assert(m.files.length && m.files.every((f) => f.size > 1e5 && /^https:/.test(f.url)) && m.files.some((f) => f.size > 1e6)); }
  for (const id of ['ormbg', 'lama', 'slimsam', 'ocr', 'ocrpro']) assert(ids.has(id), id);
  const worker = fs.readFileSync(path.join(R, 'js/ai/ai.worker.js'), 'utf8') + fs.readFileSync(path.join(R, 'js/ai/layerize.js'), 'utf8');
  for (const m of CATALOG) for (const f of m.files) assert(worker.includes(`'${f.name}'`) || worker.includes(`"${f.name}"`), `worker uses ${m.id}/${f.name}`);
});
t('brand kits: create, colours, logos, remove', () => {
  const os = require('os'); const { Brand } = require('../src/brand.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ro2b-')); const b = new Brand(dir);
  const id = b.create('Acme').active; assert(id && b.get().kits.length >= 1);
  b.update(id, { colors: [{ hex: '#ff0066', name: 'Pink' }] }); assert.equal(b.kit(id).colors[0].hex, '#ff0066');
  b.addLogo(id, { name: 'Mark', bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), ext: 'svg' });
  const l = b.kit(id).logos[0]; assert(l && b.logoData(id, l.id).svg.includes('<svg'));
  assert.throws(() => b.addLogo(id, { bytes: Buffer.from('x'), ext: 'exe' }));
  assert.equal(new Brand(dir).kit(id).colors.length, 1, 'reloads from disk');
  b.removeLogo(id, l.id); assert(!b.kit(id).logos.length);
  if (b.get().kits.length > 1) { b.remove(id); assert(!b.get().kits.some((x) => x.id === id)); }
});
t('shape paths are well formed', () => {
  const s = src.find(([f]) => f.endsWith('shapes.js'))[1];
  for (const m of s.matchAll(/\bd: '([^']+)'/g)) assert(/^M[\d .A-Z-]+$/i.test(m[1]), m[1].slice(0, 30));
});
t('every module imports resolve', () => {
  for (const [f, s] of src) for (const m of s.matchAll(/(?:import [^'"]*from |import\()\s*'(\.[^']+)'/g)) { const p = path.resolve(path.dirname(f), m[1]); assert(fs.existsSync(p), `${path.basename(f)} → ${m[1]}`); }
});
t('designs store: save, list, rename, duplicate', () => {
  const os = require('os'); const { Designs } = require('../src/designs.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ro2t-')); const d = new Designs(path.join(dir, 'index.json'), () => path.join(dir, 'designs'));
  const data = JSON.stringify({ name: 'Test: one/two', width: 100, height: 50, pages: [{ objects: [] }], updated: 1 });
  const f = d.save({ name: 'Test: one/two', data }); assert(fs.existsSync(f) && !/[:/]two/.test(path.basename(f)));
  const f2 = d.save({ name: 'Test: one/two', data }); assert(f2 !== f, 'unique names');
  assert.equal(d.list().length, 2);
  const r = d.rename(f, 'Renamed'); assert(path.basename(r) === 'Renamed.ro2');
  const c = d.duplicate(r); assert(JSON.parse(fs.readFileSync(c, 'utf8')).name === 'Renamed copy');
  assert.equal(d.list().length, 3);
});
t('build config keeps the icon and the renderer', () => {
  const p = require('../package.json'); assert(p.build.files.includes('src/**/*') && p.build.files.includes('build/icon.png')); assert(fs.existsSync(path.join(__dirname, '..', 'build/icon.png')));
  assert.deepEqual(Object.keys(p.dependencies || {}).sort(), ['ffmpeg-static', 'ffprobe-static'], 'only FFmpeg as runtime npm dependencies');
  assert(p.build.files.includes('mcp/**/*'), 'the MCP server ships');
  for (const u of ['node_modules/ffmpeg-static/**', 'node_modules/ffprobe-static/**', 'mcp/**']) assert(p.build.asarUnpack.includes(u), 'unpacked: ' + u);
});
t('AI tools: every MCP tool has a handler in the window, schemas are sound', () => {
  const { TOOLS, INSTRUCTIONS } = require('../mcp/tools.js'); assert(INSTRUCTIONS.length > 100);
  const agent = fs.readFileSync(path.join(R, 'js/agent.js'), 'utf8'); const names = new Set();
  for (const tool of TOOLS) {
    assert(!names.has(tool.name), 'duplicate ' + tool.name); names.add(tool.name);
    assert(/^[a-z0-9_]{3,40}$/.test(tool.name) && tool.description.length > 10 && tool.inputSchema.type === 'object', tool.name);
    for (const r of tool.inputSchema.required || []) assert(tool.inputSchema.properties[r], `${tool.name}.${r}`);
    if (tool.name !== 'ro2_guide') assert(new RegExp(`\\n  (async )?${tool.name}\\(`).test(agent), 'no handler for ' + tool.name);
  }
  const { guideText } = require('../mcp/guide.js'); const g = guideText({ fonts: ['Poppins'], shapes: ['star'], brand: { name: 'K', colors: ['#fff'], fonts: {}, logos: [] } });
  assert(/Poppins/.test(g) && /data-duration/.test(g) && /brand kit is "K"/.test(g));
});
t('video engine (shared with RO3) loads and finds FFmpeg', () => {
  const ff = require('../src/engine/ffmpeg.js'); const tl = require('../src/engine/timeline.js');
  assert(typeof tl.renderProject === 'function' && tl.TRANSITIONS.slideleft && tl.TRANSITIONS.fadeblack);
  const T = fs.readFileSync(path.join(R, 'js/video-export.js'), 'utf8').match(/TRANSITIONS = \[([\s\S]*?)\];/)[1];
  for (const m of T.matchAll(/\['([a-z]+)', '/g)) assert(m[1] === 'none' || tl.TRANSITIONS[m[1]], 'engine knows ' + m[1]);
  assert(Object.values(ff).length);
});
(async () => {
  const E = await import(path.join(R, 'js/html-edits.js'));
  t('hand edits in HTML: ids, edits block, retyped text, rewrites keep them', () => {
    const src = `<html data-duration="4"><style>h1{color:red} /* <p> in a comment */</style><body>
<!-- <div class="nope"> -->
<div class="card"><h1 class="title">Launch <span class="a">day</span></h1><p>Ships at 9am</p><img src="x.png"/></div>
<script>const s = '<h2>not a tag</h2>';</script></body></html>`;
    const tags = E.startTags(src); assert.deepEqual(tags.map((x) => x.tag), ['div', 'h1', 'span', 'p', 'img'], 'tags skip comments, scripts, styles');
    const pk = E.pickable(src); assert((pk.match(/data-ro2s=/g) || []).length === 5 && pk.includes('<h1 data-ro2s="1" class="title">'));
    let { src: s1, id } = E.ensureId(src, 1); assert.equal(id, 'e1'); assert(s1.includes('<h1 data-ro2="e1" class="title">'));
    assert.equal(E.ensureId(s1, 1).id, 'e1', 'ensureId is stable');
    assert.equal(E.innerOf(s1, 'e1'), 'Launch <span class="a">day</span>');
    const s2 = E.setInner(s1, 'e1', 'Launch <b>week</b>'); assert(s2.includes('<h1 data-ro2="e1" class="title">Launch <b>week</b></h1>'));
    const sig = E.signature(s2, 'e1'); assert.equal(sig.text, 'Launch week');
    const edits = { e1: { dx: 12, dy: -4, w: 300, color: '#ff0000', hidden: false, sig } };
    const s3 = E.withBlock(s2, edits); assert(/<style id="ro2-edits">[\s\S]*\[data-ro2="e1"\]\{translate:12px -4px!important;width:300px!important[\s\S]*<\/style>\n<\/body>/.test(s3));
    assert.equal(E.withBlock(s3, edits).match(/ro2-edits/g).length, 1, 'block is replaced, not repeated');
    // an AI rewrites the page without the ids: the edit finds its element again by its text
    const rewrite = `<div class="hero"><h1>Launch week</h1><p>New copy</p></div>`;
    const c = E.carryEdits(rewrite, edits); assert.deepEqual(c.lost, []); assert.deepEqual(c.reattached, ['e1']); assert(c.html.includes('<h1 data-ro2="e1">') && c.html.includes('translate:12px'));
    const gone = E.carryEdits('<div><h2>Something else</h2></div>', edits); assert.deepEqual(gone.lost, ['e1']); assert(!gone.html.includes('ro2-edits'), 'lost edits are not applied'); assert(gone.edits.e1.lost);
    assert.equal(E.editCount(gone.edits), 0);
    const v = E.ensureId('<p>a</p><br><img src=a><p>b</p>', 2); assert(v.src.includes('<p data-ro2="e1">b</p>'), 'void tags are skipped right');
  });
  console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
})();
