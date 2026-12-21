// Cel — Home: projects, and getting started (fal.ai key, first project, the Claude plugin).
'use strict';
const Home = (() => {
  async function render() {
    const el = $('#v-home'); let list = []; try { list = await call('projects:list'); } catch (e) { toastErr(e); }
    const st = S.settings;
    el.innerHTML = `<div class="home">
      <div class="home-head"><div><h1>Projects</h1><p class="mut">Each project is a folder of pictures, clips and animations in <span class="link" id="hRoot">${esc((S.info.projectsRoot || '').replace(S.info.home, '~'))}</span>.</p></div><button class="btn primary big" id="hNew" data-icon="plus">New project</button></div>
      ${!st.hasFalKey || !list.length ? `<div class="start-card"><div class="steps">
        <div class="step ${st.hasFalKey ? 'done' : ''}"><b><i>${st.hasFalKey ? '✓' : '1'}</i>Connect fal.ai</b><span class="hint">One key and one balance for every image and video model. ${st.hasFalKey ? 'Connected.' : '<span class="link" id="hKey">Add your key</span>'}</span></div>
        <div class="step ${list.length ? 'done' : ''}"><b><i>${list.length ? '✓' : '2'}</i>Make a project</b><span class="hint">A character, a game, a set of sprites.</span></div>
        <div class="step"><b><i>3</i>Plug in Claude (optional)</b><span class="hint">Claude Desktop, Claude Code or Codex can make sheets and animations for you.</span></div>
      </div></div>` : ''}
      <div class="gallery" id="hGrid">${list.map((p) => `<div class="tile" data-id="${p.id}"><div class="th">${p.cover ? `<img src="${p.cover}" loading="lazy">` : `<div style="color:var(--mut)">${icon('layers', 30)}</div>`}</div>
        <button class="icon-btn" data-more="${p.id}" style="position:absolute;top:8px;right:8px;background:var(--glass)">${icon('dots', 16)}</button>
        <div class="meta"><b>${esc(p.name)}</b><span>${p.images} picture${p.images === 1 ? '' : 's'} · ${p.animations} animation${p.animations === 1 ? '' : 's'}${p.spent ? ' · ' + money(p.spent) : ''} · ${ago(p.updatedAt)}</span></div></div>`).join('')}
        <div class="tile" id="hNew2"><div class="th" style="background:var(--panel-2);color:var(--acc)">${icon('plus', 30)}</div><div class="meta"><b>New project</b><span>Start fresh</span></div></div></div>
    </div>`;
    hydrateIcons(el);
    $('#hRoot').onclick = () => call('projects:reveal'); $('#hNew').onclick = $('#hNew2').onclick = newProject; const k = $('#hKey'); if (k) k.onclick = () => Settings.open('fal');
    $$('#hGrid .tile[data-id]').forEach((t) => (t.onclick = (e) => { if (e.target.closest('[data-more]')) return; openProject(t.dataset.id); }));
    $$('[data-more]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); projectMenu(b, b.dataset.more, list.find((p) => p.id === b.dataset.more)); }));
  }
  function projectMenu(anchor, id, p) {
    menu(anchor, [
      { label: 'Open', icon: 'folder', run: () => openProject(id) },
      { label: 'Rename…', icon: 'pen', run: () => renameProject(id, p.name) },
      { label: 'Show in ' + (S.info.platform === 'darwin' ? 'Finder' : 'Explorer'), icon: 'external', run: () => call('projects:reveal', id) },
      '-', { label: 'Move to Trash…', icon: 'trash', danger: true, run: async () => { if (await confirmSheet(`Move “${p.name}” to the Trash?`, 'The whole project folder goes to the Trash, with every picture, clip and animation in it.', 'Move to Trash', { danger: true })) { await call('projects:remove', id); if (P() && P().id === id) { S.project = null; setView('home'); } render(); } } },
    ]);
  }
  function renameProject(id, name) {
    const s = sheet(`<div class="sh"><h2>Rename project</h2></div><div class="sb"><input type="text" id="rnI" value="${esc(name)}"></div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="rnOk">Rename</button></div>`);
    const i = $('#rnI', s); i.select(); const go = async () => { try { await call('projects:rename', id, i.value.trim() || name); s.close(); if (P() && P().id === id) await reloadProject(); render(); updateTitle(); } catch (e) { toastErr(e); } }; $('#rnOk', s).onclick = go; i.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
  function newProject() {
    const s = sheet(`<div class="sh"><h2>New project</h2></div><div class="sb"><label class="field"><span>Name</span><input type="text" id="npI" placeholder="e.g. Mira the fox knight"></label><p class="hint" style="margin:0">A folder with this name is made in your projects folder.</p></div><div class="sf"><button class="btn" data-close>Cancel</button><button class="btn primary" id="npOk">Create</button></div>`);
    const i = $('#npI', s); i.focus(); const go = async () => { try { S.project = await call('projects:create', i.value.trim() || 'New project'); s.close(); afterOpen('generate'); } catch (e) { toastErr(e); } }; $('#npOk', s).onclick = go; i.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
  async function openProject(id, view) { try { S.project = await call('projects:open', id); afterOpen(view || (S.view === 'home' ? 'generate' : S.view)); } catch (e) { toastErr(e); } }
  function afterOpen(view) { S.sel.clear(); updateTitle(); window.dispatchEvent(new CustomEvent('project')); setView(view || 'generate'); }
  async function switcher(anchor) {
    let list = []; try { list = await call('projects:list'); } catch {}
    menu(anchor, [...list.slice(0, 8).map((p) => ({ label: p.name + (P() && p.id === P().id ? '  ✓' : ''), icon: 'folder', run: () => openProject(p.id) })), '-', { label: 'New project…', icon: 'plus', run: newProject }, { label: 'All projects', icon: 'grid', run: () => setView('home') }, ...(P() ? [{ label: 'Rename this project…', icon: 'pen', run: () => renameProject(P().id, P().name) }, { label: 'Show in ' + (S.info.platform === 'darwin' ? 'Finder' : 'Explorer'), icon: 'external', run: () => call('projects:reveal', P().id) }] : [])]);
  }
  return { render, newProject, openProject, switcher };
})();
