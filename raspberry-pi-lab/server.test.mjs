import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

test('controller-free HTTP service: health, auth, origins, malformed JSON, persistence', async () => {
  const listener = createServer();
  listener.listen(0, '127.0.0.1'); await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const directory = await mkdtemp(join(tmpdir(), 'dwccnc-http-test-'));
  const child = spawn(process.execPath, [join(import.meta.dirname, 'server.mjs')], {
    env: { ...process.env, DWCCNC_LOG_HOST: '127.0.0.1', DWCCNC_LOG_PORT: String(port),
      DWCCNC_LOG_DIR: directory, DWCCNC_LOG_KEY: 'fixture-test-key',
      DWCCNC_ALLOWED_ORIGINS: 'http://127.0.0.1:3001' },
    windowsHide: true, stdio: ['ignore','pipe','pipe'],
  });
  try {
    await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => {throw new Error('Receiver exited before startup');})]);
    const base = `http://127.0.0.1:${port}`;
    const health = await (await fetch(base+'/healthz')).json();
    assert.equal(health.controllerConnection, false);
    const endpoint=base+'/api/v1/commands';
    const headers={'Content-Type':'application/json','X-DWCCNC-Log-Key':'fixture-test-key',Origin:'http://127.0.0.1:3001'};
    assert.equal((await fetch(endpoint,{method:'POST',body:'{}'})).status,401);
    assert.equal((await fetch(endpoint,{method:'POST',headers:{...headers,Origin:'https://invalid.example'},body:'{}'})).status,403);
    assert.equal((await fetch(endpoint,{method:'POST',headers,body:'<html>'})).status,400);
    const record={timestamp:new Date().toISOString(),command:'G28 X',label:'Fixture only',result:'SIMULATED',reply:'SIMULATED',machineState:'IDLE',workplace:'G54',source:'lab',sessionId:'http-fixture'};
    assert.equal((await fetch(endpoint,{method:'POST',headers,body:JSON.stringify(record)})).status,202);
    const names=await readdir(directory);
    assert.equal(names.length,1);
    assert.equal(JSON.parse(await readFile(join(directory,names[0]),'utf8')).result,'SIMULATED');
  } finally {
    child.kill(); await once(child,'exit');
    assert.ok(directory.startsWith(join(tmpdir(), 'dwccnc-http-test-')));
    await rm(directory,{recursive:true,force:true});
  }
});
