// Easel — quick checks without a window: the tool list and its handlers, the guide, drawings and characters on
// disk, the MCP server over stdio (against a stand-in bridge), and the build config.   npm test
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const assert = require('assert');
const ROOT = path.join(__dirname, '..');
const { TOOLS, INSTRUCTIONS } = require('../mcp/tools');
const { guide } = require('../src/guide');
const { Library } = require('../src/library');
const { client, jsonOf, textOf } = require('./mcp-client');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('every tool has a handler (in the window, or in main for the guide and the drawing list)', () => {
  const agent = fs.readFileSync(path.join(ROOT, 'src/renderer/js/agent.js'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  for (const t of TOOLS) {
    const inWindow = new RegExp(`async ${t.name}\\(`).test(agent); const inMain = main.includes(`name === '${t.name}'`);
    assert(inWindow || inMain, `no handler for ${t.name}`);
  }
  const names = new Set(TOOLS.map((t) => t.name)); assert.strictEqual(names.size, TOOLS.length, 'duplicate tool names');
});
test('tool schemas are well formed', () => {
  for (const t of TOOLS) {
    assert(t.name && /^[a-z_]+$/.test(t.name), t.name); assert(t.description && t.description.length > 20, `${t.name} description`);
    assert.strictEqual(t.inputSchema.type, 'object', t.name);
    for (const r of t.inputSchema.required || []) assert(t.inputSchema.properties[r], `${t.name}: required "${r}" isn't a property`);
  }
  assert(/easel_guide/.test(INSTRUCTIONS));
});
test('the guide covers every brush, layers, clipping and caricatures', () => {
  const g = guide({ doc: { name: 'Fox', w: 2048, h: 1536 }, brushes: { pencil: { size: 6, opacity: 0.85 }, ink: { size: 8, opacity: 1 }, brush: { size: 18, opacity: 1 }, marker: { size: 22, opacity: 0.55 }, airbrush: { size: 60, opacity: 0.6 }, watercolor: { size: 40, opacity: 0.45 }, smudge: { size: 34, opacity: 0.7 }, eraser: { size: 30, opacity: 1 } } });
  for (const k of ['pencil', 'ink', 'brush', 'marker', 'airbrush', 'watercolor', 'smudge', 'eraser', 'clip', 'new_layers', 'face_landmarks', '2048×1536']) assert(g.includes(k), k);
});
test('drawings: create, save, load, list, rename, references', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easel-lib-')); const lib = new Library(dir);
  const doc = { v: 1, id: 'dtest1', name: 'My fox: v2?', w: 100, h: 80, background: '#fff', refs: [], layers: [{ id: 'l1', kind: 'paint', name: 'Colour' }, { id: 'l2', kind: 'ink', name: 'Ink', strokes: [{ id: 's1', brush: 'ink', points: [[1, 2], [3, 4]] }] }] };
  const d = lib.create(doc); assert(fs.existsSync(path.join(d, 'easel.json'))); assert(!/[:?]/.test(path.basename(d)), 'folder name is safe');
  const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  lib.save('dtest1', { doc: { ...doc, updatedAt: 5 }, pngs: { l1: png, gone: png }, thumb: png, logAppend: [{ t: 'stroke' }] });
  lib.save('dtest1', { doc, logAppend: [{ t: 'fill' }] });
  assert(!fs.existsSync(path.join(d, 'layers', 'gone.png')), 'removed layers lose their PNG');
  const r = lib.load('dtest1'); assert.strictEqual(r.doc.layers[1].strokes[0].id, 's1'); assert(r.pngs.l1); assert.deepStrictEqual(r.log.map((o) => o.t), ['stroke', 'fill']);
  assert.strictEqual(lib.list()[0].name, 'My fox: v2?'); assert.strictEqual(lib.find('my fox: v2?'), 'dtest1');
  lib.rename('dtest1', 'Renamed'); assert.strictEqual(lib.load('dtest1').doc.name, 'Renamed');
  const pic = path.join(dir, 'face.png'); fs.writeFileSync(pic, 'x'); const f1 = lib.addRef('dtest1', pic), f2 = lib.addRef('dtest1', pic); assert.notStrictEqual(f1, f2); assert(fs.existsSync(lib.refPath('dtest1', f2)));
  assert.throws(() => lib.refPath('dtest1', '../easel.json'));
});
test('characters: save, update, read', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easel-ch-')); const lib = new Library(dir);
  const png = 'data:image/png;base64,' + Buffer.from('89504e47', 'hex').toString('base64');
  const a = lib.saveCharacter({ name: 'Fibi', description: 'round head', palette: ['#f28a3a fur'], sheet: png });
  const b = lib.saveCharacter({ name: 'fibi', description: 'round head, big eyes' });
  assert.strictEqual(a.id, b.id); assert.strictEqual(lib.characters().length, 1); assert.strictEqual(lib.character('FIBI').description, 'round head, big eyes'); assert(lib.character('Fibi').sheet);
  assert.strictEqual(lib.list().length, 0, 'characters are not drawings');
});
test('MCP server over stdio forwards calls to the app’s bridge', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easel-br-')); const token = 't0ken'; const seen = [];
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    if (req.headers.authorization !== 'Bearer ' + token) { res.writeHead(401); return res.end('{}'); }
    const m = JSON.parse(b); seen.push([req.url, m.name, m.client]); res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(req.url === '/call' ? { content: [{ type: 'text', text: JSON.stringify({ echo: m.name, args: m.args }) }] } : { ok: true }));
  }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const bridge = path.join(dir, 'bridge.json'); fs.writeFileSync(bridge, JSON.stringify({ port: srv.address().port, token, pid: process.pid }));
  const mc = client({ EASEL_BRIDGE: bridge });
  try {
    const init = await mc.init(); assert.strictEqual(init.serverInfo.name, 'easel'); assert(init.instructions.includes('Easel'));
    const list = await mc.rpc('tools/list'); assert.strictEqual(list.result.tools.length, TOOLS.length);
    const r = await mc.call('draw_strokes', { strokes: [{ points: [[0, 0], [10, 10]] }] }); assert.strictEqual(jsonOf(r).echo, 'draw_strokes');
    assert.deepStrictEqual(seen.find((s) => s[0] === '/call').slice(1), ['draw_strokes', 'Claude Code']);
    const bad = await mc.rpc('tools/call', { name: 'nope', arguments: {} }); assert(bad.error && /Unknown tool/.test(bad.error.message));
    fs.writeFileSync(bridge, JSON.stringify({ port: srv.address().port, token: 'wrong', pid: process.pid }));
    const denied = await mc.call('look', {}); assert(denied.isError && /Couldn’t reach Easel|refused/.test(textOf(denied)));
  } finally { mc.close(); srv.close(); }
});
test('the window loads every script it lists, and the face model is bundled', () => {
  const html = fs.readFileSync(path.join(ROOT, 'src/renderer/index.html'), 'utf8');
  for (const m of html.matchAll(/src="([^"]+\.js)"/g)) assert(fs.existsSync(path.join(ROOT, 'src/renderer', m[1])), m[1]);
  for (const f of ['vision_bundle.mjs', 'vision_wasm_internal.js', 'vision_wasm_internal.wasm', 'face_landmarker.task']) assert(fs.statSync(path.join(ROOT, 'src/vendor/mediapipe', f)).size > 100000, f);
});
test('build config: plugin files unpacked, icon present, version set', () => {
  const pkg = require('../package.json');
  assert(/^\d+\.\d+\.\d+$/.test(pkg.version)); assert(pkg.build.files.includes('mcp/**/*')); assert(pkg.build.asarUnpack.includes('mcp/**/*'));
  assert.strictEqual(pkg.build.appId, 'com.bilal.easel'); assert(fs.statSync(path.join(ROOT, 'build/icon.png')).size > 50000);
  const mcp = fs.readFileSync(path.join(ROOT, 'mcp/easel-mcp.js'), 'utf8'); assert(!/require\('(?!fs|os|path|http|child_process|\.\/tools)/.test(mcp), 'the MCP server has no dependencies');
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) { try { await fn(); console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n      ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n      ')); } }
  console.log(`\n${tests.length - failed} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();
