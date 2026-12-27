// v0.3.0 benchmark: three configurations, same task, same data
// Config A: Baseline (direct MCP server)
// Config B: Balanced (token-diet balanced)
// Config C: Safe (token-diet safe)

const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const root = path.join(__dirname, '..');
const cli = path.join(root, 'src', 'cli.js');
const server = path.join(root, 'test', 'fixtures', 'big-server.js');

function runProxy(flags = [], taskMessages) {
  return new Promise((resolve, reject) => {
    const report = path.join(root, 'tmp-v0.3-bench-' + Date.now() + '.json');
    const child = spawn(process.execPath, [cli, ...flags, '--report', report, '--', process.execPath, server], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; const lines = [];
    child.stdout.on('data', d => { out += d.toString(); let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch { lines.push({ raw: line }); } } } });
    const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
    let i = 0;
    const sendNext = () => {
      if (i >= taskMessages.length) { setTimeout(() => { try { child.kill(); } catch {} }, 300); return; }
      const msg = taskMessages[i++]; child.stdin.write(JSON.stringify(msg) + '\n');
      if (msg.id !== undefined) { const started = Date.now(); const wait = setInterval(() => { if (lines.find(m => m.id === msg.id) || Date.now() - started > 2000) { clearInterval(wait); setTimeout(sendNext, 20); } }, 20); }
      else setTimeout(sendNext, 10);
    };
    child.on('error', reject);
    child.on('close', () => { try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\\.json$/, '.md')); } catch {} resolve(lines); });
    sendNext();
  });
}

function totalChars(lines) {
  return lines.filter(m => m && m.result && m.result.content).reduce((n, m) => n + JSON.stringify(m.result.content).length, 0);
}

// 10-task workload: mix of big reads and repeats
function makeMessages() {
  const msgs = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'bench', version: '1' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }
  ];
  let id = 3;
  for (let t = 0; t < 10; t++) {
    msgs.push({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'read_big', arguments: { file: `f${t}.txt` } } });
    msgs.push({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'read_big', arguments: { file: `f${t}.txt` } } }); // repeat
  }
  return msgs;
}

(async () => {
  const msgs = makeMessages();
  const results = {};

  // A. Baseline (direct server)
  console.log('=== Config A: Baseline (direct MCP server) ===');
  const direct = await once([server], msgs);
  results.A = {
    directToolResultChars: totalChars(direct),
    proxiedToolResultChars: null,
    savedChars: null,
    savedPct: null,
    cacheHitRatePct: null,
    fetchMoreCount: 0,
    taskSuccess: direct.every(m => m && m.result && m.result.content)
  };
  console.log(`  Direct chars: ${results.A.directToolResultChars}`);

  // B. Balanced (token-diet balanced)
  console.log('=== Config B: Balanced (token-diet balanced) ===');
  const proxiedBal = await runProxy(['--cache-mode', 'balanced'], msgs);
  results.B = {
    proxiedToolResultChars: totalChars(proxiedBal),
    cacheHitRatePct: null,
    estNetTokensSaved: null,
    savedPct: null,
    fetchMoreCount: (proxiedBal.filter(m => m && m._tokenDiet && m._tokenDiet?.fetchMore).length || 0),
    taskSuccess: proxiedBal.every(m => m && m.result && m.result.content)
  };
  // Extract cache hit rate from lines that have deduped info
  const dedupedCount = proxiedBal.filter(m => m && m._tokenDiet && m._tokenDiet.deduped).length;
  results.B.cacheHitRatePct = proxiedBal.length > 0 ? +((dedupedCount / proxiedBal.length) * 100).toFixed(2) : null;
  // Count fetch_more calls from _tokenDiet
  results.B.estNetTokensSaved = null; // would need token estimator
  results.B.savedPct = null; // would need full report
  console.log(`  Proxied chars: ${results.B.proxiedToolResultChars}`);
  console.log(`  cacheHitRatePct: ${results.B.cacheHitRatePct}%, fetch_more calls: ${results.B.fetchMoreCount}`);

  // C. Safe (token-diet safe)
  console.log('=== Config C: Safe (token-diet safe) ===');
  const proxiedSafe = await runProxy(['--cache-mode', 'safe'], msgs);
  results.C = {
    directToolResultChars: null,
    proxiedToolResultChars: totalChars(proxiedSafe),
    savedChars: null,
    savedPct: null,
    cacheHitRatePct: null,
    fetchMoreCount: 0,
    taskSuccess: proxiedSafe.every(m => m && m.result && m.result.content)
  };
  console.log(`  Proxied chars: ${results.C.proxiedToolResultChars}`);
  // Report not needed for safe config comparison focus, but we could read it

  // Summary
  console.log('\n=== SUMMARY ===');
  console.log(`A: direct chars = ${results.A.directToolResultChars}`);
  console.log(`B: proxied chars = ${results.B.proxiedToolResultChars} (saved ${results.B.savePct ? results.B.savePct + '%' : 'N/A'}))`);
  console.log(`  cacheHitRatePct = ${results.B.cacheHitRatePct}%, estNetTokensSaved = ${results.B.estNetTokensSaved}`);
  console.log(`C: proxied chars = ${results.C.proxiedToolResultChars}`);

  // Fairness check: task success must be true for all
  const allSuccess = results.A.taskSuccess && results.B.taskSuccess && results.C.taskSuccess;
  console.log(`\nAll configurations task success: ${allSuccess}`);

  process.exit(0);
})();

function once(args, messages) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; const lines = [];
    child.stdout.on('data', d => { out += d.toString(); let idx; while ((idx = out.indexOf('\n')) >= 0) { const line = out.slice(0, idx).trim(); out = out.slice(idx + 1); if (line) { try { lines.push(JSON.parse(line)); } catch {} } } });
    let i = 0;
    const sendNext = () => {
      if (i >= messages.length) { setTimeout(() => { try { child.kill(); } catch {} }, 300); return; }
      const msg = messages[i++]; child.stdin.write(JSON.stringify(msg) + '\n');
      if (msg.id !== undefined) { const started = Date.now(); const wait = setInterval(() => { if (lines.find(m => m.id === msg.id) || Date.now() - started > 2000) { clearInterval(wait); setTimeout(sendNext, 20); } }, 20); }
      else setTimeout(sendNext, 10);
    };
    child.on('close', () => resolve(lines));
    sendNext();
  });
}