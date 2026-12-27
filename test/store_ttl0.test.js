const test = require('node:test');
const assert = require('node:assert/strict');
const { Store } = require('../src/store');

test('store TTL 0 is stored as 0 (session, never expire)', () => {
  // Before fix: 0 || default → 1800000
  // After fix:  ?? → 0
  const s = new Store({ ttlMs: 0 });
  assert.strictEqual(s.ttlMs, 0, 'TTL 0 should be stored as 0, not default 30min');
});

test('store no TTL arg defaults to 30min', () => {
  const s = new Store({});
  assert.strictEqual(s.ttlMs, 30 * 60 * 1000, 'no TTL arg should default to 30min');
});

test('store get with TTL 0 does not expire entry', () => {
  const s = new Store({ ttlMs: 0 });
  const id = s.put('session data');
  const v = s.get(id);
  assert.ok(v, 'entry should be found');
  // exp is 0, so the expired check `v.exp > 0 && v.exp < Date.now()` is false
  assert.strictEqual(v.exp, 0, 'exp should be 0 when TTL is 0');
});
