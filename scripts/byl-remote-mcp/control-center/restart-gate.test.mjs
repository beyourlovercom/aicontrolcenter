import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRestartGate} from './restart-gate.mjs';

test('one process gate rejects a concurrent client and releases for the next', async()=>{
  const run=createRestartGate();
  let release, calls=0;
  const first=run(()=>{calls++;return new Promise(resolve=>{release=resolve})});
  assert.deepEqual(await run(()=>{calls++}),{ok:false,status:409,error:'RESTART_IN_PROGRESS'});
  assert.equal(calls,1);
  release({ok:true});
  assert.deepEqual(await first,{ok:true});
  assert.deepEqual(await run(()=>{calls++;return {ok:true}}),{ok:true});
  assert.equal(calls,2);
  await assert.rejects(run(()=>{throw Error('failure')}),/failure/);
  assert.deepEqual(await run(()=>({ok:true})),{ok:true});
});

test('restart route parses the body before acquiring the gate',async()=>{
  const source=await readFile(new URL('../control-center.mjs',import.meta.url),'utf8');
  assert.match(source,/const input=await readJson\(req\);\s*const result=await runRestart\(\(\)=>restartDevice\(input\.deviceId\)\);/);
});
