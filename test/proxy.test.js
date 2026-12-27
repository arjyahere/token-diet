const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

function runProxy(messages) {
  return new Promise((resolve, reject) => {
    const proxy = path.join(__dirname, '..', 'src', 'cli.js');
    const server = path.join(__dirname, 'fixtures', 'big-server.js');
    const child = spawn(process.execPath, [proxy, '--max-output-chars', '200', '--report', path.join(__dirname, 'tmp-report.json'), '--', process.execPath, server], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const lines = [];
    child.stdout.on('data', d => {
      out += d.toString();
      let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch {} } }
    });
    child.on('error', reject);
    let i = 0;
    const sendNext = () => {
      if (i >= messages.length) { setTimeout(() => { try { child.kill(); } catch {} }, 300); return; }
      const msg = messages[i++]; child.stdin.write(JSON.stringify(msg) + '\n');
      if (msg.id !== undefined) { const started = Date.now(); const wait = setInterval(() => { if (lines.find(m => m.id === msg.id) || Date.now() - started > 1500) { clearInterval(wait); setTimeout(sendNext, 20); } }, 20); }
      else setTimeout(sendNext, 20);
    };
    child.on('close', () => resolve(lines));
    sendNext();
  });
}

test('proxy slims big tool output and serves fetch_more', async () => {
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_big', arguments: {} } },
  ];
  const lines = await runProxy(msgs);
  const init = lines.find(m => m.id === 1);
  const list = lines.find(m => m.id === 2);
  const call = lines.find(m => m.id === 3);
  assert.equal(init.result.serverInfo.name, 'big');
  assert.ok(list.result.tools.some(t => t.name === 'fetch_more'));
  const text = call.result.content[0].text;
  assert.match(text, /token-diet/);
  assert.match(text, /truncated output/);
  assert.ok(text.length < 600); // much smaller than 5000 chars
});
