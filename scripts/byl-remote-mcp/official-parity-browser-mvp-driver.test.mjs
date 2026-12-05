import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createScopedBrowserDriver} from './browser-approved-driver.mjs';
const target='https://example.test/approved';
async function setup(t,{multiple=true,revokeOnClick=false,kind='button'}={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'byl-approved-chooser-')));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const files={};for(const id of ['one','two']){const data=Buffer.from('test '+id),name=id+'.jpg';await writeFile(join(root,name),data);files[id]={name,size:data.length,sha256:createHash('sha256').update(data).digest('hex')};}
 let url='about:blank',active=true,clicked=0,accepted=[],cancelled=0,armed=false,closeCount=0;
 const chooser={isMultiple:()=>multiple,accept:async paths=>{accepted=paths;},cancel:async()=>{cancelled++;}};
 const page={isClosed:()=>false,url:()=>url,setRequestInterception:async()=>{},on:()=>{},goto:async x=>{url=x;},$:async()=>({uploadFile:async(...paths)=>{accepted=paths;}}),$eval:async(_s,_f,count)=>count===undefined?Object.values(files).map(x=>x.name):kind,waitForFileChooser:async()=>{armed=true;return chooser;},click:async()=>{assert.equal(armed,true);clicked++;if(revokeOnClick)active=false;}};
 const manifest={planId:'approved',pageId:'page',targets:{home:target},elements:{browser_click:{},browser_type:{},browser_upload_file:{upload:'#upload-button'}},texts:{},files,conditions:{}};
 const driver=await createScopedBrowserDriver({manifest,page,browser:{close:async()=>{closeCount++;}},fileRoot:root,active:()=>active});
 t.after(()=>driver.close());await driver.call({name:'browser_navigate',arguments:{pageId:'page',targetId:'home'}});
 return {root,driver,upload:()=>driver.call({name:'browser_upload_file',arguments:{pageId:'page',elementId:'upload',fileIds:['one','two']}}),counts:()=>({clicked,accepted,cancelled,closeCount})};
}
test('approved button chooser accepts only staged files and does not claim server upload',async t=>{const f=await setup(t);const r=await f.upload();assert.deepEqual(r,{ok:true,selectedFiles:['one.jpg','two.jpg'],selectionMethod:'file-chooser',serverUploadVerified:false});assert.equal(f.counts().clicked,1);assert.deepEqual(f.counts().accepted,[join(f.root,'one.jpg'),join(f.root,'two.jpg')]);});
test('revocation before chooser acceptance closes selection without uploading',async t=>{const f=await setup(t,{revokeOnClick:true});await assert.rejects(f.upload,/LOCAL_BROWSER_SCOPE_DENIED/);assert.deepEqual(f.counts().accepted,[]);assert.equal(f.counts().cancelled,1);});
test('single-file chooser denies multi-file plan without selection',async t=>{const f=await setup(t,{multiple:false});await assert.rejects(f.upload,/LOCAL_BROWSER_SCOPE_DENIED/);assert.deepEqual(f.counts().accepted,[]);assert.equal(f.counts().cancelled,1);});
test('changed staged file denied before clicking uploader',async t=>{const f=await setup(t);await writeFile(join(f.root,'one.jpg'),'changed');await assert.rejects(f.upload,/LOCAL_BROWSER_SCOPE_DENIED/);assert.equal(f.counts().clicked,0);});
test('existing direct file-input selection still works',async t=>{const f=await setup(t,{kind:'input'});const r=await f.upload();assert.equal(r.selectionMethod,'input');assert.equal(r.serverUploadVerified,false);assert.equal(f.counts().clicked,0);assert.equal(f.counts().accepted.length,2);});
