// Cel — Animate: a character → an animation, with a video model (smooth, then cut into clean frames) or as a sprite strip
// drawn by an image model (cheaper). Plays, trims and exports the results.
'use strict';
const Animate = (() => {
  const MICON = { idle: 'person', walk: 'walk', run: 'run', attack: 'sword', cast: 'sparkle', jump: 'jump', hurt: 'bolt', death: 'down2', wave: 'hand', custom: 'pen' };
  const A = { src: null, motion: 'walk', prompt: '', engine: 'video', videoModel: null, imageModel: null, frames: null, fps: 12, seconds: null, loop: null, direction: 'right', current: null };
  let player = null;
  function mo() { return S.cat.motions[A.motion]; }
  function render() {
    const el = $('#v-animate'); if (!P()) { el.innerHTML = ''; return; }
    A.videoModel ||= S.settings.videoModel; A.imageModel ||= S.settings.imageModel;
    if (A.src && !assetById(A.src)) A.src = null; if (!A.src) { const c = pictures().find((a) => a.transparent) || pictures()[0]; A.src = c ? c.id : null; }
    const m = mo(); const frames = A.frames ?? m.frames, seconds = A.seconds ?? m.seconds, loop = A.loop ?? m.loop;
    el.innerHTML = `<aside class="side">
      <div class="sect"><h3>Character</h3><div id="aSrc"></div><p class="hint" style="margin:8px 0 0">Side views work best for walks and runs; front views for idle and spells.</p></div>
      <div class="sect"><h3>Motion</h3><div class="motions" id="aMo">${Object.entries(S.cat.motions).map(([k, v]) => `<button class="motion ${A.motion === k ? 'on' : ''}" data-m="${k}">${icon(MICON[k] || 'film', 18)}${v.label}</button>`).join('')}</div>
        <textarea id="aPrompt" rows="2" style="width:100%;margin-top:10px" placeholder="${A.motion === 'custom' ? 'Describe the motion, e.g. swings a hammer overhead' : 'Extra direction (optional), e.g. heavy, tired steps'}">${esc(A.prompt)}</textarea></div>
      <div class="sect"><h3>How</h3><div class="seg full" id="aEng"><button data-e="video" class="${A.engine === 'video' ? 'on' : ''}">Video model</button><button data-e="strip" class="${A.engine === 'strip' ? 'on' : ''}">Sprite strip</button></div>
        <p class="hint" style="margin:8px 0 10px">${A.engine === 'video' ? 'The character moves on a green screen; Cel reads the clip, keys out the green, finds the loop and keeps evenly spaced frames. Smoothest.' : 'An image model draws every frame side by side in one picture, then Cel cuts it apart. Cheaper; best for short, simple moves.'}</p>
        <div id="aModel"></div></div>
      <div class="sect"><div class="three"><label class="field"><span>Frames</span><input type="number" id="aFr" min="2" max="48" value="${frames}"></label><label class="field"><span>Speed (fps)</span><input type="number" id="aFps" min="1" max="60" value="${A.fps}"></label>${A.engine === 'video' ? `<label class="field"><span>Clip (s)</span><input type="number" id="aSec" min="2" max="15" value="${seconds}"></label>` : `<label class="field"><span>Facing</span><select id="aDir"><option value="right">Right</option><option value="left">Left</option><option value="the viewer">Front</option><option value="away from the viewer">Back</option></select></label>`}</div>
        <label class="chk" style="margin-top:10px"><input type="checkbox" id="aLoop" ${loop ? 'checked' : ''}> A loop (the last frame leads back into the first)</label></div>
      <div class="foot"><div class="est" id="aEst"></div><button class="btn primary big" id="aGo" data-icon="film">Animate</button></div>
    </aside><div class="content" id="aRight"></div>`;
    srcControl($('#aSrc'), { get: () => A.src, set: (id) => { A.src = id; }, title: 'Pick the character' });
    Pickers.modelButton($('#aModel'), A.engine === 'video' ? { kind: 'video', get: () => A.videoModel, set: (id) => { A.videoModel = id; estimate(); } } : { kind: 'image', get: () => A.imageModel, set: (id) => { A.imageModel = id; estimate(); }, needsEdit: () => true });
    $$('#aMo .motion').forEach((b) => (b.onclick = () => { A.motion = b.dataset.m; A.frames = null; A.seconds = null; A.loop = null; render(); }));
    $$('#aEng button').forEach((b) => (b.onclick = () => { A.engine = b.dataset.e; render(); }));
    $('#aPrompt').oninput = (e) => { A.prompt = e.target.value; };
    $('#aFr').oninput = (e) => { A.frames = +e.target.value; }; $('#aFps').oninput = (e) => { A.fps = +e.target.value; };
    const sec = $('#aSec'); if (sec) sec.oninput = (e) => { A.seconds = +e.target.value; estimate(); };
    const dir = $('#aDir'); if (dir) { dir.value = A.direction; dir.onchange = (e) => { A.direction = e.target.value; }; }
    $('#aLoop').onchange = (e) => { A.loop = e.target.checked; };
    $('#aGo').onclick = go; estimate(); right(); hydrateIcons(el);
  }
  async function estimate() {
    const el = $('#aEst'); if (!el) return;
    if (A.engine === 'strip') { const m = modelOf(A.imageModel); const pr = m && m.edit ? (await Pickers.prices([{ t2i: m.edit }]))[m.edit] : null; el.innerHTML = pr ? `About <b>${money(pr.unit_price * (/megapixel/.test(pr.unit) ? 1.5 : 1), 2)}</b> · one picture` : 'One picture'; return; }
    const m = modelOf(A.videoModel); const pr = m && m.i2v ? (await Pickers.prices([{ i2v: m.i2v }]))[m.i2v] : null; const s = A.seconds ?? mo().seconds;
    el.innerHTML = pr ? `About <b>${money(/second/.test(pr.unit) ? pr.unit_price * Math.max(s, 3) : pr.unit_price, 2)}</b> · ${s} s clip<br><span class="mut">models round up to their shortest clip</span>` : `${s} s clip`;
  }
  async function go() {
    if (!A.src) return toast('Pick the character first'); if (A.motion === 'custom' && !A.prompt.trim()) { $('#aPrompt').focus(); return toast('Describe the motion'); }
    const b = $('#aGo'); b.disabled = true; setTimeout(() => (b.disabled = false), 900);
    try { const r = await call('pipe:animate', { project: P().id, asset: A.src, motion: A.motion, prompt: A.prompt || undefined, engine: A.engine, model: A.engine === 'video' ? A.videoModel : A.imageModel, frames: A.frames ?? mo().frames, fps: A.fps, seconds: A.seconds ?? mo().seconds, loop: A.loop ?? mo().loop, direction: A.direction }); await reloadProject(); A.current = r.animation.id; right(); toast(r.summary, (r.notes || []).join(' ')); }
    catch (e) { if (!/Stopped/.test(e.message)) toastErr(e); }
  }
  function jobsBox() {
    const el = $('#aJobs'); if (!el) return; const jobs = S.jobs.filter((j) => (j.kind === 'animate' || j.kind === 'split') && (j.status === 'running' || j.status === 'failed'));
    el.innerHTML = jobs.map((j) => `<div class="group"><div class="group-head">${j.status === 'running' ? '<div style="width:16px;height:16px;border-radius:50%;border:2px solid var(--panel-3);border-top-color:var(--acc);animation:spin .9s linear infinite"></div>' : icon('info', 16)}<b>${esc(j.title)}</b><span style="${j.status === 'failed' ? 'color:var(--bad)' : ''}">${esc(j.status === 'failed' ? j.error : j.msg || '')}</span><span class="grow"></span>${j.status === 'running' ? `<button class="btn sm" data-stop="${j.id}">Stop</button>` : ''}</div>${j.status === 'running' ? `<div class="progress"><i style="width:${Math.round(j.progress * 100)}%"></i></div>` : ''}</div>`).join('');
    $$('[data-stop]', el).forEach((b) => (b.onclick = () => call('jobs:stop', b.dataset.stop)));
    const empty = $('#aEmpty'); if (empty) empty.hidden = jobs.length > 0;
  }
  function right() {
    const el = $('#aRight'); if (!el) return; if (player) { player.destroy(); player = null; }
    const anims = P().animations; if (A.current && !animById(A.current)) A.current = null; if (!A.current && anims[0]) A.current = anims[0].id;
    const cur = A.current && animById(A.current);
    el.innerHTML = `<div id="aJobs"></div>
      ${cur ? `<div class="content-head"><h2>${esc(cur.name)}</h2><span class="mut mini">${cur.frames.length} frames · ${cur.w}×${cur.h}${cur.source?.clip ? ' · <span class="link" id="aClip">see the clip</span>' : ''}</span><span class="grow"></span></div><div id="aPlayer"></div>` : `<div class="empty" id="aEmpty"><b>No animations yet</b>Pick a character and a motion, then press Animate. Or cut one from a sheet or clip in Slicer.</div>`}
      ${anims.length > 1 ? `<div class="content-head" style="margin-top:22px"><h2>All animations</h2></div><div class="gallery small">${anims.map((a) => `<div class="tile ${a.id === A.current ? 'sel' : ''}" data-id="${a.id}"><div class="th"><img src="${a.urls[0]}" loading="lazy"></div><span class="badge-k">${icon('film', 11)}${a.frames.length}</span><div class="meta"><b>${esc(a.name)}</b><span>${a.fps} fps · ${ago(a.createdAt)}</span></div></div>`).join('')}</div>` : ''}`;
    hydrateIcons(el); jobsBox();
    if (cur) { player = Player.create($('#aPlayer'), cur, { onChanged: right }); const c = $('#aClip'); if (c) c.onclick = () => Library.detailSheet(cur.source.clip); }
    $$('.tile[data-id]', el).forEach((t) => (t.onclick = () => { A.current = t.dataset.id; right(); }));
  }
  window.addEventListener('project', () => { if (S.view === 'animate') right(); });
  window.addEventListener('jobs', () => { if (S.view === 'animate') jobsBox(); });
  return { render, show: (id) => { A.current = id; setView('animate'); }, showSource: (id) => { A.src = id; setView('animate'); } };
})();
