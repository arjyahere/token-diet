const rl = require('readline').createInterface({ input: process.stdin });
rl.on('line', l => {
  let m; try { m = JSON.parse(l); } catch { process.stdout.write(l + '\n'); return; }
  if (m.method === 'initialize') process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ protocolVersion:'2024-11-05', capabilities:{ tools:{}, resources:{}, prompts:{} }, serverInfo:{ name:'big', version:'1.0' } } })+'\n');
  else if (m.method === 'tools/list') process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ tools:[
    { name:'read_big', description:'returns big text', inputSchema:{ type:'object', properties:{} } },
    { name:'read_small', description:'returns small text', inputSchema:{ type:'object', properties:{} } },
    { name:'read_json', description:'returns big json', inputSchema:{ type:'object', properties:{} } },
    { name:'read_logs', description:'returns big logs', inputSchema:{ type:'object', properties:{} } },
    { name:'read_code', description:'returns big code', inputSchema:{ type:'object', properties:{} } },
    { name:'create_item', description:'mutating create', inputSchema:{ type:'object', properties:{} } },
    { name:'delete_item', description:'mutating delete', inputSchema:{ type:'object', properties:{} } },
    { name:'fail_big', description:'returns isError result', inputSchema:{ type:'object', properties:{} } },
    { name:'image_tool', description:'returns image content', inputSchema:{ type:'object', properties:{} } }
  ] } })+'\n');
  else if (m.method === 'resources/list') process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ resources:[{ uri:'file:///a.txt', name:'a.txt' }] } })+'\n');
  else if (m.method === 'prompts/list') process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ prompts:[{ name:'p1' }] } })+'\n');
  else if (m.method === 'notifications/progress') { /* notification - no id */ }
  else if (m.method === 'tools/call') {
    const name = m.params && m.params.name;
    const args = (m.params && m.params.arguments) || {};
    if (name === 'fail_big') {
      process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ isError:true, content:[{ type:'text', text:'TEMP FAIL ' + Date.now() }] } })+'\n');
    } else if (name === 'image_tool') {
      process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ content:[{ type:'image', data:'QUJD', mimeType:'image/png' }, { type:'text', text:'caption' }] } })+'\n');
    } else if (name === 'read_small') {
      process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ content:[{ type:'text', text:'small ok' }] } })+'\n');
    } else if (name === 'read_json') {
      const rows = Array.from({length:200}, (_,i)=>({id:i, name:'item-'+i, status:i%2?'active':'pending', note:'N'.repeat(20)}));
      process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ content:[{ type:'text', text: JSON.stringify({rows, total:rows.length}, null, 2) }] } })+'\n');
    } else if (name === 'read_logs') {
      const lines = Array.from({length:300}, (_,i)=>`2026-01-01T00:00:${String(i%60).padStart(2,'0')}Z INFO line ${i} ${i===250?'ERROR something broke':''}` ).join('\n');
      process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ content:[{ type:'text', text: lines }] } })+'\n');
    } else if (name === 'read_code') {
      const code = Array.from({length:180}, (_,i)=>`function fn${i}(x) {\n  // step ${i}\n  return x + ${i};\n}`).join('\n');
      process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ content:[{ type:'text', text: code }] } })+'\n');
    } else if (name === 'create_item' || name === 'delete_item') {
      process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ content:[{ type:'text', text: JSON.stringify({ok:true, op:name, args}) }] } })+'\n');
    } else {
      const tag = args.tag ? String(args.tag) : '';
      const body = tag ? (('BIG-'+tag+':').padEnd(24,'-') + 'X'.repeat(5000)) : 'X'.repeat(5000);
      process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, result:{ content:[{ type:'text', text: body }] } })+'\n');
    }
  }
  else if (m.id) process.stdout.write(JSON.stringify({ jsonrpc:'2.0', id:m.id, error:{ code:-32601, message:'unknown method' } })+'\n');
});
