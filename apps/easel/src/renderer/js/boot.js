// Easel — start-up, the title bar, menus, export, drag and drop, and live updates from the main process.
'use strict';

function applyTheme() {
  const t = S.settings.theme; const dark = t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'; $('#themeBtn').dataset.icon = dark ? 'sun' : 'moon'; hydrateIcons($('#titlebar')); checker = null; requestDraw();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

function exportSheet() {
  if (!S.doc) return; let fmt = 'png';
  const sh = sheet(`<div class="sh"><h2>Export</h2></div><div class="sb">
    <div class="field"><span>Format</span><div class="seg" id="exF"><button data-f="png" class="on">PNG</button><button data-f="jpg">JPG</button><button data-f="webp">WebP</button></div></div>
    <label class="field"><span>Size</span><select id="exS"><option value="0.5">50%</option><option value="1" selected>Full size (${S.doc.w}×${S.doc.h})</option><option value="2">200%</option></select></label>
    <label class="chk"><input type="checkbox" id="exT" ${S.doc.background ? '' : 'checked'}> Transparent background (PNG and WebP)</label>
    <p class="hint" style="margin:0">Tracing pictures are left out.</p></div>
    <div class="sf"><button class="btn" id="exCopy">Copy</button><span class="grow"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="exGo">Export…</button></div>`);
  sh.querySelectorAll('#exF button').forEach((b) => (b.onclick = () => { fmt = b.dataset.f; sh.querySelectorAll('#exF button').forEach((x) => x.classList.toggle('on', x === b)); }));
  const render = () => { const k = +sh.querySelector('#exS').value; const tr = sh.querySelector('#exT').checked && fmt !== 'jpg'; const full = Core.composite(S.doc, null, { skipTrace: true, background: tr ? null : S.doc.background || '#ffffff' }); const c = Core.canvas(S.doc.w * k, S.doc.h * k); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(full, 0, 0, c.width, c.height); return c; };
  sh.querySelector('#exCopy').onclick = async () => { await call('clipboard:image', render().toDataURL('image/png')); toast('Copied'); sh.close(); };
  sh.querySelector('#exGo').onclick = async () => {
    const dest = await call('export:ask', { base: S.doc.name, ext: fmt }); if (!dest) return;
    const c = render(); const f = await call('export:write', { data: c.toDataURL(fmt === 'jpg' ? 'image/jpeg' : 'image/' + fmt, 0.94), dest, base: S.doc.name, ext: fmt });
    sh.close(); toast('Exported', f.replace(S.info.home, '~')); call('shell:reveal', f);
  };
}

$('#homeBtn').onclick = () => showHome();
$('#homeNew').onclick = () => newDocSheet();
$('#homeRoot').onclick = () => call('drawings:reveal');
$('#undoBtn').onclick = () => undo(); $('#redoBtn').onclick = () => redo();
$('#exportBtn').onclick = exportSheet;
$('#timelapseBtn').onclick = () => S.doc && Timelapse.sheetUI();
$('#themeBtn').onclick = async () => { const dark = document.documentElement.dataset.theme === 'dark'; S.settings = await call('settings:set', { theme: dark ? 'light' : 'dark' }); applyTheme(); };
$('#zoomIn').onclick = () => zoomAt(S.view.z * 1.25); $('#zoomOut').onclick = () => zoomAt(S.view.z / 1.25); $('#zoomFit').onclick = fit; $('#zoomPct').onclick = () => zoomAt(1);
const nameIn = $('#docName');
nameIn.onchange = () => { const v = nameIn.value.trim(); if (!S.doc || !v) { nameIn.value = S.doc ? S.doc.name : ''; return; } S.doc.name = v; scheduleSave(); };
nameIn.onkeydown = (e) => { if (e.key === 'Enter') nameIn.blur(); };

E.on('menu', (c) => {
  if (c === 'new') newDocSheet(); else if (c === 'home') showHome(); else if (c === 'export') exportSheet(); else if (c === 'timelapse') S.doc && Timelapse.sheetUI();
  else if (c === 'undo') undo(); else if (c === 'redo') redo(); else if (c === 'fit') fit(); else if (c === 'actual') zoomAt(1); else if (c === 'zoomIn') zoomAt(S.view.z * 1.25); else if (c === 'zoomOut') zoomAt(S.view.z / 1.25);
});
E.on('bridge:status', (b) => { $('#aiDot').classList.toggle('on', !!(b && b.connected)); });
E.on('ai:client', (c) => { S.ai.client = c; });

// dropping pictures: references
const stageEl = $('#stage');
['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files') && S.doc) { e.preventDefault(); $('#dropHint').hidden = false; } }));
['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => { if (ev === 'dragleave' && e.relatedTarget) return; $('#dropHint').hidden = true; }));
document.addEventListener('drop', async (e) => {
  if (!S.doc || !e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault();
  const files = [...e.dataTransfer.files].filter((f) => /image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|heic|avif)$/i.test(f.name));
  for (const f of files) { const p = E.pathFor(f); if (p) await Panels.addRefFile(p); }
  if (files.length) { $$('#panelTabs button')[1].click(); toast(files.length > 1 ? `${files.length} references added` : 'Reference added', 'Trace it, pick colours from it, or ask Claude for a caricature.'); }
});

addEventListener('beforeunload', () => { if (S.doc && (S.saveT || S.dirtyPx.size || S.logPending.length)) save(); });
setInterval(() => { if (S.doc && S.logPending.length > 400) save(); }, 10000);

(async () => {
  S.info = await call('app:info'); S.settings = await call('settings:get');
  document.body.classList.add(S.info.platform === 'darwin' ? 'mac' : S.info.platform === 'win32' ? 'win' : 'linux');
  applyTheme(); hydrateIcons(); Panels.tools(); Picker.build($('#picker'));
  S.stabilizer = S.settings.stabilizer == null ? 0.4 : S.settings.stabilizer;
  S.brush = Core.BRUSHES[S.settings.brush] ? S.settings.brush : 'ink'; setTool('brush'); setColor(S.color);
  let opened = false;
  if (S.settings.lastDrawing) { try { await openDoc(await call('drawings:load', S.settings.lastDrawing)); opened = true; } catch {} }
  if (!opened) await showHome();
  updateUndoButtons(); resizeView();
  E.ready();
})();
