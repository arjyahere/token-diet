const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function start() {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const report = path.join(__dirname, 'tmp-report-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--max-output-chars', '100', '--report', report, '--', process.execPath, server], { stdio: ['pipe','pipe','pipe'] });
  let out=''; const lines=[];
  child.stdout.on('data', d=>{ out+=d.toString(); let idx; while((idx=out.indexOf('\n'))>=0){ const line=out.slice(0,idx).trim(); out=out.slice(idx+1); if(line){ try{lines.push(JSON.parse(line));}catch{lines.push({raw:line});} } } });
  const send=(msg)=>child.stdin.write(JSON.stringify(msg)+'\n');
  const waitFor=(id)=>new Promise(res=>{ const started=Date.now(); const t=setInterval(()=>{ const f=lines.find(m=>m&&m.id===id); if(f||Date.now()-started>1500){clearInterval(t); res(f);} },20); });
  const close=async()=>{ setTimeout(()=>{try{child.kill()}catch{}},100); await new Promise(res=>child.on('close',res)); try{fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/,'.md'));}catch{} };
  return {send,waitFor,close,lines};
}

test('mixed image/text content passes through unchanged', async () => {
  const p=start();
  p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}});
  await p.waitFor(1);
  p.send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'image_tool',arguments:{}}});
  const r = await p.waitFor(2);
  await p.close();
  assert.equal(r.result.content[0].type, 'image');
  assert.equal(r.result.content[1].type, 'text');
});

test('unknown method error passes through', async () => {
  const p=start();
  p.send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}});
  await p.waitFor(1);
  p.send({jsonrpc:'2.0',id:2,method:'nope/method',params:{}});
  const r = await p.waitFor(2);
  await p.close();
  assert.equal(r.error.code, -32601);
});
