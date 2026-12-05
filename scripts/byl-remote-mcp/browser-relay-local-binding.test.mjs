import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {forwardBrowserRelayCall,localBrowserRelayConfig,startLocalBrowserRelay} from './browser-relay-local-binding.mjs';
import {BROWSER_AGENT_NAMES} from './agent-release-v1/browser-approved-agent-relay.mjs';
const headers={'x-byl-timestamp':'1796460000000','x-byl-signature':'A'.repeat(86)+'==','authorization':'must-not-forward'};
const body=Buffer.from('{"name":"desktop_get_signed_plan_result","arguments":{"id":"fixture"}}');
test('forward only exact three internal names to fixed loopback, preserving signed bytes and headers',async()=>{
 for(const name of BROWSER_AGENT_NAMES){
  const b=Buffer.from(JSON.stringify({name,arguments:{}}));
  const result=await forwardBrowserRelayCall({body:b,headers,fetchImpl:async(url,options)=>{
   assert.equal(url,'http://127.0.0.1:8792/v1/call');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');
   assert.equal(options.body,b);assert.equal(options.headers['x-byl-signature'],headers['x-byl-signature']);assert(!('authorization' in options.headers));
   return new Response('{"result":{"state":"PENDING"}}',{status:200});
  }});assert.deepEqual(result,{status:200,body:{result:{state:'PENDING'}}});
 }
});
test('legacy tools, unknown fields, unsigned and oversized requests never forward',async()=>{
 let calls=0;const f=async()=>{calls++;return new Response('{}')};
 for(const b of [Buffer.from('{"name":"start_process","arguments":{}}'),Buffer.from('{"name":"desktop_get_signed_plan_result","arguments":{},"target":"other"}'),Buffer.alloc(65537),Buffer.from('invalid')])
  await assert.rejects(forwardBrowserRelayCall({body:b,headers,fetchImpl:f}),/BROWSER_LOCAL_BINDING_DENIED/);
 await assert.rejects(forwardBrowserRelayCall({body,headers:{},fetchImpl:f}),/BROWSER_LOCAL_BINDING_DENIED/);assert.equal(calls,0);
});
test('preserves failed HTTP status and rejects malformed/oversize responses',async()=>{
 assert.deepEqual(await forwardBrowserRelayCall({body,headers,fetchImpl:async()=>new Response('{"errorCode":"DC_AGENT_SIGNATURE_INVALID"}',{status:401})}),{status:401,body:{errorCode:'DC_AGENT_SIGNATURE_INVALID'}});
 for(const value of ['not-json','[]','x'.repeat(65537)])await assert.rejects(forwardBrowserRelayCall({body,headers,fetchImpl:async()=>new Response(value)}),/BROWSER_LOCAL_BINDING_DENIED/);
});
test('service cannot take external listener, peer, port or legacy tool allowlist from environment',async()=>{
 const env=Object.fromEntries(['DC_AGENT_MCP_ENTRY_FILE','DC_AGENT_AUDIT_FILE','DC_AGENT_GATEWAY_PUBLIC_KEY_FILE','DC_AGENT_BROWSER_COMPANION_EXE'].map(k=>[k,resolve(k)]));
 Object.assign(env,{DC_AGENT_LISTEN_HOST:'0.0.0.0',DC_AGENT_GATEWAY_PEER:'external',DC_AGENT_LISTEN_PORT:'8791',DC_AGENT_ALLOWED_TOOLS_JSON:'["start_process"]'});
 const expected=localBrowserRelayConfig(env);
 assert.equal(expected.DC_AGENT_LISTEN_HOST,'127.0.0.1');assert.equal(expected.DC_AGENT_GATEWAY_PEER,'127.0.0.1');assert.equal(expected.DC_AGENT_LISTEN_PORT,'8792');assert.deepEqual(JSON.parse(expected.DC_AGENT_ALLOWED_TOOLS_JSON),BROWSER_AGENT_NAMES);
 const result=await startLocalBrowserRelay({env,start:async({env:cfg})=>{assert.deepEqual(cfg,expected);return 'fixed';}});assert.equal(result,'fixed');
});


test('real Agent protocol independently verifies forwarded original Gateway signature and rejects replay',async()=>{
 const {createServer}=await import('node:http');
 const {generateKeyPairSync,createHash,sign}=await import('node:crypto');
 const {createAgentHandler}=await import('./agent-release-v1/agent-core.mjs');
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 let called=0;
 const server=createServer(createAgentHandler({publicKey,allowedPeer:'127.0.0.1',allowedTools:[...BROWSER_AGENT_NAMES],listTools:async()=>({tools:[]}),callTool:async()=>{called++;return {state:'PENDING'};},auditEvent:async()=>{}}));
 await new Promise((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok)});
 try{
  const stamp=String(Date.now()),digest=createHash('sha256').update(body).digest('hex');
  const h={'x-byl-timestamp':stamp,'x-byl-signature':sign(null,Buffer.from('POST\n/v1/call\n'+stamp+'\n'+digest),privateKey).toString('base64')};
  const fetchImpl=(url,options)=>{assert.equal(url,'http://127.0.0.1:8792/v1/call');return fetch('http://127.0.0.1:'+server.address().port+'/v1/call',options)};
  assert.equal((await forwardBrowserRelayCall({body,headers:h,fetchImpl})).status,200);
  assert.equal((await forwardBrowserRelayCall({body,headers:h,fetchImpl})).status,409);
  assert.equal((await forwardBrowserRelayCall({body:Buffer.from('{"name":"desktop_get_signed_plan_result","arguments":{"id":"tamper"}}'),headers:h,fetchImpl})).status,401);
  assert.equal(called,1);
 }finally{await new Promise(r=>server.close(r));}
});
