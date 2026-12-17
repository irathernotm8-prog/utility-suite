// The real RO2 MCP server over stdio, as Claude Desktop / Claude Code / Codex start it (for the e2e drivers).
'use strict';
const path = require('path'); const { spawn } = require('child_process');
// the real MCP server, as Claude Desktop / Claude Code / Codex start it
function mcpClient(app) {
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'mcp', 'ro2-mcp.js')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', RO2_BRIDGE: path.join(app.getPath('userData'), 'bridge.json') }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = ''; const waiting = new Map(); let id = 0; let stderr = '';
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; const m = JSON.parse(line); if (m.id != null && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } } });
  p.stderr.on('data', (d) => { stderr += d; });
  const rpc = (method, params) => new Promise((res, rej) => { const k = ++id; const t = setTimeout(() => rej(new Error('timeout ' + method + ' ' + stderr.slice(-300))), 10 * 60e3); waiting.set(k, (m) => { clearTimeout(t); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: k, method, params }) + '\n'); });
  return { rpc, call: (name, args = {}) => rpc('tools/call', { name, arguments: args }), close: () => p.kill(), stderr: () => stderr };
}

module.exports = { mcpClient };
