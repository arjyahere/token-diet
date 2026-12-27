const test = require('node:test');
const assert = require('node:assert/strict');
const { Store } = require('../src/store');
const { slimResult, detectType } = require('../src/slim');
const { Report } = require('../src/report');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

test('store fetch returns chunk and has_more', () => {
  const s = new Store();
  const id = s.put('hello world');
  const a = s.fetch(id, 0, 5);
  assert.equal(a.text, 'hello');
  assert.equal(a.has_more, true);
  const b = s.fetch(id, 5, 100);
  assert.equal(b.text, ' world');
  assert.equal(b.has_more, false);
});

test('store evicts when over cap', () => {
  const s = new Store({ maxEntries: 1, maxBytes: 1024 });
  const a = s.put('first');
  const b = s.put('second');
  assert.equal(s.get(a), null);
  assert.ok(s.get(b));
});

test('slimResult passes through small and non-text', () => {
  const store = new Store();
  const small = { content: [{ type: 'text', text: 'hi' }] };
  const r1 = slimResult(small, store, 100);
  assert.equal(r1.slimmed, false);
  assert.equal(r1.result, small);

  const mixed = { content: [{ type: 'image', data: 'abc' }, { type: 'text', text: 'x'.repeat(500) }] };
  const r2 = slimResult(mixed, store, 10);
  assert.equal(r2.slimmed, false);
});

test('slimResult truncates large text and stores full', () => {
  const store = new Store();
  const big = { content: [{ type: 'text', text: 'A'.repeat(500) }] };
  const r = slimResult(big, store, 100);
  assert.equal(r.slimmed, true);
  assert.ok(r.savedChars > 0);
  assert.match(r.result.content[0].text, /fetch_more/);
  const full = store.get(r.resultId);
  assert.equal(full.total, 500);
});

test('detectType: prose/markdown with commas is text, wide tables are csv', () => {
  const md = [
    '# token-diet',
    'Local MCP proxy that cuts token waste, reduces cost, and speeds up sessions, with a full report.',
    '- **Report:** writes JSON + Markdown report (chars in/out, est. tokens saved, top wasters, dedupe/loop counts).',
    'Plain line without many commas here.',
    'Another ordinary line with just one comma.',
  ].join('\n');
  assert.equal(detectType(md), 'text');
  assert.equal(detectType('name,age,city\nalice,30,paris\nbob,25,rome\n'), 'csv');
});

test('report summary computes savings', () => {
  const rep = new Report();
  rep.record({ name: 'read', inChars: 1000, outChars: 200, savedChars: 800 });
  rep.record({ name: 'read', inChars: 1000, outChars: 100, savedChars: 900, deduped: true });
  const s = rep.summary();
  assert.equal(s.calls, 2);
  assert.equal(s.deduped, 1);
  assert.equal(s.charsSaved, 1700);
  assert.equal(s.savedPct, 85);
});

test('report command prints markdown', async () => {
  const tmp = path.join(__dirname, 'tmp-report-cmd.json');
  fs.writeFileSync(tmp, JSON.stringify({ summary: { calls: 1 }, markdown: '# token-diet report\nok' }));
  const cli = path.join(__dirname, '..', 'src', 'cli.js');
  const out = await new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, 'report', tmp], { stdio: ['ignore', 'pipe', 'pipe'] });
    let s = ''; child.stdout.on('data', d => s += d.toString());
    child.on('close', () => resolve(s));
  });
  assert.match(out, /token-diet report/);
  fs.unlinkSync(tmp);
});
