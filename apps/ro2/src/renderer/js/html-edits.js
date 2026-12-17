// Hand edits inside an HTML layer, kept in the HTML itself so the page stays live (animations, AI edits):
//  - an element the user touched gets a stable id attribute, data-ro2="e7", added to its start tag (nothing else in
//    the code changes, so an AI's find & replace keeps working);
//  - moves, sizes, colours, fonts, hiding live in one <style id="ro2-edits"> block, rebuilt from o.ro2Html.edits;
//  - retyped text is written into the element's content in the code.
// For picking, every start tag gets a throwaway data-ro2s="<n>" in a copy that is only rendered (never saved).
// Works on the code as text (tags found by a scan that skips comments, scripts and styles), not by re-serialising a
// parsed DOM, so the AI's formatting is left exactly as it wrote it.

const SKIP = new Set(['html', 'head', 'body', 'meta', 'link', 'script', 'style', 'title', 'base', 'br', 'wbr', 'source', 'track', 'template', 'noscript', 'param', 'col', 'colgroup']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const BLOCK_RE = /\s*<style id="ro2-edits">[\s\S]*?<\/style>/gi;

// the code with comments and the insides of script/style/textarea/title blanked out (same length, so indexes match)
export function mask(src) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return src
    .replace(/<!--[\s\S]*?(-->|$)/g, blank)
    .replace(/(<(script|style|textarea|title)\b[^>]*>)([\s\S]*?)(<\/\2\s*>|$)/gi, (m, open, _t, body, close) => open + blank(body) + close);
}
// start tags that can carry an id, in order: { n, tag, start, nameEnd, end, attrs }
export function startTags(src, m = mask(src)) {
  const out = []; const re = /<([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])/g; let r; let n = 0;
  while ((r = re.exec(m))) {
    const tag = r[1].toLowerCase(); const nameEnd = r.index + r[0].length;
    const end = findTagEnd(m, nameEnd); if (end < 0) break;
    if (SKIP.has(tag)) continue;
    out.push({ n: n++, tag, start: r.index, nameEnd, end, attrs: src.slice(nameEnd, end) });
  }
  return out;
}
function findTagEnd(m, i) { // the index just after the '>' that closes a start tag (quotes respected)
  let q = null;
  for (; i < m.length; i++) { const c = m[i]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === '>') return i + 1; }
  return -1;
}
const idOf = (t) => { const r = /\sdata-ro2="([^"]+)"/.exec(t.attrs); return r ? r[1] : null; };

// A copy where every element says which start tag it came from (for picking in the rendered page)
export function pickable(src) {
  const tags = startTags(src); let out = ''; let at = 0;
  for (const t of tags) { out += src.slice(at, t.nameEnd) + ` data-ro2s="${t.n}"`; at = t.nameEnd; }
  return out + src.slice(at);
}
// The stable id of start tag n, adding one if it has none → { src, id }
export function ensureId(src, n) {
  const t = startTags(src).find((x) => x.n === n); if (!t) throw new Error('That part of the HTML has changed. Try again.');
  const have = idOf(t); if (have) return { src, id: have };
  const used = [...src.matchAll(/data-ro2="e(\d+)"/g)].map((r) => +r[1]); const id = 'e' + (used.length ? Math.max(...used) + 1 : 1);
  return { src: src.slice(0, t.nameEnd) + ` data-ro2="${id}"` + src.slice(t.nameEnd), id };
}
const tagById = (src, id, m) => startTags(src, m).find((t) => idOf(t) === id);
// where an element's content sits in the code: [from, to)
function contentRange(src, t, m = mask(src)) {
  if (VOID.has(t.tag) || /\/\s*>$/.test(src.slice(t.start, t.end))) return null;
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])/g; re.lastIndex = t.end; let depth = 1; let r;
  while ((r = re.exec(m))) {
    if (r[2].toLowerCase() !== t.tag) continue;
    if (r[1]) { if (--depth === 0) return [t.end, r.index]; }
    else { const e = findTagEnd(m, r.index + r[0].length); if (e > 0 && !/\/\s*>$/.test(m.slice(r.index, e))) depth++; }
  }
  return null;
}
export function innerOf(src, id) { const m = mask(src); const t = tagById(src, id, m); if (!t) return null; const r = contentRange(src, t, m); return r ? src.slice(r[0], r[1]) : null; }
export function setInner(src, id, html) { const m = mask(src); const t = tagById(src, id, m); if (!t) throw new Error('That element is no longer in the HTML.'); const r = contentRange(src, t, m); if (!r) throw new Error('That element has no text to change.'); return src.slice(0, r[0]) + html + src.slice(r[1]); }

// What an element looked like when it was edited, so a rewrite of the code can find it again
export function signature(src, id) {
  const t = tagById(src, id); if (!t) return null;
  const cls = (/\sclass="([^"]*)"/.exec(t.attrs) || [])[1] || ''; const srcAttr = (/\ssrc="([^"]{0,200})/.exec(t.attrs) || [])[1] || '';
  return { tag: t.tag, cls, src: srcAttr, text: textOf(innerOf(src, id) || '') };
}
const textOf = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

// Inline HTML the user typed, kept to text and simple inline tags
const INLINE = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'SPAN', 'BR', 'SMALL', 'MARK', 'A', 'SUP', 'SUB']);
export function cleanInline(html) {
  const d = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html'); const root = d.body.firstChild;
  const walk = (n) => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 1) {
        if (!INLINE.has(c.tagName)) { walk(c); c.replaceWith(...c.childNodes); continue; }
        for (const a of [...c.attributes]) if (!['class', 'style', 'data-ro2', 'href'].includes(a.name)) c.removeAttribute(a.name);
        if (c.hasAttribute('href') && !/^https?:/i.test(c.getAttribute('href'))) c.removeAttribute('href');
        walk(c);
      } else if (c.nodeType !== 3) c.remove();
    }
  };
  walk(root); return root.innerHTML;
}

