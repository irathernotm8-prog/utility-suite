// Cel tests — a stand-in for fal.ai: model schemas (real ones, saved in test/fixtures/schemas), the queue (submit → status →
// result), prices, the balance, catalogue search, and results that look like what the models send back: pictures of little
// figures (one, or a row/grid for sheets and strips) and a green-screen clip that loops once a second.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const I = require('../src/core/img');
const png = require('../src/core/png');

const SCHEMAS = path.join(__dirname, 'fixtures', 'schemas');
function schemaFor(ep) {
  const f = path.join(SCHEMAS, ep.replace(/\//g, '_') + '.json'); if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8');
  const fall = /video/.test(ep) ? 'kling_v4_image-to-video' : /edit/.test(ep) ? 'google_nano-banana-3_edit' : 'google_nano-banana-3'; return fs.readFileSync(path.join(SCHEMAS, fall + '.json'), 'utf8');
}
// a little figure: head, body, arms and legs (pose 0..1 swings the limbs)
function figure(img, cx, base, h, color, pose = 0) {
  const disc = (x, y, r, c) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) px(x + i, y + j, c); };
  const rect = (x, y, w, hh, c) => { for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c); };
  const px = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= img.w || y >= img.h) return; const p = (y * img.w + x) * 4; img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255; };
  const u = h / 10; const sw = Math.sin(pose * Math.PI * 2) * u * 1.2;
  rect(cx - u * 1.2 + sw * 0.5, base - u * 4, u * 0.9, u * 4, color.map((v) => v * 0.6)); rect(cx + u * 0.3 - sw * 0.5, base - u * 4, u * 0.9, u * 4, color.map((v) => v * 0.6));
  rect(cx - u * 1.6, base - u * 7.5, u * 3.2, u * 3.8, color);
  rect(cx - u * 2.4 - sw * 0.3, base - u * 7.3, u * 0.7, u * 3.2, color.map((v) => Math.min(255, v * 1.2))); rect(cx + u * 1.7 + sw * 0.3, base - u * 7.3, u * 0.7, u * 3.2, color.map((v) => Math.min(255, v * 1.2)));
  disc(cx, base - u * 8.7, u * 1.3, [240, 200, 170]); disc(cx - u * 0.45, base - u * 8.9, Math.max(1, u * 0.22), [255, 255, 255]); disc(cx + u * 0.45, base - u * 8.9, Math.max(1, u * 0.22), [255, 255, 255]);
}
function picture(prompt, input) {
  const ar = String(input.aspect_ratio || '1:1'); const is = input.image_size; let w = 1024, h = 1024;
  if (is && is.width) { w = is.width; h = is.height; } else if (/^\d+:\d+$/.test(ar)) { const [a, b] = ar.split(':').map(Number); const s = Math.sqrt(1048576 / (a * b)); w = Math.round(a * s); h = Math.round(b * s); }
  w = Math.min(w, 2400); h = Math.min(h, 1400);
  const clear = input.background === 'transparent'; const green = /#00FF00/.test(prompt);
  const img = I.create(w, h, clear ? [0, 0, 0, 0] : green ? [0, 255, 0, 255] : [255, 255, 255, 255]);
  const m = /(\d+) (?:full-body views|frames|head-and-shoulders portraits|full-body poses)/.exec(prompt); const n = m ? +m[1] : 1;
  const cols = /grid of (\d+) columns/.test(prompt) ? +/grid of (\d+) columns/.exec(prompt)[1] : /(\d+) rows of (\d+) frames/.test(prompt) ? +/(\d+) rows of (\d+) frames/.exec(prompt)[2] : n; const rows = Math.ceil(n / cols);
  const cw = w / cols, ch = h / rows;
  for (let i = 0; i < n; i++) { const c = i % cols, r = Math.floor(i / cols); figure(img, cw * (c + 0.5), ch * (r + 0.9), ch * 0.75, [200 - i * 9, 60 + i * 11, 70 + i * 7], n > 1 ? i / n : 0.15); }
  return png.encode(img);
}

