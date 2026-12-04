// Inbox: Messenger and Instagram direct messages for the connected Page, through Meta's official Graph API.
// Lumen reads conversations and sends a reply ONLY when the person presses "Approve & send". Nothing here runs on its own.
// Everything takes an injected fetch so it can be tested without touching Meta.
const { API_VERSION } = require('./connectors/meta');
const GRAPH = `https://graph.facebook.com/${API_VERSION}`;

const HOUR = 3600e3, DAY = 24 * HOUR;
const STANDARD_MS = DAY;      // automated or human replies, up to 24h after the customer's last message
const HUMAN_MS = 7 * DAY;     // after that, a person may reply for up to 7 days with Meta's HUMAN_AGENT tag
const LIMITS = { messenger: 2000, instagram: 1000 }; // Messenger: characters; Instagram: UTF-8 bytes
const PLATFORMS = ['messenger', 'instagram'];

async function call(url, opts, f) {
  const res = await f(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.error) {
    const e = body.error || {};
    const hint = e.code === 190 ? ' (token expired or revoked: Sources → Edit and paste a new one)'
      : e.code === 10 || e.code === 200 || e.code === 230 || e.code === 3 ? ' (the token is missing a messaging permission: pages_messaging for Messenger, instagram_manage_messages for Instagram. See Guide → Inbox)'
      : e.code === 551 ? ' (this person isn’t available to message right now)'
      : e.error_subcode === 2018278 || e.error_subcode === 2534022 ? ' (outside Meta’s reply window: they need to message you again first)' : '';
    const raw = e.error_user_msg || e.message || `HTTP ${res.status}`;
    if (/not admins, developers or testers|until pages_messaging permission is reviewed|app is live/i.test(raw)) {
      const err = new Error('Meta only lets this app message people outside your app’s admins and testers after App Review of pages_messaging (and the app being Live). Until then, use “Copy & open in Meta” to send this reply from Business Suite.');
      err.code = e.code; err.subcode = e.error_subcode; err.review = true; throw err;
    }
    const err = new Error(raw + hint); err.code = e.code; err.subcode = e.error_subcode; throw err;
  }
  return body;
}
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));

// The customer is whichever participant is not the Page or its Instagram account.
function customerOf(participants, ctx) {
  const own = new Set([String(ctx.pageId), String(ctx.igId || '')].filter(Boolean));
  const list = (participants && participants.data) || [];
  const p = list.find((x) => !own.has(String(x.id))) || list[0] || {};
  return { id: p.id ? String(p.id) : '', name: p.name || (p.username ? '@' + p.username : 'Someone') };
}
const isOwn = (from, ctx) => !!from && (String(from.id) === String(ctx.pageId) || (ctx.igId && String(from.id) === String(ctx.igId)) || (ctx.igUser && from.username === ctx.igUser));
const ms = (t) => (typeof t === 'number' ? (t < 1e12 ? t * 1000 : t) : Date.parse(t));

// Which kind of reply Meta allows right now, from the time of the customer's last message.
function windowState(lastCustomerAt, now = Date.now()) {
  if (!lastCustomerAt) return { state: 'closed', msLeft: 0 };
  const age = now - ms(lastCustomerAt);
  if (age < STANDARD_MS) return { state: 'standard', msLeft: STANDARD_MS - age };
  if (age < HUMAN_MS) return { state: 'human', msLeft: HUMAN_MS - age };
  return { state: 'closed', msLeft: 0 };
}

function checkLength(platform, text) {
  const t = String(text || '').trim();
  if (!t) throw new Error('Write a reply first.');
  if (platform === 'instagram' && Buffer.byteLength(t, 'utf8') > LIMITS.instagram) throw new Error('Instagram replies are limited to about 1,000 characters (fewer with emoji). Shorten it a little.');
  if (platform === 'messenger' && t.length > LIMITS.messenger) throw new Error('Messenger replies are limited to 2,000 characters.');
  return t;
}

// One page of conversations for one platform, newest first.
async function listConversations(ctx, platform, f, { limit = 25, after } = {}) {
  if (!PLATFORMS.includes(platform)) throw new Error('Unknown platform.');
  if (platform === 'instagram' && !ctx.igId) throw new Error('This Page has no Instagram professional account linked (or the token cannot see it).');
  const r = await call(`${GRAPH}/${ctx.pageId}/conversations?${qs({ platform, fields: 'participants,updated_time,messages.limit(1){message,from,created_time}', limit, after, access_token: ctx.pageToken })}`, {}, f);
  const items = (r.data || []).map((c) => {
    const last = ((c.messages && c.messages.data) || [])[0] || null;
    const fromCustomer = !!last && !isOwn(last.from, ctx);
    return {
      id: c.id, platform, customer: customerOf(c.participants, ctx), updated: new Date(ms(c.updated_time)).toISOString(),
      snippet: last ? (last.message || 'Photo, sticker or story reply') : '', lastFromCustomer: fromCustomer,
      window: fromCustomer ? windowState(last.created_time) : null
    };
  });
  return { items, next: r.paging && r.paging.next && r.paging.cursors ? r.paging.cursors.after : null };
}

