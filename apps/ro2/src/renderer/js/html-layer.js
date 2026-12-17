// HTML layers: a page of HTML/CSS/JS laid out at its own size (usually the whole design), shown on the canvas as a
// picture of one moment (the "poster") and recorded frame by frame for video. The code lives in o.ro2Html:
//   { html, w, h, animated, duration (s), poster (s), edits } — edits: the user's hand edits (html-edits.js)
import { fabric, uid } from './editor/fab.js';
import { loadImage } from './editor/objects.js';
import { carryEdits, stripBlock, withBlock, pickable, editCount } from './html-edits.js';

export const isHtml = (o) => !!(o && o.ro2Html);
export const isVideo = (o) => !!(o && o.ro2Video);
// The HTML calls, with the design's own pictures (ro2://asset/<id>) shared with the page first
const shared = new Set();
async function share(spec) {
  const ed = (await import('./app.js')).app.editor; if (!ed || !spec || !spec.html) return;
  for (const [, id] of String(spec.html).matchAll(/ro2:\/\/asset\/(a[\w-]+)/g)) {
    const url = ed.assetUrl(id); const k = id + ':' + (url ? url.length : 0); if (!url || shared.has(k)) continue;
    await window.ro2.html.asset(id, url); shared.add(k);
  }
}
export const htmlApi = {
  register: async (spec) => { await share(spec); return window.ro2.html.register(spec); },
  render: async (spec, o) => { await share(spec); return window.ro2.html.render(spec, o); },
  inspect: async (spec) => { await share(spec); return window.ro2.html.inspect(spec); },
  layers: async (spec, o) => { await share(spec); return window.ro2.html.layers(spec, o); },
};
const snapScale = (w, h) => Math.max(1, Math.min(2, 2400 / Math.max(w, h)));

// how a page of HTML behaves (animated? how long?) and a picture of it
export async function renderHtml({ html, w, h, duration, poster }, { scale } = {}) {
  const info = await htmlApi.inspect({ html, w, h });
  const animated = !!info.animated;
  const dur = duration > 0 ? +duration : animated ? Math.round(info.durationMs / 100) / 10 || 5 : 0;
  // the picture shown on the canvas: the finished state of an animation (or the moment the user chose)
  const t = poster != null ? +poster : animated ? Math.max(0, dur - 1 / 30) : 0;
  const k = scale || snapScale(w, h);
  const r = await htmlApi.render({ html, w, h }, { scale: k, t: t * 1000 });
  return { dataUrl: r.dataUrl, k, animated, duration: dur, poster: t, meta: r.meta, logs: [...(info.logs || []), ...(r.logs || [])].slice(0, 8) };
}

