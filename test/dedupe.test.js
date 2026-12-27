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
    const args = [proxy, '--max-output-chars', '200', '--loop-limit', '2', '--report', report, ...flags, '--', process.execPath, server];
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
      // wait for response for requests with id, then send next
      if (msg.id !== undefined) {
        const started = Date.now();
        const wait = setInterval(() => {
          if (lines.find(m => m.id === msg.id) || Date.now() - started > 1000) { clearInterval(wait); setTimeout(sendNext, 20); }
        }, 20);
      } else {
        setTimeout(sendNext, 20);
      }
    };
    child.on('close', () => {
      try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/, '.md')); } catch {}
      resolve(lines);
    });
    sendNext();
  });
}

test('dedupe serves cached result before loop block', async () => {
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { x: 1 } } },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_big', arguments: { x: 1 } } },
    { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_big', arguments: { x: 1 } } },
  ];
  const lines = await runProxy(msgs);
  const a = lines.find(m => m.id === 2);
  const b = lines.find(m => m.id === 3);
  const c = lines.find(m => m.id === 4);
  assert.ok(a.result.content[0].text.includes('truncated output'));
  assert.ok(b.result.content[0].text.includes('deduped'));
  assert.ok(c.result.content[0].text.includes('deduped'));
  assert.equal(c.result.isError, undefined);
});
