const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

test('doctor exits 0', async () => {
  const cli = path.join(__dirname, '..', 'src', 'cli.js');
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, 'doctor'], { stdio: ['ignore','pipe','pipe'] });
    child.on('close', (c)=>resolve(c));
  });
  assert.equal(code, 0);
});
