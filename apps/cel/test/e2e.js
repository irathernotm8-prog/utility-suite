// Cel e2e — runs inside the real app (CEL_E2E=test/e2e.js) against the stand-in fal.ai (test/fake-fal.js): every pipeline
// step through the same handler the plugin uses, the real window helpers (video frames, decoding), and screenshots of each
// view in dark and light. Started by test/e2e-run.js.
'use strict';
const fs = require('fs');
const path = require('path');
const OUT = process.env.CEL_E2E_OUT || path.join(__dirname, 'e2e-out');
let pass = 0, fail = 0;
const ok = (c, msg) => { if (c) { pass++; console.log('  ✓', msg); } else { fail++; console.log('  ✗', msg); } };
const txt = (r) => (r.content.find((c) => c.type === 'text') || {}).text || '';
const js = (r) => { try { return JSON.parse(txt(r)); } catch { return null; } };
const hasImg = (r) => r.content.some((c) => c.type === 'image' && c.data.length > 100);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async ({ win, handle, pipe }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const shot = async (name) => { await wait(700); const im = await win.webContents.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), im.toPNG()); };
  const run = (code) => win.webContents.executeJavaScript(code);
  win.setSize(1480, 940); await wait(800); await run(`call('settings:set', { theme: 'dark' }).then((s) => { S.settings = s; applyTheme(); })`);
  await shot('00-home-empty');

  console.log('Plugin tools');
  let r = await handle('cel_guide', {}); ok(/2D asset studio/.test(txt(r)), 'guide');
  r = await handle('open_project', { project: 'Mira', create: true }); ok(js(r) && js(r).opened === 'Mira', 'open_project creates');
  r = await handle('get_state', {}); ok(js(r).falConnected === true && js(r).project.name === 'Mira', 'get_state');
  r = await handle('list_models', { kind: 'image' }); ok(js(r).models.length >= 8 && /\$0.04 per images/.test(txt(r)), 'list_models with prices');
  r = await handle('list_models', { kind: 'image', search: 'anime' }); ok((js(r).search || []).some((m) => m.model === 'fal:fal-ai/some-anime-model'), 'list_models search');
  r = await handle('balance', {}); ok(js(r).fal.balance === 24.5, 'balance');

  console.log('Generate');
  r = await handle('generate_image', { prompt: 'fox knight, full body', background: 'transparent', aspect_ratio: '2:3', count: 2, name: 'Mira' }, 'Claude Code');
  if (r.isError) console.log('   →', txt(r));
  let g = js(r); ok(g && g.made && g.made.length === 2 && g.made.every((a) => a.transparent), 'two see-through pictures (native transparent)'); ok(hasImg(r), 'returns a picture');
  const mira = g.made[0].id;
  r = await handle('generate_image', { prompt: 'slime enemy', model: 'flux-2-pro', background: 'transparent', count: 2 }, 'Claude Code');
  g = js(r); ok(g && g.made.length === 2 && g.made.every((a) => a.transparent), 'FLUX (no native see-through, no num_images): two calls, keyed out');
  r = await handle('generate_image', { prompt: 'castle', model: 'fal:fal-ai/some-anime-model', aspect_ratio: '16:9' }, 'Claude Code');
  ok(js(r) && js(r).made && js(r).made.length === 1, 'any fal endpoint by id');
  r = await handle('generate_image', { prompt: 'same fox, waving', references: [mira], background: 'white' }, 'Claude Code');
  g = js(r); ok(g && g.made && g.made.length === 1, 'with a reference (edit endpoint)'); const white = g.made[0].id;

  { const I = require('../src/core/img'); const png = require('../src/core/png'); const f = path.join(process.env.CEL_USER_DATA, 'drawn.png'); fs.writeFileSync(f, png.encode(I.create(300, 200, [250, 240, 200, 255]))); r = await handle('import_files', { paths: [f] }); ok(js(r).imported.length === 1, 'import a picture'); }
  console.log('Background');
  r = await handle('remove_background', { assets: [white], method: 'key' }); ok(js(r).made[0].transparent, 'key cut-out');
  r = await handle('remove_background', { assets: [white], method: 'cloud' }); ok(js(r).made && js(r).made.length === 1, 'BiRefNet (cloud)');

  if (process.env.CEL_E2E_AI) { // the on-device cut-out with the real model (copied in by e2e-run.js)
    console.log('On-device cut-out');
    const I = require('../src/core/img'); const png = require('../src/core/png'); const { figure } = require('./fake-fal');
    const im = I.create(768, 768); for (let y = 0; y < 768; y++) for (let x = 0; x < 768; x++) { const p = (y * 768 + x) * 4; const n = (Math.sin(x * 0.07) + Math.cos(y * 0.05) + Math.sin((x + y) * 0.13)) * 30; im.data[p] = 90 + x / 8 + n; im.data[p + 1] = 140 + n; im.data[p + 2] = 200 - y / 8 + n; im.data[p + 3] = 255; }
    figure(im, 384, 700, 560, [210, 60, 70]); const f = path.join(process.env.CEL_USER_DATA, 'busy.png'); fs.writeFileSync(f, png.encode(im));
    r = await handle('import_files', { paths: [f] }); const busy = js(r).imported[0].id; const t0 = Date.now();
    r = await handle('remove_background', { assets: [busy], method: 'auto' }); const cut = js(r).made && js(r).made[0];
    ok(cut && cut.transparent, `auto picks the AI for a busy background (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    if (cut) { const c = pipe.readImage(pipe.project(), cut.id); const b = I.bbox(c, 128); ok(b && b.y > 80 && b.y < 200 && b.h > 450 && b.w < 300, `the figure is kept and the background gone (box ${b && [b.x, b.y, b.w, b.h]})`); fs.writeFileSync(path.join(OUT, 'ai-cutout.png'), png.encode(c)); }
  }

  console.log('Character sheet');
  r = await handle('character_sheet', { asset: mira, kind: 'turnaround' }); g = js(r); ok(g && g.views && g.views.length === 4, `turnaround cut into 4 views (${g && g.views && g.views.length})`); ok(hasImg(r), 'returns the sheet');
  r = await handle('character_sheet', { asset: mira, kind: 'expressions', views: ['happy', 'sad', 'angry', 'surprised'] }); g = js(r); ok(g && g.views && g.views.length === 4, `expressions grid cut into 4 (${g && g.views && g.views.length})`);
  r = await handle('character_sheet', { asset: mira, kind: 'turnaround', mode: 'each', views: ['front view', 'back view'] }); g = js(r); ok(g && g.views && g.views.length === 2 && g.sheet, 'one picture per view, packed into a sheet');
  ok(g && g.views.every((v) => pipe.project().data.assets.some((a) => a.id === v.id)), 'every view is still in the project (no lost saves)');

  console.log('Animate');
  r = await handle('animate', { asset: mira, motion: 'walk', engine: 'strip', frames: 6 }); g = js(r); ok(g && g.animation && g.animation.frames === 6, `strip → 6 frames (${g && g.animation && g.animation.frames})`);
  const stripAnim = g.animation.id;
  r = await handle('animate', { asset: mira, motion: 'idle', engine: 'video', model: 'kling-4', frames: 8 }); g = js(r); ok(g && g.animation && g.animation.frames === 8, `video → 8 frames (${g && g.animation && g.animation.frames})`); ok(g && g.clip, 'clip kept');
  if (g && g.animation) { const a = pipe.project().anim(g.animation.id); const f = pipe.frames(pipe.project(), a)[0]; let green = 0; for (let i = 0; i < f.data.length; i += 4) if (f.data[i + 3] > 200 && f.data[i + 1] > 200 && f.data[i] < 80) green++; ok(green < f.w * f.h * 0.01, `green screen keyed out of the video frames (${green} green px)`); }
  const vidAnim = g.animation.id;
  r = await handle('animate', { asset: mira, motion: 'walk', engine: 'video', model: 'hailuo-2.3-fast' }); g = js(r); ok(g && g.animation, 'video model without an end frame (loop found instead)'); ok((g.notes || []).some((n) => /end frame/.test(n)), 'says the loop may not close');

  console.log('Slice');
  const sheetPic = pipe.project().data.assets.find((a) => a.source && a.source.type === 'edit' && /turnaround/.test(a.name));
  r = await handle('split', { asset: sheetPic.id, preview: true }); ok(js(r).found === 4, `preview finds 4 (${js(r).found})`);
  r = await handle('split', { asset: sheetPic.id, method: 'grid', cols: 4, rows: 1 }); ok(js(r).animation && js(r).animation.frames === 4, 'grid → 4 frames');
  r = await handle('split', { asset: sheetPic.id, as: 'pictures' }); ok(js(r).made && js(r).made.length === 4, 'auto → 4 pictures');
  const clip = pipe.project().data.assets.find((a) => a.kind === 'video');
  r = await handle('split', { asset: clip.id, sample_fps: 12, find_loop: true, count: 6 }); ok(js(r).animation && js(r).animation.frames === 6, 'clip → 6 frames with the loop found');
  r = await handle('edit_animation', { animation: stripAnim, keep: [5, 4, 3, 2], fps: 8 }); ok(js(r).animation.frames === 4 && js(r).animation.fps === 8, 'edit_animation keeps and reorders');

  console.log('Export');
  r = await handle('export', { animation: vidAnim, formats: ['sheet', 'json', 'godot', 'gif', 'frames'] }); const files = js(r).files;
  ok(files.length === 5 && files.every((f) => fs.existsSync(f)), 'sheet, json, tres, gif, frames written');
  const json = JSON.parse(fs.readFileSync(files.find((f) => f.endsWith('.json')), 'utf8')); ok(Object.keys(json.frames).length === 8 && json.meta.size.w > 0, 'JSON lists 8 frames');
  ok(/SpriteFrames/.test(fs.readFileSync(files.find((f) => f.endsWith('.tres')), 'utf8')), 'Godot .tres');
  ok(fs.readFileSync(files.find((f) => f.endsWith('.gif'))).toString('ascii', 0, 6) === 'GIF89a', 'GIF');
  r = await handle('view', { animation: vidAnim }); ok(hasImg(r), 'view animation');
  r = await handle('jobs', {}); ok(Array.isArray(js(r)), 'jobs');

  console.log('Spending limits');
  const s = require(path.join(process.env.CEL_USER_DATA, 'settings.json'));
  await run(`call('settings:set', { aiPerCall: 0.01 })`);
  r = await handle('generate_image', { prompt: 'expensive', count: 2 }, 'Claude Code'); ok(r.isError && /per call|more than/.test(txt(r)), 'plugin per-call limit blocks');
  r = await handle('generate_image', { prompt: 'by the user would pass' }, 'you'); ok(!r.isError, 'the user in the app is not limited per call');
  await run(`call('settings:set', { aiPerCall: 1 })`); void s;

  console.log('UI');
  await run(`reloadProject().then(() => setView('generate'))`); await shot('01-generate');
  await run(`setView('library')`); await shot('02-library');
  await run(`Library.show(${JSON.stringify(mira)})`); await shot('03-library-detail');
  const strip = pipe.project().data.assets.find((a) => /walk strip/.test(a.name));
  await run(`Viewer.open(${JSON.stringify(strip.id)}, pictures().map((a) => a.id))`); await wait(600); await shot('03b-viewer-wide');
  const fits = await run(`(() => { const r = document.querySelector('.vimg').getBoundingClientRect(), s = document.querySelector('.vstage').getBoundingClientRect(); return r.left >= s.left - 1 && r.right <= s.right + 1 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1 && r.width > s.width * 0.6; })()`); ok(fits, 'the viewer shows the whole wide picture');
  await run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))`); await wait(300); const moved = await run(`document.querySelector('#vName').value`); ok(moved && moved !== strip.name, 'arrow key goes to the next picture');
  await run(`Viewer.close(); setView('generate'); document.querySelector('#gAspC').click()`); await wait(400); await shot('03c-composer-shape');
  await run(`document.querySelector('.pop').close(); setView('library'); document.querySelector('#lF [data-seg="src"] [data-v="imp"]').click()`); await wait(300);
  const imp = await run(`document.querySelectorAll('#lGal .jt[data-id]').length`); const want = pipe.project().data.assets.filter((a) => a.source && a.source.type === 'import').length; ok(imp === want && want > 0, `Imported filter shows only imported pictures (${imp} of ${want})`); await shot('02b-library-imported');
  await run(`document.querySelector('#lF [data-seg="src"] [data-v="all"]').click()`);
  const rows = await run(`(() => { const r = [...document.querySelectorAll('#lGal .jrow')].slice(0, 3); return r.every((row) => { const t = [...row.children]; const h = t.map((x) => x.offsetHeight); return Math.max(...h) - Math.min(...h) <= 1; }); })()`); ok(rows, 'justified rows: tiles in a row share a height');
  await run(`setView('sheets')`); await shot('04-characters');
  await run(`Animate.show(${JSON.stringify(vidAnim)})`); await shot('05-animate');
  await run(`Slicer.show(${JSON.stringify(sheetPic.id)})`); await wait(800); await shot('06-slicer');
  const boxes = await run(`document.querySelectorAll('#zStage .box').length`); ok(boxes === 4, `slicer preview draws 4 boxes (${boxes})`);
  await run(`Slicer.show(${JSON.stringify(clip.id)})`); await shot('07-slicer-clip');
  await run(`setView('claude')`); await shot('08-claude');
  await run(`setView('generate'); document.querySelector('#gModelC').click(); 1`); await wait(500); await shot('09-model-picker');
  await run(`[...document.querySelectorAll('.model-row')].find((b) => b.dataset.id === 'gpt-image-2.6').click()`); await wait(400);
  let picked = await run(`document.querySelector('#gModelC').textContent.trim().replace(/^\\w\\w/, '')`); ok(picked === 'GPT Image 2.6', `clicking a model picks it (${picked})`);
  await run(`document.querySelector('#gModelC').click()`); await wait(400); await run(`[...document.querySelectorAll('.model-row')].find((b) => b.dataset.id === 'nano-banana-3').click()`); await wait(300);
  picked = await run(`document.querySelector('#gModelC').textContent.trim().replace(/^\\w\\w/, '')`); ok(picked === 'Nano Banana 3', 'and back again');
  const got = await run(`(async () => { const p = pickAssets({ title: 'x' }); await new Promise((r) => setTimeout(r, 300)); document.querySelector('.sheet .tile').click(); const r = await p; return r && r.length; })()`); ok(got === 1, 'clicking a picture in the picker picks it');
  await run(`Settings.open('fal')`); await shot('10-settings-fal');
  await run(`document.querySelector('.sheet-bg').remove(); Settings.open('spend')`); await shot('11-settings-spend');
  await run(`document.querySelector('.sheet-bg').remove(); Settings.open('models')`); await shot('12-settings-models');
  await run(`document.querySelector('.sheet-bg').remove(); Player.exportSheet(animById(${JSON.stringify(vidAnim)}))`); await shot('13-export');
  await run(`document.querySelector('.sheet-bg').remove(); call('settings:set', { theme: 'light' }).then((s) => { S.settings = s; applyTheme(); setView('generate'); })`); await shot('14-generate-light');
  await run(`Animate.show(${JSON.stringify(vidAnim)})`); await shot('15-animate-light');
  await run(`setView('home')`); await shot('16-home-light');
  await run(`call('settings:set', { theme: 'dark' }).then((s) => { S.settings = s; applyTheme(); })`);
  // generate from the UI: type a prompt, press Generate
  await run(`Home.openProject(${JSON.stringify(pipe.project().id)}, 'generate')`); await wait(500);
  const before = pipe.project().data.assets.length;
  await run(`(() => { const t = document.querySelector('#gPrompt'); t.value = 'a tiny dragon'; t.dispatchEvent(new Event('input')); document.querySelector('#gGo').click(); })()`);
  for (let i = 0; i < 40 && pipe.project().data.assets.length === before; i++) await wait(250);
  ok(pipe.project().data.assets.length === before + 1, 'Generate button makes a picture');
  await wait(600); await shot('17-generate-after');
  const errs = await run(`window.__errors || []`); ok(!errs.length, 'no window errors ' + JSON.stringify(errs).slice(0, 300));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exitCode = 1;
};
