// D6 deployment-only binding: reuse the existing signed Agent protocol and
// native relay. No public listener, new tools, or caller-selected destination.
import {isAbsolute} from 'node:path';
import {createServer} from 'node:http';
import {readFile,appendFile} from 'node:fs/promises';
import {createAgentHandler} from './agent-release-v1/agent-core.mjs';
import {BROWSER_AGENT_NAMES,createBrowserAgentRelay} from './agent-release-v1/browser-approved-agent-relay.mjs';
const PORT='8792',URL='http://127.0.0.1:8792/v1/call',MAX=65536;
const denied=()=>{throw Error('BROWSER_LOCAL_BINDING_DENIED');};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export async function forwardBrowserRelayCall({body,headers,fetchImpl=fetch}={}){
 if(!Buffer.isBuffer(body)||body.length===0||body.length>MAX||
    typeof headers?.['x-byl-timestamp']!=='string'||!/^[0-9]{13}$/.test(headers['x-byl-timestamp'])||
    typeof headers?.['x-byl-signature']!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(headers['x-byl-signature'])||typeof fetchImpl!=='function')denied();
 let input;try{input=JSON.parse(body.toString('utf8'));}catch{denied();}
 if(!exact(input,['name','arguments'])||!BROWSER_AGENT_NAMES.includes(input.name)||!plain(input.arguments))denied();
 // Never reserialize or sign: the Session 0 Agent independently verifies
 // the original Gateway signature and the same exact request body.
 const r=await fetchImpl(URL,{method:'POST',redirect:'error',headers:{
  'content-type':'application/json','x-byl-timestamp':headers['x-byl-timestamp'],'x-byl-signature':headers['x-byl-signature']
 },body,signal:AbortSignal.timeout(30000)});
 if(!Number.isInteger(r?.status)||r.status<200||r.status>599||!r.body)denied();
 const chunks=[];let count=0;
 for await(const chunk of r.body){const b=Buffer.from(chunk);count+=b.length;if(count>MAX)denied();chunks.push(b);}
 let result;try{result=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{denied();}
 if(!plain(result))denied();
 return {status:r.status,body:result};
}
export function localBrowserRelayConfig(env=process.env){
 const files=['DC_AGENT_MCP_ENTRY_FILE','DC_AGENT_AUDIT_FILE','DC_AGENT_GATEWAY_PUBLIC_KEY_FILE','DC_AGENT_BROWSER_COMPANION_EXE'];
 if(files.some(k=>typeof env[k]!=='string'||!isAbsolute(env[k])||env[k].includes('\0')))denied();
 return Object.freeze({...Object.fromEntries(files.map(k=>[k,env[k]])),DC_AGENT_LISTEN_HOST:'127.0.0.1',
  DC_AGENT_GATEWAY_PEER:'127.0.0.1',DC_AGENT_LISTEN_PORT:PORT,DC_AGENT_ALLOWED_TOOLS_JSON:JSON.stringify(BROWSER_AGENT_NAMES)});
}
async function startFixedAgent({env}){
 if(process.platform!=='win32')denied();
 const publicKey=await readFile(env.DC_AGENT_GATEWAY_PUBLIC_KEY_FILE,'utf8');
 const relay=createBrowserAgentRelay({executable:env.DC_AGENT_BROWSER_COMPANION_EXE});
 let server;
 try{
  server=createServer(createAgentHandler({publicKey,allowedPeer:'127.0.0.1',
   allowedTools:[...BROWSER_AGENT_NAMES],listTools:async()=>({tools:relay.listTools()}),
   callTool:call=>relay.callTool(call),auditEvent:async record=>{
    try{await appendFile(env.DC_AGENT_AUDIT_FILE,JSON.stringify({ts:new Date().toISOString(),...record})+'\n',{encoding:'utf8',mode:0o600,flag:'a'});}
    catch(e){relay.close();throw e;}
   }}));
  await new Promise((ok,bad)=>{server.once('error',bad);server.listen(Number(PORT),'127.0.0.1',()=>{server.off('error',bad);ok();});});
 }catch(e){relay.close();server?.close();throw e;}
 const close=()=>{relay.close();return new Promise(ok=>server.close(ok));};
 process.once('SIGINT',close);process.once('SIGTERM',close);
 return {close};
}
export async function startLocalBrowserRelay({env=process.env,start=startFixedAgent}={}){
 // No ordinary Desktop Commander SDK process or npm imports in Session 0.
 return start({env:localBrowserRelayConfig(env)});
}
