// HTML layers on the canvas: re-drawn sharp when you zoom in (the saved picture stays the same), and played right
// on the page with "Play here" (the real page running live over the layer, so you see the motion in place).
import { app } from './app.js';
import { fabric } from './editor/fab.js';
import { htmlApi, posterTime } from './html-layer.js';
import { loadImage } from './editor/objects.js';
import { debounce, h, ico } from './ui.js';

const CAP_PX = 7000; // longest side of a sharp copy
let wired = null; let running = 0; let again = false;

export function wireHtmlLive(ed) {
  if (wired === ed) return; wired = ed;
  const go = debounce(() => sharpen(ed), 380);
  ed.on('view', go); ed.on('page', go); ed.on('modified', go); ed.on('change', go);
}
// Draw HTML layers that are zoomed past their picture's detail again at the size they show
async function sharpen(ed) {
  if (!ed.doc) return; if (running) { again = true; return; } running++; again = false;
  try {
    const z = ed.zoom() * (window.devicePixelRatio || 1);
    const vis = ed.canvas.getObjects().filter((o) => o.ro2Html && o.visible !== false && o.isOnScreen && o.isOnScreen());
    for (const o of vis) {
      const hl = o.ro2Html; const shown = Math.abs(o.scaleX) * o.width; // design px wide
      const need = (shown * z) / hl.w; const have = o._ro2Sharp ? o._ro2Sharp.k : o.width / hl.w;
      const cap = Math.min(6, CAP_PX / Math.max(hl.w, hl.h));
      if (need <= have * 1.15 || have >= cap * 0.98) continue;
      const k = Math.min(cap, need * 1.1); const sig = hl.html.length + ':' + hl.html.slice(-64) + ':' + JSON.stringify(hl.edits || {}).length;
      const r = await htmlApi.render({ html: hl.html, w: hl.w, h: hl.h }, { scale: k, t: posterTime(hl) * 1000 });
      if (o.ro2Html !== hl || !ed.canvas.getObjects().includes(o)) continue; // changed meanwhile
      const el = await loadImage(r.dataUrl);
      o._element = el; o._filterScalingX = el.naturalWidth / o.width; o._filterScalingY = el.naturalHeight / o.height;
      o._ro2Sharp = { k, sig }; o.objectCaching = false; o.dirty = true;
      ed.canvas.requestRenderAll();
    }
  } catch (e) { console.warn('[sharpen]', e); } finally { running--; if (again) { again = false; setTimeout(() => sharpen(ed), 50); } }
}

// ───── Play here ─────
let play = null;
export function playingOnCanvas() { return !!play; }
export async function playOnCanvas(ed, o) {
  stopPlay(); const hl = o.ro2Html; const c = ed.canvas;
  const key = await htmlApi.register({ html: hl.html, w: hl.w, h: hl.h });
  const root = h('div.inside-root.playing'); const frame = h('iframe.html-play', { sandbox: 'allow-scripts', title: 'Playing', src: `ro2://html/${key}.html?mode=live`, style: { width: hl.w + 'px', height: hl.h + 'px' } });
  const tag = h('button.play-tag', { html: ico('square') + '<span>Stop</span>', on: { click: () => stopPlay() } });
  root.append(frame); (c.wrapperEl || c.upperCanvasEl.parentNode).append(root);
  document.getElementById('canvasHost').append(tag);
  const place = () => {
    const kk = o.width / hl.w; const m = fabric.util.multiplyTransformMatrices(c.viewportTransform, fabric.util.multiplyTransformMatrices(o.calcTransformMatrix(), [kk, 0, 0, kk, -o.width / 2, -o.height / 2]));
    frame.style.transform = `matrix(${m.join(',')})`; frame.style.opacity = o.opacity ?? 1;
  };
  const onView = () => place(); ed.addEventListener('view', onView);
  const down = () => stopPlay(); c.on('mouse:down', down);
  const key2 = (e) => { if (e.key === 'Escape') stopPlay(); }; addEventListener('keydown', key2, true);
  play = { root, tag, off: () => { ed.removeEventListener('view', onView); c.off('mouse:down', down); removeEventListener('keydown', key2, true); } };
  place();
}
export function stopPlay() { if (!play) return; play.off(); play.root.remove(); play.tag.remove(); play = null; }
