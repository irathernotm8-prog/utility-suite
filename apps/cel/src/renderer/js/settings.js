// Cel — Settings: the fal.ai key and balance (Top up opens fal's billing page), spending and limits, default models,
// the on-device cut-out models, Kiln, the projects folder and the theme.
'use strict';
const Settings = (() => {
  let tab = 'fal', s = null;
  const TABS = [['fal', 'fal.ai'], ['spend', 'Spending'], ['models', 'Models'], ['general', 'General']];
  function open(which) {
    tab = which || tab;
    s = sheet(`<div class="sh"><h2>Settings</h2></div><div class="settings-grid"><nav class="settings-nav">${TABS.map(([k, l]) => `<button data-t="${k}">${l}</button>`).join('')}</nav><div class="settings-body" id="stBody"></div></div><div class="sf"><button class="btn" data-close>Done</button></div>`, { cls: 'wide', onClose: () => { s = null; } });
    $$('.settings-nav button', s).forEach((b) => (b.onclick = () => { tab = b.dataset.t; draw(); })); draw();
  }
  async function draw() {
    if (!s) return; $$('.settings-nav button', s).forEach((b) => b.classList.toggle('on', b.dataset.t === tab)); const body = $('#stBody', s); const st = S.settings;
    if (tab === 'fal') {
      body.innerHTML = `<div><h3 style="margin:0 0 4px;font-size:14px">fal.ai</h3><p class="hint" style="margin:0">One account and one balance for every image and video model in Cel. You pay fal.ai directly for what you make; Cel adds nothing.</p></div>
        <label class="field"><span>API key</span><div class="row"><input type="password" id="stKey" placeholder="${st.hasFalKey ? esc(st.falKeyHint) + ' (saved)' : 'Paste your key'}" style="flex:1"><button class="btn primary" id="stKeySave">Save</button>${st.hasFalKey ? '<button class="btn danger" id="stKeyDel">Remove</button>' : ''}</div></label>
        <p class="hint" style="margin:-6px 0 0">Make one at <span class="link" id="stKeys">fal.ai › Keys</span>. Choose <b>Full</b> access (or add <b>Billing</b>) so Cel can show your balance. The key is stored encrypted on this computer.</p>
        <div class="panel-card" style="margin:0"><div class="row"><div><div class="hint">Balance</div><div class="balance-big" id="stBal">${S.balance && S.balance.balance != null ? money(S.balance.balance) : '—'}</div><div class="hint" id="stBalAt">${S.balance && S.balance.at ? 'checked ' + ago(S.balance.at) : ''}${S.balance && S.balance.account ? ' · ' + esc(S.balance.account) : ''}</div></div><span class="grow"></span><button class="btn" id="stRefresh" data-icon="refresh">Refresh</button><button class="btn primary" id="stTop" data-icon="coin">Top up</button></div>
        <p class="hint" style="margin:10px 0 0">Top up opens fal.ai’s billing page in your browser; the new balance shows here after Refresh. fal.ai can also top up automatically when you run low (set it up on that page).</p></div>`;
      $('#stKeys', s).onclick = () => call('shell:open', S.info.keysPage); $('#stTop', s).onclick = () => call('shell:open', S.info.billing);
      $('#stKeySave', s).onclick = async () => { const k = $('#stKey', s).value.trim(); if (!k) return; try { const r = await call('fal:setKey', k); S.settings = await call('settings:get'); if (r.balance) setBalance(r.balance); toast('Key saved', r.note || (r.balance ? `Balance ${money(r.balance.balance)}` : '')); draw(); window.dispatchEvent(new CustomEvent('settings')); } catch (e) { toastErr(e); } };
      const del = $('#stKeyDel', s); if (del) del.onclick = async () => { if (!(await confirmSheet('Remove the fal.ai key?', 'Cel won’t be able to use cloud models until you add a key again.', 'Remove', { danger: true }))) return; await call('fal:setKey', ''); S.settings = await call('settings:get'); setBalance(null); draw(); window.dispatchEvent(new CustomEvent('settings')); };
      $('#stRefresh', s).onclick = async () => { try { setBalance(await call('fal:balance')); draw(); } catch (e) { toastErr(e); } };
    } else if (tab === 'spend') {
      let sum = null; try { sum = await call('spend:summary'); } catch {}
      body.innerHTML = `<div class="two"><div class="panel-card" style="margin:0"><div class="hint">This month (Cel’s estimate)</div><div class="balance-big">${money(sum && sum.month)}</div></div><div class="panel-card" style="margin:0"><div class="hint">Today</div><div class="balance-big">${money(sum && sum.today)}</div><div class="hint">${money(sum && sum.todayAi)} by AI plugins</div></div></div>
        ${sum && sum.byModel.length ? `<div><div class="hint" style="margin-bottom:4px">This month by model</div>${sum.byModel.map((r) => `<div class="spend-row"><span>${esc(r.model)}</span><span>${money(r.cost, 3)}</span></div>`).join('')}</div>` : ''}
        <div class="three"><label class="field"><span>Monthly budget ($)</span><input type="number" id="stBud" min="0" step="1" value="${st.budgetMonthly || ''}" placeholder="No limit"></label><label class="field"><span>Plugin: per call ($)</span><input type="number" id="stPc" min="0" step="0.25" value="${st.aiPerCall}"></label><label class="field"><span>Plugin: per day ($)</span><input type="number" id="stPd" min="0" step="1" value="${st.aiPerDay}"></label></div>
        <p class="hint" style="margin:0">Cel stops before going over the monthly budget. Claude and Codex can’t start anything that costs more than the per-call limit, or pass the daily limit. Use 0 for no limit. Estimates come from fal.ai’s price list; fal.ai’s bill is the real number.</p>`;
      const save = async () => { S.settings = await call('settings:set', { budgetMonthly: +$('#stBud', s).value || 0, aiPerCall: +$('#stPc', s).value || 0, aiPerDay: +$('#stPd', s).value || 0 }); };
      ['#stBud', '#stPc', '#stPd'].forEach((q) => ($(q, s).onchange = save));
    } else if (tab === 'models') {
      let ms = [], loc = null; try { ms = await call('cutout:models'); } catch {} try { loc = await call('local:status'); } catch {}
      body.innerHTML = `<div class="two"><div class="field"><span>Default picture model</span><div id="stImg"></div></div><div class="field"><span>Default video model</span><div id="stVid"></div></div></div>
        <div><h3 style="margin:6px 0 4px;font-size:13.5px">Background remover on this computer</h3><p class="hint" style="margin:0 0 6px">Free and offline once downloaded. ${ms.some((m) => m.shared) ? 'Models RO2 already downloaded are shared.' : ''}</p>
          ${ms.map((m) => `<div class="model-dl"><input type="radio" name="cm" value="${m.id}" ${st.cutoutModel === m.id ? 'checked' : ''}><div class="mi"><b>${esc(m.name)}</b><span>${esc(m.blurb)} · ${Math.round(m.size / 1e6)} MB${m.shared ? ' · from RO2' : ''}</span>${m.downloading ? `<div class="progress" style="margin-top:6px"><i style="width:${Math.round(m.progress * 100)}%"></i></div>` : ''}</div>${m.installed ? '<span class="badge ok">Ready</span>' : `<button class="btn sm" data-dl="${m.id}" ${m.downloading ? 'disabled' : ''}>${m.downloading ? 'Downloading…' : 'Download'}</button>`}</div>`).join('')}</div>
        <div><h3 style="margin:6px 0 4px;font-size:13.5px">Kiln (local, free)</h3><p class="hint" style="margin:0 0 6px">${loc && loc.engine ? `<b style="color:var(--ok)">●</b> ${esc(loc.engine.name)} at ${esc(loc.engine.url)} · ${loc.engine.checkpoints.length} checkpoint${loc.engine.checkpoints.length === 1 ? '' : 's'}` : 'Not running. Start Forge, A1111 or ComfyUI in Kiln with its API on to use the “Kiln (local)” model.'}</p>
          <label class="field"><span>Address (only if it isn’t found by itself)</span><input type="text" id="stLocal" value="${esc(st.localUrl || '')}" placeholder="http://127.0.0.1:7860"></label></div>`;
      Pickers.modelButton($('#stImg', s), { kind: 'image', get: () => S.settings.imageModel, set: async (id) => { S.settings = await call('settings:set', { imageModel: id }); } });
      Pickers.modelButton($('#stVid', s), { kind: 'video', get: () => S.settings.videoModel, set: async (id) => { S.settings = await call('settings:set', { videoModel: id }); } });
      $$('input[name=cm]', s).forEach((r) => (r.onchange = async () => { S.settings = await call('settings:set', { cutoutModel: r.value }); }));
      $$('[data-dl]', s).forEach((b) => (b.onclick = async () => { b.disabled = true; b.textContent = 'Downloading…'; try { await call('cutout:download', b.dataset.dl); draw(); } catch (e) { toastErr(e); draw(); } }));
      $('#stLocal', s).onchange = async (e) => { S.settings = await call('settings:set', { localUrl: e.target.value.trim() }); draw(); };
    } else {
      body.innerHTML = `<label class="field"><span>Projects folder</span><div class="row"><input type="text" readonly value="${esc(S.info.projectsRoot)}" style="flex:1"><button class="btn" id="stDir">Change…</button><button class="btn" id="stDirOpen">Open</button></div></label>
        <div class="field"><span>Theme</span><div class="seg" id="stTheme">${['system', 'dark', 'light'].map((t) => `<button data-t="${t}" class="${(st.theme || 'system') === t ? 'on' : ''}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('')}</div></div>
        <div class="field"><span>Ask Claude uses</span><div class="seg" id="stAsk">${[['auto', 'Whichever is installed'], ['claude', 'Claude Code'], ['codex', 'Codex']].map(([k, l]) => `<button data-a="${k}" class="${(st.askProvider || 'auto') === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <p class="hint" style="margin:0">Cel ${esc(S.info.version)} · part of the Utility Suite.</p>`;
      $('#stDir', s).onclick = async () => { const d = await call('dialog:folder'); if (!d) return; S.settings = await call('settings:set', { projectsDir: d }); S.info = await call('app:info'); S.project = null; setView('home'); draw(); };
      $('#stDirOpen', s).onclick = () => call('projects:reveal');
      $$('#stTheme button', s).forEach((b) => (b.onclick = async () => { S.settings = await call('settings:set', { theme: b.dataset.t }); applyTheme(); draw(); }));
      $$('#stAsk button', s).forEach((b) => (b.onclick = async () => { S.settings = await call('settings:set', { askProvider: b.dataset.a }); draw(); }));
    }
    hydrateIcons(body);
  }
  E.on('models:progress', () => { if (s && tab === 'models') draw(); });
  return { open };
})();
