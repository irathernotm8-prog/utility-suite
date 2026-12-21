// The AI tab: chat with Claude or GPT, which drive the phones through Droid's tools, and connect Droid as a plugin
// to the Claude app, Claude Code and Codex (ChatGPT).
'use strict';

const AI = { status: null, log: [], busy: false, deviceId: null, draft: '' };
const EXAMPLES = [
  'Look inside the game I just installed: what engine is it, and where are its files?',
  'Install VLC from F-Droid and open it',
  'Open Settings and turn on dark mode',
  'Find the biggest app on this phone and tell me what’s taking the space',
  'Open Chrome, go to wikipedia.org and search for Android',
];
const TOOL_WORDS = { screenshot: 'Looked at the screen', ui_elements: 'Read the screen', tap: 'Tapped', long_press: 'Pressed and held', swipe: 'Swiped', type_text: 'Typed', press_key: 'Pressed a key', wait: 'Waited', list_devices: 'Checked the devices', start_device: 'Started the device', stop_device: 'Turned the device off', create_device: 'Made a device', list_apps: 'Listed apps', open_app: 'Opened an app', app_info: 'Read app details', install_app: 'Installed an app', search_apps: 'Searched F-Droid', open_play_store: 'Opened the Play Store', open_url: 'Opened a link', uninstall_app: 'Uninstalled an app', inspect_app: 'Looked inside the app', list_files: 'Listed files', read_file: 'Read a file', copy_from_device: 'Copied files to the computer', copy_to_device: 'Copied files to the device', shell: 'Ran a shell command', logcat: 'Read the log', set_location: 'Moved the GPS', droid_guide: 'Read the Droid guide' };

async function aiRefresh() { AI.status = await call('ai:status').catch(() => AI.status); }

function aiWhoOptions(st) {
  const c = st.cli;
  const o = [
    ['auto', 'Automatic', 'Your Claude Code sign-in, then ChatGPT (Codex), then an API key'],
    ['claude-code', `Claude · your sign-in${c.claude ? '' : ' (not found)'}`, c.claude ? `Claude Code from ${c.claude.source}` : 'Install Claude Code or use an API key'],
    ['codex', `GPT · ChatGPT sign-in${c.codex ? '' : ' (not found)'}`, c.codex ? `Codex from ${c.codex.source}` : 'Install the ChatGPT app or use an API key'],
    ...st.providers.map((p) => [p.id, `${p.name} · API key${p.hasKey ? '' : ' (add key below)'}`, p.model]),
  ];
  return o;
}

