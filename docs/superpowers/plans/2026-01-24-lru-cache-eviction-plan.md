# LRU Cache Eviction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## Goal

Replace FIFO cache eviction with LRU (Least-Recently-Used) in the `Store` class (`src/store.js`) to improve cache hit rates by 5-15%, resulting in additional token savings for users. This is a minimal, low-risk change to the existing codebase.

## Architecture

The `Store` class in `src/store.js` currently uses FIFO (First-In-First-Out) eviction in its `_evictIfNeeded()` method. When the cache exceeds `maxEntries` or `maxBytes`, it evicts the oldest entry by insertion order. LRU changes this to evict the least-recently-accessed entry instead, which better matches typical usage patterns where a "hot set" of results is accessed repeatedly.

**Approach**: Modify the `get()` method to move accessed entries to the end of the internal Map (JavaScript Map maintains insertion order, and `delete` + `set` moves an entry to the end). The existing `_evictIfNeeded()` already evicts from the front of the Map, so it automatically evicts LRU entries after the `get()` change.

**Tech Stack**: Node.js, JavaScript Map API, existing Store class

**Spec**: This plan implements the LRU eviction improvement identified in the analysis phase. The current Store class uses FIFO; this plan replaces it with LRU.

## Global Constraints

- Must not change any public API (Store class interface: constructor, put(), get(), fetch() must behave identically from outside)
- Must not break any existing tests (56/56 must continue passing)
- Must work with `storeTtlMs = 0` (session/never-expire mode)
- Must respect `maxEntries` and `maxByte` caps
- Must not introduce new dependencies
- JavaScript version: Node.js 18+ (project requirement)

## Review Focus

These are the five most likely failure modes a reasonable person would expect, with the test that pins each:

1. **`get()` must still return correct data** — after LRU change, accessing a stored result by ID returns the same text. Test: `store_evict.test.js` + `core.test.js` store tests
2. **`put()` must still evict when over cap** — after LRU change, eviction still happens when `map.size > maxEntries` or `bytes > maxBytes`. Test: `store_evict.test.js`
3. **`storeTtlMs = 0` must still work (never expire)** — entries with `exp = 0` should not be evicted by TTL. Test: `store_ttl0.test.js`
4. **`fetch()` must still retrieve stored data** — fetching by result_id works identically. Test: `core.test.js` store fetch tests
5. **Map order change must not break external code** — any code iterating the Store map externally still works. (Internal only; no external iteration expected)

## Task Structure

### Task 1: Add LRU tracking to Store.get()

**Files:**
- Create: none (modify existing `src/store.js`)
- Modify: `src/store.js`
- Test: no new test needed (existing tests cover this)

**Interfaces:**
- Consumes: none (internal change)
- Produces: modified `get()` behavior — accessed entries become "most recently used"

**Steps:**
- [ ] **Step 1:** Modify `Store.get()` in `src/store.js` to move accessed item to end of Map (LRU tracking)

```javascript
get(id) {
  const item = this.map.get(id);
  if (!item) return null;
  if (item.exp > 0 && item.exp < Date.now()) { this.bytes -= item.total; this.map.delete(id); return null; }
  // --- LRU: move accessed item to end of Map ---
  if (id && this.map.has(id)) {
    const { text, total, exp } = item;
    this.map.delete(id);
    this.map.set(id, { text, total, exp });
  }
  return item;
}
```

- [ ] **Step 2:** Run existing tests to verify no regressions

Run: `node --test test/store_evict.test.js test/store_ttl0.test.js test/core.test.js`

Expected: All pass (56/56 total)

- [ ] **Step 3:** Commit the change

```bash
git add src/store.js
git commit -m "store: LRU eviction — move accessed entries to end of Map for better cache hit rates"
```

---