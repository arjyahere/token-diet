// Simulated local benchmark: direct vs token-diet proxy against the fixture server.
// This measures proxy overhead/savings on a controlled MCP-heavy workload.
// It does NOT claim real-client token savings.
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const root = path.join(__dirname, '..');
const server = path.join(root, 'test', 'fixtures', 'big-server.js');
const cli = path.join(root, 'src', 'cli.js');

function once(args, messages) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const lines = [];
    child.stdout.on('data', d => {
      out += d.toString();
      let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch {} } }
    });
    let i = 0;
    const sendNext = () => {
      if (i >= messages.length) { setTimeout(() => { try { child.kill(); } catch {} }, 200); return; }
      const msg = messages[i++]; child.stdin.write(JSON.stringify(msg) + '\n');
      if (msg.id !== undefined) { const started = Date.now(); const wait = setInterval(() => { if (lines.find(m => m.id === msg.id) || Date.now() - started > 1000) { clearInterval(wait); setTimeout(sendNext, 10); } }, 10); }
      else setTimeout(sendNext, 10);
    };
    child.on('close', () => resolve(lines));
    sendNext();
  });
}

function makeMessages() {
  const msgs = [{ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'bench', version: '1' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }];
  let id = 3;
  // 10 "tasks": mix of big reads and repeats (simulates MCP-heavy session)
  for (let t = 0; t < 10; t++) {
    msgs.push({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'read_big', arguments: { file: `f${t}.txt` } } });
    msgs.push({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'read_big', arguments: { file: `f${t}.txt` } } }); // repeat
  }
  return msgs;
}

function totalChars(lines) {
  return lines.filter(m => m && m.result && m.result.content).reduce((n, m) => n + JSON.stringify(m.result.content).length, 0);
}

(async () => {
  const msgs = makeMessages();
  const direct = await once([server], msgs);
  const report = path.join(root, 'benchmark-report.json');
  try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/, '.md')); } catch {}
  const proxied = await once([cli, '--max-output-chars', '400', '--report', report, '--', process.execPath, server], msgs);
  const directChars = totalChars(direct);
  const proxiedChars = totalChars(proxied);
  const saved = directChars - proxiedChars;
  const pct = directChars ? ((saved / directChars) * 100).toFixed(2) : '0.00';
  const summary = {
    workload: '10 tasks x (big read + identical repeat) against fixture server',
    directToolResultChars: directChars,
    proxiedToolResultChars: proxiedChars,
    savedChars: saved,
    savedPct: Number(pct),
    note: 'Simulated local benchmark. Real-client savings depend on actual MCP server outputs and client behavior.'
  };
  console.log(JSON.stringify(summary, null, 2));
  fs.writeFileSync(path.join(root, 'benchmark-summary.json'), JSON.stringify(summary, null, 2));
})();
