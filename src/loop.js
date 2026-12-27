const { stable } = require('./util');

class LoopGuard {
  constructor(limit) { this.limit = limit; this.seen = new Map(); }
  key(name, args) { return name + '|' + stable(args || {}); }
  check(name, args) {
    const k = this.key(name, args);
    const n = (this.seen.get(k) || 0) + 1;
    this.seen.set(k, n);
    if (n > this.limit) return { blocked: true, count: n, key: k };
    return { blocked: false, count: n };
  }
}
module.exports = { LoopGuard };
