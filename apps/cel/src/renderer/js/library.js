// Cel — Library: everything in the project (pictures, cut-outs, sheets, clips, animations), selection, and the detail panel
// with every next step (reference, cut out, sheet, animate, slice, export).
'use strict';
const Library = (() => {
  const L = { filter: 'all', q: '', focus: null };
  const FILTERS = [['all', 'All'], ['pictures', 'Pictures'], ['cutouts', 'Cut-outs'], ['sheets', 'Sheets'], ['clips', 'Clips'], ['animations', 'Animations']];
  function items() {
    const p = P(); if (!p) return []; const q = L.q.toLowerCase(); const m = (a) => !q || a.name.toLowerCase().includes(q) || String(a.source?.prompt || '').toLowerCase().includes(q);
    const pics = p.assets.filter((a) => a.kind === 'image'); let list;
    if (L.filter === 'pictures') list = pics; else if (L.filter === 'cutouts') list = pics.filter((a) => a.transparent); else if (L.filter === 'sheets') list = pics.filter((a) => a.group || (a.tags || []).includes('sheet'));
    else if (L.filter === 'clips') list = p.assets.filter((a) => a.kind === 'video'); else if (L.filter === 'animations') list = p.animations; else list = [...p.animations, ...p.assets].sort((a, b) => b.createdAt - a.createdAt);
    return list.filter(m);
  }
  function render() {
    const el = $('#v-library'); if (!P()) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="content" id="lContent"><div class="filters"><div class="seg" id="lF">${FILTERS.map(([k, l]) => `<button data-f="${k}" class="${L.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div><input type="search" id="lQ" placeholder="Search names and prompts" value="${esc(L.q)}"><span class="grow"></span><button class="btn sm" id="lImport" data-icon="upload">Import…</button></div><div id="lSel"></div><div class="gallery" id="lGal"></div></div><aside class="drawer" id="lDrawer" hidden></aside>`;
    hydrateIcons(el);
    $$('#lF button').forEach((b) => (b.onclick = () => { L.filter = b.dataset.f; render(); }));
    $('#lQ').oninput = debounce((e) => { L.q = e.target.value; grid(); }, 150);
    $('#lImport').onclick = async () => { const paths = await call('dialog:import'); if (paths) { try { await call('pipe:import', { project: P().id, paths }); await reloadProject(); } catch (e) { toastErr(e); } } };
    dropImport($('#lContent')); grid(); if (L.focus) showDrawer(L.focus);
  }
  function grid() {
    const g = $('#lGal'); if (!g) return; const list = items();
    g.classList.toggle('selecting', S.sel.size > 0);
    g.innerHTML = list.length ? list.map((a) => `<div class="tile ${S.sel.has(a.id) ? 'sel' : ''}" data-id="${a.id}"><div class="th">${thumbUrl(a) ? `<img src="${thumbUrl(a)}" loading="lazy">` : icon('video', 30)}</div>
      ${a.frames || a.kind === 'video' || a.transparent || a.group ? `<span class="badge-k">${a.frames ? icon('film', 11) + a.frames.length + ' frames' : a.kind === 'video' ? icon('video', 11) + 'Clip' : a.transparent ? icon('wand', 11) + 'Cut-out' : icon('sheet', 11) + 'Sheet'}</span>` : ''}
      <div class="check">${icon('check', 13)}</div><div class="meta"><b>${esc(a.name)}</b><span>${kindLabel(a)}${a.w ? ` · ${a.w}×${a.h}` : ''} · ${ago(a.createdAt)}</span></div></div>`).join('')
      : `<div class="empty" style="grid-column:1/-1"><b>Nothing here</b>${L.q ? 'No match for that search.' : 'Generate pictures, or drop pictures and clips here.'}</div>`;
    $$('.tile', g).forEach((t) => (t.onclick = (e) => { const id = t.dataset.id; if (e.target.closest('.check') || e.metaKey || e.ctrlKey || e.shiftKey || S.sel.size) { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); grid(); selbar(); return; } showDrawer(id); }));
    selbar();
  }
  function selbar() {
    const el = $('#lSel'); if (!el) return; const ids = [...S.sel].filter((id) => assetById(id) || animById(id)); if (!ids.length) { el.innerHTML = ''; return; }
    const pics = ids.filter((id) => (assetById(id) || {}).kind === 'image');
    el.innerHTML = `<div class="selbar"><b>${ids.length} selected</b><span class="grow"></span>${pics.length ? `<button class="btn sm" id="sRef" data-icon="sparkle">Use as reference</button><button class="btn sm" id="sCut" data-icon="wand">Remove background</button>${pics.length > 1 ? '<button class="btn sm" id="sAnim" data-icon="film">Make animation</button>' : ''}` : ''}<button class="btn sm danger" id="sDel" data-icon="trash">Delete</button><button class="btn sm ghost" id="sClear">Clear</button></div>`;
    hydrateIcons(el);
    $('#sClear').onclick = () => { S.sel.clear(); grid(); };
    $('#sDel').onclick = async () => { if (await confirmSheet(`Delete ${ids.length} item${ids.length > 1 ? 's' : ''}?`, 'Their files go to the Trash.', 'Delete', { danger: true })) { try { S.project = await call('asset:remove', P().id, ids); S.sel.clear(); L.focus = null; render(); window.dispatchEvent(new CustomEvent('project')); } catch (e) { toastErr(e); } } };
    if (pics.length) { $('#sRef').onclick = () => { Generate.useAsRef(pics); S.sel.clear(); }; $('#sCut').onclick = (e) => cutMenu(e.currentTarget, pics); }
    const an = $('#sAnim'); if (an) an.onclick = () => framesFromPictures(pics);
  }
  // pictures you picked, in order → an animation (feet on one line)
  async function framesFromPictures(ids) {
    const s = sheet(`<div class="sh"><h2>Make an animation from ${ids.length} pictures</h2></div><div class="sb"><p class="hint" style="margin:0">The pictures become frames in the order you selected them. Backgrounds are taken out when they’re plain.</p><div class="two"><label class="field"><span>Line up</span><select id="faA"><option value="bottom">Feet on one line</option><option value="center">Centred</option></select></label><label class="field"><span>Speed</span><input type="number" id="faF" value="8" min="1" max="60"></label></div><label class="field"><span>Name</span><input type="text" id="faN" value="${esc((assetById(ids[0]) || {}).name || 'Animation')} animation"></label></div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="faGo">Make it</button></div>`);
    $('#faGo', s).onclick = async () => { try { const r = await call('pipe:animFromPictures', { project: P().id, assets: ids, anchor: $('#faA', s).value, fps: +$('#faF', s).value, name: $('#faN', s).value }); s.close(); await reloadProject(); S.sel.clear(); Animate.show(r.id); } catch (e) { toastErr(e); } };
  }
  function cutMenu(anchor, ids) {
    menu(anchor, [
      { label: 'Automatic', icon: 'wand', run: () => cutout(ids, 'auto') },
      { label: 'Plain background (key out the colour)', icon: 'drop', run: () => cutout(ids, 'key') },
      { label: 'AI on this computer (free)', icon: 'sparkle', run: () => cutout(ids, 'ai') },
      { label: 'BiRefNet on fal.ai (hard pictures)', icon: 'coin', run: () => cutout(ids, 'cloud') },
    ]);
  }
  async function cutout(ids, method) {
    if (method === 'ai' || method === 'auto') { const ms = await call('cutout:models'); const want = ms.find((m) => m.id === (S.settings.cutoutModel || 'isnet-anime')); if (want && !want.installed && method === 'ai') { if (!(await confirmSheet('Download the cut-out model?', `${esc(want.name)} runs on this computer, so it’s downloaded once (${Math.round(want.size / 1e6)} MB). After that it works offline and costs nothing.`, 'Download and cut out'))) return; } }
    try { const r = await call('pipe:cutout', { project: P().id, assets: ids, method }); await reloadProject(); toast(`${r.assets.length} cut-out${r.assets.length > 1 ? 's' : ''} made`); S.sel.clear(); if (S.view === 'library') { L.focus = r.assets[0].id; render(); } } catch (e) { toastErr(e); }
  }
  function showDrawer(id) { L.focus = id; const d = $('#lDrawer'); if (!d) return; const a = assetById(id) || animById(id); if (!a) { d.hidden = true; return; } d.hidden = false; detail(d, a, { close: () => { L.focus = null; d.hidden = true; } }); $$('#lGal .tile').forEach((t) => t.classList.toggle('sel', t.dataset.id === id || S.sel.has(t.dataset.id))); }
  // the detail panel (drawer in Library, a sheet elsewhere)
  let player = null;
  function detail(host, a, { close } = {}) {
    if (player) { player.destroy(); player = null; }
    const src = a.source || {}; const parent = a.parent && (assetById(a.parent) || animById(a.parent));
    const kv = [['Kind', kindLabel(a)], a.w ? ['Size', `${a.w}×${a.h}${a.frames ? ` · ${a.frames.length} frames · ${a.fps} fps` : ''}`] : null, src.modelLabel || src.model ? ['Model', esc(src.modelLabel || (modelOf(src.model) || {}).label || src.model)] : null, src.prompt ? ['Prompt', esc(src.prompt)] : null, src.seed != null ? ['Seed', esc(src.seed)] : null, src.method ? ['Cut out by', { key: 'Colour key', ai: 'AI on this computer', cloud: 'BiRefNet (fal.ai)', already: 'Already see-through' }[src.method] || src.method] : null, a.cost ? ['Cost', money(a.cost, 3)] : null, parent ? ['Made from', `<span class="link" data-go="${parent.id}">${esc(parent.name)}</span>`] : null, ['Created', new Date(a.createdAt).toLocaleString()]].filter(Boolean);
    host.innerHTML = `${a.frames ? '<div id="dPlay" style="padding:10px"></div>' : `<div class="big">${a.kind === 'video' ? `<video src="${a.url}" controls loop autoplay muted playsinline></video>` : `<img src="${a.url}">`}</div>`}
      <div class="dhead"><input type="text" id="dName" value="${esc(a.name)}">${close ? `<button class="icon-btn" id="dClose">${icon('x', 16)}</button>` : ''}</div>
      <div class="kv">${kv.map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('')}</div>
      <div class="actions" id="dAct"></div>`;
    if (a.frames) player = Player.create($('#dPlay', host), a, { onChanged: () => { const n = animById(a.id); if (n) detail(host, n, { close }); } });
    const act = $('#dAct', host); const B = (id, label, ic, cls = '') => `<button class="btn sm ${cls}" id="${id}" data-icon="${ic}">${label}</button>`;
    if (a.kind === 'image') act.innerHTML = B('aRef', 'Use as reference', 'sparkle') + B('aReuse', 'Reuse prompt', 'refresh') + B('aCut', 'Remove background', 'wand') + B('aSheet', 'Character sheet', 'person') + B('aAnim', 'Animate', 'film') + B('aSlice', 'Slice', 'scissors') + B('aExport', 'Export…', 'download') + B('aCopy', 'Copy', 'copy') + B('aShow', 'Show file', 'external') + B('aDel', 'Delete', 'trash', 'danger');
    else if (a.kind === 'video') act.innerHTML = B('aSlice', 'Turn into frames', 'scissors') + B('aExport', 'Export…', 'download') + B('aShow', 'Show file', 'external') + B('aDel', 'Delete', 'trash', 'danger');
    else act.innerHTML = B('aOpen', 'Open in Animate', 'film') + B('aExportA', 'Export…', 'download') + B('aShow', 'Show files', 'external') + B('aDel', 'Delete', 'trash', 'danger');
    hydrateIcons(host);
    const on = (id, fn) => { const b = $('#' + id, host); if (b) b.onclick = fn; };
    const leave = () => { if (host.close) host.close(); };
    on('dClose', close); $('#dName', host).onchange = async (e) => { try { S.project = await call('asset:update', P().id, a.id, { name: e.target.value.trim() || a.name }); window.dispatchEvent(new CustomEvent('project')); } catch (er) { toastErr(er); } };
    $$('[data-go]', host).forEach((l) => (l.onclick = () => { if (host.close) { host.close(); detailSheet(l.dataset.go); } else showDrawer(l.dataset.go); }));
    on('aRef', () => { leave(); Generate.useAsRef([a.id]); }); on('aReuse', () => { leave(); Generate.reuse(a); });
    on('aCut', (e) => cutMenu(e.currentTarget, [a.id])); on('aSheet', () => { leave(); Sheets.show(a.id); }); on('aAnim', () => { leave(); Animate.showSource(a.id); }); on('aSlice', () => { leave(); Slicer.show(a.id); });
    on('aExport', async () => { const d = await call('dialog:folder'); if (!d) return; try { const r = await call('pipe:exportAsset', { project: P().id, asset: a.id, dest: d }); toast('Exported', '', { action: { label: 'Show', run: () => call('shell:reveal', r.files[0]) } }); } catch (e) { toastErr(e); } });
    on('aCopy', async () => { await call('asset:copy', P().id, a.id); toast('Copied'); }); on('aShow', () => call('asset:reveal', P().id, a.id));
    on('aOpen', () => { leave(); Animate.show(a.id); }); on('aExportA', () => Player.exportSheet(a));
    on('aDel', async () => { if (!(await confirmSheet(`Delete “${a.name}”?`, 'Its files go to the Trash.', 'Delete', { danger: true }))) return; try { S.project = await call('asset:remove', P().id, a.id); leave(); if (close) close(); window.dispatchEvent(new CustomEvent('project')); if (S.view === 'library') render(); } catch (e) { toastErr(e); } });
  }
  function detailSheet(id) { const a = assetById(id) || animById(id); if (!a) return; const s = sheet('<div id="dsHost"></div>', { cls: 'mid', onClose: () => { if (player) { player.destroy(); player = null; } } }); const host = $('#dsHost', s); host.close = () => s.close(); detail(host, a, { close: () => s.close() }); }
  window.addEventListener('project', () => { if (S.view === 'library') { if (L.focus && !assetById(L.focus) && !animById(L.focus)) L.focus = null; grid(); } });
  return { render, detailSheet, show: (id) => { L.focus = id; setView('library'); }, cutout };
})();
