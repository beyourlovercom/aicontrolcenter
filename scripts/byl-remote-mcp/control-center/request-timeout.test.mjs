import test from 'node:test';
import assert from 'node:assert/strict';
import {withRequestTimeout,TIMEOUT_MESSAGE,restartErrorMessage,requestErrorMessage,STATUS_REQUEST_TIMEOUT_MS,CHECK_REQUEST_TIMEOUT_MS,RESTART_REQUEST_TIMEOUT_MS} from './request-timeout.mjs';
import {readFile} from 'node:fs/promises';
import {createStatusController} from './ui-state.mjs';

function clock(){
  let callback,cleared=0,delay;
  return {setTimeout(fn,ms){callback=fn;delay=ms;return 7},clearTimeout(id){assert.equal(id,7);cleared++},fire(){callback()},get cleared(){return cleared},get delay(){return delay}};
}
test('deadline aborts the request, settles even if it ignores abort, and clears its timer',async()=>{
  const timers=clock();let signal;
  const result=withRequestTimeout(s=>{signal=s;return new Promise(()=>{})},42,timers);
  await Promise.resolve();assert.equal(timers.delay,42);timers.fire();
  await assert.rejects(result,e=>e.name==='TimeoutError'&&e.message===TIMEOUT_MESSAGE);
  assert.equal(signal.aborted,true);assert.equal(timers.cleared,1);
});
test('timer is cleared on resolution and rejection',async()=>{
  for(const fail of [false,true]){
    const timers=clock();
    const result=withRequestTimeout(()=>fail?Promise.reject(Error('failure')):Promise.resolve('ok'),42,timers);
    if(fail)await assert.rejects(result,/failure/);else assert.equal(await result,'ok');
    assert.equal(timers.cleared,1);
  }
});
test('timed out restart releases the page lock and cannot report success',async()=>{
  const timers=clock();let successes=0,refreshes=0;
  const state=createStatusController({fetchStatus:()=>{refreshes++;return new Promise(()=>{})},render:()=>{}});
  const result=state.restart('one',()=>withRequestTimeout(()=>new Promise(()=>{}),42,timers)).then(value=>{if(value)successes++});
  await Promise.resolve();timers.fire();
  await assert.rejects(result,{name:'TimeoutError'});
  assert.equal(state.isRestarting(),false);assert.equal(successes,0);assert.equal(refreshes,0);assert.equal(timers.cleared,1);
});
test('status and per-device check return fullStatus and use its deadline',async()=>{
  assert.equal(STATUS_REQUEST_TIMEOUT_MS,55000);
  assert.ok(CHECK_REQUEST_TIMEOUT_MS>=55000);
  assert.equal(RESTART_REQUEST_TIMEOUT_MS,195000);
  assert.ok(STATUS_REQUEST_TIMEOUT_MS<RESTART_REQUEST_TIMEOUT_MS);
  assert.ok(CHECK_REQUEST_TIMEOUT_MS<RESTART_REQUEST_TIMEOUT_MS);
  const timers=clock();
  await withRequestTimeout(()=>Promise.resolve(),undefined,timers);
  assert.equal(timers.delay,STATUS_REQUEST_TIMEOUT_MS);
  const app=await readFile(new URL('./app.js',import.meta.url),'utf8');
  for(const [endpoint,deadline] of [['status','STATUS'],['check','CHECK'],['restart','RESTART']]){
    assert.match(app,new RegExp("fetch\\('/control/api/"+endpoint+"'[\\s\\S]*?},"+deadline+"_REQUEST_TIMEOUT_MS\\)"));
  }
});
test('restart conflict and abort have truthful messages',()=>{
  assert.equal(restartErrorMessage({error:'RESTART_IN_PROGRESS'}),'另一设备正在重连，请稍后');
  assert.equal(requestErrorMessage({name:'AbortError'}),TIMEOUT_MESSAGE);
  assert.equal(requestErrorMessage({name:'TimeoutError'}),TIMEOUT_MESSAGE);
  assert.equal(restartErrorMessage({error:'OTHER'}),'OTHER');
});
