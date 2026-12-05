// Fixed service entry: no network listener until the SCM host owns the child job.
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import {join,dirname,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const dir=dirname(fileURLToPath(import.meta.url));
export async function runFixedBrowserRelay({input=process.stdin,start}={}){
 const lines=createInterface({input,crlfDelay:Infinity});
 const token=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{lines.close();reject(Error('SERVICE_START_TIMEOUT'));},10000);
  lines.once('line',line=>{clearTimeout(timer);resolve(line);lines.close();});
  lines.once('close',()=>{clearTimeout(timer);reject(Error('SERVICE_START_DENIED'));});
 });
 if(token!=='BYL_BROWSER_RELAY_START')throw Error('SERVICE_START_DENIED');
 const cfg=JSON.parse(readFileSync(join(dir,'relay-service-config.json'),'utf8'));
 if(!cfg||Object.keys(cfg).sort().join(',')!=='auditFile,gatewayPublicKeyFile,signedExeSHA256'||
  !isAbsolute(cfg.auditFile)||!isAbsolute(cfg.gatewayPublicKeyFile)||
  !/^[a-fA-F0-9]{64}$/.test(cfg.signedExeSHA256))throw Error('SERVICE_CONFIG_DENIED');
 const exe=join(dir,'BrowserCompanion.V1.exe');
 if(createHash('sha256').update(readFileSync(exe)).digest('hex')!==cfg.signedExeSHA256.toLowerCase())throw Error('SERVICE_EXE_HASH_DENIED');
 const launch=start??(await import('./browser-relay-local-binding.mjs')).startLocalBrowserRelay;
 return launch({env:{DC_AGENT_MCP_ENTRY_FILE:fileURLToPath(import.meta.url),DC_AGENT_AUDIT_FILE:cfg.auditFile,DC_AGENT_GATEWAY_PUBLIC_KEY_FILE:cfg.gatewayPublicKeyFile,DC_AGENT_BROWSER_COMPANION_EXE:exe}});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 runFixedBrowserRelay().then(()=>console.log('FIXED_BROWSER_RELAY_STARTED'),()=>{console.error('FIXED_BROWSER_RELAY_DENIED');process.exitCode=1;});
}
