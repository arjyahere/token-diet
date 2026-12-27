const { stable, now } = require('./util');

class Cache {
  constructor(ttlMs) { this.ttlMs = ttlMs; this.map = new Map(); this.hits = 0; }
  key(server, name, args) { return server + '|' + name + '|' + stable(args || {}); }
  get(server, name, args) {
    const k = this.key(server, name, args);
    const v = this.map.get(k);
    if (!v) return null;
    if (v.exp > 0 && v.exp < now()) { this.map.delete(k); return null; }
    this.hits++;
    return v.value;
  }
  set(server, name, args, value) {
    const k = this.key(server, name, args);
    this.map.set(k, { value, exp: this.ttlMs > 0 ? now() + this.ttlMs : 0 });
  }
  clear() { this.map.clear(); }
}
module.exports = { Cache };
