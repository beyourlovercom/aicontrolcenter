import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,chmodSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {parseA4LaunchManifest,launchA4OAuthService}
 from './official-parity-a4-launcher.mjs';

const synthTargets={
 'us-macmini':'http://127.0.0.1:8791',
 'china-mac':'http://100.64.1.2:8791',
 'windows':'http://10.1.2.3:8791',
 '007windows':'http://192.168.0.55:8791',
 'pairdoll-windows':'http://192.168.0.56:8791'
};
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'a4-runtime-contract-'));
 const privateDir=join(dir,'installed-safe-modules');
 mkdirSync(privateDir,{mode:0o700});
 const token=join(dir,'bearer'),key=join(dir,'ed25519'),audit=join(dir,'audit.log'),manifest=join(dir,'manifest.json');
 const privateKey=generateKeyPairSync('ed25519').privateKey;
 const files=[
  [token,'SYNTHETIC_NON_PRODUCTION_BEARER_2026'],
  [key,privateKey.export({type:'pkcs8',format:'pem'})],
  [audit,'']
 ];
 files.forEach(([p,c])=>{writeFileSync(p,c,{mode:0o600});chmodSync(p,0o600);});
 const data={
  runtimeDir:privateDir,bearerPath:token,signingKeyPath:key,
  targets:synthTargets,allowedHosts:['localhost','127.0.0.1'],auditPath:audit
 };
 writeFileSync(manifest,JSON.stringify(data),{mode:0o600});chmodSync(manifest,0o600);
 const env={
  BYL_MCP_A4_SERVICE_LAUNCH_ENABLED:'1',
  BYL_MCP_STAGING:'0',
  BYL_MCP_PRODUCTION_OAUTH_ENABLED:'1',
  BYL_MCP_OAUTH_COMPAT_CANDIDATE:'1',
  BYL_MCP_ACCESS_ENABLED:'1',
  BYL_MCP_PARITY_CORE_READ_ENABLED:'0',
  BYL_MCP_OPERATOR_DISCOVERY_FILTER_ENABLED:'1',
  BYL_MCP_A4_PRIVATE_MANIFEST_FILE:manifest
 };
 const imported={
  'access-auth.mjs':{
   getAccessConfig:()=>({enabled:true}),
   resolveAccessPrincipal:async()=>({kind:'cloudflare-access',canOperate:true})
  },
  'endpoint-routing.mjs':{endpointRouting:()=>({port:8797,paths:['/oauth/mcp']})},
  'operator-policy.mjs':{
   canExposeRemoteCall:()=>true,
   authorizeRemoteCall:(_p,_id,name,args)=>({name,arguments:args}),
   listAuthorizedRemoteToolNames:()=>['get_file_info','start_process']
  }
 };
 const importPrivate=async path=>imported[path.split('/').at(-1)];
 return {dir,env,manifest,data,token,key,audit,importPrivate,
  dispose:()=>rmSync(dir,{recursive:true,force:true})};
}
test('manifest is strict five-device private-only fields and immutable on parse',()=>{
 const f=fixture();
 try{
  assert.equal(parseA4LaunchManifest(f.data).allowedHosts.length,2);
  assert.throws(()=>parseA4LaunchManifest({...f.data,extra:'leak'}),{message:'A4_MANIFEST_INVALID'});
  const m={...f.data,targets:{'us-macmini':synthTargets['us-macmini']}};
  assert.throws(()=>parseA4LaunchManifest(m),{message:'A4_MANIFEST_INVALID'});
 }finally{f.dispose();}
});
test('trusted explicit load prepares app without binding 8797, no secrets returned',async()=>{
 const f=fixture();
 try{
  const r=await launchA4OAuthService({env:f.env,listen:false,importPrivate:f.importPrivate});
  assert.equal(r.status,'PREPARED_NOT_LISTENING');
  assert.equal(r.port,8797);assert.equal(r.host,'127.0.0.1');
  assert.equal(r.route,'/oauth/mcp');
  assert.equal(JSON.stringify(r).includes('PRIVATE KEY'),false);
  assert.equal(JSON.stringify(r).includes('100.64.1.2'),false);
  assert.equal(readFileSync(f.audit,'utf8'),'');
 }finally{f.dispose();}
});
test('without explicit service launch gate, cannot import secrets or bind service',async()=>{
 const f=fixture();
 try{
  f.env.BYL_MCP_A4_SERVICE_LAUNCH_ENABLED='0';
  await assert.rejects(launchA4OAuthService({env:f.env,listen:false,
   importPrivate:f.importPrivate}),{message:'A4_LAUNCH_NOT_APPROVED'});
 }finally{f.dispose();}
});
test('private manifest group-writable permissions fail closed',async()=>{
 const f=fixture();
 try{
  chmodSync(f.manifest,0o666);
  await assert.rejects(launchA4OAuthService({env:f.env,listen:false,
   importPrivate:f.importPrivate}),{message:'A4_PRIVATE_PERMISSIONS_DENIED'});
 }finally{f.dispose();}
});
test('signing private key and bearer secret never appear in thrown error',async()=>{
 const f=fixture();
 try{
  writeFileSync(f.key,'INVALID_PRIVATE_SECRET_CONTENT');
  await assert.rejects(launchA4OAuthService({env:f.env,listen:false,
   importPrivate:f.importPrivate}),e=>{
    assert.equal(e.message,'PARITY_PRIVATE_KEY_REQUIRED');
    assert.equal(e.message.includes('INVALID_PRIVATE'),false);
    return true;
   });
 }finally{f.dispose();}
});
test('denies missing audit file, invalid installed auth module or wrong route',async()=>{
 const f=fixture();
 try{
  rmSync(f.audit);
  await assert.rejects(launchA4OAuthService({env:f.env,listen:false,
   importPrivate:f.importPrivate}),{message:'A4_PRIVATE_FILE_NOT_ACCESSIBLE'});
  writeFileSync(f.audit,'',{mode:0o600});
  await assert.rejects(launchA4OAuthService({env:f.env,listen:false,
   importPrivate:async()=>({})}),{message:'A4_PRIVATE_POLICY_UNAVAILABLE'});
 }finally{f.dispose();}
});
test('no loaded key, target URI or private file name leaks from public exports',async()=>{
 const f=fixture();
 try{
  const result=await launchA4OAuthService({env:f.env,listen:false,importPrivate:f.importPrivate});
  for(const sensitive of [f.token,f.key,f.manifest,f.data.targets['007windows']])
   assert(!JSON.stringify(result).includes(sensitive));
 }finally{f.dispose();}
});


