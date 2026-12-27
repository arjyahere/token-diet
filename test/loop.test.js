const test = require('node:test');
const assert = require('node:assert/strict');
const { LoopGuard } = require('../src/loop');

test('loop guard blocks after limit', () => {
  const g = new LoopGuard(2);
  assert.deepEqual(g.check('t', { a: 1 }), { blocked: false, count: 1 });
  assert.deepEqual(g.check('t', { a: 1 }), { blocked: false, count: 2 });
  const third = g.check('t', { a: 1 });
  assert.equal(third.blocked, true);
  assert.equal(third.count, 3);
});

test('loop guard key is stable by args', () => {
  const g = new LoopGuard(1);
  assert.equal(g.check('t', { b: 1, a: 2 }).blocked, false);
  assert.equal(g.check('t', { a: 2, b: 1 }).blocked, true); // same args, different order
});