// A new HTML layer at x/y (top-left, design px), w×h CSS px
export async function makeHtml(ed, { html, name, x, y, width, height, duration, poster }) {
  const w = Math.round(width || ed.W), h = Math.round(height || ed.H);
  const r = await renderHtml({ html, w, h, duration, poster });
  const el = await loadImage(r.dataUrl);
  const o = new fabric.FabricImage(el, { ro2Name: name || 'HTML', assetId: ed.addAsset(r.dataUrl) });
  o.set({ scaleX: w / el.naturalWidth, scaleY: h / el.naturalHeight, left: (x ?? (ed.W - w) / 2) + w / 2, top: (y ?? (ed.H - h) / 2) + h / 2 });
  o.ro2Html = { html: stripBlock(html), w, h, animated: r.animated, duration: r.duration, poster: poster != null ? +poster : null, durationSet: duration > 0, edits: {} };
  o.id = uid();
  return { o, info: r };
}
// New code / timing for an existing HTML layer; keeps where it sits and how big it shows, and the user's hand edits.
// patch: { html?, duration?, poster?, resetEdits?: true | [ids] }. Returns the render info + { carried } when code changed.
export async function updateHtml(ed, o, patch = {}) {
  const cur = o.ro2Html; const next = { ...cur, ...patch }; delete next.resetEdits; let carried = null;
  let edits = { ...(cur.edits || {}) };
  if (patch.resetEdits === true) edits = {}; else if (Array.isArray(patch.resetEdits)) patch.resetEdits.forEach((id) => delete edits[id]);
  if (patch.html != null || patch.resetEdits) {
    const code = patch.html != null ? patch.html : cur.html;
    if (Object.keys(edits).length) { carried = carryEdits(code, edits); next.html = carried.html; edits = carried.edits; }
    else next.html = stripBlock(code);
  }
  next.edits = edits;
  const r = await renderHtml({ html: next.html, w: next.w, h: next.h, duration: patch.duration ?? (cur.durationSet ? cur.duration : undefined), poster: next.poster });
  await setPoster(ed, o, r.dataUrl);
  o.ro2Html = { ...next, animated: r.animated, duration: r.duration, durationSet: patch.duration != null || !!cur.durationSet };
  return { ...r, carried };
}
// show a new picture for the layer, same place and shown size
async function setPoster(ed, o, dataUrl) {
  const el = await loadImage(dataUrl);
  const shownW = o.getScaledWidth(), shownH = o.getScaledHeight();
  o.setElement(el); o.set({ width: el.naturalWidth, height: el.naturalHeight, cropX: 0, cropY: 0, scaleX: (shownW / el.naturalWidth) * Math.sign(o.scaleX || 1), scaleY: (shownH / el.naturalHeight) * Math.sign(o.scaleY || 1) });
  o.assetId = ed.addAsset(dataUrl); o._ro2Sharp = null; o._filterScalingX = 1; o._filterScalingY = 1;
  o.dirty = true; o.setCoords(); ed.canvas.requestRenderAll();
}
export const posterTime = (hl) => (hl.poster != null ? +hl.poster : hl.animated ? Math.max(0, hl.duration - 1 / 30) : 0);
// Hand edits (and retyped text) → the layer, quickly: no re-inspection of the animation. Returns the elements.
export async function applyEdits(ed, o, { html, edits }) {
  const hl = o.ro2Html; const code = withBlock(html ?? hl.html, edits);
  const r = await htmlApi.render({ html: pickable(code), w: hl.w, h: hl.h }, { scale: snapScale(hl.w, hl.h), t: posterTime(hl) * 1000, elements: true });
  await setPoster(ed, o, r.dataUrl);
  o.ro2Html = { ...hl, html: code, edits };
  return r.elements || [];
}
// Where the elements are right now (for editing inside), without changing anything
export async function elementsOf(o) {
  const hl = o.ro2Html;
  const r = await htmlApi.render({ html: pickable(hl.html), w: hl.w, h: hl.h }, { scale: Math.min(1, 640 / Math.max(hl.w, hl.h)), t: posterTime(hl) * 1000, elements: true });
  return r.elements || [];
}
export { editCount };
// Before a big export: the HTML layers of a page's objects re-drawn sharp at that size (json objects, in place)
export async function sharpenHtml(objs, scale) {
  for (const j of objs) {
    if (j.ro2Html) {
      const need = (j.width * Math.abs(j.scaleX || 1) * scale) / j.ro2Html.w; // px per CSS px
      if (need <= (j.width / j.ro2Html.w) * 1.05) continue;
      const r = await htmlApi.render({ html: j.ro2Html.html, w: j.ro2Html.w, h: j.ro2Html.h }, { scale: Math.min(6, need), t: (j.ro2Html.poster ?? (j.ro2Html.animated ? Math.max(0, j.ro2Html.duration - 1 / 30) : 0)) * 1000 });
      const shownW = j.width * (j.scaleX || 1), shownH = j.height * (j.scaleY || 1);
      j.src = r.dataUrl; j.width = r.w; j.height = r.h; j.scaleX = (shownW / r.w) * Math.sign(j.scaleX || 1); j.scaleY = (shownH / r.h) * Math.sign(j.scaleY || 1); j.cropX = 0; j.cropY = 0;
    }
    if (j.objects) await sharpenHtml(j.objects, scale);
  }
  return objs;
}

// Starter code for a new layer at w×h
export function starterHtml(w, h, brand) {
  const c = (brand && brand.colors) || []; const bg = c[0] || '#0f172a', accent = c[1] || '#46e6a2';
  const head = (brand && brand.fonts && brand.fonts.heading && brand.fonts.heading.family) || 'Poppins', body = (brand && brand.fonts && brand.fonts.body && brand.fonts.body.family) || 'Inter';
  const u = Math.min(w, h) / 1080;
  return `<html data-duration="5">
<style>
  .page { position: absolute; inset: 0; background: ${bg}; color: #fff; display: grid; place-content: center; text-align: center; padding: ${Math.round(80 * u)}px; font-family: "${body}"; }
  h1 { font: 800 ${Math.round(120 * u)}px/1.02 "${head}"; margin: 0 0 ${Math.round(28 * u)}px; letter-spacing: -0.02em; }
  p { font-size: ${Math.round(40 * u)}px; margin: 0; opacity: .8; }
  .accent { color: ${accent}; }
  /* animations play when you export a video or GIF */
  h1, p { animation: rise 1s cubic-bezier(.2,.7,.2,1) both; }
  p { animation-delay: .35s; }
  @keyframes rise { from { opacity: 0; transform: translateY(${Math.round(40 * u)}px); } }
</style>
<div class="page">
  <h1>Your <span class="accent">headline</span> here</h1>
  <p>Write HTML and CSS at ${w} × ${h} px. It becomes a layer.</p>
</div>
</html>`;
}
