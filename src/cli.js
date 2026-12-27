#!/usr/bin/env node
const path = require('path');
const fs = require('fs');
const { start } = require('./proxy');
const { readJson, clampInt } = require('./util');

// Profile definitions: LOW = low token savings (preserve output), MEDIUM = balanced, HIGH = high token savings (aggressive truncation)
// Values chosen so: LOW preserves more output, HIGH saves more tokens at cost of more truncation
const profiles = {
  low: {
    maxOutputChars: 8000,     // Less truncation; preserve more output (low token savings)
    cacheTtlMs: 1800000,      // Longer TTL; cache entries persist longer
    loopLimit: 5,             // Allow 5 identical calls before block; more patience
    storeTtlMs: 14400000,     // 4 hours; store results longer; avoid re-fetching
    cacheMode: 'safe',        // Cache read-like tools only; safer for mixed workloads
  },
  medium: {
    maxOutputChars: 4000,     // Current default; good balance
    cacheTtlMs: 600000,       // Current default; 10 min
    loopLimit: 3,             // Current default
    storeTtlMs: 1800000,      // Current default; 30 min
    cacheMode: 'balanced',    // Current default
  },
  high: {
    maxOutputChars: 1000,     // Aggressive truncation; save more tokens
    cacheTtlMs: 120000,       // Short TTL; cache entries expire quickly
    loopLimit: 1,             // Block after just 1 identical uncached call
    storeTtlMs: 600000,       // 10 min; short stored-result TTL
    cacheMode: 'off',         // Conservative caching; only cache when explicit
  },
};

function help() {
  console.log(`token-diet - MCP token firewall proxy

Usage:
  token-diet [options] -- <command> [args...]
  token-diet report <report.json>

Options:
  --max-output-chars <n>   max chars before truncation (default 4000)
  --cache-ttl-ms <n>       dedupe cache TTL ms (default 600000, 0=session)
  --loop-limit <n>         identical-call limit before block (default 3)
  --max-store-entries <n>  max stored full results (default 500)
  --max-store-bytes <n>    max stored bytes (default 20971520)
  --store-ttl-ms <n>       stored full-result TTL ms (default 1800000, 0=session)
  --allow-tools <a,b>    only expose these tools (plus fetch_more)
  --no-allow-tools       allow all tools (clear allow list)
  --deny-tools <a,b>     hide these tools
  --no-deny-tools        do not hide any tools (clear deny list)
  --strip-tool-descriptions  remove tool descriptions from tools/list (schema-diet, opt-in)
  --no-cache               disable dedupe cache
  --cache-mode <mode>      balanced (default), safe (cache read-like only), off
  --report <file>          write JSON report (also writes .md)
  --config <file>          config JSON file
  --profile <name>         preset: low (low savings / preserve output), medium (balanced), high (high savings / aggressive truncation)
  --list-profiles          show available profile definitions
  --verbose                log to stderr (never stdout)
  --version                show version
  --doctor                 basic health check
  --help                   show help
`);
}

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.length === 0) { help(); process.exit(0); }
if (argv.includes('--version')) { console.log(require('../package.json').version); process.exit(0); }
if ((argv.includes('--doctor') || argv[0] === 'doctor')) {
  const checks = [];
  checks.push({ ok: Number(process.versions.node.split('.')[0]) >= 18, msg: `Node ${process.version}` });
  checks.push({ ok: fs.existsSync(path.join(__dirname, 'proxy.js')), msg: 'proxy module present' });
  checks.push({ ok: process.platform === 'win32' || process.platform === 'linux' || process.platform === 'darwin', msg: `platform ${process.platform}` });
  for (const c of checks) console.log(`${c.ok ? 'OK' : 'WARN'} - ${c.msg}`);
  process.exit(checks.every(c => c.ok) ? 0 : 1);
}

if (argv[0] === 'report') {
  const file = argv[1];
  if (!file) { console.error('token-diet report: missing <report.json>'); process.exit(2); }
  const data = readJson(path.resolve(file), null);
  if (!data || !data.summary) { console.error('token-diet report: invalid report file'); process.exit(2); }
  console.log(data.markdown || JSON.stringify(data.summary, null, 2));
  process.exit(0);
}

const sep = argv.indexOf('--');
const flags = sep === -1 ? argv : argv.slice(0, sep);
const cmd = sep === -1 ? [] : argv.slice(sep + 1);
if (cmd.length === 0) { console.error('token-diet: missing server command after --'); process.exit(2); }

