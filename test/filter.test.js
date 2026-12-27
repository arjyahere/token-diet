const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

test('deny-tools hides tool from list and blocks call', async () => {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const report = path.join(__dirname, 'tmp-report-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--deny-tools', 'read_big', '--report', report, '--', process.execPath, server], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; const lines = [];
  child.stdout.on('data', d => { out += d.toString(); let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch {} } } });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
  const waitFor = (id) => new Promise(res => { const started = Date.now(); const t = setInterval(() => { const f = lines.find(m => m.id === id); if (f || Date.now() - started > 1500) { clearInterval(t); res(f); } }, 20); });
  send({ jsonrpc:'2.0', id:1, method:'initialize', params:{ protocolVersion:'2024-11-05', capabilities:{}, clientInfo:{name:'t',version:'1'} } });
  await waitFor(1);
  send({ jsonrpc:'2.0', id:2, method:'tools/list', params:{} });
  const list = await waitFor(2);
  send({ jsonrpc:'2.0', id:3, method:'tools/call', params:{ name:'read_big', arguments:{} } });
  const call = await waitFor(3);
  setTimeout(()=>{ try{child.kill()}catch{} },100);
  await new Promise(res=>child.on('close',res));
  try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/,'.md')); } catch {}
  const names = list.result.tools.map(t=>t.name);
  assert.ok(!names.includes('read_big'));
  assert.ok(names.includes('fetch_more'));
  assert.equal(call.result.isError, true);
  assert.match(call.result.content[0].text, /hidden by allow\/deny/);
});
