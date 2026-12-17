// Easel — the panels: the tool rail, the brush bar, layers, references & characters, and the Claude tab.
'use strict';

const Panels = (() => {
  const BRUSH_ORDER = ['pencil', 'ink', 'brush', 'marker', 'airbrush', 'watercolor', 'smudge', 'eraser'];
  const KEYS = { pencil: 'P', ink: 'N', brush: 'B', marker: 'K', airbrush: 'A', watercolor: 'W', smudge: 'S', eraser: 'E' };

  function tools() {
    $('#brushTools').innerHTML = BRUSH_ORDER.map((b) => `<button class="tool" data-tool="brush" data-brush="${b}" title="${Core.BRUSHES[b].label} (${KEYS[b]})" data-icon="${b}"></button>`).join('');
    hydrateIcons($('#tools'));
    $$('#tools .tool').forEach((b) => (b.onclick = () => (b.dataset.brush ? setBrush(b.dataset.brush) : setTool(b.dataset.tool))));
    $('#swatch').onclick = () => { $$('#panelTabs button')[0].click(); $('#picker input')?.focus(); };
  }

  // ───────── the bar above the canvas: what the current tool does
  function ctx() {
    const bar = $('#ctxbar'); const L = selLayer();
    if (S.tool === 'brush') {
      const b = S.brush, B = Core.BRUSHES[b];
      bar.innerHTML = `<span class="name">${B.label}</span>
        <label class="ctl">Size <input type="range" id="cSize" min="1" max="300" step="0.5" value="${S.sizes[b]}"><span class="val">${Math.round(S.sizes[b] * 10) / 10}</span></label>
        <label class="ctl">${b === 'smudge' ? 'Strength' : 'Opacity'} <input type="range" id="cOp" min="0.02" max="1" step="0.01" value="${S.opac[b]}"><span class="val">${Math.round(S.opac[b] * 100)}%</span></label>
        <label class="ctl" title="Smooths shaky lines. Higher = steadier, a little behind the pen.">Smoothing <input type="range" id="cSt" min="0" max="0.9" step="0.05" value="${S.stabilizer}"><span class="val">${Math.round(S.stabilizer * 100)}%</span></label>
        <button class="icon-btn ${S.mirror ? 'on' : ''}" id="cMirror" title="Mirror drawing (M)" data-icon="mirror"></button>
        <span class="hint">${L && L.kind === 'ink' ? 'Ink layer: lines stay editable (V to select)' : L && L.kind === 'paint' ? 'Paint layer' : ''}</span>`;
      const sz = $('#cSize'), op = $('#cOp'), st = $('#cSt');
      sz.oninput = () => { S.sizes[b] = +sz.value; sz.nextElementSibling.textContent = Math.round(+sz.value * 10) / 10; requestDraw(); };
      op.oninput = () => { S.opac[b] = +op.value; op.nextElementSibling.textContent = Math.round(+op.value * 100) + '%'; };
      st.oninput = () => { S.stabilizer = +st.value; st.nextElementSibling.textContent = Math.round(+st.value * 100) + '%'; call('settings:set', { stabilizer: S.stabilizer }); };
      $('#cMirror').onclick = () => { S.mirror = !S.mirror; ctx(); requestDraw(); };
    } else if (S.tool === 'fill') {
      bar.innerHTML = `<span class="name">Fill</span>
        <label class="ctl" title="Closes gaps in the line art up to this many pixels">Close gaps <input type="range" id="fGap" min="0" max="20" step="1" value="${S.fill.gap}"><span class="val">${S.fill.gap}px</span></label>
        <label class="ctl">Tolerance <input type="range" id="fTol" min="0" max="160" step="1" value="${S.fill.tolerance}"><span class="val">${S.fill.tolerance}</span></label>
        <span class="hint">Fills what you see; colour goes on ${L && L.kind === 'paint' ? `“${esc(L.name)}”` : 'the paint layer under the ink'}.</span>`;
      $('#fGap').oninput = (e) => { S.fill.gap = +e.target.value; e.target.nextElementSibling.textContent = S.fill.gap + 'px'; };
      $('#fTol').oninput = (e) => { S.fill.tolerance = +e.target.value; e.target.nextElementSibling.textContent = S.fill.tolerance; };
    } else if (S.tool === 'select') {
      const n = S.selStrokes.size;
      bar.innerHTML = `<span class="name">Select lines</span><span class="hint">${n ? `${n} line${n > 1 ? 's' : ''} selected · drag to move · pick a colour to recolour · Delete to remove` : 'Click a line on an ink layer (Shift adds more)'}</span>
        ${n ? `<label class="ctl">Width <input type="range" id="sSize" min="0.5" max="200" step="0.5" value="${firstSel()?.size || 8}"></label><button class="btn sm" id="sAll">Select all on layer</button><button class="btn sm danger" id="sDel">Delete</button>` : `<button class="btn sm" id="sAll">Select all on layer</button>`}`;
      const sAll = $('#sAll'); if (sAll) sAll.onclick = () => { const K = selLayer(); if (K && K.kind === 'ink') { K.strokes.forEach((s) => S.selStrokes.add(s.id)); ctx(); requestDraw(); } };
      const del = $('#sDel'); if (del) del.onclick = () => { Ops.editStrokes(selLayer(), [...S.selStrokes], { delete: true }); S.selStrokes.clear(); ctx(); };
      const sz = $('#sSize'); if (sz) { let first = true; sz.oninput = () => { const K = selLayer(); if (first) { first = false; Ops.editStrokes(K, [...S.selStrokes], { size: +sz.value }); } else { for (const s of K.strokes) if (S.selStrokes.has(s.id)) s.size = +sz.value; Core.redrawLayer(S.doc, K, refImage); requestDraw(); } }; sz.onchange = () => { const K = selLayer(); logOp({ t: 'ink', l: K.id, strokes: K.strokes }); changed({ layer: K.id }); first = true; }; }
    } else if (S.tool === 'pick') bar.innerHTML = `<span class="name">Pick colour</span><span class="hint">Click anywhere on the drawing. Alt-click also picks while drawing.</span>`;
    else bar.innerHTML = `<span class="name">Move the view</span><span class="hint">Drag to move · scroll or pinch to zoom · Space-drag works with any tool</span>`;
    hydrateIcons(bar);
    $$('#tools .tool').forEach((b) => b.classList.toggle('on', b.dataset.tool === S.tool && (S.tool !== 'brush' || b.dataset.brush === S.brush)));
  }
  const firstSel = () => { const L = selLayer(); return L && L.kind === 'ink' ? L.strokes.find((s) => S.selStrokes.has(s.id)) : null; };

  // ───────── layers
  let layT = null; function layersSoon(structure) { clearTimeout(layT); layT = setTimeout(() => layers(), structure ? 0 : 400); }
  let dragId = null;
  function layers() {
    const d = S.doc; const el = $('#layers'); if (!d) { el.innerHTML = ''; return; }
    el.innerHTML = d.layers.slice().reverse().map((L) => `<div class="layer ${L.id === S.sel ? 'on' : ''} ${L.visible ? '' : 'hidden'} ${L.clip ? 'clip' : ''}" data-id="${L.id}" draggable="true">
      <div class="lt"><canvas width="88" height="68"></canvas></div>
      <div class="ln"><b>${esc(L.name)}</b><span>${icon(L.kind === 'ink' ? 'pen' : L.kind === 'paint' ? 'drop' : 'picture', 11)}${L.kind === 'ink' ? `Ink · ${L.strokes.length} line${L.strokes.length === 1 ? '' : 's'}` : L.kind === 'paint' ? 'Paint' : 'Tracing picture'}${L.clip ? ' · clipped' : ''}${L.blend !== 'normal' ? ' · ' + L.blend : ''}${L.opacity < 1 ? ` · ${Math.round(L.opacity * 100)}%` : ''}</span></div>
      ${L.locked ? `<button class="icon-btn" data-act="lock" title="Unlock">${icon('lock', 15)}</button>` : ''}
      <button class="icon-btn" data-act="vis" title="${L.visible ? 'Hide' : 'Show'}">${icon(L.visible ? 'eye' : 'eyeOff', 15)}</button></div>`).join('');
    el.querySelectorAll('.layer').forEach((row) => {
      const L = Core.layerById(d, row.dataset.id); const c = row.querySelector('canvas'); const g = c.getContext('2d'); const k = Math.min(88 / d.w, 68 / d.h); g.drawImage(L.canvas, (88 - d.w * k) / 2, (68 - d.h * k) / 2, d.w * k, d.h * k);
      row.onclick = (e) => { const a = e.target.closest('[data-act]'); if (a) { if (a.dataset.act === 'vis') Ops.updateLayer(L, { visible: !L.visible }); if (a.dataset.act === 'lock') Ops.updateLayer(L, { locked: false }); return; } if (S.sel !== L.id) { S.sel = L.id; S.selStrokes.clear(); layers(); ctx(); requestDraw(); } };
      row.ondblclick = async (e) => { if (e.target.closest('[data-act]')) return; const v = await ask('Rename layer', [{ label: 'Name', value: L.name }], 'Rename'); if (v && v[0].trim()) Ops.updateLayer(L, { name: v[0].trim() }); };
      row.oncontextmenu = (e) => { e.preventDefault(); S.sel = L.id; layers(); layerMenu({ x: e.clientX, y: e.clientY, getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX + 190, bottom: e.clientY }) }); };
      row.ondragstart = () => { dragId = L.id; }; row.ondragover = (e) => { e.preventDefault(); row.classList.add('drag-over'); }; row.ondragleave = () => row.classList.remove('drag-over');
      row.ondrop = (e) => { e.preventDefault(); row.classList.remove('drag-over'); if (dragId && dragId !== L.id) Ops.updateLayer(Core.layerById(d, dragId), { position: `above:${L.id}` }); dragId = null; };
    });
    props();
  }
  function props() {
    const L = selLayer(); const el = $('#layerProps'); if (!L) { el.innerHTML = ''; return; }
    el.innerHTML = `<span>Opacity</span><input type="range" id="lpOp" min="0" max="1" step="0.01" value="${L.opacity}"><span class="val">${Math.round(L.opacity * 100)}%</span>
      <span>Blend</span><select id="lpBlend">${Object.keys(Core.BLENDS).map((b) => `<option ${b === L.blend ? 'selected' : ''}>${b}</option>`).join('')}</select><span></span>`;
    let first = true; const op = $('#lpOp');
    op.oninput = () => { if (first) { record([], 'Opacity'); first = false; } L.opacity = +op.value; op.nextElementSibling.textContent = Math.round(L.opacity * 100) + '%'; requestDraw(); };
    op.onchange = () => { first = true; logOp({ t: 'layers', meta: layerMeta(), w: S.doc.w, h: S.doc.h, bg: S.doc.background }); changed({ structure: false }); layersSoon(); };
    $('#lpBlend').onchange = (e) => Ops.updateLayer(L, { blend: e.target.value });
  }
  function layerMenu(anchor) {
    const L = selLayer(); if (!L) return;
    menu(anchor, [
      { label: 'Rename…', icon: 'pen', run: async () => { const v = await ask('Rename layer', [{ label: 'Name', value: L.name }], 'Rename'); if (v && v[0].trim()) Ops.updateLayer(L, { name: v[0].trim() }); } },
      { label: 'Duplicate', icon: 'dup', run: () => Ops.duplicateLayer(L) },
      { label: L.locked ? 'Unlock' : 'Lock', icon: 'lock', run: () => Ops.updateLayer(L, { locked: !L.locked }) },
      { label: 'Move up', icon: 'up', run: () => Ops.updateLayer(L, { position: 'up' }) }, { label: 'Move down', icon: 'down', run: () => Ops.updateLayer(L, { position: 'down' }) },
      ...(L.kind !== 'image' ? [{ label: L.clip ? 'Stop clipping' : 'Clip to layer below', icon: 'drop', run: () => Ops.updateLayer(L, { clip: !L.clip }) }, { label: 'Merge down', icon: 'merge', run: () => { try { Ops.mergeDown(L); } catch (e) { toast(e.message); } } }] : []),
      '-', { label: 'Clear', icon: 'x', run: () => Ops.clearLayer(L) }, { label: 'Delete layer', icon: 'trash', danger: true, run: () => Ops.deleteLayer(L) },
    ]);
  }
  $('#addInk').onclick = () => Ops.addLayer({ kind: 'ink' });
  $('#addPaint').onclick = () => Ops.addLayer({ kind: 'paint' });
  $('#layerMore').onclick = (e) => layerMenu(e.currentTarget);

  function rememberColor(c) {
    const r = [c, ...(S.settings.recentColors || []).filter((x) => x.toLowerCase() !== c.toLowerCase())].slice(0, 18);
    if (r.join() === (S.settings.recentColors || []).join()) return; S.settings.recentColors = r; call('settings:set', { recentColors: r }); Picker.swatches();
  }

  // ───────── references & characters
  async function refs() {
    const el = $('#tab-refs'); const d = S.doc; if (!d) { el.innerHTML = ''; return; }
    const chars = await call('chars:list').catch(() => []);
    el.innerHTML = `<div class="sect"><div class="sect-head"><b>References</b><span class="grow"></span><button class="btn sm" id="refAdd">${icon('plus', 14)}Add pictures</button></div>
      ${d.refs.length ? `<div class="refs">${d.refs.map((r) => `<div class="ref" data-f="${esc(r.file)}"><img alt=""><div class="rn">${esc(r.name)}</div><div class="ra">
        <button class="icon-btn" data-act="trace" title="Place on the canvas to trace">${icon('picture', 15)}</button>
        <button class="icon-btn" data-act="face" title="Find the face (for caricatures)">${icon('face', 15)}</button>
        <button class="icon-btn" data-act="pick" title="Pick colours from it">${icon('pipette', 15)}</button>
        <button class="icon-btn" data-act="rm" title="Remove">${icon('trash', 15)}</button></div></div>`).join('')}</div>`
      : `<div class="empty">Drop photos or pictures here.<br>Trace them, pick colours from them, or let Claude find a face for a caricature.</div>`}</div>
      <div class="sect"><div class="sect-head"><b>Characters</b><span class="grow"></span><button class="btn sm" id="charSave" title="Save this drawing as a character">Save as character</button></div>
      ${chars.length ? `<div class="refs">${chars.map((c) => `<div class="ref" data-c="${esc(c.name)}">${c.sheetUrl ? `<img src="${esc(c.sheetUrl)}" alt="">` : ''}<div class="rn"><b>${esc(c.name)}</b></div><div class="ra"><button class="icon-btn" data-act="cref" title="Add as a reference">${icon('plus', 15)}</button><span class="grow"></span></div></div>`).join('')}</div>`
      : `<p class="hint">Saved characters keep their look (description, palette and a picture) so Claude can draw them again on model in any drawing.</p>`}</div>`;
    for (const r of d.refs) { const img = el.querySelector(`.ref[data-f="${CSS.escape(r.file)}"] img`); loadRefImage(r.file).then((im) => { img.src = im.src; }).catch(() => {}); }
    el.querySelector('#refAdd').onclick = async () => { const files = await call('dialog:pictures'); if (files) for (const f of files) await addRefFile(f); };
    el.querySelectorAll('.ref[data-f]').forEach((row) => {
      const r = d.refs.find((x) => x.file === row.dataset.f);
      row.querySelector('img').onclick = () => { const sh = sheet(`<div class="sb viewer" style="padding:16px"><img src="${esc(row.querySelector('img').src)}"></div><div class="sf"><button class="btn" data-close>Close</button></div>`); sh.style.width = '760px'; };
      row.onclick = async (e) => {
        const a = e.target.closest('[data-act]'); if (!a) return;
        if (a.dataset.act === 'trace') { Ops.placeReference(r, {}); toast('Placed for tracing', 'A see-through picture layer, left out of exports.'); }
        if (a.dataset.act === 'face') { if (S.showFace && S.showFace.file === r.file) { S.showFace = null; requestDraw(); return; } try { toast('Looking for a face…'); const f = await Face.find(r); S.showFace = f.placed ? f : null; requestDraw(); toast(f ? 'Found a face' : 'No face found', f ? (f.placed ? 'Points are shown on the canvas.' : 'Place it for tracing to see the points on the canvas.') : ''); } catch (err) { toast('Couldn’t look for a face', err.message, 'bad'); } }
        if (a.dataset.act === 'pick') { const sh = sheet(`<div class="sh"><h2>Pick colours from ${esc(r.name)}</h2></div><div class="sb"><canvas id="rp" style="width:100%;border-radius:10px;cursor:crosshair"></canvas><p class="hint">Click to pick. The colour is added to your recent colours.</p></div><div class="sf"><button class="btn" data-close>Done</button></div>`); sh.style.width = '620px'; const im = refImage(r.file); const c = sh.querySelector('#rp'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); c.onclick = (ev) => { const b = c.getBoundingClientRect(); const p = c.getContext('2d').getImageData(Math.floor((ev.clientX - b.left) / b.width * c.width), Math.floor((ev.clientY - b.top) / b.height * c.height), 1, 1).data; const hx = Core.toHex(p[0], p[1], p[2]); setColor(hx); rememberColor(hx); }; }
        if (a.dataset.act === 'rm') { d.refs = d.refs.filter((x) => x !== r); for (const L of d.layers.filter((l) => l.kind === 'image' && l.image && l.image.ref === r.file)) Ops.deleteLayer(L); scheduleSave(); refs(); }
      };
    });
    el.querySelector('#charSave').onclick = async () => { const v = await ask('Save as a character', [{ label: 'Name', placeholder: 'e.g. Fibi the fox' }, { label: 'How to draw them (shapes, proportions, outfit)', long: true }], 'Save'); if (!v || !v[0].trim()) return; await call('chars:save', { name: v[0].trim(), description: v[1], sheet: Core.composite(S.doc, null, { skipTrace: true }).toDataURL('image/png') }); toast('Character saved'); refs(); };
    el.querySelectorAll('[data-act="cref"]').forEach((b) => (b.onclick = async (e) => { const name = e.target.closest('.ref').dataset.c; const c = await call('chars:get', name); if (!c.sheetData) return; const file = await call('refs:addData', S.doc.id, c.name, c.sheetData); S.doc.refs.push({ id: Core.uid('r'), file, name: c.name }); scheduleSave(); refs(); }));
  }
  async function addRefFile(f) {
    const file = await call('refs:add', S.doc.id, f); const name = f.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    const r = { id: Core.uid('r'), file, name }; S.doc.refs.push(r); try { await loadRefImage(file); } catch { toast('Couldn’t read that picture', name, 'bad'); }
    scheduleSave(); if (!$('#tab-refs').hidden) refs(); return r;
  }

  // ───────── Claude tab: connections + Ask
  let askLog = [];
  async function aiTab() {
    const el = $('#tab-ai'); let st = null; try { st = await call('connectors:status'); } catch {}
    const row = (key, name, sub, btn) => { const s = st && st[key]; const on = s && s.added; return `<div class="conn"><div class="cn"><b>${name}</b><span>${sub}</span></div>${on ? '<span class="badge ok">Added</span>' : ''}<button class="btn sm" data-conn="${key}">${on ? 'Re-add' : btn}</button></div>`; };
    el.innerHTML = `<div class="sect"><div class="sect-head"><b>Draw with Claude</b></div>
      <p class="hint" style="margin:0 0 6px">Add Easel to Claude or Codex, then ask for a drawing there, or right here. You’ll watch it draw stroke by stroke, and every line stays editable.</p>
      ${row('desktop', 'Claude Desktop', 'Restart Claude after adding', 'Add')}${row('code', 'Claude Code', st && st.code.installed ? 'Found on this computer' : 'Not found', 'Add')}${row('codex', 'Codex', st && st.codex.installed ? 'Found on this computer' : 'Not found', 'Add')}
      <div class="hint">${st && st.bridge.connected ? `Connected: ${esc(st.bridge.client || 'Claude')}` : 'Not connected right now'}</div></div>
      <div class="ask-log" id="askLog"></div>
      <div class="ideas">${['Draw a cute cartoon fox mascot waving', 'Ink my sketch cleanly on a new layer', 'Colour my line art with soft shading', 'Make a caricature from my reference photo', 'Turn this character into a 3-pose sticker sheet'].map((t) => `<button class="idea">${t}</button>`).join('')}</div>
      <div class="ask-box"><textarea id="askIn" placeholder="Ask Claude to draw something…"></textarea><div class="row" style="margin-top:8px"><span class="hint grow" id="askWho"></span><button class="btn sm" id="askStop" hidden>${icon('stop', 14)}Stop</button><button class="btn primary sm" id="askGo">${icon('send', 14)}Draw</button></div></div>`;
    el.querySelectorAll('[data-conn]').forEach((b) => (b.onclick = async () => { b.disabled = true; try { await call('connectors:' + b.dataset.conn); toast('Added', b.dataset.conn === 'desktop' ? 'Restart Claude Desktop to see Easel’s tools.' : 'Easel’s tools are ready.'); } catch (e) { toast('Couldn’t add it', e.message, 'bad'); } aiTab(); }));
    el.querySelectorAll('.idea').forEach((b) => (b.onclick = () => { $('#askIn').value = b.textContent; $('#askIn').focus(); }));
    $('#askGo').onclick = askGo; $('#askIn').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) askGo(); };
    $('#askStop').onclick = () => call('ask:stop');
    call('ai:status').then((a) => { $('#askWho').textContent = a.claude ? 'Uses Claude Code on this computer' : a.codex ? 'Uses Codex on this computer' : 'Needs Claude Code or Codex installed (or use Claude Desktop with Easel added)'; }).catch(() => {});
    renderLog();
  }
  function renderLog() { const el = $('#askLog'); if (!el) return; el.innerHTML = askLog.map((m) => (m.kind === 'tool' ? `<div class="msg tool">${icon('sparkle', 12)}${esc(m.text)}</div>` : `<div class="msg ${m.kind}">${esc(m.text)}</div>`)).join(''); el.scrollTop = el.scrollHeight; }
  async function askGo() {
    const t = $('#askIn').value.trim(); if (!t) return; $('#askIn').value = ''; askLog.push({ kind: 'me', text: t }); renderLog();
    $('#askGo').disabled = true; $('#askStop').hidden = false;
    try { const L = selLayer(); const r = await call('ask:start', t, { name: S.doc && S.doc.name, selection: L && L.name }); if (r && r.text) askLog.push({ kind: 'ai', text: r.text }); }
    catch (e) { askLog.push({ kind: 'err', text: e.message }); }
    $('#askGo').disabled = false; $('#askStop').hidden = true; renderLog();
  }
  E.on('ask:event', (ev) => { if (ev.kind === 'tool') askLog.push({ kind: 'tool', text: ev.name.replace(/_/g, ' ') }); else askLog.push({ kind: 'ai', text: ev.text }); askLog = askLog.slice(-80); renderLog(); });

  // tabs
  $$('#panelTabs button').forEach((b) => (b.onclick = () => { $$('#panelTabs button').forEach((x) => x.classList.toggle('on', x === b)); for (const t of ['paint', 'refs', 'ai']) $('#tab-' + t).hidden = t !== b.dataset.tab; if (b.dataset.tab === 'refs') refs(); if (b.dataset.tab === 'ai') aiTab(); }));

  function all() { ctx(); layers(); if (!$('#tab-refs').hidden) refs(); }
  return { tools, ctx, layers, layersSoon, props, rememberColor, refs, addRefFile, aiTab, all };
})();
