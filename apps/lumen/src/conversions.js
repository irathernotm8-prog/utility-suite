// What counts as a conversion, for every source, and the checks that catch things counted by mistake.
//
// Meta reports the same lead under several action types (pixel, on-Facebook form, the "lead" roll-up, omni…), and a
// sign-up flow can fire two different events (Lead and CompleteRegistration) for one person. Lumen groups action types
// into conversion "families", counts each family once (never the same lead twice), and only counts families that are real
// conversions: clicks, landing page views, engagement, video views and funnel steps (view content, add to cart…) never count.
// By default it counts what your ad sets are actually optimized for; you can pick different ones on the Conversions page.
//
// GA4: key events that fire on ordinary browsing (page_view, session_start, scroll, click…) are left out of Lumen's count.
// Google Ads: primary conversion actions in non-conversion categories (page views, engagement, outbound clicks) are left out.
// Nothing here changes anything in Meta, GA4 or Google Ads; it only decides what Lumen adds up.

// ---------------- Meta ----------------
const FAMILY_LABEL = { lead: 'Leads', registration: 'Registrations (sign-ups)', purchase: 'Purchases', application: 'Applications', contact: 'Contacts', schedule: 'Appointments', subscribe: 'Subscriptions', trial: 'Trials', customEvents: 'Custom pixel events', messaging: 'Messaging conversations' };
const CONVERSION_FAMILIES = new Set(['lead', 'registration', 'purchase', 'application', 'contact', 'schedule', 'subscribe', 'trial', 'customEvents']);
const CLASS_LABEL = { conversion: 'Conversion', messaging: 'Messaging', funnel: 'Funnel step, not a conversion', engagement: 'Click or engagement, not a conversion', other: 'Other' };

// action type -> { family, cls, channel } ; channel: agg (a roll-up), onsite (on Facebook/Instagram), offsite (website pixel)
function classifyMeta(type) {
  const t = String(type || '');
  const channel = /^offsite_|_website$|^web_|^onsite_web_/.test(t) ? 'offsite' : /^(onsite_|leadgen)/.test(t) ? 'onsite' : 'agg';
  let m = t.match(/^offsite_conversion\.custom\.(\d+)$/);
  if (m) return { family: 'custom:' + m[1], cls: 'conversion', channel: 'offsite' };
  if (/messaging_conversation_started|messaging_first_reply|total_messaging_connection|messaging_block|messaging_welcome/.test(t)) return { family: 'messaging', cls: 'messaging', channel };
  if (/(^|[._])(view_content|add_to_cart|add_to_wishlist|initiate_checkout|add_payment_info|search|landing_page_view|achievement_unlocked|spent_credits|rate|tutorial_completion|level_achieved|activate_app|app_install|mobile_app_install)(_total|_website|_mobile_app)?$/.test(t)) return { family: null, cls: 'funnel', channel };
  if (/(^|[._])(link_click|outbound_click|post_engagement|page_engagement|post_reaction|comment|post|like|photo_view|video_view|post_save|post_net_like|post_net_save|post_net_comment|checkin|rsvp|onsite_conversion\.flow_complete|onsite_conversion\.view_content)$/.test(t) || /^video_|_video_/.test(t)) return { family: null, cls: 'engagement', channel };
  if (/fb_pixel_custom$/.test(t)) return { family: 'customEvents', cls: 'conversion', channel: 'offsite' };
  if (/complete_registration/.test(t)) return { family: 'registration', cls: 'conversion', channel };
  if (/purchase/.test(t)) return { family: 'purchase', cls: 'conversion', channel };
  if (/(^|[._])lead(_grouped)?$|leadgen|(^|[._])lead_/.test(t)) return { family: 'lead', cls: 'conversion', channel };
  if (/submit_application/.test(t)) return { family: 'application', cls: 'conversion', channel };
  if (/(^|[._])contact(_total|_website|_mobile_app)?$/.test(t)) return { family: 'contact', cls: 'conversion', channel };
  if (/(^|[._])schedule(_total|_website|_mobile_app)?$/.test(t)) return { family: 'schedule', cls: 'conversion', channel };
  if (/(^|[._])subscribe(_total|_website|_mobile_app)?$/.test(t) && !/unsubscribe/.test(t)) return { family: 'subscribe', cls: 'conversion', channel };
  if (/start_trial/.test(t)) return { family: 'trial', cls: 'conversion', channel };
  return { family: null, cls: 'other', channel };
}
const familyLabel = (f, names = {}) => (f && f.startsWith('custom:') ? `Custom conversion${names[f.slice(7)] ? ': ' + names[f.slice(7)] : ' ' + f.slice(7)}` : FAMILY_LABEL[f] || f);

