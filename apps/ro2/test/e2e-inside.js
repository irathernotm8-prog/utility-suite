// RO2 0.5 end-to-end: editing inside an HTML layer with the real mouse and keyboard (move, resize, retype, restyle,
// hide, undo), an AI rewriting the code while keeping those edits (over the real MCP server), "Undo AI changes",
// the user's pictures in HTML, gradients and shadows in Make editable, sharp zoom, Play here, the assistant knowing
// the selection, page thumbnails, and no Templates. Run: E2E=test/e2e-inside.js E2E_OUT=test/e2e-inside-out bash test/e2e.sh
'use strict';
const fs = require('fs'); const path = require('path'); const http = require('http');
const { mcpClient } = require('./mcp-client.js');
const OUT = process.env.RO2_E2E_OUT || path.join(__dirname, 'e2e-inside-out');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PAGE = `<html data-duration="3"><style>
*{box-sizing:border-box}
.page{position:absolute;inset:0;background:linear-gradient(160deg,#101828,#1d3a8a);font-family:Inter;color:#fff;padding:90px}
h1{font:800 110px/1.02 Poppins;margin:0;letter-spacing:-0.02em;animation:rise 1s both}
.sub{font-size:40px;margin:30px 0 0;opacity:.85}
.btn{position:absolute;left:90px;bottom:120px;background:#46e6a2;color:#08110c;font:800 40px Inter;padding:26px 48px;border-radius:60px}
.card{position:absolute;right:90px;top:520px;width:360px;height:300px;border-radius:32px;background:linear-gradient(135deg,#ff5f6d,#ffc371);box-shadow:0 20px 50px rgba(0,0,0,.35)}
@keyframes rise{from{opacity:0;transform:translateY(60px)}}
</style><div class="page"><h1>Grow faster</h1><p class="sub">Fiber internet, now in your town</p><div class="card"></div><a class="btn">Check my address</a></div></html>`;

