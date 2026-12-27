const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const root = path.join(__dirname, '..');
const cli = path.join(root, 'src', 'cli.js');
const server = path.join(root, 'test', 'fixtures', 'big-server.js');

function start(extraFlags = []) {
  const report = path.join(root, 'tmp-20tasks-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [cli, '--max-output-chars', '300', '--report', report, ...extraFlags, '--', process.execPath, server], { stdio: ['pipe','pipe','pipe'] });
  let out=''; const lines=[]; let err='';
  child.stderr.on('data', d=>err+=d.toString());
  child.stdout.on('data', d=>{ out+=d.toString(); let idx; while((idx=out.indexOf('\n'))>=0){ const line=out.slice(0,idx).trim(); out=out.slice(idx+1); if(line){ try{lines.push(JSON.parse(line));}catch{lines.push({raw:line});} } } });
  const send=(msg)=>child.stdin.write(JSON.stringify(msg)+'\n');
  const waitFor=(id,ms=2000)=>new Promise(res=>{ const s=Date.now(); const t=setInterval(()=>{ const f=lines.find(m=>m&&m.id===id); if(f||Date.now()-s>ms){clearInterval(t); res(f);} },20); });
  const close=async()=>{ try{child.stdin.end();}catch{} setTimeout(()=>{try{child.kill()}catch{}},200); await new Promise(res=>child.on('close',res)); let rep=null; try{rep=JSON.parse(fs.readFileSync(report,'utf8')); fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/,'.md'));}catch{} return {rep, err}; };
  return {child, lines, send, waitFor, close};
}

async function runCase(name, fn) {
  try { const r = await fn(); console.log(`${r.ok ? 'PASS' : 'FAIL'} - ${name}${r.note ? ' :: '+r.note : ''}`); return r.ok; }
  catch (e) { console.log(`FAIL - ${name} :: ${e.message}`); return false; }
}
const txt = (m)=> (m && m.result && m.result.content ? m.result.content.map(c=>c.text||'').join('') : '');
const hasFetch = (m)=> txt(m).includes('fetch_more');
const isTruncated = (m)=> txt(m).includes('truncated output');
const isDeduped = (m)=> txt(m).includes('deduped');