// One family's count from a row's action list: the roll-up when Meta gives one, otherwise on-Meta + website (never both copies).
function familyCount(list, family) {
  let agg = 0, on = 0, off = 0, seen = false;
  for (const a of list || []) {
    const c = classifyMeta(a.action_type); if (c.family !== family) continue; seen = true;
    const v = +a.value || 0;
    if (c.channel === 'agg') agg = Math.max(agg, v); else if (c.channel === 'onsite') on = Math.max(on, v); else off = Math.max(off, v);
  }
  return seen ? Math.max(agg, on + off) : 0;
}
function countMeta(list, plan) {
  if (!plan || !Array.isArray(list)) return 0;
  let n = 0; for (const f of plan.families) n += familyCount(list, f); return n;
}

// optimization goal (+ the pixel event it optimizes for) -> the family Meta reports as that ad set's "Results"
const EVENT_FAMILY = { LEAD: 'lead', COMPLETE_REGISTRATION: 'registration', PURCHASE: 'purchase', SUBMIT_APPLICATION: 'application', CONTACT: 'contact', SCHEDULE: 'schedule', SUBSCRIBE: 'subscribe', START_TRIAL: 'trial' };
function adsetGoal(s) {
  const goal = s.optimization_goal || '', po = s.promoted_object || {};
  const ev = po.custom_event_type || '';
  if (po.custom_conversion_id) return { family: 'custom:' + po.custom_conversion_id, event: 'Custom conversion', conversion: true };
  if (EVENT_FAMILY[ev]) return { family: EVENT_FAMILY[ev], event: ev, conversion: true };
  if (ev === 'OTHER') return { family: 'customEvents', event: po.custom_event_str || 'Custom event', conversion: true };
  if (ev) return { family: null, event: ev, conversion: false, note: `Optimizes for ${ev.toLowerCase().replace(/_/g, ' ')}, a funnel step rather than a sign-up` };
  if (/^(LEAD_GENERATION|QUALITY_LEAD)$/.test(goal)) return { family: 'lead', event: 'Instant form lead', conversion: true };
  if (/CONVERSATIONS|REPLIES/.test(goal)) return { family: 'messaging', event: 'Messaging conversation', conversion: false, note: 'Messaging conversations are counted only if you choose them' };
  return { family: null, event: goal.toLowerCase().replace(/_/g, ' ') || 'unknown', conversion: false, note: goal ? `Optimizes for ${goal.toLowerCase().replace(/_/g, ' ')}: Meta calls those “results”, but they aren’t conversions` : '' };
}

