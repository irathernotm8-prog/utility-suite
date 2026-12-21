// Cel — the model picker (Cel's models, your saved ones, Kiln, and a search of every fal.ai model) and the jobs list.
'use strict';
const Pickers = (() => {
  let priceCache = {};
  async function prices(models) {
    const eps = models.flatMap((m) => [m.t2i, m.edit, m.i2v, m.endpoint]).filter((e) => e && !(e in priceCache));
    if (eps.length && S.settings.hasFalKey) { try { Object.assign(priceCache, await call('fal:prices', eps)); } catch {} }
    return priceCache;
  }
  const priceOf = (m) => { const p = priceCache[m.t2i || m.i2v || m.endpoint] || priceCache[m.edit]; return p && p.unit_price != null ? `${money(p.unit_price, p.unit_price < 0.1 ? 3 : 2)} / ${String(p.unit).replace(/s$/, '')}` : m.local ? 'Free' : ''; };
  // pickModel({ kind: 'image'|'video', current }) → model id
  function pickModel({ kind = 'image', current, needsEdit = false } = {}) {
    return new Promise((resolve) => {
      const own = (S.settings.customModels || []).filter((m) => m.kind === kind);
      const base = S.cat.models.filter((m) => m.kind === kind && (!needsEdit || m.edit || m.local));
      const s = sheet(`<div class="sh"><h2>${kind === 'video' ? 'Video model' : 'Picture model'}</h2></div><div class="sb">
        <div class="models-list" id="mlList"></div>
        <details id="mlMore"><summary>${icon('chevronRight', 13)} Any fal.ai model</summary><div class="adv">
          <div class="row"><input type="search" id="mlQ" placeholder="Search fal.ai (e.g. anime, pixel art, sprite)" style="flex:1"><button class="btn sm" id="mlGo" data-icon="search">Search</button></div>
          <div class="models-list" id="mlRes"></div>
          <div class="row"><input type="text" id="mlId" placeholder="Or paste an endpoint id, e.g. fal-ai/flux-2/klein/9b" style="flex:1"><button class="btn sm" id="mlAdd">Use</button></div>
          <p class="hint" style="margin:0">Cel reads the model’s own settings, so new models work right away. <span class="link" id="mlBrowse">Browse fal.ai/models</span></p>
        </div></details>
      </div><div class="sf"><button class="btn" data-close>Cancel</button></div>`, { cls: 'mid', onClose: () => resolve(null) });
      const row = (m, saved) => `<button class="model-row ${m.id === current ? 'on' : ''}" data-id="${esc(m.id)}"><div class="mlogo">${esc(logoText(m))}</div><div class="mi"><b>${esc(m.label)}</b>${(m.tags || []).map((t) => `<span class="tag">${t === 'transparent' ? 'see-through' : t}</span>`).join('')}<span>${esc(m.by)}${m.note ? ' · ' + esc(m.note) : ''}</span></div><span class="price">${priceOf(m)}</span>${saved ? `<span class="icon-btn" data-rm="${esc(m.id)}" title="Forget">${icon('x', 14)}</span>` : ''}</button>`;
      const draw = () => { $('#mlList', s).innerHTML = (own.length ? `<div class="hint" style="padding:4px 8px">Saved</div>${own.map((m) => row(m, true)).join('')}<div class="hint" style="padding:8px 8px 4px">Cel’s models</div>` : '') + base.map((m) => row(m)).join(''); bind($('#mlList', s)); };
      const bind = (root) => root.querySelectorAll('.model-row').forEach((b) => (b.onclick = async (e) => { const rm = e.target.closest('[data-rm]'); if (rm) { e.stopPropagation(); S.settings = await call('settings:set', { customModels: (S.settings.customModels || []).filter((x) => x.id !== rm.dataset.rm) }); own.splice(own.findIndex((x) => x.id === rm.dataset.rm), 1); draw(); return; } resolve(b.dataset.id); s.close(); }));
      const useEndpoint = async (ep, label) => {
        ep = ep.trim().replace(/^fal:/, '').replace(/^https?:\/\/fal\.ai\/models\//, '').replace(/\/(api|playground)$/, ''); if (!/^[\w.-]+\/[\w./-]+$/.test(ep)) return toast('That doesn’t look like an endpoint id', 'It looks like owner/model or owner/model/variant.', { bad: true });
        try { const sc = await call('fal:schema', ep); const imgField = ['image_urls', 'image_url', 'start_image_url', 'input_image_url', 'reference_image_urls'].some((k) => sc.fields[k]);
          const m = kind === 'video' ? { id: 'fal:' + ep, label: label || ep, by: 'fal.ai', kind, i2v: ep, custom: true } : { id: 'fal:' + ep, label: label || ep, by: 'fal.ai', kind, t2i: sc.fields.prompt && !sc.fields.image_urls?.required && !sc.fields.image_url?.required ? ep : null, edit: imgField ? ep : null, custom: true };
          if (kind === 'video' && !imgField) return toast('This model doesn’t take a picture', 'Animate needs an image-to-video model.', { bad: true });
          S.settings = await call('settings:set', { customModels: [...(S.settings.customModels || []).filter((x) => x.id !== m.id), m] }); resolve(m.id); s.close();
        } catch (e) { toastErr(e); }
      };
      const search = async () => { const q = $('#mlQ', s).value.trim(); $('#mlRes', s).innerHTML = `<div class="hint" style="padding:8px">Searching…</div>`; try { const r = await call('fal:search', { q, category: kind === 'video' ? 'image-to-video' : $('#mlQ', s).dataset.cat || '' }); const list = r.models.filter((m) => kind === 'video' ? /video/.test(m.category || '') : /image/.test(m.category || '') && !/video|3d/.test(m.category || '')); $('#mlRes', s).innerHTML = list.length ? list.map((m) => `<button class="model-row" data-ep="${esc(m.endpoint)}" data-label="${esc(m.name)}"><div class="mlogo">${esc((m.endpoint.split('/')[0] || '?').slice(0, 2))}</div><div class="mi"><b>${esc(m.name)}</b><span>${esc(m.endpoint)} · ${esc(m.category || '')}</span></div></button>`).join('') : `<div class="hint" style="padding:8px">Nothing found.</div>`; $$('#mlRes .model-row', s).forEach((b) => (b.onclick = () => useEndpoint(b.dataset.ep, b.dataset.label))); } catch (e) { $('#mlRes', s).innerHTML = `<div class="hint" style="padding:8px;color:var(--bad)">${esc(e.message)}</div>`; } };
      $('#mlGo', s).onclick = search; $('#mlQ', s).onkeydown = (e) => { if (e.key === 'Enter') search(); };
      $('#mlAdd', s).onclick = () => useEndpoint($('#mlId', s).value); $('#mlBrowse', s).onclick = () => call('shell:open', S.info.modelsPage);
      draw(); prices([...base, ...own]).then(draw);
    });
  }
  function modelButton(el, { kind, get, set, needsEdit }) {
    const draw = () => { const m = modelOf(get()); el.innerHTML = `<button class="model-pick"><div class="mlogo">${esc(logoText(m))}</div><div class="mi"><b>${esc(m ? m.label : 'Pick a model')}</b><span>${m ? esc(m.by) + (priceOf(m) ? ' · ' + priceOf(m) : '') : ''}</span></div>${icon('chevronDown', 15)}</button>`; el.firstElementChild.onclick = async () => { const id = await pickModel({ kind, current: get(), needsEdit: needsEdit && needsEdit() }); if (id) { set(id); draw(); } }; };
    draw(); prices(S.cat.models).then(draw); return draw;
  }
  function jobsMenu(anchor) {
    const jobs = S.jobs; const s = sheet(`<div class="sh"><h2>Jobs</h2></div><div class="sb" id="jbList">${jobs.length ? jobs.map((j) => `<div class="model-dl"><div class="mi"><b>${esc(j.title)}</b><span>${j.status === 'running' ? esc(j.msg || 'Working…') : j.status === 'failed' ? `<span style="color:var(--bad)">${esc(j.error || 'Failed')}</span>` : j.status === 'stopped' ? 'Stopped' : 'Done' + (j.result ? ' · ' + esc(j.result) : '')}${j.by && j.by !== 'you' ? ` · by ${esc(j.by)}` : ''}${j.cost ? ` · ${money(j.cost, 3)}` : ''}</span>${j.status === 'running' ? `<div class="progress" style="margin-top:6px"><i style="width:${Math.round(j.progress * 100)}%"></i></div>` : ''}</div>${j.status === 'running' ? `<button class="btn sm" data-stop="${j.id}">Stop</button>` : ''}</div>`).join('') : '<p class="hint">Nothing running. Generations, sheets and animations show up here while they work.</p>'}</div><div class="sf"><button class="btn" data-close>Close</button></div>`, { cls: 'mid' });
    $$('[data-stop]', s).forEach((b) => (b.onclick = async () => { await call('jobs:stop', b.dataset.stop); b.disabled = true; b.textContent = 'Stopping…'; }));
  }
  return { pickModel, modelButton, prices, priceOf, jobsMenu };
})();
