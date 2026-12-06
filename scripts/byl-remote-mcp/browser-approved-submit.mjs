/**
 * Browser MVP submission path for the existing OAuth remote_call surface.
 * A submission is NOT local approval or browser execution.
 * All bindings are trusted server dependencies; never supplied by MCP clients.
 * Disabled by default. No host, port, key material or device configuration here.
 */
import {createHash,randomBytes,sign,verify,createPublicKey} from 'node:crypto';
import {validateApprovedPlan,BROWSER_TOOLS,BROWSER_DEVICE_IDS,approvedBrowserDeviceIds} from './browser-approved-plan.mjs';
export const BROWSER_PLAN_TOOL='desktop_execute_plan';
export const BROWSER_PLAN_AGENT_TOOL='desktop_submit_signed_plan';
export const BROWSER_PLAN_STATUS='desktop_plan_status',BROWSER_PLAN_CANCEL='desktop_plan_cancel';
const AGENT_STATUS='desktop_get_signed_plan_result',AGENT_CANCEL='desktop_cancel_signed_plan';
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,keys)=>plain(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const sha=b=>createHash('sha256').update(b).digest('hex');
const fields=['v','id','principalHash','device','session','planId','planDigest','resourceDigest','operations','issued','expires'];
const canonical=b=>{if(!exact(b,fields))throw Error('BROWSER_ENVELOPE_DENIED');return Buffer.from(JSON.stringify(fields.map(k=>b[k])));};
const deny=()=>{throw Error('BROWSER_PLAN_DENIED');};
function snapshot(v){return JSON.parse(JSON.stringify(v));}
function validateBody(b,{scope,now}){
 if(b.v!==1||!hash(b.principalHash)||!id(b.planId)||!(/^[a-f0-9]{32}$/.test(b.id))||!BROWSER_DEVICE_IDS.includes(b.device)||b.device!==scope?.device||b.session!==1||
 !hash(b.planDigest)||!hash(b.resourceDigest)||scope?.planId!==b.planId||scope?.resourceDigest!==b.resourceDigest||
 !Number.isSafeInteger(b.issued)||!Number.isSafeInteger(b.expires)||b.issued>now+5000||b.expires<=now||b.expires<=b.issued||b.expires-b.issued>300000)deny();
 const p=validateApprovedPlan({principal:{kind:'cloudflare-access',canOperate:true,subjectHash:b.principalHash},scope,operations:b.operations,deviceId:b.device});
 if(p.planDigest!==b.planDigest)deny();
 return Object.freeze({requestDigest:sha(canonical(b)),planDigest:p.planDigest,operationCount:p.operationCount});
}
export function verifyBrowserPlanEnvelope(envelope,{scope,publicKey,now=Date.now()}={}){
 if(!exact(envelope,['body','sig'])||typeof envelope.sig!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.sig))deny();
 const b=snapshot(envelope.body),key=publicKey?.type==='public'?publicKey:createPublicKey(publicKey);
 if(key.asymmetricKeyType!=='ed25519'||!verify(null,canonical(b),key,Buffer.from(envelope.sig,'base64')))deny();
 return validateBody(b,{scope,now});
}
export function createBrowserPlanSubmitter({principal,canExposeRemoteCall,authorizeRemoteCall,auditOperation,resolveScope,signingKey,agentCall,verifyPendingReceipt,enabledDeviceIds=['007windows'],clock=Date.now}={}){
 if([canExposeRemoteCall,authorizeRemoteCall,auditOperation,resolveScope,agentCall,verifyPendingReceipt,clock].some(x=>typeof x!=='function')||
 signingKey?.type!=='private'||signingKey.asymmetricKeyType!=='ed25519')throw Error('BROWSER_MVP_BINDINGS_REQUIRED');
 const enabled=approvedBrowserDeviceIds(enabledDeviceIds);
 const principalHash=principal?.subjectHash;
 function allowed(){return principal?.kind==='cloudflare-access'&&principal.canOperate===true&&hash(principalHash)&&principal.subjectHash===principalHash&&canExposeRemoteCall(principal)===true;}
 function audit(deviceId,decision,operation){if(auditOperation({decision,principalHash,deviceId,operation})!==true)throw Error('BROWSER_MVP_AUDIT_UNAVAILABLE');}
 return async function submit(deviceId,args){
  if(!enabled.includes(deviceId)||!allowed()||!exact(args,['planId','operations'])||!id(args.planId)||!Array.isArray(args.operations)||args.operations.length<1||args.operations.length>32)deny();
  const input=snapshot(args);if(Buffer.byteLength(JSON.stringify(input))>16384)deny();
  const scope=snapshot(await resolveScope({principal,deviceId,planId:input.planId}));
  if(!allowed()||scope?.device!==deviceId||scope?.planId!==input.planId||!hash(scope.resourceDigest))deny();
  const plan=validateApprovedPlan({principal,scope,operations:input.operations,deviceId});
  for(const op of input.operations){
   try {
    const approved=authorizeRemoteCall(principal,deviceId,op.name,snapshot(op.arguments));
    if(approved?.name!==op.name||validateApprovedPlan({principal,scope,deviceId,operations:[{name:op.name,arguments:approved.arguments}]}).planDigest!==validateApprovedPlan({principal,scope,deviceId,operations:[op]}).planDigest)deny();
   }catch(e){audit(deviceId,'deny',op.name);throw e;}
   audit(deviceId,'allow',op.name);
  }
  if(!allowed())deny();
  audit(deviceId,'allow',BROWSER_PLAN_TOOL);
  const now=clock(),body={v:1,id:randomBytes(16).toString('hex'),principalHash,device:deviceId,session:1,planId:input.planId,planDigest:plan.planDigest,resourceDigest:scope.resourceDigest,operations:input.operations,issued:now,expires:now+300000};
  const verified=validateBody(body,{scope,now});
  const envelope={body,sig:sign(null,canonical(body),signingKey).toString('base64')};
  // Existing signed Agent transport; the device must independently verify the
  // envelope and local manifest. An ordinary remote_call cannot use this internal name.
  const wire=await agentCall(deviceId,BROWSER_PLAN_AGENT_TOOL,{envelope});
  if(wire?.auditState)throw Error('BROWSER_AGENT_AUDIT_DEGRADED');
  const reply=wire?.result??wire;
  if(verifyPendingReceipt({envelope,reply,requestDigest:verified.requestDigest})!==true)throw Error('BROWSER_PENDING_RECEIPT_UNVERIFIED');
  return Object.freeze({state:'PENDING',requestId:body.id,planDigest:body.planDigest,operationCount:plan.operationCount,executionAuthorized:false});
 };
}
export function isBrowserInternalName(name){return [BROWSER_PLAN_AGENT_TOOL,AGENT_STATUS,AGENT_CANCEL].includes(name);}
export function isBrowserReservedName(name){return [BROWSER_PLAN_TOOL,BROWSER_PLAN_STATUS,BROWSER_PLAN_CANCEL,BROWSER_PLAN_AGENT_TOOL,AGENT_STATUS,AGENT_CANCEL].includes(name)||BROWSER_TOOLS.includes(name);}

