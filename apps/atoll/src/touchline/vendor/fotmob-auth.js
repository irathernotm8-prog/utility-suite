// Vendored from apps/touchline/src/data by `npm run sync-touchline`. Edit it in Touchline, not here.
// Touchline — signs requests to FotMob's API.
//
// Since late 2026 every www.fotmob.com/api/... request needs an `x-mas` header:
//   base64(JSON.stringify({ body, signature }))
//   body      = { url: "/api/data/...?...", code: <now in ms>, foo: "production:<build hash>", buildTime: "<ms>" }
//   signature = MD5(JSON.stringify(body) + <secret>).toUpperCase()
// `foo`, `buildTime` and the secret are baked into FotMob's web app and change
// whenever they deploy. So instead of hard-coding them, Touchline reads them
// from fotmob.com's own JavaScript, keeps them on disk, and reads them again
// whenever FotMob says the signature is bad or the build is too old.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Last known good values (2 Dec 2026). Only used until the first fresh read.
const SEED = {
  foo: 'production:2e6209295465638759b4e7bdbf103653b78d919c',
  buildTime: '1796219728594',
  secret: '7904890c1fc8d1be61e1f96b5de3c1c1516c8195448754e907086f5d4b5e10f4',
  at: 0,
  source: 'seed'
};

const HOME = 'https://www.fotmob.com/';
const REFRESH_GAP = 5 * 60 * 1000;   // don't re-read the site more than every 5 minutes

let file = null;
let keys = { ...SEED };
let skew = 0;                        // server clock minus ours, from the Date header
let refreshing = null;
let lastRefresh = 0;
const state = { keys: 'seed', lastRejected: null, lastRefreshError: null };

function init(dir) {
  file = path.join(dir, 'fotmob-keys.json');
  try {
    const k = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (k && k.foo && k.buildTime && k.secret) { keys = k; state.keys = 'saved'; }
  } catch {}
}

const isApi = (url) => /^https:\/\/www\.fotmob\.com\/api\//.test(url);

/** The exact path + query string as sent, which is what FotMob signs. */
const pathOf = (url) => url.slice('https://www.fotmob.com'.length);

function sign(url, k = keys, now = Date.now() + skew) {
  const body = { url: pathOf(url), code: now, foo: k.foo, buildTime: k.buildTime };
  const signature = crypto.createHash('md5').update(JSON.stringify(body) + k.secret).digest('hex').toUpperCase();
  return Buffer.from(JSON.stringify({ body, signature }), 'utf8').toString('base64');
}

function headersFor(url) {
  return isApi(url) ? { 'x-mas': sign(url) } : {};
}

/**
 * Pull foo / buildTime / secret out of FotMob's JavaScript. Written to survive
 * minified variable names changing: it looks for the object literal with
 * foo:"…",buildTime:"…" and the hex string appended to JSON.stringify(...) right after it.
 */
function extract(js) {
  const re = /foo:"([^"]+)",buildTime:"(\d+)"\}[\s\S]{0,400}?JSON\.stringify\([\w$]+\)\}([0-9a-fA-F]{16,})`/;
  const m = re.exec(js);
  if (m) return { foo: m[1], buildTime: m[2], secret: m[3] };
  // looser fallback: the three values anywhere near each other
  const f = /foo:"(production:[0-9a-f]+)"/.exec(js);
  const b = /buildTime:"(\d{10,})"/.exec(js);
  if (f && b) {
    const near = js.slice(Math.max(0, f.index - 200), f.index + 800);
    const s = /\$\{JSON\.stringify\([\w$]+\)\}([0-9a-fA-F]{16,})/.exec(near);
    if (s) return { foo: f[1], buildTime: b[1], secret: s[1] };
  }
  return null;
}

function scriptsIn(html) {
  const list = [...new Set((html.match(/\/_next\/static\/[^"'\s]+?\.js/g) || []))];
  // the signer lives in the app bundle, so try that first
  return list.sort((a, b) => (/pages\/_app/.test(b) ? 1 : 0) - (/pages\/_app/.test(a) ? 1 : 0));
}

async function refresh() {
  if (refreshing) return refreshing;
  if (Date.now() - lastRefresh < REFRESH_GAP) return false;
  lastRefresh = Date.now();
  refreshing = (async () => {
    const { getBuffer } = require('./http');
    try {
      const html = (await getBuffer(HOME, { headers: { accept: 'text/html' }, retries: 1 })).toString('utf8');
      for (const src of scriptsIn(html).slice(0, 60)) {
        let js;
        try { js = (await getBuffer(`https://www.fotmob.com${src}`, { headers: { accept: '*/*' }, retries: 0 })).toString('utf8'); } catch { continue; }
        if (!js.includes('buildTime')) continue;
        const k = extract(js);
        if (!k) continue;
        keys = { ...k, at: Date.now(), source: src };
        state.keys = 'fresh'; state.lastRefreshError = null;
        if (file) try { fs.writeFileSync(file, JSON.stringify(keys, null, 2)); } catch {}
        return true;
      }
      state.lastRefreshError = "Couldn't find FotMob's signing keys in its web app";
      return false;
    } catch (err) {
      state.lastRefreshError = err.message;
      return false;
    } finally { refreshing = null; }
  })();
  return refreshing;
}

/**
 * Called by http.js when FotMob answers 401. Fixes what it can and returns
 * true if the request is worth retrying once.
 */
async function onRejected(res) {
  const why = (res.headers.get('x-mas-rejected') || '').trim();
  state.lastRejected = why || 'unknown';
  if (why === 'code-expired') {
    const server = Date.parse(res.headers.get('date') || '');
    if (Number.isFinite(server)) { skew = server - Date.now(); return true; }
    return false;
  }
  if (['bad-signature', 'build-too-old', 'malformed', 'missing', 'unknown', ''].includes(why)) return refresh();
  return false; // url-mismatch etc.: retrying the same request won't help
}

const status = () => ({ ...state, buildTime: keys.buildTime, keysFrom: keys.at || null });

module.exports = { init, sign, headersFor, onRejected, refresh, extract, scriptsIn, isApi, status, SEED };
