import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,verify,createHash} from 'node:crypto';
import {createBrowserPlanSubmitter} from './browser-approved-submit.mjs';
import {prepareLocalBrowserManifest,createLocalBrowserSession} from './browser-approved-device.mjs';
const m={planId:'approved',pageId:'page',targets:{home:'https://example.test/approved'},elements:{browser_click:{submit:'#submit'},browser_type:{field:'#field'},browser_upload_file:{upload:'#upload'}},texts:{message:'Dev business sample'},files:Object.fromEntries(Array.from({length:5},(_,i)=>['f'+(i+1),{name:'sample'+(i+1)+'.png',sha256:'c'.repeat(64),size:70}])),conditions:{ready:{selector:'#status',text:'READY'}}};
const ops=[{name:'desktop_status',arguments:{}},{name:'browser_list_tabs',arguments:{}},{name:'browser_navigate',arguments:{pageId:'page',targetId:'home'}},{name:'browser_type',arguments:{pageId:'page',elementId:'field',textId:'message'}},{name:'browser_upload_file',arguments:{pageId:'page',elementId:'upload',fileIds:Object.keys(m.files)}},{name:'browser_click',arguments:{pageId:'page',elementId:'submit'}},{name:'browser_wait',arguments:{pageId:'page',conditionId:'ready',timeoutMs:1000}},{name:'browser_get_page',arguments:{pageId:'page'}},{name:'desktop_screenshot',arguments:{pageId:'page'}}];
function setup({auditOK=true,acceptOK=true,consumeOK=true,wait,policy,deviceId='007windows'}={}){
 const g=generateKeyPairSync('ed25519'),d=generateKeyPairSync('ed25519'),events=[],calls=[];
 let elapsed=0,unlocked=true,opens=0,closes=0,envelope;
 const {scope}=prepareLocalBrowserManifest(m,deviceId);
 let standing=policy===true?{v:1,enabled:true,principalHash:'a'.repeat(64),device:deviceId,session:1,planId:m.planId,resourceDigest:scope.resourceDigest,validUntil:Date.now()+60000}:policy;
 const s=createLocalBrowserSession({manifest:m,publicKey:g.publicKey,receiptKey:d.privateKey,audit:r=>{events.push(r.body.event);return auditOK;},acceptOnce:()=>acceptOK,consumeOnce:()=>consumeOK,localUnlocked:()=>unlocked,readStandingPolicy:()=>standing,deviceId,monotonic:()=>elapsed,openDriver:async()=>{opens++;return {close:async()=>{closes++},call:async op=>{calls.push(op.name);if(wait)await wait();return {ok:true};}}}});
 const submit=createBrowserPlanSubmitter({principal:{kind:'cloudflare-access',canOperate:true,subjectHash:'a'.repeat(64)},canExposeRemoteCall:()=>true,authorizeRemoteCall:(_p,_d,name,args)=>({name,arguments:args}),auditOperation:()=>true,resolveScope:()=>scope,signingKey:g.privateKey,enabledDeviceIds:[deviceId],agentCall:async(_d,_n,a)=>{envelope=a.envelope;return s.ingress.submit(envelope)},verifyPendingReceipt:({envelope,reply,requestDigest})=>reply.body.id===envelope.body.id&&reply.body.requestDigest===requestDigest&&reply.body.event==='PENDING'&&verify(null,Buffer.from(JSON.stringify(reply.body)),d.publicKey,Buffer.from(reply.sig,'base64'))});
 return {s,submit:()=>submit(deviceId,{planId:'approved',operations:ops}),events,calls,opens:()=>opens,closes:()=>closes,id:()=>envelope.body.id,lock:()=>{unlocked=false;},advance:n=>{elapsed+=n;},changePolicy:fn=>{standing=fn(standing);}};
}
test('real signatures connect gateway to device controller; only local approval opens test-double driver',async()=>{const f=setup();const pending=await f.submit();assert.equal(pending.state,'PENDING');assert.equal(pending.executionAuthorized,false);assert.equal(f.opens(),0);assert.deepEqual(Object.keys(f.s.ingress),['submit','disconnect']);assert.equal(f.s.local.preview().plan[4].files.length,5);assert.equal(f.s.local.preview().plan[2].target,m.targets.home);f.s.local.heartbeat();const result=await f.s.local.approve(f.id());assert.equal(result.receipt.body.event,'COMPLETED');assert.equal(f.opens(),1);assert.equal(f.closes(),1);assert.equal(f.calls.length,9);assert.equal(f.events.length,22);await assert.rejects(()=>f.s.local.approve(f.id()));});
test('disconnect before approval never opens driver',async()=>{const f=setup();await f.submit();f.s.ingress.disconnect();assert.equal(f.s.status(),'REVOKED');await assert.rejects(()=>f.s.local.approve(f.id()));assert.equal(f.opens(),0);});
test('locked, stale heartbeat and invalid request ID do not grant approval',async()=>{for(const scenario of ['lock','stale','wrong']){const f=setup();await f.submit();f.s.local.heartbeat();if(scenario==='lock')f.lock();if(scenario==='stale')f.advance(1600);await assert.rejects(()=>f.s.local.approve(scenario==='wrong'?'other':f.id()));assert.equal(f.opens(),0);}});
test('runtime revocation stops further actions in test-double driver',async()=>{let resume;const wait=new Promise(r=>resume=r);const f=setup({wait:()=>wait});await f.submit();f.s.local.heartbeat();const run=f.s.local.approve(f.id());await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,1);f.s.ingress.disconnect();resume();await assert.rejects(()=>run);assert.equal(f.s.status(),'REVOKED');assert.equal(f.calls.length,1);assert.equal(f.closes(),1);});
test('replay, audit and durable consume failures do not open driver',async()=>{for(const opt of [{auditOK:false},{acceptOK:false}]){const f=setup(opt);await assert.rejects(()=>f.submit());assert.equal(f.opens(),0);}const f=setup({consumeOK:false});await f.submit();f.s.local.heartbeat();await assert.rejects(()=>f.s.local.approve(f.id()));assert.equal(f.opens(),0);});
test('resolved resource digest changes for modified selectors, text, file contents and paths',()=>{const a=prepareLocalBrowserManifest(m).scope.resourceDigest;for(const mutate of [x=>x.elements.browser_click.submit='#other',x=>x.texts.message='other',x=>x.files.f1.sha256='d'.repeat(64),x=>x.targets.home='https://example.test/other']){const x=structuredClone(m);mutate(x);assert.notEqual(prepareLocalBrowserManifest(x).scope.resourceDigest,a);}for(const mutate of [x=>x.files.f1.name='../secret.png',x=>x.elements.browser_click.submit='*',x=>x.targets.other='https://other.test/']){const x=structuredClone(m);mutate(x);assert.throws(()=>prepareLocalBrowserManifest(x));}});

