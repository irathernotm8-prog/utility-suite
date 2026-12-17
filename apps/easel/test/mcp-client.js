// A tiny stdio MCP client for tests: starts mcp/easel-mcp.js the way Claude Desktop / Claude Code would.
'use strict';
const { spawn } = require('child_process');
const path = require('path');

function client(env) {
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'easel-mcp.js')], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '', id = 0; const wait = new Map();
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l.trim()) continue; const m = JSON.parse(l); const w = wait.get(m.id); if (w) { wait.delete(m.id); w(m); } } });
  p.stderr.on('data', () => {});
  const rpc = (method, params) => new Promise((res) => { const n = ++id; wait.set(n, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  return {
    rpc,
    async init() { const r = await rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'Claude Code' }, capabilities: {} }); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'); return r.result; },
    async call(name, args) { const r = await rpc('tools/call', { name, arguments: args || {} }); if (r.error) throw new Error(r.error.message); return r.result; },
    close() { p.kill(); },
  };
}
const textOf = (r) => (r.content.find((c) => c.type === 'text') || {}).text || '';
const jsonOf = (r) => JSON.parse(textOf(r));
const imageOf = (r) => r.content.find((c) => c.type === 'image');
module.exports = { client, textOf, jsonOf, imageOf };
