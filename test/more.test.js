const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

test('fetch_more returns remaining chunk through proxy', async () => {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const report = path.join(__dirname, 'tmp-report-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--max-output-chars', '200', '--report', report, '--', process.execPath, server], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; const lines = [];
  child.stdout.on('data', d => { out += d.toString(); let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch {} } } });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
  const waitFor = (id) => new Promise(res => { const started = Date.now(); const t = setInterval(() => { const f = lines.find(m => m.id === id); if (f || Date.now() - started > 1500) { clearInterval(t); res(f); } }, 20); });

  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await waitFor(1);
  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: {} } });
  const r2 = await waitFor(2);
  const mm = r2.result.content[0].text.match(/saved=(r_[a-f0-9]+)/);
  assert.ok(mm);
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fetch_more', arguments: { result_id: mm[1], offset: 200, limit: 100 } } });
  const r3 = await waitFor(3);
  setTimeout(() => { try { child.kill(); } catch {} }, 100);
  await new Promise(res => child.on('close', res));
  try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/, '.md')); } catch {}

  assert.match(r3.result.content[0].text, new RegExp(`result_id=${mm[1]}`));
  assert.match(r3.result.content[0].text, /has_more=true/);
  assert.match(r3.result.content[0].text, /X{100}/);
});

test('bad config path exits with error', async () => {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const child = spawn(process.execPath, [proxy, '--config', 'nope.json', '--', process.execPath, server], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = ''; child.stderr.on('data', d => err += d.toString());
  const code = await new Promise(res => child.on('close', res));
  assert.equal(code, 2);
  assert.match(err, /cannot read config/);
});