async function renderAI() {
  if (!AI.status) await aiRefresh();
  const pl = AI.status && AI.status.plugin;
  if (pl && !pl.check && !AI.checking && (pl.desktop.added || pl.code.added || pl.codex.added)) { AI.checking = true; call('ai:verify').then(aiRefresh).then(() => { if (S.view === 'ai') renderAI(); }).catch(() => {}); }
  const st = AI.status;
  const running = S.devices.filter((d) => S.states[d.id] === 'running');
  if (!AI.deviceId || !S.devices.some((d) => d.id === AI.deviceId)) AI.deviceId = (running[0] || S.devices[0] || {}).id || null;
  head('AI', 'Claude and GPT drive your phones', `
    <span class="target"><span class="small muted">Phone</span><select class="select" id="aiDev">${S.devices.map((d) => `<option value="${d.id}" ${d.id === AI.deviceId ? 'selected' : ''}>${S.states[d.id] === 'running' ? '● ' : ''}${esc(d.name)}</option>`).join('') || '<option value="">No devices yet</option>'}</select></span>
    <span class="target"><span class="small muted">Using</span><select class="select" id="aiWho">${aiWhoOptions(st).map(([v, l, t]) => `<option value="${v}" title="${esc(t)}" ${st.provider === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></span>
    <button class="btn" data-ai="reset" title="Start a new conversation">${icon('refresh', 15)}New chat</button>`);
  const v = $('#view'); v.classList.add('flush');
  v.innerHTML = `<div class="ai-wrap">
    <div class="ai-chat">
      <div class="ai-log" id="aiLog">${AI.log.length ? AI.log.map(aiItem).join('') : aiEmpty()}</div>
      <div class="ai-input">
        <textarea id="aiQ" rows="2" placeholder="Ask Claude or GPT to do something on the phone… (Enter to send, Shift+Enter for a new line)">${esc(AI.draft)}</textarea>
        <button class="btn primary" id="aiSend" ${AI.busy ? 'hidden' : ''}>${icon('sparkle', 15)}Send</button>
        <button class="btn danger" id="aiStop" ${AI.busy ? '' : 'hidden'}>${icon('stop', 14)}Stop</button>
      </div>
    </div>
    <aside class="ai-side">${aiSide(st)}</aside>
  </div>`;
  hydrateIcons(v); hydrateIcons($('#head'));
  const log = $('#aiLog'); log.scrollTop = log.scrollHeight;
  $('#aiDev').onchange = (e) => { AI.deviceId = e.target.value; };
  $('#aiWho').onchange = (e) => { st.provider = e.target.value; call('ai:provider', e.target.value); };
  const q = $('#aiQ');
  q.oninput = () => { AI.draft = q.value; };
  q.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); aiSend(); } };
  $('#aiSend').onclick = aiSend;
  $('#aiStop').onclick = () => call('ai:stop');
  $('#headRight').onclick = (e) => { if (e.target.closest('[data-ai="reset"]')) { call('ai:reset'); AI.log = []; renderAI(); } };
  v.onclick = aiClick;
  if (!AI.busy) q.focus();
}
function aiEmpty() {
  return `<div class="ai-empty"><div class="ai-orb">${icon('sparkle', 26)}</div><h2>Let an AI use the phone</h2>
    <p>Claude or GPT can start a device, look at the screen, tap and type, install apps, and look inside apps and games (their files, downloaded game data, saves and logs). You watch it happen in the phone window.</p>
    <div class="ai-examples">${EXAMPLES.map((x) => `<button class="chip" data-ex="${esc(x)}">${esc(x)}</button>`).join('')}</div></div>`;
}
function aiItem(m) {
  if (m.role === 'user') return `<div class="ai-msg me"><div class="bubble">${esc(m.text)}</div></div>`;
  if (m.role === 'tool') return `<div class="ai-tool">${icon('bolt', 13)}<span>${esc(TOOL_WORDS[m.name] || m.name)}</span>${m.args ? `<code>${esc(m.args)}</code>` : ''}</div>`;
  if (m.role === 'image') return `<div class="ai-shot"><img src="data:image/jpeg;base64,${m.data}" alt="Screenshot the AI took"></div>`;
  if (m.role === 'error') return `<div class="ai-msg err"><div class="bubble">${icon('warning', 15)} ${esc(m.text)}</div></div>`;
  if (m.role === 'log') return `<div class="ai-tool log">${esc(m.text)}</div>`;
  if (m.role === 'thinking') return `<div class="ai-tool thinking"><span class="spin"></span>Working…</div>`;
  return `<div class="ai-msg ai"><div class="who">${esc(m.who || 'AI')}</div><div class="bubble">${md(m.text)}</div></div>`;
}
// small, safe markdown: paragraphs, **bold**, `code`, lists, code blocks
function md(t) {
  const blocks = String(t || '').split(/```/);
  return blocks.map((b, i) => (i % 2 ? `<pre>${esc(b.replace(/^\w*\n/, ''))}</pre>` : esc(b).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/^\s*[-•] (.*)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>'))).join('');
}
function aiSide(st) {
  const p = st.plugin;
  const chk = p.check;
  // "Added" = the AI app's settings point at Droid. "Working" = Droid started the plugin the same way and it answered.
  const row = (key, name, sub, s, ok) => `<div class="ai-conn"><div class="grow"><b>${name}</b><span>${sub}</span></div>${s.added && s.current ? `<span class="pill ${chk && chk.ok ? 'ok' : chk ? 'bad' : ''}">${chk && chk.ok ? icon('check', 12) + 'Added' : chk ? 'Not working' : 'Added'}</span><button class="icon-btn sm" data-ai="off" data-w="${key}" title="Remove">${icon('close', 14)}</button>` : `<button class="btn sm ${ok ? 'primary' : ''}" data-ai="on" data-w="${key}">${s.added ? 'Fix' : 'Connect'}</button>`}</div>`;
  const anyAdded = p.desktop.added || p.code.added || p.codex.added;
  const check = !anyAdded ? '' : `<div class="ai-check ${chk ? (chk.ok ? 'ok' : 'bad') : ''}">${chk ? (chk.ok ? `${icon('check', 13)} Plugin works: it started and offered ${chk.tools} tools. If your AI app still doesn’t list Droid, quit it completely (${navigator.platform.startsWith('Mac') ? '⌘Q' : 'right-click its tray icon › Quit'}) and open it again.` : `${icon('warning', 13)} ${esc(chk.error || 'The plugin didn’t start.')}`) : 'Checking the plugin…'}<button class="link-btn" data-ai="verify">Check again</button></div>`;
  const bridge = p.bridge.connected ? `<span class="pill ok">${esc(p.bridge.client || 'An AI')} is using Droid now</span>` : '<span class="pill">No AI app using Droid right now</span>';
  return `
    <div class="panel"><h3>Use Droid from your AI apps</h3><p>Adds Droid as a plugin, so you can ask from the Claude app, Claude Code or Codex (ChatGPT) and they drive the phones here.</p>
      ${row('desktop', 'Claude app', p.desktop.installed ? 'Restart Claude afterwards' : 'Claude app not found', p.desktop, p.desktop.installed)}
      ${row('code', 'Claude Code', p.code.installed ? 'Terminal and editors' : 'Not installed; config is added anyway', p.code, p.code.installed)}
      ${row('codex', 'Codex · ChatGPT', p.codex.installed ? 'Codex app, CLI and IDE' : 'Codex not found', p.codex, p.codex.installed)}
      ${check}
      <div class="ai-ext"><div class="grow"><b>Claude extension</b><span>${p.desktop.extension ? 'Installed in Claude' : 'Claude installs and runs Droid itself. Try this if Claude still doesn’t list Droid.'}</span></div><button class="btn sm" data-ai="ext">${p.desktop.extension ? 'Reinstall' : 'Install'}</button></div>
      <div class="row" style="margin-top:10px">${bridge}<button class="link-btn" data-ai="diag" style="margin-left:auto">Details</button></div>
      ${AI.diag ? `<div class="ai-diag"><pre>${esc(AI.diag)}</pre><div class="row"><button class="btn sm" data-ai="copydiag">Copy details</button><button class="link-btn" data-ai="hidediag">Hide</button></div></div>` : ''}
    </div>
    <div class="panel"><h3>Sign-ins on this computer</h3><p>The chat here uses these first. Nothing extra to pay for beyond your plans.</p>
      <div class="ai-conn"><div class="grow"><b>Claude Code</b><span>${st.cli.claude ? esc(`${st.cli.claude.version || 'found'} · ${st.cli.claude.source}`) : 'Not found'}</span></div>${st.cli.claude ? `<span class="pill ok">Ready</span>` : `<button class="btn sm" data-ai="open" data-url="https://claude.com/download">Get</button>`}</div>
      <div class="ai-conn"><div class="grow"><b>Codex (GPT)</b><span>${st.cli.codex ? esc(`${st.cli.codex.version || 'found'} · ${st.cli.codex.source}`) : 'Not found'}</span></div>${st.cli.codex ? `<span class="pill ok">Ready</span>` : `<button class="btn sm" data-ai="open" data-url="https://chatgpt.com/download">Get</button>`}</div>
    </div>
    <div class="panel"><h3>API keys (optional)</h3><p>Use a key instead of a sign-in. Kept encrypted on this computer.</p>
      ${st.providers.map((pv) => `<div class="field" style="margin-bottom:10px"><label>${esc(pv.name)} ${pv.hasKey ? '<span class="pill ok">Saved</span>' : ''}</label>
        <div class="row"><input class="input" type="password" data-key="${pv.id}" placeholder="${pv.hasKey ? '•••••••• (saved)' : 'Paste key'}" style="flex:1"><button class="btn sm" data-ai="key" data-p="${pv.id}">Save</button></div>
        <div class="row"><input class="input" data-model="${pv.id}" value="${esc(pv.model)}" style="flex:1;height:28px;font-size:12px" title="Model"><button class="link-btn" data-ai="open" data-url="${esc(pv.keyUrl)}">Get a key</button>${pv.hasKey ? `<button class="link-btn" data-ai="delkey" data-p="${pv.id}" style="color:var(--bad)">Remove</button>` : ''}</div></div>`).join('')}
    </div>`;
}
async function aiClick(e) {
  const ex = e.target.closest('[data-ex]'); if (ex) { $('#aiQ').value = AI.draft = ex.dataset.ex; $('#aiQ').focus(); return; }
  const b = e.target.closest('[data-ai]'); if (!b) return;
  try {
    if (b.dataset.ai === 'on') { b.disabled = true; const r = await call('ai:connect', b.dataset.w); await aiRefresh(); renderAI(); if (r.check && !r.check.ok) toast({ kind: 'bad', title: 'Added, but the plugin didn’t start', text: r.check.error }); else toast({ kind: 'ok', title: 'Droid added', text: b.dataset.w === 'desktop' ? 'Quit the Claude app completely (⌘Q) and open it again to see it.' : 'Start a new session to use it.' }); }
    if (b.dataset.ai === 'ext') { b.disabled = true; const r = await call('ai:extension'); await aiRefresh(); renderAI(); toast({ kind: 'ok', title: r.opened ? 'Claude is installing Droid' : 'Droid.mcpb is ready', text: r.opened ? 'In Claude, click Install. Then open a new chat; Droid is under the tools (+) menu.' : 'Drag Droid.mcpb onto Claude’s Settings › Extensions page to install it.' }); }
    if (b.dataset.ai === 'diag') { b.disabled = true; AI.diag = 'Looking…'; renderAI(); const r = await call('ai:diagnose'); AI.diag = r.text; await aiRefresh(); renderAI(); }
    if (b.dataset.ai === 'copydiag') { await call('ai:copy', AI.diag || ''); toast({ kind: 'ok', title: 'Copied', text: 'Paste it into your chat with Claude.' }); }
    if (b.dataset.ai === 'hidediag') { AI.diag = null; renderAI(); }
    if (b.dataset.ai === 'verify') { b.disabled = true; await call('ai:verify'); await aiRefresh(); renderAI(); }
    if (b.dataset.ai === 'off') { await call('ai:disconnect', b.dataset.w); await aiRefresh(); renderAI(); }
    if (b.dataset.ai === 'open') call('shell:open', b.dataset.url);
    if (b.dataset.ai === 'key') { const k = $(`[data-key="${b.dataset.p}"]`).value; const m = $(`[data-model="${b.dataset.p}"]`).value; await call('ai:key', b.dataset.p, k || null, m); await aiRefresh(); renderAI(); toast({ kind: 'ok', title: 'Saved' }); }
    if (b.dataset.ai === 'delkey') { await call('ai:key', b.dataset.p, ''); await aiRefresh(); renderAI(); }
  } catch (err) { b.disabled = false; toast({ kind: 'bad', title: 'Couldn’t do that', text: err.message }); }
}
function aiPush(m) {
  const last = AI.log[AI.log.length - 1];
  if (last && last.role === 'thinking') AI.log.pop();
  AI.log.push(m);
  const log = $('#aiLog'); if (!log || S.view !== 'ai') return;
  if (log.querySelector('.ai-empty')) log.innerHTML = '';
  const t = log.querySelector('.thinking'); if (t) t.remove();
  log.insertAdjacentHTML('beforeend', aiItem(m));
  hydrateIcons(log);
  log.scrollTop = log.scrollHeight;
}
async function aiSend() {
  const q = $('#aiQ'); const text = (q.value || '').trim(); if (!text || AI.busy) return;
  q.value = AI.draft = '';
  AI.busy = true; $('#aiSend').hidden = true; $('#aiStop').hidden = false;
  aiPush({ role: 'user', text }); aiPush({ role: 'thinking' });
  try {
    const r = await call('ai:ask', text, { deviceId: AI.deviceId, provider: $('#aiWho').value });
    const lastAi = [...AI.log].reverse().find((m) => m.role === 'ai');
    if (r.text && r.text.trim() && !(lastAi && lastAi.text.trim() === r.text.trim())) aiPush({ role: 'ai', who: r.who, text: r.text }); else if (AI.log[AI.log.length - 1]?.role === 'thinking') AI.log.pop();
  } catch (err) { aiPush({ role: 'error', text: err.message }); }
  AI.busy = false;
  if (S.view === 'ai') { $('#aiSend').hidden = false; $('#aiStop').hidden = true; const t = $('#aiLog .thinking'); if (t) t.remove(); }
}
window.droid.on('ai:event', (e) => {
  const lastAi = [...AI.log].reverse().find((m) => m.role === 'ai');
  if (e.kind === 'text' && lastAi && lastAi.text.trim() === String(e.text).trim() && AI.log.indexOf(lastAi) >= AI.log.length - 2) return;
  if (e.kind === 'text') aiPush({ role: 'ai', who: AI.status?.provider === 'codex' ? 'GPT' : 'Claude', text: e.text, partial: true });
  else if (e.kind === 'tool') aiPush({ role: 'tool', name: e.name, args: e.args });
  else if (e.kind === 'image') aiPush({ role: 'image', data: e.data });
  else if (e.kind === 'log') aiPush({ role: 'log', text: e.text });
  else if (e.kind === 'tool-error') aiPush({ role: 'error', text: `${e.name}: ${e.text}` });
  else if (e.kind === 'thinking' && AI.log[AI.log.length - 1]?.role !== 'thinking') aiPush({ role: 'thinking' });
});
window.droid.on('ai:plugin', () => { if (S.view === 'ai' && !AI.busy) aiRefresh().then(() => { const side = $('.ai-side'); if (side) { side.innerHTML = aiSide(AI.status); hydrateIcons(side); } }); });
