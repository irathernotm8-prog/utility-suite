// Cel — Generate: the results fill the stage at their real shape; the composer floats at the bottom with the prompt,
// reference pictures, and chips for model, shape, count, background, style and the model's own settings.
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
  const BGS = [['none', 'As the prompt says', 'The model decides'], ['transparent', 'See-through', 'Cut out, ready for a game'], ['white', 'Plain white', 'Easy to cut out later'], ['green', 'Green screen', 'For keying'], ['magenta', 'Magenta screen', 'For keying green characters']];
  const HANDLED = new Set(['prompt', 'image_urls', 'image_url', 'start_image_url', 'end_image_url', 'aspect_ratio', 'image_size', 'width', 'height', 'num_images', 'n', 'seed', 'output_format', 'background', 'negative_prompt', 'sync_mode', 'reference_image_urls', 'input_image_url', 'input_image_urls', 'mask_url', 'pdf_url', 'video_url', 'markup_image_url', 'end_user_id']);
  const G = { prompt: '', model: null, aspect: null, w: 1024, h: 1024, count: 1, background: null, refs: [], styles: new Set(), seed: '', negative: '', extra: {}, schema: null, src: 'gen' };
  let built = false;
  const endpoint = () => { const m = modelOf(G.model); if (!m || m.local) return null; return G.refs.length ? m.edit : m.t2i || m.edit; };
  const arIcon = (a, s = 14) => { if (a === 'custom') return `<i class="ar" style="width:${s}px;height:${s}px;border-style:dashed"></i>`; const [w, h] = a.split(':').map(Number); const k = s / Math.max(w, h); return `<i class="ar" style="width:${Math.max(4, w * k)}px;height:${Math.max(4, h * k)}px"></i>`; };

  function render() {
    const el = $('#v-generate'); if (!P()) { el.innerHTML = ''; built = false; return; }
    G.model ||= S.settings.imageModel; G.aspect ||= S.settings.aspect || '1:1'; G.background ||= S.settings.background || 'white';
    if (!built) {
      el.innerHTML = `<div class="content" id="gContent"><div class="content-head"><h2>Pictures</h2><span class="count" id="gCount"></span><span class="grow"></span><div id="gSrc"></div><button class="btn sm" id="gImport" data-icon="upload">Import…</button></div><div id="gGal"></div></div>
        <div class="composer" id="gComp"><div class="refs-row" id="gRefs"></div>
          <textarea id="gPrompt" rows="2" placeholder="Describe what to make — e.g. a fox knight in silver armour with a blue cape, full body, standing, front view"></textarea>
          <div class="bar"><button class="cchip" id="gModelC"></button><button class="cchip" id="gAspC"></button><button class="cchip" id="gCountC"></button><button class="cchip" id="gBgC"></button><button class="cchip" id="gStyleC"></button><button class="cchip" id="gRefC" title="Reference pictures keep a character consistent">${icon('picture', 15)}Reference</button><button class="cchip" id="gMoreC" title="Seed, what to avoid, and this model's own settings">${icon('gear', 15)}</button>
            <div class="go"><div class="est" id="gEst"></div><button class="go-btn" id="gGo" title="Generate (⌘↵)">${icon('sparkle', 16)}Generate</button></div></div></div>`;
      built = true; bind();
    }
    $('#gPrompt').value = G.prompt; grow(); chips(); drawRefs(); modelChanged(); gallery(); hydrateIcons(el);
  }
  function bind() {
    const t = $('#gPrompt'); t.oninput = () => { G.prompt = t.value; grow(); }; t.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) go(); };
    $('#gGo').onclick = go; $('#gImport').onclick = importFiles; dropImport($('#gContent')); dropImport($('#gComp'), (as) => { G.refs.push(...as.filter((a) => a.kind === 'image').map((a) => a.id)); drawRefs(); chips(); modelChanged(); });
    $('#gModelC').onclick = async () => { const id = await Pickers.pickModel({ kind: 'image', current: G.model }); if (id) { G.model = id; chips(); modelChanged(); } };
    $('#gAspC').onclick = (e) => aspectPop(e.currentTarget); $('#gCountC').onclick = (e) => countPop(e.currentTarget); $('#gBgC').onclick = (e) => bgPop(e.currentTarget); $('#gStyleC').onclick = (e) => stylePop(e.currentTarget); $('#gMoreC').onclick = (e) => morePop(e.currentTarget);
    $('#gRefC').onclick = async () => { const r = await pickAssets({ title: 'Reference pictures', multi: true }); if (r) { G.refs.push(...r.map((a) => a.id).filter((id) => !G.refs.includes(id))); drawRefs(); chips(); modelChanged(); } };
  }
  const grow = () => { const t = $('#gPrompt'); if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(200, Math.max(52, t.scrollHeight)) + 'px'; };
  function chips() {
    const m = modelOf(G.model); const bg = BGS.find((b) => b[0] === G.background) || BGS[0];
    $('#gModelC').innerHTML = `<span class="mlogo">${esc(logoText(m))}</span>${esc(m ? m.label : 'Model')}${icon('chevronDown', 13)}`;
    $('#gAspC').innerHTML = `${arIcon(G.aspect)}${G.aspect === 'custom' ? `${G.w}×${G.h}` : G.aspect}`;
    $('#gCountC').innerHTML = `${icon('stack', 15)}×${G.count}`;
    $('#gBgC').innerHTML = `${icon('bg', 15)}${esc(bg[1])}`; $('#gBgC').classList.toggle('on', G.background === 'transparent');
    $('#gStyleC').innerHTML = `${icon('palette', 15)}${G.styles.size ? (G.styles.size === 1 ? esc([...G.styles][0]) : `${G.styles.size} styles`) : 'Style'}`; $('#gStyleC').classList.toggle('on', G.styles.size > 0);
    $('#gRefC').classList.toggle('on', G.refs.length > 0); $('#gRefC').innerHTML = `${icon('picture', 15)}${G.refs.length ? `${G.refs.length} reference${G.refs.length > 1 ? 's' : ''}` : 'Reference'}`;
    $('#gMoreC').classList.toggle('on', !!(G.seed !== '' || G.negative || Object.keys(G.extra).length));
  }
  function drawRefs() {
    $('#gRefs').innerHTML = G.refs.map((id) => { const a = assetById(id); return a ? `<div class="cref" title="${esc(a.name)}"><img src="${a.url}"><button data-rm="${id}" title="Remove">${icon('x', 10)}</button></div>` : ''; }).join('') + (G.refs.length ? `<span class="hint">${modelOf(G.model) && !modelOf(G.model).edit && !modelOf(G.model).local ? 'This model can’t use references.' : 'Kept consistent with these.'}</span>` : '');
    $$('#gRefs [data-rm]').forEach((b) => (b.onclick = () => { G.refs = G.refs.filter((x) => x !== b.dataset.rm); drawRefs(); chips(); modelChanged(); }));
  }
  function aspectPop(anchor) {
    const p = popover(anchor, `<h4>Shape</h4><div class="aspects">${ASPECTS.map((a) => `<button class="aspect ${G.aspect === a ? 'on' : ''}" data-a="${a}">${a === 'custom' ? '<i style="width:16px;height:16px;border-style:dashed"></i>Exact size' : (() => { const [w, h] = a.split(':').map(Number); const s = 24 / Math.max(w, h); return `<i style="width:${Math.max(5, w * s)}px;height:${Math.max(5, h * s)}px"></i>${a}`; })()}</button>`).join('')}</div>
      <div class="two" id="pCustom" style="margin-top:10px" ${G.aspect === 'custom' ? '' : 'hidden'}><label class="field"><span>Width (px)</span><input type="number" id="pW" min="64" max="4096" step="16" value="${G.w}"></label><label class="field"><span>Height (px)</span><input type="number" id="pH" min="64" max="4096" step="16" value="${G.h}"></label></div><p class="hint" style="margin:10px 0 0">If a model can’t make this shape, Cel uses its nearest one and says so.</p>`);
    $$('.aspect', p).forEach((b) => (b.onclick = () => { G.aspect = b.dataset.a; if (G.aspect !== 'custom') { call('settings:set', { aspect: G.aspect }); p.close(); } else { $$('.aspect', p).forEach((x) => x.classList.toggle('on', x === b)); $('#pCustom', p).hidden = false; } chips(); estimate(); }));
    $('#pW', p).oninput = (e) => { G.w = +e.target.value; chips(); estimate(); }; $('#pH', p).oninput = (e) => { G.h = +e.target.value; chips(); estimate(); };
  }
  function countPop(anchor) { const p = popover(anchor, `<h4>How many</h4><div class="seg full">${[1, 2, 3, 4].map((n) => `<button data-n="${n}" class="${G.count === n ? 'on' : ''}">${n}</button>`).join('')}</div><p class="hint" style="margin:10px 0 0">Each one costs the model’s price.</p>`); $$('[data-n]', p).forEach((b) => (b.onclick = () => { G.count = +b.dataset.n; chips(); estimate(); p.close(); })); }
  function bgPop(anchor) { const p = popover(anchor, `<h4>Background</h4>${BGS.map(([k, l, d]) => `<button class="opt ${G.background === k ? 'on' : ''}" data-b="${k}"><div><b>${l}</b><span>${d}</span></div></button>`).join('')}`); $$('[data-b]', p).forEach((b) => (b.onclick = () => { G.background = b.dataset.b; call('settings:set', { background: G.background }); chips(); estimate(); p.close(); })); }
  function stylePop(anchor) {
    const p = popover(anchor, `<h4>Style</h4><div class="styles">${STYLES.map(([l]) => `<button class="pill ${G.styles.has(l) ? 'on' : ''}" data-s="${esc(l)}">${esc(l)}</button>`).join('')}</div><p class="hint" style="margin:10px 0 0">Adds a few words to your prompt. Pick none to write the style yourself.</p>`);
    $$('[data-s]', p).forEach((b) => (b.onclick = () => { G.styles.has(b.dataset.s) ? G.styles.delete(b.dataset.s) : G.styles.add(b.dataset.s); b.classList.toggle('on'); chips(); }));
  }
  function morePop(anchor) {
    const sc = G.schema; const fields = sc ? Object.values(sc.fields).filter((f) => !HANDLED.has(f.name) && f.type !== 'array' && f.type !== 'object') : [];
    const p = popover(anchor, `<h4>More settings</h4><div class="two"><label class="field"><span>Seed</span><input type="number" id="pSeed" placeholder="Random" value="${esc(G.seed)}"></label><label class="field"><span>Avoid</span><input type="text" id="pNeg" placeholder="Only some models" value="${esc(G.negative)}"></label></div>
      ${fields.length ? `<div class="adv">${fields.map((f) => { const v = G.extra[f.name] ?? ''; const lab = `<span title="${esc(f.description)}">${esc(f.title.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()))}</span>`;
        if (f.enum) return `<label class="field">${lab}<select data-x="${f.name}"><option value="">Default${f.default != null ? ` (${esc(f.default)})` : ''}</option>${f.enum.map((o) => `<option ${String(v) === String(o) ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
        if (f.type === 'boolean') return `<label class="field">${lab}<select data-x="${f.name}" data-t="bool"><option value="">Default${f.default != null ? ` (${f.default ? 'on' : 'off'})` : ''}</option><option value="true" ${v === true ? 'selected' : ''}>On</option><option value="false" ${v === false ? 'selected' : ''}>Off</option></select></label>`;
        if (f.type === 'integer' || f.type === 'number') return `<label class="field">${lab}<input type="number" data-x="${f.name}" data-t="num" value="${esc(v)}" placeholder="${f.default != null ? esc(f.default) : ''}"></label>`;
        return `<label class="field">${lab}<input type="text" data-x="${f.name}" value="${esc(v)}" placeholder="${f.default != null ? esc(f.default) : ''}"></label>`; }).join('')}</div><p class="hint" style="margin:8px 0 0">These come from ${esc((modelOf(G.model) || {}).label || 'the model')} itself. Leave them on Default unless you need them.</p>` : ''}`);
    $('#pSeed', p).oninput = (e) => { G.seed = e.target.value; chips(); }; $('#pNeg', p).oninput = (e) => { G.negative = e.target.value; chips(); };
    $$('[data-x]', p).forEach((i) => (i.onchange = () => { const k = i.dataset.x; const v = i.value; if (v === '') delete G.extra[k]; else G.extra[k] = i.dataset.t === 'num' ? +v : i.dataset.t === 'bool' ? v === 'true' : v; chips(); }));
  }
  async function modelChanged() {
    const ep = endpoint(); G.schema = null; drawRefs();
    if (ep && S.settings.hasFalKey !== false) { try { const sc = await call('fal:schema', ep); if (endpoint() !== ep) return; G.schema = sc; } catch (e) { toast('This model isn’t available', e.message, { bad: true }); } }
    estimate();
  }
  async function estimate() {
    const el = $('#gEst'); if (!el) return; const m = modelOf(G.model);
    if (m && m.local) { el.innerHTML = `<b>Free</b><br>on this computer`; return; }
    if (!S.settings.hasFalKey) { el.innerHTML = `<span class="link" id="gKey">Connect fal.ai</span><br>to generate`; $('#gKey').onclick = () => Settings.open('fal'); return; }
    if (G.refs.length && m && !m.edit) { el.innerHTML = `<span style="color:var(--red)">Can’t use references</span>`; return; }
    const ep = endpoint(); const pr = ep ? (await Pickers.prices([{ t2i: ep }]))[ep] : null;
    if (!pr) { el.innerHTML = `${G.count} picture${G.count > 1 ? 's' : ''}<br><span>price not listed</span>`; return; }
    const u = String(pr.unit || ''); const mp = G.aspect === 'custom' ? G.w * G.h / 1e6 : 1.05; const cost = /megapixel/.test(u) ? pr.unit_price * G.count * Math.max(1, mp) : /request|call/.test(u) ? pr.unit_price * Math.ceil(G.count / (G.schema && G.schema.fields.num_images ? 4 : 1)) : pr.unit_price * G.count;
    el.innerHTML = `about <b>${money(cost, cost < 0.1 ? 3 : 2)}</b>${S.balance && S.balance.balance != null ? `<br>${money(S.balance.balance)} left` : ''}`;
  }
  async function go() {
    const styleText = [...G.styles].map((l) => STYLES.find((s) => s[0] === l)[1]).join(', ');
    const prompt = [G.prompt.trim(), styleText].filter(Boolean).join(', '); if (!G.prompt.trim()) { $('#gPrompt').focus(); return toast('Describe what to make first'); }
    const b = $('#gGo'); b.disabled = true; setTimeout(() => (b.disabled = false), 800);
    if (G.src === 'imp') { G.src = 'gen'; gallery(); }
    try {
      const r = await call('pipe:generate', { project: P().id, prompt, model: G.model, aspect: G.aspect === 'custom' ? `${G.w}:${G.h}` : G.aspect, size: G.aspect === 'custom' ? { width: G.w, height: G.h } : undefined, count: G.count, refs: G.refs, background: G.background, seed: G.seed === '' ? undefined : +G.seed, negative: G.negative || undefined, extra: G.extra });
      await reloadProject(); if (r.notes && r.notes.length) toast('Done', r.notes.join(' '));
    } catch (e) { if (!/Stopped/.test(e.message)) toastErr(e); }
  }
  async function importFiles() { const paths = await call('dialog:import'); if (!paths) return; try { await call('pipe:import', { project: P().id, paths }); G.src = 'imp'; await reloadProject(); } catch (e) { toastErr(e); } }
  function gallery() {
    const g = $('#gGal'); if (!g) return; const pics = pictures(); const list = pics.filter((a) => G.src === 'all' || Grid.source(a) === G.src);
    $('#gSrc').innerHTML = Grid.sourceSeg(pics, G.src); $$('#gSrc button').forEach((b) => (b.onclick = () => { G.src = b.dataset.v; gallery(); }));
    $('#gCount').textContent = list.length ? String(list.length) : '';
    const jobs = S.jobs.filter((j) => ['generate', 'cutout', 'sheet'].includes(j.kind) && (j.status === 'running' || j.status === 'failed'));
    Grid.render(g, { items: list, jobs, rowH: 240, onOpen: (id, ids) => Viewer.open(id, ids),
      empty: `<div class="empty"><b>${G.src === 'imp' ? 'Nothing imported yet' : G.src === 'made' ? 'Nothing made in Cel yet' : 'Your pictures land here'}</b>${G.src === 'imp' ? 'Drop pictures here, or use Import.' : 'Describe a character below and press Generate (⌘↵). Drop pictures anywhere to import them.'}</div>` });
  }
  function reuse(a) { const s = a.source || {}; G.prompt = s.prompt || ''; if (s.model && modelOf(s.model)) G.model = s.model; if (s.aspect && ASPECTS.includes(s.aspect)) G.aspect = s.aspect; G.refs = (s.refs || []).filter((id) => assetById(id)); G.styles.clear(); setView('generate'); render(); $('#gPrompt').focus(); }
  function useAsRef(ids) { G.refs = [...new Set([...G.refs, ...ids])]; setView('generate'); render(); $('#gPrompt').focus(); }
  window.addEventListener('project', () => { G.refs = G.refs.filter((id) => assetById(id)); if (S.view === 'generate') { if (!built) render(); else { gallery(); drawRefs(); chips(); } } });
  let lastJobs = '';
  window.addEventListener('jobs', () => { if (S.view !== 'generate' || !built) return; const jobs = S.jobs.filter((j) => ['generate', 'cutout', 'sheet'].includes(j.kind) && (j.status === 'running' || j.status === 'failed')); const k = Grid.jobKey(jobs); if (k === lastJobs) Grid.tick($('#gGal'), jobs); else { lastJobs = k; gallery(); } });
  return { render, reuse, useAsRef, gallery, reset: () => { built = false; } };
})();
