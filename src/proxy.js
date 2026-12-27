const { spawn } = require('child_process');
const readline = require('readline');
const fs = require('fs');
const { safeJson, clampInt } = require('./util');
const { Store } = require('./store');
const { Cache } = require('./cache');
const { LoopGuard } = require('./loop');
const { Report } = require('./report');
const { slimResult } = require('./slim');

const FETCH_MORE = {
  name: 'fetch_more',
  description: 'Fetch more of a truncated token-diet result by result_id.',
  inputSchema: { type: 'object', properties: { result_id: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } }, required: ['result_id'] }
};

function write(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }

function start(opts) {
  const command = opts.command;
  const args = opts.args || [];
  const maxOutputChars = clampInt(opts.maxOutputChars, 4000, 256, 2000000);
  const cacheTtlMs = clampInt(opts.cacheTtlMs, 600000, 0, 86400000);
  const loopLimit = clampInt(opts.loopLimit, 3, 1, 1000);
  const reportFile = opts.reportFile;
  const verbose = !!opts.verbose;
  const serverName = opts.serverName || command;
  const maxStoreEntries = clampInt(opts.maxStoreEntries, 500, 10, 100000);
  const maxStoreBytes = clampInt(opts.maxStoreBytes, 20 * 1024 * 1024, 1024, 512 * 1024 * 1024);
  const storeTtlMs = clampInt(opts.storeTtlMs, 30 * 60 * 1000, 0, 24 * 60 * 60 * 1000);
  const allowTools = Array.isArray(opts.allowTools) ? opts.allowTools.filter(Boolean) : [];
  const denyTools = new Set(Array.isArray(opts.denyTools) ? opts.denyTools.filter(Boolean) : []);
  const allowSet = new Set(allowTools);
  const stripToolDescriptions = !!opts.stripToolDescriptions;
  const noCache = !!opts.noCache;
  const cacheMode = String(opts.cacheMode || (noCache ? 'off' : 'balanced')).toLowerCase();
  const MUTATING_RE = /(^|_)(create|add|delete|remove|update|set|put|write|edit|move|rename|send|post|execute|run|install|apply|patch|drop|clear|reset|commit|push)(_|$)/i;
  const READ_RE = /(^|_)(read|get|list|search|open|fetch|query|describe|show|inspect|find|lookup)(_|$)/i;
  const isMutatingTool = (name) => MUTATING_RE.test(String(name || ''));
  const isReadLikeTool = (name) => READ_RE.test(String(name || ''));
  const cacheEnabled = (name) => {
    if (cacheMode === 'off' || noCache) return false;
    if (isMutatingTool(name)) return false;
    if (cacheMode === 'safe') return isReadLikeTool(name);
    return true; // balanced
  };
  const toolAllowed = (name) => {
    if (name === 'fetch_more') return true;
    if (denyTools.has(name)) return false;
    if (allowSet.size > 0 && !allowSet.has(name)) return false;
    return true;
  };

  const winShims = new Set(['npx', 'npm', 'pnpm', 'yarn', 'bun', 'bunx', 'pnpx', 'npx.cmd', 'npm.cmd', 'pnpm.cmd', 'yarn.cmd', 'bun.cmd']);
  const useShell = process.platform === 'win32' && winShims.has(String(command).toLowerCase());
  const quoteWin = (s) => {
    const v = String(s);
    if (!/[\s"&()<>^|]/.test(v)) return v;
    const escaped = v.replace(/"/g, '""');
    return '"' + escaped + '"';
  };
  const child = useShell
    ? spawn([command, ...args].map(quoteWin).join(' '), { stdio: ['pipe', 'pipe', 'inherit'], shell: true })
    : spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'], shell: false });
  child.on('error', (e) => { process.stderr.write(`[token-diet] failed to start server "${command}": ${e.message}\n`); process.exit(1); });
  child.stdin.on('error', () => {});
  process.stdout.on('error', () => { try { child.kill(); } catch {} process.exit(0); });
  const store = new Store({ maxEntries: maxStoreEntries, maxBytes: maxStoreBytes, ttlMs: storeTtlMs });
  const cache = new Cache(cacheTtlMs);
  const loop = new LoopGuard(loopLimit);
  const report = new Report();
  const pending = new Map();

  const log = (msg) => { if (verbose) process.stderr.write(`[token-diet] ${msg}\n`); };

  const out = readline.createInterface({ input: child.stdout });
  out.on('line', line => {
    const msg = safeJson(line);
    if (!msg) { process.stdout.write(line + '\n'); return; }

    if (msg.id !== undefined && msg.result && Array.isArray(msg.result.tools)) {
      let tools = msg.result.tools.filter(t => t && toolAllowed(t.name));
      if (stripToolDescriptions) {
        tools = tools.map(t => {
          if (!t || t.name === 'fetch_more') return t;
          const copy = { ...t };
          if (typeof copy.description === 'string') copy.description = '';
          return copy;
        });
      }
      const has = tools.some(t => t.name === 'fetch_more');
      if (!has) tools = [FETCH_MORE, ...tools];
      msg.result.tools = tools;
      write(msg); return;
    }

    if (msg.id !== undefined && pending.has(msg.id) && msg.result && msg.result.content) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      const { result, inChars, outChars, savedChars } = slimResult(msg.result, store, maxOutputChars);
      report.record({ name: p.name, inChars, outChars, savedChars });
      if (!result.isError && cacheEnabled(p.name)) {
        cache.set(serverName, p.name, p.args, { content: result.content, originalInChars: inChars, outChars, isError: false });
      } else if (!result.isError && isMutatingTool(p.name)) {
        cache.clear();
      }
      msg.result = result;
      write(msg); return;
    }

    if (msg.id !== undefined && pending.has(msg.id) && msg.error) {
      const p = pending.get(msg.id); pending.delete(msg.id);
      report.record({ name: p.name, inChars: 0, outChars: JSON.stringify(msg.error).length, savedChars: 0 });
      write(msg); return;
    }

    write(msg);
  });

  const inp = readline.createInterface({ input: process.stdin });
  inp.on('close', () => { try { child.stdin.end(); } catch {} });
  inp.on('line', line => {
    const msg = safeJson(line);
    if (!msg) { child.stdin.write(line + '\n'); return; }

    if (msg.method === 'tools/call' && msg.params) {
      const name = msg.params.name;
      const targs = msg.params.arguments || {};

      if (name !== 'fetch_more' && !toolAllowed(name)) {
        write({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `token-diet: tool "${name}" is hidden by allow/deny filter.` }], isError: true } });
        return;
      }

      if (isMutatingTool(name)) cache.clear();

      if (name === 'fetch_more') {
        const data = store.fetch(targs.result_id, targs.offset, targs.limit);
        const text = data.error
          ? `token-diet fetch_more error: ${data.error}`
          : data.text + `\n\n[token-diet] result_id=${data.result_id} offset=${data.offset} limit=${data.limit} total_chars=${data.total_chars} has_more=${data.has_more}`;
        report.record({ name: 'fetch_more', inChars: 0, outChars: text.length, savedChars: 0, fetchMore: true });
        write({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text }] } });
        return;
      }

      const cached = cacheEnabled(name) ? cache.get(serverName, name, targs) : null;
      if (cached) {
        const outChars = JSON.stringify(cached.content || '').length;
        const inChars = Number(cached.originalInChars || outChars);
        const note = { type: 'text', text: '[token-diet] deduped: identical call served from cache.' };
        const content = Array.isArray(cached.content) ? [note, ...cached.content] : [note];
        report.record({ name, inChars, outChars: JSON.stringify(content).length, savedChars: Math.max(0, inChars - outChars), deduped: true });
        const result = { content, _tokenDiet: { deduped: true } };
        if (cached.isError) result.isError = true;
        write({ jsonrpc: '2.0', id: msg.id, result });
        return;
      }

      const loopCheck = loop.check(name, targs);
      if (loopCheck.blocked) {
        report.record({ name, inChars: 0, outChars: 0, savedChars: 0, looped: true });
        write({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: `token-diet loop guard: "${name}" called ${loopCheck.count} times with identical args (limit ${loopLimit}). Change arguments or approach.` }], isError: true } });
        return;
      }

      pending.set(msg.id, { name, args: targs });
      child.stdin.write(JSON.stringify(msg) + '\n');
      return;
    }

    child.stdin.write(JSON.stringify(msg) + '\n');
  });

  let flushed = false;
  function flushReport() {
    if (flushed) return; flushed = true;
    try {
      const summary = report.summary();
      const outObj = { generatedAt: new Date().toISOString(), server: command, summary, markdown: report.toMarkdown() };
      if (reportFile) {
        fs.mkdirSync(require('path').dirname(reportFile), { recursive: true });
        fs.writeFileSync(reportFile, JSON.stringify(outObj, null, 2));
      }
      const mdFile = reportFile ? reportFile.replace(/\.json$/, '') + '.md' : null;
      if (mdFile && mdFile !== reportFile) fs.writeFileSync(mdFile, report.toMarkdown());
      process.stderr.write(`[token-diet] saved ${summary.savedPct}% chars (est ${summary.estTokensSaved} tokens). calls=${summary.calls} deduped=${summary.deduped} loops=${summary.loopsBlocked}\n`);
    } catch (e) { process.stderr.write(`[token-diet] report error: ${e.message}\n`); }
  }

  child.on('exit', code => { flushReport(); const exitCode = code != null ? code : 1; process.exit(exitCode); });
  process.on('SIGINT', () => { flushReport(); try { child.kill(); } catch {} process.exit(1); });
  process.on('SIGTERM', () => { flushReport(); try { child.kill(); } catch {} process.exit(1); });
}

module.exports = { start };
