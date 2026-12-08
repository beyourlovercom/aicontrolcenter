// Local maintenance execution core. Only trusted, locally constructed host bindings.
// No network listener, command string, caller-selected path or remote policy writer.
import {createHash} from 'node:crypto';
import {openSync,writeFileSync,readFileSync,fsyncSync,closeSync,realpathSync,lstatSync,renameSync,unlinkSync,mkdirSync} from 'node:fs';
import {join,dirname,resolve,isAbsolute} from 'node:path';
import {admitMaintenanceRequest,createMaintenanceReceipt,verifyBrowserRelease,verifyBrowserPackageBytes,verifyMaintenanceReceipt} from './current-user-maintenance-contract.mjs';

const deny=()=>{throw Error('MAINTENANCE_RUNTIME_DENIED');};
const sha=b=>createHash('sha256').update(b).digest('hex');
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
function same(a,b){return process.platform==='win32'?a.toLowerCase()===b.toLowerCase():a===b;}
function realDir(p){
 if(typeof p!=='string'||!isAbsolute(p)||!same(resolve(p),p))deny();
 const i=lstatSync(p);if(!i.isDirectory()||i.isSymbolicLink()||!same(realpathSync(p),p))deny();
 return p;
}
function realFile(p,max=65536){
 const i=lstatSync(p);
 if(!i.isFile()||i.isSymbolicLink()||i.nlink!==1||i.size<1||i.size>max||!same(realpathSync(p),p))deny();
 return p;
}
function durable(p,data,flag){const fd=openSync(p,flag,0o600);try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}}
function readBytes(p,max){return readFileSync(realFile(p,max));}
function readJson(p){return JSON.parse(readBytes(p,65536).toString('utf8'));}
function log(p,row){
 try{realFile(p,16*1024*1024);}catch(e){if(e.code!=='ENOENT')throw e;}
 durable(p,JSON.stringify(row)+'\n','a');
}
function configAt(state){
 const cfgFile=join(state,'runtime-config.json'),raw=readBytes(cfgFile,65536),cfg=JSON.parse(raw.toString('utf8'));
 if(!plain(cfg)||cfg.deviceId!=='pairdoll-windows'||cfg.stateDir!==state||dirname(cfg.profileDir)!==state||dirname(cfg.fileRoot)!==state||cfg.profileDir===cfg.fileRoot||!isAbsolute(cfg.browserExecutable))deny();
 realDir(cfg.profileDir);realDir(cfg.fileRoot);
 return {cfgFile,raw,cfg};
}
// No automatic creation of standing policy or trusted keys. The local installer
// must provide them and own state ACLs. The same native host must serialize browser
// plans and maintenance; the local lock additionally prevents duplicate workers.
export function createMaintenanceWorker({stateDir,gatewayPublicKey,receiptKey,releasePublicKey,localIdentity,
 browserProbe,stageApprovedBrowser,clock=Date.now}={}){
 const state=realDir(stateDir);
 if([localIdentity,browserProbe,stageApprovedBrowser,clock].some(f=>typeof f!=='function')||gatewayPublicKey?.type!=='public'||receiptKey?.type!=='private'||receiptKey.asymmetricKeyType!=='ed25519')deny();
 const work=realDir(join(state,'maintenance')),used=realDir(join(work,'used')),staged=realDir(join(work,'staged')),results=realDir(join(work,'results'));
 const policy=join(work,'policy.json'),auditFile=join(work,'audit.jsonl'),lock=join(work,'active.lock');
 const audit=row=>{log(auditFile,{...row,at:clock()});return true;};
 const readPolicy=()=>{try{return readJson(policy);}catch{return null;}};
 const consumeOnce=(id,digest)=>{try{durable(join(used,id),digest,'wx');return true;}catch{return false;}};
 async function run(envelope,{onAccepted}={}){
  if(onAccepted!==undefined&&typeof onAccepted!=='function')deny();
  // The host serializes against the browser session. A stale lock fails closed
  // until local inspection; a new request never deletes someone else's lock.
  const admission=admitMaintenanceRequest({envelope,readPolicy,localIdentity,gatewayPublicKey,consumeOnce,audit,clock});
  const {request,check}=admission;
  const {action,id}=request.body;
  let owned=false,rollback=null,finish=null,authorizationLost=false,safeToUnlock=false;
  const guard=()=>{if(authorizationLost)deny();try{check();return true;}catch(e){authorizationLost=true;throw e;}};
  const terminal=(event,resultCode)=>{
   const receipt=createMaintenanceReceipt({request,event,resultCode,receiptKey,now:clock()});
   // The result file is the durable commit marker. The audit entry before
   // it is a candidate, not an externally queryable completion.
   audit({event:'MAINTENANCE_TERMINAL_PREPARE',id,receipt});
   if(event==='COMPLETED')guard();
   durable(join(results,id+'.json'),JSON.stringify(receipt),'wx');
   return receipt;
  };
  try{
   durable(lock,id,'wx');owned=true;guard();
   if(onAccepted){
    const pending=createMaintenanceReceipt({request,event:'PENDING',resultCode:'REQUEST_ACCEPTED',receiptKey,now:clock()});
    audit({event:'MAINTENANCE_ACCEPTED',id,receipt:pending});guard();
    if(onAccepted(pending)!==true)deny();
    guard();
   }
   const current=configAt(state);
   if(action==='maintenance_status'){
    guard();finish=terminal('COMPLETED','STATUS_OK');
   }else if(action==='maintenance_browser_diagnose'){
    guard();
    const result=await browserProbe({executable:current.cfg.browserExecutable,workDir:work,guard});
    guard();
    finish=terminal(result===true?'COMPLETED':'FAILED',result===true?'BROWSER_LAUNCH_PASS':'BROWSER_LAUNCH_FAILED');
   }else if(action==='maintenance_browser_repair'){
    if(!releasePublicKey)deny();
    const release=verifyBrowserRelease(readJson(join(staged,'release.json')),{releasePublicKey,gatewayPublicKey,expectedDigest:request.body.releaseDigest,now:clock()});
    const zip=readBytes(join(staged,'browser.zip'),300*1024*1024);
    verifyBrowserPackageBytes(zip,release);
    guard();
    // Fixed host adapter must stage only verified bytes into a fresh private
    // directory, validate the entire tree and Authenticode, and honor guard.
    // The returned path is never supplied by a remote request.
    const dest=join(work,'release-'+id);mkdirSync(dest);
    const candidate=await stageApprovedBrowser({bytes:zip,release,dest,guard});
    const expected=join(dest,'chrome-win64','chrome.exe');
    if(!exact(candidate,['executable'])||candidate.executable!==expected)deny();
    realDir(dest);realDir(dirname(expected));realFile(expected,300*1024*1024);
    guard();
    if(await browserProbe({executable:expected,workDir:work,guard})!==true)throw Error('BROWSER_REPAIR_FAILED');
    guard();
    if(!readBytes(current.cfgFile,65536).equals(current.raw))deny();
    // Exclusive backups; profile content is never copied. Shared host
    // serialization is required so no browser child holds the old config.
    const profile=join(state,'maintenance-profile-'+id);mkdirSync(profile);
    const backup=join(work,'config-before-'+id+'.json'),tmp=join(work,'config-next-'+id+'.json');
    durable(backup,current.raw,'wx');
    const next=Buffer.from(JSON.stringify({...current.cfg,browserExecutable:expected,profileDir:profile}));
    durable(tmp,next,'wx');
    // Persist the complete recovery intent before any config switch. Fixed
    // file names derive from the already authenticated request ID.
    durable(join(work,'config-expected-'+id+'.json'),next,'wx');
    durable(join(work,'switch-intent-'+id+'.json'),JSON.stringify({v:1,id,request,oldDigest:sha(current.raw),newDigest:sha(next)}),'wx');
    // Yield once so a queued stdio revocation can be observed; the host
    // lease is also read synchronously by every guard.
    await new Promise(resolve=>setImmediate(resolve));
    guard();audit({event:'MAINTENANCE_SWITCH_INTENT',id,oldDigest:sha(current.raw),newDigest:sha(next)});
    guard();
    if(!readBytes(current.cfgFile,65536).equals(current.raw))deny();
    renameSync(tmp,current.cfgFile);
    rollback=()=>{
     if(!readBytes(current.cfgFile,65536).equals(next))deny();
     const recovery=join(work,'config-rollback-'+id+'.json');durable(recovery,current.raw,'wx');renameSync(recovery,current.cfgFile);
     if(!readBytes(current.cfgFile,65536).equals(current.raw))deny();
    };
    if(!readBytes(current.cfgFile,65536).equals(next))deny();
    await new Promise(resolve=>setImmediate(resolve));
    guard();finish=terminal('COMPLETED','BROWSER_REPAIR_PASS');
    rollback=null;
   }else deny();
   safeToUnlock=true;return finish;
  }catch(e){
   if(rollback){rollback();rollback=null;audit({event:'MAINTENANCE_ROLLBACK',id});}
   let revoked=false;try{guard();}catch{revoked=true;}
   // No success receipt on a failed audit or ambiguous rollback.
   const result=terminal(revoked?'REVOKED':'FAILED',revoked?'AUTHORIZATION_LOST':action==='maintenance_browser_repair'?'BROWSER_REPAIR_FAILED':action==='maintenance_browser_diagnose'?'BROWSER_LAUNCH_FAILED':'MAINTENANCE_FAILED');
   safeToUnlock=true;return result;
  }finally{if(owned&&safeToUnlock){if(readBytes(lock,64).toString('utf8')!==id)deny();unlinkSync(lock);}}
 }
 return Object.freeze({run});
}

