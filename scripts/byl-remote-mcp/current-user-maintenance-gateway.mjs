// Gateway binding candidate. Explicit private enrollment, disabled by default.
import {createPublicKey} from 'node:crypto';
import {openSync,writeFileSync,readFileSync,fsyncSync,closeSync,realpathSync,lstatSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {MAINTENANCE_ACTIONS,issueMaintenanceRequest,verifyMaintenanceRequest,verifyMaintenanceReceipt} from './current-user-maintenance-contract.mjs';
import {MAINTENANCE_AGENT_NAMES} from './current-user-maintenance-relay.mjs';
export const MAINTENANCE_QUERY='maintenance_request_status',MAINTENANCE_CANCEL='maintenance_request_cancel';
export const MAINTENANCE_PUBLIC_NAMES=Object.freeze([...MAINTENANCE_ACTIONS,MAINTENANCE_QUERY,MAINTENANCE_CANCEL]);
export const isMaintenanceReservedName=name=>MAINTENANCE_PUBLIC_NAMES.includes(name)||MAINTENANCE_AGENT_NAMES.includes(name);
const DEVICE='pairdoll-windows';
const deny=()=>{throw Error('MAINTENANCE_GATEWAY_DENIED');};
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export function createMaintenanceRequestRegistry(privateDir){
 if(typeof privateDir!=='string'||!isAbsolute(privateDir)||realpathSync(privateDir)!==privateDir||!lstatSync(privateDir).isDirectory()||lstatSync(privateDir).isSymbolicLink())deny();
 const file=r=>{if(!id(r))deny();return join(privateDir,r+'.json');};
 return Object.freeze({
  rememberRequest(request){
   if(request?.body?.device!==DEVICE||!id(request.body.id)||!hash(request.requestDigest)||!hash(request.body.principalHash))deny();
   const bytes=Buffer.from(JSON.stringify(request));if(bytes.length>4096)deny();
   const fd=openSync(file(request.body.id),'wx',0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
   return true;
  },
  readRequest(requestId){
   const f=file(requestId),s=lstatSync(f);
   if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size<1||s.size>4096||realpathSync(f)!==f)deny();
   return JSON.parse(readFileSync(f,'utf8'));
  }
 });
}
export function createMaintenanceGateway({principal,canExposeRemoteCall,authorizeRemoteCall,auditOperation,resolvePolicy,signingKey,receiptPublicKey,rememberRequest,readRequest,agentCall,clock=Date.now}={}){
 if([canExposeRemoteCall,authorizeRemoteCall,auditOperation,resolvePolicy,rememberRequest,readRequest,agentCall,clock].some(f=>typeof f!=='function')||
 signingKey?.type!=='private'||signingKey.asymmetricKeyType!=='ed25519'||receiptPublicKey?.type!=='public'||receiptPublicKey.asymmetricKeyType!=='ed25519')deny();
 const gatewayPublicKey=createPublicKey(signingKey),principalHash=principal?.subjectHash;
 if(gatewayPublicKey.export({format:'der',type:'spki'}).equals(receiptPublicKey.export({format:'der',type:'spki'})))deny();
 function allowed(device){return device===DEVICE&&principal?.kind==='cloudflare-access'&&principal.canOperate===true&&hash(principalHash)&&principal.subjectHash===principalHash&&canExposeRemoteCall(principal)===true;}
 function auth(device,name,args){
  if(!allowed(device))deny();
  let r;try{r=authorizeRemoteCall(principal,device,name,args);}catch(e){auditOperation({decision:'deny',principalHash,deviceId:device,operation:name});throw e;}
  if(r?.name!==name||!exact(r.arguments,Object.keys(args))||JSON.stringify(r.arguments)!==JSON.stringify(args))deny();
  if(auditOperation({decision:'allow',principalHash,deviceId:device,operation:name})!==true)deny();
 }
 async function call(device,name,args){
  if(!allowed(device)||!MAINTENANCE_PUBLIC_NAMES.includes(name))deny();
  if(MAINTENANCE_ACTIONS.includes(name)){
   if(!exact(args,[]))deny();
   auth(device,name,args);
   const policy=await resolvePolicy({principal,deviceId:device,action:name});
   if(!allowed(device))deny();
   const now=clock(),envelope=issueMaintenanceRequest({principal,policy,action:name,signingKey,now});
   // This creates the expected signed-request digest for receipt verification,
   // not proof of actual Windows session identity. The native host checks it.
   const request=verifyMaintenanceRequest(envelope,{policy,publicKey:gatewayPublicKey,localUserBinding:policy.userBinding,localSession:1,localUnlocked:true,now});
   if(rememberRequest(request)!==true)deny();
   const wire=await agentCall(device,MAINTENANCE_AGENT_NAMES[0],{envelope});
   if(wire?.auditState)deny();const receipt=wire?.result??wire;
   if(!verifyMaintenanceReceipt(receipt,{receiptPublicKey,request,event:'PENDING',now:clock()}))deny();
   return {state:'PENDING',requestId:request.body.id,receipt,executionCompleted:false};
  }
  if(!exact(args,['requestId'])||!id(args.requestId))deny();
  auth(device,name,args);
  const request=readRequest(args.requestId),b=request?.body;
  if(!b||b.id!==args.requestId||b.device!==device||b.principalHash!==principalHash||!hash(request.requestDigest))deny();
  const wire=await agentCall(device,name===MAINTENANCE_QUERY?MAINTENANCE_AGENT_NAMES[1]:MAINTENANCE_AGENT_NAMES[2],{id:b.id,principalHash});
  if(wire?.auditState)deny();const r=wire?.result??wire;
  if(r?.receipt){
   if(!['COMPLETED','FAILED','REVOKED'].includes(r.receipt?.body?.event)||!verifyMaintenanceReceipt(r.receipt,{receiptPublicKey,request,now:clock()}))deny();
   return {state:r.receipt.body.event,receipt:r.receipt};
  }
  if(r?.id!==b.id||!['PENDING','DISCONNECTED_UNVERIFIED','CANCEL_REQUESTED_UNVERIFIED'].includes(r.state))deny();
  return {state:r.state==='PENDING'?'PENDING_UNVERIFIED':r.state,requestId:b.id};
 }
 return Object.freeze({call,allowed});
}