// ───── the edits block ─────
const num = (v) => Math.round(v * 100) / 100;
const cssStr = (v) => String(v).replace(/[<>;{}"\\]/g, '');
export function cssFor(edits) {
  const rules = [];
  for (const [id, e] of Object.entries(edits || {})) {
    if (e.lost) continue; const p = [];
    if (e.dx || e.dy) p.push(`translate:${num(e.dx || 0)}px ${num(e.dy || 0)}px`);
    if (e.w > 0) p.push(`width:${num(e.w)}px`, 'min-width:0', 'max-width:none', 'flex:none');
    if (e.h > 0) p.push(`height:${num(e.h)}px`, 'min-height:0', 'max-height:none');
    if (e.color) p.push(`color:${cssStr(e.color)}`, `-webkit-text-fill-color:${cssStr(e.color)}`);
    if (e.bg) p.push(`background:${cssStr(e.bg)}`);
    if (e.font) p.push(`font-family:"${cssStr(e.font)}"`);
    if (e.size > 0) p.push(`font-size:${num(e.size)}px`);
    if (e.weight) p.push(`font-weight:${+e.weight}`);
    if (e.italic != null) p.push(`font-style:${e.italic ? 'italic' : 'normal'}`);
    if (e.align) p.push(`text-align:${cssStr(e.align)}`);
    if (e.opacity != null) p.push(`opacity:${num(e.opacity)}`);
    if (e.radius != null) p.push(`border-radius:${num(e.radius)}px`);
    if (e.hidden) p.push('visibility:hidden');
    if (p.length) rules.push(`[data-ro2="${id}"]{${p.map((x) => x + '!important').join(';')}}`);
  }
  return rules.join('\n');
}
export const stripBlock = (src) => src.replace(BLOCK_RE, '');
export function withBlock(src, edits) {
  const s = stripBlock(src); const css = cssFor(edits); if (!css) return s;
  const block = `\n<style id="ro2-edits">\n/* Your hand edits in RO2. RO2 keeps these when the code changes. */\n${css}\n</style>`;
  const i = s.search(/<\/body\s*>/i); if (i >= 0) return s.slice(0, i) + block + '\n' + s.slice(i);
  const j = s.search(/<\/html\s*>/i); if (j >= 0) return s.slice(0, j) + block + '\n' + s.slice(j);
  return s + block;
}

// New code for a layer that has hand edits (an AI rewrite, or the code editor): put the edits back.
// Edits whose element is gone are matched again by tag + text (or class, or image address); the rest are reported.
export function carryEdits(newSrc, edits) {
  let src = stripBlock(newSrc); const next = {}; const lost = []; const reattached = [];
  const ids = new Set([...src.matchAll(/data-ro2="([^"]+)"/g)].map((r) => r[1]));
  for (const [id, e] of Object.entries(edits || {})) {
    if (ids.has(id)) { next[id] = { ...e, lost: undefined }; continue; }
    const s = e.sig; let found = null;
    if (s) {
      const tags = startTags(src).filter((t) => t.tag === s.tag && !idOf(t));
      const m = mask(src);
      const score = (t) => { const r = contentRange(src, t, m); const tx = r ? textOf(src.slice(r[0], r[1])) : ''; const cls = (/\sclass="([^"]*)"/.exec(t.attrs) || [])[1] || ''; const im = (/\ssrc="([^"]{0,200})/.exec(t.attrs) || [])[1] || '';
        return (s.text && tx === s.text ? 3 : s.was && tx === s.was ? 3 : 0) + (s.src && im === s.src ? 3 : 0) + (s.cls && cls === s.cls ? 1 : 0); };
      const best = tags.map((t) => [t, score(t)]).filter(([, k]) => k >= (s.text || s.was || s.src ? 3 : 1)).sort((a, b) => b[1] - a[1]);
      if (best.length && (best.length === 1 || best[0][1] > best[1][1])) found = best[0][0];
    }
    if (found) { src = src.slice(0, found.nameEnd) + ` data-ro2="${id}"` + src.slice(found.nameEnd); next[id] = { ...e, lost: undefined }; reattached.push(id); ids.add(id); }
    else { next[id] = { ...e, lost: true }; lost.push(id); }
  }
  return { html: withBlock(src, next), edits: next, lost, reattached };
}
export const editCount = (edits) => Object.values(edits || {}).filter((e) => !e.lost).length;
export function describeEdit(id, e) {
  const s = e.sig || {}; const what = s.text ? `“${s.text.slice(0, 40)}”` : s.cls ? `${s.tag}.${s.cls.split(' ')[0]}` : `<${s.tag || '?'}>`;
  return `${id} ${what}`;
}