// Local-only recovery primitive. No remote tool invokes this function.
// An installer/recovery host must independently prove the previous worker
// and browser children are stopped. Ambiguous state is never repaired blindly.
export function recoverMaintenanceSwitch({stateDir,receiptPublicKey,confirmExclusiveLocalRecovery,clock=Date.now}={}){
 if(typeof confirmExclusiveLocalRecovery!=='function'||confirmExclusiveLocalRecovery()!==true)deny();
 const state=realDir(stateDir),work=realDir(join(state,'maintenance')),results=realDir(join(work,'results'));
 const lock=join(work,'active.lock'),id=readBytes(lock,64).toString('utf8');
 if(!/^[a-f0-9]{32}$/.test(id))deny();
 const intent=readJson(join(work,'switch-intent-'+id+'.json'));
 if(!exact(intent,['v','id','request','oldDigest','newDigest'])||intent.v!==1||intent.id!==id||
  intent.request?.body?.id!==id||intent.request.body.device!=='pairdoll-windows'||intent.request.body.action!=='maintenance_browser_repair'||
  !/^[a-f0-9]{64}$/.test(intent.oldDigest)||!/^[a-f0-9]{64}$/.test(intent.newDigest))deny();
 const backup=readBytes(join(work,'config-before-'+id+'.json'),65536),expected=readBytes(join(work,'config-expected-'+id+'.json'),65536);
 if(sha(backup)!==intent.oldDigest||sha(expected)!==intent.newDigest)deny();
 const cfgFile=join(state,'runtime-config.json'),actual=readBytes(cfgFile,65536);
 if(!actual.equals(backup)&&!actual.equals(expected))deny();
 let receipt=null;
 try{receipt=readJson(join(results,id+'.json'));}catch(e){if(e.code!=='ENOENT')throw e;}
 if(receipt&&(!['COMPLETED','FAILED','REVOKED'].includes(receipt.body?.event)||!verifyMaintenanceReceipt(receipt,{receiptPublicKey,request:intent.request,now:clock()})))deny();
 const committed=receipt?.body?.event==='COMPLETED';
 if(committed&&!actual.equals(expected))deny();
 if(!committed&&actual.equals(expected)){
  const restore=join(work,'config-recovery-'+id+'.json');durable(restore,backup,'wx');
  renameSync(restore,cfgFile);if(!readBytes(cfgFile,65536).equals(backup))deny();
 }
 log(join(work,'audit.jsonl'),{event:'MAINTENANCE_LOCAL_RECOVERY',id,outcome:committed?'COMMITTED':'RESTORED',at:clock()});
 if(readBytes(lock,64).toString('utf8')!==id)deny();
 unlinkSync(lock);
 return {state:committed?'COMMITTED':'RESTORED',id};
}
