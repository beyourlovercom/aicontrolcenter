import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';import {PassThrough} from 'node:stream';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {z} from 'zod';
import {createCredentialFreeOAuthToolSurface} from './official-parity-oauth-runtime-surface.mjs';
import {issueMaintenanceRequest,verifyMaintenanceRequest,createMaintenanceReceipt} from './current-user-maintenance-contract.mjs';
import {createMaintenanceRequestRegistry,MAINTENANCE_PUBLIC_NAMES,MAINTENANCE_QUERY,MAINTENANCE_CANCEL} from './current-user-maintenance-gateway.mjs';
import {createMaintenanceAgentRelay,MAINTENANCE_AGENT_NAMES} from './current-user-maintenance-relay.mjs';
const principal={kind:'cloudflare-access',canOperate:true,subjectHash:'a'.repeat(64)};
const deviceId='pairdoll-windows';
const req=(name,args={},device=deviceId)=>({deviceId:device,name,arguments:args});
function fixture(t,{enabled=true,who=principal,auditOK=true,denyName,badPending=false,badTerminal=false}={}){
 const gateway=generateKeyPairSync('ed25519'),receipt=generateKeyPairSync('ed25519');
 const root=realpathSync(mkdtempSync(join(tmpdir(),'byl-maintenance-registry-')));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const registry=createMaintenanceRequestRegistry(root),calls=[],audit=[],requests=new Map();
 const policy={v:1,enabled:true,device:deviceId,session:1,principalHash:principal.subjectHash,userBinding:'b'.repeat(64),actions:['maintenance_status','maintenance_browser_diagnose'],releaseDigest:'',validUntil:Date.now()+86400000};
 const make=(request,event,resultCode)=>createMaintenanceReceipt({request,event,resultCode,receiptKey:receipt.privateKey});
 const input={McpServer,z,principal:who,canExposeRemoteCall:()=>true,
 authorizeRemoteCall:(_p,_d,name,args)=>{if(name===denyName)throw Error('POLICY');return {name,arguments:args};},
 auditLegacyOperation:r=>{audit.push(r);return auditOK;},auditOperation:()=>true,
 agentGet:async()=>({tools:[{name:'read_file'},{name:MAINTENANCE_AGENT_NAMES[0]},{name:'maintenance_status'}]}),
 listAuthorizedRemoteToolNames:()=>['read_file',...MAINTENANCE_PUBLIC_NAMES,...MAINTENANCE_AGENT_NAMES],
 env:{BYL_MCP_OPERATOR_DISCOVERY_FILTER_ENABLED:'1',BYL_MCP_USER_MAINTENANCE_ENABLED:enabled?'1':'0'},
 maintenanceBindings:{resolvePolicy:()=>policy,signingKey:gateway.privateKey,receiptPublicKey:receipt.publicKey,...registry},
 agentCall:async(d,name,a)=>{
  calls.push({d,name,a});
  if(name===MAINTENANCE_AGENT_NAMES[0]){
   const checked=verifyMaintenanceRequest(a.envelope,{policy,publicKey:gateway.publicKey,localUserBinding:policy.userBinding,localSession:1,localUnlocked:true});
   requests.set(checked.body.id,checked);
   const p=make(checked,'PENDING','REQUEST_ACCEPTED');if(badPending)p.sig='bad';return {result:p};
  }
  if(name===MAINTENANCE_AGENT_NAMES[1]){
   const r=requests.get(a.id),p=make(r,'COMPLETED',r.body.action==='maintenance_status'?'STATUS_OK':'BROWSER_LAUNCH_PASS');
   if(badTerminal)p.body.resultCode='BROWSER_REPAIR_PASS';return {result:{receipt:p}};
  }
  if(name===MAINTENANCE_AGENT_NAMES[2])return {result:{id:a.id,state:'CANCEL_REQUESTED_UNVERIFIED'}};
  return {result:'legacy'};
 }};
 return {input,calls,audit,registry,policy,gateway,receipt,requests};
}
async function withClient(f,fn){
 const {server}=createCredentialFreeOAuthToolSurface(f.input),[a,b]=InMemoryTransport.createLinkedPair();
 const client=new Client({name:'maintenance-contract-test',version:'1.0.0'},{capabilities:{}});
 await server.connect(b);await client.connect(a);try{return await fn(client);}finally{await client.close();await server.close();}
}
const call=(c,r)=>c.callTool({name:'remote_call',arguments:r});
const result=r=>JSON.parse(r.content[0].text);
const names=async(c,device)=>result(await c.callTool({name:'remote_list_tools',arguments:{deviceId:device}})).tools.map(t=>t.name);
test('real MCP SDK signs scoped request, verifies pending and terminal, durable registry retains exact digest',async t=>{
 const f=fixture(t);
 await withClient(f,async c=>{
  const p=result(await call(c,req('maintenance_status')));
  assert.equal(p.state,'PENDING');assert.equal(p.executionCompleted,false);
  assert.equal(f.registry.readRequest(p.requestId).requestDigest,p.receipt.body.requestDigest);
  const out=result(await call(c,req(MAINTENANCE_QUERY,{requestId:p.requestId})));
  assert.equal(out.state,'COMPLETED');assert.equal(out.receipt.body.resultCode,'STATUS_OK');
  assert.equal(f.calls[0].name,MAINTENANCE_AGENT_NAMES[0]);assert.equal(f.calls[1].name,MAINTENANCE_AGENT_NAMES[1]);
  const cancel=result(await call(c,req(MAINTENANCE_CANCEL,{requestId:p.requestId})));
  assert.equal(cancel.state,'CANCEL_REQUESTED_UNVERIFIED');
 });
});
test('default off hides public/internal maintenance names and rejects dispatch, preserves legacy call',async t=>{
 const f=fixture(t,{enabled:false});
 await withClient(f,async c=>{
  assert.deepEqual(await names(c,deviceId),['read_file']);
  for(const name of [...MAINTENANCE_PUBLIC_NAMES,...MAINTENANCE_AGENT_NAMES])assert.equal((await call(c,req(name))).isError,true);
  assert.equal(f.calls.length,0);assert.equal((await call(c,req('read_file',{path:'fixture'}))).content[0].text,'legacy');
 });
});
test('only enrolled device and OAuth operator see public wrappers, no internal names',async t=>{
 for(const who of [principal,{kind:'internal',canOperate:true},{...principal,canOperate:false}]){
  const f=fixture(t,{who});await withClient(f,async c=>{
   const n=await names(c,deviceId);
   if(who===principal)assert.deepEqual(n,['read_file',...MAINTENANCE_PUBLIC_NAMES]);
   else assert(n.every(x=>!MAINTENANCE_PUBLIC_NAMES.includes(x)&&!MAINTENANCE_AGENT_NAMES.includes(x)));
   assert((await names(c,'windows')).every(x=>!MAINTENANCE_PUBLIC_NAMES.includes(x)&&!MAINTENANCE_AGENT_NAMES.includes(x)));
  });
 }
});
test('wrong device, direct internal names, shell fields, unknown request and nonenrolled repair denied before delegation',async t=>{
 const f=fixture(t);
 await withClient(f,async c=>{
  for(const r of [req('maintenance_status',{},'windows'),req('maintenance_status',{command:'whoami'}),req('maintenance_browser_diagnose',{path:'C:\\Windows'}),req('maintenance_browser_repair'),req(MAINTENANCE_AGENT_NAMES[0]),req(MAINTENANCE_QUERY,{requestId:'f'.repeat(32)})])assert.equal((await call(c,r)).isError,true);
  assert.equal(f.calls.length,0);
 });
});
test('denied operator, internal bearer, unavailable audit and wrong principal never delegate',async t=>{
 for(const opts of [{who:{kind:'internal',canOperate:true}},{who:{...principal,canOperate:false}},{who:{...principal,subjectHash:'f'.repeat(64)}},{auditOK:false},{denyName:'maintenance_status'}]){
  const f=fixture(t,opts);await withClient(f,async c=>{assert.equal((await call(c,req('maintenance_status'))).isError,true);assert.equal(f.calls.length,0);});
 }
});
test('tampered pending or terminal receipt is not reported as success',async t=>{
 const a=fixture(t,{badPending:true});await withClient(a,async c=>{assert.equal((await call(c,req('maintenance_status'))).isError,true);assert.equal(a.calls.length,1);});
 const b=fixture(t,{badTerminal:true});await withClient(b,async c=>{const p=result(await call(c,req('maintenance_status')));assert.equal((await call(c,req(MAINTENANCE_QUERY,{requestId:p.requestId}))).isError,true);});
});
test('enabled flag requires exact private dependencies and discovery filter',t=>{
 const f=fixture(t);delete f.input.maintenanceBindings;assert.throws(()=>createCredentialFreeOAuthToolSurface(f.input));
 const g=fixture(t);g.input.env.BYL_MCP_OPERATOR_DISCOVERY_FILTER_ENABLED='0';assert.throws(()=>createCredentialFreeOAuthToolSurface(g.input));
});
test('relay fixed executable hash, mode and requester binding; unsigned frame never interpreted as terminal',async t=>{
 const f=fixture(t),root=realpathSync(mkdtempSync(join(tmpdir(),'byl-relay-test-')));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const exe=join(root,'BrowserCompanion.V1.exe'),bytes=Buffer.from('nonexecutable fixture');writeFileSync(exe,bytes);
 const sha=createHash('sha256').update(bytes).digest('hex');
 const e=issueMaintenanceRequest({principal,policy:f.policy,action:'maintenance_status',signingKey:f.gateway.privateKey});
 const r=verifyMaintenanceRequest(e,{policy:f.policy,publicKey:f.gateway.publicKey,localUserBinding:f.policy.userBinding,localSession:1,localUnlocked:true});
 let child,spawns=0;
 const relay=createMaintenanceAgentRelay({executable:exe,executableSha256:sha,resultDir:root,spawnImpl:(p,args,opt)=>{
  spawns++;assert.equal(p,exe);assert.deepEqual(args,['--maintenance-relay']);assert.equal(opt.shell,false);
  child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();
  child.killed=false;child.kill=()=>{child.killed=true;child.emit('close',0);};
  child.stdin.on('data',()=>queueMicrotask(()=>child.stdout.write(JSON.stringify(createMaintenanceReceipt({request:r,event:'PENDING',resultCode:'REQUEST_ACCEPTED',receiptKey:f.receipt.privateKey}))+'\n')));
  return child;
 }});t.after(()=>relay.close());
 await assert.rejects(relay.callTool({name:MAINTENANCE_AGENT_NAMES[0],arguments:{envelope:{...e,body:{...e.body,device:'windows'}}}}));
 assert.equal(spawns,0);
 const p=await relay.callTool({name:MAINTENANCE_AGENT_NAMES[0],arguments:{envelope:e}});assert.equal(p.body.event,'PENDING');
 await assert.rejects(relay.callTool({name:MAINTENANCE_AGENT_NAMES[1],arguments:{id:e.body.id,principalHash:'f'.repeat(64)}}));
 const terminal=createMaintenanceReceipt({request:r,event:'COMPLETED',resultCode:'STATUS_OK',receiptKey:f.receipt.privateKey});
 writeFileSync(join(root,e.body.id+'.json'),JSON.stringify(terminal));
 child.stdout.write(JSON.stringify({receipt:terminal})+'\n');
 assert.equal((await relay.callTool({name:MAINTENANCE_AGENT_NAMES[1],arguments:{id:e.body.id,principalHash:principal.subjectHash}})).receipt.body.event,'COMPLETED');
 const restarted=createMaintenanceAgentRelay({executable:exe,executableSha256:sha,resultDir:root,spawnImpl:()=>{throw Error('MUST_NOT_SPAWN');}});
 t.after(()=>restarted.close());
 assert.deepEqual(await restarted.callTool({name:MAINTENANCE_AGENT_NAMES[1],arguments:{id:e.body.id,principalHash:principal.subjectHash}}),{receipt:terminal});
 await assert.rejects(restarted.callTool({name:MAINTENANCE_AGENT_NAMES[1],arguments:{id:e.body.id,principalHash:'f'.repeat(64)}}));
 writeFileSync(exe,'tampered fixture');
 await assert.rejects(relay.callTool({name:MAINTENANCE_AGENT_NAMES[0],arguments:{envelope:e}}));assert.equal(spawns,1);
});
