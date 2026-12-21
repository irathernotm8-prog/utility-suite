// Cel — Generate: a prompt, any model, any aspect ratio, reference pictures, see-through backgrounds, and the model's own
// extra settings. Results land in the project as they arrive.
'use strict';
const Generate = (() => {
  const STYLES = [
    ['Game character', 'stylised 2D game character art, full body, clean silhouette, readable shapes'],
    ['Side-view sprite', '2D side-scroller game sprite, full body, side view facing right'],
    ['Concept art', 'character concept art, painterly rendering, design sheet quality'],
    ['Anime', 'anime style, clean line art, cel shading'],
    ['Chibi', 'chibi style, big head small body, cute proportions'],
    ['Cartoon', 'bold cartoon style, thick outlines, flat colours'],
    ['Painterly', 'hand-painted look, visible brush strokes'],
    ['Flat vector', 'flat vector illustration, simple shapes, no gradients'],
    ['Pixel art', 'pixel art, crisp pixels, limited palette'],
    ['Isometric', 'isometric view, 2:1 isometric projection'],
  ];
  const ASPECTS = ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16', '21:9', '4:1', 'custom'];
  const HANDLED = new Set(['prompt', 'image_urls', 'image_url', 'start_image_url', 'end_image_url', 'aspect_ratio', 'image_size', 'width', 'height', 'num_images', 'n', 'seed', 'output_format', 'background', 'negative_prompt', 'sync_mode', 'reference_image_urls', 'input_image_url', 'input_image_urls', 'mask_url', 'pdf_url', 'video_url', 'markup_image_url', 'end_user_id']);
  const G = { prompt: '', model: null, aspect: null, w: 1024, h: 1024, count: 1, background: null, refs: [], styles: new Set(), seed: '', negative: '', extra: {}, schema: null, schemaFor: null };
  let built = false;

  function endpoint() { const m = modelOf(G.model); if (!m || m.local) return null; return G.refs.length ? m.edit : m.t2i || m.edit; }
  function render() {
    const el = $('#v-generate'); if (!P()) { el.innerHTML = ''; return; }
    G.model ||= S.settings.imageModel; G.aspect ||= S.settings.aspect || '1:1'; G.background ||= S.settings.background || 'white';
    if (!built) {
      el.innerHTML = `<aside class="side">
        <div class="sect"><h3>Prompt</h3><textarea class="prompt" id="gPrompt" placeholder="A fox knight in silver armour with a blue cape, full body, standing, front view"></textarea>
          <div class="styles" id="gStyles" style="margin-top:8px"></div></div>
        <div class="sect"><h3>Reference pictures<span class="grow"></span><span class="mini mut" style="text-transform:none;letter-spacing:0;font-weight:500">keeps a character consistent</span></h3><div class="refs" id="gRefs"></div></div>
        <div class="sect"><h3>Model</h3><div id="gModel"></div><div id="gModelNote" class="hint" style="margin-top:6px"></div></div>
        <div class="sect"><h3>Shape</h3><div class="aspects" id="gAspects"></div><div id="gCustom" class="two" style="margin-top:8px" hidden><label class="field"><span>Width</span><input type="number" id="gW" min="64" max="4096" step="16"></label><label class="field"><span>Height</span><input type="number" id="gH" min="64" max="4096" step="16"></label></div></div>
        <div class="sect"><div class="two"><div class="field"><span>How many</span><div class="seg full" id="gCount">${[1, 2, 3, 4].map((n) => `<button data-n="${n}">${n}</button>`).join('')}</div></div>
          <div class="field"><span>Background</span><select id="gBg"><option value="none">As the prompt says</option><option value="transparent">See-through</option><option value="white">Plain white</option><option value="green">Green screen</option><option value="magenta">Magenta screen</option></select></div></div></div>
        <div class="sect"><details id="gAdv"><summary>${icon('chevronRight', 13)} More settings</summary><div class="adv"><div class="two"><label class="field"><span>Seed</span><input type="number" id="gSeed" placeholder="Random"></label><label class="field"><span>Avoid</span><input type="text" id="gNeg" placeholder="Only some models"></label></div><div id="gExtra" class="adv"></div></div></details></div>
        <div class="foot"><div class="est" id="gEst"></div><button class="btn primary big" id="gGo" data-icon="sparkle">Generate</button></div>
      </aside>
      <div class="content" id="gContent"><div class="content-head"><h2>Pictures</h2><span class="grow"></span><button class="btn sm" id="gImport" data-icon="upload">Import…</button></div><div class="gallery" id="gGal"></div></div>`;
      built = true; bind();
    }
    $('#gPrompt').value = G.prompt; drawStyles(); drawRefs(); drawAspects(); drawCount(); $('#gBg').value = G.background; Pickers.modelButton($('#gModel'), { kind: 'image', get: () => G.model, set: (id) => { G.model = id; modelChanged(); } }); modelChanged(); gallery(); hydrateIcons(el);
  }
  function bind() {
    $('#gPrompt').oninput = (e) => { G.prompt = e.target.value; }; $('#gPrompt').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); };
    $('#gBg').onchange = (e) => { G.background = e.target.value; call('settings:set', { background: G.background }); estimate(); };
    $('#gW').oninput = (e) => { G.w = +e.target.value; estimate(); }; $('#gH').oninput = (e) => { G.h = +e.target.value; estimate(); };
    $('#gSeed').oninput = (e) => { G.seed = e.target.value; }; $('#gNeg').oninput = (e) => { G.negative = e.target.value; };
    $('#gGo').onclick = go; $('#gImport').onclick = importFiles; dropImport($('#gContent')); dropImport($('#gRefs'), (as) => { G.refs.push(...as.filter((a) => a.kind === 'image').map((a) => a.id)); drawRefs(); modelChanged(); });
  }
  function drawStyles() { $('#gStyles').innerHTML = STYLES.map(([l]) => `<button class="pill ${G.styles.has(l) ? 'on' : ''}" data-s="${esc(l)}">${esc(l)}</button>`).join(''); $$('#gStyles .pill').forEach((b) => (b.onclick = () => { G.styles.has(b.dataset.s) ? G.styles.delete(b.dataset.s) : G.styles.add(b.dataset.s); drawStyles(); })); }
  function drawRefs() {
    $('#gRefs').innerHTML = G.refs.map((id) => { const a = assetById(id); return a ? `<div class="ref" title="${esc(a.name)}"><img src="${a.url}"><button class="x" data-rm="${id}">${icon('x', 11)}</button></div>` : ''; }).join('') + `<div class="ref add" id="gAddRef" title="Add reference pictures">${icon('plus', 20)}</div>`;
    $$('#gRefs [data-rm]').forEach((b) => (b.onclick = () => { G.refs = G.refs.filter((x) => x !== b.dataset.rm); drawRefs(); modelChanged(); }));
    $('#gAddRef').onclick = async () => { const r = await pickAssets({ title: 'Reference pictures', multi: true }); if (r) { G.refs.push(...r.map((a) => a.id).filter((id) => !G.refs.includes(id))); drawRefs(); modelChanged(); } };
  }
  function drawAspects() {
    $('#gAspects').innerHTML = ASPECTS.map((a) => { if (a === 'custom') return `<button class="aspect ${G.aspect === 'custom' ? 'on' : ''}" data-a="custom"><i style="width:14px;height:14px;border-style:dashed"></i>Custom</button>`; const [w, h] = a.split(':').map(Number); const s = 22 / Math.max(w, h); return `<button class="aspect ${G.aspect === a ? 'on' : ''}" data-a="${a}"><i style="width:${Math.max(5, w * s)}px;height:${Math.max(5, h * s)}px"></i>${a}</button>`; }).join('');
    $$('#gAspects .aspect').forEach((b) => (b.onclick = () => { G.aspect = b.dataset.a; if (G.aspect !== 'custom') call('settings:set', { aspect: G.aspect }); drawAspects(); estimate(); }));
    $('#gCustom').hidden = G.aspect !== 'custom'; $('#gW').value = G.w; $('#gH').value = G.h;
  }
  function drawCount() { $$('#gCount button').forEach((b) => { b.classList.toggle('on', +b.dataset.n === G.count); b.onclick = () => { G.count = +b.dataset.n; drawCount(); estimate(); }; }); }
  async function modelChanged() {
    const m = modelOf(G.model); const note = $('#gModelNote'); const ep = endpoint();
    note.textContent = m && m.local ? 'Runs on this computer through Kiln. Free.' : G.refs.length && m && !m.edit ? `${m.label} can’t use reference pictures. Pick another model or remove them.` : !G.refs.length && m && !m.t2i ? `${m.label} needs a reference picture.` : m && m.note ? m.note : '';
    $('#gExtra').innerHTML = ''; G.schema = null;
    if (ep && S.settings.hasFalKey !== false) { try { const sc = await call('fal:schema', ep); if (endpoint() !== ep) return; G.schema = sc; G.schemaFor = ep; extraFields(sc); } catch (e) { note.innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; } }
    estimate();
  }
  function extraFields(sc) {
    const fields = Object.values(sc.fields).filter((f) => !HANDLED.has(f.name) && f.type !== 'array' && f.type !== 'object');
    $('#gExtra').innerHTML = fields.length ? fields.map((f) => { const v = G.extra[f.name] ?? ''; const lab = `<span title="${esc(f.description)}">${esc(f.title.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))}</span>`;
      if (f.enum) return `<label class="field">${lab}<select data-x="${f.name}"><option value="">Default${f.default != null ? ` (${esc(f.default)})` : ''}</option>${f.enum.map((o) => `<option ${String(v) === String(o) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
      if (f.type === 'boolean') return `<label class="field">${lab}<select data-x="${f.name}" data-t="bool"><option value="">Default${f.default != null ? ` (${f.default ? 'on' : 'off'})` : ''}</option><option value="true" ${v === true ? 'selected' : ''}>On</option><option value="false" ${v === false ? 'selected' : ''}>Off</option></select></label>`;
      if (f.type === 'integer' || f.type === 'number') return `<label class="field">${lab}<input type="number" data-x="${f.name}" data-t="num" value="${esc(v)}" placeholder="${f.default != null ? esc(f.default) : ''}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''}></label>`;
      return `<label class="field">${lab}<input type="text" data-x="${f.name}" value="${esc(v)}" placeholder="${f.default != null ? esc(f.default) : ''}"></label>`; }).join('') + '<p class="hint" style="margin:0">These come from the model itself. Leave them on Default unless you need them.</p>' : '';
    $$('#gExtra [data-x]').forEach((i) => (i.onchange = () => { const k = i.dataset.x; let v = i.value; if (v === '') delete G.extra[k]; else G.extra[k] = i.dataset.t === 'num' ? +v : i.dataset.t === 'bool' ? v === 'true' : v; }));
  }
  async function estimate() {
    const el = $('#gEst'); if (!el) return; const m = modelOf(G.model);
    if (m && m.local) { el.innerHTML = `<b>Free</b> · on this computer`; return; }
    if (!S.settings.hasFalKey) { el.innerHTML = `<span class="link" id="gKey">Add your fal.ai key</span> to generate`; $('#gKey').onclick = () => Settings.open('fal'); return; }
    const ep = endpoint(); const pr = ep ? (await Pickers.prices([{ t2i: ep }]))[ep] : null;
    const notes = []; if (G.background === 'transparent' && G.schema && !(G.schema.fields.background && (G.schema.fields.background.enum || []).includes('transparent'))) notes.push('cut out after');
    if (!pr) { el.innerHTML = `${G.count} picture${G.count > 1 ? 's' : ''}${notes.length ? ' · ' + notes.join(', ') : ''}<br><span class="mut">price not listed</span>`; return; }
    const u = String(pr.unit || ''); const mp = G.aspect === 'custom' ? G.w * G.h / 1e6 : 1.05; const cost = /megapixel/.test(u) ? pr.unit_price * G.count * Math.max(1, mp) : /request|call/.test(u) ? pr.unit_price * Math.ceil(G.count / (G.schema && G.schema.fields.num_images ? 4 : 1)) : pr.unit_price * G.count;
    el.innerHTML = `About <b>${money(cost, cost < 0.1 ? 3 : 2)}</b> · ${G.count} picture${G.count > 1 ? 's' : ''}${notes.length ? ' · ' + notes.join(', ') : ''}${S.balance && S.balance.balance != null ? `<br><span class="mut">${money(S.balance.balance)} left on fal.ai</span>` : ''}`;
  }
  async function go() {
    const styleText = [...G.styles].map((l) => STYLES.find((s) => s[0] === l)[1]).join(', ');
    const prompt = [G.prompt.trim(), styleText].filter(Boolean).join(', '); if (!G.prompt.trim()) { $('#gPrompt').focus(); return toast('Write a prompt first'); }
    const b = $('#gGo'); b.disabled = true; setTimeout(() => (b.disabled = false), 800);
    try {
      const r = await call('pipe:generate', { project: P().id, prompt, model: G.model, aspect: G.aspect === 'custom' ? `${G.w}:${G.h}` : G.aspect, size: G.aspect === 'custom' ? { width: G.w, height: G.h } : undefined, count: G.count, refs: G.refs, background: G.background, seed: G.seed === '' ? undefined : +G.seed, negative: G.negative || undefined, extra: G.extra });
      await reloadProject(); if (r.notes && r.notes.length) toast('Done', r.notes.join(' '));
    } catch (e) { if (!/Stopped/.test(e.message)) toastErr(e); }
  }
  async function importFiles() { const paths = await call('dialog:import'); if (!paths) return; try { await call('pipe:import', { project: P().id, paths }); await reloadProject(); } catch (e) { toastErr(e); } }
  function gallery() {
    const g = $('#gGal'); if (!g) return; const jobs = S.jobs.filter((j) => ['generate', 'cutout', 'sheet'].includes(j.kind) && (j.status === 'running' || j.status === 'failed'));
    const pics = pictures().slice(0, 120);
    g.innerHTML = jobs.map((j) => `<div class="tile job"><div class="th"><div class="job-card ${j.status === 'failed' ? 'bad' : ''}">${j.status === 'running' ? '<div class="spin"></div>' : icon('info', 26)}<span>${esc(j.status === 'failed' ? j.error : j.msg || 'Starting…')}</span>${j.status === 'running' ? `<div class="progress"><i style="width:${Math.round(j.progress * 100)}%"></i></div><button class="btn sm" data-stop="${j.id}">Stop</button>` : ''}</div></div><div class="meta"><b>${esc(j.title)}</b><span>${j.by && j.by !== 'you' ? 'by ' + esc(j.by) : j.status === 'failed' ? 'Failed' : 'Working…'}</span></div></div>`).join('')
      + (pics.length ? pics.map((a) => tile(a)).join('') : jobs.length ? '' : `<div class="empty" style="grid-column:1/-1"><b>No pictures yet</b>Write a prompt and press Generate (⌘↵), or drop pictures here to import them.</div>`);
    $$('[data-stop]', g).forEach((b) => (b.onclick = () => call('jobs:stop', b.dataset.stop)));
    $$('.tile[data-id]', g).forEach((t) => (t.onclick = () => Library.detailSheet(t.dataset.id)));
  }
  const tile = (a) => `<div class="tile" data-id="${a.id}"><div class="th"><img src="${a.url}" loading="lazy"></div>${a.source && a.source.type !== 'generate' ? `<span class="badge-k">${esc(kindLabel(a))}</span>` : ''}<div class="meta"><b>${esc(a.name)}</b><span>${esc(a.source?.modelLabel || kindLabel(a))} · ${a.w}×${a.h}${a.cost ? ' · ' + money(a.cost, 3) : ''}</span></div></div>`;
  // reuse a picture's settings (from its detail sheet)
  function reuse(a) { const s = a.source || {}; G.prompt = s.prompt || ''; if (s.model && modelOf(s.model)) G.model = s.model; if (s.aspect && ASPECTS.includes(s.aspect)) G.aspect = s.aspect; G.refs = (s.refs || []).filter((id) => assetById(id)); G.styles.clear(); setView('generate'); render(); }
  function useAsRef(ids) { G.refs = [...new Set([...G.refs, ...ids])]; setView('generate'); render(); }
  window.addEventListener('project', () => { G.refs = G.refs.filter((id) => assetById(id)); if (S.view === 'generate') { if (!built) render(); else { gallery(); drawRefs(); } } });
  window.addEventListener('jobs', () => { if (S.view === 'generate') gallery(); });
  return { render, reuse, useAsRef, gallery, tile, reset: () => { built = false; } };
})();