// Ordered receipt body and canonical result digest survive IPC JSON serialization.
const receiptFields=['v','event','id','requestDigest','principalHash','device','session','step','resultDigest','at'];
function stableValue(v){if(Array.isArray(v))return v.map(stableValue);if(plain(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stableValue(v[k])]));return v;}
export function hashBrowserResults(results){return sha(JSON.stringify(stableValue(results)));}
export function verifyBrowserReceipt({receipt,publicKey,requestId,principalHash,requestDigest,event,results,deviceId='007windows'}={}){
 try{
 const b=receipt?.body;
 if(!exact(receipt,['body','sig'])||!exact(b,receiptFields)||b.v!==1||b.id!==requestId||b.principalHash!==principalHash||!hash(b.requestDigest)||!BROWSER_DEVICE_IDS.includes(deviceId)||b.device!==deviceId||b.session!==1||b.step!==-1||!Number.isSafeInteger(b.at)||!['PENDING','COMPLETED','FAILED','REVOKED','EXPIRED'].includes(b.event)||!(/^[A-Za-z0-9+/]{86}==$/.test(receipt.sig))||(requestDigest!==undefined&&b.requestDigest!==requestDigest)||(event!==undefined&&b.event!==event))return false;
 if(b.event==='COMPLETED'){if(!Array.isArray(results)||!hash(b.resultDigest)||hashBrowserResults(results)!==b.resultDigest)return false;}else if(b.resultDigest!==''||(results!==undefined&&(!Array.isArray(results)||results.length!==0)))return false;
 const k=publicKey?.type==='public'?publicKey:createPublicKey(publicKey);
 return k.asymmetricKeyType==='ed25519'&&verify(null,Buffer.from(JSON.stringify(Object.fromEntries(receiptFields.map(f=>[f,b[f]])))),k,Buffer.from(receipt.sig,'base64'));
 }catch{return false;}
}
export function createBrowserPlanQuery({principal,canExposeRemoteCall,authorizeRemoteCall,auditOperation,agentCall,receiptPublicKey,receiptPublicKeyForDevice,enabledDeviceIds=['007windows']}={}){
 const enabled=approvedBrowserDeviceIds(enabledDeviceIds);
 return async function query(deviceId,name,args){
 if(!enabled.includes(deviceId)||!exact(args,['requestId'])||!(/^[a-f0-9]{32}$/.test(args.requestId))||principal?.kind!=='cloudflare-access'||principal.canOperate!==true||!hash(principal.subjectHash)||canExposeRemoteCall(principal)!==true)deny();
 const key=receiptPublicKeyForDevice?receiptPublicKeyForDevice(deviceId):deviceId==='007windows'?receiptPublicKey:null;
 if(!key)deny();
 const allowed=authorizeRemoteCall(principal,deviceId,name,args);
 if(allowed?.name!==name||!exact(allowed.arguments,['requestId'])||allowed.arguments.requestId!==args.requestId)deny();
 if(auditOperation({decision:'allow',principalHash:principal.subjectHash,deviceId,operation:name})!==true)throw Error('BROWSER_MVP_AUDIT_UNAVAILABLE');
 const wire=await agentCall(deviceId,name===BROWSER_PLAN_STATUS?AGENT_STATUS:AGENT_CANCEL,{id:args.requestId,principalHash:principal.subjectHash});
 if(wire?.auditState)throw Error('BROWSER_AGENT_AUDIT_DEGRADED');const reply=wire?.result??wire;
 if(reply?.receipt){if(!verifyBrowserReceipt({receipt:reply.receipt,publicKey:key,deviceId,requestId:args.requestId,principalHash:principal.subjectHash,results:reply.results}))deny();return {state:reply.receipt.body.event,receipt:reply.receipt,results:reply.results};}
 if(reply?.id!==args.requestId||!['PENDING','DISCONNECTED_UNVERIFIED','CANCEL_REQUESTED_UNVERIFIED'].includes(reply.state))deny();
 return {state:reply.state==='PENDING'?'PENDING_UNVERIFIED':reply.state,requestId:args.requestId};
 };
}
