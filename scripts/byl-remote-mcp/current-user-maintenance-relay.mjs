// Maintenance-specific bridge for the same-user native Companion pipe.
// No shell, external command, configurable argument list or caller path.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,lstatSync,realpathSync} from 'node:fs';
import {isAbsolute,basename,join} from 'node:path';
import {createInterface} from 'node:readline';
import {MAINTENANCE_ACTIONS} from './current-user-maintenance-contract.mjs';

export const MAINTENANCE_AGENT_NAMES=Object.freeze(['maintenance_submit_signed_request','maintenance_get_signed_request_result','maintenance_cancel_signed_request']);
const deny=()=>{throw Error('MAINTENANCE_AGENT_DENIED');};
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
export function createMaintenanceAgentRelay({executable,executableSha256,resultDir,spawnImpl=spawn,clock=Date.now}={}){
 if(typeof executable!=='string'||!isAbsolute(executable)||basename(executable).toLowerCase()!=='browsercompanion.v1.exe'||!hash(executableSha256)||typeof spawnImpl!=='function'||typeof clock!=='function')deny();
 if(typeof resultDir!=='string'||!isAbsolute(resultDir)||!lstatSync(resultDir).isDirectory()||lstatSync(resultDir).isSymbolicLink()||realpathSync(resultDir).toLowerCase()!==resultDir.toLowerCase())deny();
 let current=null,closed=false;
 function stored(a){
  if(!exact(a,['id','principalHash'])||!id(a.id)||!hash(a.principalHash))deny();
  const file=join(resultDir,a.id+'.json');
  try{
   const f=lstatSync(file);
   if(!f.isFile()||f.isSymbolicLink()||f.nlink!==1||f.size<1||f.size>16384||realpathSync(file).toLowerCase()!==file.toLowerCase())deny();
   const r=JSON.parse(readFileSync(file,'utf8')),b=r?.body;
   if(!b||b.id!==a.id||b.principalHash!==a.principalHash||b.device!=='pairdoll-windows'||b.session!==1||!['COMPLETED','FAILED','REVOKED'].includes(b.event))deny();
   return r;
  }catch(e){if(e.code==='ENOENT')return null;throw e;}
 }
 const stop=r=>{if(r?.child&&!r.child.killed)r.child.kill();};
 const match=a=>{if(!exact(a,['id','principalHash'])||!id(a.id)||!hash(a.principalHash)||!current||current.id!==a.id||current.principalHash!==a.principalHash)deny();return current;};
 function pin(){
  const f=lstatSync(executable);
  if(!f.isFile()||f.isSymbolicLink()||f.nlink!==1||f.size<1||f.size>4*1024*1024||realpathSync(executable).toLowerCase()!==executable.toLowerCase()||
     createHash('sha256').update(readFileSync(executable)).digest('hex')!==executableSha256)deny();
 }
 async function submit(a){
  const b=a?.envelope?.body;
  if(closed||!exact(a,['envelope'])||!exact(a.envelope,['body','sig'])||!plain(b)||b.device!=='pairdoll-windows'||b.session!==1||
    !id(b.id)||!hash(b.principalHash)||!MAINTENANCE_ACTIONS.includes(b.action)||!Number.isSafeInteger(b.expires)||b.expires<=clock()||b.expires-clock()>60000)deny();
  if(current&&!current.done)throw Error('MAINTENANCE_AGENT_BUSY');
  pin();
  const wire=JSON.stringify(a.envelope);if(Buffer.byteLength(wire)>32760)deny();
  const r={id:b.id,principalHash:b.principalHash,done:false,pending:null,terminal:null,child:null};current=r;
  let child;try{child=spawnImpl(executable,['--maintenance-relay'],{shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});}catch{r.done=true;deny();}r.child=child;
  child.stderr.resume();const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  return new Promise((ok,fail)=>{
   let settled=false,n=0;
   const bad=()=>{r.done=true;r.terminal=null;clearTimeout(deadline);clearTimeout(pendingTimer);if(!settled){settled=true;fail(Error('MAINTENANCE_RELAY_FAILED'));}stop(r);};
   const deadline=setTimeout(bad,Math.max(1,b.expires-clock()));
   const pendingTimer=setTimeout(bad,Math.min(22000,Math.max(1,b.expires-clock())));
   const bound=(x)=>x?.body?.id===r.id&&x.body.principalHash===r.principalHash&&x.body.device==='pairdoll-windows'&&x.body.session===1;
   child.on('error',bad);child.stdin.on('error',bad);
   lines.on('line',line=>{try{
    if(r.done||Buffer.byteLength(line)>16384||++n>2)deny();
    const m=JSON.parse(line);
    if(n===1){if(!bound(m)||m.body.event!=='PENDING'||m.body.resultCode!=='REQUEST_ACCEPTED')deny();r.pending=m;clearTimeout(pendingTimer);settled=true;ok(m);}
    else{if(!bound(m?.receipt)||!['COMPLETED','FAILED','REVOKED'].includes(m.receipt.body.event))deny();const persisted=stored({id:r.id,principalHash:r.principalHash});if(!persisted||JSON.stringify(persisted)!==JSON.stringify(m.receipt))deny();r.terminal=persisted;r.done=true;clearTimeout(deadline);clearTimeout(pendingTimer);}
   }catch{bad();}});
   child.on('close',()=>{clearTimeout(deadline);clearTimeout(pendingTimer);r.done=true;if(!settled){settled=true;fail(Error('MAINTENANCE_RELAY_DISCONNECTED'));}});
   child.stdin.end(wire+'\n');
  });
 }
 return Object.freeze({
  async callTool({name,arguments:a}){
   if(name===MAINTENANCE_AGENT_NAMES[0])return submit(a);
   if(!MAINTENANCE_AGENT_NAMES.slice(1).includes(name))deny();
   const terminal=stored(a);if(terminal)return {receipt:terminal};
   if(name===MAINTENANCE_AGENT_NAMES[1]&&(!current||current.id!==a.id))return {state:'DISCONNECTED_UNVERIFIED',id:a.id};
   const r=match(a);
   if(name===MAINTENANCE_AGENT_NAMES[1])return {state:r.done?'DISCONNECTED_UNVERIFIED':'PENDING',id:r.id};
   if(name===MAINTENANCE_AGENT_NAMES[2]){stop(r);return {state:'CANCEL_REQUESTED_UNVERIFIED',id:r.id};}
   deny();
  },
  close(){closed=true;stop(current);}
 });
}
