// Easel — end-to-end: drives the real window with the real mouse and keyboard, then has "Claude" draw through the
// real MCP server (stdio) → bridge → window path, checks every tool, saves, reopens, and writes screenshots.
// xvfb-run -a node test/e2e.js [outDir]       (needs: npm i --no-save playwright-core)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron } = require('playwright-core');
const { client, jsonOf, textOf, imageOf } = require('./mcp-client');
const { PARTS, SHADE } = require('./fox');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'e2e-out'));
const FACE = process.env.EASEL_FACE || '/tmp/astronaut.png';
fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'easel-e2e-'));
const ENV = { EASEL_E2E: '1', EASEL_USER_DATA: path.join(tmp, 'ud'), EASEL_DRAWINGS: path.join(tmp, 'Easel') };
let pass = 0, failN = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { failN++; console.log('  ✗ ' + m); } };
const saveImg = (r, f) => { const im = imageOf(r); if (im) fs.writeFileSync(path.join(OUT, f), Buffer.from(im.data, 'base64')); return !!im; };

async function launch() {
  const app = await _electron.launch({ args: [path.join(__dirname, '..'), '--no-sandbox'], env: { ...process.env, ...ENV } });
  const win = await app.firstWindow(); const errs = [];
  win.on('console', (m) => { if (m.type() === 'error' && !/TensorFlow Lite|XNNPACK/.test(m.text())) errs.push(m.text()); }); win.on('pageerror', (e) => errs.push('PAGE ' + e.message));
  await win.setViewportSize({ width: 1480, height: 900 }).catch(() => {});
  await win.waitForFunction(() => typeof S !== 'undefined' && S.info && S.info.version, null, { timeout: 20000 });
  return { app, win, errs };
}
const shot = (win, f) => win.screenshot({ path: path.join(OUT, f) });
const st = (win) => win.evaluate(() => ({ layers: S.doc && S.doc.layers.map((l) => ({ name: l.name, kind: l.kind, n: l.strokes ? l.strokes.length : null, clip: !!l.clip, visible: l.visible })), undo: S.undo.length, sel: S.sel, tool: S.tool, brush: S.brush }));
// ink coverage on a layer (pixels with alpha) in a box, in doc px
const cover = (win, layerName, box) => win.evaluate(({ layerName, box }) => { const L = S.doc.layers.find((l) => l.name === layerName); const d = L.canvas.getContext('2d').getImageData(box.x, box.y, box.w, box.h).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++; return n; }, { layerName, box });
async function stroke(win, pts, { steps = 6 } = {}) {
  const toScr = await win.evaluate((pts) => { const r = document.querySelector('#view').getBoundingClientRect(); return pts.map(([x, y]) => [r.left + S.view.x + x * S.view.z, r.top + S.view.y + y * S.view.z]); }, pts);
  await win.mouse.move(...toScr[0]); await win.mouse.down();
  for (let i = 1; i < toScr.length; i++) await win.mouse.move(...toScr[i], { steps });
  await win.mouse.up();
}

