import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createScopedBrowserDriver,watchWordPressMedia} from './browser-approved-driver.mjs';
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

test('server acknowledgement requires every exact filename and distinct attachment ID',async()=>{
 const handlers=new Map(),page={on:(n,f)=>handlers.set(n,f),off:(n,f)=>{assert.equal(handlers.get(n),f);handlers.delete(n);}};
 const origin='https://example.test',expected=['one.jpg','two.jpg'];
 const watcher=watchWordPressMedia(page,{origin,expected,timeoutMs:1000,active:()=>true});
 const emit=(filename,id,success=true,url=origin+'/wp-admin/async-upload.php')=>handlers.get('response')({url:()=>url,request:()=>({method:()=> 'POST'}),ok:()=>true,headers:()=>({}),text:async()=>JSON.stringify({success,data:{filename,id}})});
 try{await emit('one.jpg',7);await emit('two.jpg',7);await emit('two.jpg',8,false);await emit('two.jpg',8,true,'https://other.test/wp-admin/async-upload.php');let complete=false;const pending=watcher.wait().then(r=>{complete=true;return r;});await new Promise(r=>setTimeout(r,150));assert.equal(complete,false);await emit('two.jpg',8);assert.deepEqual(await pending,[{filename:'one.jpg',id:7},{filename:'two.jpg',id:8}]);}finally{watcher.close();}assert.equal(handlers.size,0);
});
test('unconfirmed or revoked upload does not produce success',async()=>{
 let active=true;const page={on(){},off(){}};const w=watchWordPressMedia(page,{origin:'https://example.test',expected:['one.jpg'],timeoutMs:120,active:()=>active});try{await assert.rejects(w.wait(),/UPLOAD_UNCONFIRMED/);active=false;await assert.rejects(w.wait(),/SCOPE_DENIED/);}finally{w.close();}
});
