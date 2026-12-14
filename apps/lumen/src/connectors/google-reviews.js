// Google reviews for one or more business locations, through the Google Places API (New) with an API key.
// Gives each location's star rating, total review count and the most recent reviews Google returns (up to five).
// Every sync stores the rating and count for the day, so Lumen can chart them over time.
// (Google's Business Profile API returns every review and lets you reply, but needs Google to approve access first.)
const BASE = 'https://places.googleapis.com/v1';
const isPlaceId = (s) => /^[A-Za-z0-9_-]{20,}$/.test(s) && !/\s/.test(s);

async function call(url, key, fieldMask, fetchImpl, opts = {}) {
  const res = await fetchImpl(url, { method: opts.method || 'GET', headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': fieldMask, ...(opts.body ? { 'content-type': 'application/json' } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const e = body.error || {}, msg = e.message || `HTTP ${res.status}`;
    const hint = /not been used|disabled|SERVICE_DISABLED/i.test(msg) ? ' (turn on “Places API (New)” for this key’s Google Cloud project)'
      : /API key not valid|API_KEY_INVALID/i.test(msg) ? ' (check the API key)' : /referer|restricted|blocked/i.test(msg) ? ' (the key is restricted; allow the Places API (New) for it, without website restrictions)' : '';
    throw new Error(msg + hint);
  }
  return body;
}

// A list entry is a Place ID, or a name and address to look up ("Lyte Fiber, Kingsville TX").
async function resolve(cfg, fetchImpl) {
  const items = String(cfg.places || '').split(/\n|;/).map((x) => x.trim()).filter(Boolean);
  if (!items.length) throw new Error('Add at least one location: its Place ID, or its name and city.');
  const out = [];
  for (const it of items) {
    if (isPlaceId(it)) { out.push({ id: it, query: null }); continue; }
    const r = await call(`${BASE}/places:searchText`, cfg.apiKey, 'places.id,places.displayName,places.formattedAddress', fetchImpl, { method: 'POST', body: { textQuery: it, pageSize: 1 } });
    const p = (r.places || [])[0];
    if (!p) throw new Error(`Google found no place for “${it}”. Try the full name and city, or paste its Place ID.`);
    out.push({ id: p.id, query: it });
  }
  return out;
}

async function details(cfg, id, fetchImpl) {
  const p = await call(`${BASE}/places/${encodeURIComponent(id)}`, cfg.apiKey, 'id,displayName,formattedAddress,rating,userRatingCount,googleMapsUri,reviews', fetchImpl);
  return {
    id: p.id || id, name: (p.displayName && p.displayName.text) || id, address: p.formattedAddress || '', rating: +p.rating || 0, count: +p.userRatingCount || 0, url: p.googleMapsUri || '',
    reviews: (p.reviews || []).map((r) => ({ rating: +r.rating || 0, text: (r.text && r.text.text) || (r.originalText && r.originalText.text) || '', author: (r.authorAttribution && r.authorAttribution.displayName) || 'Google user',
      at: r.publishTime || '', when: r.relativePublishTimeDescription || '', url: r.googleMapsUri || '' }))
  };
}

module.exports = {
  kind: 'google-reviews', name: 'Google reviews', category: 'reviews', status: 'ready',
  fields: [
    { key: 'apiKey', label: 'Google Maps Platform API key', secret: true, placeholder: 'With “Places API (New)” turned on' },
    { key: 'places', label: 'Locations (one per line)', multiline: true, placeholder: 'Lyte Fiber, Kingsville TX\nChIJ… (a Place ID works too)' }
  ],
  async test(cfg, fetchImpl = fetch) {
    if (!cfg.apiKey) throw new Error('Enter an API key.');
    const ids = await resolve(cfg, fetchImpl);
    const d = await Promise.all(ids.map((x) => details(cfg, x.id, fetchImpl)));
    return { ok: true, detail: d.map((p) => `${p.name}: ${p.rating.toFixed(1)}★ (${p.count})`).join(' · ') };
  },
  async sync(cfg, { until }, fetchImpl = fetch) {
    const ids = await resolve(cfg, fetchImpl);
    const places = await Promise.all(ids.map((x) => details(cfg, x.id, fetchImpl)));
    const series = [];
    for (const p of places) { series.push({ metric: 'review_rating', dim: p.name, date: until, value: p.rating }, { metric: 'review_count', dim: p.name, date: until, value: p.count }); }
    return { series, snapshots: places.map((p) => ({ key: 'place:' + p.id, name: p.name, payload: p })) };
  },
  _test: { resolve, details, isPlaceId }
};
