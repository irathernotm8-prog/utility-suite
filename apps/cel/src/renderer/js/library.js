// Cel — Library: everything in the project at its own shape, filtered by type and by where it came from (generated,
// imported, made in Cel), searchable, selectable. Click opens the viewer.
'use strict';
const Library = (() => {
  const L = { type: 'all', src: 'all', q: '' };
  const TYPES = [['all', 'All'], ['pictures', 'Pictures'], ['cutouts', 'See-through'], ['sheets', 'Sheets'], ['clips', 'Clips'], ['animations', 'Animations']];
  function byType(list, t) {
    const pics = list.filter((a) => a.kind === 'image');
    if (t === 'pictures') return pics; if (t === 'cutouts') return pics.filter((a) => a.transparent); if (t === 'sheets') return pics.filter((a) => a.group || (a.tags || []).includes('sheet'));
    if (t === 'clips') return list.filter((a) => a.kind === 'video'); if (t === 'animations') return list.filter((a) => a.frames); return list;
  }
  function all() { const p = P(); return p ? [...p.animations, ...p.assets].sort((a, b) => b.createdAt - a.createdAt) : []; }
  function items() { const q = L.q.toLowerCase(); return byType(all(), L.type).filter((a) => (L.src === 'all' || Grid.source(a) === L.src) && (!q || a.name.toLowerCase().includes(q) || String(a.source?.prompt || '').toLowerCase().includes(q))); }
  function render() {
    const el = $('#v-library'); if (!P()) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="content" id="lContent"><div class="content-head"><h2>Library</h2><span class="count" id="lCount"></span><span class="grow"></span><button class="btn sm" id="lImport" data-icon="upload">Import…</button></div>
      <div class="fbar" id="lF"></div><div id="lSel"></div><div id="lGal"></div></div>`;
    hydrateIcons(el);
    $('#lImport').onclick = async () => { const paths = await call('dialog:import'); if (paths) { try { await call('pipe:import', { project: P().id, paths }); await reloadProject(); } catch (e) { toastErr(e); } } };
    dropImport($('#lContent')); filters(); grid();
  }
  function filters() {
    const f = $('#lF'); if (!f) return; const base = byType(all(), L.type);
    f.innerHTML = `<div class="seg" data-seg="type">${TYPES.map(([k, l]) => `<button data-v="${k}" class="${L.type === k ? 'on' : ''}">${l}</button>`).join('')}</div>${Grid.sourceSeg(base, L.src)}<span class="grow"></span><input type="search" id="lQ" placeholder="Search names and prompts" value="${esc(L.q)}">`;
    $$('[data-seg="type"] button', f).forEach((b) => (b.onclick = () => { L.type = b.dataset.v; filters(); grid(); }));
    $$('[data-seg="src"] button', f).forEach((b) => (b.onclick = () => { L.src = b.dataset.v; filters(); grid(); }));
    $('#lQ', f).oninput = debounce((e) => { L.q = e.target.value; grid(); }, 150);
  }
  function grid() {
    const g = $('#lGal'); if (!g) return; const list = items(); $('#lCount').textContent = `${list.length} of ${all().length}`;
    Grid.render(g, { items: list, selected: S.sel, rowH: 210, onOpen: (id, ids) => Viewer.open(id, ids), onToggle: (id) => { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); grid(); },
      empty: `<div class="empty"><b>${L.q || L.type !== 'all' || L.src !== 'all' ? 'Nothing matches' : 'Nothing here yet'}</b>${L.q || L.type !== 'all' || L.src !== 'all' ? 'Try another filter or search.' : 'Generate pictures, or drop pictures and clips here to import them.'}</div>` });
    selbar();
  }
  function selbar() {
    const el = $('#lSel'); if (!el) return; const ids = [...S.sel].filter((id) => assetById(id) || animById(id)); if (!ids.length) { el.innerHTML = ''; return; }
    const pics = ids.filter((id) => (assetById(id) || {}).kind === 'image');
    el.innerHTML = `<div class="selbar"><b>${ids.length} selected</b><span class="grow"></span>${pics.length ? `<button class="btn sm" id="sRef" data-icon="sparkle">Use as reference</button><button class="btn sm" id="sCut" data-icon="wand">Remove background</button>${pics.length > 1 ? '<button class="btn sm" id="sAnim" data-icon="film">Make an animation</button>' : ''}` : ''}<button class="btn sm danger" id="sDel" data-icon="trash">Delete</button><button class="btn sm ghost" id="sClear">Clear</button></div>`;
    hydrateIcons(el);
    $('#sClear').onclick = () => { S.sel.clear(); grid(); };
    $('#sDel').onclick = async () => { if (await confirmSheet(`Delete ${ids.length} item${ids.length > 1 ? 's' : ''}?`, 'Their files go to the Trash.', 'Delete', { danger: true })) { try { S.project = await call('asset:remove', P().id, ids); S.sel.clear(); window.dispatchEvent(new CustomEvent('project')); } catch (e) { toastErr(e); } } };
    if (pics.length) { $('#sRef').onclick = () => { Generate.useAsRef(pics); S.sel.clear(); }; $('#sCut').onclick = (e) => cutMenu(e.currentTarget, pics); }
    const an = $('#sAnim'); if (an) an.onclick = () => framesFromPictures(pics);
  }
  function framesFromPictures(ids) {
    const s = sheet(`<div class="sh"><h2>Animation from ${ids.length} pictures</h2></div><div class="sb"><p class="hint" style="margin:0">The pictures become frames in the order you selected them. Plain backgrounds are taken out.</p><div class="two"><label class="field"><span>Line up</span><select id="faA"><option value="bottom">Feet on one line</option><option value="center">Centred</option></select></label><label class="field"><span>Speed (frames a second)</span><input type="number" id="faF" value="8" min="1" max="60"></label></div><label class="field"><span>Name</span><input type="text" id="faN" value="${esc((assetById(ids[0]) || {}).name || 'Animation')} animation"></label></div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="faGo">Make animation</button></div>`);
    $('#faGo', s).onclick = async () => { try { const r = await call('pipe:animFromPictures', { project: P().id, assets: ids, anchor: $('#faA', s).value, fps: +$('#faF', s).value, name: $('#faN', s).value }); s.close(); await reloadProject(); S.sel.clear(); Animate.show(r.id); } catch (e) { toastErr(e); } };
  }
  function cutMenu(anchor, ids, done) {
    menu(anchor, [
      { label: 'Automatic', icon: 'wand', run: () => cutout(ids, 'auto', done) },
      { label: 'Plain background (key out the colour)', icon: 'drop', run: () => cutout(ids, 'key', done) },
      { label: 'AI on this computer (free)', icon: 'sparkle', run: () => cutout(ids, 'ai', done) },
      { label: 'BiRefNet on fal.ai (hard pictures)', icon: 'coin', run: () => cutout(ids, 'cloud', done) },
    ]);
  }
  async function cutout(ids, method, done) {
    if (method === 'ai') { const ms = await call('cutout:models'); const want = ms.find((m) => m.id === (S.settings.cutoutModel || 'isnet-anime')); if (want && !want.installed && !(await confirmSheet('Download the cut-out model?', `${esc(want.name)} runs on this computer, so it’s downloaded once (${Math.round(want.size / 1e6)} MB). After that it works offline and costs nothing.`, 'Download and cut out'))) return; }
    toast('Removing the background…');
    try { const r = await call('pipe:cutout', { project: P().id, assets: ids, method }); await reloadProject(); toast(`${r.assets.length} see-through picture${r.assets.length > 1 ? 's' : ''} made`); S.sel.clear(); done && done(r.assets); } catch (e) { toastErr(e); }
  }
  window.addEventListener('project', () => { if (S.view === 'library') { filters(); grid(); } });
  return { render, detailSheet: (id) => Viewer.open(id), show: (id) => { setView('library'); if (id) Viewer.open(id, items().map((a) => a.id)); }, cutout, cutMenu };
})();
