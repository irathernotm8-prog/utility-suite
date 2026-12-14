// Google Ads — daily campaign performance through the REST API (GAQL). Search, Performance Max and YouTube video campaigns all appear here.
// Needs a developer token (Google Ads → Tools → API Center, on a manager account). Basic access is enough for your own accounts.
const { gget } = require('../google-auth');
const conv = require('../conversions');
const DEFAULT_VERSION = 'v24'; // Google Ads versions sunset roughly yearly; override per connection if this one is retired.
const cid = (s) => String(s || '').replace(/[^0-9]/g, '');
const base = (cfg) => `https://googleads.googleapis.com/${String(cfg.apiVersion || DEFAULT_VERSION).trim().replace(/^\/?/, '')}`;
const headers = (cfg) => ({ 'developer-token': cfg.developerToken, ...(cfg.loginCustomerId ? { 'login-customer-id': cid(cfg.loginCustomerId) } : {}) });

async function query(cfg, gaql, fetchImpl) {
  const out = []; let pageToken;
  for (let i = 0; i < 100; i++) {
    const r = await gget(`${base(cfg)}/customers/${cid(cfg.customerId)}/googleAds:search`, cfg.accessToken, fetchImpl, { method: 'POST', headers: headers(cfg), body: { query: gaql, ...(pageToken ? { pageToken } : {}) } });
    out.push(...(r.results || []));
    pageToken = r.nextPageToken; if (!pageToken) break;
  }
  return out;
}

function toRow(r) {
  const m = r.metrics || {};
  return { campaign_id: r.campaign.id, campaign_name: r.campaign.name, date: r.segments.date,
    spend: (+m.costMicros || 0) / 1e6, impressions: +m.impressions || 0, clicks: +m.clicks || 0, conversions: +m.conversions || 0, revenue: +m.conversionsValue || 0 };
}

// Conversion actions and how each one counts (conversions.js decides which ones Lumen adds up).
const idOf = (rn) => String(rn || '').split('/').pop();
async function conversionActions(cfg, fetchImpl) {
  const rows = await query(cfg, "SELECT conversion_action.id, conversion_action.name, conversion_action.category, conversion_action.type, conversion_action.status, conversion_action.primary_for_goal, conversion_action.counting_type FROM conversion_action WHERE conversion_action.status != 'REMOVED'", fetchImpl);
  return rows.map((r) => { const a = r.conversionAction || {}; return { id: String(a.id), name: a.name, category: a.category || 'DEFAULT', type: a.type, status: a.status, primary: a.primaryForGoal !== false, counting: a.countingType }; });
}
async function actionStats(cfg, { since, until }, fetchImpl) {
  const rows = await query(cfg, `SELECT segments.conversion_action, metrics.conversions, metrics.all_conversions, metrics.conversions_value FROM customer WHERE segments.date BETWEEN '${since}' AND '${until}'`, fetchImpl);
  const by = new Map();
  for (const r of rows) { const id = idOf(r.segments && r.segments.conversionAction), m = r.metrics || {}, o = by.get(id) || { id, conversions: 0, allConversions: 0, value: 0 }; o.conversions += +m.conversions || 0; o.allConversions += +m.allConversions || 0; o.value += +m.conversionsValue || 0; by.set(id, o); }
  return [...by.values()];
}
async function planFor(cfg, fetchImpl) {
  const actions = await conversionActions(cfg, fetchImpl);
  return { plan: conv.gadsPlan(cfg, actions), actions };
}
async function check(cfg, range, fetchImpl = fetch) {
  const { plan, actions } = await planFor(cfg, fetchImpl);
  return conv.gadsCheck(plan, actions, await actionStats(cfg, range, fetchImpl));
}

module.exports = {
  kind: 'google-ads', name: 'Google Ads', category: 'ads', google: true, status: 'ready',
  fields: [
    { key: 'customerId', label: 'Customer ID', placeholder: '123-456-7890' },
    { key: 'developerToken', label: 'Developer token', secret: true, placeholder: 'From the Google Ads API Center' },
    { key: 'loginCustomerId', label: 'Manager (MCC) ID — only if you sign in through a manager account', placeholder: 'Optional' },
    { key: 'apiVersion', label: 'API version (optional)', placeholder: 'Blank uses ' + DEFAULT_VERSION },
    { key: 'excludeActions', label: 'Conversion actions to leave out (optional)', placeholder: 'Blank: page views, engagement and similar are left out. Set on the Conversions page' }
  ],
  async test(cfg, fetchImpl = fetch) {
    if (!cfg.customerId || !cfg.developerToken) throw new Error('Enter the customer ID and developer token.');
    const r = await query(cfg, 'SELECT customer.descriptive_name, customer.currency_code FROM customer LIMIT 1', fetchImpl);
    const c = (r[0] && r[0].customer) || {};
    return { ok: true, detail: `${c.descriptiveName || cid(cfg.customerId)} · ${c.currencyCode || ''}` };
  },
  async sync(cfg, { since, until }, fetchImpl = fetch) {
    const rows = await query(cfg, `SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}'`, fetchImpl);
    const facts = rows.map(toRow);
    // Take out primary conversion actions that aren't real conversions (page views, engagement…) or that you excluded.
    let plan = null, warning;
    try { plan = (await planFor(cfg, fetchImpl)).plan; } catch (e) { warning = 'Conversion actions could not be read, so every primary conversion is counted: ' + e.message; }
    if (plan && plan.exclude.length) {
      const ex = new Set(plan.exclude), key = (c, d) => c + '|' + d, sub = new Map();
      const per = await query(cfg, `SELECT campaign.id, segments.date, segments.conversion_action, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}'`, fetchImpl);
      for (const r of per) { if (!ex.has(idOf(r.segments.conversionAction))) continue; const k = key(r.campaign.id, r.segments.date), o = sub.get(k) || { c: 0, v: 0 }; o.c += +(r.metrics || {}).conversions || 0; o.v += +(r.metrics || {}).conversionsValue || 0; sub.set(k, o); }
      for (const f of facts) { const o = sub.get(key(f.campaign_id, f.date)); if (o) { f.conversions = Math.max(0, f.conversions - o.c); f.revenue = Math.max(0, f.revenue - o.v); } }
    }
    return { facts, warning };
  },
  DEFAULT_VERSION, check, conversionActions,
  _test: { toRow, cid }
};
