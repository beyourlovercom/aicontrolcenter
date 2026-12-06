import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {z} from 'zod';
import {createCredentialFreeOAuthToolSurface} from './official-parity-oauth-runtime-surface.mjs';
import {BROWSER_PLAN_TOOL,BROWSER_PLAN_AGENT_TOOL,verifyBrowserPlanEnvelope} from './browser-approved-submit.mjs';
import {BROWSER_TOOLS} from './browser-approved-plan.mjs';
function fixture({enabled=true,principal,denyTool,auditOK=true,badReceipt=false}={}){
 const g=generateKeyPairSync('ed25519'),d=generateKeyPairSync('ed25519'),calls=[],audit=[];
 const scope={device:'007windows',planId:'approved',resourceDigest:'c'.repeat(64),tools:BROWSER_TOOLS,pages:['page'],targets:{home:'https://example.test/approved'},elements:{browser_click:['button'],browser_type:['field'],browser_upload_file:['upload']},texts:['message'],files:['f1','f2','f3','f4','f5'],conditions:['ready']};
 const operations=[
 {name:'desktop_status',arguments:{}},{name:'browser_list_tabs',arguments:{}},{name:'browser_navigate',arguments:{pageId:'page',targetId:'home'}},{name:'browser_type',arguments:{pageId:'page',elementId:'field',textId:'message'}},{name:'browser_click',arguments:{pageId:'page',elementId:'button'}},{name:'browser_wait',arguments:{pageId:'page',conditionId:'ready',timeoutMs:1000}},{name:'browser_upload_file',arguments:{pageId:'page',elementId:'upload',fileIds:scope.files}},{name:'browser_get_page',arguments:{pageId:'page'}},{name:'desktop_screenshot',arguments:{pageId:'page'}}];
 const input={McpServer,z,principal:principal||{kind:'cloudflare-access',canOperate:true,subjectHash:'a'.repeat(64)},agentGet:async()=>({tools:[]}),canExposeRemoteCall:()=>true,
 authorizeRemoteCall:(_p,_device,name,args)=>{if(name===denyTool)throw Error('POLICY_DENIED');return {name,arguments:args};},
 auditLegacyOperation:r=>{audit.push(r);return auditOK;},auditOperation:()=>true,
 agentCall:async(device,name,args)=>{calls.push({device,name,args});if(name!==BROWSER_PLAN_AGENT_TOOL)return {result:'legacy'};
 const checked=verifyBrowserPlanEnvelope(args.envelope,{scope,publicKey:g.publicKey});const body={event:'PENDING',id:args.envelope.body.id,requestDigest:checked.requestDigest};const sig=sign(null,Buffer.from(JSON.stringify(body)),d.privateKey).toString('base64');return {body,sig:badReceipt?'bad':sig};},
 browserPlanBindings:{resolveScope:({planId})=>planId===scope.planId?scope:null,signingKey:g.privateKey,verifyPendingReceipt:({envelope,reply,requestDigest})=>reply?.body?.event==='PENDING'&&reply.body.id===envelope.body.id&&reply.body.requestDigest===requestDigest&&verify(null,Buffer.from(JSON.stringify(reply.body)),d.publicKey,Buffer.from(reply.sig,'base64'))},
 listAuthorizedRemoteToolNames:()=>[],
 env:{BYL_MCP_BROWSER_MVP_ENABLED:enabled?'1':'0',BYL_MCP_OPERATOR_DISCOVERY_FILTER_ENABLED:enabled?'1':'0'}};
 return {input,calls,audit,scope,operations,g};
}
async function withClient(f,fn){const {server}=createCredentialFreeOAuthToolSurface(f.input);const [a,b]=InMemoryTransport.createLinkedPair();const client=new Client({name:'browser-mvp-contract',version:'1.0.0'},{capabilities:{}});await server.connect(b);await client.connect(a);try{return await fn(client);}finally{await client.close();await server.close();}}
const request=(f,extra={})=>({deviceId:'007windows',name:BROWSER_PLAN_TOOL,arguments:{planId:'approved',operations:f.operations,...extra}});
const call=(c,args)=>c.callTool({name:'remote_call',arguments:args});
test('existing SDK remote_call signs exact principal and plan, verifies pending receipt, does not claim execution',async()=>{const f=fixture();await withClient(f,async c=>{const out=await call(c,request(f));assert.notEqual(out.isError,true);const result=JSON.parse(out.content[0].text);assert.equal(result.state,'PENDING');assert.equal(result.executionAuthorized,false);assert.equal(result.operationCount,9);assert.equal(f.calls.length,1);const e=f.calls[0].args.envelope;assert.equal(e.body.principalHash,'a'.repeat(64));assert.equal(f.calls[0].name,BROWSER_PLAN_AGENT_TOOL);assert.equal(f.audit.length,10);assert.throws(()=>verifyBrowserPlanEnvelope({...e,body:{...e.body,principalHash:'b'.repeat(64)}},{scope:f.scope,publicKey:f.g.publicKey}));assert.throws(()=>verifyBrowserPlanEnvelope(e,{scope:{...f.scope,resourceDigest:'d'.repeat(64)},publicKey:f.g.publicKey}));});});
test('default OFF preserves legacy and denies new plan/internal entrypoint',async()=>{const f=fixture({enabled:false});await withClient(f,async c=>{assert.equal((await call(c,request(f))).isError,true);assert.equal((await call(c,{deviceId:'007windows',name:BROWSER_PLAN_AGENT_TOOL,arguments:{}})).isError,true);const out=await call(c,{deviceId:'007windows',name:'get_file_info',arguments:{path:'fixture'}});assert.notEqual(out.isError,true);assert.equal(f.calls.length,1);});});
test('wrong device, client-supplied identity and direct tool denied before delegation',async()=>{const f=fixture();await withClient(f,async c=>{for(const r of [{...request(f),deviceId:'windows'},request(f,{principalHash:'b'.repeat(64)}),{deviceId:'007windows',name:'browser_click',arguments:{pageId:'page',elementId:'button'}},{deviceId:'007windows',name:BROWSER_PLAN_AGENT_TOOL,arguments:{}}])assert.equal((await call(c,r)).isError,true);assert.equal(f.calls.length,0);});});
test('internal/read-only, denied operation and unavailable audit never delegate',async()=>{for(const opt of [{principal:{kind:'internal',canOperate:true}},{principal:{kind:'cloudflare-access',canOperate:false,subjectHash:'a'.repeat(64)}},{denyTool:'browser_upload_file'},{auditOK:false}]){const f=fixture(opt);await withClient(f,async c=>{assert.equal((await call(c,request(f))).isError,true);assert.equal(f.calls.length,0);});}});
test('unverified receipt is not reported as approval or pending success',async()=>{const f=fixture({badReceipt:true});await withClient(f,async c=>{assert.equal((await call(c,request(f))).isError,true);assert.equal(f.calls.length,1);});});
test('feature on requires trusted dependencies at construction',()=>{const f=fixture();delete f.input.browserPlanBindings;assert.throws(()=>createCredentialFreeOAuthToolSurface(f.input),/BROWSER_MVP_BINDINGS_REQUIRED/);});

