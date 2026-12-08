// Trace — the Utility Suite link (src/suitelink.js is an unchanged copy of tools/suitelink.js).
//   Other apps send Trace a finished project: charts, notes and guides with pictures (Datum's "Map it in Trace"
//   and "Write a guide in Trace"). Trace makes it as a new project, so nothing open is ever overwritten.
//   Chart steps can carry a live number from Datum (node.live): Trace asks Datum for it while the chart is open.
'use strict';
const { serve, connect } = require('./suitelink');

const NODE_TYPES = ['step', 'start', 'end', 'decision', 'and', 'or', 'person', 'folder', 'file', 'note', 'image'];
const COLORS = ['violet', 'blue', 'cyan', 'teal', 'green', 'lime', 'amber', 'orange', 'rose', 'pink', 'slate'];
const str = (v, n = 200) => String(v == null ? '' : v).slice(0, n);

// spec: { name, color, charts: [{ title, orientation, nodes: [{ key, type, title, sub, note, color, image, live }], edges: [{ from, to, label }] }],
//         notes: [{ title, html }], guides: [{ title, intro, steps: [{ title, html, image }] }] }   (image = a data: URL)
function buildProject(store, spec, { uid, toStorable }) {
  if (!spec || typeof spec !== 'object') throw new Error('Nothing to import');
  const now = new Date().toISOString();
  const project = store.create({ name: str(spec.name || 'From the suite', 120), color: COLORS.includes(spec.color) ? spec.color : 'blue' });
  const media = (dataUrl, label) => {
    const m = /^data:image\/(png|jpe?g|gif|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(dataUrl || ''));
    if (!m) return null;
    return store.addMedia(project.id, toStorable(Buffer.from(m[2], 'base64')), { source: 'import', name: str(label, 120) }).id;
  };
  const items = [];
  for (const c of (spec.charts || []).slice(0, 20)) {
    const keys = {};
    const nodes = (c.nodes || []).slice(0, 500).map((n) => {
      const id = uid(10); keys[n.key] = id;
      const img = n.image ? media(n.image, n.title) : null;
      const node = { id, type: NODE_TYPES.includes(n.type) ? n.type : 'step', title: str(n.title), sub: str(n.sub), color: COLORS.includes(n.color) ? n.color : '', note: str(n.note, 20000), images: img ? [img] : [], rules: [], link: '' };
      if (n.live && n.live.app === 'datum') node.live = { app: 'datum', project: n.live.project ? str(n.live.project, 1000) : null, dashboard: str(n.live.dashboard), widget: str(n.live.widget, 40) };
      return node;
    });
    const edges = (c.edges || []).filter((e) => keys[e.from] && keys[e.to] && e.from !== e.to).slice(0, 1000).map((e) => ({ id: uid(10), from: keys[e.from], to: keys[e.to], label: str(e.label, 80) }));
    items.push({ id: uid(10), type: 'chart', title: str(c.title || 'Chart'), orientation: c.orientation === 'horizontal' ? 'horizontal' : 'vertical', layout: 'auto', edgeStyle: 'elbow', spacing: 1, nodes, edges, scenarios: [], created: now, updated: now });
  }
  for (const n of (spec.notes || []).slice(0, 50)) items.push({ id: uid(10), type: 'note', title: str(n.title || 'Note'), html: str(n.html, 200000), created: now, updated: now });
  for (const g of (spec.guides || []).slice(0, 20)) {
    items.push({ id: uid(10), type: 'guide', title: str(g.title || 'Guide'), intro: str(g.intro, 20000), created: now, updated: now,
      steps: (g.steps || []).slice(0, 200).map((s) => ({ id: uid(10), media: s.image ? media(s.image, s.title) : null, title: str(s.title), html: str(s.html, 50000) })) });
  }
  project.items = items;
  project.lastView = items[0] ? { kind: 'item', id: items[0].id } : { kind: 'home' };
  store.save(project);
  return { id: project.id, name: project.name, items: items.map((i) => ({ type: i.type, title: i.title })) };
}

function start({ app, store, uid, toStorable, onImported }) {
  const server = serve('trace', {
    version: app.getVersion(),
    calls: {
      importProject: (spec) => { const r = buildProject(store, spec, { uid, toStorable }); onImported(r); return r; },
      listProjects: () => store.list().map((p) => ({ id: p.id, name: p.name, updated: p.updated, counts: p.counts })),
    },
    onError: (e) => console.warn('suite link', e.message),
  });
  // live numbers from Datum
  let datum = null;
  const link = () => (datum ||= connect('datum', { retryMs: 5000, timeout: 20000 }));
  async function datumValues(reqs) {
    const l = link();
    if (!l.up) await new Promise((r) => setTimeout(r, 400));
    if (!l.up) return { online: false, values: [] };
    const values = [];
    for (const q of (reqs || []).slice(0, 60)) {
      try {
        const r = await l.call('run', 'dashboard_data', { dashboard: q.dashboard, widget: q.widget, project: q.project || undefined });
        const t = (r.content || []).map((c) => c.text).join('');
        if (r.isError) { values.push({ ok: false, error: t }); continue; }
        const w = (JSON.parse(t).widgets || [])[0];
        values.push({ ok: true, value: w ? String(w.shows || '').split(' | ')[0] : '' });
      } catch (e) { values.push({ ok: false, error: e.message }); }
    }
    return { online: true, values };
  }
  app.on('will-quit', () => { server.close(); if (datum) datum.stop(); });
  return { datumValues };
}

module.exports = { start, buildProject };
