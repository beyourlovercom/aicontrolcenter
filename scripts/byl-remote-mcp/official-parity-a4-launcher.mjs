/**
 * A4.1 private-config bootstrap and controlled OAuth listener.
 *
 * PUBLIC SOURCE — no passwords, private endpoints, key material or machine
 * paths. The live service owner supplies a trusted manifest through an
 * already-authorized private launchd environment, never through ChatGPT.
 *
 * Not executed by imports; only explicit launchA4OAuthService() binds a port.
 * Never touches Agent processes, Cloudflare, orders or device state.
 */
import {readFileSync,statSync,appendFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {createMcpExpressApp} from '@modelcontextprotocol/sdk/server/express.js';
import * as z from 'zod';
import {createCredentialFreeOAuthHttpRuntime} from './official-parity-a4-http-runtime.mjs';
import {createCredentialFreeSignedAgentClient} from './official-parity-a4-signed-agent-client.mjs';
import {createDeviceReachabilityView} from './official-parity-device-reachability.mjs';
import {createPrivateKey,createPublicKey} from 'node:crypto';
import {approvedBrowserDeviceIds} from './browser-approved-plan.mjs';
import {verifyBrowserReceipt} from './browser-approved-submit.mjs';

const LABEL='com.byl.remote-mcp-oauth-compat';
const ALLOWED=['us-macmini','china-mac','windows','007windows','pairdoll-windows'];
function fail(code){throw Error(code);}
function privateFile(path,{regular=true}={}){
 if(typeof path!=='string'||!isAbsolute(path)||path.length>1024)
  fail('A4_PRIVATE_FILE_REQUIRED');
 let st;
 try{st=statSync(path);}catch{fail('A4_PRIVATE_FILE_NOT_ACCESSIBLE');}
 if((regular&&!st.isFile())||(!regular&&!st.isDirectory()))
  fail('A4_PRIVATE_FILE_INVALID');
 // Private config must never be readable or writable by group/others.
 if((st.mode&0o077)!==0)
  fail('A4_PRIVATE_PERMISSIONS_DENIED');
 // Check ownership for files loaded with production signing material.
 if(typeof process.getuid==='function'&&st.uid!==process.getuid())
  fail('A4_PRIVATE_OWNER_DENIED');
 return path;
}
function readPrivate(path,{json=false}={}){
 const s=readFileSync(privateFile(path),'utf8');
 if(s.length<1||s.length>16384)fail('A4_PRIVATE_CONTENT_INVALID');
 if(!json)return s.trim();
 let obj;try{obj=JSON.parse(s);}catch{fail('A4_PRIVATE_CONTENT_INVALID');}
 if(!obj||typeof obj!=='object'||Array.isArray(obj))fail('A4_PRIVATE_CONTENT_INVALID');
 return obj;
}
const isNonblankString=x=>typeof x==='string'&&x.length>0;
export function parseA4LaunchManifest(value){
 const v=value;
 if(!v||typeof v!=='object'||Array.isArray(v))
  fail('A4_MANIFEST_INVALID');
 const fields=['runtimeDir','bearerPath','signingKeyPath','targets','allowedHosts','auditPath'];
 if(Object.keys(v).length!==fields.length||fields.some(k=>!Object.hasOwn(v,k)))
  fail('A4_MANIFEST_INVALID');
 if(![v.runtimeDir,v.bearerPath,v.signingKeyPath,v.auditPath].every(isNonblankString)||
    !v.targets||typeof v.targets!=='object'||Array.isArray(v.targets)||
    Object.keys(v.targets).length!==ALLOWED.length||ALLOWED.some(id=>!Object.hasOwn(v.targets,id))||
    !Array.isArray(v.allowedHosts)||v.allowedHosts.length<2)
  fail('A4_MANIFEST_INVALID');
 return Object.freeze({...v,targets:Object.freeze({...v.targets}),
  allowedHosts:Object.freeze([...v.allowedHosts])});
}
function makeAuditor(path){
 privateFile(path);
 return (entry)=>{
  if(!entry||!['allow','deny'].includes(entry.decision)||
    !ALLOWED.includes(entry.deviceId)||
    typeof entry.operation!=='string'||!/^[a-z_]{1,64}$/.test(entry.operation))
   return false;
  const record={at:new Date().toISOString(),decision:entry.decision,
   principalHash:typeof entry.principalHash==='string'?
    entry.principalHash.slice(0,24):'unknown',
   deviceId:entry.deviceId,operation:entry.operation};
  try{
   appendFileSync(path,JSON.stringify(record)+'\n',{encoding:'utf8',mode:0o600,flag:'a'});
   return true;
  }catch{return false;}
 };
}
/**
 * The running OAuth service already uses an approved private auth/policy
 * package. Import its three side-effect-free modules; never import the old
 * mcp-endpoint.mjs, because the old entrypoint calls listen() on import.
 *
 * Returns only sanitized launch metadata; caller retains the private listener
 * as an internal object, never serializes configuration or secrets.
 */
export async function launchA4OAuthService({
 env=process.env,manifestFile=env?.BYL_MCP_A4_PRIVATE_MANIFEST_FILE,
 listen=true,importPrivate,readManifest,
 bindListener=(app,port,host)=>app.listen(port,host),logger=console
}={}){
 if(env?.BYL_MCP_A4_SERVICE_LAUNCH_ENABLED!=='1'||env.BYL_MCP_STAGING!=='0'||
    env.BYL_MCP_PRODUCTION_OAUTH_ENABLED!=='1')
  fail('A4_LAUNCH_NOT_APPROVED');
 if(typeof importPrivate!=='function')importPrivate=async p=>import(pathToFileURL(p).href);
 if(typeof readManifest!=='function')readManifest=path=>readPrivate(path,{json:true});
 const v=parseA4LaunchManifest(readManifest(privateFile(manifestFile)));
 const dir=privateFile(v.runtimeDir,{regular:false});
 const imported=await Promise.all([
  'access-auth.mjs','endpoint-routing.mjs','operator-policy.mjs'
 ].map(f=>importPrivate(join(dir,f))));
 const [auth,routing,policy]=imported;
 if(typeof auth.getAccessConfig!=='function'||
    typeof auth.resolveAccessPrincipal!=='function'||
    typeof routing.endpointRouting!=='function'||
    typeof policy.canExposeRemoteCall!=='function'||
    typeof policy.authorizeRemoteCall!=='function'||
    (env.BYL_MCP_OPERATOR_DISCOVERY_FILTER_ENABLED==='1'&&
     typeof policy.listAuthorizedRemoteToolNames!=='function'))
  fail('A4_PRIVATE_POLICY_UNAVAILABLE');
 const token=readPrivate(v.bearerPath);
 const signingKey=readPrivate(v.signingKeyPath);
 const auditor=makeAuditor(v.auditPath);
 const agent=createCredentialFreeSignedAgentClient({
  targets:v.targets,signingKey,fetchImpl:fetch
 });
 const reachability=env.BYL_MCP_DEVICE_LIVE_STATUS_ENABLED==='1'
  ?createDeviceReachabilityView({agentGet:agent.agentGet}):null;
 let browserPlanBindings;
 if(env.BYL_MCP_BROWSER_MVP_ENABLED==='1'){
  const b=await importPrivate(join(dir,'browser-plan-policy.mjs'));
  if(typeof b.resolveScope!=='function')fail('A4_BROWSER_PRIVATE_BINDINGS_REQUIRED');
  // Existing one-device private configuration remains valid. New devices require
  // explicit enrollment and a unique public receipt key; no cross-device fallback.
  const legacy=typeof b.receiptPublicKeyFile==='string';
  if(legacy&&b.receiptPublicKeyFiles!==undefined)fail('A4_BROWSER_PRIVATE_BINDINGS_REQUIRED');
  const files=legacy?{'007windows':b.receiptPublicKeyFile}:b.receiptPublicKeyFiles;
  if(!files||Object.getPrototypeOf(files)!==Object.prototype)fail('A4_BROWSER_PRIVATE_BINDINGS_REQUIRED');
  const enabledDeviceIds=approvedBrowserDeviceIds(Object.keys(files)),keys=new Map(),fingerprints=new Set();
  for(const id of enabledDeviceIds){
   const key=createPublicKey(readPrivate(files[id]));
   if(key.asymmetricKeyType!=='ed25519')fail('A4_BROWSER_RECEIPT_KEY_DENIED');
   const fingerprint=key.export({type:'spki',format:'der'}).toString('base64');
   if(fingerprints.has(fingerprint))fail('A4_BROWSER_RECEIPT_KEY_REUSED');
   fingerprints.add(fingerprint);keys.set(id,key);
  }
  const receiptPublicKeyForDevice=id=>keys.get(id);
  browserPlanBindings={resolveScope:b.resolveScope,signingKey:createPrivateKey(signingKey),enabledDeviceIds,receiptPublicKeyForDevice,verifyPendingReceipt:({envelope,reply,requestDigest})=>verifyBrowserReceipt({receipt:reply,publicKey:receiptPublicKeyForDevice(envelope.body.device),deviceId:envelope.body.device,requestId:envelope.body.id,principalHash:envelope.body.principalHash,requestDigest,event:'PENDING'})};
 }
 const runtime=createCredentialFreeOAuthHttpRuntime({
  env,endpointRouting:routing.endpointRouting,
  getAccessConfig:auth.getAccessConfig,
  resolveAccessPrincipal:auth.resolveAccessPrincipal,
  bearerToken:token,allowedHosts:v.allowedHosts,
  createMcpExpressApp,StreamableHTTPServerTransport,McpServer,z,
  agentGet:agent.agentGet,agentCall:agent.agentCall,
  canExposeRemoteCall:policy.canExposeRemoteCall,
  authorizeRemoteCall:policy.authorizeRemoteCall,
  listAuthorizedRemoteToolNames:policy.listAuthorizedRemoteToolNames,
  getDeviceStatuses:reachability?.list,
  auditLegacyOperation:auditor,auditOperation:auditor,browserPlanBindings,
  logger:{error:()=>logger.error?.('A4_OAUTH_RUNTIME_REQUEST_FAILED')}
 });
 // When not explicitly approved to bind, this is only an inert constructor.
 if(!listen)return Object.freeze({status:'PREPARED_NOT_LISTENING',port:runtime.port,
  host:runtime.host,route:runtime.paths[0],serviceLabel:LABEL});
 // Port 8797 is normally occupied by the existing OAuth service.
 // Refuse an unplanned concurrent bind; never kill or replace that service.
 let listener;
 try{
  listener=await new Promise((resolve,reject)=>{
   const server=bindListener(runtime.app,runtime.port,runtime.host);
   server.once('error',()=>reject(Error('A4_OAUTH_LISTEN_FAILED')));
   server.once('listening',()=>resolve(server));
  });
 }catch{
  logger.error?.('A4_OAUTH_LISTEN_FAILED');
  fail('A4_OAUTH_LISTEN_FAILED');
 }
 return Object.freeze({status:'SERVICE_LISTENING',port:runtime.port,
  host:runtime.host,route:runtime.paths[0],serviceLabel:LABEL,listener});
}