// Which families to count. A custom list (Conversions page, or the source's "Result action types" field) wins;
// otherwise: every conversion family an ad set is optimized for; failing that, the single biggest conversion family seen.
function metaPlan(cfg, adsets = [], actionTotals = []) {
  const tokens = String(cfg.resultActions || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (tokens.length) {
    const fam = new Set();
    for (const t of tokens) { if (FAMILY_LABEL[t] || t.startsWith('custom:')) fam.add(t); else { const c = classifyMeta(t); if (c.family) fam.add(c.family); } }
    return { source: 'custom', families: [...fam], why: 'Chosen by you' };
  }
  const fam = new Set();
  for (const s of adsets) { if (/ARCHIVED|DELETED/.test(s.effective_status || '')) continue; const g = adsetGoal(s); if (g.conversion && g.family) fam.add(g.family); }
  if (fam.size) return { source: 'auto', families: [...fam], why: 'What your ad sets are optimized for' };
  const counts = {};
  for (const a of actionTotals) { const c = classifyMeta(a.action_type || a.type); if (c.cls === 'conversion' && c.family) counts[c.family] = Math.max(counts[c.family] || 0, +(a.value ?? a.count) || 0); }
  const top = Object.entries(counts).sort((x, y) => y[1] - x[1])[0];
  return { source: 'auto', families: top ? [top[0]] : ['lead'], why: top ? 'The conversion event your ads report most (none of your ad sets optimize for a conversion)' : 'Leads (nothing else reported yet)' };
}

// Ad sets (with goal and pixel event) for the plan. Cached for 15 minutes per account.
const planCache = new Map();
async function fetchMetaPlan(cfg, f, { call, all, base, actAccount }, force) {
  const acct = actAccount(cfg.accountId), key = acct + '|' + (cfg.resultActions || ''), hit = planCache.get(key);
  if (!force && hit && Date.now() - hit.at < 15 * 60e3) return hit.plan;
  let adsets = [], names = {};
  try {
    adsets = await all(`${base(cfg)}/${acct}/adsets?fields=${encodeURIComponent('id,name,campaign{name,objective},optimization_goal,promoted_object,effective_status')}&limit=200&access_token=${encodeURIComponent(cfg.token)}`, f, 20);
    const ids = [...new Set(adsets.map((s) => s.promoted_object && s.promoted_object.custom_conversion_id).filter(Boolean))];
    if (ids.length) { const r = await call(`${base(cfg)}/?ids=${ids.join(',')}&fields=name&access_token=${encodeURIComponent(cfg.token)}`, {}, f).catch(() => ({})); for (const id of ids) if (r[id]) names[id] = r[id].name; }
  } catch (_) { /* fall back to the action-type rule below */ }
  const plan = { ...metaPlan(cfg, adsets), adsets: adsets.map((s) => ({ id: s.id, name: s.name, campaign: s.campaign && s.campaign.name, objective: s.campaign && s.campaign.objective, status: s.effective_status, ...adsetGoal(s) })), names };
  planCache.set(key, { at: Date.now(), plan });
  return plan;
}
const clearPlans = () => planCache.clear();

// The Conversions page: every action type with what it is and whether it counts, plus checks for things that look wrong.
function metaCheck(totalsRow, plan, extra = {}) {
  const r = totalsRow || {}, names = plan.names || {};
  const cost = new Map((r.cost_per_action_type || []).map((x) => [x.action_type, +x.value || 0]));
  const counted = new Set(plan.families);
  const rows = (r.actions || []).map((a) => {
    const c = classifyMeta(a.action_type);
    return { type: a.action_type, count: +a.value || 0, cost: cost.has(a.action_type) ? cost.get(a.action_type) : null, family: c.family, familyLabel: c.family ? familyLabel(c.family, names) : null, cls: c.cls, clsLabel: CLASS_LABEL[c.cls], channel: c.channel, counted: !!(c.family && counted.has(c.family)) };
  }).sort((a, b) => (b.counted - a.counted) || (a.cls === 'conversion' ? -1 : 0) - (b.cls === 'conversion' ? -1 : 0) || b.count - a.count);
  const fams = {};
  for (const x of rows) if (x.family) fams[x.family] = fams[x.family] || { key: x.family, label: x.familyLabel, cls: x.cls, count: familyCount(r.actions, x.family), counted: counted.has(x.family) };
  for (const f of plan.families) if (!fams[f]) fams[f] = { key: f, label: familyLabel(f, names), cls: CONVERSION_FAMILIES.has(f) || f.startsWith('custom:') ? 'conversion' : 'messaging', count: 0, counted: true };
  const families = Object.values(fams).sort((a, b) => (b.counted - a.counted) || b.count - a.count);
  const warnings = [];
  const lpv = rows.filter((x) => /landing_page_view$/.test(x.type)).reduce((m, x) => Math.max(m, x.count), 0);
  const clicks = +r.inline_link_clicks || 0;
  const cf = families.filter((x) => x.counted && x.count > 0);
  for (let i = 0; i < cf.length; i++) for (let j = i + 1; j < cf.length; j++) {
    const a = cf[i], b = cf[j], hi = Math.max(a.count, b.count), lo = Math.min(a.count, b.count);
    if (hi >= 5 && lo / hi >= 0.75) warnings.push({ level: 'warn', text: `${a.label} (${Math.round(a.count)}) and ${b.label} (${Math.round(b.count)}) are both counted and are nearly the same size. If your sign-up fires both events for the same person, each sign-up is counted twice: keep only one.` });
  }
  for (const x of cf) {
    if (clicks >= 20 && x.count > clicks) warnings.push({ level: 'bad', text: `${x.label}: ${Math.round(x.count)} is more than your ${Math.round(clicks)} link clicks. The event probably fires on page load or more than once per person; check the pixel on your sign-up pages.` });
    else if (lpv >= 20 && x.count > lpv * 0.6) warnings.push({ level: 'warn', text: `${x.label}: ${Math.round(x.count)} is ${Math.round((x.count / lpv) * 100)}% of landing page views. That’s unusually high for a real sign-up; make sure the event only fires on the confirmation step.` });
  }
  const traffic = (plan.adsets || []).filter((s) => !s.conversion && s.family !== 'messaging' && /ACTIVE/.test(s.status || ''));
  const other = families.filter((x) => !x.counted && x.cls === 'conversion' && x.count > 0);
  if (other.length) warnings.push({ level: 'info', text: `Also reported but not counted: ${other.map((x) => `${x.label} (${Math.round(x.count)})`).join(', ')}. If ${other.length === 1 ? 'it’s' : 'they’re'} a separate conversion and not the same sign-up again, tick ${other.length === 1 ? 'it' : 'them'} below.` });
  if (traffic.length) warnings.push({ level: 'info', text: `${traffic.length} active ad set${traffic.length === 1 ? ' optimizes' : 's optimize'} for ${[...new Set(traffic.map((s) => s.event))].slice(0, 3).join(', ')}. Ads Manager shows those as “Results”; Lumen doesn’t count them as conversions. Any real sign-ups they drive are still counted.` });
  const funnelGoal = (plan.adsets || []).filter((s) => s.note && /funnel step/.test(s.note) && /ACTIVE/.test(s.status || ''));
  if (funnelGoal.length) warnings.push({ level: 'warn', text: `${funnelGoal.map((s) => s.name).slice(0, 3).join(', ')} optimize for a funnel step (${funnelGoal[0].event.toLowerCase()}), not a sign-up.` });
  if (!cf.length && plan.families.length) warnings.push({ level: 'info', text: `Nothing counted as a conversion in this window (${plan.families.map((f) => familyLabel(f, names)).join(', ')}).` });
  return { plan: { source: plan.source, why: plan.why, families: plan.families.map((f) => ({ key: f, label: familyLabel(f, names) })) }, families, rows, adsets: plan.adsets || [], warnings, ...extra };
}

// ---------------- GA4 ----------------
// Events GA4 collects on ordinary browsing. Marked as key events they inflate "conversions".
const GA4_NOISE = new Set(['page_view', 'session_start', 'first_visit', 'user_engagement', 'scroll', 'click', 'view_search_results', 'video_start', 'video_progress', 'video_complete', 'file_download', 'form_start', 'view_item', 'view_item_list', 'select_item', 'select_content', 'view_promotion', 'select_promotion', 'first_open', 'screen_view', 'app_remove', 'os_update', 'app_update', 'notification_receive', 'notification_open']);
const GA4_CHECK = new Set(['form_submit']); // enhanced-measurement form_submit also fires for search boxes and newsletter forms
const ADMIN = 'https://analyticsadmin.googleapis.com/v1beta';
const ga4Cache = new Map();
async function fetchGa4KeyEvents(cfg, f, gget, force) {
  const id = String(cfg.propertyId || '').replace(/[^0-9]/g, ''), hit = ga4Cache.get(id);
  if (!force && hit && Date.now() - hit.at < 30 * 60e3) return hit.list;
  const list = []; let page = '';
  for (let i = 0; i < 10; i++) {
    const r = await gget(`${ADMIN}/properties/${id}/keyEvents?pageSize=200${page ? '&pageToken=' + encodeURIComponent(page) : ''}`, cfg.accessToken, f);
    list.push(...(r.keyEvents || []).map((k) => ({ name: k.eventName, counting: k.countingMethod, custom: !!k.custom, created: k.createTime })));
    page = r.nextPageToken; if (!page) break;
  }
  ga4Cache.set(id, { at: Date.now(), list }); return list;
}
// counted: the key events Lumen adds up; null means "all of them" (no filtering needed).
function ga4Plan(cfg, keyEvents) {
  const names = keyEvents.map((k) => k.name);
  const chosen = String(cfg.countEvents || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (chosen.length) return { source: 'custom', counted: chosen, all: names, filtered: true };
  let counted = names.filter((n) => !GA4_NOISE.has(n));
  // generic form tracking only counts when nothing more specific is marked as a key event
  if (counted.some((n) => !GA4_CHECK.has(n))) counted = counted.filter((n) => !GA4_CHECK.has(n));
  return { source: 'auto', counted, all: names, filtered: counted.length !== names.length };
}
function ga4Check(plan, keyEvents, eventCounts, sessions) {
  const cnt = new Map(eventCounts.map((e) => [e.name, e.count]));
  const set = new Set(plan.counted);
  const rows = keyEvents.map((k) => ({ name: k.name, count: cnt.get(k.name) || 0, counting: k.counting, counted: set.has(k.name),
    kind: GA4_NOISE.has(k.name) ? 'noise' : GA4_CHECK.has(k.name) ? 'check' : 'conversion' }));
  for (const [n, c] of cnt) if (!rows.find((r) => r.name === n)) rows.push({ name: n, count: c, counting: null, counted: set.has(n), kind: GA4_NOISE.has(n) ? 'noise' : 'conversion' });
  rows.sort((a, b) => (b.counted - a.counted) || b.count - a.count);
  const warnings = [];
  for (const r of rows) {
    if (r.kind === 'noise') warnings.push({ level: r.counted ? 'bad' : 'info', text: `“${r.name}” is marked as a key event in GA4, but it fires on ordinary browsing.${r.counted ? ' You chose to count it anyway.' : ' Lumen leaves it out; consider removing it as a key event in GA4 Admin.'}` });
    else if (r.counted && sessions >= 50 && r.count > sessions * 0.5) warnings.push({ level: 'bad', text: `“${r.name}” fired ${Math.round(r.count).toLocaleString()} times in ${Math.round(sessions).toLocaleString()} sessions. A real sign-up doesn’t happen in half of all visits; it probably fires on page load.` });
    else if (r.kind === 'check' && r.counted) warnings.push({ level: 'warn', text: `“${r.name}” (GA4’s automatic form tracking) also fires for search boxes and newsletter forms. If sign-ups have their own event, count that instead.` });
    if (r.counted && r.counting === 'ONCE_PER_EVENT' && r.count > 0 && /lead|sign_?up|register/i.test(r.name)) warnings.push({ level: 'info', text: `“${r.name}” is counted once per event, so a person who submits twice counts twice. For leads and sign-ups, “Once per session” in GA4 Admin is usually closer to reality.` });
  }
  const live = rows.filter((r) => r.counted && r.count > 0);
  if (live.length > 1) warnings.push({ level: 'warn', text: `Lumen adds up ${live.map((r) => `“${r.name}” (${Math.round(r.count).toLocaleString()})`).join(' + ')}. If one sign-up fires more than one of these, it’s counted more than once. Keep only the event that marks a finished sign-up.` });
  for (const r of rows) if (r.kind === 'check' && !r.counted && r.count > 0 && plan.source === 'auto') warnings.push({ level: 'info', text: `“${r.name}” (GA4’s automatic form tracking) isn’t counted because more specific key events exist. It also fires for search boxes and newsletter forms.` });
  if (!keyEvents.length) warnings.push({ level: 'warn', text: 'This GA4 property has no key events, so there are no website conversions to count. Mark your sign-up event as a key event in GA4 Admin → Events.' });
  return { plan, rows, warnings };
}

// ---------------- Google Ads ----------------
const GADS_NOT_CONVERSION = new Set(['PAGE_VIEW', 'ENGAGEMENT', 'OUTBOUND_CLICK', 'GET_DIRECTIONS', 'ADD_TO_CART', 'BEGIN_CHECKOUT', 'DOWNLOAD', 'STORE_VISIT']);
function gadsPlan(cfg, actions) {
  // excludeActions: action IDs you chose to leave out (set on the Conversions page; "none" means count every primary action)
  const raw = String(cfg.excludeActions || '').trim();
  if (raw) return { source: 'custom', exclude: raw === 'none' ? [] : raw.split(',').map((x) => x.trim()).filter(Boolean) };
  const exclude = actions.filter((a) => a.primary && GADS_NOT_CONVERSION.has(a.category)).map((a) => String(a.id));
  return { source: 'auto', exclude };
}
function gadsCheck(plan, actions, stats) {
  const st = new Map(stats.map((s) => [String(s.id), s])), ex = new Set(plan.exclude);
  const rows = actions.map((a) => { const s = st.get(String(a.id)) || {}; return { ...a, conversions: s.conversions || 0, allConversions: s.allConversions || 0, value: s.value || 0, counted: a.primary && !ex.has(String(a.id)) }; })
    .sort((a, b) => (b.counted - a.counted) || b.conversions - a.conversions || b.allConversions - a.allConversions);
  const warnings = [];
  for (const r of rows) {
    if (r.primary && GADS_NOT_CONVERSION.has(r.category)) warnings.push({ level: r.counted ? 'bad' : 'warn', text: `“${r.name}” (${r.category.toLowerCase().replace(/_/g, ' ')}) is a primary conversion in Google Ads, so Google counts it in Conversions and bids for it.${r.counted ? ' You chose to count it in Lumen.' : ' Lumen leaves it out; consider making it secondary in Google Ads → Goals.'}` });
    if (r.primary && r.counting === 'MANY_PER_CLICK' && /LEAD|SIGNUP|CONTACT|REQUEST_QUOTE|BOOK_APPOINTMENT|SUBMIT_LEAD_FORM|PHONE_CALL_LEAD/.test(r.category)) warnings.push({ level: 'warn', text: `“${r.name}” counts every conversion after a click. For leads and sign-ups, “One” is usually right, otherwise one person can count several times.` });
  }
  if (!rows.some((r) => r.primary)) warnings.push({ level: 'warn', text: 'No primary conversion actions: Google Ads reports zero conversions. Set your sign-up action as primary in Google Ads → Goals → Conversions.' });
  return { plan, rows, warnings };
}

module.exports = {
  classifyMeta, familyCount, countMeta, adsetGoal, metaPlan, fetchMetaPlan, metaCheck, clearPlans, familyLabel, FAMILY_LABEL,
  GA4_NOISE, fetchGa4KeyEvents, ga4Plan, ga4Check, clearGa4: () => ga4Cache.clear(),
  GADS_NOT_CONVERSION, gadsPlan, gadsCheck
};
