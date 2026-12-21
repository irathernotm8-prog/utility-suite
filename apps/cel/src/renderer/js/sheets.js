// Cel — Characters: one picture → a turnaround, expression or pose sheet, cut into a picture per view.
'use strict';
const Sheets = (() => {
  const C = { src: null, kind: 'turnaround', views: null, mode: 'one', model: null, background: 'white', prompt: '', name: '' };
  function render() {
    const el = $('#v-sheets'); if (!P()) { el.innerHTML = ''; return; }
    C.model ||= S.settings.imageModel; C.views ||= S.cat.sheets[C.kind].views.slice();
    if (C.src && !assetById(C.src)) C.src = null; if (!C.src) { const c = pictures().find((a) => a.transparent && !a.group) || pictures().find((a) => !a.group); C.src = c ? c.id : null; }
    el.innerHTML = `<aside class="side">
      <div class="sect"><h3>Character</h3><div id="cSrc"></div><p class="hint" style="margin:8px 0 0">Use a clear, full-body picture. A plain or see-through background works best.</p></div>
      <div class="sect"><h3>Sheet</h3><div class="seg full" id="cKind">${Object.entries(S.cat.sheets).map(([k, v]) => `<button data-k="${k}" class="${C.kind === k ? 'on' : ''}">${v.label}</button>`).join('')}<button data-k="custom" class="${C.kind === 'custom' ? 'on' : ''}">Custom</button></div>
        <div class="field" style="margin-top:10px"><span>${C.kind === 'expressions' ? 'Expressions' : C.kind === 'poses' ? 'Poses' : 'Views'} in order</span><div class="views-edit" id="cViews"></div></div>
        ${C.kind === 'custom' ? '' : ''}<label class="field" style="margin-top:10px"><span>${C.kind === 'custom' ? 'Prompt for the whole sheet' : 'Extra direction (optional)'}</span><textarea id="cPrompt" rows="3" placeholder="${C.kind === 'custom' ? 'Sprite sheet of the exact character in the reference: …' : 'e.g. holding a spear in every view'}">${esc(C.prompt)}</textarea></label></div>
      <div class="sect"><h3>How</h3><div class="seg full" id="cMode"><button data-m="one" class="${C.mode === 'one' ? 'on' : ''}">One sheet</button><button data-m="each" class="${C.mode === 'each' ? 'on' : ''}">One picture per view</button></div>
        <p class="hint" style="margin:8px 0 0">${C.mode === 'one' ? 'One picture with every view, then Cel cuts it apart. Cheapest; the views match each other best.' : 'A separate picture for each view (costs one each). Cleaner when a sheet comes out muddled.'}</p></div>
      <div class="sect"><h3>Model</h3><div id="cModel"></div></div>
      <div class="sect"><div class="two"><label class="field"><span>Background</span><select id="cBg"><option value="white">Plain white</option><option value="transparent">See-through</option><option value="green">Green screen</option><option value="magenta">Magenta screen</option></select></label><label class="field"><span>Name</span><input type="text" id="cName" placeholder="From the picture" value="${esc(C.name)}"></label></div></div>
      <div class="foot"><div class="est" id="cEst"></div><button class="btn primary big" id="cGo" data-icon="person">Make sheet</button></div>
    </aside><div class="content" id="cList"></div>`;
    srcControl($('#cSrc'), { get: () => C.src, set: (id) => { C.src = id; estimate(); }, title: 'Pick the character' });
    Pickers.modelButton($('#cModel'), { kind: 'image', get: () => C.model, set: (id) => { C.model = id; estimate(); }, needsEdit: () => true });
    $$('#cKind button').forEach((b) => (b.onclick = () => { C.kind = b.dataset.k; C.views = C.kind === 'custom' ? [] : S.cat.sheets[C.kind].views.slice(); render(); }));
    $$('#cMode button').forEach((b) => (b.onclick = () => { C.mode = b.dataset.m; render(); }));
    $('#cBg').value = C.background; $('#cBg').onchange = (e) => { C.background = e.target.value; };
    $('#cPrompt').oninput = (e) => { C.prompt = e.target.value; }; $('#cName').oninput = (e) => { C.name = e.target.value; };
    $('#cGo').onclick = go; views(); estimate(); list(); hydrateIcons(el);
  }
  function views() {
    const el = $('#cViews'); el.innerHTML = C.views.map((v, i) => `<span class="pill on">${esc(v)}<span data-rm="${i}">${icon('x', 11)}</span></span>`).join('') + `<input type="text" id="cAddV" placeholder="Add (Enter)">`;
    $$('[data-rm]', el).forEach((x) => (x.onclick = () => { C.views.splice(+x.dataset.rm, 1); views(); estimate(); }));
    $('#cAddV').onkeydown = (e) => { if (e.key === 'Enter' && e.target.value.trim()) { C.views.push(e.target.value.trim()); views(); estimate(); $('#cAddV').focus(); } };
  }
  async function estimate() {
    const el = $('#cEst'); if (!el) return; const m = modelOf(C.model); const n = C.mode === 'each' ? Math.max(1, C.views.length) : 1;
    if (m && m.local) { el.innerHTML = '<b>Free</b> · on this computer'; return; }
    const pr = m && m.edit ? (await Pickers.prices([{ t2i: m.edit }]))[m.edit] : null;
    el.innerHTML = pr ? `About <b>${money(pr.unit_price * n * (/megapixel/.test(pr.unit) ? 1.2 : 1), 2)}</b> · ${n} picture${n > 1 ? 's' : ''}` : `${n} picture${n > 1 ? 's' : ''}`;
  }
  async function go() {
    if (!C.src) return toast('Pick the character first'); if (!C.views.length && C.kind !== 'custom') return toast('Add at least one view');
    if (C.kind === 'custom' && !C.prompt.trim()) return toast('Write the prompt for the sheet');
    const b = $('#cGo'); b.disabled = true; setTimeout(() => (b.disabled = false), 900);
    try { const r = await call('pipe:sheet', { project: P().id, asset: C.src, kind: C.kind, views: C.views, mode: C.mode, model: C.model, background: C.background, prompt: C.prompt || undefined, name: C.name || undefined }); await reloadProject(); toast(r.summary, (r.notes || []).join(' ')); }
    catch (e) { if (!/Stopped/.test(e.message)) toastErr(e); }
  }
  function list() {
    const el = $('#cList'); if (!el) return; const groups = new Map();
    for (const a of pictures()) if (a.group) { if (!groups.has(a.group)) groups.set(a.group, []); groups.get(a.group).push(a); }
    const jobs = S.jobs.filter((j) => j.kind === 'sheet' && j.status === 'running');
    el.innerHTML = `<div class="content-head"><h2>Sheets</h2></div>` + jobs.map((j) => `<div class="group"><div class="group-head"><div class="spin" style="width:16px;height:16px;border-width:2px;border-radius:50%;border-style:solid;border-color:var(--panel-3);border-top-color:var(--acc);animation:spin .9s linear infinite"></div><b>${esc(j.title)}</b><span>${esc(j.msg || '')}</span><span class="grow"></span><button class="btn sm" data-stop="${j.id}">Stop</button></div><div class="progress"><i style="width:${Math.round(j.progress * 100)}%"></i></div></div>`).join('')
      + ([...groups.entries()].map(([g, as]) => { const sh = as.find((a) => a.source?.type === 'sheet' || a.source?.type === 'generate' || a.source?.type === 'edit') || as[as.length - 1]; const parts = as.filter((a) => a !== sh).sort((a, b) => a.createdAt - b.createdAt);
        return `<div class="group" data-g="${g}"><div class="group-head"><b>${esc(sh.name)}</b><span>${parts.length} view${parts.length === 1 ? '' : 's'} · ${ago(sh.createdAt)}</span><span class="grow"></span><button class="btn sm" data-anim="${g}" data-icon="film">Animation from views</button><button class="btn sm" data-recut="${sh.id}" data-icon="scissors">Cut again</button></div>
          <div class="gallery small"><div class="tile" data-id="${sh.id}" style="grid-column:span 2"><div class="th" style="aspect-ratio:2"><img src="${sh.url}" loading="lazy"></div><div class="meta"><b>Sheet</b><span>${sh.w}×${sh.h}</span></div></div>${parts.map((a) => `<div class="tile" data-id="${a.id}"><div class="th"><img src="${a.url}" loading="lazy"></div><div class="meta"><b>${esc(a.name.replace(/^.* – /, ''))}</b><span>${a.w}×${a.h}</span></div></div>`).join('')}</div></div>`; }).join('') || (jobs.length ? '' : `<div class="empty"><b>No sheets yet</b>Pick a character on the left and press Make sheet. Each view becomes its own picture you can animate.</div>`));
    hydrateIcons(el);
    $$('[data-stop]', el).forEach((b) => (b.onclick = () => call('jobs:stop', b.dataset.stop)));
    $$('.tile[data-id]', el).forEach((t) => (t.onclick = () => Library.detailSheet(t.dataset.id)));
    $$('[data-recut]', el).forEach((b) => (b.onclick = async () => { const a = assetById(b.dataset.recut); try { const parts = await call('pipe:cutSheet', { project: P().id, asset: a.id, names: [] }); await reloadProject(); toast(`Cut into ${parts.length}`); } catch (e) { toastErr(e); } }));
    $$('[data-anim]', el).forEach((b) => (b.onclick = async () => { const as = groups.get(b.dataset.anim); const sh = as.find((a) => a.source?.type === 'sheet' || a.source?.type === 'generate' || a.source?.type === 'edit'); const parts = as.filter((a) => a !== sh).sort((a, c) => a.createdAt - c.createdAt); if (parts.length < 2) return toast('This sheet has fewer than two views'); try { const an = await call('pipe:animFromPictures', { project: P().id, assets: parts.map((a) => a.id), anchor: 'bottom', fps: 4, name: `${sh.name} spin` }); await reloadProject(); Animate.show(an.id); } catch (e) { toastErr(e); } }));
  }
  window.addEventListener('project', () => { if (S.view === 'sheets') list(); });
  window.addEventListener('jobs', () => { if (S.view === 'sheets') list(); });
  return { render, show: (id) => { C.src = id; setView('sheets'); } };
})();
