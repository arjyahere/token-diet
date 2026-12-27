const { randomUUID } = require('crypto');

class Store {
  constructor(opts = {}) {
    this.map = new Map();
    this.maxEntries = opts.maxEntries || 500;
    this.maxBytes = opts.maxBytes || 20 * 1024 * 1024;
    this.ttlMs = opts.ttlMs ?? 30 * 60 * 1000; // 30 min default; 0 = session (never expire)
    this.bytes = 0;
  }
  _evictIfNeeded() {
    const now = Date.now();
    for (const [k, v] of this.map) {
      if (v.exp > 0 && v.exp < now) { this.bytes -= v.total; this.map.delete(k); }
    }
    while ((this.map.size > this.maxEntries || this.bytes > this.maxBytes) && this.map.size > 0) {
      const oldest = this.map.keys().next().value;
      const item = this.map.get(oldest);
      this.bytes -= item ? item.total : 0;
      this.map.delete(oldest);
    }
  }
  put(text) {
    const s = String(text || '');
    const id = 'r_' + randomUUID().replace(/-/g, '').slice(0, 12);
    const exp = this.ttlMs > 0 ? Date.now() + this.ttlMs : 0;
    this.map.set(id, { text: s, total: s.length, exp });
    this.bytes += s.length;
    this._evictIfNeeded();
    // If the entry was evicted because it alone exceeded maxBytes, preserve it
    if (!this.map.has(id)) {
      this.map.set(id, { text: s, total: s.length, exp });
      this.bytes += s.length; // the eviction subtracted it; add back
    }
    return id;
  }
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
  fetch(id, offset = 0, limit = 4000) {
    const item = this.get(id);
    if (!item) return { error: `unknown or expired result_id: ${id}` };
    const start = Math.max(0, Number(offset) || 0);
    const lim = Math.max(1, Math.min(Number(limit) || 4000, 20000));
    const chunk = item.text.slice(start, start + lim);
    return { result_id: id, total_chars: item.total, offset: start, limit: lim, has_more: start + lim < item.total, text: chunk };
  }
}
module.exports = { Store };
