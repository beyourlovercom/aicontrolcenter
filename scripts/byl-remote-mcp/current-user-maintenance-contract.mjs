// Maintenance V1: pure authorization contract; not a runnable remote executor.
// No process, filesystem, network, update or browser side effects in this module.
import {createHash,createPublicKey,randomBytes,sign,verify} from 'node:crypto';
const DEVICE='pairdoll-windows';
const verifiedReleases=new WeakSet();
export const MAINTENANCE_ACTIONS=Object.freeze(['maintenance_status','maintenance_browser_diagnose','maintenance_browser_repair']);
const POLICY=['v','enabled','device','session','principalHash','userBinding','actions','releaseDigest','validUntil'];
const REQUEST=['v','id','device','session','principalHash','userBinding','scopeDigest','action','releaseDigest','issued','expires'];
const RELEASE=['v','kind','releaseId','version','platform','packageSha256','packageBytes','issued','expires'];
const RECEIPT=['v','id','device','session','principalHash','requestDigest','event','resultCode','at'];
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const id=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const integer=Number.isSafeInteger;
const sha=v=>createHash('sha256').update(v).digest('hex');
const deny=()=>{throw Error('MAINTENANCE_DENIED');};
const canon=(domain,fields,body)=>{
 if(!exact(body,fields))deny();
 return Buffer.from(domain+'\n'+JSON.stringify(fields.map(k=>body[k])));
};
const clone=v=>JSON.parse(JSON.stringify(v));
function publicKey(k){const p=k?.type==='public'?k:createPublicKey(k);if(p.asymmetricKeyType!=='ed25519')deny();return p;}
function keyId(k){return sha(publicKey(k?.type==='private'?createPublicKey(k):k).export({format:'der',type:'spki'}));}
function signed(domain,fields,body,key){
 if(key?.type!=='private'||key.asymmetricKeyType!=='ed25519')deny();
 return {body:clone(body),sig:sign(null,canon(domain,fields,body),key).toString('base64')};
}
function verified(domain,fields,envelope,key){
 if(!exact(envelope,['body','sig'])||typeof envelope.sig!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(envelope.sig))deny();
 const b=clone(envelope.body);
 if(!verify(null,canon(domain,fields,b),publicKey(key),Buffer.from(envelope.sig,'base64')))deny();
 return b;
}
const currentTime=(n)=>{if(!integer(n)||n<0)deny();return n;};
function checkTime(b,now,max){currentTime(now);if(!integer(b.issued)||!integer(b.expires)||b.issued>now+5000||b.expires<=now||b.expires<=b.issued||b.expires-b.issued>max)deny();}
export function validateMaintenancePolicy(raw,now=Date.now()){
 currentTime(now);if(!exact(raw,POLICY))deny();const p=clone(raw);
 if(!exact(p,POLICY)||p.v!==1||p.enabled!==true||p.device!==DEVICE||p.session!==1||
 !hash(p.principalHash)||!hash(p.userBinding)||!Array.isArray(p.actions)||!p.actions.length||
 new Set(p.actions).size!==p.actions.length||p.actions.some(a=>!MAINTENANCE_ACTIONS.includes(a))||
 !integer(p.validUntil)||p.validUntil<=now||p.validUntil-now>90*86400000||
 (p.actions.includes('maintenance_browser_repair')?!hash(p.releaseDigest):p.releaseDigest!==''))deny();
 return Object.freeze({policy:Object.freeze({...p,actions:Object.freeze(p.actions)}),scopeDigest:sha(canon('BYL-DC-MAINTENANCE-POLICY-V1',POLICY,p))});
}
function principalAllowed(p,policy){return p?.kind==='cloudflare-access'&&p.canOperate===true&&p.subjectHash===policy.principalHash;}
export function issueMaintenanceRequest({principal,policy,action,signingKey,now=Date.now()}={}){
 const {policy:p,scopeDigest}=validateMaintenancePolicy(policy,now);
 if(!principalAllowed(principal,p)||!p.actions.includes(action))deny();
 const body={v:1,id:randomBytes(16).toString('hex'),device:p.device,session:p.session,
 principalHash:p.principalHash,userBinding:p.userBinding,scopeDigest,action,
 releaseDigest:action==='maintenance_browser_repair'?p.releaseDigest:'',issued:now,expires:Math.min(now+60000,p.validUntil)};
 return signed('BYL-DC-MAINTENANCE-REQUEST-V1',REQUEST,body,signingKey);
}
export function verifyMaintenanceRequest(envelope,{policy,publicKey:gatewayKey,localUserBinding,localSession,localUnlocked,now=Date.now()}={}){
 const b=verified('BYL-DC-MAINTENANCE-REQUEST-V1',REQUEST,envelope,gatewayKey);
 const {policy:p,scopeDigest}=validateMaintenancePolicy(policy,now);
 checkTime(b,now,60000);
 if(b.v!==1||!id(b.id)||b.device!==p.device||b.session!==p.session||b.principalHash!==p.principalHash||
 b.userBinding!==p.userBinding||b.scopeDigest!==scopeDigest||!p.actions.includes(b.action)||
 localUserBinding!==p.userBinding||localSession!==1||localUnlocked!==true||b.expires>p.validUntil||
 b.releaseDigest!==(b.action==='maintenance_browser_repair'?p.releaseDigest:''))deny();
 return Object.freeze({body:Object.freeze(b),requestDigest:sha(canon('BYL-DC-MAINTENANCE-REQUEST-V1',REQUEST,b))});
}
function checkRelease(b,now){
 checkTime(b,now,90*86400000);
 if(b.v!==1||b.kind!=='chrome-for-testing'||typeof b.releaseId!=='string'||!/^cft-[0-9]{1,3}\.[0-9]{1,5}\.[0-9]{1,6}\.[0-9]{1,5}$/.test(b.releaseId)||
 b.version!==b.releaseId.slice(4)||b.platform!=='win64'||!hash(b.packageSha256)||
 !integer(b.packageBytes)||b.packageBytes<1||b.packageBytes>300*1024*1024)deny();
}
export function issueBrowserRelease({body,releaseSigningKey,now=Date.now()}={}){
 checkRelease(body,now);return signed('BYL-DC-MAINTENANCE-RELEASE-V1',RELEASE,body,releaseSigningKey);
}
export function verifyBrowserRelease(envelope,{releasePublicKey,gatewayPublicKey,expectedDigest,now=Date.now()}={}){
 if(!hash(expectedDigest)||keyId(releasePublicKey)===keyId(gatewayPublicKey))deny();
 const b=verified('BYL-DC-MAINTENANCE-RELEASE-V1',RELEASE,envelope,releasePublicKey);
 checkRelease(b,now);
 const digest=sha(canon('BYL-DC-MAINTENANCE-RELEASE-V1',RELEASE,b));
 if(digest!==expectedDigest)deny();
 const result=Object.freeze({body:Object.freeze(b),digest});
 verifiedReleases.add(result);return result;
}
export function browserReleaseDigest(body){return sha(canon('BYL-DC-MAINTENANCE-RELEASE-V1',RELEASE,body));}
export function verifyBrowserPackageBytes(bytes,verifiedRelease){
 if(!verifiedReleases.has(verifiedRelease)||!Buffer.isBuffer(bytes)||bytes.length!==verifiedRelease?.body?.packageBytes||sha(bytes)!==verifiedRelease?.body?.packageSha256)deny();
 return true;
}
const codes=Object.freeze({
 PENDING:['REQUEST_ACCEPTED'],
 COMPLETED:['STATUS_OK','BROWSER_LAUNCH_PASS','BROWSER_REPAIR_PASS'],
 FAILED:['BROWSER_LAUNCH_FAILED','BROWSER_REPAIR_FAILED','MAINTENANCE_FAILED'],
 REVOKED:['AUTHORIZATION_LOST']
});
export function createMaintenanceReceipt({request,event,resultCode,receiptKey,now=Date.now()}={}){
 currentTime(now);const b=request?.body;
 if(!id(b?.id)||b.device!==DEVICE||b.session!==1||!hash(b.principalHash)||!hash(request.requestDigest)||!codes[event]?.includes(resultCode))deny();
 return signed('BYL-DC-MAINTENANCE-RECEIPT-V1',RECEIPT,{v:1,id:b.id,device:b.device,session:b.session,principalHash:b.principalHash,requestDigest:request.requestDigest,event,resultCode,at:now},receiptKey);
}
export function verifyMaintenanceReceipt(envelope,{receiptPublicKey,request,event,now=Date.now()}={}){
 try{
 const b=verified('BYL-DC-MAINTENANCE-RECEIPT-V1',RECEIPT,envelope,receiptPublicKey),r=request.body;
 const success={maintenance_status:'STATUS_OK',maintenance_browser_diagnose:'BROWSER_LAUNCH_PASS',maintenance_browser_repair:'BROWSER_REPAIR_PASS'};
 return b.v===1&&b.id===r.id&&b.device===DEVICE&&b.session===1&&b.principalHash===r.principalHash&&b.requestDigest===request.requestDigest&&
 (event===undefined||b.event===event)&&integer(b.at)&&b.at>=r.issued&&b.at<=now+5000&&codes[b.event]?.includes(b.resultCode)===true&&
 (b.event!=='COMPLETED'||b.resultCode===success[r.action]);
 }catch{return false;}
}
// Admission ONLY: durable replay and audit adapters supplied by future local host.
// The returned admission is not execution permission after a policy change.
// Runtime must independently recheck consent and release bytes before every effect.
export function admitMaintenanceRequest({envelope,readPolicy,localIdentity,gatewayPublicKey,consumeOnce,audit,clock=Date.now}={}){
 if([readPolicy,localIdentity,consumeOnce,audit,clock].some(f=>typeof f!=='function'))deny();
 const verifyNow=()=>{
  const local=localIdentity();if(!exact(local,['localUserBinding','localSession','localUnlocked']))deny();
  return verifyMaintenanceRequest(envelope,{policy:readPolicy(),publicKey:gatewayPublicKey,...local,now:clock()});
 };
 const req=verifyNow();
 if(audit({event:'MAINTENANCE_ADMISSION',id:req.body.id,requestDigest:req.requestDigest,action:req.body.action})!==true)deny();
 if(consumeOnce(req.body.id,req.requestDigest)!==true)deny();
 const check=()=>{const r=verifyNow();if(r.requestDigest!==req.requestDigest)deny();return true;};
 check();
 return Object.freeze({request:req,check});
}
