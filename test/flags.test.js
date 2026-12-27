const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

test('--version prints version', async () => {
  const cli = path.join(__dirname, '..', 'src', 'cli.js');
  const out = await new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, '--version'], { stdio: ['ignore','pipe','pipe'] });
    let s=''; child.stdout.on('data', d=>s+=d.toString());
    child.on('close', ()=>resolve(s.trim()));
  });
  assert.match(out, /^\d+\.\d+\.\d+$/);
});

test('--no-cache disables dedupe', async () => {
  const proxy = path.join(__dirname, '..', 'src', 'cli.js');
  const server = path.join(__dirname, 'fixtures', 'big-server.js');
  const report = path.join(__dirname, 'tmp-report-' + Math.random().toString(36).slice(2) + '.json');
  const child = spawn(process.execPath, [proxy, '--no-cache', '--max-output-chars', '200', '--report', report, '--', process.execPath, server], { stdio: ['pipe','pipe','pipe'] });
  let out=''; const lines=[];
  child.stdout.on('data', d=>{ out+=d.toString(); let idx; while((idx=out.indexOf('\n'))>=0){ const line=out.slice(0,idx).trim(); out=out.slice(idx+1); if(line){ try{lines.push(JSON.parse(line));}catch{} } } });
  const send=(msg)=>child.stdin.write(JSON.stringify(msg)+'\n');
  const waitFor=(id)=>new Promise(res=>{ const started=Date.now(); const t=setInterval(()=>{ const f=lines.find(m=>m.id===id); if(f||Date.now()-started>1500){clearInterval(t); res(f);} },20); });
  send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'t',version:'1'}}});
  await waitFor(1);
  send({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_big',arguments:{x:1}}});
  await waitFor(2);
  send({jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_big',arguments:{x:1}}});
  const r3 = await waitFor(3);
  setTimeout(()=>{ try{child.kill()}catch{} },100);
  await new Promise(res=>child.on('close',res));
  try { fs.unlinkSync(report); fs.unlinkSync(report.replace(/\.json$/,'.md')); } catch {}
  const text = r3.result.content[0].text;
  assert.doesNotMatch(text, /deduped/);
});
