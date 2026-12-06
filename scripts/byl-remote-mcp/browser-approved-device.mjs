/**
 * Device-side approval state machine for the browser MVP. One signed request,
 * one run authorized by local UI or an explicitly enrolled standing policy. Only the interactive host receives local methods;
 * Agent ingress receives submit and disconnect, never approve or heartbeat.
 * Local resource manifest and driver are trusted private device bindings.
 */
import {createHash,sign} from 'node:crypto';
import {verifyBrowserPlanEnvelope,hashBrowserResults} from './browser-approved-submit.mjs';
import {BROWSER_TOOLS,BROWSER_DEVICE_IDS} from './browser-approved-plan.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const clone=v=>JSON.parse(JSON.stringify(v));
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const id=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const selector=v=>typeof v==='string'&&/^#[A-Za-z][A-Za-z0-9_-]{0,80}$/.test(v);
const exact=(v,ks)=>plain(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
function deny(){throw Error('LOCAL_BROWSER_MANIFEST_DENIED');}
function stable(v){if(Array.isArray(v))return v.map(stable);if(plain(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));return v;}
function checkMap(v,fn){if(!plain(v)||Object.keys(v).length>64||Object.entries(v).some(([k,x])=>!id(k)||!fn(x)))deny();}
export function prepareLocalBrowserManifest(raw,deviceId='007windows'){
 if(!BROWSER_DEVICE_IDS.includes(deviceId))deny();
 const m=clone(raw);
 const required=['planId','pageId','targets','elements','texts','files','conditions'];
 if(!exact(m,Object.hasOwn(m,'uploadConfirmation')?[...required,'uploadConfirmation']:required)||!id(m.planId)||!id(m.pageId))deny();
 checkMap(m.targets,v=>{try{const u=new URL(v);return typeof v==='string'&&v.length<=2048&&u.protocol==='https:'&&u.href===v&&!u.username&&!u.password&&!u.search&&!u.hash&&!/%2f|%5c/i.test(u.pathname);}catch{return false;}});
 if(!Object.keys(m.targets).length||new Set(Object.values(m.targets).map(v=>new URL(v).origin)).size!==1)deny();
 if(!exact(m.elements,['browser_click','browser_type','browser_upload_file']))deny();
 for(const v of Object.values(m.elements))checkMap(v,selector);
 checkMap(m.texts,v=>typeof v==='string'&&v.length<=256&&!/[\x00-\x1f\x7f]/.test(v));
 checkMap(m.files,v=>exact(v,['name','sha256','size'])&&typeof v.name==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,100}\.(png|jpe?g|webp)$/i.test(v.name)&&sha(v.sha256)&&Number.isSafeInteger(v.size)&&v.size>0&&v.size<=10*1024*1024);
 if(new Set(Object.values(m.files).map(v=>v.name.toLowerCase())).size!==Object.keys(m.files).length)deny();
 checkMap(m.conditions,v=>exact(v,['selector','text'])&&selector(v.selector)&&typeof v.text==='string'&&v.text.length<=256&&!/[\x00-\x1f\x7f]/.test(v.text));
 if(Object.hasOwn(m,'uploadConfirmation')){const u=m.uploadConfirmation;if(!exact(u,['mode','elementId','timeoutMs'])||u.mode!=='wordpress-media'||!id(u.elementId)||!Object.hasOwn(m.elements.browser_upload_file,u.elementId)||!Number.isInteger(u.timeoutMs)||u.timeoutMs<1000||u.timeoutMs>60000||Object.values(m.targets).some(v=>new URL(v).pathname!=='/wp-admin/media-new.php'))deny();}
 const resourceDigest=hash(JSON.stringify(stable(m)));
 const scope={device:deviceId,planId:m.planId,resourceDigest,tools:[...BROWSER_TOOLS],pages:[m.pageId],targets:m.targets,elements:Object.fromEntries(Object.entries(m.elements).map(([k,v])=>[k,Object.keys(v)])),texts:Object.keys(m.texts),files:Object.keys(m.files),conditions:Object.keys(m.conditions)};
 return {manifest:m,scope};
}
export function localPlanPreview(envelope,manifest){
 return envelope.body.operations.map(({name,arguments:a})=>({name,pageId:a.pageId, target:a.targetId?manifest.targets[a.targetId]:undefined,element:a.elementId?manifest.elements[name]?.[a.elementId]:undefined,text:a.textId?manifest.texts[a.textId]:undefined,files:a.fileIds?.map(k=>manifest.files[k]),uploadConfirmation:name==='browser_upload_file'?manifest.uploadConfirmation:undefined,condition:a.conditionId?manifest.conditions[a.conditionId]:undefined,timeoutMs:a.timeoutMs}));
}
// Policy is private device configuration, never a request argument. Bind it
// to one authenticated principal and exact local manifest; absence/expiry
// never grants execution. No fallback to policy on malformed input.
export function standingAuthorizationMatches(policy,b,now=Date.now()){
 return exact(policy,['v','enabled','principalHash','device','session','planId','resourceDigest','validUntil'])&&
 policy.v===1&&policy.enabled===true&&sha(policy.principalHash)&&policy.principalHash===b?.principalHash&&
 BROWSER_DEVICE_IDS.includes(policy.device)&&b?.device===policy.device&&policy.session===1&&b.session===policy.session&&
 id(policy.planId)&&policy.planId===b.planId&&sha(policy.resourceDigest)&&policy.resourceDigest===b.resourceDigest&&
 Number.isSafeInteger(policy.validUntil)&&policy.validUntil>now;
}
export function createLocalBrowserSession({manifest,publicKey,receiptKey,audit,acceptOnce,consumeOnce,openDriver,localUnlocked,readStandingPolicy,deviceId='007windows',clock=Date.now,monotonic=()=>performance.now()}={}){
 if([audit,acceptOnce,consumeOnce,openDriver,localUnlocked,clock,monotonic].some(f=>typeof f!=='function')||receiptKey?.type!=='private'||receiptKey.asymmetricKeyType!=='ed25519')throw Error('LOCAL_BROWSER_BINDINGS_REQUIRED');
 const prepared=prepareLocalBrowserManifest(manifest,deviceId),m=prepared.manifest,scope=prepared.scope;
 let env,requestDigest,state='IDLE',beat=-Infinity,driver,closed=false,epoch=0,controller,policyRun=false,policyDigest=null;
 function currentPolicyDigest(){try{const p=typeof readStandingPolicy==='function'?readStandingPolicy():null;return standingAuthorizationMatches(p,env?.body,clock())?hash(JSON.stringify(stable(p))):null;}catch{return null;}}
 function policyAllows(){const digest=currentPolicyDigest();return digest!==null&&(!policyRun||digest===policyDigest);}
 const terminal=new Set(['REVOKED','EXPIRED','FAILED','COMPLETED']);
 function stop(){controller?.abort();if(driver){const d=driver;driver=null;try{Promise.resolve(d.close()).catch(()=>{});}catch{}}}
 function record(event,step=-1,resultDigest=''){
  const body={v:1,event,id:env.body.id,requestDigest,principalHash:env.body.principalHash,device:scope.device,session:1,step,resultDigest,at:clock()};
  const receipt={body,sig:sign(null,Buffer.from(JSON.stringify(body)),receiptKey).toString('base64')};
  if(audit(receipt)!==true){state='FAILED';epoch++;stop();throw Error('LOCAL_BROWSER_AUDIT_FAILED');}
  state=event==='STEP_START'||event==='STEP_RESULT'?'RUNNING':event;return receipt;
 }
 function revoke(event='REVOKED'){if(!env||terminal.has(state))return null;epoch++;stop();return record(event);}
 function alive(){return !closed&&state==='RUNNING'&&clock()<env.body.expires&&monotonic()-beat<1500&&localUnlocked()===true&&(!policyRun||policyAllows());}
 function check(){if(!alive())throw Error('LOCAL_BROWSER_AUTH_LOST');verifyBrowserPlanEnvelope(env,{scope,publicKey,now:clock()});}
 function submit(raw){if(closed||state!=='IDLE')throw Error('LOCAL_BROWSER_BUSY');
  const candidate=clone(raw),v=verifyBrowserPlanEnvelope(candidate,{scope,publicKey,now:clock()});
  if(acceptOnce(candidate.body.id,v.requestDigest)!==true)throw Error('LOCAL_BROWSER_REPLAY');
  env=candidate;requestDigest=v.requestDigest;return record('PENDING');
 }
 function heartbeat(){if(closed)return;if(localUnlocked()!==true){revoke();return;}beat=monotonic();}
 async function authorize(requestId,mode){
  if(closed||state!=='PENDING'||env.body.id!==requestId||localUnlocked()!==true||monotonic()-beat>=1500)throw Error('LOCAL_BROWSER_NO_APPROVAL');
  verifyBrowserPlanEnvelope(env,{scope,publicKey,now:clock()});
  if(mode==='policy'){policyDigest=currentPolicyDigest();if(!policyDigest)throw Error('LOCAL_BROWSER_POLICY_DENIED');}
  policyRun=mode==='policy';record(policyRun?'POLICY_AUTHORIZED':'APPROVED');if(consumeOnce(env.body.id,requestDigest)!==true){revoke('FAILED');throw Error('LOCAL_BROWSER_CONSUMED');}
  record('CONSUMED');state='RUNNING';controller=new AbortController();const generation=epoch;
  try{
   check();const opened=await openDriver({manifest:clone(m),signal:controller.signal,active:alive});if(epoch!==generation||!alive()){await opened.close();throw Error('LOCAL_BROWSER_AUTH_LOST');}driver=opened;
   const results=[];
   for(let i=0;i<env.body.operations.length;i++){
    check();record('STEP_START',i);const op=clone(env.body.operations[i]);const result=await driver.call(op,{signal:controller.signal,active:alive});check();
    if(!plain(result)||result.ok!==true)throw Error('LOCAL_BROWSER_ACTION_FAILED');
    const digest=hash(JSON.stringify(result));record('STEP_RESULT',i,digest);results.push({step:i,name:op.name,result});
   }
   check();await driver.close();driver=null;check();const receipt=record('COMPLETED',-1,hashBrowserResults(results));return {receipt,results};
  }catch(e){if(!terminal.has(state))revoke('FAILED');throw e;}finally{stop();}
 }
 function tick(){if(!env||terminal.has(state))return;if(clock()>=env.body.expires)revoke('EXPIRED');else if(state!=='PENDING'&&(monotonic()-beat>=1500||localUnlocked()!==true||(policyRun&&!policyAllows())))revoke();}
 return Object.freeze({ingress:Object.freeze({submit,disconnect:()=>revoke()}),local:Object.freeze({preview:()=>state==='PENDING'?{id:env.body.id,principalHash:env.body.principalHash,plan:localPlanPreview(env,m),authorizationMode:policyAllows()?'standing-policy':'local-click'}:null,heartbeat,approve:id=>authorize(id,'manual'),authorizePolicy:id=>authorize(id,'policy'),revoke,tick,close:()=>{closed=true;revoke();}}),status:()=>state});
}
