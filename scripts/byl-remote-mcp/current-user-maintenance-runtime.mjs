// Private stdio child launched only by the locally installed native Companion.
// No TCP listener, command dispatcher, policy writer or remote approval input.
import {readFileSync,realpathSync,lstatSync} from 'node:fs';
import {join,dirname,isAbsolute} from 'node:path';
import {createPublicKey,createPrivateKey} from 'node:crypto';
import {createInterface} from 'node:readline';
import {performance} from 'node:perf_hooks';
import {createMaintenanceWorker} from './current-user-maintenance-worker.mjs';
import {createWindowsMaintenanceBrowserAdapter} from './current-user-maintenance-browser.mjs';
const deny=()=>{throw Error('MAINTENANCE_HOST_DENIED');};
function fixedFile(p,max=65536){const f=lstatSync(p);if(!isAbsolute(p)||!f.isFile()||f.isSymbolicLink()||f.nlink!==1||f.size<1||f.size>max||realpathSync(p).toLowerCase()!==p.toLowerCase())deny();return p;}
function fixedDir(p){const d=lstatSync(p);if(!isAbsolute(p)||!d.isDirectory()||d.isSymbolicLink()||realpathSync(p).toLowerCase()!==p.toLowerCase())deny();return p;}
function readJson(p){return JSON.parse(readFileSync(fixedFile(p)).toString('utf8'));}
function emit(kind,value){process.stdout.write(JSON.stringify({kind,value})+'\n');}
if(process.platform!=='win32'||process.argv.length!==5||!(/^[a-f0-9]{64}$/.test(process.argv[3]))||!(/^[a-f0-9]{32}$/.test(process.argv[4])))deny();
const userBinding=process.argv[3],cfgFile=fixedFile(process.argv[2]),cfg=readJson(cfgFile);
const state=fixedDir(cfg.stateDir),work=fixedDir(join(state,'maintenance')),keys=fixedDir(join(state,'keys'));
if(cfg.deviceId!=='pairdoll-windows'||cfgFile!==join(state,'runtime-config.json')||
 cfg.gatewayPublicKeyFile!==join(keys,'gateway-public.pem')||cfg.deviceReceiptKeyFile!==join(keys,'device-receipt-private.pem'))deny();
const host=readJson(join(work,'host-config.json'));
if(!host||Object.keys(host).sort().join(',')!=='enabled,helperSha256,v'||host.v!==1||host.enabled!==true||!(/^[a-f0-9]{64}$/.test(host.helperSha256)))deny();
const hostPath=join(work,'host-config.json'),initialHost=JSON.stringify(host);
const leaseNonce=process.argv[4],leasePath=join(work,'host-lease-'+leaseNonce);
function nativeLeaseActive(){try{const p=readFileSync(fixedFile(leasePath,128),'utf8').split('|');const age=Date.now()-Number(p[1]);return p.length===3&&p[0]===leaseNonce&&/^\d{13}$/.test(p[1])&&p[2]==='ACTIVE'&&age>=0&&age<1500;}catch{return false;}}
const gatewayPublicKey=createPublicKey(readFileSync(fixedFile(cfg.gatewayPublicKeyFile)));
const receiptKey=createPrivateKey(readFileSync(fixedFile(cfg.deviceReceiptKeyFile)));
let releasePublicKey;
try{releasePublicKey=createPublicKey(readFileSync(fixedFile(join(work,'release-public.pem'))));}catch(e){if(e.code!=='ENOENT')throw e;}
const helper=join(dirname(realpathSync(process.argv[1])),'MaintenanceBrowserHelper.V1.exe');
const adapter=createWindowsMaintenanceBrowserAdapter({helper,helperSha256:host.helperSha256});
let heartbeat=-Infinity,revoked=false,started=false,finished=false,envelope=null,closed=false;
function localIdentity(){
 let hostValid=false;try{hostValid=JSON.stringify(readJson(hostPath))===initialHost;}catch{}
 return {localUserBinding:userBinding,localSession:1,localUnlocked:hostValid&&!revoked&&!closed&&performance.now()-heartbeat<1500&&nativeLeaseActive()};
}
const worker=createMaintenanceWorker({stateDir:state,gatewayPublicKey,receiptKey,releasePublicKey,localIdentity,...adapter});
function revoke(){revoked=true;heartbeat=-Infinity;}
async function run(){
 if(started||!envelope||!localIdentity().localUnlocked)return;
 started=true;
 try{
  const result=await worker.run(envelope,{onAccepted:receipt=>{emit('maintenance-pending',receipt);return true;}});
  finished=true;emit('maintenance-terminal',{receipt:result});
 }catch{finished=true;emit('fatal','MAINTENANCE_EXECUTION_DENIED');}
}
const input=createInterface({input:process.stdin,crlfDelay:Infinity});
input.on('line',line=>{
 try{
  if(finished||closed)return;
  if(Buffer.byteLength(line)>32768)deny();
  if(line.startsWith('REQUEST|')&&!envelope&&!started&&!revoked){envelope=JSON.parse(line.slice(8));return;}
  if(line==='HEARTBEAT'&&!revoked){heartbeat=performance.now();void run();return;}
  if(['LOCK','REVOKE','PIPE_LOST'].includes(line)){revoke();if(!started){finished=true;emit('fatal','MAINTENANCE_REVOKED');}return;}
  deny();
 }catch{revoke();if(!started){finished=true;emit('fatal','MAINTENANCE_FRAME_DENIED');}}
});
input.on('close',()=>{closed=true;revoke();});
emit('ready',true);
