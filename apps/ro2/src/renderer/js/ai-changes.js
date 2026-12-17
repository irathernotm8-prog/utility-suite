// "Undo what the AI just did": before an AI first changes a design, RO2 keeps a copy of the whole design. One click
// goes back to it (every page, the timeline, new pages and all), and one more puts the AI's version back.
// Hold "Compare" to see the page as it was. A run of AI changes is one turn of the in-app chat, or, for Claude
// Desktop / Code / Codex, changes less than two minutes apart.
import { app, openDoc, saveNow } from './app.js';
import { fabric } from './editor/fab.js';
import { h, ico, toast, toastErr, confirmBox } from './ui.js';

let cp = null; // { docId, before, after, file, client, last, userEdits, pages }
let busy = 0; let fresh = false; let chip = null;
const GAP = 120000;

export function beginTurn() { fresh = true; }
export function aiWorking(on) { busy += on ? 1 : -1; }
// call before an AI changes the open design (a new checkpoint when the user changed things in between)
export function beforeAiChange(client) {
  const e = app.editor; if (!e || app.view !== 'editor' || !e.doc) return;
  const now = Date.now();
  if (cp && !fresh && cp.docId === e.doc.id && !cp.after && !cp.userEdits && now - cp.last < GAP) { cp.last = now; cp.client = client || cp.client; return; }
  fresh = false;
  cp = { docId: e.doc.id, before: JSON.stringify(e.toFile()), after: null, file: app.file, client: client || 'The AI', last: now, userEdits: false };
  watch(e); show();
}
let watched = null;
function watch(e) {
  if (watched === e) return; watched = e;
  e.on('change', () => { if (cp && !busy && !cp.restoring && e.doc && e.doc.id === cp.docId) cp.userEdits = true; });
  e.on('pages', () => show());
}
app.on('doc', () => setTimeout(show, 0));

export const hasAiChanges = () => !!(cp && app.editor && app.editor.doc && app.editor.doc.id === cp.docId);
export async function undoAi() {
  if (!hasAiChanges() || cp.after) return;
  if (cp.userEdits && !(await confirmBox('Undo the AI’s changes?', 'This goes back to the design as it was before the AI started, so changes you made since then are undone too. You can put them back with Redo AI changes.', 'Undo AI changes'))) return;
  const e = app.editor; cp.restoring = true;
  try { cp.after = JSON.stringify(e.toFile()); const page = e.page; await openDoc(JSON.parse(cp.before), cp.file); await app.editor.gotoPage(Math.min(page, app.editor.doc.pages.length - 1)); await saveNow(true); toast('Back to before the AI’s changes.'); }
  catch (err) { cp.after = null; toastErr(err); } finally { cp.restoring = false; show(); }
}
export async function redoAi() {
  if (!cp || !cp.after) return; const e = app.editor; cp.restoring = true;
  try { const page = e.page; await openDoc(JSON.parse(cp.after), cp.file); cp.after = null; cp.userEdits = false; await app.editor.gotoPage(Math.min(page, app.editor.doc.pages.length - 1)); await saveNow(true); toast('The AI’s changes are back.'); }
  catch (err) { toastErr(err); } finally { cp.restoring = false; show(); }
}
export function forget() { cp = null; show(); }

// a picture of page i of a saved design (for Compare)
async function pageImage(data, i, ed) {
  const p = data.pages[i]; if (!p) return null;
  const objs = JSON.parse(JSON.stringify(p.objects || [])); const assets = data.assets || {};
  const walk = (o) => { if (o.assetId && assets[o.assetId]) o.src = assets[o.assetId]; (o.objects || []).forEach(walk); if (o.clipPath) walk(o.clipPath); };
  objs.forEach(walk);
  const sc = new fabric.StaticCanvas(document.createElement('canvas'), { width: data.width, height: data.height, enableRetinaScaling: false, renderOnAddRemove: false });
  sc.add(ed.makeBgObject(p.bg || { color: '#ffffff' }));
  sc.add(...(await fabric.util.enlivenObjects(objs)).filter((o) => o.visible !== false));
  const k = Math.min(2, 1600 / Math.max(data.width, data.height)); const url = sc.toCanvasElement(k).toDataURL('image/jpeg', 0.9); sc.dispose(); return url;
}
async function compare(on) {
  const e = app.editor; const host = document.getElementById('canvasHost');
  host.querySelector('.ai-before')?.remove(); if (!on || !hasAiChanges()) return;
  const data = JSON.parse(cp.after ? cp.after : cp.before);
  const url = await pageImage(data, e.page, e).catch(() => null);
  const v = e.canvas.viewportTransform; const box = h('div.ai-before', { style: { left: v[4] + 'px', top: v[5] + 'px', width: e.W * v[0] + 'px', height: e.H * v[3] + 'px' } });
  box.append(url ? h('img', { src: url }) : h('div.ai-before-none', 'This page didn’t exist'), h('span.ai-before-tag', cp.after ? 'With the AI’s changes' : 'Before the AI'));
  if (chip && chip.dataset.holding === '1') host.append(box);
}

function show() {
  const host = document.getElementById('canvasHost'); if (!host) return;
  if (!hasAiChanges()) { chip?.remove(); chip = null; return; }
  if (!chip || !chip.isConnected) { chip = h('div.ai-changes'); host.append(chip); }
  chip.innerHTML = '';
  const hold = h('button.btn.sm.ghost', { html: ico('git-compare') + '<span>Hold to compare</span>', title: 'Hold to see this page the other way' });
  const start = (ev) => { ev.preventDefault(); chip.dataset.holding = '1'; compare(true); };
  const end = () => { chip.dataset.holding = '0'; compare(false); };
  hold.addEventListener('pointerdown', start); hold.addEventListener('pointerup', end); hold.addEventListener('pointerleave', end);
  chip.append(h('span.ai-ch-dot'), h('span.ai-ch-t', cp.after ? 'AI changes undone' : `${cp.client} changed this design`), hold,
    cp.after ? h('button.btn.sm', { html: ico('redo-2') + '<span>Redo AI changes</span>', on: { click: redoAi } }) : h('button.btn.sm', { html: ico('undo-2') + '<span>Undo AI changes</span>', title: 'Go back to the design as it was before the AI started (one step)', on: { click: undoAi } }),
    h('button.btn.ghost.icon.sm', { title: 'Hide', html: ico('x'), on: { click: forget } }));
}