test('readable-by-everyone secret material is rejected even if not writable',async()=>{
 const f=fixture();
 try{
  chmodSync(f.key,0o644);
  await assert.rejects(launchA4OAuthService({env:f.env,listen:false,
   importPrivate:f.importPrivate}),{message:'A4_PRIVATE_PERMISSIONS_DENIED'});
 }finally{f.dispose();}
});
test('world-readable synthetic parent directory cannot reveal mode-0600 manifest',async()=>{
 const f=fixture();
 try{
  chmodSync(f.dir,0o755);
  // Parent directory permissions are not a direct file gate. The manifest
  // itself remains strictly 0600, and the installed module dir is 0700.
  const r=await launchA4OAuthService({env:f.env,listen:false,importPrivate:f.importPrivate});
  assert.equal(r.status,'PREPARED_NOT_LISTENING');
 }finally{f.dispose();}
});


test('synthetic listener confirms startup only after listening event',async()=>{
 const {EventEmitter}=await import('node:events');
 const f=fixture();
 try{
  const fakeServer=new EventEmitter();
  fakeServer.close=cb=>cb?.();
  const bindListener=(_app,port,host)=>{
   assert.equal(port,8797);
   assert.equal(host,'127.0.0.1');
   queueMicrotask(()=>fakeServer.emit('listening'));
   return fakeServer;
  };
  const result=await launchA4OAuthService({
   env:f.env,listen:true,importPrivate:f.importPrivate,bindListener
  });
  assert.equal(result.status,'SERVICE_LISTENING');
  assert.equal(result.listener,fakeServer);
 }finally{f.dispose();}
});
test('occupied-port error refuses cutover and does not kill any running service',async()=>{
 const {EventEmitter}=await import('node:events');
 const f=fixture();
 const logs=[];
 try{
  const bindListener=()=>{
   const fake=new EventEmitter();
   queueMicrotask(()=>fake.emit('error',Object.assign(Error('occupied'),{code:'EADDRINUSE'})));
   return fake;
  };
  await assert.rejects(launchA4OAuthService({
   env:f.env,listen:true,importPrivate:f.importPrivate,bindListener,
   logger:{error:s=>logs.push(s)}
  }),{message:'A4_OAUTH_LISTEN_FAILED'});
  assert.deepEqual(logs,['A4_OAUTH_LISTEN_FAILED']);
 }finally{f.dispose();}
});
test('staged source-only OAuth launch with filter OFF requires no new private export',async()=>{
 const f=fixture();
 try{
  f.env.BYL_MCP_OPERATOR_DISCOVERY_FILTER_ENABLED='0';
  const old=f.importPrivate;
  f.importPrivate=async path=>{
   const mod=await old(path);
   if(path.endsWith('operator-policy.mjs')){
    const {listAuthorizedRemoteToolNames:_removed,...rest}=mod;return rest;
   }
   return mod;
  };
  const out=await launchA4OAuthService({env:f.env,listen:false,importPrivate:f.importPrivate});
  assert.equal(out.status,'PREPARED_NOT_LISTENING');
 }finally{f.dispose();}
});
test('filter ON stops before binding when private policy discovery export is missing',async()=>{
 const f=fixture();
 try{
  const old=f.importPrivate;
  f.importPrivate=async path=>{
   const mod=await old(path);
   if(path.endsWith('operator-policy.mjs')){
    const {listAuthorizedRemoteToolNames:_removed,...rest}=mod;return rest;
   }
   return mod;
  };
  await assert.rejects(launchA4OAuthService({env:f.env,listen:false,
   importPrivate:f.importPrivate}),{message:'A4_PRIVATE_POLICY_UNAVAILABLE'});
 }finally{f.dispose();}
});


