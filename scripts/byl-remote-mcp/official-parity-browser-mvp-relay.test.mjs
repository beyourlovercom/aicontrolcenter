import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createBrowserAgentRelay,BROWSER_AGENT_NAMES} from './agent-release-v1/browser-approved-agent-relay.mjs';
import {createBrowserPlanQuery,BROWSER_PLAN_STATUS,hashBrowserResults,verifyBrowserReceipt} from './browser-approved-submit.mjs';
const requestId='a'.repeat(32),principalHash='b'.repeat(64),requestDigest='c'.repeat(64);
test('signed completed results detect tampering and status is scoped to the requester',async()=>{
 const keys=generateKeyPairSync('ed25519'),results=[{step:0,name:'desktop_status',result:{ok:true}}];
 const body={v:1,event:'COMPLETED',id:requestId,requestDigest,principalHash,device:'007windows',session:1,step:-1,resultDigest:hashBrowserResults(results),at:Date.now()};
 const receipt={body,sig:sign(null,Buffer.from(JSON.stringify(body)),keys.privateKey).toString('base64')};
 assert.equal(verifyBrowserReceipt({receipt,publicKey:keys.publicKey,requestId,principalHash,results}),true);
 assert.equal(verifyBrowserReceipt({receipt,publicKey:keys.publicKey,requestId,principalHash,results:[{step:0,result:{ok:false}}]}),false);
 const query=createBrowserPlanQuery({principal:{kind:'cloudflare-access',canOperate:true,subjectHash:principalHash},canExposeRemoteCall:()=>true,authorizeRemoteCall:(_p,_d,name,args)=>({name,arguments:args}),auditOperation:()=>true,receiptPublicKey:keys.publicKey,agentCall:async(d,n,args)=>{assert.equal(d,'007windows');assert.equal(n,BROWSER_AGENT_NAMES[1]);assert.equal(args.principalHash,principalHash);return {result:{receipt,results}};}});
 assert.equal((await query('007windows',BROWSER_PLAN_STATUS,{requestId})).state,'COMPLETED');
 await assert.rejects(()=>query('007windows',BROWSER_PLAN_STATUS,{requestId:'d'.repeat(32)}));
});
test('native relay uses only fixed executable mode, preserves pending and terminal, denies other requester',async()=>{
 let child;const pending={body:{event:'PENDING',id:requestId,principalHash}},terminal={receipt:{body:{event:'REVOKED',id:requestId,principalHash}},results:[]};
 const relay=createBrowserAgentRelay({executable:'/synthetic/BrowserCompanion.V1.exe',spawnImpl:(exe,args,opts)=>{assert.equal(exe,'/synthetic/BrowserCompanion.V1.exe');assert.deepEqual(args,['--relay']);assert.equal(opts.shell,false);child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();child.killed=false;child.kill=()=>{child.killed=true;child.emit('close',0);};child.stdin.on('data',()=>{queueMicrotask(()=>child.stdout.write(JSON.stringify(pending)+'\n'));});return child;}});
 try{const response=await relay.callTool({name:BROWSER_AGENT_NAMES[0],arguments:{envelope:{body:{id:requestId,principalHash,device:'007windows',session:1,expires:Date.now()+10000}}}});assert.deepEqual(response,pending);
 await assert.rejects(()=>relay.callTool({name:BROWSER_AGENT_NAMES[1],arguments:{id:requestId,principalHash:'d'.repeat(64)}}));
 child.stdout.write(JSON.stringify(terminal)+'\n');assert.deepEqual(await relay.callTool({name:BROWSER_AGENT_NAMES[1],arguments:{id:requestId,principalHash}}),terminal);
 }finally{relay.close();}
});

test('per-device query verifies the expected identity and unique public key, not another device receipt',async()=>{
 const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),results=[{step:0,name:'desktop_status',result:{ok:true}}];
 const body={v:1,event:'COMPLETED',id:requestId,requestDigest,principalHash,device:'windows',session:1,step:-1,resultDigest:hashBrowserResults(results),at:Date.now()};
 const receipt={body,sig:sign(null,Buffer.from(JSON.stringify(body)),a.privateKey).toString('base64')};
 assert.equal(verifyBrowserReceipt({receipt,publicKey:a.publicKey,requestId,principalHash,results,deviceId:'windows'}),true);
 assert.equal(verifyBrowserReceipt({receipt,publicKey:a.publicKey,requestId,principalHash,results,deviceId:'007windows'}),false);
 assert.equal(verifyBrowserReceipt({receipt,publicKey:b.publicKey,requestId,principalHash,results,deviceId:'windows'}),false);
 let calls=0;
 const query=createBrowserPlanQuery({principal:{kind:'cloudflare-access',canOperate:true,subjectHash:principalHash},canExposeRemoteCall:()=>true,authorizeRemoteCall:(_p,_d,name,args)=>({name,arguments:args}),auditOperation:()=>true,enabledDeviceIds:['windows','007windows'],receiptPublicKeyForDevice:id=>id==='windows'?a.publicKey:b.publicKey,agentCall:async()=>{calls++;return {receipt,results};}});
 assert.equal((await query('windows',BROWSER_PLAN_STATUS,{requestId})).state,'COMPLETED');
 await assert.rejects(()=>query('007windows',BROWSER_PLAN_STATUS,{requestId}));
 await assert.rejects(()=>query('pairdoll-windows',BROWSER_PLAN_STATUS,{requestId}));
 assert.equal(calls,2);
});
test('new Windows relay rejects a different signed device before launching any child',async()=>{
 const relay=createBrowserAgentRelay({executable:'/synthetic/BrowserCompanion.V1.exe',deviceId:'windows',spawnImpl:()=>{throw Error('MUST_NOT_SPAWN');}});
 try{await assert.rejects(()=>relay.callTool({name:BROWSER_AGENT_NAMES[0],arguments:{envelope:{body:{id:requestId,principalHash,device:'007windows',session:1,expires:Date.now()+10000}}}}),/BROWSER_AGENT_RELAY_DENIED/);}
 finally{relay.close();}
});
