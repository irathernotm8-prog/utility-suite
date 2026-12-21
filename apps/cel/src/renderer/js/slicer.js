// Cel — Slicer: cut a sheet (each figure found automatically, or a grid) or a clip (frames at a rate, the loop found) into an
// animation or separate pictures. The cuts are previewed live.
'use strict';
const Slicer = (() => {
  const Z = { src: null, method: 'auto', cols: 4, rows: 1, margin: 0, gap: 0, background: 'auto', anchor: null, as: 'animation', fps: 12, name: '', sampleFps: 24, start: '', end: '', findLoop: false, count: '' };
  let seq = 0;
  function render() {
    const el = $('#v-slicer'); if (!P()) { el.innerHTML = ''; return; }
    if (Z.src && !assetById(Z.src)) Z.src = null; const a = Z.src && assetById(Z.src); const clip = a && a.kind === 'video';
    el.innerHTML = `<aside class="side">
      <div class="sect"><h3>Cut from</h3><div id="zSrc"></div></div>
      ${clip ? `<div class="sect"><h3>Clip</h3><div class="two"><label class="field"><span>Read (frames/s)</span><input type="number" id="zSf" min="1" max="60" value="${Z.sampleFps}"></label><label class="field"><span>Keep (frames)</span><input type="number" id="zCount" min="1" max="200" placeholder="All read" value="${Z.count}"></label>
        <label class="field"><span>From (s)</span><input type="number" id="zStart" min="0" step="0.1" placeholder="Start" value="${Z.start}"></label><label class="field"><span>To (s)</span><input type="number" id="zEnd" min="0" step="0.1" placeholder="End" value="${Z.end}"></label></div>
        <label class="chk" style="margin-top:10px"><input type="checkbox" id="zLoop" ${Z.findLoop ? 'checked' : ''}> Keep one cycle (find where it loops)</label></div>`
      : `<div class="sect"><h3>Find the frames</h3><div class="seg full" id="zM"><button data-m="auto" class="${Z.method === 'auto' ? 'on' : ''}">Each figure</button><button data-m="grid" class="${Z.method === 'grid' ? 'on' : ''}">Grid</button></div>
        ${Z.method === 'grid' ? `<div class="two" style="margin-top:10px"><label class="field"><span>Columns</span><input type="number" id="zC" min="1" max="64" value="${Z.cols}"></label><label class="field"><span>Rows</span><input type="number" id="zR" min="1" max="64" value="${Z.rows}"></label><label class="field"><span>Margin (px)</span><input type="number" id="zMg" min="0" value="${Z.margin}"></label><label class="field"><span>Gap (px)</span><input type="number" id="zGp" min="0" value="${Z.gap}"></label></div><button class="btn sm" id="zGuess" style="margin-top:8px" data-icon="wand">Guess the grid</button>` : '<p class="hint" style="margin:8px 0 0">Finds every separate figure on a plain or see-through background, in reading order. Small loose bits (a sword, a strand of hair) join the nearest figure.</p>'}</div>`}
      <div class="sect"><div class="two"><label class="field"><span>Background</span><select id="zBg"><option value="auto">Take out if plain</option><option value="key">Always key out</option><option value="none">Leave it</option></select></label>
        <label class="field"><span>Line up</span><select id="zA"><option value="">Best for this</option><option value="bottom">Feet on one line</option><option value="center">Centred</option><option value="union">Keep the motion</option><option value="none">As cut</option></select></label></div></div>
      ${clip ? '' : `<div class="sect"><h3>Make</h3><div class="seg full" id="zAs"><button data-a="animation" class="${Z.as === 'animation' ? 'on' : ''}">An animation</button><button data-a="pictures" class="${Z.as === 'pictures' ? 'on' : ''}">Separate pictures</button></div></div>`}
      <div class="sect"><div class="two">${Z.as === 'animation' || clip ? `<label class="field"><span>Speed (fps)</span><input type="number" id="zFps" min="1" max="60" value="${Z.fps}"></label>` : ''}<label class="field"><span>Name</span><input type="text" id="zN" placeholder="${a ? esc(a.name) : ''}" value="${esc(Z.name)}"></label></div></div>
      <div class="foot"><div class="est" id="zEst">${a ? '' : 'Pick a sheet or a clip'}</div><button class="btn primary big" id="zGo" data-icon="scissors" ${a ? '' : 'disabled'}>Slice</button></div>
    </aside><div class="content"><div class="slice-stage" id="zStage">${a ? (clip ? `<video src="${a.url}" controls loop autoplay muted playsinline style="max-width:100%;max-height:62vh"></video>` : `<div class="wrap"><img id="zImg" src="${a.url}"></div>`) : `<div class="empty" style="margin:30px"><b>Pick something to cut</b>A sprite sheet, a strip, a sheet of characters, a GIF or a video. Or drop one here.</div>`}</div></div>`;
    srcControl($('#zSrc'), { get: () => Z.src, set: (id) => { Z.src = id; Z.name = ''; render(); }, title: 'Pick a sheet or clip', kinds: ['image', 'video'], empty: 'Pick a sheet or a clip' });
    dropImport($('#zStage'), (as) => { if (as[0]) { Z.src = as[0].id; render(); } });
    const num = (id, k) => { const i = $('#' + id); if (i) i.oninput = () => { Z[k] = i.value === '' ? '' : +i.value; preview(); }; };
    num('zC', 'cols'); num('zR', 'rows'); num('zMg', 'margin'); num('zGp', 'gap'); num('zFps', 'fps'); num('zSf', 'sampleFps'); num('zCount', 'count'); num('zStart', 'start'); num('zEnd', 'end');
    $$('#zM button').forEach((b) => (b.onclick = () => { Z.method = b.dataset.m; render(); }));
    $$('#zAs button').forEach((b) => (b.onclick = () => { Z.as = b.dataset.a; render(); }));
    $('#zBg').value = Z.background; $('#zBg').onchange = (e) => { Z.background = e.target.value; preview(); };
    $('#zA').value = Z.anchor || ''; $('#zA').onchange = (e) => { Z.anchor = e.target.value || null; };
    const lp = $('#zLoop'); if (lp) lp.onchange = (e) => { Z.findLoop = e.target.checked; };
    $('#zN').oninput = (e) => { Z.name = e.target.value; };
    const g = $('#zGuess'); if (g) g.onclick = async () => { try { const r = await call('pipe:previewSplit', { project: P().id, asset: Z.src, method: 'grid', cols: 1, rows: 1, background: Z.background }); Z.cols = r.guess.cols; Z.rows = r.guess.rows; render(); } catch (e) { toastErr(e); } };
    $('#zGo').onclick = go; hydrateIcons(el);
    const img = $('#zImg'); if (img) { if (img.complete) preview(); else img.onload = () => preview(); window.onresize = debounce(preview, 150); }
  }
  const preview = debounce(async () => {
    const a = Z.src && assetById(Z.src); const img = $('#zImg'); if (!a || a.kind !== 'image' || !img) return; const my = ++seq;
    try {
      const r = await call('pipe:previewSplit', { project: P().id, asset: a.id, method: Z.method, cols: Z.cols, rows: Z.rows, margin: Z.margin, gap: Z.gap, background: Z.background }); if (my !== seq) return;
      const wrap = img.parentElement; $$('.box', wrap).forEach((b) => b.remove()); const k = img.clientWidth / r.w;
      r.boxes.forEach((b, i) => { const d = document.createElement('div'); d.className = 'box'; Object.assign(d.style, { left: b.x * k + 'px', top: b.y * k + 'px', width: b.w * k + 'px', height: b.h * k + 'px' }); d.innerHTML = `<i>${i + 1}</i>`; wrap.appendChild(d); });
      $('#zEst').innerHTML = `<b>${r.boxes.length}</b> frame${r.boxes.length === 1 ? '' : 's'} found${Z.method === 'auto' && r.guess.cols * r.guess.rows > 1 && r.guess.cols * r.guess.rows !== r.boxes.length ? `<br><span class="mut">looks like a ${r.guess.cols}×${r.guess.rows} grid</span>` : ''}`;
    } catch (e) { $('#zEst').innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; }
  }, 220);
  async function go() {
    const a = Z.src && assetById(Z.src); if (!a) return; const b = $('#zGo'); b.disabled = true;
    try {
      const r = await call('pipe:split', { project: P().id, asset: a.id, method: Z.method, cols: Z.cols, rows: Z.rows, margin: Z.margin, gap: Z.gap, background: Z.background, anchor: Z.anchor || undefined, as: a.kind === 'video' ? 'animation' : Z.as, fps: Z.fps, name: Z.name || undefined, sampleFps: Z.sampleFps, count: Z.count || undefined, start: Z.start === '' ? undefined : Z.start, end: Z.end === '' ? undefined : Z.end, findLoop: Z.findLoop });
      await reloadProject(); if (r.animation) { toast(`Animation with ${r.animation.frames.length} frames`); Animate.show(r.animation.id); } else toast(`${r.assets.length} pictures made`, '', { action: { label: 'Show', run: () => Library.show(r.assets[0].id) } });
    } catch (e) { toastErr(e); } finally { b.disabled = false; }
  }
  return { render, show: (id) => { Z.src = id; Z.name = ''; setView('slicer'); } };
})();
