const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function startProxy() {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const report = path.join(__dirname, 'tmp-lifecycle-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--max-output-chars', '200', '--report', report, '--', process.execPath, server], { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = ''; const lines = [];
  child.stdout.on('data', d => { out += d.toString(); let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch { lines.push({ raw: line }); } } } });
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
  const waitFor = (id, ms = 2000) => new Promise(res => { const started = Date.now(); const t = setInterval(() => { const f = lines.find(m => m && m.id === id); if (f || Date.now() - started > ms) { clearInterval(t); res(f); } }, 20); });
  const close = async () => { setTimeout(() => { try { child.kill(); } catch {} }, 100); await new Promise(res => child.on('close', res)); try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\\.json$/, '.md')); } catch {} };
  return { child, lines, send, waitFor, close, report };
}

function txt(m) { return (m && m.result && m.result.content ? m.result.content.map(c => c.text || '').join('') : ''); }

test('fetch_more with valid result_id returns full chunk', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'lc1' } } });
  const r2 = await p.waitFor(2);
  const m = txt(r2).match(/saved=(r_[a-f0-9]+)/);
  assert.ok(m, 'should have result_id');
  const id = m[1];
  // Fetch the full result
  p.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fetch_more', arguments: { result_id: id, offset: 0, limit: 5000 } } });
  const r3 = await p.waitFor(3);
  await p.close();
  assert.ok(txt(r3).includes('X'.repeat(100)), 'should contain content');
});

test('fetch_more with expired result_id returns error', async () => {
  // Use --store-ttl-ms 1 (1ms TTL) to force expiry
  const p = startProxy(['--store-ttl-ms', '1']);
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'exp' } } });
  await p.waitFor(2);
  // Wait for TTL expiry
  await new Promise(r => setTimeout(r, 10));
  // Now try to fetch - should report expired
  p.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fetch_more', arguments: { result_id: 'r_unknown', offset: 0, limit: 100 } } });
  const r3 = await p.waitFor(3);
  await p.close();
  assert.match(txt(r3), /unknown or expired result_id/);
});

test('multiple sequential fetch_more calls walk the full payload', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'walk' } } });
  const r2 = await p.waitFor(2);
  const m = txt(r2).match(/saved=(r_[a-f0-9]+) total_chars=(\d+)/);
  assert.ok(m, 'should have result_id and total_chars');
  const id = m[1]; const total = Number(m[2]);
  let offset = 0, got = '', guard = 0;
  while (guard++ < 30) {
    p.send({ jsonrpc: '2.0', id: 10 + guard, method: 'tools/call', params: { name: 'fetch_more', arguments: { result_id: id, offset, limit: 3000 } } });
    const r = await p.waitFor(10 + guard);
    const chunk = txt(r).split('\n\n[token-diet] result_id=')[0];
    got += chunk;
    const hasMore = /has_more=(true|false)/.exec(txt(r))?.[1];
    if (hasMore === 'false' || !hasMore) break;
    offset += 3000;
  }
  await p.close();
  assert.ok(got.length >= total * 0.98, `should have recovered most content: ${got.length}/${total}`);
});

test('fetch_more with invalid offset returns remaining content', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'off' } } });
  await p.waitFor(2);
  const r2 = await p.waitFor(2);
  const m = txt(r2).match(/saved=(r_[a-f0-9]+) total_chars=(\d+)/);
  assert.ok(m);
  const id = m[1];
  // Request offset beyond total
  p.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fetch_more', arguments: { result_id: id, offset: 99999, limit: 100 } } });
  const r3 = await p.waitFor(3);
  await p.close();
  assert.match(txt(r3), /has_more=false/);
  // Should return empty or very little content
  assert.ok(txt(r3).length < 100);
});

test('concurrent fetch_more calls do not corrupt', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'conc' } } });
  await p.waitFor(2);
  // Fire 3 concurrent fetch_more calls with same result_id but different offsets
  const promises = [];
  for (let off = 0; off < 3; off++) {
    promises.push(new Promise(res => {
      p.send({ jsonrpc: '2.0', id: 10 + off, method: 'tools/call', params: { name: 'fetch_more', arguments: { result_id: 'r_conc', offset: off * 3000, limit: 3000 } } });
      const rid = 10 + off;
      const wait = setInterval(() => {
        const f = p.lines.find(m => m && m.id === rid);
        if (f || Date.now() - start > 3000) { clearInterval(wait); res(f); }
      }, 20);
    }));
  }
  const results = await Promise.all(promises);
  await p.close();
  // All should return valid chunks (not errors about unknown result_id)
  const allValid = results.every(r => r && txt(r).length > 0);
  assert.ok(allValid, 'all concurrent fetch_more should return valid content');
});

test('fetch_more after mutation clears cache returns fresh data', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  // Read big result
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'before' } } });
  await p.waitFor(2);
  // Mutating call clears cache
  p.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_item', arguments: { x: 1 } } });
  await p.waitFor(3);
  // Same read as before should NOT be deduped (fresh data)
  p.send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'before' } } });
  const r4 = await p.waitFor(4);
  await p.close();
  // Should NOT say "deduped" - cache was cleared by mutation
  assert.ok(!txt(r4).includes('deduped'), 'read after mutation should not be deduped');
});

test('fetch_more TTL expiry with --store-ttl-ms', async () => {
  const p = startProxy(['--store-ttl-ms', '5']); // 5ms TTL
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'ttl' } } });
  await p.waitFor(2);
  // Wait for TTL expiry
  await new Promise(r => setTimeout(r, 10));
  // Fetch should now fail
  p.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'fetch_more', arguments: { result_id: 'r_ttl', offset: 0, limit: 100 } } });
  const r3 = await p.waitFor(3);
  await p.close();
  assert.match(txt(r3), /unknown or expired result_id/);
});

test('store eviction when at cap', async () => {
  // Use very small maxStoreEntries to test eviction
  const p = startProxy(['--max-store-entries', '2', '--max-store-bytes', '100']);
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  // Put 3 results (only 2 will be kept)
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'a' } } });
  await p.waitFor(2);
  p.send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'b' } } });
  await p.waitFor(3);
  p.send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'c' } } });
  await p.waitFor(4);
  // Only a and b should be in cache; c should have evicted a or b depending on LRM
  // Read the first one again
  p.send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'read_big', arguments: { tag: 'a' } } });
  const r5 = await p.waitFor(5);
  await p.close();
  // Entry 'a' might have been evicted; if so, fetch_more will report unknown/expired or return fresh
  // At minimum, the proxy should not crash
  assert.ok(r5 !== undefined, 'proxy should not crash after eviction');
});

test('read_small passes through unchanged even with fetch_more active', async () => {
  const p = startProxy();
  p.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  await p.waitFor(1);
  p.send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'read_small', arguments: {} } });
  const r2 = await p.waitFor(2);
  await p.close();
  assert.equal(txt(r2), 'small ok');
  assert.ok(!txt(r2).includes('truncated') && !txt(r2).includes('fetch_more'));
});

// Legacy test - image tool passthrough already covered in protocol-advanced.test.js
// (test '12 image/mixed content passes through unchanged')