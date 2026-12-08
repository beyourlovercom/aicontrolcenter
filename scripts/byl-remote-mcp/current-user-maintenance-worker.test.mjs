import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,realpathSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MAINTENANCE_ACTIONS,issueBrowserRelease,browserReleaseDigest,issueMaintenanceRequest,verifyMaintenanceRequest,verifyMaintenanceReceipt} from './current-user-maintenance-contract.mjs';
import {createMaintenanceWorker,recoverMaintenanceSwitch} from './current-user-maintenance-worker.mjs';

const now=1796692400000;
const sha=x=>createHash('sha256').update(x).digest('hex');
const gateway=generateKeyPairSync('ed25519'),publisher=generateKeyPairSync('ed25519'),receipt=generateKeyPairSync('ed25519');
const principal={kind:'cloudflare-access',canOperate:true,subjectHash:'a'.repeat(64)};
const fixture=Buffer.from('test fixture — NOT a browser or executable package');
const release={v:1,kind:'chrome-for-testing',releaseId:'cft-155.0.8059.39',version:'155.0.8059.39',platform:'win64',packageSha256:sha(fixture),packageBytes:fixture.length,issued:now,expires:now+86400000};
function setup(t,overrides={}){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'byl-maintenance-test-')));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const state=join(root,'state'),work=join(state,'maintenance'),staged=join(work,'staged'),used=join(work,'used');
 for(const p of [state,work,staged,used,join(work,'results'),join(state,'files'),join(state,'profile')])mkdirSync(p);
 const config={deviceId:'pairdoll-windows',stateDir:state,fileRoot:join(state,'files'),profileDir:join(state,'profile'),browserExecutable:join(root,'original','chrome.exe')};
 const cfgFile=join(state,'runtime-config.json'),original=Buffer.from(JSON.stringify(config));
 writeFileSync(cfgFile,original);
 const policy={v:1,enabled:true,device:'pairdoll-windows',session:1,principalHash:principal.subjectHash,userBinding:'b'.repeat(64),actions:[...MAINTENANCE_ACTIONS],releaseDigest:browserReleaseDigest(release),validUntil:now+86400000};
 const policyFile=join(work,'policy.json'),identity={localUserBinding:policy.userBinding,localSession:1,localUnlocked:true};
 writeFileSync(policyFile,JSON.stringify(policy));writeFileSync(join(staged,'browser.zip'),fixture);
 writeFileSync(join(staged,'release.json'),JSON.stringify(issueBrowserRelease({body:release,releaseSigningKey:publisher.privateKey,now})));
 let calls={probe:0,stage:0};
 let deps={stateDir:state,gatewayPublicKey:gateway.publicKey,releasePublicKey:publisher.publicKey,receiptKey:receipt.privateKey,localIdentity:()=>identity,clock:()=>now,
 browserProbe:async({guard})=>{guard();calls.probe++;return true;},
 stageApprovedBrowser:async({bytes,dest,guard})=>{guard();calls.stage++;assert(bytes.equals(fixture));const dir=join(dest,'chrome-win64');mkdirSync(dir);const executable=join(dir,'chrome.exe');writeFileSync(executable,'TEST NONEXECUTABLE');return {executable};},...overrides};
 const worker=createMaintenanceWorker(deps);
 const request=action=>issueMaintenanceRequest({principal,policy,action,signingKey:gateway.privateKey,now});
 function check(e,r,event,code){
  const req=verifyMaintenanceRequest(e,{policy,publicKey:gateway.publicKey,localUserBinding:policy.userBinding,localSession:1,localUnlocked:true,now});
  assert.equal(verifyMaintenanceReceipt(r,{receiptPublicKey:receipt.publicKey,request:req,now}),true);
  assert.equal(r.body.event,event);assert.equal(r.body.resultCode,code);
 }
 return {root,state,work,staged,used,config,cfgFile,original,policy,policyFile,identity,calls,deps,worker,request,check};
}
test('real filesystem status receipt, durable audit and replay across worker recreation',async t=>{
 const f=setup(t),e=f.request('maintenance_status'),r=await f.worker.run(e);
 f.check(e,r,'COMPLETED','STATUS_OK');
 assert.equal(readFileSync(join(f.used,e.body.id),'utf8'),r.body.requestDigest);
 const records=readFileSync(join(f.work,'audit.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(records.map(x=>x.event),['MAINTENANCE_ADMISSION','MAINTENANCE_TERMINAL_PREPARE']);
 assert.equal(existsSync(join(f.work,'active.lock')),false);
 assert.deepEqual(JSON.parse(readFileSync(join(f.work,'results',e.body.id+'.json'))),r);
 await assert.rejects(createMaintenanceWorker(f.deps).run(e));
 assert.equal(f.calls.probe,0);assert(readFileSync(f.cfgFile).equals(f.original));
});
test('diagnosis uses fixed locally configured executable and returns signed result, no config writes',async t=>{
 const f=setup(t);const e=f.request('maintenance_browser_diagnose');
 const w=createMaintenanceWorker({...f.deps,browserProbe:async({executable,workDir,guard})=>{assert.equal(executable,f.config.browserExecutable);assert.equal(workDir,f.work);guard();return false;}});
 f.check(e,await w.run(e),'FAILED','BROWSER_LAUNCH_FAILED');assert(readFileSync(f.cfgFile).equals(f.original));
});
test('repair transaction verifies signed release and fixture bytes, creates backup and fresh profile before switch',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair'),r=await f.worker.run(e);
 f.check(e,r,'COMPLETED','BROWSER_REPAIR_PASS');
 const newCfg=JSON.parse(readFileSync(f.cfgFile));
 assert.equal(newCfg.browserExecutable,join(f.work,'release-'+e.body.id,'chrome-win64','chrome.exe'));
 assert.equal(newCfg.profileDir,join(f.state,'maintenance-profile-'+e.body.id));
 assert(existsSync(f.config.profileDir));assert(existsSync(newCfg.profileDir));
 assert(readFileSync(join(f.work,'config-before-'+e.body.id+'.json')).equals(f.original));
 assert.equal(f.calls.stage,1);assert.equal(f.calls.probe,1);
});
test('tampered archive is rejected before staging or launching',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair');writeFileSync(join(f.staged,'browser.zip'),Buffer.from('bad'));
 f.check(e,await f.worker.run(e),'FAILED','BROWSER_REPAIR_FAILED');
 assert.deepEqual(f.calls,{probe:0,stage:0});assert(readFileSync(f.cfgFile).equals(f.original));
});
test('failed probe and escaped candidate cannot switch configuration',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair');
 let w=createMaintenanceWorker({...f.deps,browserProbe:async()=>false});
 f.check(e,await w.run(e),'FAILED','BROWSER_REPAIR_FAILED');
 const e2=f.request('maintenance_browser_repair');w=createMaintenanceWorker({...f.deps,stageApprovedBrowser:async()=>({executable:join(f.root,'escape.exe')})});
 f.check(e2,await w.run(e2),'FAILED','BROWSER_REPAIR_FAILED');assert(readFileSync(f.cfgFile).equals(f.original));
});
test('policy revocation while probe running denies config switch',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair');
 const w=createMaintenanceWorker({...f.deps,browserProbe:async()=>{writeFileSync(f.policyFile,JSON.stringify({...f.policy,enabled:false}));return true;}});
 f.check(e,await w.run(e),'REVOKED','AUTHORIZATION_LOST');assert(readFileSync(f.cfgFile).equals(f.original));
});
test('revocation after rename restores byte-identical config and signs revoke',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair');
 const w=createMaintenanceWorker({...f.deps,localIdentity:()=>({...f.identity,localUnlocked:readFileSync(f.cfgFile).equals(f.original)})});
 f.check(e,await w.run(e),'REVOKED','AUTHORIZATION_LOST');
 assert(readFileSync(f.cfgFile).equals(f.original));
 assert.match(readFileSync(join(f.work,'audit.jsonl'),'utf8'),/MAINTENANCE_ROLLBACK/);
});
test('independent config drift never overwritten',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair'),drift=Buffer.from(JSON.stringify({...f.config,other:'changed'}));
 const w=createMaintenanceWorker({...f.deps,browserProbe:async()=>{writeFileSync(f.cfgFile,drift);return true;}});
 f.check(e,await w.run(e),'FAILED','BROWSER_REPAIR_FAILED');assert(readFileSync(f.cfgFile).equals(drift));
});
test('busy lock prevents concurrent operation and is never deleted by other request',async t=>{
 const f=setup(t);let resume;const gate=new Promise(r=>resume=r);
 const w=createMaintenanceWorker({...f.deps,browserProbe:async()=>{await gate;return true;}});
 const e=f.request('maintenance_browser_diagnose'),pending=w.run(e);
 const b=f.request('maintenance_status');f.check(b,await f.worker.run(b),'FAILED','MAINTENANCE_FAILED');
 assert.equal(readFileSync(join(f.work,'active.lock'),'utf8'),e.body.id);
 resume();f.check(e,await pending,'COMPLETED','BROWSER_LAUNCH_PASS');
});
test('audit path cannot escape or be replaced by directory; no operation runs',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_diagnose');
 mkdirSync(join(f.work,'audit.jsonl'));
 await assert.rejects(f.worker.run(e));assert.equal(f.calls.probe,0);
});
test('reparse candidate is rejected even when adapter reports exact path', {skip:process.platform==='win32'?'requires symlink creation rights; covered by POSIX contract test':false},async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair');
 const w=createMaintenanceWorker({...f.deps,stageApprovedBrowser:async({dest})=>{
  const dir=join(dest,'chrome-win64');mkdirSync(dir);const executable=join(dir,'chrome.exe'),external=join(f.root,'external');writeFileSync(external,'fixture');symlinkSync(external,executable);return {executable};
 }});
 f.check(e,await w.run(e),'FAILED','BROWSER_REPAIR_FAILED');assert.equal(f.calls.probe,0);assert(readFileSync(f.cfgFile).equals(f.original));
});

