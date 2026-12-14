// Meta (Facebook + Instagram) ads — read-only Insights.
// You paste an access token for your own ad account (a System User token from Business Settings is the
// durable choice; a Graph API Explorer token works for a quick try but expires). Nothing leaves this computer
// except calls to graph.facebook.com.
const GRAPH = 'https://graph.facebook.com';
// Pinned so Meta never falls back to an old app default (that is what triggers the "deprecated version" warning).
// Bump this when Meta ships a new version; a connection can still override it in its own settings.
const API_VERSION = 'v26.0';
const ver = (cfg) => '/' + String(cfg.apiVersion || API_VERSION).trim().replace(/^\/?/, '');

// Which "actions" count as a conversion. Override per connection with the "Result action" field.
const DEFAULT_RESULTS = ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead', 'purchase', 'offsite_conversion.fb_pixel_purchase', 'complete_registration', 'offsite_conversion.fb_pixel_complete_registration'];

const conv = require('../conversions');
const actAccount = (id) => 'act_' + String(id || '').trim().replace(/^act_/, '').replace(/[^0-9]/g, '');

// Conversions in one row, counted by family (see conversions.js): a lead reported under several action types counts once,
// and only real conversion events count. Takes a plan from conversions.metaPlan, or a plain list of action types.
function sumActions(list, planOrTypes) {
  if (!Array.isArray(list)) return 0;
  const plan = Array.isArray(planOrTypes) ? conv.metaPlan({ resultActions: planOrTypes.join(',') }) : planOrTypes;
  return conv.countMeta(list, plan);
}

function toRow(r, plan) {
  return {
    campaign_id: r.campaign_id, campaign_name: r.campaign_name, date: r.date_start,
    spend: +r.spend || 0, impressions: +r.impressions || 0, clicks: +r.inline_link_clicks || +r.clicks || 0,
    conversions: sumActions(r.actions, plan), revenue: sumActions(r.action_values, plan)
  };
}

async function allPages(url, fetchImpl, max = 60) {
  const out = [];
  for (let i = 0; url && i < max; i++) { const b = await get(url, fetchImpl); out.push(...(b.data || [])); url = b.paging && b.paging.next; }
  return out;
}
// The conversion plan for this account (what counts), shared by sync, the Overview and Ads.
const planFor = (cfg, fetchImpl, force) => conv.fetchMetaPlan(cfg, fetchImpl, { call: (u, _o, f) => get(u, f), all: allPages, base: (c) => GRAPH + ver(c), actAccount }, force);

async function get(url, fetchImpl) {
  const res = await fetchImpl(url);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const e = body.error || {};
    const hint = e.code === 190 ? ' (the token expired or was revoked — paste a new one)' : e.code === 17 || e.code === 4 || e.code === 613 ? ' (rate limited — Lumen will retry on the next sync)' : '';
    throw new Error((e.message || `HTTP ${res.status}`) + hint);
  }
  return body;
}

module.exports = {
  kind: 'meta', name: 'Meta Ads', status: 'ready',
  fields: [
    { key: 'accountId', label: 'Ad account ID', placeholder: '1234567890 (the number after act_)' },
    { key: 'token', label: 'Access token', secret: true, placeholder: 'Needs ads_read' },
    { key: 'resultActions', label: 'Conversions to count (optional)', placeholder: 'Blank: what your ad sets optimize for. Easiest to set on the Conversions page' },
    { key: 'apiVersion', label: 'API version (optional)', placeholder: 'Blank uses ' + API_VERSION }
  ],

  async test(cfg, fetchImpl = fetch) {
    if (!cfg.accountId || !cfg.token) throw new Error('Enter the ad account ID and an access token.');
    const v = ver(cfg);
    const u = `${GRAPH}${v}/${actAccount(cfg.accountId)}?fields=name,currency,account_status&access_token=${encodeURIComponent(cfg.token)}`;
    const a = await get(u, fetchImpl);
    return { ok: true, detail: `${a.name} · ${a.currency}`, currency: a.currency };
  },

  async sync(cfg, { since, until }, fetchImpl = fetch) {
    const use = await planFor(cfg, fetchImpl);
    const v = ver(cfg);
    const qs = new URLSearchParams({
      level: 'campaign', time_increment: '1', limit: '500', access_token: cfg.token,
      fields: 'campaign_id,campaign_name,spend,impressions,clicks,inline_link_clicks,actions,action_values',
      time_range: JSON.stringify({ since, until })
    });
    let url = `${GRAPH}${v}/${actAccount(cfg.accountId)}/insights?${qs}`;
    const rows = [];
    for (let page = 0; url && page < 200; page++) {
      const body = await get(url, fetchImpl);
      for (const r of body.data || []) rows.push(toRow(r, use));
      url = body.paging && body.paging.next;
    }
    return rows;
  },
  API_VERSION, DEFAULT_RESULTS, planFor,
  _test: { toRow, sumActions, actAccount, ver }
};
