// Google Analytics 4 — sessions, engaged sessions, key events and revenue by channel and by campaign (Data API v1beta).
// Useful for checking Meta's reported results against your own tracking.
const { gget } = require('../google-auth');
const conv = require('../conversions');
const BASE = 'https://analyticsdata.googleapis.com/v1beta';
const prop = (id) => 'properties/' + String(id || '').trim().replace(/^properties\//, '').replace(/[^0-9]/g, '');
const ymd = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

async function report(cfg, body, fetchImpl) {
  const rows = []; let offset = 0;
  for (let i = 0; i < 50; i++) {
    const r = await gget(`${BASE}/${prop(cfg.propertyId)}:runReport`, cfg.accessToken, fetchImpl, { method: 'POST', body: { limit: 100000, ...body, offset } });
    rows.push(...(r.rows || []));
    offset += (r.rows || []).length;
    if (!r.rowCount || offset >= r.rowCount) break;
  }
  return rows;
}

// What counts: the property's key events minus browsing noise (or your own list). Never throws: falls back to "all key events".
async function countedPlan(cfg, fetchImpl, warnings = []) {
  let keyEvents = [];
  try { keyEvents = await conv.fetchGa4KeyEvents(cfg, fetchImpl, gget); }
  catch (e) { warnings.push('Key event list: ' + e.message + ' (counting every key event)'); return { plan: { source: 'auto', counted: [], all: [], filtered: false }, keyEvents }; }
  return { plan: conv.ga4Plan(cfg, keyEvents), keyEvents };
}
// Replaces the keyEvents metric in report rows with only the counted events (a second query filtered on eventName).
async function patchKeyEvents(cfg, plan, rows, dims, mets, dateRanges, fetchImpl) {
  if (!plan.filtered) return rows;
  const i = mets.indexOf('keyEvents'); if (i < 0) return rows;
  const by = new Map();
  if (plan.counted.length) {
    const fr = await report(cfg, { dateRanges, dimensions: dims.map((name) => ({ name })), metrics: [{ name: 'keyEvents' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: plan.counted } } } }, fetchImpl);
    for (const r of fr) by.set(r.dimensionValues.map((d) => d.value).join('\u0001'), r.metricValues[0].value);
  }
  for (const r of rows) { const k = (r.dimensionValues || []).map((d) => d.value).join('\u0001'); r.metricValues[i] = { value: by.get(k) || '0' }; }
  return rows;
}

module.exports = {
  report, countedPlan, patchKeyEvents,
  kind: 'ga4', name: 'Google Analytics 4', category: 'analytics', google: true, status: 'ready',
  fields: [{ key: 'propertyId', label: 'GA4 property ID', placeholder: 'Numbers only, from Admin → Property details' },
    { key: 'countEvents', label: 'Key events to count (optional)', placeholder: 'Blank: every key event except browsing events like page_view. Set on the Conversions page' }],

  async test(cfg, fetchImpl = fetch) {
    if (!cfg.propertyId) throw new Error('Enter the GA4 property ID.');
    const r = await gget(`${BASE}/${prop(cfg.propertyId)}:runReport`, cfg.accessToken, fetchImpl, { method: 'POST', body: { dateRanges: [{ startDate: '7daysAgo', endDate: 'today' }], metrics: [{ name: 'sessions' }] } });
    return { ok: true, detail: `${prop(cfg.propertyId)} · ${r.rows && r.rows[0] ? r.rows[0].metricValues[0].value : 0} sessions in 7 days` };
  },

  async sync(cfg, { since, until }, fetchImpl = fetch) {
    const dateRanges = [{ startDate: since, endDate: until }];
    const series = [];
    const { plan } = await countedPlan(cfg, fetchImpl);
    const byChannel = await patchKeyEvents(cfg, plan, await report(cfg, { dateRanges, dimensions: [{ name: 'date' }, { name: 'sessionDefaultChannelGroup' }],
      metrics: ['sessions', 'engagedSessions', 'keyEvents', 'totalRevenue'].map((name) => ({ name })) }, fetchImpl), ['date', 'sessionDefaultChannelGroup'], ['sessions', 'engagedSessions', 'keyEvents', 'totalRevenue'], dateRanges, fetchImpl);
    const names = ['sessions', 'engaged_sessions', 'key_events', 'revenue'];
    for (const r of byChannel) names.forEach((m, i) => series.push({ metric: m, dim: r.dimensionValues[1].value, date: ymd(r.dimensionValues[0].value), value: +r.metricValues[i].value || 0 }));
    const byCampaign = await patchKeyEvents(cfg, plan, await report(cfg, { dateRanges, dimensions: [{ name: 'date' }, { name: 'sessionCampaignName' }],
      metrics: ['sessions', 'keyEvents'].map((name) => ({ name })) }, fetchImpl), ['date', 'sessionCampaignName'], ['sessions', 'keyEvents'], dateRanges, fetchImpl);
    for (const r of byCampaign) {
      const c = r.dimensionValues[1].value; if (!c || c === '(not set)' || c === '(direct)') continue;
      series.push({ metric: 'campaign_sessions', dim: c, date: ymd(r.dimensionValues[0].value), value: +r.metricValues[0].value || 0 });
      series.push({ metric: 'campaign_key_events', dim: c, date: ymd(r.dimensionValues[0].value), value: +r.metricValues[1].value || 0 });
    }
    return { series };
  }
};