function start({ port = 0, clip } = {}) {
  const files = new Map(); let fseq = 0; const reqs = new Map(); let rseq = 0; const log = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      const send = (code, obj, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(type === 'application/json' && typeof obj !== 'string' ? JSON.stringify(obj) : obj); };
      const base = `http://127.0.0.1:${srv.address().port}`;
      if (u.pathname === '/schema') return send(200, schemaFor(u.searchParams.get('endpoint_id')));
      if (u.pathname.startsWith('/file/')) { const f = files.get(u.pathname.slice(6)); return f ? send(200, f.buf, f.type) : send(404, { detail: 'gone' }); }
      if (u.pathname === '/v1/account/billing') return req.headers.authorization === 'Key test-key' ? send(200, { username: 'bilal', credits: { current_balance: 24.5, currency: 'USD' } }) : send(401, { error: { message: 'bad key' } });
      if (u.pathname === '/v1/models/pricing') return send(200, { prices: u.searchParams.getAll('endpoint_id').map((e) => ({ endpoint_id: e, unit_price: /video/.test(e) ? 0.07 : 0.04, unit: /video/.test(e) ? 'seconds' : 'images', currency: 'USD' })) });
      if (u.pathname === '/v1/models') return send(200, { models: [{ endpoint_id: 'fal-ai/some-anime-model', metadata: { display_name: 'Some Anime Model', category: 'text-to-image', description: 'anime pictures' } }, { endpoint_id: 'kling/v4/image-to-video', metadata: { display_name: 'Kling 4', category: 'image-to-video' } }], has_more: false });
      if (u.pathname.startsWith('/queue/')) {
        if (req.headers.authorization !== 'Key test-key') return send(401, { detail: 'No key' });
        const rest = u.pathname.slice(7); const mm = /^(.*)\/requests\/([^/]+)(\/status|\/cancel)?$/.exec(rest);
        if (req.method === 'POST') {
          const ep = rest; const input = JSON.parse(body || '{}'); const id = 'r' + ++rseq; log.push({ endpoint: ep, input });
          const appId = ep.split('/').slice(0, 2).join('/');
          reqs.set(id, { ep, input, polls: 0 });
          return send(200, { request_id: id, status_url: `${base}/queue/${appId}/requests/${id}/status`, response_url: `${base}/queue/${appId}/requests/${id}` });
        }
        if (mm && mm[3] === '/cancel') { reqs.delete(mm[2]); return send(200, { status: 'CANCELLATION_REQUESTED' }); }
        const r = mm && reqs.get(mm[2]); if (!r) return send(404, { detail: 'no request' });
        if (mm[3] === '/status') { r.polls++; return send(200, r.polls < 2 ? { status: 'IN_QUEUE', queue_position: 0 } : r.polls < 3 ? { status: 'IN_PROGRESS' } : { status: 'COMPLETED' }); }
        const ep = r.ep; const input = r.input;
        if (/video/.test(ep)) { const k = 'f' + ++fseq + '.mp4'; files.set(k, { buf: fs.readFileSync(clip), type: 'video/mp4' }); return send(200, { video: { url: `${base}/file/${k}`, content_type: 'video/mp4' } }); }
        if (/birefnet/.test(ep)) { const src = input.image_url; const im = png.decode(Buffer.from(src.split(',')[1], 'base64')); const k = I.key({ w: im.w, h: im.h, data: im.data }).img; const name = 'f' + ++fseq + '.png'; files.set(name, { buf: png.encode(k), type: 'image/png' }); return send(200, { image: { url: `${base}/file/${name}`, content_type: 'image/png' } }); }
        const n = input.num_images || 1; const images = [];
        for (let i = 0; i < n; i++) { const name = 'f' + ++fseq + '.png'; files.set(name, { buf: picture(input.prompt || '', input), type: 'image/png' }); images.push({ url: `${base}/file/${name}`, content_type: 'image/png' }); }
        return send(200, { images, seed: input.seed ?? 42, description: '' });
      }
      send(404, { detail: 'not found ' + u.pathname });
    });
  });
  return new Promise((r) => srv.listen(port, '127.0.0.1', () => r({ srv, port: srv.address().port, log, close: () => srv.close() })));
}
module.exports = { start, picture, figure };
if (require.main === module) start({ port: +process.argv[2] || 8765, clip: process.argv[3] }).then((s) => console.log('fake fal on', s.port));
