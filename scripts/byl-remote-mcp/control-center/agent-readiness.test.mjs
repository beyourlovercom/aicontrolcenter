import test from 'node:test';
import assert from 'node:assert/strict';
import {probeAgentReadiness} from './agent-readiness.mjs';

const extract = result => result.body.result.config;
for (const [name, health, call, expected] of [
  ['health failure', {ok:false,toolCount:2}, {ok:true,body:{result:{config:{version:'1'}}}}, false],
  ['zero tools', {ok:true,toolCount:0}, {ok:true,body:{result:{config:{version:'1'}}}}, false],
  ['failed get_config', {ok:true,toolCount:1}, {ok:false,body:{result:{config:{version:'1'}}}}, false],
  ['tool error', {ok:true,toolCount:1}, {ok:true,body:{result:{isError:true,config:{version:'1'}}}}, false],
  ['empty config', {ok:true,toolCount:1}, {ok:true,body:{result:{config:{}}}}, false],
  ['healthy success', {ok:true,toolCount:1}, {ok:true,body:{result:{config:{version:'1'}}}}, true]
]) test(name, async () => {
  let calls=0;
  const result=await probeAgentReadiness(async()=>health,async()=>{calls++;return call;},extract);
  assert.equal(result.ok,expected);
  assert.equal(calls,health.ok && health.toolCount>0 ? 1 : 0);
});
test('probe exceptions fail closed', async()=>{
  assert.equal((await probeAgentReadiness(async()=>{throw Error()},()=>{},extract)).ok,false);
  assert.equal((await probeAgentReadiness(async()=>({ok:true,toolCount:1}),async()=>{throw Error()},extract)).ok,false);
});
