const fs = require('fs');

function stable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
}

function estTokens(chars) { return Math.ceil((Number(chars) || 0) / 4); }
function safeJson(line) { try { return JSON.parse(line); } catch { return null; } }
function now() { return Date.now(); }
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function clampInt(v, def, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

module.exports = { stable, estTokens, safeJson, now, readJson, clampInt };