test('S2 optional live-status wiring prepares without probing any target',async()=>{
 const f=fixture();
 try{
  f.env.BYL_MCP_DEVICE_LIVE_STATUS_ENABLED='1';
  const out=await launchA4OAuthService({env:f.env,listen:false,importPrivate:f.importPrivate});
  assert.equal(out.status,'PREPARED_NOT_LISTENING');
  assert.equal(out.port,8797);
  assert.equal(readFileSync(f.audit,'utf8'),'');
 }finally{f.dispose();}
});

test('browser bootstrap preserves legacy single key and rejects reused receipt keys in multi-device enrollment',async()=>{
 const f=fixture();
 try{
  f.env.BYL_MCP_BROWSER_MVP_ENABLED='1';
  const keys=['007windows','windows'].map((id,i)=>{
   const path=join(f.dir,'receipt-'+i);
   writeFileSync(path,generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'}),{mode:0o600});
   return [id,path];
  });
  const call=policy=>launchA4OAuthService({env:f.env,listen:false,importPrivate:async path=>path.endsWith('browser-plan-policy.mjs')?{resolveScope:()=>null,...policy}:f.importPrivate(path)});
  assert.equal((await call({receiptPublicKeyFile:keys[0][1]})).status,'PREPARED_NOT_LISTENING');
  assert.equal((await call({receiptPublicKeyFiles:Object.fromEntries(keys)})).status,'PREPARED_NOT_LISTENING');
  await assert.rejects(call({receiptPublicKeyFiles:{'007windows':keys[0][1],windows:keys[0][1]}}),/A4_BROWSER_RECEIPT_KEY_REUSED/);
  await assert.rejects(call({receiptPublicKeyFile:keys[0][1],receiptPublicKeyFiles:Object.fromEntries(keys)}),/A4_BROWSER_PRIVATE_BINDINGS_REQUIRED/);
  await assert.rejects(call({receiptPublicKeyFiles:{'china-mac':keys[0][1]}}),/BROWSER_DEVICE_BINDING_DENIED/);
 }finally{f.dispose();}
});
