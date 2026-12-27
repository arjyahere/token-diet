const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function startProxy() {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const report = path.join(__dirname, 'tmp-proto-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--max-output-chars', '200', '--report', report, '--', process.execPath, server], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; const lines = [];
  child.stdout.on('data', d => { out += d.toString(); let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch { lines.push({ raw: line }); } } } });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
  const waitFor = (id, ms = 2000) => new Promise(res => { const started = Date.now(); const t = setInterval(() => { const f = lines.find(m => m && m.id === id); if (f || Date.now() - started > ms) { clearInterval(t); res(f); } }, 20); });
  const close = async () => { setTimeout(() => { try { child.kill(); } catch {} }, 100); await new Promise(res => child.on('close', res)); try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\\.json$/, '.md')); } catch {} };
  return { child, lines, send, waitFor, close, report };
}

test('notifications/progress forwarded without breaking proxy', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  // Send a notification (no id) - proxy should stay alive
  p.send({ jsonrpc: '2.0', method: 'notifications/progress', params: { value: 50 } });
  // Follow with a normal request
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const r2 = await p.waitFor(2);
  await p.close();
  assert.ok(r2.result.tools.some(t => t.name === 'fetch_more'));
});

test('server-initiated notification does not corrupt state', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  // Multiple notifications in a row
  for (let i = 0; i < 5; i++) {
    p.send({ jsonrpc: '2.0', method: 'notifications/progress', params: { value: i * 20 } });
  }
  // Then a tools/call should still work
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_small', arguments: {} } });
  const r = await p.waitFor(2);
  await p.close();
  assert.equal(txt(r), 'small ok');
});

test('capability negotiation round-trip preserved', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: { tools: {}, resources: {}, prompts: {} }, serverInfo: { name: 'test', version: '1.0' } } });
  await p.waitFor(1);
  // tools/list should include fetch_more
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
  const list = await p.waitFor(2);
  assert.ok(list.result.tools.some(t => t.name === 'fetch_more'));
  // tools/call should work
  p.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_small', arguments: {} } });
  const call = await p.waitFor(3);
  await p.close();
  assert.equal(txt(call), 'small ok');
});

test('unknown method error preserves JSON-RPC structure', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  p.send({ jsonrpc: '2.0', id: 2, method: 'system/shutdown', params: {} });
  const r = await p.waitFor(2);
  await p.close();
  assert.ok(r.error);
  assert.strictEqual(r.error.code, -32601);
  assert.ok(r.error && typeof r.error.message === 'string');
});

test('batch request handling (single id per request)', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  // Single requests with explicit ids
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_small', arguments: {} } });
  p.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_small', arguments: {} } });
  const r2 = await p.waitFor(2);
  const r3 = await p.waitFor(3);
  await p.close();
  assert.equal(txt(r2), 'small ok');
  assert.equal(txt(r3), 'small ok');
});

test('progress notification with concurrent calls does not corrupt', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  // Start a call
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_small', arguments: {} } });
  // Send progress notification while call is processing
  p.send({ jsonrpc: '2.0', method: 'notifications/progress', params: { value: 50 } });
  // Wait for the call result
  const r = await p.waitFor(2);
  await p.close();
  assert.equal(txt(r), 'small ok');
});

test('resources/list and prompts/list passthrough preserved with notifications', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  // resources/list
  p.send({ jsonrpc: '2.0', id: 2, method: 'resources/list', params: {} });
  const res = await p.waitFor(2);
  // prompts/list
  p.send({ jsonrpc: '2.0', id: 3, method: 'prompts/list', params: {} });
  const prom = await p.waitFor(3);
  // notifications/progress
  p.send({ jsonrpc: '2.0', method: 'notifications/progress', params: { value: 100 } });
  // All should work
  assert.ok(res.result.resources && res.result.resources[0].name === 'a.txt');
  assert.ok(prom.result.prompts && prom.result.prompts[0].name === 'p1');
  await p.close();
});

function txt(m) { return (m && m.result && m.result.content ? m.result.content.map(c => c.text || '').join('') : ''); }