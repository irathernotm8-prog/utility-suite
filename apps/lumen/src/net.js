// A sturdier fetch for every API Lumen calls: a timeout on each request, and automatic retries with back-off for
// network hiccups, 429/5xx responses and Meta's "too many calls" errors. Only reads are retried: GET requests and the
// POSTs that just run a report (GA4 runReport, Google Ads search). Anything that changes something (sending a message,
// editing an ad, posting) is never retried, so it can't happen twice.
const READ_POSTS = [/analyticsdata\.googleapis\.com\/.*:runReport/, /googleads\.googleapis\.com\/.*googleAds:search/, /analyticsdata\.googleapis\.com\/.*:batchRunReports/, /youtubeanalytics\.googleapis\.com/];
const META_TRANSIENT = new Set([1, 2, 4, 17, 32, 341, 613, 80000, 80001, 80002, 80003, 80004, 80005, 80006, 80008, 80014]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function robust(baseFetch, { timeoutMs = 45000, retries = 3, delays = [1500, 5000, 15000], onRetry = () => {} } = {}) {
  return async function fetchWithRetry(url, opts = {}) {
    const method = String(opts.method || 'GET').toUpperCase();
    const canRetry = method === 'GET' || (method === 'POST' && READ_POSTS.some((r) => r.test(String(url))));
    for (let attempt = 0; ; attempt++) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
      let res, err;
      try { res = await baseFetch(url, { ...opts, signal: opts.signal || ctl.signal }); }
      catch (e) { err = e.name === 'AbortError' ? new Error(`No answer from ${host(url)} after ${Math.round(timeoutMs / 1000)}s. Check the connection and try again.`) : new Error(`Couldn’t reach ${host(url)}: ${e.message}`); }
      finally { clearTimeout(timer); }
      let transient = !!err;
      if (res && (res.status === 429 || res.status >= 500)) transient = true;
      if (res && res.status === 400 && /graph\.facebook\.com/.test(String(url)) && typeof res.clone === 'function') {
        try { const b = await res.clone().json(); const e = b && b.error; if (e && (META_TRANSIENT.has(e.code) || e.is_transient)) transient = true; } catch (_) {}
      }
      if (!transient || !canRetry || attempt >= retries) { if (err) throw err; return res; }
      const wait = retryAfter(res) || delays[Math.min(attempt, delays.length - 1)];
      onRetry({ url: String(url), attempt: attempt + 1, wait, status: res && res.status, error: err && err.message });
      await sleep(wait);
    }
  };
}
const host = (u) => { try { return new URL(u).host; } catch (_) { return 'the server'; } };
function retryAfter(res) {
  if (!res || !res.headers || typeof res.headers.get !== 'function') return 0;
  const v = res.headers.get('retry-after'); if (!v) return 0;
  const s = +v; return isFinite(s) ? Math.min(60000, s * 1000) : 0;
}
module.exports = { robust, READ_POSTS };
