// Lumen — main process. Owns the database, secrets and network calls; the window only sees what preload exposes.
const { app, BrowserWindow, ipcMain, nativeTheme, nativeImage, dialog, safeStorage, shell, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { open, store, iso, localToday, addDays } = require('./db');
const connectors = require('./connectors');
const ai = require('./ai');
const gauth = require('./google-auth');
const publisher = require('./publisher');
const { makePosts } = require('./posts');
const adsApi = require('./ads');
const { makeAds } = require('./adsmgr');
const inboxApi = require('./inbox');
const conv = require('./conversions');
// Every API call goes through this: a timeout, and safe retries for reads (see net.js).
const fetch = require('./net').robust(globalThis.fetch);

if (process.env.LUMEN_USER_DATA) app.setPath('userData', process.env.LUMEN_USER_DATA);
if (!app.requestSingleInstanceLock()) { app.quit(); }

let win, S, P, A, ticking = false;
const isMac = process.platform === 'darwin';

// ---- secrets: encrypted with the OS keychain via safeStorage; the renderer only ever learns "set / not set" ----
const seal = (v) => (safeStorage.isEncryptionAvailable() ? 'enc:' + safeStorage.encryptString(v).toString('base64') : 'raw:' + Buffer.from(v).toString('base64'));
const unseal = (v) => {
  if (!v) return '';
  if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
  return Buffer.from(v.slice(4), 'base64').toString();
};
const secretKeys = (kind) => ((connectors.get(kind) || {}).fields || []).filter((f) => f.secret).map((f) => f.key);

function publicConn(c) {
  const secrets = secretKeys(c.kind), cfg = { ...c.config };
  const has = {};
  for (const k of secrets) { has[k] = !!cfg[k]; delete cfg[k]; }
  return { ...c, config: cfg, hasSecret: has };
}
function plainConfig(c) {
  const cfg = { ...c.config };
  for (const k of secretKeys(c.kind)) if (cfg[k]) cfg[k] = unseal(cfg[k]);
  return cfg;
}
// Google connectors share one sign-in; hand them a fresh access token.
const googleCreds = () => ({ clientId: S.getSetting('google.clientId', ''), clientSecret: getKey('google.clientSecret'), refreshToken: getKey('google.refresh') });
async function resolveConfig(c) {
  const cfg = plainConfig(c);
  if ((connectors.get(c.kind) || {}).google) cfg.accessToken = await gauth.accessToken(googleCreds());
  return cfg;
}
const getKey = (name) => unseal(S.getSetting('secret.' + name, ''));

// ---- posting: media lives in the app's own folder; Facebook/Instagram calls happen here, never in the window ----
const mediaDir = () => path.join(app.getPath('userData'), 'media');
function safeMedia(p) {
  const full = path.resolve(String(p || ''));
  if (!full.startsWith(mediaDir() + path.sep)) throw new Error('That file is not in Lumen’s media folder.');
  return full;
}
const readMedia = async (p) => { const full = safeMedia(p); return { data: fs.readFileSync(full), type: 'image/jpeg', name: path.basename(full) }; };
function cfgFor(ws) {
  const c = S.connections(ws).find((x) => x.kind === 'meta-pages');
  if (!c) throw new Error('Connect “Facebook & Instagram posting” in Sources first.');
  return plainConfig(c);
}
const pub = {
  canNativeSchedule: publisher.canNativeSchedule,
  scheduleFacebook: (p, c) => publisher.scheduleFacebook(p, c, fetch, { readMedia }),
  cancelFacebook: (id, c) => publisher.cancelFacebook(id, c, fetch),
  checkFacebook: (id, c) => publisher.checkFacebook(id, c, fetch),
  publishNow: (p, c, pl) => publisher.publishNow(p, c, pl, fetch, { readMedia })
};
function adsCfgFor(ws) {
  const c = S.connections(ws).find((x) => x.kind === 'meta');
  if (!c) throw new Error('Connect Meta Ads in Sources first.');
  return plainConfig(c);
}
const adsBound = {
  fetchTree: (c, r) => adsApi.fetchTree(c, r, fetch),
  update: (c, id, k, p, cur) => adsApi.update(c, id, k, p, cur, fetch),
  copyCampaign: (c, id) => adsApi.copyCampaign(c, id, fetch),
  geoSearch: (c, q) => adsApi.geoSearch(c, q, fetch),
  fetchInsights: (c, r) => require('./insights').fetchInsights(c, r, fetch),
  fetchAdCreative: (c, id) => adsApi.fetchAdCreative(c, id, fetch),
  previewLinks: (c, id) => adsApi.previewLinks(c, id, fetch),
  editAdCreative: (c, id, p, rm) => adsApi.editAdCreative(c, id, p, fetch, rm),
  setAdCreative: (c, id, cid) => adsApi.setAdCreative(c, id, cid, fetch),
  imageData: (u) => adsApi.imageData(u, fetch),
  createCampaign: (c, spec, cur, rm) => adsApi.createCampaign(c, spec, cur, fetch, rm)
};
async function runTick() {
  if (ticking || !P) return; ticking = true;
  try { const changed = await P.tick(); if (changed.length && win && !win.isDestroyed()) win.webContents.send('lumen:posts-changed'); }
  catch (e) { console.error('scheduler:', e.message); } finally { ticking = false; }
}

// ---- inbox: Messenger + Instagram DMs. Replies are sent only from the "Approve & send" button, never automatically ----
const ctxCache = new Map(), listCache = new Map();
async function pageCtx(ws, force) {
  const hit = ctxCache.get(ws); if (!force && hit && Date.now() - hit.at < 10 * 60e3) return hit.ctx;
  const ctx = await publisher.pageContext(cfgFor(ws), fetch); ctxCache.set(ws, { at: Date.now(), ctx }); return ctx;
}
const aiCfg = () => ({ provider: S.getSetting('aiProvider', 'anthropic'), key: getKey('anthropic'), model: S.getSetting('model', ai.DEFAULT_MODEL), cliModel: S.getSetting('cliModel', '') });
let inboxNextPoll = 0;
async function pollInbox() {
  const ws = S && S.getSetting('activeWorkspace'); if (!ws || Date.now() < inboxNextPoll) return;
  if (!S.connections(ws).some((c) => c.kind === 'meta-pages')) return;
  try {
    const ctx = await pageCtx(ws), r = await inboxApi.inbox(ctx, fetch);
    listCache.set(ws + '|all|{}', { at: Date.now(), data: r });
    const waiting = r.items.filter((c) => c.lastFromCustomer && c.window && c.window.state !== 'closed').length;
    inboxNextPoll = Date.now() + 2 * 60e3;
    if (win && !win.isDestroyed()) win.webContents.send('lumen:inbox', { ws, waiting });
  } catch (_) { inboxNextPoll = Date.now() + 15 * 60e3; }
}

const gaCache = new Map();
// Live GA4 report for the Overview and the Conversions page (2-minute cache).
async function ga4Data(ws, from, to, force) {
  const c = S.connections(ws).find((x) => x.kind === 'ga4'); if (!c) throw new Error('Connect Google Analytics 4 in Sources first.');
  const key = from + '|' + to, hit = gaCache.get(ws); if (!force && hit && hit.key === key && Date.now() - hit.at < 120000) return hit.data;
  const data = await require('./ga4live').fetchGa4(await resolveConfig(c), { since: from, until: to }, fetch); gaCache.set(ws, { key, at: Date.now(), data }); return data;
}

// ---- background sync: keeps every source in the active workspace fresh (at most every 6 hours each) ----
let autoSyncing = false;
async function autoSync() {
  if (autoSyncing || !S || S.getSetting('autoSync', true) === false) return;
  const ws = S.getSetting('activeWorkspace'); if (!ws) return;
  autoSyncing = true;
  try {
    for (const c of S.connections(ws)) {
      if (c.kind === 'demo' || c.kind === 'meta-pages') continue;
      const age = c.last_sync ? Date.now() - Date.parse(c.last_sync) : Infinity;
      if (age < 6 * 3600e3 || (c.status === 'error' && age < 12 * 3600e3 && c.last_sync)) continue;
      if ((connectors.get(c.kind) || {}).google && !getKey('google.refresh')) continue;
      try { await syncConnection(c.id, c.kind === 'google-reviews' ? 1 : 30); } catch (_) { /* shown on Sources and in Data health */ }
      if (win && !win.isDestroyed()) win.webContents.send('lumen:synced', { ws, id: c.id });
    }
  } finally { autoSyncing = false; }
}

// ---- sync ----
async function syncConnection(id, days = 90) {
  const c = S.connection(id);
  if (!c) throw new Error('Connection not found.');
  const impl = connectors.get(c.kind);
  const until = localToday(), since = addDays(until, -(days - 1));
  try {
    let res;
    if (c.kind === 'demo') res = impl.generate({ days, end: until });
    else res = await impl.sync(await resolveConfig(c), { since, until }, fetch);
    const out = Array.isArray(res) ? { facts: res } : res || {};
    let n = 0;
    if (out.facts) n += S.upsertFacts(c.workspace_id, c.kind, c.id, out.facts);
    if (out.series) n += S.upsertSeries(c.workspace_id, c.kind, c.id, out.series);
    for (const sn of out.snapshots || []) { S.upsertSnapshot(c.workspace_id, c.id, sn.key, c.kind, sn.name, sn.payload); n++; }
    S.updateConnection(id, { status: 'ok', last_sync: new Date().toISOString(), last_error: out.warning || null });
    return { rows: n, warning: out.warning };
  } catch (e) {
    S.updateConnection(id, { status: 'error', last_error: String(e.message || e) });
    throw e;
  }
}

function seedDemo() {
  if (S.workspaces().length) return;
  const ws = S.addWorkspace('Demo workspace', 1);
  const cn = S.addConnection(ws, 'demo', 'Demo data', {});
  S.setSetting('activeWorkspace', ws);
  syncConnection(cn).catch(() => {});
}

// ---- IPC ----
const h = (name, fn) => ipcMain.handle('lumen:' + name, async (_e, ...a) => {
  try { return { ok: true, data: await fn(...a) }; }
  catch (e) { return { ok: false, error: String(e.message || e) }; }
});

// A small slice of the analytics sources so questions like "does GA4 agree with Meta?" are answerable.
function analyticsForAi(ws, from, to) {
  const out = {}, top = (a, n) => (a || []).slice(0, n).map((x) => ({ name: x.dim, value: Math.round(x.total * 100) / 100 }));
  const g = S.seriesSummary(ws, 'ga4', from, to);
  if (Object.keys(g.metrics).length) {
    out.ga4 = { totals: Object.fromEntries(['sessions', 'engaged_sessions', 'key_events', 'revenue'].filter((m) => g.metrics[m]).map((m) => [m, { now: Math.round(g.metrics[m].total), previous: Math.round(g.metrics[m].previous) }])),
      sessions_by_channel: top(g.dims.sessions, 8), key_events_by_campaign: top(g.dims.campaign_key_events, 15), sessions_by_campaign: top(g.dims.campaign_sessions, 15) };
  }
  const y = S.seriesSummary(ws, 'youtube', from, to);
  if (Object.keys(y.metrics).length) out.youtube = Object.fromEntries(Object.entries(y.metrics).map(([m, v]) => [m, { now: Math.round(v.total), previous: Math.round(v.previous) }]));
  return Object.keys(out).length ? out : undefined;
}

function registerIpc() {
  h('bootstrap', () => {
    const workspaces = S.workspaces();
    let active = S.getSetting('activeWorkspace');
    if (!workspaces.find((w) => w.id === active)) active = workspaces[0] && workspaces[0].id;
    return {
      workspaces, active, theme: S.getSetting('theme', 'system'), model: S.getSetting('model', ai.DEFAULT_MODEL),
      keys: { anthropic: !!getKey('anthropic'), openai: !!getKey('openai') },
      ai: { provider: S.getSetting('aiProvider', 'anthropic'), cliModel: S.getSetting('cliModel', ''), cliPaths: { 'claude-cli': S.getSetting('cliPath.claude-cli', ''), 'codex-cli': S.getSetting('cliPath.codex-cli', '') }, providers: Object.entries(ai.PROVIDERS).map(([id, p]) => ({ id, label: p.label })) },
      google: { hasClient: !!(S.getSetting('google.clientId', '') && getKey('google.clientSecret')), signedIn: !!getKey('google.refresh') },
      platform: process.platform,
      connectors: {
        ready: Object.values(connectors.ready).filter((c) => c.kind !== 'demo').map((c) => ({ kind: c.kind, name: c.name, fields: c.fields, category: c.category || 'ads', google: !!c.google })),
        planned: connectors.planned
      },
      today: localToday(), budgetCap: S.getSetting('budgetCap', 500), autoSync: S.getSetting('autoSync', true) !== false
    };
  });
  h('setActive', (id) => { S.setSetting('activeWorkspace', id); inboxNextPoll = 0; setTimeout(pollInbox, 500); });
  h('summary', (ws, from, to) => S.summary(ws, from, to));
  h('workspace:add', (name) => { const id = S.addWorkspace(String(name || 'Untitled').trim() || 'Untitled'); S.setSetting('activeWorkspace', id); return id; });
  h('workspace:rename', (id, name) => S.renameWorkspace(id, String(name).trim()));
  h('workspace:remove', (id) => { S.removeWorkspace(id); });

  h('connections', (ws) => S.connections(ws).map(publicConn));
  h('connection:add', (ws, kind, label, cfg) => {
    const impl = connectors.get(kind);
    if (!impl || kind === 'demo') throw new Error('Unknown connector.');
    const clean = { ...cfg };
    for (const k of secretKeys(kind)) if (clean[k]) clean[k] = seal(String(clean[k]).trim());
    return S.addConnection(ws, kind, label || impl.name, clean);
  });
  h('connection:update', (id, label, cfg) => {
    const c = S.connection(id); if (!c) throw new Error('Connection not found.');
    ctxCache.delete(c.workspace_id); inboxNextPoll = 0;
    const merged = { ...c.config };
    for (const [k, v] of Object.entries(cfg || {})) {
      if (secretKeys(c.kind).includes(k)) { if (v) merged[k] = seal(String(v).trim()); } else merged[k] = v;
    }
    S.updateConnection(id, { label: label || c.label, config: merged, status: 'new' });
  });
  h('connection:remove', (id) => { const c = S.connection(id); if (c) ctxCache.delete(c.workspace_id); S.removeConnection(id); });
  h('connection:test', async (id) => { const c = S.connection(id); return connectors.get(c.kind).test(await resolveConfig(c), fetch); });
  h('connection:sync', (id, days) => { S.setSetting('lastSyncDays.' + id, days || 90); return syncConnection(id, days || 90); });

  h('settings:theme', (t) => { S.setSetting('theme', t); applyTheme(t); });
  h('settings:model', (m) => S.setSetting('model', String(m || '').trim() || ai.DEFAULT_MODEL));
  h('settings:key', (name, value) => {
    if (!['anthropic', 'openai'].includes(name)) throw new Error('Unknown key.');
    S.setSetting('secret.' + name, value ? seal(String(value).trim()) : '');
    return !!value;
  });

  h('settings:provider', (p) => { if (!ai.PROVIDERS[p]) throw new Error('Unknown AI provider.'); S.setSetting('aiProvider', p); });
  h('settings:cliModel', (m) => S.setSetting('cliModel', String(m || '').trim()));
  h('settings:cliPath', (p, v) => { if (!['claude-cli', 'codex-cli'].includes(p)) throw new Error('Unknown AI provider.'); const val = String(v || '').trim().replace(/^["']|["']$/g, ''); S.setSetting('cliPath.' + p, val); ai.setCliPaths({ [p]: val }); });
  h('ai:detect', (p) => ai.detect(p));
  h('ai:test', async () => {
    const text = await ai.ask({ provider: S.getSetting('aiProvider', 'anthropic'), key: getKey('anthropic'), model: S.getSetting('model', ai.DEFAULT_MODEL), cliModel: S.getSetting('cliModel', ''),
      question: 'Reply with the single word OK.', summary: { from: '', to: '', span: 0, current: {}, previous: {}, campaigns: [], series: [] }, workspace: 'test' });
    return text.slice(0, 80);
  });

  // Google: one sign-in shared by Analytics, Ads and YouTube.
  h('google:setClient', (id, secret) => { S.setSetting('google.clientId', String(id || '').trim()); if (secret) S.setSetting('secret.google.clientSecret', seal(String(secret).trim())); });
  h('google:signIn', async () => {
    const { refreshToken } = await gauth.signIn({ ...googleCreds(), openExternal: (u) => shell.openExternal(u) });
    S.setSetting('secret.google.refresh', seal(refreshToken));
    if (win) { win.show(); win.focus(); }
  });
  h('google:signOut', () => { S.setSetting('secret.google.refresh', ''); });

  // Ads manager: every change goes through adsmgr.js (confirmations, budget ceiling, audit log)
  h('ads:tree', async (ws, from, to, force) => ({ ...(await A.tree(ws, { since: from, until: to }, force)), cap: A.cap(), options: { objectives: Object.entries(adsApi.OBJECTIVES).map(([id, o]) => ({ id, label: o.label, needsPixel: !!o.needsPixel })), ctas: adsApi.CTAS, special: adsApi.SPECIAL } }));
  h('ads:change', (ws, id, patch, opts) => A.change(ws, id, patch, { confirmedActivate: !!(opts && opts.confirmedActivate) }));
  h('ads:insights', (ws, from, to, force) => A.insights(ws, { since: from, until: to }, !!force));
  h('ga4:report', (ws, from, to, force) => ga4Data(ws, from, to, force));
  const orgCache = new Map();
  h('ads:organic', async (ws, force) => {
    const hit = orgCache.get(ws); if (!force && hit && Date.now() - hit.at < 120000) return hit.data;
    const data = await require('./organic').fetchOrganic(cfgFor(ws), fetch, (u) => adsApi.imageData(u, fetch)); orgCache.set(ws, { at: Date.now(), data }); return data;
  });
  h('ads:creative', (ws, id) => A.creative(ws, id));
  h('ads:preview', (ws, id) => A.preview(ws, id));
  h('ads:editCreative', (ws, id, patch, opts) => A.editCreative(ws, id, patch, { confirmedLive: !!(opts && opts.confirmedLive) }));
  h('ads:copy', (ws, id) => A.copy(ws, id));
  h('ads:create', (ws, spec) => A.create(ws, spec));
  h('ads:geo', (ws, q) => A.geo(ws, String(q || '').trim()));
  h('ads:audit', (ws) => A.audit(ws));
  h('ads:revert', (ws, id, opts) => A.revert(ws, id, { confirmedActivate: !!(opts && opts.confirmedActivate) }));
  h('ads:defaults', async (ws) => {
    const c = S.connections(ws).find((x) => x.kind === 'meta-pages'); if (!c) return {};
    const out = { pageId: c.config.pageId };
    try { const ctx = await publisher.pageContext(plainConfig(c), fetch); out.instagramUserId = ctx.igId; out.pageName = ctx.name; } catch (_) {}
    return out;
  });
  h('ads:aiDraft', (ws, brief) => ai.campaignDraft({
    provider: S.getSetting('aiProvider', 'anthropic'), key: getKey('anthropic'), model: S.getSetting('model', ai.DEFAULT_MODEL), cliModel: S.getSetting('cliModel', ''),
    brief, cap: A.cap(), ctas: adsApi.CTAS, workspace: (S.workspaces().find((w) => w.id === ws) || {}).name
  }));
  h('settings:budgetCap', (v) => { const n = +v; if (!(n > 0 && n <= 100000)) throw new Error('Enter a daily limit above zero.'); S.setSetting('budgetCap', n); });

  // Posts + calendar
  h('posts', (ws) => S.posts(ws));
  h('post:save', (ws, d) => P.save(ws, d));
  h('post:schedule', (id) => P.schedule(id));
  h('post:publishNow', (id) => P.publishNow(id));
  h('post:unschedule', (id) => P.unschedule(id));
  h('post:delete', (id) => P.remove(id));
  h('media:pick', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0], ext = path.extname(src).toLowerCase();
    fs.mkdirSync(mediaDir(), { recursive: true });
    const out = path.join(mediaDir(), Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '.jpg');
    if (ext === '.jpg' || ext === '.jpeg') fs.copyFileSync(src, out);
    else { const img = nativeImage.createFromPath(src); if (img.isEmpty()) throw new Error('Could not read that image.'); fs.writeFileSync(out, img.toJPEG(92)); }
    return { path: out, name: path.basename(src) };
  });
  h('media:thumb', (p) => { const img = nativeImage.createFromPath(safeMedia(p)); return img.isEmpty() ? '' : img.resize({ width: 360 }).toDataURL(); });
  h('ai:draft', (d) => ai.draft({
    provider: S.getSetting('aiProvider', 'anthropic'), key: getKey('anthropic'), model: S.getSetting('model', ai.DEFAULT_MODEL), cliModel: S.getSetting('cliModel', ''),
    brief: d.brief, platforms: d.platforms, tone: d.tone, workspace: (S.workspaces().find((w) => w.id === d.ws) || {}).name
  }));

  // Inbox
  h('inbox:list', async (ws, platform = 'all', after = {}, force) => {
    const ctx = await pageCtx(ws), key = ws + '|' + platform + '|' + JSON.stringify(after || {}), hit = listCache.get(key);
    const data = !force && hit && Date.now() - hit.at < 30e3 ? hit.data : await inboxApi.inbox(ctx, fetch, { platform, after: after || {} });
    listCache.set(key, { at: Date.now(), data });
    return { ...data, drafts: S.inboxDrafts(ws), copyMode: !!S.getSetting('inbox.copyMode.' + ws, false), page: { name: ctx.name, igUser: ctx.igUser, hasInstagram: !!ctx.igId, url: inboxApi.inboxUrl(ctx) } };
  });
  h('inbox:thread', async (ws, convId) => ({ ...(await inboxApi.thread(await pageCtx(ws), String(convId), fetch)), draft: S.inboxDrafts(ws)[convId] || null }));
  h('inbox:saveDraft', (ws, convId, text) => S.saveInboxDraft(ws, String(convId), String(text || '')));
  h('inbox:aiDraft', async (ws, d) => {
    const ctx = await pageCtx(ws), t = await inboxApi.thread(ctx, String(d.convId), fetch);
    const r = await ai.replyDraft({ ...aiCfg(), messages: t.messages, customer: t.customer.name, platform: d.platform, notes: S.getSetting('inbox.notes.' + ws, ''), business: ctx.name, instruction: d.instruction });
    S.saveInboxDraft(ws, String(d.convId), r.reply, { needsHuman: r.needsHuman, reason: r.reason, ai: true });
    return r;
  });
  h('inbox:send', async (ws, d) => {
    if (!d || d.approved !== true) throw new Error('Replies are only sent after you approve them.');
    const ctx = await pageCtx(ws), convId = String(d.convId);
    const t = await inboxApi.thread(ctx, convId, fetch); // fresh: re-checks the reply window and who we are replying to
    if (!t.customer.id) throw new Error('Could not tell who to reply to in this conversation.');
    const entry = { conv_id: convId, platform: d.platform, recipient_id: t.customer.id, recipient_name: t.customer.name, text: String(d.text || '') };
    try {
      const r = await inboxApi.sendReply(ctx, { platform: d.platform, recipientId: t.customer.id, text: d.text, lastCustomerAt: t.lastCustomerAt }, fetch);
      S.logInboxSend(ws, { ...entry, text: r.text, tag: r.tag, message_id: r.messageId });
      S.setSetting('inbox.copyMode.' + ws, false);
      S.saveInboxDraft(ws, convId, '');
      for (const k of listCache.keys()) if (k.startsWith(ws + '|')) listCache.delete(k);
      return r;
    } catch (e) {
      S.logInboxSend(ws, { ...entry, ok: false, error: String(e.message || e) });
      if (e.review) S.setSetting('inbox.copyMode.' + ws, true); // until App Review, offer Copy & open in Meta first
      throw e;
    }
  });
  // Fallback while the Meta app isn't approved to message the public: copy the approved reply and open the conversation in Business Suite.
  h('inbox:copyOpen', async (ws, d) => {
    const text = String((d && d.text) || '').trim(); if (!text) throw new Error('Write a reply first.');
    const ctx = await pageCtx(ws);
    clipboard.writeText(text);
    await shell.openExternal(inboxApi.inboxUrl(ctx, { platform: d.platform, userId: d.userId }));
    S.logInboxSend(ws, { conv_id: String(d.convId || ''), platform: d.platform, recipient_id: d.userId || null, recipient_name: d.name || null, text, tag: 'COPIED', ok: true });
    return true;
  });
  h('inbox:notes', (ws) => S.getSetting('inbox.notes.' + ws, ''));
  h('inbox:setNotes', (ws, text) => S.setSetting('inbox.notes.' + ws, String(text || '').slice(0, 20000)));
  h('inbox:sent', (ws) => S.inboxSent(ws));

  // ---- Conversions: what each source counts, and checks for things counted by mistake ----
  h('conv:check', async (ws, from, to, force) => {
    const range = { since: from, until: to }, out = [];
    for (const c of S.connections(ws)) {
      if (!['meta', 'ga4', 'google-ads'].includes(c.kind)) continue;
      const sec = { id: c.id, kind: c.kind, label: c.label };
      try {
        if (c.kind === 'meta') { if (force) conv.clearPlans(); const d = await A.insights(ws, range, !!force); Object.assign(sec, d.conversion, { totals: { results: d.totals.results, linkClicks: d.totals.linkClicks, landingViews: d.totals.landingViews, spend: d.totals.spend }, currency: d.account.currency }); }
        if (c.kind === 'ga4') { if (force) { conv.clearGa4(); gaCache.delete(ws); } const d = await ga4Data(ws, from, to, !!force); Object.assign(sec, d.conversion, { sessions: d.totals.sessions, keyEvents: d.totals.keyEvents }); }
        if (c.kind === 'google-ads') Object.assign(sec, await connectors.get('google-ads').check(await resolveConfig(c), range, fetch));
      } catch (e) { sec.error = String(e.message || e); }
      out.push(sec);
    }
    return out;
  });
  // value: Meta -> family keys (or [] for automatic); GA4 -> event names ([] = automatic); Google Ads -> action IDs to leave out (null = automatic, [] = none)
  h('conv:set', async (ws, id, value) => {
    const c = S.connection(id); if (!c || c.workspace_id !== ws) throw new Error('Source not found.');
    const list = Array.isArray(value) ? value.map((x) => String(x).trim()).filter(Boolean) : null;
    const cfg = { ...c.config };
    if (c.kind === 'meta') cfg.resultActions = (list || []).join(', ');
    else if (c.kind === 'ga4') cfg.countEvents = (list || []).join(', ');
    else if (c.kind === 'google-ads') cfg.excludeActions = list === null ? '' : list.length ? list.join(', ') : 'none';
    else throw new Error('This source has no conversion settings.');
    S.updateConnection(id, { config: cfg });
    conv.clearPlans(); conv.clearGa4(); gaCache.delete(ws);
    syncConnection(id, Math.max(30, S.getSetting('lastSyncDays.' + id, 90))).then(() => { if (win && !win.isDestroyed()) win.webContents.send('lumen:synced', { ws, id }); }).catch(() => {});
    return true;
  });

  // ---- Google reviews ----
  h('reviews', (ws, from, to) => {
    const snaps = S.snapshots(ws, 'google-reviews').map((x) => ({ ...x.payload, fetched_at: x.fetched_at }));
    if (!snaps.length) return null;
    const hist = (metric) => S.seriesRows(ws, 'google-reviews', metric, addDays(from, -400), to);
    const counts = hist('review_count'), ratings = hist('review_rating');
    const places = snaps.map((p) => {
      const mine = counts.filter((r) => r.dim === p.name), before = [...mine].reverse().find((r) => r.date < from);
      return { ...p, newInWindow: before ? Math.max(0, p.count - before.value) : null, countHistory: mine.filter((r) => r.date >= from), ratingHistory: ratings.filter((r) => r.dim === p.name && r.date >= from) };
    });
    const total = places.reduce((a, p) => a + p.count, 0);
    return { places, total, rating: total ? places.reduce((a, p) => a + p.rating * p.count, 0) / total : 0, fetchedAt: snaps.map((p) => p.fetched_at).sort().pop() };
  });

  // ---- Dashboard layout (per workspace): which Overview sections show, in what order, and which tiles ----
  h('layout:get', (ws) => S.getSetting('layout.' + ws, null));
  h('layout:set', (ws, layout) => { S.setSetting('layout.' + ws, layout && typeof layout === 'object' ? layout : null); });

  // ---- Data health: each source's last sync, errors, and whether its token still works ----
  h('health', async (ws) => {
    const rows = [];
    for (const c of S.connections(ws)) {
      if (c.kind === 'demo') continue;
      const r = { id: c.id, kind: c.kind, label: c.label, status: c.status, lastSync: c.last_sync, error: c.last_error };
      if (c.kind === 'meta' || c.kind === 'meta-pages') {
        try { const cfg = plainConfig(c); const t = encodeURIComponent(cfg.token || ''); const d = await (await fetch(`https://graph.facebook.com/debug_token?input_token=${t}&access_token=${t}`)).json(); const x = d.data || {};
          r.token = { valid: !!x.is_valid, expires: x.expires_at ? new Date(x.expires_at * 1000).toISOString() : null, scopes: x.scopes || [], error: d.error ? d.error.message : (x.error && x.error.message) || null }; } catch (e) { r.token = { valid: null, error: e.message }; }
      }
      if ((connectors.get(c.kind) || {}).google) r.google = !!getKey('google.refresh');
      rows.push(r);
    }
    return { rows, autoSync: S.getSetting('autoSync', true) !== false };
  });
  h('settings:autoSync', (on) => S.setSetting('autoSync', !!on));

  // ---- PDF report of what is on screen (the window switches to its print layout first) ----
  h('report:pdf', async (title, opts = {}) => {
    const name = String(title || 'Lumen report').replace(/[^\w .-]+/g, '').trim() || 'Lumen report';
    const r = await dialog.showSaveDialog(win, { title: 'Save report as PDF', defaultPath: path.join(app.getPath('documents'), name + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    const pdf = await win.webContents.printToPDF({ printBackground: true, landscape: !!opts.landscape, pageSize: opts.pageSize || 'Letter', margins: { marginType: 'custom', top: 0.4, bottom: 0.45, left: 0.4, right: 0.4 }, displayHeaderFooter: true,
      headerTemplate: '<span></span>', footerTemplate: `<div style="font-size:8px;color:#888;width:100%;padding:0 0.4in;display:flex;justify-content:space-between"><span>${name.replace(/[<>&]/g, '')}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>` });
    fs.writeFileSync(r.filePath, pdf);
    if (opts.open !== false) shell.openPath(r.filePath);
    return r.filePath;
  });

  h('analytics', (ws, from, to) => ({
    ga4: S.seriesSummary(ws, 'ga4', from, to), youtube: S.seriesSummary(ws, 'youtube', from, to),
    snapshots: S.snapshots(ws).map((x) => ({ source: x.source, key: x.key, name: x.name, fetched_at: x.fetched_at, ...x.payload }))
  }));

  h('ask', (payload) => {
    const summary = S.summary(payload.ws, payload.from, payload.to);
    summary.analytics = analyticsForAi(payload.ws, payload.from, payload.to);
    return ai.ask({
      provider: S.getSetting('aiProvider', 'anthropic'), key: getKey('anthropic'), model: S.getSetting('model', ai.DEFAULT_MODEL), cliModel: S.getSetting('cliModel', ''),
      question: String(payload.question || ''), history: payload.history || [], summary,
      workspace: (S.workspaces().find((w) => w.id === payload.ws) || {}).name || 'Workspace'
    });
  });
  h('open', (url) => { if (/^https:\/\//.test(url)) return shell.openExternal(url); });
}

function applyTheme(t) { nativeTheme.themeSource = ['light', 'dark'].includes(t) ? t : 'system'; }

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 980, minHeight: 640, show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0d0f14' : '#f6f7fb',
    ...(isMac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 } }
      : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#0d0f14', symbolColor: '#aab0c0', height: 48 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) e.preventDefault(); });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  S = store(open(path.join(app.getPath('userData'), 'lumen.db')));
  applyTheme(S.getSetting('theme', 'system'));
  ai.setCliPaths({ 'claude-cli': S.getSetting('cliPath.claude-cli', ''), 'codex-cli': S.getSetting('cliPath.codex-cli', '') });
  seedDemo();
  P = makePosts({ S, cfgFor, pub });
  A = makeAds({ S, cfgFor: adsCfgFor, api: adsBound, readMedia, getCap: () => S.getSetting('budgetCap', 500) });
  registerIpc();
  createWindow();
  setTimeout(runTick, 4000); setInterval(runTick, 60 * 1000);
  setTimeout(pollInbox, 8000); setInterval(pollInbox, 60 * 1000);
  setTimeout(autoSync, 20000); setInterval(autoSync, 30 * 60 * 1000);
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => { if (!isMac) app.quit(); });