// The most recent messages in one conversation (Meta only returns details for the latest 20), oldest first.
async function thread(ctx, convId, f, now = Date.now()) {
  const base = { access_token: ctx.pageToken };
  let r;
  try { r = await call(`${GRAPH}/${encodeURIComponent(convId)}?${qs({ ...base, fields: 'participants,messages.limit(20){id,message,from,created_time,attachments}' })}`, {}, f); }
  catch (e) { if (e.code === 190) throw e; r = await call(`${GRAPH}/${encodeURIComponent(convId)}?${qs({ ...base, fields: 'participants,messages.limit(20){id,message,from,created_time}' })}`, {}, f); }
  const customer = customerOf(r.participants, ctx);
  const messages = ((r.messages && r.messages.data) || []).map((m) => ({
    id: m.id, at: new Date(ms(m.created_time)).toISOString(), mine: isOwn(m.from, ctx),
    text: m.message || '', attachment: !!(m.attachments && (m.attachments.data || []).length)
  })).sort((a, b) => a.at.localeCompare(b.at));
  const lastCustomer = [...messages].reverse().find((m) => !m.mine);
  return { id: convId, customer, messages, lastCustomerAt: lastCustomer ? lastCustomer.at : null, window: windowState(lastCustomer && lastCustomer.at, now) };
}

// Sends one reply that the person has approved. Inside 24h it is a normal response; from 24h to 7 days it is sent
// with the HUMAN_AGENT tag, which Meta allows because a person wrote or approved it. After 7 days Meta allows nothing.
async function sendReply(ctx, { platform, recipientId, text, lastCustomerAt }, f, now = Date.now()) {
  const body = checkLength(platform, text);
  if (!recipientId) throw new Error('Could not tell who to reply to.');
  const w = windowState(lastCustomerAt, now);
  if (w.state === 'closed') throw new Error('Meta only allows replies within 7 days of their last message. You can reply again once they message you.');
  const tagged = w.state === 'human';
  const r = await call(`${GRAPH}/${ctx.pageId}/messages`, { method: 'POST', body: qs({
    recipient: JSON.stringify({ id: recipientId }), message: JSON.stringify({ text: body }),
    messaging_type: tagged ? 'MESSAGE_TAG' : 'RESPONSE', tag: tagged ? 'HUMAN_AGENT' : undefined, access_token: ctx.pageToken
  }) }, f);
  return { messageId: r.message_id || r.id || '', tag: tagged ? 'HUMAN_AGENT' : '', text: body };
}

// Merges a page of Messenger and Instagram conversations. A platform that fails only adds a warning.
async function inbox(ctx, f, { platform = 'all', after = {} } = {}) {
  const want = platform === 'all' ? PLATFORMS.filter((p) => p === 'messenger' || ctx.igId) : [platform];
  const out = { items: [], next: {}, warnings: [] };
  await Promise.all(want.map(async (p) => {
    try { const r = await listConversations(ctx, p, f, { after: after[p] }); out.items.push(...r.items); if (r.next) out.next[p] = r.next; }
    catch (e) { if (e.code === 190) throw e; out.warnings.push(`${p === 'instagram' ? 'Instagram' : 'Messenger'}: ${e.message}`); }
  }));
  if (out.warnings.length === want.length && !out.items.length && want.length) throw new Error(out.warnings.join(' · '));
  out.items.sort((a, b) => b.updated.localeCompare(a.updated));
  return out;
}

// Business Suite's inbox for the Page; with a customer it asks Business Suite to open that conversation (best effort).
const inboxUrl = (ctx, { platform, userId } = {}) => {
  const q = new URLSearchParams({ asset_id: String(ctx.pageId) });
  if (userId) { q.set('selected_item_id', String(userId)); q.set('thread_type', platform === 'instagram' ? 'IG_MESSAGE' : 'FB_MESSAGE'); q.set('mailbox_id', String(platform === 'instagram' && ctx.igId ? ctx.igId : ctx.pageId)); }
  return `https://business.facebook.com/latest/${platform === 'instagram' ? 'inbox/instagram_direct' : platform === 'messenger' ? 'inbox/messenger' : 'inbox/all'}?${q}`;
};

module.exports = { inbox, listConversations, thread, sendReply, windowState, checkLength, customerOf, inboxUrl, LIMITS, STANDARD_MS, HUMAN_MS };
