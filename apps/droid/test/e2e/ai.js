// End-to-end: the REAL MCP server (mcp/droid-mcp.js, the program Claude and Codex launch) drives a REAL emulator
// through Droid's bridge, then the in-app AI tab runs against a stand-in Anthropic server.
//   DROID_USER_DATA=/tmp/x DROID_SDK=/path/to/sdk DROID_IMAGE="system-images;android-28;default;x86" \
//   DROID_ANTHROPIC_BASE=http://127.0.0.1:<port> (set by this file) DROID_E2E=test/e2e/ai.js electron .
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const OUT = process.env.SHOTS || '/tmp/droid-ai';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + String(extra).slice(0, 200) : ''}`); };

module.exports = async (D) => {
  const { app } = require('electron');
  fs.mkdirSync(OUT, { recursive: true });
  const js = (win, code) => win.webContents.executeJavaScript(code, true);
  const shot = async (win, name) => { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); };
  while (!D.mainWin || D.mainWin.webContents.isLoading()) await sleep(200);
  await sleep(1000);
  const W = D.mainWin;

  // a device to drive
  const imgPath = process.env.DROID_IMAGE; const [, plat, tag, abi] = imgPath.split(';');
  const dev = D.store.all().find((d) => d.name === 'AI test') || D.store.create({ style: 'pixel', finish: 'bay', name: 'AI test', image: { path: imgPath, api: plat.replace('android-', ''), tag, tagName: 'Pure Android', abi, name: 'Android 9' }, screen: { w: 540, h: 1200, dpi: 240 }, ramMB: 2048, cores: 2, storageGB: 4, options: { gpu: 'swiftshader_indirect' } });
  await js(W, 'refreshDevices()');

  // the real MCP server over stdio, as Claude Code would start it
  const bridge = D.connectors.bridgeFile();
  for (let i = 0; i < 40 && !fs.existsSync(bridge); i++) await sleep(250);
  const mcp = spawn(process.execPath, [path.join(__dirname, '..', '..', 'mcp', 'droid-mcp.js')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DROID_BRIDGE: bridge } });
  let buf = ''; const waiting = new Map(); let nextId = 1;
  mcp.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); const w = waiting.get(m.id); if (w) { waiting.delete(m.id); w(m); } } catch {} } });
  const rpc = (method, params) => new Promise((res) => { const id = nextId++; waiting.set(id, res); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const call = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); return r.result || { isError: true, content: [{ type: 'text', text: JSON.stringify(r.error) }] }; };
  const text = (r) => (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const img = (r) => (r.content || []).find((c) => c.type === 'image');
  const saveImg = (r, name) => { const i = img(r); if (i) fs.writeFileSync(path.join(OUT, name + '.jpg'), Buffer.from(i.data, 'base64')); };

  const init = await rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code' } });
  check('MCP server starts and names itself', init.result && init.result.serverInfo.name === 'droid');
  const list = await rpc('tools/list', {});
  check('MCP lists every tool', list.result.tools.length >= 29, list.result.tools.length);

  let r = await call('list_devices');
  check('list_devices sees the device and that root is possible', /AI test/.test(text(r)) && /"root": "yes"/.test(text(r)));
  const t0 = Date.now();
  r = await call('start_device', { device: 'AI test' });
  check('start_device boots Android and returns a screenshot', !r.isError && img(r), `${Math.round((Date.now() - t0) / 1000)} s · ${text(r)}`);
  saveImg(r, 'a01-started');
  if (r.isError) return finish();
  await sleep(4000);

  r = await call('screenshot');
  check('screenshot (no device given → the running one) reports scale', img(r) && /Screen 540×1200/.test(text(r)), text(r));
  // a slow emulator can show "isn't responding": deal with it the way an agent would
  const dismissAnr = async () => { const u = text(await call('ui_elements')); if (/isn't responding/.test(u)) { await call('tap', { text: 'Wait', look: false }); await sleep(2000); return true; } return false; };
  await dismissAnr();
  r = await call('open_app', { package: 'settings' });
  check('open_app finds Settings by part of its name', !r.isError && /com\.android\.settings/.test(text(r)), text(r).split('\n')[0]);
  await sleep(4000);
  if (await dismissAnr()) await call('open_app', { package: 'settings', look: false }), await sleep(4000);
  r = await call('ui_elements');
  check('ui_elements reads the Settings screen', /Display|Network/.test(text(r)), text(r).split('\n').slice(0, 4).join(' | '));
  r = await call('tap', { text: 'Display' });
  check('tap by text', !r.isError && /Tapped "Display"/.test(text(r)), text(r).split('\n')[0]);
  saveImg(r, 'a02-tapped-display');
  await sleep(3000);
  r = await call('ui_elements');
  check('the tap really opened the Display screen', /Brightness|Wallpaper|Sleep|Font size/i.test(text(r)), text(r).split('\n').slice(0, 5).join(' | '));
  const pill = await js(D.views.get(dev.id).win, "!document.querySelector('#aiPill').hidden && document.querySelector('#aiPill').textContent");
  check('the phone window shows who is driving it', /Claude/.test(pill || ''), pill);
  await shot(D.views.get(dev.id).win, 'a03-window-with-pill');
  r = await call('press_key', { key: 'back' });
  check('press_key back', !r.isError);
  r = await call('swipe', { direction: 'up' });
  check('swipe up', !r.isError && img(r));

  r = await call('install_app', { source: 'me.zhanghai.android.files' });
  check('install_app from F-Droid', !r.isError, text(r));
  r = await call('list_apps');
  check('list_apps shows it', /me\.zhanghai\.android\.files/.test(text(r)));
  r = await call('open_app', { package: 'me.zhanghai.android.files', look: false });
  await sleep(5000);
  r = await call('inspect_app', { package: 'me.zhanghai.android.files', copy_data: true });
  let rep = null; try { rep = JSON.parse(text(r)); } catch {}
  check('inspect_app summarises the APK, guesses the engine and copies files', rep && rep.engine && rep.apks.length && fs.existsSync(rep.copiedToComputer.apks[0]) && fs.existsSync(rep.copiedToComputer.report), rep ? `${rep.engine.engine}; ${rep.apks[0].contents.files} files; ${rep.copiedToComputer.folder}` : text(r).slice(0, 300));
  check('inspect_app reads private data with root', rep && rep.dataFolders.privateData && rep.dataFolders.privateData.exists !== undefined && Array.isArray(rep.dataFolders.privateData.contents), rep && JSON.stringify(rep.dataFolders.privateData).slice(0, 160));

  r = await call('list_files', { path: '/sdcard', depth: 2 });
  check('list_files', /Download\//.test(text(r)));
  r = await call('read_file', { path: '/system/build.prop' });
  check('read_file (text)', /ro\.build/.test(text(r)));
  r = await call('read_file', { path: '/system/bin/sh' });
  check('read_file (binary) describes it', /ELF native library/.test(text(r)), text(r).split('\n')[0]);
  r = await call('copy_from_device', { paths: ['/system/build.prop'] });
  let cp = null; try { cp = JSON.parse(text(r)); } catch {}
  check('copy_from_device lands in Downloads/Droid/<device>', cp && fs.existsSync(cp.copied[0].computer) && /Droid[\\/]AI test/.test(cp.folder), cp && cp.copied[0].computer);
  r = await call('shell', { command: 'getprop ro.build.version.release' });
  check('shell', text(r).trim() === '9', text(r));
  r = await call('shell', { command: 'id', root: true });
  check('shell as root', /uid=0/.test(text(r)), text(r));
  r = await call('logcat', { lines: 20 });
  check('logcat', text(r).split('\n').length > 5);
  r = await call('set_location', { city: 'Houston' });
  const g = await D.runner.session(dev.id).client.call('getGps', {});
  check('set_location moves the GPS', Math.abs(g.latitude - 29.7604) < 0.001, `${g.latitude}, ${g.longitude}`);
  r = await call('tap', { text: 'Nothing like this exists' });
  check('helpful error when nothing matches', r.isError && /ui_elements or screenshot/.test(text(r)));

  // in-app AI tab against a stand-in Anthropic server: it asks for list_devices, then a screenshot, then answers
  let step = 0; const seen = [];
  const fake = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = JSON.parse(b); seen.push(body);
    const reply = step === 0 ? { content: [{ type: 'text', text: 'Let me check the phone.' }, { type: 'tool_use', id: 't1', name: 'list_devices', input: {} }], stop_reason: 'tool_use' }
      : step === 1 ? { content: [{ type: 'tool_use', id: 't2', name: 'screenshot', input: { device: 'AI test', max_size: 512 } }], stop_reason: 'tool_use' }
        : { content: [{ type: 'text', text: 'The phone is on the home screen.' }], stop_reason: 'end_turn', usage: {} };
    step++; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(reply));
  }); });
  await new Promise((r2) => fake.listen(0, '127.0.0.1', r2));
  process.env.DROID_ANTHROPIC_BASE = `http://127.0.0.1:${fake.address().port}`;
  await js(W, "call('ai:key', 'anthropic', 'sk-test')");
  await js(W, "go('ai')");
  for (let i = 0; i < 40 && !(await js(W, "!!document.querySelector('#aiWho')")); i++) await sleep(250);
  await js(W, "document.querySelector('#aiWho').value='anthropic'; document.querySelector('#aiWho').dispatchEvent(new Event('change')); document.querySelector('#aiQ').value='What is on the phone?'; aiSend()");
  for (let i = 0; i < 60 && step < 3; i++) await sleep(500);
  await sleep(1500);
  const got = await js(W, "({ texts: [...document.querySelectorAll('.ai-msg.ai .bubble')].map(b=>b.textContent), tools: [...document.querySelectorAll('.ai-tool span')].map(s=>s.textContent), shots: document.querySelectorAll('.ai-shot img').length })");
  check('AI tab: the model’s tool calls run and it answers', got.texts.some((t) => /home screen/.test(t)) && got.tools.includes('Looked at the screen') && got.shots >= 1, JSON.stringify(got));
  const sentImg = seen[2] && JSON.stringify(seen[2].messages).includes('"type":"image"');
  check('AI tab: the screenshot is sent back to the model', sentImg);
  check('AI tab: the model gets Droid’s tools and guide', seen[0] && seen[0].tools.length >= 29 && /inspect_app/.test(JSON.stringify(seen[0].system)));
  await shot(W, 'a04-ai-tab');
  fake.close();

  r = await call('stop_device');
  check('stop_device', !r.isError, text(r));
  for (let i = 0; i < 120 && D.runner.session(dev.id); i++) await sleep(1000);
  return finish();

  async function finish() {
    try { mcp.kill(); } catch {}
    const failed = results.filter((x) => !x.ok);
    console.log(`\n${results.length - failed.length}/${results.length} passed`);
    await D.runner.stopAll().catch(() => {});
    app.exit(failed.length ? 1 : 0);
  }
};
