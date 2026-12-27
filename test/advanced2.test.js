const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function start(args = [], serverFile = 'big-server.js') {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', serverFile);
  const report = path.join(__dirname, 'tmp-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--max-output-chars', '200', '--report', report, ...args, '--', process.execPath, server], { stdio: ['pipe','pipe','pipe'] });
  let out=''; const lines=[]; let err='';
  child.stderr.on('data', d=>err+=d.toString());
  child.stdout.on('data', d=>{ out+=d.toString(); let idx; while((idx=out.indexOf('\n'))>=0){ const line=out.slice(0,idx).trim(); out=out.slice(idx+1); if(line){ try{lines.push(JSON.parse(line));}catch{lines.push({raw:line});} } } });
  const send=(msg)=>child.stdin.write(JSON.stringify(msg)+'\n');
  const waitFor=(id,ms=2000)=>new Promise(res=>{ const s=Date.now(); const t=setInterval(()=>{ const f=lines.find(m=>m&&m.id===id); if(f||Date.now()-s>ms){clearInterval(t); res(f);} },20); });
  const close=async()=>{ try{child.stdin.end();}catch{} setTimeout(()=>{try{child.kill()}catch{}},200); await new Promise(res=>child.on('close',res)); try{fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/,'.md'));}catch{} return {err,lines}; };
  return {send,waitFor,close,lines,child};
}
const txt=(m)=> (m&&m.result&&m.result.content?m.result.content.map(c=>c.text||'').join(''):'');

test('string request id works', async () => {
  const p=start(); p.send({jsonrpc:'2.0',id:'init-1',method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}});
  const r=await p.waitFor('init-1'); p.send({jsonrpc:'2.0',id:'call-2',method:'tools/call',params:{name:'read_small',arguments:{}}});
  const r2=await p.waitFor('call-2'); await p.close();
  assert.equal(r.id,'init-1'); assert.equal(txt(r2),'small ok');
});

test('fetch_more expired/unknown id returns error', async () => {
  const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
  p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'fetch_more',arguments:{result_id:'r_nope'}}});
  const r=await p.waitFor(2); await p.close();
  assert.match(txt(r), /unknown or expired result_id/);
});

test('fetch_more missing args handled', async () => {
  const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
  p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'fetch_more',arguments:{}}});
  const r=await p.waitFor(2); await p.close();
  assert.match(txt(r), /unknown or expired result_id/);
});

test('mixed-session: big then small then mutate then big again', async () => {
  const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
  p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{tag:'wf'}}}); const a=await p.waitFor(2);
  p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_small',arguments:{}}}); const b=await p.waitFor(3);
  p.send({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'create_item',arguments:{n:1}}}); const c=await p.waitFor(4);
  p.send({jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'read_big',arguments:{tag:'wf'}}}); const d=await p.waitFor(5);
  await p.close();
  assert.match(txt(a), /truncated output/);
  assert.equal(txt(b), 'small ok');
  assert.match(txt(c), /"ok":true/);
  assert.doesNotMatch(txt(d), /deduped/); // cache cleared by mutation
});

test('result with no content passes through', async () => {
  // use a custom fixture behavior? We'll simulate by sending unknown method result style via direct server; easier use existing server and call unknown tool name - server returns unknown method? No.
  // Instead test empty content array case by adding handling expectation: server returns normal; we'll test via a tiny inline server.
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const srv = path.join(__dirname, 'fixtures', 'empty-server.js');
  fs.writeFileSync(srv, `const rl=require('readline').createInterface({input:process.stdin});\nrl.on('line',l=>{let m;try{m=JSON.parse(l)}catch{return;} if(m.method==='initialize')process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'e',version:'1'}}})+'\\n'); else if(m.method==='tools/list')process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{tools:[{name:'empty',description:'',inputSchema:{type:'object'}}]}})+'\\n'); else if(m.method==='tools/call')process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{content:[]}})+'\\n'); });\n`);
  const report = path.join(__dirname, 'tmp-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy,'--report',report,'--',process.execPath,srv], {stdio:['pipe','pipe','pipe']});
  let out=''; const lines=[]; child.stdout.on('data',d=>{out+=d.toString(); let idx; while((idx=out.indexOf('\n'))>=0){const line=out.slice(0,idx).trim(); out=out.slice(idx+1); if(line){try{lines.push(JSON.parse(line));}catch{}}}});
  const send=(msg)=>child.stdin.write(JSON.stringify(msg)+'\n');
  const waitFor=(id)=>new Promise(res=>{const s=Date.now(); const t=setInterval(()=>{const f=lines.find(m=>m&&m.id===id); if(f||Date.now()-s>1500){clearInterval(t); res(f);} },20);});
  send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await waitFor(1);
  send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'empty',arguments:{}}}); const r=await waitFor(2);
  try{child.kill()}catch{}; await new Promise(res=>child.on('close',res)); try{fs.unlinkSync(srv); fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/,'.md'));}catch{}
  assert.deepEqual(r.result.content, []);
});

test('server error response passes through', async () => {
  const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
  p.send({jsonrpc:'2.0',id:2,method:'nope',params:{}}); const r=await p.waitFor(2); await p.close();
  assert.equal(r.error.code, -32601);
});

test('safe cache mode caches reads but not unknown mutating names missed? (heuristic limit)', async () => {
  // safe mode should cache read_* tools
  const p=start(['--cache-mode','safe']); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
  p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{tag:'safe'}}}); await p.waitFor(2);
  p.send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_big',arguments:{tag:'safe'}}}); const r=await p.waitFor(3);
  // create_item is mutating so not cached; and should clear
  p.send({jsonrpc:'2.0',id:4,method:'tools/call',params:{name:'create_item',arguments:{}}}); await p.waitFor(4);
  p.send({jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'read_big',arguments:{tag:'safe'}}}); const r2=await p.waitFor(5);
  await p.close();
  assert.match(txt(r), /deduped/);
  assert.doesNotMatch(txt(r2), /deduped/);
});

test('large unread notification-like line does not crash (progress forwarded as no-id)', async () => {
  const p=start(); p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}}); await p.waitFor(1);
  // send a notification (no id) - server ignores; proxy should stay alive
  p.send({jsonrpc:'2.0',method:'notifications/progress',params:{x:1}});
  p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_small',arguments:{}}}); const r=await p.waitFor(2); await p.close();
  assert.equal(txt(r),'small ok');
});