function getFlag(name, def) {
  const i = flags.indexOf(name); if (i === -1) return def; const v = flags[i + 1]; return v === undefined ? def : v;
}

// Parse --config first, then apply --profile (profile takes precedence)
const cfgPath = getFlag('--config', null);
let cfg = {};
if (cfgPath) {
  const resolved = path.resolve(cfgPath);
  try { cfg = JSON.parse(fs.readFileSync(resolved, 'utf8')); }
  catch (e) { console.error(`token-diet: cannot read config ${resolved}: ${e.message}`); process.exit(2); }
}

// Apply --profile if set (takes precedence over --config values)
const profileName = getFlag('--profile', null);
if (profileName) {
  const normalized = profileName.toLowerCase();
  if (normalized === 'list') {
    console.log('Available token-diet profiles:');
    console.log('  low      : low token savings — preserve more output (less truncation)');
    console.log('  medium   : balanced — current defaults (4000 chars, 10min TTL, loop 3)');
    console.log('  high     : high token savings — aggressive truncation (1000 chars, 2min TTL, loop 1)');
    console.log('  custom   : specify --flag value pairs for full control');
    process.exit(0);
  }
  if (profiles[normalized]) {
    const p = profiles[normalized];
    // Apply profile values to cfg so getFlag() falls back to them when flag not provided on command line
    // Only override cfg values if the corresponding flag was NOT already provided on the command line
    if (!flags.includes('--max-output-chars')) cfg.maxOutputChars = p.maxOutputChars;
    if (!flags.includes('--cache-ttl-ms')) cfg.cacheTtlMs = p.cacheTtlMs;
    if (!flags.includes('--loop-limit')) cfg.loopLimit = p.loopLimit;
    if (!flags.includes('--max-store-entries')) cfg.maxStoreEntries = p.maxStoreEntries;
    if (!flags.includes('--max-store-bytes')) cfg.maxStoreBytes = p.maxStoreBytes;
    if (!flags.includes('--store-ttl-ms')) cfg.storeTtlMs = p.storeTtlMs;
    if (!flags.includes('--cache-mode')) cfg.cacheMode = p.cacheMode;
  } else {
    console.error(`token-diet: unknown profile "${profileName}". Use --profile list to see available profiles.`);
    process.exit(2);
  }
}
const maxOutputChars = clampInt(getFlag('--max-output-chars', cfg.maxOutputChars), 4000, 256, 2000000);
const cacheTtlMs = clampInt(getFlag('--cache-ttl-ms', cfg.cacheTtlMs), 600000, 0, 86400000);
const loopLimit = clampInt(getFlag('--loop-limit', cfg.loopLimit), 3, 1, 1000);
const maxStoreEntries = clampInt(getFlag('--max-store-entries', cfg.maxStoreEntries), 500, 10, 100000);
const maxStoreBytes = clampInt(getFlag('--max-store-bytes', cfg.maxStoreBytes), 20 * 1024 * 1024, 1024, 512 * 1024 * 1024);
const storeTtlMs = clampInt(getFlag('--store-ttl-ms', cfg.storeTtlMs), 30 * 60 * 1000, 0, 24 * 60 * 60 * 1000);
const reportFile = path.resolve(getFlag('--report', cfg.reportFile || path.resolve(process.cwd(), 'token-diet-report.json')));
const verbose = flags.includes('--verbose') || !!cfg.verbose;
const parseList = (v) => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
let allowTools = parseList(getFlag('--allow-tools', (cfg.allowTools || []).join(',')));
let denyTools = parseList(getFlag('--deny-tools', (cfg.denyTools || []).join(',')));
// --no-allow-tools / --no-deny-tools: when present, clear the list (show all tools / hide none)
if (flags.includes('--no-allow-tools')) allowTools = [];
if (flags.includes('--no-deny-tools')) denyTools = [];
const stripToolDescriptions = flags.includes('--strip-tool-descriptions') || !!cfg.stripToolDescriptions;
const noCache = flags.includes('--no-cache') || !!cfg.noCache;
const cacheMode = String(getFlag('--cache-mode', cfg.cacheMode || (noCache ? 'off' : 'balanced'))).toLowerCase();

start({
  command: cmd[0],
  args: cmd.slice(1),
  maxOutputChars,
  cacheTtlMs,
  loopLimit,
  maxStoreEntries,
  maxStoreBytes,
  storeTtlMs,
  allowTools,
  denyTools,
  stripToolDescriptions,
  noCache,
  cacheMode,
  reportFile,
  verbose,
  serverName: cmd.join(' ')
});