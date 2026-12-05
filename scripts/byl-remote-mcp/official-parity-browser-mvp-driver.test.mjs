import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {createScopedBrowserDriver,watchWordPressMedia,readWordPressMediaRows} from './browser-approved-driver.mjs';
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

function mediaRow(filename,href,error=false){
 return {closest:()=>({querySelector:()=>error?{}:null}),querySelector:s=>s==='.media-list-subtitle'?{textContent:filename}:s==='a.edit-attachment'?{getAttribute:()=>href}:null};
}
test('classic media-new response: positive attachment ID must match server-rendered exact file and edit link',async()=>{
 const origin='https://example.test',expected=['one.jpg','two.jpg'];
 const link=id=>'/wp-admin/post.php?post='+id+'&action=edit';
 let rows=[mediaRow('one.jpg',link(91)),mediaRow('two.jpg',link(92))];
 const handlers=new Map(),page={on:(n,f)=>handlers.set(n,f),off:(n,f)=>handlers.delete(n),$$eval:async(selector,extract,o)=>{assert.equal(selector,'#media-items .media-item .filename.new');return extract(rows,o);}};
 const w=watchWordPressMedia(page,{origin,expected,timeoutMs:1000,active:()=>true});
 const emit=(body,url=origin+'/wp-admin/async-upload.php',method='POST',ok=true)=>handlers.get('response')({url:()=>url,request:()=>({method:()=>method}),ok:()=>ok,headers:()=>({}),text:async()=>body});
 try{
  await emit('91');await emit('92',origin+'/wp-admin/async-upload.php','GET');await emit('92','https://other.test/wp-admin/async-upload.php');await emit('92',origin+'/wp-admin/async-upload.php','POST',false);
  let done=false;const result=w.wait().then(x=>{done=true;return x;});await new Promise(r=>setTimeout(r,150));assert.equal(done,false);
  await emit('92');rows=[mediaRow('one.jpg',link(91)),mediaRow('two.jpg',link(92))];assert.deepEqual(await result,[{filename:'one.jpg',id:91},{filename:'two.jpg',id:92}]);
 }finally{w.close();}
});
test('classic result rejects unrelated rows, error markup, zero and unsafe attachment IDs',async()=>{
 const origin='https://example.test';
 assert.deepEqual(readWordPressMediaRows([
  mediaRow('one.jpg','https://other.test/wp-admin/post.php?post=7&action=edit'),
  mediaRow('one.jpg','/wp-admin/post.php?post=7&action=trash'),
  mediaRow('one.jpg','/wp-admin/post.php?post=0&action=edit'),
  mediaRow('one.jpg','/wp-admin/post.php?post=9007199254740993&action=edit'),
  mediaRow('one.jpg','/wp-admin/post.php?post=7&action=edit',true),
  mediaRow('one.jpg','/wp-admin/post.php?post=8&action=edit'),
 ],origin),[{filename:'one.jpg',id:8}]);
 const handlers=new Map(),page={on:(n,f)=>handlers.set(n,f),off:n=>handlers.delete(n),$$eval:async()=>[{filename:'one.jpg',id:8}]};
 const w=watchWordPressMedia(page,{origin,expected:['one.jpg'],timeoutMs:120,active:()=>true});
 try{for(const text of ['0','-1','9007199254740993','<p>8</p>','7'])await handlers.get('response')({url:()=>origin+'/wp-admin/async-upload.php',request:()=>({method:()=> 'POST'}),ok:()=>true,headers:()=>({}),text:async()=>text});await assert.rejects(w.wait(),/UPLOAD_UNCONFIRMED/);}finally{w.close();}
});
test('conflicting exact filename attachment IDs are not reported as success',async()=>{
 const origin='https://example.test',handlers=new Map(),page={on:(n,f)=>handlers.set(n,f),off:n=>handlers.delete(n)};
 const w=watchWordPressMedia(page,{origin,expected:['one.jpg'],timeoutMs:120,active:()=>true});
 try{for(const id of [1,2])await handlers.get('response')({url:()=>origin+'/wp-admin/async-upload.php',request:()=>({method:()=> 'POST'}),ok:()=>true,headers:()=>({}),text:async()=>JSON.stringify({success:true,data:{filename:'one.jpg',id}})});await assert.rejects(w.wait(),/UPLOAD_CONFLICT/);}finally{w.close();}
});
