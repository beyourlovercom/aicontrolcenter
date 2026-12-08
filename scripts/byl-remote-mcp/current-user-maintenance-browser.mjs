// Trusted Windows host adapter: no request-derived paths, shell, URL or process args.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,openSync,writeFileSync,fsyncSync,closeSync,realpathSync,lstatSync,mkdtempSync} from 'node:fs';
import {join,dirname,basename,isAbsolute} from 'node:path';
import puppeteer from 'puppeteer-core';
import {verifyBrowserPackageBytes} from './current-user-maintenance-contract.mjs';

const deny=()=>{throw Error('MAINTENANCE_BROWSER_DENIED');};
function checkedFile(p,max){const f=lstatSync(p);if(!isAbsolute(p)||!f.isFile()||f.isSymbolicLink()||f.nlink!==1||f.size<1||f.size>max||realpathSync(p).toLowerCase()!==p.toLowerCase())deny();return p;}
function checkedDir(p){const d=lstatSync(p);if(!isAbsolute(p)||!d.isDirectory()||d.isSymbolicLink()||realpathSync(p).toLowerCase()!==p.toLowerCase())deny();return p;}
const hash=b=>createHash('sha256').update(b).digest('hex');
function watch(guard,abort,ms){
 guard();const tick=setInterval(()=>{try{guard();}catch{abort();}},200);
 const timeout=setTimeout(abort,ms);
 return ()=>{clearInterval(tick);clearTimeout(timeout);};
}
async function fixedHelper({helper,helperSha256,args,expected,guard,timeout}){
 guard();
 if(hash(readFileSync(checkedFile(helper,2*1024*1024)))!==helperSha256)deny();
 const ac=new AbortController(),stop=watch(guard,()=>ac.abort(),timeout);
 let child,output='',bad=false;
 try{
  return await new Promise((ok,fail)=>{
   child=spawn(helper,args,{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe'],signal:ac.signal});
   child.stdout.on('data',x=>{output+=x.toString();if(output.length>1024){bad=true;ac.abort();}});
   child.stderr.resume();
   child.on('error',()=>{bad=true;});
   child.on('close',code=>{try{guard();if(bad||ac.signal.aborted||code!==0||output.trim()!==expected)deny();ok(true);}catch(e){fail(e);}});
  });
 }finally{stop();}
}
// Fixed fresh profile only. No current Chrome profile access, no port,
// no --no-sandbox, no credential/session copy. A failed launch is not success.
export async function launchIsolatedMaintenanceBrowser({executable,workDir,guard}){
 if(process.platform!=='win32'||basename(executable).toLowerCase()!=='chrome.exe')deny();
 checkedFile(executable,300*1024*1024);checkedDir(workDir);guard();
 const profile=mkdtempSync(join(workDir,'probe-'));
 let browser,passed=false;
 const ac=new AbortController(),stop=watch(guard,()=>ac.abort(),15000);
 try{
  browser=await puppeteer.launch({executablePath:executable,userDataDir:profile,headless:false,pipe:true,args:['--no-first-run','--disable-sync','--disable-background-networking'],timeout:15000,signal:ac.signal});
  guard();if(ac.signal.aborted)deny();
  const pages=await browser.pages();
  if(pages.length!==1||pages[0].url()!=='about:blank')deny();
  guard();if(ac.signal.aborted)deny();
  passed=true;
 }catch{return false;}
 finally{
  // Close only our own launched browser. Retain the isolated profile for local
  // inspection; no recursive removal of remotely influenced paths.
  ac.abort();if(browser){try{await browser.close();}catch{passed=false;}}
  stop();
 }
 return passed;
}
export function createWindowsMaintenanceBrowserAdapter({helper,helperSha256}={}){
 if(process.platform!=='win32'||typeof helperSha256!=='string'||!/^[a-f0-9]{64}$/.test(helperSha256)||basename(helper)!=='MaintenanceBrowserHelper.V1.exe')deny();
 checkedFile(helper,2*1024*1024);
 const run=(args,expected,guard,timeout)=>fixedHelper({helper,helperSha256,args,expected,guard,timeout});
 return Object.freeze({
  async browserProbe({executable,workDir,guard}){
   await run(['verify',checkedFile(executable,300*1024*1024)],'BROWSER_SIGNATURE_PASS',guard,8000);
   return launchIsolatedMaintenanceBrowser({executable,workDir,guard});
  },
  async stageApprovedBrowser({bytes,release,dest,guard}){
   verifyBrowserPackageBytes(bytes,release);guard();checkedDir(dest);
   const archive=join(dest,'browser.zip'),executable=join(dest,'chrome-win64','chrome.exe');
   const fd=openSync(archive,'wx',0o600);try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
   guard();
   await run(['stage',executable,archive,dest,release.body.packageSha256,release.body.version],'APPROVED_BROWSER_STAGED',guard,20000);
   guard();checkedFile(executable,300*1024*1024);
   return {executable};
  }
 });
}
