const { Store } = require('../src/store');

// Test: large result exceeds maxBytes, should still be retrievable within session
const s = new Store({ maxEntries: 999, maxBytes: 100, storeTtlMs: 0 }); // very small bytes cap
const bigText = 'A'.repeat(500); // 500 bytes > maxBytes 100
const id = s.put(bigText);
console.log('put returned id:', id);
const v = s.get(id);
console.log('get found:', !!v);
if (v) {
  console.log('text length:', v.text?.length, 'total:', v.total);
  console.log('fetch_more would work only if entry not evicted');
}
// The bug: if the entry is evicted immediately, fetch_more returns "unknown or expired"