test('enrolled exact OAuth policy executes all nine without local click and records distinct authorization',async()=>{
 const f=setup({policy:true});await f.submit();assert.equal(f.s.local.preview().authorizationMode,'standing-policy');
 f.s.local.heartbeat();const result=await f.s.local.authorizePolicy(f.id());
 assert.equal(result.receipt.body.event,'COMPLETED');assert.equal(f.calls.length,9);assert.equal(f.events[1],'POLICY_AUTHORIZED');
 assert(!f.events.includes('APPROVED'));assert.equal(f.events.filter(x=>x==='CONSUMED').length,1);assert.equal(f.closes(),1);
 await assert.rejects(()=>f.s.local.authorizePolicy(f.id()));
});
test('policy absent, disabled, wrong principal, scope, session, expiry or extra fields never authorizes',async()=>{
 for(const mutation of [()=>null,p=>({...p,enabled:false}),p=>({...p,principalHash:'b'.repeat(64)}),p=>({...p,resourceDigest:'d'.repeat(64)}),p=>({...p,device:'windows'}),p=>({...p,session:0}),p=>({...p,planId:'other'}),p=>({...p,validUntil:Date.now()-1}),p=>({...p,allowAll:true})]){
  const f=setup({policy:true});f.changePolicy(mutation);await f.submit();assert.equal(f.s.local.preview().authorizationMode,'local-click');
  f.s.local.heartbeat();await assert.rejects(()=>f.s.local.authorizePolicy(f.id()));assert.equal(f.opens(),0);
 }
});
test('standing policy does not bypass locked or stale desktop or durable consume failure',async()=>{
 for(const scenario of ['lock','stale','consume']){
  const f=setup({policy:true,consumeOK:scenario!=='consume'});await f.submit();f.s.local.heartbeat();
  if(scenario==='lock')f.lock();if(scenario==='stale')f.advance(1600);
  await assert.rejects(()=>f.s.local.authorizePolicy(f.id()));assert.equal(f.opens(),0);
 }
});
test('revoking policy during running action prevents subsequent operations',async()=>{
 let resume;const wait=new Promise(r=>resume=r);const f=setup({policy:true,wait:()=>wait});
 await f.submit();f.s.local.heartbeat();const run=f.s.local.authorizePolicy(f.id());await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,1);
 f.changePolicy(p=>({...p,enabled:false}));f.s.local.tick();resume();await assert.rejects(()=>run);
 assert.equal(f.s.status(),'REVOKED');assert.equal(f.calls.length,1);assert.equal(f.closes(),1);
});

