// Cel — the Claude tab: add Cel as a plugin to Claude Desktop, Claude Code or Codex, and ask from inside Cel.
'use strict';
const Claude = (() => {
  const log = []; let busy = false;
  const IDEAS = ['Make a cute fox knight character, then a turnaround sheet', 'Give my latest character a walk cycle and export it for Phaser', 'Make 4 enemy slimes in different colours on see-through backgrounds', 'Cut my sprite sheet into an animation and check the frames line up'];
  async function render() {
    const el = $('#v-claude'); let st = null; try { st = await call('connectors:status'); } catch {}
    const row = (k, name, sub, s) => `<div class="conn"><div class="mlogo">${name.slice(0, 2)}</div><div class="cn"><b>${name}</b><span>${s && s.added ? (s.current ? 'Added' : 'Added (old copy, press Update)') : sub}</span></div>${s && s.added && s.current ? `<span class="badge ok">Ready</span><button class="btn sm ghost" data-c="${k}">Re-add</button>` : `<button class="btn sm ${s && s.added ? '' : 'primary'}" data-c="${k}">${s && s.added ? 'Update' : 'Add'}</button>`}</div>`;
    el.innerHTML = `<div class="content" style="display:grid;grid-template-columns:minmax(320px,420px) 1fr;gap:18px;align-content:start">
      <div><div class="panel-card"><h3>Plug Cel into your AI</h3><p class="hint" style="margin:0 0 6px">Claude or Codex can then make pictures, sheets and animations in your projects and see every result. It spends your fal.ai credits within the limits in Settings › Spending.</p>
        ${row('desktop', 'Claude Desktop', st && st.desktop.installed ? 'Restart Claude after adding' : 'Not found on this computer', st && st.desktop)}
        ${row('code', 'Claude Code', st && st.code.installed ? (st.code.version || 'Installed') : 'Not found (adds to ~/.claude.json)', st && st.code)}
        ${row('codex', 'Codex', st && st.codex.installed ? (st.codex.version || 'Installed') : 'Not found (adds to ~/.codex/config.toml)', st && st.codex)}
        <p class="hint" style="margin:10px 0 0">${st && st.bridge.connected ? `<b style="color:var(--ok)">●</b> ${esc(st.bridge.client || 'An AI')} is connected right now.` : 'Nothing connected right now.'}</p></div>
        <div class="panel-card"><h3>Limits</h3><p class="hint" style="margin:0">Per call ${money(S.settings.aiPerCall)} · per day ${money(S.settings.aiPerDay)}${S.settings.budgetMonthly ? ` · month ${money(S.settings.budgetMonthly)}` : ''}. <span class="link" id="clLimits">Change</span></p></div></div>
      <div class="ask-wrap"><div class="ask-log" id="clLog"></div><div class="ideas" id="clIdeas"></div>
        <div class="ask-box"><textarea id="clIn" placeholder="Ask Claude to make something in this project…"></textarea><div class="row" style="margin-top:8px"><span class="hint">Uses Claude Code (or Codex) signed in on this computer, with only Cel’s tools.</span><span class="grow"></span><button class="btn sm" id="clStop" hidden>Stop</button><button class="btn sm primary" id="clGo" data-icon="send">Ask</button></div></div></div></div>`;
    hydrateIcons(el);
    $$('[data-c]', el).forEach((b) => (b.onclick = async () => { b.disabled = true; try { await call('connectors:' + b.dataset.c); toast('Added', b.dataset.c === 'desktop' ? 'Restart Claude Desktop to see Cel’s tools.' : 'Start a new session to see Cel’s tools.'); render(); } catch (e) { toastErr(e); b.disabled = false; } }));
    $('#clLimits').onclick = () => Settings.open('spend');
    $('#clIdeas').innerHTML = log.length ? '' : IDEAS.map((i) => `<button class="idea">${esc(i)}</button>`).join(''); $$('#clIdeas .idea').forEach((b) => (b.onclick = () => { $('#clIn').value = b.textContent; $('#clIn').focus(); }));
    $('#clGo').onclick = ask; $('#clIn').onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ask(); }; $('#clStop').onclick = () => call('ask:stop');
    drawLog();
  }
  function drawLog() { const el = $('#clLog'); if (!el) return; el.innerHTML = log.map((m) => m.kind === 'tool' ? `<div class="msg tool">${icon('sparkle', 12)}${esc(m.text)}</div>` : `<div class="msg ${m.kind}">${esc(m.text)}</div>`).join('') || '<p class="hint" style="margin:auto;text-align:center">Ask for characters, sheets, animations or exports.<br>New pictures appear in the project as Claude makes them.</p>'; el.scrollTop = el.scrollHeight; const s = $('#clStop'); if (s) { s.hidden = !busy; $('#clGo').disabled = busy; } }
  async function ask() {
    const t = $('#clIn').value.trim(); if (!t || busy) return; $('#clIn').value = ''; log.push({ kind: 'me', text: t }); busy = true; drawLog(); $('#clIdeas').innerHTML = '';
    try { const r = await call('ask:start', t); const last = log[log.length - 1]; if (r.text && !(last && last.kind === 'ai' && last.text.trim() === r.text.trim())) log.push({ kind: 'ai', text: r.text }); } catch (e) { log.push({ kind: 'err', text: e.message }); }
    busy = false; drawLog(); reloadProject();
  }
  E.on('ask:event', (ev) => { if (ev.kind === 'tool') log.push({ kind: 'tool', text: ev.name.replace(/_/g, ' ') }); else if (ev.kind === 'text') log.push({ kind: 'ai', text: ev.text }); drawLog(); });
  return { render };
})();
