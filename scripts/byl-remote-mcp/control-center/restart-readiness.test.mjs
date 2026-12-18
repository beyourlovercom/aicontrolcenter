import test from 'node:test';
import assert from 'node:assert/strict';
import {probeAgentReadiness,waitForRestartReadiness} from './agent-readiness.mjs';

const health={ok:true,toolCount:1};
const config={ok:true,body:{result:{config:{version:'1'}}}};
const extract=result=>result.body.result.config;
for (const [name,healthResult,configResult,expected] of [
  ['zero tools',{ok:true,toolCount:0},config,false],
  ['get_config fails',health,{ok:false},false],
  ['empty config',health,{ok:true,body:{result:{config:{}}}},false],
  ['complete readiness',health,config,true]
]) test(`restart completion: ${name}`,async()=>{
  const probe=()=>probeAgentReadiness(async()=>healthResult,async()=>configResult,extract);
  const result=await waitForRestartReadiness(probe,async()=>{},0);
  assert.equal(result.ok,expected);
  assert.equal(result.status,expected?200:503);
  if(!expected)assert.equal(result.error,'RESTART_NOT_READY');
});

test('restart completion stops after the bounded retry window',async()=>{
  let probes=0;
  const waits=[];
  const probe=()=>{probes++;return probeAgentReadiness(async()=>health,async()=>({ok:false}),extract);};
  const result=await waitForRestartReadiness(probe,async ms=>waits.push(ms),5);
  assert.equal(result.ok,false);
  assert.equal(result.error,'RESTART_NOT_READY');
  assert.equal(probes,6);
  assert.deepEqual(waits,[3000,3000,3000,3000,3000]);
});

test('restart completion stops retrying when readiness succeeds',async()=>{
  let probes=0;
  const probe=()=>probeAgentReadiness(async()=>health,async()=>++probes===2?config:{ok:false},extract);
  const result=await waitForRestartReadiness(probe,async()=>{},5);
  assert.equal(result.ok,true);
  assert.equal(probes,2);
});