test('extending or otherwise changing an otherwise matching policy revokes the already authorized run',async()=>{
 let resume;const wait=new Promise(r=>resume=r);const f=setup({policy:true,wait:()=>wait});
 await f.submit();f.s.local.heartbeat();const run=f.s.local.authorizePolicy(f.id());await new Promise(r=>setImmediate(r));assert.equal(f.calls.length,1);
 f.changePolicy(p=>({...p,validUntil:p.validUntil+60000}));f.s.local.tick();resume();await assert.rejects(()=>run);
 assert.equal(f.s.status(),'REVOKED');assert.equal(f.calls.length,1);assert.equal(f.closes(),1);
});

test('each Windows enrollment uses its own device-bound plan and receipt',async()=>{
 for(const deviceId of ['windows','pairdoll-windows']){
  const f=setup({policy:true,deviceId});await f.submit();f.s.local.heartbeat();
  const result=await f.s.local.authorizePolicy(f.id());
  assert.equal(result.receipt.body.device,deviceId);assert.equal(result.receipt.body.event,'COMPLETED');assert.equal(f.calls.length,9);
  const mismatch=setup({policy:true,deviceId});mismatch.changePolicy(p=>({...p,device:'007windows'}));
  await mismatch.submit();mismatch.s.local.heartbeat();await assert.rejects(()=>mismatch.s.local.authorizePolicy(mismatch.id()));assert.equal(mismatch.opens(),0);
 }
});

import {createScopedBrowserDriver} from './browser-approved-driver.mjs';
function driverUploadProbe({confirmation=true,failBuffer=false}={}){
 const manifest=structuredClone(m);
 if(confirmation){manifest.targets.home='https://example.test/wp-admin/media-new.php';manifest.uploadConfirmation={mode:'wordpress-media',elementId:'upload',timeoutMs:1000};}
 const calls=[];const page={url:()=> 'about:blank',isClosed:()=>false,_client:()=>({send:async(name,args)=>{calls.push([name,args]);if(failBuffer)throw Error('BUFFER_UNSUPPORTED');}}),setRequestInterception:async v=>{calls.push(['interception',v]);},on:()=>{}};
 const browser={close:async()=>{calls.push(['close']);}};
 return {calls,open:()=>createScopedBrowserDriver({manifest,page,browser,fileRoot:process.cwd(),active:()=>true})};
}
test('upload confirmation enables bounded durable response storage before navigation',async()=>{
 const p=driverUploadProbe();const d=await p.open();assert.deepEqual(p.calls,[['Network.configureDurableMessages',{maxTotalBufferSize:8388608,maxResourceBufferSize:524288}],['interception',true]]);await d.close();
});
test('unsupported durable response storage fails closed before any upload',async()=>{
 const p=driverUploadProbe({failBuffer:true});await assert.rejects(p.open(),/BUFFER_UNSUPPORTED/);assert.deepEqual(p.calls,[['Network.configureDurableMessages',{maxTotalBufferSize:8388608,maxResourceBufferSize:524288}],['close']]);
});
test('ordinary browser plans do not require durable response storage',async()=>{
 const p=driverUploadProbe({confirmation:false});const d=await p.open();assert.deepEqual(p.calls,[['interception',true]]);await d.close();
});
