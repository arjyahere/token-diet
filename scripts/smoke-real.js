// Real local smoke: runs token-diet in front of a real MCP server and checks basic flow.
// Usage: node scripts/smoke-real.js -- <mcp-server-command...>
// Example: node scripts/smoke-real.js -- npx -y @modelcontextprotocol/server-memory
const { spawn } = require('node:child_process');
const path = require('node:path');

const sep = process.argv.indexOf('--');
const cmd = sep === -1 ? [] : process.argv.slice(sep + 1);
if (cmd.length === 0) {
  console.error('Usage: node scripts/smoke-real.js -- <mcp-server-command...>');
  process.exit(2);
}

const cli = path.join(__dirname, '..', 'src', 'cli.js');
const report = path.join(__dirname, '..', 'smoke-report.json');
const p = spawn(process.execPath, [cli, '--report', report, '--', ...cmd], { stdio: ['pipe', 'pipe', 'pipe'], shell: false });
let out = '';
const lines = [];
p.stdout.on('data', d => { out += d.toString(); let i; while ((i = out.indexOf('\n')) >= 0) { const line = out.slice(0, i).trim(); out = out.slice(i + 1); if (line) { try { lines.push(JSON.parse(line)); } catch {} } } });
p.stderr.on('data', d => process.stderr.write(String(d)));
const send = (m) => p.stdin.write(JSON.stringify(m) + '\n');
const wait = (id, ms = 15000) => new Promise(r => { const s = Date.now(); const t = setInterval(() => { const f = lines.find(x => x && x.id === id); if (f || Date.now() - s > ms) { clearInterval(t); r(f); } }, 50); });

(async () => {
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '1' } } });
  const init = await wait(1);
  console.log('initialize:', init?.result?.serverInfo?.name || 'NO RESULT');

  send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const list = await wait(2);
  const names = (list?.result?.tools || []).map(t => t.name);
  console.log('has fetch_more:', names.includes('fetch_more'));
  console.log('tool count:', names.length);

  // try a harmless read-only call if available
  const tool = names.find(n => n === 'read_graph') || names.find(n => n !== 'fetch_more');
  if (tool) {
    send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: tool, arguments: {} } });
    const call = await wait(3, 15000);
    const text = call?.result?.content?.[0]?.text || '';
    console.log('call tool:', tool);
    console.log('call ok:', !!call?.result);
    console.log('call chars:', text.length);
  } else {
    console.log('no tool to call');
  }

  setTimeout(() => { try { p.kill(); } catch {} }, 500);
  setTimeout(() => { process.exit(0); }, 3000);
})().catch(e => { console.error(e); process.exit(1); });
