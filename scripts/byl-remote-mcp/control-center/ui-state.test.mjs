import test from 'node:test';
import assert from 'node:assert/strict';
import {createStatusController,deviceStatusLabel} from './ui-state.mjs';

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const data=(value,online=true)=>({value,devices:[{id:'one',online}]});

test('only the latest status request renders, even when the older finishes last',async()=>{
  const a=deferred(),b=deferred(),rendered=[];
  const state=createStatusController({render:d=>rendered.push(d.value)});
  const first=state.refresh({request:()=>a.promise});
  const second=state.refresh({request:()=>b.promise});
  b.resolve(data('B'));await second;a.resolve(data('A'));await first;
  assert.deepEqual(rendered,['B']);
});

test('restart invalidates earlier requests and suppresses refresh until authoritative result',async()=>{
  const old=deferred(),action=deferred(),fresh=deferred(),rendered=[];
  let calls=0;
  const state=createStatusController({fetchStatus:()=>{calls++;return fresh.promise},render:d=>rendered.push(d.value)});
  const before=state.refresh({request:()=>old.promise});
  const restart=state.restart('one',()=>action.promise);
  old.resolve(data('old'));await before;
  assert.equal(await state.refresh(),false);
  assert.equal(await state.refresh({request:()=>{throw Error('must not run')}}),false);
  action.resolve();await Promise.resolve();await Promise.resolve();
  assert.equal(await state.refresh(),false);
  fresh.resolve(data('fresh'));assert.equal(await restart,true);
  assert.deepEqual(rendered,['fresh']);assert.equal(calls,1);
});

test('busy state survives rendering and prevents duplicate restart; releases after success',async()=>{
  const action=deferred(),fresh=deferred();let calls=0,seen;
  const state=createStatusController({fetchStatus:()=>fresh.promise,render:()=>{seen=state.isBusy('one')}});
  const first=state.restart('one',()=>{calls++;return action.promise});
  assert.equal(state.isBusy('one'),true);
  assert.equal(await state.restart('one',()=>{calls++}),false);
  action.resolve();await Promise.resolve();fresh.resolve(data('ready'));
  assert.equal(await first,true);assert.equal(seen,true);assert.equal(calls,1);assert.equal(state.isBusy('one'),false);
});

test('restart failure skips refresh and releases the lock',async()=>{
  let refreshes=0;
  const state=createStatusController({fetchStatus:async()=>{refreshes++;return data('failed',false)},render:()=>{}});
  await assert.rejects(state.restart('one',async()=>{throw Error('failed')}),/failed/);
  assert.equal(refreshes,0);assert.equal(state.isBusy('one'),false);
  await assert.rejects(state.restart('one',async()=>{}),/完整就绪/);
  assert.equal(refreshes,1);
  assert.equal(state.isBusy('one'),false);
  const refreshFailure=createStatusController({fetchStatus:async()=>{throw Error('refresh failed')},render:()=>{}});
  await assert.rejects(refreshFailure.restart('one',async()=>{}),/refresh failed/);
  assert.equal(refreshFailure.isRestarting(),false);
});

test('restarts are serialized across devices and release the global lock',async()=>{
  const action=deferred();let secondCalls=0;
  const state=createStatusController({fetchStatus:async()=>({devices:[{id:'one',online:true},{id:'two',online:true}]}),render:()=>{}});
  const first=state.restart('one',()=>action.promise);
  assert.equal(state.isRestarting(),true);
  assert.equal(await state.restart('two',()=>{secondCalls++}),false);
  assert.equal(secondCalls,0);
  action.resolve();
  assert.equal(await first,true);
  assert.equal(state.isRestarting(),false);
  assert.equal(await state.restart('two',()=>{secondCalls++}),true);
  assert.equal(secondCalls,1);
  assert.equal(state.isRestarting(),false);
});

test('readiness labels distinguish reachable, unreachable and fully ready',()=>{
  assert.equal(deviceStatusLabel({online:false,healthResponded:true}),'Agent 在线，工具未就绪');
  assert.equal(deviceStatusLabel({online:false,healthResponded:false}),'未响应');
  assert.equal(deviceStatusLabel({online:true,healthResponded:true}),'Online');
});
