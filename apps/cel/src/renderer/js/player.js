// Cel — the animation player: plays the frames, speed, ping-pong, frame strip (click to leave a frame out, drag to reorder),
// save the edit, export.
'use strict';
const Player = (() => {
  function create(el, anim, { onChanged } = {}) {
    let frames = anim.urls.map((u, i) => ({ i, u, keep: true })); let fps = anim.fps || 12, playing = true, pingpong = false, cur = 0, dir = 1, raf = null, last = 0, dirty = false, bg = 'check', onion = false;
    const tintC = document.createElement('canvas'); tintC.width = anim.w; tintC.height = anim.h; const tx = tintC.getContext('2d');
    const tinted = (im, col) => { tx.globalCompositeOperation = 'source-over'; tx.clearRect(0, 0, anim.w, anim.h); tx.drawImage(im, 0, 0); tx.globalCompositeOperation = 'source-atop'; tx.fillStyle = col; tx.fillRect(0, 0, anim.w, anim.h); return tintC; };
    const imgs = anim.urls.map((u) => { const im = new Image(); im.src = u; return im; });
    el.innerHTML = `<div class="player"><div class="stage"><canvas width="${anim.w}" height="${anim.h}"></canvas></div>
      <div class="bar"><button class="icon-btn" data-a="play" title="Play / pause (Space)"></button><span class="fcount" id="pCur"></span><label class="row mini" title="See the frames before (blue) and after (red)"><input type="checkbox" id="pOnion"> Onion skin</label><span class="grow"></span>
        <label class="row mini">Speed <input type="range" min="1" max="30" value="${fps}" id="pFps"><b id="pFpsV" style="min-width:42px">${fps} fps</b></label>
        <label class="row mini" title="Play forwards then backwards"><input type="checkbox" id="pPing"> Ping-pong</label>
        <div class="seg" id="pBg"><button data-b="check" class="on" title="Checkerboard">Clear</button><button data-b="#ffffff" title="White">White</button><button data-b="#16151f" title="Dark">Dark</button></div>
      </div>
      <div class="strip" id="pStrip"></div>
      <div class="bar"><span class="hint" id="pHint">Click a frame to leave it out; drag to move it.</span><span class="grow"></span><button class="btn sm" id="pReset" hidden>Undo changes</button><button class="btn sm primary" id="pSave" hidden>Save</button><button class="btn sm" id="pExport" data-icon="download">Export…</button></div></div>`;
    const cv = $('canvas', el), x = cv.getContext('2d'); const pb = $('[data-a="play"]', el);
    const kept = () => frames.filter((f) => f.keep);
    const draw = () => { const k = kept(); if (!k.length) { x.clearRect(0, 0, cv.width, cv.height); return; } cur = Math.max(0, Math.min(cur, k.length - 1)); x.clearRect(0, 0, cv.width, cv.height); if (bg !== 'check') { x.fillStyle = bg; x.fillRect(0, 0, cv.width, cv.height); } if (onion && k.length > 2) { const pv = imgs[k[(cur - 1 + k.length) % k.length].i], nx = imgs[k[(cur + 1) % k.length].i]; x.globalAlpha = 0.28; if (pv.complete) x.drawImage(tinted(pv, '#7c9cff'), 0, 0); if (nx.complete) x.drawImage(tinted(nx, '#ff6a5c'), 0, 0); x.globalAlpha = 1; }
      const im = imgs[k[cur].i]; if (im.complete) x.drawImage(im, 0, 0); $('#pCur', el).textContent = `${String(cur + 1).padStart(2, '0')} / ${String(k.length).padStart(2, '0')}`; $$('.fr', el).forEach((f) => f.classList.toggle('cur', +f.dataset.pos === frames.indexOf(k[cur]))); };
    const tick = (t) => { raf = requestAnimationFrame(tick); if (!playing) return; if (t - last < 1000 / fps) return; last = t; const n = kept().length; if (n < 2) { draw(); return; } if (pingpong) { if (cur + dir >= n || cur + dir < 0) dir = -dir; cur += dir; } else cur = (cur + 1) % n; draw(); };
    const setPlay = (v) => { playing = v; pb.innerHTML = icon(v ? 'pause' : 'play', 16); };
    const strip = () => {
      let n = 0; $('#pStrip', el).innerHTML = frames.map((f, pos) => `<div class="fr ${f.keep ? '' : 'off'}" draggable="true" data-pos="${pos}" title="Frame ${f.i + 1}: click to ${f.keep ? 'leave out' : 'put back'}, drag to move"><div class="fn"><span>${f.keep ? String(++n).padStart(2, '0') : '··'}</span><span></span></div><div class="fimg"><img src="${f.u}" draggable="false"></div></div>`).join('');
      let from = null;
      $$('.fr', el).forEach((d) => {
        d.onclick = () => { const f = frames[+d.dataset.pos]; f.keep = !f.keep; mark(); strip(); draw(); };
        d.ondragstart = () => { from = +d.dataset.pos; }; d.ondragover = (e) => { e.preventDefault(); d.classList.add('drag-over'); }; d.ondragleave = () => d.classList.remove('drag-over');
        d.ondrop = (e) => { e.preventDefault(); const to = +d.dataset.pos; if (from == null || from === to) return; const [m] = frames.splice(from, 1); frames.splice(to, 0, m); mark(); strip(); draw(); };
      });
      draw();
    };
    const mark = () => { dirty = frames.some((f, i) => !f.keep || f.i !== i) || fps !== anim.fps; $('#pSave', el).hidden = !dirty; $('#pReset', el).hidden = !dirty; };
    pb.onclick = () => setPlay(!playing); setPlay(true);
    $('#pFps', el).oninput = (e) => { fps = +e.target.value; $('#pFpsV', el).textContent = fps + ' fps'; mark(); };
    $('#pPing', el).onchange = (e) => { pingpong = e.target.checked; };
    $('#pOnion', el).onchange = (e) => { onion = e.target.checked; draw(); };
    $$('#pBg button', el).forEach((b) => (b.onclick = () => { bg = b.dataset.b; $$('#pBg button', el).forEach((o) => o.classList.toggle('on', o === b)); draw(); }));
    $('#pReset', el).onclick = () => { frames = anim.urls.map((u, i) => ({ i, u, keep: true })); fps = anim.fps; $('#pFps', el).value = fps; $('#pFpsV', el).textContent = fps + ' fps'; mark(); strip(); };
    $('#pSave', el).onclick = async () => { const order = kept().map((f) => f.i); if (!order.length) return toast('Keep at least one frame', '', { bad: true }); try { await call('pipe:editAnimation', { project: P().id, animation: anim.id, order: order.length === anim.urls.length && order.every((v, i) => v === i) ? undefined : order, fps }); await reloadProject(); toast('Animation saved'); onChanged && onChanged(); } catch (e) { toastErr(e); } };
    $('#pExport', el).onclick = () => exportSheet(anim);
    imgs.forEach((im) => (im.onload = () => draw()));
    hydrateIcons(el); strip(); raf = requestAnimationFrame(tick);
    const key = (e) => { if (e.code === 'Space' && el.isConnected && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); setPlay(!playing); } }; document.addEventListener('keydown', key);
    return { destroy: () => { cancelAnimationFrame(raf); document.removeEventListener('keydown', key); } };
  }
  // the export sheet for an animation
  function exportSheet(anim) {
    const st = { formats: new Set(['sheet', 'json', 'gif']), scale: 1, dest: '' };
    const s = sheet(`<div class="sh"><h2>Export “${esc(anim.name)}”</h2></div><div class="sb">
      <div class="field"><span>What to export</span><div class="col" id="exF">
        ${[['sheet', 'Sprite sheet (PNG)', 'All frames in one picture'], ['json', 'Sheet data (JSON)', 'Phaser, PixiJS, TexturePacker format, with the animation and speed'], ['godot', 'Godot SpriteFrames (.tres)', 'Drop it next to the PNG in a Godot 4 project'], ['gif', 'GIF', 'To share or preview'], ['frames', 'Frame PNGs', 'One file per frame, in a folder']].map(([k, l, d]) => `<label class="chk"><input type="checkbox" data-f="${k}" ${st.formats.has(k) ? 'checked' : ''}> <span><b>${l}</b> <span class="mut">— ${d}</span></span></label>`).join('')}
      </div></div>
      <div class="two"><label class="field"><span>Size</span><select id="exS"><option value="0.25">25%</option><option value="0.5">50%</option><option value="1" selected>Full (${anim.w}×${anim.h} per frame)</option><option value="2">200%</option></select></label>
      <label class="field"><span>Sheet columns</span><input type="number" id="exC" min="1" max="64" placeholder="Auto"></label></div>
      <label class="field"><span>Folder</span><div class="row"><input type="text" id="exD" readonly placeholder="The project’s exports folder" style="flex:1"><button class="btn sm" id="exPick">Choose…</button></div></label>
    </div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="exGo" data-icon="download">Export</button></div>`, { cls: 'mid' });
    $$('#exF input', s).forEach((c) => (c.onchange = () => (c.checked ? st.formats.add(c.dataset.f) : st.formats.delete(c.dataset.f))));
    $('#exPick', s).onclick = async () => { const d = await call('dialog:folder'); if (d) { st.dest = d; $('#exD', s).value = d; } };
    $('#exGo', s).onclick = async () => { if (!st.formats.size) return; try { const r = await call('pipe:exportAnimation', { project: P().id, animation: anim.id, formats: [...st.formats], scale: +$('#exS', s).value, cols: +$('#exC', s).value || undefined, dest: st.dest || undefined }); s.close(); toast('Exported', `${r.files.length} file${r.files.length > 1 ? 's' : ''}`, { action: { label: 'Show', run: () => call('shell:reveal', r.files[0]) } }); } catch (e) { toastErr(e); } };
  }
  return { create, exportSheet };
})();
