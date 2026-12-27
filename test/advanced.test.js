const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function startProxy(flags = []) {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const report = path.join(__dirname, 'tmp-report-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--max-output-chars', '100', '--report', report, ...flags, '--', process.execPath, server], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; const lines = [];
  child.stdout.on('data', d => { out += d.toString(); let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch { lines.push({ raw: line }); } } } });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
  const sendRaw = (s) => child.stdin.write(s + '\n');
  const waitFor = (id, ms = 1500) => new Promise(res => { const started = Date.now(); const t = setInterval(() => { const f = lines.find(m => m && m.id === id); if (f || Date.now() - started > ms) { clearInterval(t); res(f); } }, 20); });
  const close = async () => { setTimeout(() => { try { child.kill(); } catch {} }, 100); await new Promise(res => child.on('close', res)); try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/, '.md')); } catch {} };
  return { child, lines, send, sendRaw, waitFor, close, report };
}

test('fetch_more paginates full content in chunks', async () => {
  const p = startProxy();
  p.send({ jsonrpc:'2.0', id:1, method:'initialize', params:{ protocolVersion:'2024-11-05', capabilities:{}, clientInfo:{name:'t',version:'1'} } });
  await p.waitFor(1);
  p.send({ jsonrpc:'2.0', id:2, method:'tools/call', params:{ name:'read_big', arguments:{} } });
  const r2 = await p.waitFor(2);
  const m = r2.result.content[0].text.match(/saved=(r_[a-f0-9]+).*total_chars=(\d+)/s);
  assert.ok(m);
  const id = m[1];
  const total = Number(m[2]);
  let offset = 100; let got = '';
  while (offset < total) {
    const reqId = 10 + offset;
    p.send({ jsonrpc:'2.0', id:reqId, method:'tools/call', params:{ name:'fetch_more', arguments:{ result_id:id, offset, limit:100 } } });
    const r = await p.waitFor(reqId);
    const text = r.result.content[0].text;
    const chunk = text.split('\n\n[token-diet] result_id=')[0];
    got += chunk;
    const hasMore = /has_more=(true|false)/.exec(text)[1] === 'true';
    offset += 100;
    if (!hasMore) break;
  }
  await p.close();
  assert.equal(got.length, total - 100);
  assert.equal(got, 'X'.repeat(total - 100));
});

test('non-json line does not break proxy', async () => {
  const p = startProxy();
  p.send({ jsonrpc:'2.0', id:1, method:'initialize', params:{ protocolVersion:'2024-11-05', capabilities:{}, clientInfo:{name:'t',version:'1'} } });
  await p.waitFor(1);
  p.sendRaw('NOT JSON');
  // proxy should stay alive and handle next valid request
  p.send({ jsonrpc:'2.0', id:2, method:'tools/list', params:{} });
  const r2 = await p.waitFor(2);
  await p.close();
  assert.ok(r2.result.tools.some(t => t.name === 'fetch_more'));
});

test('report file contains biggestResponse and summary fields', async () => {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const report = path.join(__dirname, 'tmp-report-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--max-output-chars', '100', '--report', report, '--', process.execPath, server], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; const lines = [];
  child.stdout.on('data', d => { out += d.toString(); let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch {} } } });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
  const waitFor = (id) => new Promise(res => { const started = Date.now(); const t = setInterval(() => { const f = lines.find(m => m && m.id === id); if (f || Date.now() - started > 1500) { clearInterval(t); res(f); } }, 20); });
  send({ jsonrpc:'2.0', id:1, method:'initialize', params:{ protocolVersion:'2024-11-05', capabilities:{}, clientInfo:{name:'t',version:'1'} } });
  await waitFor(1);
  send({ jsonrpc:'2.0', id:2, method:'tools/call', params:{ name:'read_big', arguments:{} } });
  await waitFor(2);
  // close stdin so proxy/child exit cleanly
  child.stdin.end();
  await new Promise(res => child.on('close', res));
  const data = JSON.parse(fs.readFileSync(report, 'utf8'));
  try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/, '.md')); } catch {}
  assert.equal(data.summary.calls, 1);
  assert.equal(data.summary.biggestResponse.name, 'read_big');
  assert.equal(data.summary.biggestResponse.inChars, 5000);
  assert.ok(data.summary.savedPct > 80);
});

test('allow-tools + strip-tool-descriptions combine', async () => {
  const p = startProxy(['--allow-tools', 'read_big', '--strip-tool-descriptions']);
  p.send({ jsonrpc:'2.0', id:1, method:'initialize', params:{ protocolVersion:'2024-11-05', capabilities:{}, clientInfo:{name:'t',version:'1'} } });
  await p.waitFor(1);
  p.send({ jsonrpc:'2.0', id:2, method:'tools/list', params:{} });
  const list = await p.waitFor(2);
  await p.close();
  const names = list.result.tools.map(t => t.name).sort();
  assert.deepEqual(names, ['fetch_more', 'read_big']);
  const rb = list.result.tools.find(t => t.name === 'read_big');
  assert.equal(rb.description, '');
});