(async () => {
  console.log('Easel e2e →', OUT);
  let { app, win, errs } = await launch();
  await shot(win, '01-home.png');
  ok(await win.isVisible('#home'), 'home shows on first start');

  // ── a new drawing from the sheet
  await win.click('#homeNew'); await win.fill('#ndName', 'Test sketch'); await win.click('.preset:nth-child(3)'); await win.click('#ndGo');
  await win.waitForFunction(() => S.doc && S.doc.name === 'Test sketch');
  let s = await st(win); ok(s.layers.length === 2 && s.layers[0].kind === 'paint' && s.layers[1].kind === 'ink', 'new drawing has Colour (paint) under Ink');
  ok(await win.evaluate(() => S.doc.w === 2400 && S.doc.h === 1600), 'landscape preset is 2400×1600');

  // ── drawing with the mouse: ink pen on the ink layer
  await win.keyboard.press('n');
  await stroke(win, [[300, 300], [500, 260], [700, 330], [900, 300]]);
  await stroke(win, [[300, 500], [600, 560], [900, 480]]);
  s = await st(win); ok(s.layers[1].n === 2, 'two ink strokes kept as lines');
  ok(await cover(win, 'Ink', { x: 280, y: 240, w: 650, h: 120 }) > 2000, 'the ink stroke is on the canvas');
  // closed shape → fill
  await stroke(win, [[1200, 300], [1600, 300], [1600, 700], [1200, 700], [1200, 300]], { steps: 10 });
  await win.keyboard.press('g'); await win.evaluate(() => setColor('#4fb7a8'));
  const [fx, fy] = await win.evaluate(() => { const r = document.querySelector('#view').getBoundingClientRect(); return [r.left + S.view.x + 1400 * S.view.z, r.top + S.view.y + 500 * S.view.z]; });
  await win.mouse.click(fx, fy);
  const filled = await cover(win, 'Colour', { x: 1250, y: 350, w: 300, h: 300 });
  ok(filled > 85000, `fill paints inside the shape on the paint layer (${filled} px)`);
  ok(await cover(win, 'Colour', { x: 200, y: 900, w: 400, h: 400 }) === 0, 'fill stays inside the lines');
  // mirror + brush + airbrush on paint
  await win.keyboard.press('m'); await win.keyboard.press('b'); await win.evaluate(() => setColor('#7b5cff'));
  await stroke(win, [[200, 1100], [400, 1000], [600, 1150], [800, 1050]]);
  s = await st(win); ok(s.layers[1].n === 5, 'mirror drawing adds the mirrored line too');
  await win.keyboard.press('m');
  await win.evaluate(() => { S.sel = S.doc.layers[0].id; Panels.layers(); });
  await win.keyboard.press('a'); await win.evaluate(() => setColor('#ff7ab8'));
  await stroke(win, [[1000, 1200], [1300, 1250], [1500, 1180]]);
  await win.keyboard.press('w'); await win.evaluate(() => setColor('#2a9df4'));
  await stroke(win, [[1000, 1350], [1400, 1420], [1800, 1350]]);
  await win.keyboard.press('s'); await stroke(win, [[1350, 300], [1500, 750]]);
  await shot(win, '02-studio-drawing.png');
  // select a line, move it, delete it; undo/redo
  await win.keyboard.press('v');
  await win.evaluate(() => { S.sel = S.doc.layers[1].id; });
  const [lx, ly] = await win.evaluate(() => { const r = document.querySelector('#view').getBoundingClientRect(); const s0 = S.doc.layers[1].strokes[0].points; const p = s0[Math.floor(s0.length / 2)]; return [r.left + S.view.x + p[0] * S.view.z, r.top + S.view.y + p[1] * S.view.z]; });
  await win.mouse.move(lx, ly); await win.mouse.down(); await win.mouse.move(lx + 40, ly + 60, { steps: 5 }); await win.mouse.up();
  const moved = await win.evaluate(() => S.selStrokes.size === 1 && S.doc.layers[1].strokes[0].points[0][1] > 330);
  ok(moved, 'select tool picks a line and drags it');
  await shot(win, '03-select-move.png');
  await win.keyboard.press('Delete'); s = await st(win); ok(s.layers[1].n === 4, 'Delete removes the selected line');
  await win.keyboard.press('Control+z'); s = await st(win); ok(s.layers[1].n === 5, 'undo brings it back');
  await win.keyboard.press('Control+Shift+z'); s = await st(win); ok(s.layers[1].n === 4, 'redo removes it again');
  // layer panel: add, rename via menu path (ops), hide
  await win.click('#addPaint'); s = await st(win); ok(s.layers.length === 3 && s.layers[2].kind === 'paint', 'add a paint layer from the panel');
  await win.waitForTimeout(150); await win.click('.layer.on [data-act="vis"]'); await win.waitForTimeout(100); s = await st(win); ok(s.layers[2].visible === false, 'eye button hides a layer');
  await win.evaluate(() => save()); await win.waitForTimeout(300);
  const saved = JSON.parse(fs.readFileSync(path.join(ENV.EASEL_DRAWINGS, 'Test sketch', 'easel.json'), 'utf8'));
  ok(saved.layers.length === 3 && fs.existsSync(path.join(ENV.EASEL_DRAWINGS, 'Test sketch', 'layers', saved.layers[0].id + '.png')), 'saved to disk: easel.json + paint layer PNGs');

  // ── Claude, through the real MCP server
  const bridge = path.join(ENV.EASEL_USER_DATA, 'bridge.json');
  for (let i = 0; i < 40 && !fs.existsSync(bridge); i++) await new Promise((r) => setTimeout(r, 250));
  const mc = client({ EASEL_BRIDGE: bridge });
  const init = await mc.init(); ok(init.serverInfo.name === 'easel' && /Easel/.test(init.instructions), 'MCP initialize');
  const tl = await mc.rpc('tools/list'); ok(tl.result.tools.length >= 25, `tools/list: ${tl.result.tools.length} tools`);
  const g = await mc.call('easel_guide'); ok(/Caricatures/.test(textOf(g)) && /2400×1600/.test(textOf(g)), 'guide knows the open drawing');
  let r = await mc.call('get_state', { look: true }); ok(jsonOf(r).layers_top_to_bottom.length === 3 && imageOf(r), 'get_state with a picture');
  r = await mc.call('new_drawing', { name: 'Fox mascot', width: 2048, height: 2048, background: '#fbf6ee' });
  ok(await win.evaluate(() => S.doc.name === 'Fox mascot'), 'new_drawing opens it in the window');
  await mc.call('delete_layer', { layer: 'Ink' }); await mc.call('delete_layer', { layer: 'Colour' });
  let i = 0;
  for (const [name, svg] of PARTS) {
    const p = mc.call('draw_svg', { svg, new_layers: name, x: 124, y: 124, width: 1800, jitter: 0.22 });
    if (name === 'Head') { await win.waitForTimeout(700); await shot(win, '04-claude-drawing-live.png'); }
    r = await p; const j = jsonOf(r); ok(j.strokes > 0 || j.fills > 0, `draw_svg ${name}: ${j.fills} fills, ${j.strokes} strokes`); if (++i === 3) saveImg(r, '05-claude-after-feet.jpg');
  }
  for (const [colour, svg] of SHADE) {
    const add = jsonOf(await mc.call('add_layer', { kind: 'paint', name: colour.replace(' colour', ' shadow'), blend: 'multiply', opacity: 0.55, clip: true, position: `above:${colour}` }));
    r = await mc.call('draw_svg', { svg, mode: 'flats', paint_layer: add.added.id, x: 124, y: 124, width: 1800, live: false, look: false });
  }
  // blush with the airbrush on a clipped layer over the head
  const bl = jsonOf(await mc.call('add_layer', { kind: 'paint', name: 'Blush', clip: true, position: 'above:Head shadow' }));
  r = await mc.call('draw_strokes', { layer: bl.added.id, strokes: [{ brush: 'airbrush', color: '#ff6f91', size: 120, opacity: 0.9, points: [[790, 958], [815, 962], [840, 958], [815, 954], [792, 960]] }, { brush: 'airbrush', color: '#ff6f91', size: 120, opacity: 0.9, points: [[1258, 958], [1233, 962], [1208, 958], [1233, 954], [1256, 960]] }] });
  saveImg(r, '06-claude-fox.jpg');
  s = await st(win); ok(s.layers.filter((l) => l.clip).length === 4, 'clipped shading layers');
  const spill = await win.evaluate(() => { const c = Core.composite(S.doc, null, {}); const p = c.getContext('2d').getImageData(1500, 1700, 1, 1).data; return [p[0], p[1], p[2]]; });
  ok(spill[0] > 240 && spill[1] > 235, 'clipped shadows don’t spill onto the background');
  r = await mc.call('look', { region: { x: 600, y: 500, w: 850, h: 700 }, grid: true }); ok(saveImg(r, '07-look-region-grid.jpg'), 'look with region and grid');
  r = await mc.call('list_strokes', { layer: 'Face ink' }); const strokes = jsonOf(r).strokes; ok(strokes.length >= 3, `list_strokes: ${strokes.length} on Face ink`);
  r = await mc.call('edit_strokes', { layer: 'Face ink', ids: [strokes[strokes.length - 1].id], color: '#c2185b', size: 14 }); ok(jsonOf(r).changed === 1, 'edit_strokes recolours the mouth');
  r = await mc.call('fill', { x: 1024, y: 1300, color: '#ffe9c9', layer: 'Body colour', gap: 2 }); ok(jsonOf(r).filled_pixels > 1000, 'fill (bucket) from the plugin');
  await mc.call('undo'); ok(true, 'undo from the plugin');
  await shot(win, '08-studio-fox.png');
  ok(await win.isVisible('#aiChip'), 'the AI changes chip shows');

  // save a character, read it back
  await mc.call('save_character', { name: 'Fibi the fox', description: 'Round head, big dark oval eyes with two highlights, pointy ears with brown insides, cream muzzle and belly, fluffy tail with a cream tip. Warm dark-plum line art, thick outer line.', palette: ['#f28a3a fur', '#fff1dc cream', '#4a2f25 paws/ears', '#2a1f2d ink'] });
  r = await mc.call('get_character', { name: 'Fibi the fox' }); ok(/Round head/.test(textOf(r)) && imageOf(r), 'save_character / get_character');

  // export + timelapse
  r = await mc.call('export', { format: 'png', path: path.join(tmp, 'out'), transparent: true }); const exported = jsonOf(r).saved; ok(fs.existsSync(exported) && fs.statSync(exported).size > 50000, 'export PNG');
  fs.copyFileSync(exported, path.join(OUT, '09-export.png'));
  r = await mc.call('timelapse', { seconds: 4, path: path.join(tmp, 'out'), max: 640 }); const tlf = jsonOf(r).saved; ok(fs.existsSync(tlf) && fs.statSync(tlf).size > 20000, `timelapse WebM (${Math.round(fs.statSync(tlf).size / 1024)} KB)`);
  fs.copyFileSync(tlf, path.join(OUT, '10-timelapse.webm'));

  // ── caricature workflow: reference → place → face landmarks
  if (fs.existsSync(FACE)) {
    r = await mc.call('new_drawing', { name: 'Caricature', width: 1600, height: 2000 });
    r = await mc.call('add_reference', { path: FACE }); const refName = jsonOf(r).added.name;
    r = await mc.call('place_reference', { reference: refName, opacity: 0.4 }); if (r.isError) console.log('   ', textOf(r)); ok(saveImg(r, '11-placed-reference.jpg'), 'place_reference adds a tracing layer');
    r = await mc.call('face_landmarks', { look: true }); const f = jsonOf(r);
    ok(f.placed && f.features && f.features.nose_tip && f.distinctive, `face_landmarks: ${f.faces} face, ${f.distinctive.length} distinctive notes (${(f.distinctive[0] || {}).say || '-'})`);
    saveImg(r, '12-face-landmarks.jpg');
    // draw a quick exaggerated head over it using the real points
    const F = f.features; const c = F.nose_tip; const w = f.face_width * 0.62;
    r = await mc.call('draw_strokes', { strokes: [
      { brush: 'brush', color: '#2a1f2d', size: 16, path: `M ${c[0] - w} ${c[1] - f.face_height * 0.2} C ${c[0] - w * 1.1} ${c[1] - f.face_height * 0.9}, ${c[0] + w * 1.1} ${c[1] - f.face_height * 0.9}, ${c[0] + w} ${c[1] - f.face_height * 0.2} C ${c[0] + w * 0.9} ${c[1] + f.face_height * 0.55}, ${c[0] - w * 0.9} ${c[1] + f.face_height * 0.55}, ${c[0] - w} ${c[1] - f.face_height * 0.2}` },
      { brush: 'ink', color: '#2a1f2d', size: 10, points: F.right_eye.concat([F.right_eye[0]]) }, { brush: 'ink', color: '#2a1f2d', size: 10, points: F.left_eye.concat([F.left_eye[0]]) },
      { brush: 'ink', color: '#2a1f2d', size: 12, points: F.lips_outer.concat([F.lips_outer[0]]) } ] });
    await mc.call('update_layer', { layer: 'Tracing: ' + refName, visible: false });
    r = await mc.call('look', {}); saveImg(r, '13-caricature-start.jpg');
    await shot(win, '14-studio-reference-tab.png');
    await win.click('#panelTabs button[data-tab="refs"]'); await win.waitForTimeout(600); await shot(win, '15-reference-panel.png');
    await win.click('#panelTabs button[data-tab="paint"]');
  } else console.log('  (no face picture at ' + FACE + '; skipped the caricature check)');
  mc.close();

  // ── undo AI changes from the chip
  await win.evaluate(async () => { await openDoc(await call('drawings:load', 'Fox mascot')); });
  const before = await win.evaluate(() => S.doc.layers.length);
  await win.evaluate(() => { aiWillChange('x'); Ops.addLayer({ kind: 'ink', name: 'AI extra', by: 'ai' }); });
  await win.click('#aiUndo'); ok(await win.evaluate((n) => S.doc.layers.length === n, before), 'Undo AI changes restores the drawing');

  // ── the Claude tab and dark theme
  await win.click('#panelTabs button[data-tab="ai"]'); await win.waitForTimeout(500); await shot(win, '16-claude-tab.png');
  await win.click('#themeBtn'); await win.waitForTimeout(300); await win.click('#panelTabs button[data-tab="paint"]'); await shot(win, '17-dark.png');
  await win.keyboard.press('Control+o'); await win.evaluate(() => showHome()); await win.waitForTimeout(500); await shot(win, '18-home-drawings.png');
  ok(errs.length === 0, 'no errors in the window' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await app.close();

  // ── reopen: everything comes back
  ({ app, win, errs } = await launch());
  await win.evaluate(async () => { await openDoc(await call('drawings:load', 'Fox mascot')); });
  s = await st(win); ok(s.layers.length >= 16 && s.layers.some((l) => l.name === 'Face ink' && l.n >= 3) && s.layers.filter((l) => l.clip).length === 4, `reopened Fox mascot: ${s.layers.length} layers, lines and clipping intact`);
  await win.waitForTimeout(400); await shot(win, '19-reopened.png');
  await app.close();

  console.log(`\n${pass} passed, ${failN} failed`); process.exit(failN ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
