const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function runProxy(messages, flags = []) {
  return new Promise((resolve, reject) => {
    const proxy = path.join(__dirname, '..', 'src', 'cli.js');
    const server = path.join(__dirname, 'fixtures', 'big-server.js');
    const report = path.join(__dirname, 'tmp-report-' + Math.random().toString(36).slice(2) + '.json');
    const args = [proxy, '--max-output-chars', '200', '--loop-limit', '5', '--report', report, ...flags, '--', process.execPath, server];
    const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const lines = [];
    child.stdout.on('data', d => {
      out += d.toString();
      let idx;
      while ((idx = out.indexOf('\n')) >= 0) {
        const line = out.slice(0, idx).trim(); out = out.slice(idx + 1);
        if (line) { try { lines.push(JSON.parse(line)); } catch {} }
      }
    });
    child.on('error', reject);
    let i = 0;
    const sendNext = () => {
      if (i >= messages.length) { setTimeout(() => { try { child.kill(); } catch {} }, 300); return; }
      const msg = messages[i++];
      child.stdin.write(JSON.stringify(msg) + '\n');
      if (msg.id !== undefined) {
        const started = Date.now();
        const wait = setInterval(() => {
          if (lines.find(m => m.id === msg.id) || Date.now() - started > 1000) { clearInterval(wait); setTimeout(sendNext, 20); }
        }, 20);
      } else { setTimeout(sendNext, 20); }
    };
    child.on('close', () => { try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/, '.md')); } catch {} resolve(lines); });
    sendNext();
  });
}

test('isError tool result is not cached', async () => {
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'fail_big', arguments: { x: 1 } } },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fail_big', arguments: { x: 1 } } },
  ];
  const lines = await runProxy(msgs);
  const a = lines.find(m => m.id === 2);
  const b = lines.find(m => m.id === 3);
  assert.equal(a.result.isError, true);
  assert.equal(b.result.isError, true);
  // must not be served from cache
  const bText = b.result.content.map(c => c.text).join('');
  assert.doesNotMatch(bText, /deduped/);
});
