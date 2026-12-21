// Cel — quick checks with no window and no network: the image core (keying, finding figures, grids, lining up, loops, sheets
// and their JSON/Godot files), model settings from real fal.ai schemas, results, projects on disk, spending, the plugin's
// tools and the MCP server over stdio (against a stand-in bridge), and the build config.   npm test
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const ROOT = path.join(__dirname, '..');
const I = require('../src/core/img');
const png = require('../src/core/png');
const gif = require('../src/core/gif');
const { parseSchema, buildInput, outputs } = require('../src/hub');
const M = require('../src/models');
const { Library } = require('../src/library');
const { Ledger } = require('../src/ledger');
const { TOOLS, INSTRUCTIONS } = require('../mcp/tools');
const { figure } = require('./fake-fal');
const { client, jsonOf, textOf } = require('./mcp-client');

const tests = []; const test = (name, fn) => tests.push([name, fn]);
const schema = (ep) => parseSchema(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/schemas', ep.replace(/\//g, '_') + '.json'))), ep);
function sheetOf(n, { bg = [255, 255, 255, 255], cols = n, w = 1200, h = 500 } = {}) { const rows = Math.ceil(n / cols); const im = I.create(w, h, bg); for (let i = 0; i < n; i++) figure(im, (w / cols) * ((i % cols) + 0.5), (h / rows) * (Math.floor(i / cols) + 0.92), (h / rows) * 0.8, [190, 50 + i * 20, 60], i / n); return im; }

test('key: white background out, white eyes kept, edges unmixed', () => {
  const im = sheetOf(1, { w: 300, h: 400 }); const k = I.key(im);
  assert(k.uniform > 0.95 && k.removed > 0.6); const b = I.bbox(k.img); assert(b && b.h > 250);
  const eye = (83 * 300 + 136) * 4; assert(im.data[eye] === 255 && im.data[eye + 2] === 255, 'test eye is white');
  assert.strictEqual(k.img.data[eye + 3], 255, 'white eyes inside the head stay');
});
test('key: green screen with compression noise keyed, spill taken off the edge', () => {
  const im = I.create(200, 200, [0, 255, 0, 255]); for (let i = 0; i < im.data.length; i += 4) { im.data[i] += (i * 7) % 9; im.data[i + 1] -= (i * 13) % 11; }
  figure(im, 100, 190, 170, [200, 60, 70]); const k = I.key(im); let green = 0; for (let i = 0; i < k.img.data.length; i += 4) if (k.img.data[i + 3] > 128 && k.img.data[i + 1] > 180 && k.img.data[i] < 90) green++;
  assert(green === 0, `green pixels left: ${green}`); assert(I.bbox(k.img, 128).h > 140);
});
test('components: figures in reading order; loose arms join their figure; specks dropped', () => {
  const im = I.key(sheetOf(4)).img; const c = I.components(im); assert.strictEqual(c.length, 4); assert(c.every((b, i) => i === 0 || b.x > c[i - 1].x));
  const g = I.key(sheetOf(6, { cols: 3, w: 900, h: 700 })).img; const c2 = I.components(g); assert.strictEqual(c2.length, 6); assert(c2[3].y > c2[0].y && c2[3].x < c2[1].x, 'second row after the first');
  assert.deepStrictEqual(I.guessGrid(sheetOf(6, { cols: 3, w: 900, h: 700 })), { cols: 3, rows: 2 });
});
test('grid, normalize (feet on one line / keep the motion / into a cell), pack', () => {
  const im = I.key(sheetOf(4)).img; const boxes = I.grid(im, { cols: 4, rows: 1 }); assert.strictEqual(boxes.length, 4); assert.strictEqual(boxes[1].x, 300);
  const fr = I.components(im).map((b) => I.crop(im, b.x, b.y, b.w, b.h)); const n = I.normalize(fr, { anchor: 'bottom', pad: 4 });
  assert(n.frames.every((f) => f.w === n.w && f.h === n.h)); const bottoms = n.frames.map((f) => { const b = I.bbox(f); return b.y + b.h; }); assert(Math.max(...bottoms) - Math.min(...bottoms) <= 1, 'feet line up');
  const u = I.normalize(boxes.map((b) => I.crop(im, b.x, b.y, b.w, b.h)), { anchor: 'union', pad: 2 }); assert(u.w <= 300 && u.h < 500);
  const c = I.normalize(fr, { anchor: 'bottom', cell: [64, 96] }); assert(c.w === 64 && c.h === 96 && c.frames.length === 4);
  const pk = I.pack(n.frames, { cols: 2, pad: 2 }); assert.strictEqual(pk.rects.length, 4); assert.strictEqual(pk.img.w, 2 * n.w + 6);
});
test('loopEnd finds where a cycle repeats; pickEven spreads frames', () => {
  const frames = []; for (let i = 0; i < 30; i++) { const im = I.create(120, 160); figure(im, 60, 150, 130, [200, 60, 70], (i % 12) / 12); frames.push(im); }
  const L = I.loopEnd(frames); assert.strictEqual(L.end % 12, 0, `loop at ${L.end}`); assert(L.end >= 12);
  assert.strictEqual(I.pickEven(frames, 6, 0, 12).length, 6);
});
test('sheet JSON (Phaser/Pixi/TexturePacker), Godot SpriteFrames, GIF, PNG round trip', () => {
  const rects = [{ x: 0, y: 0, w: 10, h: 20 }, { x: 10, y: 0, w: 10, h: 20 }];
  const j = I.sheetJSON({ name: 'walk', image: 'walk.png', rects, size: { w: 20, h: 20 }, fps: 10 }); assert.strictEqual(Object.keys(j.frames).length, 2); assert.deepStrictEqual(j.animations.walk, ['walk_000', 'walk_001']); assert.strictEqual(j.frames.walk_000.duration, 100);
  const t = I.godotTres({ name: 'walk', image: 'walk.png', rects, fps: 10 }); assert(/type="SpriteFrames"/.test(t) && /Rect2\(10, 0, 10, 20\)/.test(t) && /"speed": 10.0/.test(t) && /&"walk"/.test(t));
  const f = I.create(8, 8, [255, 0, 0, 255]); const g = gif.encode([{ data: f.data, delay: 100 }, { data: I.create(8, 8, [0, 0, 255, 255]).data, delay: 100 }], 8, 8); assert.strictEqual(g.toString('ascii', 0, 6), 'GIF89a');
  const back = png.decode(png.encode(f)); assert.strictEqual(back.data[0], 255);
});
test('model settings from real fal.ai schemas: aspect, size, count, see-through, references, video length, loop end frame', () => {
  let r = buildInput(schema('google/nano-banana-3'), { prompt: 'x', aspect: '21:9', count: 2, transparent: true });
  assert.deepStrictEqual([r.input.aspect_ratio, r.input.num_images, r.input.background, r.input.output_format], ['21:9', 2, 'transparent', 'png']);
  r = buildInput(schema('google/nano-banana-3/edit'), { prompt: 'x', images: ['data:a', 'data:b'], aspect: '7:5' }); assert.deepStrictEqual(r.input.image_urls, ['data:a', 'data:b']); assert.strictEqual(r.input.aspect_ratio, '4:3'); assert(r.notes.some((n) => /used 4:3/.test(n)));
  r = buildInput(schema('fal-ai/flux-2-pro'), { prompt: 'x', aspect: '16:9' }); assert(r.input.image_size.width > r.input.image_size.height && r.input.image_size.width % 16 === 0);
  r = buildInput(schema('fal-ai/flux-2-pro'), { prompt: 'x', aspect: '3:2', size: { width: 900, height: 600 }, exact: true }); assert.deepStrictEqual(r.input.image_size, { width: 900, height: 600 });
  r = buildInput(schema('kling/v4/image-to-video'), { prompt: 'x', images: ['data:a'], endImage: 'data:a', seconds: 2, loop: true }, { video: true }); assert.strictEqual(r.input.start_image_url, 'data:a'); assert.strictEqual(r.input.end_image_url, 'data:a'); assert.strictEqual(r.input.duration, 3, 'clamped to the minimum'); assert.strictEqual(r.input.resolution, '720p', 'cheapest');
  r = buildInput(schema('bytedance/seedance-2.6/flash/image-to-video'), { prompt: 'x', images: ['data:a'], seconds: 4.5 }, { video: true }); assert.strictEqual(r.input.duration, '5'); assert.strictEqual(r.input.generate_audio, false);
  r = buildInput(schema('fal-ai/minimax/hailuo-2.3-fast/standard/image-to-video'), { prompt: 'x', images: ['data:a'], endImage: 'data:a', loop: true, seconds: 3 }, { video: true }); assert.strictEqual(r.input.duration, '6'); assert(r.notes.some((n) => /end frame/.test(n)));
  r = buildInput(schema('fal-ai/flux-2/flash'), { prompt: 'x', extra: { nope: 1, guidance_scale: 3 } }); assert(!('nope' in r.input));
});
test('results: pictures and clips wherever the model puts them', () => {
  assert.strictEqual(outputs({ images: [{ url: 'a' }, { url: 'b' }] }).images.length, 2);
  assert.strictEqual(outputs({ image: { url: 'a' } }).images[0].url, 'a');
  assert.strictEqual(outputs({ video: { url: 'v', content_type: 'video/mp4' } }).videos[0].url, 'v');
});
test('models: names, any fal endpoint, aspect helpers', () => {
  assert(M.MODELS.filter((m) => m.kind === 'image').length >= 8 && M.MODELS.filter((m) => m.kind === 'video').length >= 5);
  assert(M.MODELS.every((m) => m.local || m.t2i || m.edit || m.i2v || m.endpoint));
  assert.strictEqual(M.resolve('fal:fal-ai/x/y', 'image').t2i, 'fal-ai/x/y'); assert.strictEqual(M.resolve('kling/v4/image-to-video', 'video').i2v, 'kling/v4/image-to-video');
  assert.strictEqual(M.nearestAspect(['1:1', '16:9', '9:16'], '2:1').value, '16:9'); const s = M.sizeFor('2:3'); assert(Math.abs(s.width / s.height - 2 / 3) < 0.03);
});
test('projects on disk: create, pictures, clips, animations, rename, remove; one object per folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cel-lib-')); const lib = new Library(root);
  const p = lib.create('Mira'); const a = p.addImage(png.encode(I.create(4, 4)), { name: 'Hero', w: 4, h: 4 }); const b = p.addImage(png.encode(I.create(4, 4)), { name: 'Hero' }); assert.strictEqual(b.name, 'Hero 2');
  const an = p.addAnimation([png.encode(I.create(2, 2)), png.encode(I.create(2, 2))], { name: 'Walk', w: 2, h: 2 }); assert.strictEqual(an.frames.length, 2);
  p.setFrames(an.id, [fs.readFileSync(p.abs(an.frames[1]))]); assert.strictEqual(p.anim(an.id).frames.length, 1);
  const same = lib.find('Mira'); assert.strictEqual(same, p, 'the same object'); same.addImage(png.encode(I.create(2, 2)), { name: 'Late' }); assert(p.data.assets.some((x) => x.name === 'Late'), 'changes seen by every holder');
  p.remove(a.id); assert(!p.data.assets.some((x) => x.id === a.id)); assert(fs.readdirSync(path.join(p.dir, '.trash')).length === 1);
  const s = lib.rename(p.id, 'Mira 2'); assert.strictEqual(s.name, 'Mira 2'); assert(fs.existsSync(path.join(root, 'Mira 2', 'cel.json')));
  assert.strictEqual(lib.list().length, 1);
});
test('spending: month, today, by plugins', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cel-sp-')), 'spend.json'); const l = new Ledger(f);
  l.add({ cost: 0.5, by: 'you', model: 'A' }); l.add({ cost: 0.25, by: 'Claude Code', model: 'B' }); l.add({ cost: 0 });
  assert.strictEqual(+l.month().toFixed(2), 0.75); assert.strictEqual(+l.today(true).toFixed(2), 0.25); assert.strictEqual(new Ledger(f).summary().byModel[0].model, 'A');
});
test('plugin tools: schemas well formed, each one handled', () => {
  const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8'); assert(INSTRUCTIONS.length > 50);
  for (const t of TOOLS) { assert(/^[a-z_]+$/.test(t.name) && t.description.length > 20 && t.inputSchema.type === 'object', t.name); assert(main.includes(`case '${t.name}'`), 'handled: ' + t.name); for (const r of t.inputSchema.required || []) assert(t.inputSchema.properties[r], `${t.name}.${r}`); }
});
test('MCP server over stdio forwards calls to the app’s bridge', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cel-br-')); const token = 't0ken'; const seen = [];
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    if (req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401); return res.end('{}'); }
    const m = JSON.parse(b); seen.push([req.url, m.name, m.client]); res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(req.url === '/call' ? { content: [{ type: 'text', text: JSON.stringify({ echo: m.name, args: m.args }) }] } : { ok: true }));
  }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const bridge = path.join(dir, 'bridge.json'); fs.writeFileSync(bridge, JSON.stringify({ port: srv.address().port, token, pid: process.pid }));
  const mc = client({ CEL_BRIDGE: bridge });
  try {
    const init = await mc.init(); assert.strictEqual(init.serverInfo.name, 'cel'); assert(init.instructions.includes('Cel'));
    const list = await mc.rpc('tools/list'); assert.strictEqual(list.result.tools.length, TOOLS.length);
    const r = await mc.call('generate_image', { prompt: 'fox' }); assert.strictEqual(jsonOf(r).echo, 'generate_image');
    assert.deepStrictEqual(seen.find((s) => s[0] === '/call').slice(1), ['generate_image', 'Claude Code']);
    const bad = await mc.rpc('tools/call', { name: 'nope', arguments: {} }); assert(bad.error && /Unknown tool/.test(bad.error.message));
    fs.writeFileSync(bridge, JSON.stringify({ port: srv.address().port, token: 'wrong', pid: process.pid }));
    const denied = await mc.call('get_state', {}); assert(denied.isError && /Couldn’t reach Cel|refused/.test(textOf(denied)));
  } finally { mc.close(); srv.close(); }
});
test('the window loads every script it lists; the cut-out runtime is bundled', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
  for (const m of html.matchAll(/src="([^"]+\.js)"/g)) assert(fs.existsSync(path.join(ROOT, 'src/renderer', m[1])), m[1]);
  for (const f of ['ort.webgpu.bundle.min.mjs', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) assert(fs.statSync(path.join(ROOT, 'src/renderer/vendor/ort', f)).size > 50000, f);
  assert(fs.existsSync(path.join(ROOT, 'src/renderer/js/cutout.worker.js')));
});
test('build config: plugin files unpacked, icon present, no runtime dependencies', () => {
  const pkg = require('../package.json');
  assert(/^\d+\.\d+\.\d+$/.test(pkg.version)); assert(pkg.build.files.includes('mcp/**/*')); assert(pkg.build.asarUnpack.includes('mcp/**/*'));
  assert.strictEqual(pkg.build.appId, 'com.bilal.cel'); assert(fs.statSync(path.join(ROOT, 'build/icon.png')).size > 50000); assert.deepStrictEqual(pkg.dependencies, {});
  const mcp = fs.readFileSync(path.join(ROOT, 'mcp/cel-mcp.js'), 'utf8'); assert(!/require\('(?!fs|os|path|http|child_process|\.\/tools)/.test(mcp), 'the MCP server has no dependencies');
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) { try { await fn(); console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n      ')); } }
  console.log(`\n${tests.length - failed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
