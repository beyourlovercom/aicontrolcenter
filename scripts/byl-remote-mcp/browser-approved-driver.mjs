/**
 * Scoped driver for a separately authorized dedicated browser page.
 * Uses the existing Puppeteer page APIs; no remote eval, selector, URL or path.
 * The local host must own the browser and supply only its dedicated page.
 */
import {readFile,lstat,realpath} from 'node:fs/promises';
import {resolve,dirname,join,basename} from 'node:path';
import {createHash} from 'node:crypto';
import {prepareLocalBrowserManifest} from './browser-approved-device.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const denied=()=>{throw Error('LOCAL_BROWSER_SCOPE_DENIED');};
// Listen before selecting files; never equate chooser acceptance with upload success.
export function watchWordPressMedia(page,{origin,expected,timeoutMs,active}){
 const found=new Map();let stopped=false;
 const response=async r=>{try{if(stopped||!active())return;const u=new URL(r.url());if(u.origin!==origin||u.pathname!=='/wp-admin/async-upload.php'||r.request().method()!=='POST'||!r.ok())return;const size=Number(r.headers()['content-length']||0);if(size>262144)return;const text=await r.text();if(stopped||!active()||text.length>262144)return;const j=JSON.parse(text),d=j?.data;if(j?.success!==true||!Number.isSafeInteger(d?.id)||d.id<=0||!expected.includes(d?.filename))return;if([...found.values()].includes(d.id)&&found.get(d.filename)!==d.id)return;found.set(d.filename,d.id);}catch{}};
 page.on('response',response);
 return {async wait(){const end=performance.now()+timeoutMs;while(performance.now()<end){if(!active())denied();if(expected.every(n=>found.has(n)))return expected.map(filename=>({filename,id:found.get(filename)}));await new Promise(r=>setTimeout(r,100));}throw Error('LOCAL_BROWSER_UPLOAD_UNCONFIRMED');},close(){stopped=true;page.off('response',response);}};
}
export async function createScopedBrowserDriver({manifest,page,browser,fileRoot,signal,active}={}){
 const {manifest:m}=prepareLocalBrowserManifest(manifest);
 if(!page||!browser||typeof active!=='function'||typeof fileRoot!=='string')denied();
 const allowed=new Set(Object.values(m.targets)),origin=new URL(Object.values(m.targets)[0]).origin;
 const root=await realpath(fileRoot);let closed=false,navigated=false;
 const isActive=()=>!closed&&!signal?.aborted&&active()===true&&!page.isClosed();
 function guard(){if(!isActive())denied();}
 function checkPage(){guard();if(!allowed.has(page.url()))denied();}
 async function close(){if(closed)return;closed=true;await browser.close();}
 const intercept=r=>{try{
  if(!isActive()){void r.abort().catch(()=>{});return;}
  const u=new URL(r.url()),main=r.isNavigationRequest();
  if(u.origin!==origin||(main&&(!allowed.has(u.href)||r.frame()!==page.mainFrame()))){void r.abort().catch(()=>{});return;}
  void r.continue().catch(()=>{});
 }catch{void r.abort().catch(()=>{});}};
 try{guard();if(page.url()!=='about:blank')denied();await page.setRequestInterception(true);page.on('request',intercept);page.on('popup',p=>{void p.close().catch(()=>{});void close().catch(()=>{});});}
 catch(e){await close().catch(()=>{});throw e;}
 const need=(name,key)=>{const s=m.elements[name]?.[key];if(!s)denied();return s;};
 async function approvedFiles(ids){
  if(!Array.isArray(ids)||ids.length<1||ids.length>5||new Set(ids).size!==ids.length)denied();
  const result=[];
  for(const id of ids){const f=m.files[id];if(!f)denied();const candidate=join(root,f.name),stat=await lstat(candidate),actual=await realpath(candidate);
   if(!stat.isFile()||stat.isSymbolicLink()||dirname(actual)!==root||basename(actual)!==f.name||stat.size!==f.size||sha(await readFile(actual))!==f.sha256)denied();result.push(actual);}
  return result;
 }
 return Object.freeze({close,async call(op){
  guard();const a=op.arguments;
  if(op.name==='desktop_status')return {ok:true,connected:true,mode:'dedicated-browser'};
  if(op.name==='browser_list_tabs')return {ok:true,tabs:navigated&&allowed.has(page.url())?[{id:m.pageId,title:(await page.title()).slice(0,200)}]:[]};
  if(a.pageId!==m.pageId)denied();
  if(op.name==='browser_navigate'){const url=m.targets[a.targetId];if(!allowed.has(url)||(!navigated&&page.url()!=='about:blank')||(navigated&&!allowed.has(page.url())))denied();await page.goto(url,{waitUntil:'domcontentloaded',timeout:10000});checkPage();navigated=true;return {ok:true,targetId:a.targetId};}
  checkPage();
  if(op.name==='browser_click'){await page.click(need(op.name,a.elementId));checkPage();return {ok:true};}
  if(op.name==='browser_type'){const s=need(op.name,a.elementId),t=m.texts[a.textId];if(typeof t!=='string')denied();
   const allowedInput=await page.$eval(s,el=>el instanceof HTMLTextAreaElement||(el instanceof HTMLInputElement&&['text','search','email','url','tel'].includes(el.type)));if(!allowedInput)denied();
   checkPage();await page.click(s,{clickCount:3});await page.keyboard.press('Backspace');if(t)await page.type(s,t);checkPage();
   if(await page.$eval(s,el=>el.value)!==t)denied();return {ok:true};}
  if(op.name==='browser_upload_file'){
   const s=need(op.name,a.elementId),paths=await approvedFiles(a.fileIds),expected=a.fileIds.map(id=>m.files[id].name);checkPage();const el=await page.$(s);if(!el)denied();
   const kind=await page.$eval(s,(el,count)=>{if(el instanceof HTMLInputElement&&el.type==='file'&&(el.multiple||count===1))return 'input';if((el instanceof HTMLButtonElement||(el instanceof HTMLInputElement&&el.type==='button'))&&!el.disabled)return 'button';return 'denied';},paths.length);
   checkPage();
   const confirmation=m.uploadConfirmation;if(confirmation&&confirmation.elementId!==a.elementId)denied();
   const watcher=confirmation?watchWordPressMedia(page,{origin,expected,timeoutMs:confirmation.timeoutMs,active:isActive}):null;
   try{
   if(kind==='input'){await el.uploadFile(...paths);checkPage();const names=await page.$eval(s,el=>Array.from(el.files,f=>f.name));if(names.length!==paths.length||names.some((n,i)=>n!==expected[i]))denied();const attachments=watcher?await watcher.wait():null;checkPage();return {ok:true,selectedFiles:names,selectionMethod:'input',serverUploadVerified:!!attachments,...(attachments?{attachments}:{})};}
   if(kind!=='button')denied();
   // The approved button may open a hidden file input (e.g. a media uploader).
   // Intercept only this page's next chooser; never accept an OS dialog or arbitrary path.
   const [chooser]=await Promise.all([page.waitForFileChooser({timeout:8000}),page.click(s)]);
   try{checkPage();if(paths.length>1&&!chooser.isMultiple())denied();await chooser.accept(paths);checkPage();}
   catch(e){await chooser.cancel().catch(()=>{});throw e;}
   const attachments=watcher?await watcher.wait():null;checkPage();return {ok:true,selectedFiles:expected,selectionMethod:'file-chooser',serverUploadVerified:!!attachments,...(attachments?{attachments}:{})};
   }finally{watcher?.close();}
  }
  if(op.name==='browser_wait'){const c=m.conditions[a.conditionId];if(!c||!Number.isInteger(a.timeoutMs)||a.timeoutMs<1||a.timeoutMs>10000)denied();await page.waitForFunction((s,t)=>document.querySelector(s)?.textContent===t,{timeout:a.timeoutMs},c.selector,c.text);checkPage();return {ok:true};}
  if(op.name==='browser_get_page'){const title=(await page.title()).slice(0,200),text=await page.$eval('body',el=>el.innerText.slice(0,4096));checkPage();return {ok:true,title,text};}
  if(op.name==='desktop_screenshot'){let image=Buffer.from(await page.screenshot({type:'png'})),mimeType='image/png';if(image.length>30000){image=Buffer.from(await page.screenshot({type:'jpeg',quality:35}));mimeType='image/jpeg';}checkPage();if(image.length<1||image.length>30000)denied();return {ok:true,mimeType,data:image.toString('base64'),sha256:sha(image)};}
  denied();
 }});
}