test('interrupted repair recovery restores the original config unless a verified durable terminal committed',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair'),r=await f.worker.run(e);
 const resultPath=join(f.work,'results',e.body.id+'.json'),lock=join(f.work,'active.lock');
 const committed=readFileSync(f.cfgFile);
 writeFileSync(lock,e.body.id);
 const options={stateDir:f.state,receiptPublicKey:receipt.publicKey,confirmExclusiveLocalRecovery:()=>true,clock:()=>now};
 assert.throws(()=>recoverMaintenanceSwitch({...options,confirmExclusiveLocalRecovery:()=>false}));
 assert.equal(recoverMaintenanceSwitch(options).state,'COMMITTED');assert(readFileSync(f.cfgFile).equals(committed));
 // Simulate process loss after config rename but before the durable receipt.
 writeFileSync(lock,e.body.id);rmSync(resultPath);
 assert.equal(recoverMaintenanceSwitch(options).state,'RESTORED');assert(readFileSync(f.cfgFile).equals(f.original));
});
test('recovery denies unrelated config drift and leaves stale lock in place',async t=>{
 const f=setup(t),e=f.request('maintenance_browser_repair');await f.worker.run(e);
 const lock=join(f.work,'active.lock');writeFileSync(lock,e.body.id);writeFileSync(f.cfgFile,JSON.stringify({...f.config,unexpected:true}));
 assert.throws(()=>recoverMaintenanceSwitch({stateDir:f.state,receiptPublicKey:receipt.publicKey,confirmExclusiveLocalRecovery:()=>true,clock:()=>now}));
 assert(existsSync(lock));
});