(async () => {
  const results = [];
  const P = async (name, fn) => results.push(await runCase(name, fn));

  // 1
  await P('01 planning/read large doc -> truncated + fetch_more hint', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{task:'planning'}}});
    const r=await p.waitFor(2); await p.close(); return {ok: isTruncated(r)&&hasFetch(r)&&txt(r).length<800, note:`len=${txt(r).length}`};
  });
  // 2
  await P('02 thinking/notes fetch_more returns remaining (lossless)', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{task:'thinking'}}}); const r=await p.waitFor(2);
    const m = txt(r).match(/saved=(r_[a-f0-9]+).*total_chars=(\d+)/s);
    if(!m) {await p.close(); return {ok:false,note:'no id'};}
    p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'fetch_more',arguments:{result_id:m[1],offset:0,limit:5000}}});
    const r3=await p.waitFor(3); await p.close();
    return {ok: txt(r3).includes('X'.repeat(100)) && txt(r3).includes('has_more=false'), note:`total=${m[2]}`};
  });
  // 3
  await P('03 code reading (large source) truncated', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_code',arguments:{}}}); const r=await p.waitFor(2); await p.close();
    return {ok:isTruncated(r)&&txt(r).includes('function fn0'), note:`len=${txt(r).length}`};
  });
  // 4
  await P('04 search/json results (big JSON) truncated', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_json',arguments:{q:'search'}}}); const r=await p.waitFor(2); await p.close();
    return {ok:isTruncated(r)&&txt(r).includes('"rows"'), note:`len=${txt(r).length}`};
  });
  // 5
  await P('05 build logs (large) truncated, head preserved', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_logs',arguments:{}}}); const r=await p.waitFor(2); await p.close();
    const t=txt(r); return {ok:isTruncated(r)&&t.includes('line 0')&&t.includes('middle omitted'), note:`len=${t.length}`};
  });
  // 6
  await P('06 debug error result passes through (isError) and not cached', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'fail_big',arguments:{}}}); const r1=await p.waitFor(2);
    p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'fail_big',arguments:{}}}); const r2=await p.waitFor(3); await p.close();
    return {ok:r1.result.isError===true && r2.result.isError===true && txt(r1)!==txt(r2) && !isDeduped(r2), note:'different timestamps = not cached'};
  });
  // 7
  await P('07 repeated identical read deduped (same task retry)', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{tag:'same'}}}); await p.waitFor(2);
    p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_big',arguments:{tag:'same'}}}); const r=await p.waitFor(3); await p.close();
    return {ok:isDeduped(r)};
  });
  // 8
  await P('08 different args NOT deduped (different file/task)', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{tag:'a'}}}); await p.waitFor(2);
    p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_big',arguments:{tag:'b'}}}); const r=await p.waitFor(3); await p.close();
    return {ok:!isDeduped(r) && txt(r).includes('BIG-b:')};
  });
  // 9
  await P('09 mutating create then read not stale', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{tag:'mut'}}}); await p.waitFor(2);
    p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_big',arguments:{tag:'mut'}}}); const dedup=await p.waitFor(3);
    p.send({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'create_item',arguments:{x:1}}}); await p.waitFor(4);
    p.send({jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'read_big',arguments:{tag:'mut'}}}); const after=await p.waitFor(5); await p.close();
    return {ok:isDeduped(dedup) && !isDeduped(after)};
  });
  // 10
  await P('10 delete then read not stale', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{tag:'del'}}}); await p.waitFor(2);
    p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_big',arguments:{tag:'del'}}}); const dedup=await p.waitFor(3);
    p.send({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'delete_item',arguments:{x:1}}}); await p.waitFor(4);
    p.send({jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'read_big',arguments:{tag:'del'}}}); const after=await p.waitFor(5); await p.close();
    return {ok:isDeduped(dedup) && !isDeduped(after)};
  });
  // 11
  await P('11 small response passes through unchanged', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_small',arguments:{}}}); const r=await p.waitFor(2); await p.close();
    return {ok:txt(r)==='small ok' && !isTruncated(r)};
  });
  // 12
  await P('12 image/mixed content passes through unchanged', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'image_tool',arguments:{}}}); const r=await p.waitFor(2); await p.close();
    return {ok:r.result.content[0].type==='image' && r.result.content[1].type==='text'};
  });
  // 13
  await P('13 tool filtering hides denied tool (schema-diet lite)', async () => {
    const p=start(['--deny-tools','read_code']); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/list',params:{}}); const list=await p.waitFor(2);
    p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_code',arguments:{}}}); const call=await p.waitFor(3); await p.close();
    const names=(list.result.tools||[]).map(t=>t.name);
    return {ok:!names.includes('read_code') && call.result.isError===true};
  });
  // 14
  await P('14 unknown method/protocol error passes through', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'nope/method',params:{}}); const r=await p.waitFor(2); await p.close();
    return {ok:r && r.error && r.error.code===-32601};
  });
  // 15
  await P('15 resources/list passthrough preserved', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'resources/list',params:{}}); const r=await p.waitFor(2); await p.close();
    return {ok:r.result && r.result.resources && r.result.resources[0].name==='a.txt'};
  });
  // 16
  await P('16 prompts/list passthrough preserved', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'prompts/list',params:{}}); const r=await p.waitFor(2); await p.close();
    return {ok:r.result && r.result.prompts && r.result.prompts[0].name==='p1'};
  });
  // 17
  await P('17 loop guard blocks runaway identical calls', async () => {
    const p=start(['--loop-limit','2','--no-cache']); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    for (let i=2;i<=5;i++) { p.send({jsonrpc:'2.0',id:i,method:'tools/call',params:{name:'read_small',arguments:{x:1}}}); await p.waitFor(i); }
    const last = p.lines.find(m=>m && m.id===5); await p.close();
    return {ok: txt(last).includes('loop guard')};
  });
  // 18
  await P('18 no-cache mode disables dedupe (stateful server mode)', async () => {
    const p=start(['--no-cache']); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{tag:'nc'}}}); await p.waitFor(2);
    p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_big',arguments:{tag:'nc'}}}); const r=await p.waitFor(3); await p.close();
    return {ok:!isDeduped(r)};
  });
  // 19
  await P('19 report generated with savings stats', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{}}}); await p.waitFor(2);
    const {rep}=await p.close();
    return {ok: rep && rep.summary && rep.summary.calls>=1 && rep.summary.savedPct>0 && typeof rep.summary.cacheHitRatePct==='number', note:`savedPct=${rep&&rep.summary&&rep.summary.savedPct}`};
  });
  // 20
  await P('20 pagination fetch_more walks full payload (lossless)', async () => {
    const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
    p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_json',arguments:{}}}); const r=await p.waitFor(2);
    const m = txt(r).match(/saved=(r_[a-f0-9]+).*total_chars=(\d+)/s);
    if(!m) {await p.close(); return {ok:false,note:'no id'};}
    const id=m[1], total=Number(m[2]); let offset=0, got='', guard=0;
    while(guard++ < 60){ p.send({jsonrpc:'2.0',id:100+guard,method:'tools/call',params:{name:'fetch_more',arguments:{result_id:id,offset,limit:800}}}); const rr=await p.waitFor(100+guard); const t=txt(rr); const chunk=t.split('\n\n[token-diet] result_id=')[0]; got+=chunk; const hm=/has_more=(true|false)/.exec(t); if(!hm||hm[1]==='false') break; offset+=800; }
    await p.close();
    return {ok: got.length===total, note:`recovered=${got.length}/${total}`};
  });

  const pass = results.filter(Boolean).length;
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass===results.length?0:1);
})();

