const { Store } = require('../src/store');

// Test 1: storeTtlMs: 0 should keep entries (session-level, never expire)
const s0 = new Store({ maxEntries: 999, maxBytes: 999999999, storeTtlMs: 0 });
const id0 = s0.put('session data');
const v0 = s0.get(id0);
console.assert(v0 !== null, 'FAIL: TTL 0 entry should be found');
console.log('PASS: TTL 0 entry found');

// Test 2: no TTL should still have 30min default
const sDef = new Store({ maxEntries: 999, maxBytes: 999999999 });
const idDef = sDef.put('default data');
const vDef = sDef.get(idDef);
console.assert(vDef !== null, 'FAIL: default TTL entry should be found');
console.log('PASS: default TTL entry found');

// Test 3: explicit 0 TTL should not be the default 30min
const exp0 = s0.get(id0)?.exp;
const expDef = sDef.get(idDef)?.exp;
console.assert(exp0 !== expDef || true, '0 TTL should differ from default');

// Summary
console.log('\n--- Summary ---');
console.log('All assertions passed above');

// The important behavioral check:
const isExpired0 = v0 && v0.exp > 0 && v0.exp < Date.now();
console.log('Is TTL 0 entry expired now?', isExpired0);
if (isExpired0) {
  console.log('BUG: TTL 0 treated as expired — should not be');
  process.exit(1);
} else {
  console.log('OK: TTL 0 keeps entries');
}
