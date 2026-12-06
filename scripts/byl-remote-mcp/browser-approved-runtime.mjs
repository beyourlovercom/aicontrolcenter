/**
 * Interactive Windows child. Launched only by the locally installed Companion
 * over private stdio. No listener, remote shell or approval API.
 * The deployment owner provisions private config, ACLs and signed binary.
 */
import {readFileSync,openSync,writeFileSync,fsyncSync,closeSync,realpathSync,lstatSync} from 'node:fs';
import {resolve,join,dirname,isAbsolute} from 'node:path';
import {createPrivateKey,createPublicKey} from 'node:crypto';
import {createInterface} from 'node:readline';
import {createLocalBrowserSession,prepareLocalBrowserManifest} from './browser-approved-device.mjs';
import {createScopedBrowserDriver} from './browser-approved-driver.mjs';
import puppeteer from 'puppeteer-core';
const fail=()=>{throw Error('LOCAL_BROWSER_RUNTIME_CONFIG_DENIED');};
function dir(p){if(typeof p!=='string'||!isAbsolute(p)||!lstatSync(p).isDirectory()||lstatSync(p).isSymbolicLink())fail();return realpathSync(p);}
function file(p){if(typeof p!=='string'||!isAbsolute(p)||!lstatSync(p).isFile()||lstatSync(p).isSymbolicLink())fail();return realpathSync(p);}
function durable(path,data,flag){const fd=openSync(path,flag,0o600);try{writeFileSync(fd,data);fsyncSync(fd);}finally{closeSync(fd);}}
function emit(kind,value){process.stdout.write(JSON.stringify({kind,value})+'\n');}
if(process.platform!=='win32'||process.argv.length!==3)fail();
const cfgFile=file(process.argv[2]),cfg=JSON.parse(readFileSync(cfgFile,'utf8'));
const state=dir(cfg.stateDir),files=dir(cfg.fileRoot),profile=dir(cfg.profileDir);
if(dirname(profile)!==state||dirname(files)!==state||profile===files||state===profile||state===files)fail();
const executable=file(cfg.browserExecutable);
if(!/\\(?:chrome|msedge)\.exe$/i.test(executable))fail();
const manifest=JSON.parse(readFileSync(file(cfg.manifestFile),'utf8'));
const deviceId=cfg.deviceId??'007windows';prepareLocalBrowserManifest(manifest,deviceId);
const publicKey=createPublicKey(readFileSync(file(cfg.gatewayPublicKeyFile)));
const receiptKey=createPrivateKey(readFileSync(file(cfg.deviceReceiptKeyFile)));
// The policy file is fixed under the private state directory, absent by default.
// Re-read on every guard, so deleting, disabling, expiring or changing it revokes.
const policyPath=join(state,'standing-authorization.json');
const readStandingPolicy=()=>{try{return JSON.parse(readFileSync(file(policyPath),'utf8'));}catch{return null;}};
let unlocked=false,lastReceipt,terminalSent=false,closed=false,pendingPolicyId=null;
const terminal=new Set(['REVOKED','EXPIRED','FAILED','COMPLETED']);
function finish(receipt,results){if(terminalSent||!receipt)return;terminalSent=true;emit('terminal',{receipt,results:results||[]});}
const session=createLocalBrowserSession({manifest,publicKey,receiptKey,localUnlocked:()=>unlocked,readStandingPolicy,deviceId,
 audit:r=>{durable(join(state,'audit.jsonl'),JSON.stringify(r)+'\n','a');lastReceipt=r;return true;},
 acceptOnce:(id,digest)=>{durable(join(state,'accepted-'+id),digest,'wx');return true;},
 consumeOnce:(id,digest)=>{durable(join(state,'used-'+id),digest,'wx');return true;},
 openDriver:async({manifest,signal,active})=>{
  if(!active()||signal.aborted)throw Error('LOCAL_BROWSER_AUTH_LOST');
  const browser=await puppeteer.launch({executablePath:executable,userDataDir:profile,headless:false,pipe:true,args:['--no-first-run','--disable-sync','--disable-background-networking'],timeout:15000});
  try{if(!active()||signal.aborted)throw Error('LOCAL_BROWSER_AUTH_LOST');const pages=await browser.pages();if(pages.length!==1||pages[0].url()!=='about:blank')throw Error('DEDICATED_PROFILE_NOT_BLANK');return await createScopedBrowserDriver({manifest,page:pages[0],browser,fileRoot:files,signal,active});}
  catch(e){await browser.close().catch(()=>{});throw e;}
 }});
function revoke(){unlocked=false;pendingPolicyId=null;try{const r=session.ingress.disconnect();if(r)finish(r);}catch{emit('fatal','LOCAL_BROWSER_REVOKE_FAILED');}}
function run(id,policy){
 const result=policy?session.local.authorizePolicy(id):session.local.approve(id);
 result.then(r=>finish(r.receipt,r.results)).catch(()=>{if(lastReceipt&&terminal.has(lastReceipt.body.event))finish(lastReceipt);else{revoke();emit('fatal','LOCAL_BROWSER_ACTION_FAILED');}});
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',line=>{try{
 if(closed||Buffer.byteLength(line)>32768)throw Error('LOCAL_FRAME');
 if(line.startsWith('REQUEST|')){const receipt=session.ingress.submit(JSON.parse(line.slice(8)));const preview=session.local.preview();if(preview.authorizationMode==='standing-policy')pendingPolicyId=preview.id;emit('pending',{receipt,preview});return;}
 if(line==='HEARTBEAT'){unlocked=true;session.local.heartbeat();if(pendingPolicyId){const id=pendingPolicyId;pendingPolicyId=null;run(id,true);}return;}
 if(line==='LOCK'||line==='REVOKE'||line==='PIPE_LOST'){revoke();return;}
 if(line.startsWith('APPROVE|')){if(pendingPolicyId)throw Error('LOCAL_BROWSER_POLICY_PENDING');run(line.slice(8),false);return;}
 throw Error('LOCAL_FRAME');
 }catch{revoke();emit('fatal','LOCAL_BROWSER_REQUEST_DENIED');}});
const timer=setInterval(()=>{try{session.local.tick();if(lastReceipt&&terminal.has(lastReceipt.body.event)&&lastReceipt.body.event!=='COMPLETED')finish(lastReceipt);}catch{revoke();emit('fatal','LOCAL_BROWSER_TICK_FAILED');}},250);
input.on('close',()=>{closed=true;revoke();clearInterval(timer);session.local.close();});
emit('ready',true);