test('current-user mode discovers only authorized plan wrappers, never native internal names',async()=>{
 for(const option of [{enabled:true},{enabled:false},{principal:{kind:'internal',canOperate:true}},{principal:{kind:'cloudflare-access',canOperate:false,subjectHash:'a'.repeat(64)}}]){
  const f=fixture(option);f.input.env.BYL_MCP_OPERATOR_DISCOVERY_FILTER_ENABLED='1';
  f.input.agentGet=async()=>({tools:[{name:'read_file'},{name:'desktop_submit_signed_plan'}]});
  f.input.listAuthorizedRemoteToolNames=()=>['read_file','desktop_execute_plan','desktop_plan_status','desktop_plan_cancel'];
  await withClient(f,async c=>{
   const r=await c.callTool({name:'remote_list_tools',arguments:{deviceId:'007windows'}});
   const names=JSON.parse(r.content[0].text).tools.map(t=>t.name);
   if(option.principal?.kind==='internal'){assert.deepEqual(names,['read_file','desktop_submit_signed_plan']);return;}
   if(option.principal?.canOperate===false){assert.deepEqual(names,[]);return;}
   assert.deepEqual(names,option.enabled===false?['read_file']:['read_file','desktop_execute_plan','desktop_plan_status','desktop_plan_cancel']);
   const other=await c.callTool({name:'remote_list_tools',arguments:{deviceId:'windows'}});
   assert.deepEqual(JSON.parse(other.content[0].text).tools.map(t=>t.name),['read_file']);
  });
 }
});

test('browser release requires scoped discovery flag',()=>{const f=fixture();f.input.env.BYL_MCP_OPERATOR_DISCOVERY_FILTER_ENABLED='0';assert.throws(()=>createCredentialFreeOAuthToolSurface(f.input),/BROWSER_MVP_DISCOVERY_REQUIRED/);});

test('additional Windows discovery requires explicit enabled-device binding; cross-device scope cannot dispatch',async()=>{
 const f=fixture();f.input.browserPlanBindings.enabledDeviceIds=['007windows','windows'];
 f.input.listAuthorizedRemoteToolNames=()=>['desktop_execute_plan','desktop_plan_status','desktop_plan_cancel'];
 await withClient(f,async c=>{
  const names=async id=>JSON.parse((await c.callTool({name:'remote_list_tools',arguments:{deviceId:id}})).content[0].text).tools.map(t=>t.name);
  assert.deepEqual(await names('windows'),['desktop_execute_plan','desktop_plan_status','desktop_plan_cancel']);
  assert.deepEqual(await names('pairdoll-windows'),[]);
  assert.equal((await call(c,{...request(f),deviceId:'windows'})).isError,true);
  assert.equal(f.calls.length,0);
 });
});
test('enrollment list rejects unknown or duplicate device identifiers',()=>{
 for(const ids of [['china-mac'],['windows','windows'],[],['unknown']]){
  const f=fixture();f.input.browserPlanBindings.enabledDeviceIds=ids;
  assert.throws(()=>createCredentialFreeOAuthToolSurface(f.input),/BROWSER_DEVICE_BINDING_DENIED/);
 }
});