module.exports = async function drive({ win, app }) {
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const wc = win.webContents; let n = 0; const results = [];
  const log = (l) => { console.log(l); fs.appendFileSync(path.join(OUT, 'log.txt'), l + '\n'); };
  const check = (name, ok, extra = '') => { results.push({ name, ok: !!ok }); log(`${ok ? '  ✓' : '  ✗'} ${name}${extra ? ' · ' + extra : ''}`); };
  const errors = [];
  wc.on('console-message', (e) => { const level = e.level ?? e.params?.level; const msg = e.message ?? e.params?.message; if (level === 'error' || level === 3) errors.push(msg); });
  const js = (code) => wc.executeJavaScript(`(async () => { ${code} })()`);
  const shot = async (name) => { await sleep(350); const img = await wc.capturePage(); fs.writeFileSync(path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`), img.toPNG()); };
  const saveImg = (r, name) => { const im = (r.content || []).find((c) => c.type === 'image'); if (im) fs.writeFileSync(path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.jpg`), Buffer.from(im.data, 'base64')); return !!im; };
  const txt = (r) => (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  const E = 'window.__ro2.editor'; const IN = 'window.__ro2.inside';
  // real input
  const mouse = (type, x, y, extra = {}) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1, ...extra });
  async function drag(x0, y0, x1, y1, { steps = 12, free = true } = {}) { mouse('mouseMove', x0, y0); mouse('mouseDown', x0, y0); for (let i = 1; i <= steps; i++) { mouse('mouseMove', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, free ? { modifiers: ['alt'] } : {}); await sleep(16); } mouse('mouseUp', x1, y1); } // Alt: no snapping, exact numbers
  async function dbl(x, y) { mouse('mouseDown', x, y); mouse('mouseUp', x, y); mouse('mouseDown', x, y, { clickCount: 2 }); mouse('mouseUp', x, y, { clickCount: 2 }); }
  const key = (keyCode, modifiers = []) => { wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); };
  const typeText = async (s) => { for (const ch of s) { wc.sendInputEvent({ type: 'char', keyCode: ch }); await sleep(8); } };
  const idle = async () => { for (let i = 0; i < 100; i++) { await sleep(150); if (await js(`const S = ${IN}; return !S || (!S.busy && !S.page.classList.contains('loading'))`)) return; } };
  const boxOf = (match) => js(`const b = [...document.querySelectorAll('.ib')].find((x) => (x.title || '').includes(${JSON.stringify(match)})); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }`);
  const el = (match) => js(`const e = ${IN}.els.find((x) => (x.text || '').includes(${JSON.stringify(match)}) || (x.cls || '').includes(${JSON.stringify(match)})); return e && { x: e.x, y: e.y, w: e.w, h: e.h, id: e.id }`);
  let mcp; let srv;
  try {
    await sleep(2500);
    check('Home has no templates', await js(`return !document.querySelector('.tcard') && !document.querySelector('.templates-row')`));
    mcp = mcpClient(app);
    await mcp.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
    await mcp.call('new_design', { size: 'Instagram post', name: 'Inside test' });
    let r = await mcp.call('add_html', { html: PAGE, look: false }); const hid = (txt(r).match(/HTML layer (\w+)/) || [])[1];
    check('no Templates tab', await js(`return !document.querySelector('.rail-btn[data-id="templates"]')`));
    await js(`${E}.select(null)`);
    // ── double-click the layer: inside mode ──
    const cv = await js(`const r = document.querySelector('#canvasHost').getBoundingClientRect(); const v = ${E}.canvas.viewportTransform; return { x: r.left + v[4] + ${E}.W * v[0] / 2, y: r.top + v[5] + ${E}.H * v[3] / 2 }`);
    await dbl(cv.x, cv.y); await sleep(400); await idle();
    const nb = await js(`return document.querySelectorAll('.ib').length`);
    check('double-click opens the HTML layer for editing inside', await js(`return !!${IN}`) && nb >= 4, `${nb} parts`);
    await shot('inside');
    // ── drag the headline ──
    const h0 = await el('Grow faster'); const b0 = await boxOf('Grow faster'); const k = await js(`return ${IN}.k`);
    await drag(b0.x + b0.w / 2, b0.y + b0.h / 2, b0.x + b0.w / 2 + 60, b0.y + b0.h / 2 + 45); await sleep(200); await idle();
    const h1 = await el('Grow faster'); const e1 = await js(`return ${IN}.o.ro2Html.edits`);
    check('dragging moves the headline (and it stays a live HTML element)', h1 && Math.abs(h1.x - h0.x - 60 / k) < 3 && Math.abs(h1.y - h0.y - 45 / k) < 3 && h1.id && e1[h1.id] && e1[h1.id].dx, `Δ ${(h1.x - h0.x).toFixed(1)}, ${(h1.y - h0.y).toFixed(1)} (want ${(60 / k).toFixed(1)}, ${(45 / k).toFixed(1)})`);
    check('the edit is in the code: an id on the tag and the ro2-edits block', await js(`const h = ${IN}.o.ro2Html.html; return /<h1 data-ro2="e\\d+">Grow faster/.test(h) && /<style id="ro2-edits">[\\s\\S]*translate:/.test(h)`));
    await shot('moved-headline');
    // ── snapping: drag the button near the page centre without Alt ──
    const bt = await el('btn'); const bb = await boxOf('Check my address'); const W2 = 540;
    const want = (W2 - bt.w / 2 - bt.x + 4) * k; // 4 px short of centred
    await drag(bb.x + bb.w / 2, bb.y + bb.h / 2, bb.x + bb.w / 2 + want, bb.y + bb.h / 2, { free: false }); await sleep(200); await idle();
    const bt2 = await el('btn');
    check('parts snap to the page centre (and to each other)', bt2 && Math.abs(bt2.x + bt2.w / 2 - 540) < 0.8, bt2 && `centre at ${(bt2.x + bt2.w / 2).toFixed(2)}`);
    // ── resize the card from its corner ──
    const c0 = await el('card');
    // select the card by clicking it
    const cb = await boxOf('card'); mouse('mouseDown', cb.x + cb.w / 2, cb.y + cb.h / 2); mouse('mouseUp', cb.x + cb.w / 2, cb.y + cb.h / 2); await sleep(150);
    const hd = await js(`const h = document.querySelector('.ib.sel .ih.se'); if (!h) return null; const r = h.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }`);
    if (hd) { await drag(hd.x, hd.y, hd.x + 50, hd.y + 30); await sleep(200); await idle(); }
    const c1 = await el('card');
    check('dragging a corner resizes the card where you drew it', hd && c1 && Math.abs(c1.w - c0.w - 50 / k) < 3 && Math.abs(c1.h - c0.h - 30 / k) < 3 && Math.abs(c1.x - c0.x) < 2, c1 && `${c0.w.toFixed(0)}×${c0.h.toFixed(0)} → ${c1.w.toFixed(0)}×${c1.h.toFixed(0)}, x ${c0.x.toFixed(1)} → ${c1.x.toFixed(1)}`);
    // ── retype the subtitle ──
    const sb = await boxOf('Fiber internet'); await dbl(sb.x + 20, sb.y + sb.h / 2); await sleep(300);
    const editing = await js(`return !!document.querySelector('.ib-text')`);
    key('a', ['control']); await typeText('Now live in Beeville'); key('Enter'); await sleep(200); await idle();
    check('double-click text to retype it (written into the code)', editing && await js(`return ${IN}.o.ro2Html.html.includes('>Now live in Beeville</p>')`), await js(`return (${IN}.o.ro2Html.html.match(/<p[^>]*>[^<]*<\\/p>/) || [''])[0]`));
    // ── restyle from the bar: font size ──
    const hb = await boxOf('Grow faster'); mouse('mouseDown', hb.x + 10, hb.y + 10); mouse('mouseUp', hb.x + 10, hb.y + 10); await sleep(250);
    await js(`const i = document.querySelector('#ctxbar .cb-size'); i.value = 90; i.dispatchEvent(new Event('change'));`); await sleep(200); await idle();
    const hs = await js(`const e = ${IN}.els.find((x) => (x.text || '').includes('Grow')); return e && e.style.size`);
    check('the bar changes the headline’s size', hs === 90, `${hs}px`);
    await shot('restyled');
    // ── hide with Delete, undo with Ctrl+Z ──
    const cb2 = await boxOf('card'); mouse('mouseDown', cb2.x + 10, cb2.y + 10); mouse('mouseUp', cb2.x + 10, cb2.y + 10); await sleep(150);
    key('Delete'); await sleep(200); await idle();
    const hidden = await js(`const e = ${IN}.els.find((x) => (x.cls || '').includes('card')); return e && e.hidden`);
    key('z', ['control']); await sleep(900); await idle();
    const back = await js(`const S = ${IN}; const e = S && S.els.find((x) => (x.cls || '').includes('card')); return !!S && e && !e.hidden`);
    check('Delete hides a part; Ctrl+Z brings it back and stays inside', hidden && back, `hidden ${hidden}, back ${back}`);
    key('Escape'); key('Escape'); await sleep(300);
    check('Esc leaves inside mode and selects the layer', await js(`return !${IN} && ${E}.active() && ${E}.active().ro2Html && !document.querySelector('.inside-root')`));
    await shot('after-inside');

    // ── an AI rewrites the page: the hand edits stay ──
    r = await mcp.call('read_html', { id: hid });
    check('read_html tells the AI about the hand edits', /Hand edits by the user \(\d/.test(txt(r)) && /Grow faster/.test(txt(r)));
    const rewrite = PAGE.replace('#1d3a8a', '#5b1d8a').replace('Check my address', 'See plans');
    r = await mcp.call('update_html', { id: hid, html: rewrite });
    const kept = await js(`const o = ${E}.userObjects().find((x) => x.ro2Html); return { n: Object.values(o.ro2Html.edits).filter((e) => !e.lost).length, html: o.ro2Html.html }`);
    check('a full rewrite by the AI keeps the hand edits', /hand edits? (was|were) kept/.test(txt(r)) && kept.n >= 2 && /data-ro2="e\d+">Grow faster/.test(kept.html) && /See plans/.test(kept.html), txt(r).split('\n')[0].slice(0, 200));
    saveImg(r, 'ai-rewrite-kept');
    r = await mcp.call('update_html', { id: hid, find: 'Grow faster', replace: 'Grow fastest', look: false });
    check('find & replace keeps them too', !r.isError && await js(`const o = ${E}.userObjects().find((x) => x.ro2Html); return /data-ro2="e\\d+">Grow fastest/.test(o.ro2Html.html) && o.ro2Html.html.includes('ro2-edits')`));
    // ── Undo AI changes / Redo ──
    const chip = await js(`return document.querySelector('.ai-changes')?.textContent || ''`);
    await shot('ai-changes-chip');
    await js(`[...document.querySelectorAll('.ai-changes button')].find((b) => /Undo AI/.test(b.textContent)).click()`); await sleep(1500);
    const undone = await js(`const o = ${E}.userObjects().find((x) => x.ro2Html); return o.ro2Html.html.includes('Check my address') && !o.ro2Html.html.includes('Grow fastest') && o.ro2Html.html.includes('Beeville')`);
    await js(`[...document.querySelectorAll('.ai-changes button')].find((b) => /Redo AI/.test(b.textContent)).click()`); await sleep(1500);
    const redone = await js(`const o = ${E}.userObjects().find((x) => x.ro2Html); return o.ro2Html.html.includes('Grow fastest')`);
    check('“Undo AI changes” goes back to before the AI (keeping the user’s own edits), and Redo returns', /changed this design/.test(chip) && undone && redone, chip);
    // ── the user's pictures in HTML ──
    await js(`const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = '#ff0040'; x.fillRect(0, 0, 400, 300); x.fillStyle = '#ffffff'; x.fillRect(150, 100, 100, 100); await (await import('./js/app.js')).addImage(c.toDataURL('image/png'), { name: 'Red photo' });`);
    r = await mcp.call('list_pictures', {}); const pics = JSON.parse(txt(r)); const aid = pics.pictures_in_this_design[0] && pics.pictures_in_this_design[0].asset;
    check('list_pictures shows the user’s photo with a contact sheet', aid && saveImg(r, 'pictures') && pics.pictures_in_this_design.length === 1, JSON.stringify(pics.pictures_in_this_design));
    await mcp.call('add_page', {});
    r = await mcp.call('add_html', { html: `<div style="position:absolute;inset:0;background:#fff"><img src="ro2://asset/${aid}" style="position:absolute;left:100px;top:100px;width:880px;height:660px;object-fit:cover"></div>` });
    saveImg(r, 'asset-in-html');
    const px = await js(`const o = ${E}.userObjects().find((x) => x.ro2Html); const im = o.getElement(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.drawImage(im, 0, 0); const k = im.naturalWidth / 1080; return [...x.getImageData(200 * k, 200 * k, 1, 1).data]`);
    check('an HTML layer can show the user’s photo (ro2://asset/…)', px[0] > 220 && px[1] < 40, JSON.stringify(px));
    // ── Make editable: gradient and shadow become real ──
    await js(`await ${E}.gotoPage(0)`); await sleep(400);
    r = await mcp.call('html_to_layers', { id: hid, look: false });
    const card = await js(`const r = ${E}.userObjects().find((o) => o.type === 'rect' && o.ro2Fill && o.ro2Fill.stops && o.getScaledWidth() < 700); return r && { stops: r.ro2Fill.stops.length, shadow: !!r.shadow, blur: r.shadow && r.shadow.blur }`);
    check('Make editable keeps gradients and shadows as real shapes', card && card.stops >= 2 && card.shadow, JSON.stringify(card));
    await shot('made-editable');
    await mcp.call('undo', { look: false });
    // ── sharp when zoomed in ──
    await js(`${E}.select(null); ${E}.setZoom(3)`); let sharp = 0;
    for (let i = 0; i < 40 && !(sharp >= 2.4); i++) { await sleep(250); sharp = await js(`const o = ${E}.userObjects().find((x) => x.ro2Html); return o && o._ro2Sharp && o._ro2Sharp.k`); }
    check('zooming in redraws the HTML layer sharp', sharp >= 2.4, `×${sharp}`);
    await shot('zoomed-sharp'); await js(`${E}.fit()`);
    // ── Play here ──
    await js(`${E}.select(${E}.userObjects().find((x) => x.ro2Html))`); await sleep(200);
    await js(`[...document.querySelectorAll('#ctxbar .cb-btn')].find((b) => /Play here/.test(b.textContent)).click()`); await sleep(900);
    const playing = await js(`return !!document.querySelector('iframe.html-play') && document.querySelector('iframe.html-play').src.includes('mode=live')`);
    await shot('play-here'); key('Escape'); await sleep(200);
    check('“Play here” plays the HTML on the page, Esc stops it', playing && await js(`return !document.querySelector('iframe.html-play')`));
    // ── the assistant knows what's selected ──
    const seen = []; let step = 0;
    srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { seen.push(JSON.parse(b || '{}')); step++;
      const msg = step === 1 ? { role: 'assistant', content: 'Making it pop.', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'add_shape', arguments: JSON.stringify({ shape: 'star', x: 900, y: 40, width: 120, height: 120, fill: '#ffc65c' }) } }] } : { role: 'assistant', content: 'Added a star.' };
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: msg, finish_reason: msg.tool_calls ? 'tool_calls' : 'stop' }] })); }); });
    await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
    await js(`await window.ro2.ai.set({ provider: 'custom', base: 'http://127.0.0.1:${srv.address().port}/v1', model: 'stand-in', route: 'api' }); await window.ro2.ai.set({ provider: 'custom', key: 'k' });`);
    await js(`${E}.select(${E}.userObjects().find((x) => x.ro2Html))`);
    await js(`document.querySelector('.rail-btn[data-id="assistant"]').click()`); await sleep(1200);
    const selChip = await js(`return document.querySelector('.as-sel:not(.hidden)')?.textContent || ''`);
    await shot('assistant-selection');
    await js(`const ta = document.querySelector('.as-input'); ta.value = 'make this pop'; document.querySelector('.as-send').click();`);
    let done = false; for (let i = 0; i < 80 && !done; i++) { await sleep(300); done = await js(`return document.querySelectorAll('.as-msg.ai').length >= 2 && !document.querySelector('.as-send').classList.contains('hidden')`); }
    const first = seen[0] ? JSON.stringify(seen[0].messages.slice(-1)) : '';
    check('the AI is told what’s selected and sees it outlined', /About:/.test(selChip) && /the user has selected/.test(first) && /image_url/.test(first), selChip + ' · ' + first.slice(0, 160));
    check('an “Undo this turn” button follows the answer', done && await js(`return !!document.querySelector('.as-undo')`));
    await shot('assistant-undo-turn');
    await js(`document.querySelector('.as-undo').click()`); await sleep(1500);
    check('“Undo this turn” removes what that answer did', await js(`return !${E}.userObjects().some((o) => o.ro2Shape === 'star')`));
    // ── page thumbnails catch up ──
    await sleep(1500);
    const th = await js(`return [...document.querySelectorAll('#pages .page-th')].map((t) => !!t.style.backgroundImage && t.style.backgroundImage !== 'none')`);
    check('every page thumbnail is drawn', th.length === 2 && th.every(Boolean), JSON.stringify(th));
    await shot('end');
  } catch (e) { log('  ✗ CRASH ' + (e.stack || e)); results.push({ name: 'crash', ok: false }); await shot('crash'); if (mcp) log(mcp.stderr().slice(-800)); }
  if (mcp) mcp.close(); if (srv) srv.close();
  const bad = errors.filter((m) => !/Autofill|DevTools|Electron Security Warning|favicon|Estimating resolution/.test(m));
  check('no console errors', !bad.length, bad.slice(0, 5).join(' || '));
  const fails = results.filter((r) => !r.ok).length;
  log(`\n${results.length - fails}/${results.length} passed`);
};
