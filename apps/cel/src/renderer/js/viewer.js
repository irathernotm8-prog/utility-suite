// Cel — the viewer: the whole picture as big as the window allows (fit, 100%, zoom at the cursor, drag to pan), on a
// checkerboard, the light table, white or black. ← → steps through the list it was opened from. The side holds the name,
// where it came from, the prompt, and every next step. Clips play; animations open in the player.
'use strict';
const Viewer = (() => {
  let el = null, ids = [], i = 0, z = 1, fitZ = 1, ox = 0, oy = 0, bg = 'check', player = null, nat = { w: 1, h: 1 };
  const item = () => assetById(ids[i]) || animById(ids[i]);
  function open(id, list) { ids = list && list.includes(id) ? list : [id]; i = ids.indexOf(id); if (!el) build(); show(); }
  function close() { if (player) { player.destroy(); player = null; } if (el) { el.remove(); el = null; } document.removeEventListener('keydown', key, true); }
  function build() {
    el = document.createElement('div'); el.className = 'viewer';
    el.innerHTML = `<div class="vstage bg-${bg}" id="vS"></div><aside class="vinfo" id="vI"></aside>`;
    document.body.appendChild(el); document.addEventListener('keydown', key, true);
    const st = $('#vS', el);
    st.addEventListener('wheel', (e) => { const img = $('.vimg', st); if (!img) return; e.preventDefault(); const r = st.getBoundingClientRect(); const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)); zoomAt(z * k, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    let drag = null;
    st.addEventListener('pointerdown', (e) => { if (!$('.vimg', st) || e.target.closest('button,.vtop,video,.player')) return; drag = { x: e.clientX, y: e.clientY, ox, oy }; st.classList.add('dragging'); st.setPointerCapture(e.pointerId); });
    st.addEventListener('pointermove', (e) => { if (!drag) return; ox = drag.ox + e.clientX - drag.x; oy = drag.oy + e.clientY - drag.y; place(); });
    st.addEventListener('pointerup', () => { drag = null; st.classList.remove('dragging'); });
    st.addEventListener('dblclick', (e) => { if (!$('.vimg', st) || e.target.closest('button,.vtop')) return; const r = st.getBoundingClientRect(); if (Math.abs(z - fitZ) < 1e-3) zoomAt(1, e.clientX - r.left, e.clientY - r.top); else fit(); });
    window.addEventListener('resize', onResize);
  }
  const onResize = () => { if (el && Math.abs(z - fitZ) < 1e-3) fit(); };
  function key(e) {
    if (!el) return; if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { if (e.key === 'Escape') document.activeElement.blur(); return; }
    if ($('.sheet-bg')) return;
    const k = e.key; let used = true;
    if (k === 'Escape') close(); else if (k === 'ArrowRight' || k === 'j') step(1); else if (k === 'ArrowLeft' || k === 'k') step(-1);
    else if (k === '0' || k === 'f') fit(); else if (k === '1') zoomCentre(1); else if (k === '=' || k === '+') zoomCentre(z * 1.25); else if (k === '-') zoomCentre(z / 1.25);
    else used = false; if (used) { e.preventDefault(); e.stopPropagation(); }
  }
  function step(d) { if (ids.length < 2) return; i = (i + d + ids.length) % ids.length; show(); }
  function zoomAt(nz, cx, cy) { nz = Math.max(Math.min(fitZ, 0.05), Math.min(16, nz)); ox = cx - (cx - ox) * (nz / z); oy = cy - (cy - oy) * (nz / z); z = nz; place(); }
  function zoomCentre(nz) { const st = $('#vS', el); zoomAt(nz, st.clientWidth / 2, st.clientHeight / 2); }
  function fit() { const st = $('#vS', el); if (!st) return; const pad = 70; fitZ = Math.min((st.clientWidth - pad * 2) / nat.w, (st.clientHeight - pad * 2) / nat.h, nat.w < 256 && nat.h < 256 ? 6 : 2); z = fitZ; ox = (st.clientWidth - nat.w * z) / 2; oy = (st.clientHeight - nat.h * z) / 2; place(); }
  function place() { const img = el && $('.vimg', el); if (!img) return; img.style.width = nat.w + 'px'; img.style.height = nat.h + 'px'; img.style.transform = `translate(${ox}px, ${oy}px) scale(${z})`; img.classList.toggle('pixel', z >= 3); const zt = $('#vZ', el); if (zt) zt.textContent = Math.round(z * 100) + '%'; }
  function show() {
    const a = item(); if (!a) { close(); return; } if (player) { player.destroy(); player = null; }
    const st = $('#vS', el); const many = ids.length > 1;
    const bgs = [['check', 'Checkerboard', 'repeating-conic-gradient(#999 0 25%, #ddd 0 50%) 0 0/8px 8px'], ['lamp', 'Light table', 'radial-gradient(circle,#fffef6,#dfe5ff)'], ['white', 'White', '#fff'], ['black', 'Black', '#000']];
    const top = a.kind === 'image' ? `<div class="vtop">${bgs.map(([k, l, c]) => `<button class="swatch ${bg === k ? 'on' : ''}" data-bg="${k}" title="${l}" style="background:${c}"></button>`).join('')}<span class="sep"></span><button class="icon-btn" id="vOut" title="Zoom out (−)">${icon('minus', 16)}</button><button class="zoom" id="vZ" title="Actual size (1)">100%</button><button class="icon-btn" id="vIn" title="Zoom in (+)">${icon('plus', 16)}</button><button class="icon-btn" id="vFit" title="Fit (0)">${icon('fit', 16)}</button><span class="sep"></span><button class="icon-btn" id="vX" title="Close (Esc)">${icon('x', 16)}</button></div>` : `<div class="vtop"><button class="icon-btn" id="vX" title="Close (Esc)">${icon('x', 16)}</button></div>`;
    st.className = `vstage bg-${bg}`;
    st.innerHTML = top + (a.frames ? '<div class="vplayer" id="vP"></div>' : a.kind === 'video' ? `<video src="${a.url}" controls loop autoplay muted playsinline style="max-width:calc(100% - 140px);max-height:calc(100% - 140px);border-radius:10px;box-shadow:var(--shadow-lg)"></video>` : `<img class="vimg" src="${a.url}" draggable="false">`)
      + (many ? `<button class="vnav prev" title="Previous (←)">${icon('chevronLeft', 22)}</button><button class="vnav next" title="Next (→)">${icon('chevronRight', 22)}</button><div class="vcount">${i + 1} / ${ids.length}</div>` : '');
    if (a.kind === 'image') { nat = { w: a.w || 1024, h: a.h || 1024 }; const img = $('.vimg', st); const go = () => { nat = { w: img.naturalWidth || nat.w, h: img.naturalHeight || nat.h }; fit(); }; if (img.complete && img.naturalWidth) go(); else { fit(); img.onload = go; } }
    if (a.frames) player = Player.create($('#vP', st), a, { onChanged: () => show() });
    $$('[data-bg]', st).forEach((b) => (b.onclick = () => { bg = b.dataset.bg; show(); }));
    const on = (id, f) => { const b = $('#' + id, st); if (b) b.onclick = f; };
    on('vX', close); on('vFit', fit); on('vZ', () => zoomCentre(1)); on('vIn', () => zoomCentre(z * 1.25)); on('vOut', () => zoomCentre(z / 1.25));
    const pv = $('.vnav.prev', st), nx = $('.vnav.next', st); if (pv) pv.onclick = () => step(-1); if (nx) nx.onclick = () => step(1);
    info(a);
  }
  function info(a) {
    const box = $('#vI', el); const src = a.source || {}; const parent = a.parent && (assetById(a.parent) || animById(a.parent)); const sk = Grid.source(a);
    const model = src.modelLabel || (src.model && (modelOf(src.model) || {}).label) || null;
    const kv = [['Size', a.w ? `${a.w} × ${a.h}${a.frames ? `, ${a.frames.length} frames at ${a.fps} fps` : ''}` : '—'], model ? ['Model', esc(model)] : null, src.aspect ? ['Shape', esc(src.aspect)] : null, src.seed != null ? ['Seed', esc(src.seed)] : null, src.method ? ['Cut out by', { key: 'Colour key', ai: 'AI on this computer', cloud: 'BiRefNet (fal.ai)', already: 'Already see-through' }[src.method] || esc(src.method)] : null, src.from ? ['From', esc(String(src.from).replace(S.info.home, '~'))] : null, a.cost ? ['Cost', money(a.cost, 3)] : null, parent ? ['Made from', `<span class="link" data-go="${parent.id}">${esc(parent.name)}</span>`] : null, ['Added', new Date(a.createdAt).toLocaleString()]].filter(Boolean);
    const B = (id, label, ic, cls = '') => `<button class="btn sm ${cls}" id="${id}" data-icon="${ic}">${label}</button>`;
    const acts = a.kind === 'image' ? B('aRef', 'Use as reference', 'sparkle') + (src.prompt ? B('aReuse', 'Reuse prompt', 'refresh') : B('aCopy', 'Copy picture', 'copy')) + B('aCut', 'Remove background', 'wand') + B('aSheet', 'Character sheet', 'person') + B('aAnim', 'Animate', 'film') + B('aSlice', 'Slice', 'scissors') + B('aExport', 'Save a copy…', 'download') + B('aShow', 'Show file', 'external') + B('aDel', 'Delete', 'trash', 'danger wide')
      : a.kind === 'video' ? B('aSlice', 'Turn into frames', 'scissors') + B('aExport', 'Save a copy…', 'download') + B('aShow', 'Show file', 'external') + B('aDel', 'Delete', 'trash', 'danger')
      : B('aOpen', 'Open in Animate', 'film') + B('aExportA', 'Export…', 'download') + B('aShow', 'Show files', 'external') + B('aDel', 'Delete', 'trash', 'danger');
    box.innerHTML = `<div class="vhead"><input type="text" id="vName" value="${esc(a.name)}" spellcheck="false"></div>
      <span class="vsrc ${sk === 'gen' ? 'gen' : ''}">${icon(sk === 'gen' ? 'sparkle' : sk === 'imp' ? 'upload' : a.frames ? 'film' : 'wand', 12)}${a.frames ? 'Animation' : a.kind === 'video' ? (sk === 'imp' ? 'Imported clip' : 'Generated clip') : sk === 'gen' ? (src.type === 'edit' ? 'Generated from a reference' : 'Generated') : sk === 'imp' ? 'Imported' : kindLabel(a)}</span>
      ${src.prompt ? `<div class="prompt">${esc(src.prompt)}</div>` : ''}
      <div class="kv">${kv.map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('')}</div><div class="actions">${acts}</div>`;
    hydrateIcons(box);
    $('#vName', box).onchange = async (e) => { try { S.project = await call('asset:update', P().id, a.id, { name: e.target.value.trim() || a.name }); window.dispatchEvent(new CustomEvent('project')); } catch (er) { toastErr(er); } };
    $$('[data-go]', box).forEach((l) => (l.onclick = () => open(l.dataset.go, ids.includes(l.dataset.go) ? ids : null)));
    const on = (id, f) => { const b = $('#' + id, box); if (b) b.onclick = f; };
    const leave = (f) => () => { close(); f(); };
    on('aRef', leave(() => Generate.useAsRef([a.id]))); on('aReuse', leave(() => Generate.reuse(a)));
    on('aCut', (e) => Library.cutMenu(e.currentTarget, [a.id], (made) => { if (made && made[0]) { ids.splice(i, 0, made[0].id); show(); } }));
    on('aSheet', leave(() => Sheets.show(a.id))); on('aAnim', leave(() => Animate.showSource(a.id))); on('aSlice', leave(() => Slicer.show(a.id)));
    on('aCopy', async () => { await call('asset:copy', P().id, a.id); toast('Copied'); });
    on('aExport', async () => { const d = await call('dialog:folder'); if (!d) return; try { const r = await call('pipe:exportAsset', { project: P().id, asset: a.id, dest: d }); toast('Saved a copy', '', { action: { label: 'Show', run: () => call('shell:reveal', r.files[0]) } }); } catch (e) { toastErr(e); } });
    on('aShow', () => call('asset:reveal', P().id, a.id)); on('aOpen', leave(() => Animate.show(a.id))); on('aExportA', () => Player.exportSheet(a));
    on('aDel', async () => { if (!(await confirmSheet(`Delete “${a.name}”?`, 'Its files go to the Trash.', 'Delete', { danger: true }))) return; try { S.project = await call('asset:remove', P().id, a.id); window.dispatchEvent(new CustomEvent('project')); ids.splice(i, 1); if (!ids.length) close(); else { i = Math.min(i, ids.length - 1); show(); } } catch (e) { toastErr(e); } });
  }
  window.addEventListener('project', () => { if (el && !item()) { ids = ids.filter((x) => assetById(x) || animById(x)); if (!ids.length) close(); else { i = Math.min(i, ids.length - 1); show(); } } });
  return { open, close, isOpen: () => !!el };
})();
