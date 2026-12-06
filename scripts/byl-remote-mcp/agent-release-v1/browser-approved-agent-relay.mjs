/**
 * Agent-side bridge to the existing native local-consent pipe. A single
 * active relay, fixed executable/arguments, no remote process-control API.
 * The relay lives only for the lifetime of the approved Agent process.
 */
import {spawn} from 'node:child_process';
import {isAbsolute,basename} from 'node:path';
import {createInterface} from 'node:readline';
export const BROWSER_AGENT_NAMES=Object.freeze(['desktop_submit_signed_plan','desktop_get_signed_plan_result','desktop_cancel_signed_plan']);
const id=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const fail=()=>{throw Error('BROWSER_AGENT_RELAY_DENIED');};
export function createBrowserAgentRelay({executable,deviceId='007windows',spawnImpl=spawn,clock=Date.now}={}){
 if(!['007windows','windows','pairdoll-windows'].includes(deviceId)||typeof executable!=='string'||!isAbsolute(executable)||basename(executable).toLowerCase()!=='browsercompanion.v1.exe'||typeof spawnImpl!=='function')fail();
 let current=null,closed=false;
 function stop(r){if(r?.child&&!r.child.killed)r.child.kill();}
 function match(a){if(!a||Object.keys(a).length!==2||!id(a.id)||!hash(a.principalHash)||!current||current.id!==a.id||current.principalHash!==a.principalHash)fail();return current;}
 async function submit(a){
  if(closed||!a||Object.keys(a).length!==1||!a.envelope?.body||!id(a.envelope.body.id)||!hash(a.envelope.body.principalHash)||a.envelope.body.device!==deviceId||a.envelope.body.session!==1||!Number.isSafeInteger(a.envelope.body.expires)||a.envelope.body.expires<=clock())fail();
  if(current&&!current.done)throw Error('BROWSER_AGENT_BUSY');
  const wire=JSON.stringify(a.envelope);if(Buffer.byteLength(wire)>32760)fail();
  const r={id:a.envelope.body.id,principalHash:a.envelope.body.principalHash,done:false,pending:null,terminal:null,child:null};current=r;
  const child=spawnImpl(executable,['--relay'],{shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});r.child=child;
  child.stderr.resume();const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
  return new Promise((resolve,reject)=>{
   let settled=false,n=0;const timeout=setTimeout(()=>{if(!settled){settled=true;reject(Error('BROWSER_AGENT_PENDING_TIMEOUT'));}r.done=true;stop(r);},Math.max(1,Math.min(300000,a.envelope.body.expires-clock())));
   const pendingTimer=setTimeout(()=>{if(!settled){settled=true;reject(Error('BROWSER_AGENT_PENDING_TIMEOUT'));r.done=true;stop(r);}},22000);
   function bad(){r.done=true;clearTimeout(timeout);clearTimeout(pendingTimer);if(!settled){settled=true;reject(Error('BROWSER_AGENT_RELAY_FAILED'));}stop(r);}
   child.on('error',bad);child.stdin.on('error',bad);
   lines.on('line',line=>{try{if(Buffer.byteLength(line)>65536||++n>2)fail();const msg=JSON.parse(line);
    if(n===1){if(msg?.body?.event!=='PENDING'||msg.body.id!==r.id||msg.body.principalHash!==r.principalHash)fail();r.pending=msg;clearTimeout(pendingTimer);settled=true;resolve(msg);}
    else{if(msg?.receipt?.body?.id!==r.id||msg.receipt.body.principalHash!==r.principalHash||!['COMPLETED','FAILED','REVOKED','EXPIRED'].includes(msg.receipt.body.event))fail();r.terminal=msg;r.done=true;clearTimeout(timeout);}
   }catch{bad();}});
   child.on('close',()=>{clearTimeout(timeout);clearTimeout(pendingTimer);r.done=true;if(!settled){settled=true;reject(Error('BROWSER_AGENT_RELAY_DISCONNECTED'));}});
   child.stdin.end(wire+'\n');
  });
 }
 return Object.freeze({listTools:()=>BROWSER_AGENT_NAMES.map(name=>({name,description:'Internal signed desktop plan relay'})),
 async callTool({name,arguments:a}){if(name===BROWSER_AGENT_NAMES[0])return await submit(a);
  const r=match(a);if(name===BROWSER_AGENT_NAMES[1])return r.terminal||{state:r.done?'DISCONNECTED_UNVERIFIED':'PENDING',id:r.id};
  if(name===BROWSER_AGENT_NAMES[2]){stop(r);return {state:'CANCEL_REQUESTED_UNVERIFIED',id:r.id};}fail();},
 close(){closed=true;stop(current);}});
}
