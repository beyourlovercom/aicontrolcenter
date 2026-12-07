import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {MAINTENANCE_ACTIONS,validateMaintenancePolicy,issueMaintenanceRequest,verifyMaintenanceRequest,issueBrowserRelease,verifyBrowserRelease,browserReleaseDigest,verifyBrowserPackageBytes,admitMaintenanceRequest,createMaintenanceReceipt,verifyMaintenanceReceipt} from './current-user-maintenance-contract.mjs';

const now=1796631900000;
const gateway=generateKeyPairSync('ed25519'),publisher=generateKeyPairSync('ed25519'),receipt=generateKeyPairSync('ed25519'),other=generateKeyPairSync('ed25519');
const principal={kind:'cloudflare-access',canOperate:true,subjectHash:'a'.repeat(64)};
const bytes=Buffer.from('isolated test package bytes, never runnable');
const sha=x=>createHash('sha256').update(x).digest('hex');
const release={v:1,kind:'chrome-for-testing',releaseId:'cft-155.0.8059.39',version:'155.0.8059.39',platform:'win64',packageSha256:sha(bytes),packageBytes:bytes.length,issued:now,expires:now+86400000};
const policy={v:1,enabled:true,device:'pairdoll-windows',session:1,principalHash:principal.subjectHash,userBinding:'b'.repeat(64),actions:[...MAINTENANCE_ACTIONS],releaseDigest:browserReleaseDigest(release),validUntil:now+86400000};
const identity={localUserBinding:policy.userBinding,localSession:1,localUnlocked:true};
const args={policy,publicKey:gateway.publicKey,...identity,now};
const issue=(action='maintenance_browser_diagnose',overrides={})=>issueMaintenanceRequest({principal,policy,action,signingKey:gateway.privateKey,now,...overrides});
const verify=(e=issue(),overrides={})=>verifyMaintenanceRequest(e,{...args,...overrides});
const deny=f=>assert.throws(f);
const releaseEnvelope=()=>issueBrowserRelease({body:release,releaseSigningKey:publisher.privateKey,now});
const releaseArgs={releasePublicKey:publisher.publicKey,gatewayPublicKey:gateway.publicKey,expectedDigest:policy.releaseDigest,now};
const clone=x=>JSON.parse(JSON.stringify(x));

test('all three declared actions verify with fixed scope, no command or path inputs',()=>{
 for(const a of MAINTENANCE_ACTIONS){const r=verify(issue(a));assert.equal(r.body.action,a);assert.equal(r.body.device,'pairdoll-windows');assert.equal(r.body.session,1);assert.equal(r.requestDigest.length,64);assert.equal(r.body.releaseDigest,a.endsWith('_repair')?policy.releaseDigest:'');}
});
test('policy denies disabled, expired, excessively long, malformed, unknown action and other device',()=>{
 for(const p of [{enabled:false},{validUntil:now},{validUntil:now+91*86400000},{session:0},{device:'007windows'},{actions:['start_process']},{actions:['maintenance_status','maintenance_status']},{actions:[]},{releaseDigest:''},{extra:true},{userBinding:'wrong'}])deny(()=>validateMaintenancePolicy({...policy,...p},now));
});
test('non-repair enrollment cannot silently authorize package installation',()=>{
 const p={...policy,actions:['maintenance_status'],releaseDigest:''};
 assert.equal(verify(issue('maintenance_status',{policy:p}),{policy:p}).body.action,'maintenance_status');
 deny(()=>issue('maintenance_browser_repair',{policy:p}));
 deny(()=>validateMaintenancePolicy({...p,releaseDigest:policy.releaseDigest},now));
});
test('unauthenticated or different OAuth principal is rejected',()=>{
 for(const p of [{...principal,canOperate:false},{...principal,kind:'anonymous'},{...principal,subjectHash:'d'.repeat(64)},null])deny(()=>issue('maintenance_status',{principal:p}));
});
test('unknown operations, unrestricted shell, paths, URLs and extra fields rejected',()=>{
 for(const a of ['start_process','maintenance_component_update','maintenance_component_rollback','https://example.test/','powershell.exe','maintenance_browser_repair --script x',{}])deny(()=>issue(a));
 const e=issue();for(const [k,v] of [['command','whoami'],['url','https://example.test/'],['path','C:\\Users\\Administrator'],['arguments',{}]]){const t=clone(e);t.body[k]=v;deny(()=>verify(t));}
});
test('signed envelope tampering, wrong key and different signature domain denied',()=>{
 const e=issue();for(const [k,v] of [['action','maintenance_status'],['device','windows'],['session',0],['userBinding','d'.repeat(64)],['principalHash','d'.repeat(64)],['releaseDigest','d'.repeat(64)],['expires',now+120000]]){const t=clone(e);t.body[k]=v;deny(()=>verify(t));}
 deny(()=>verify(e,{publicKey:other.publicKey}));
 const t=clone(e);t.sig=sign(null,Buffer.from(JSON.stringify(t.body)),gateway.privateKey).toString('base64');deny(()=>verify(t));
 deny(()=>verify({...e,approval:true}));
});
test('current user and unlocked session, exact locally enrolled policy required',()=>{
 const e=issue();
 for(const x of [{localUnlocked:false},{localSession:0},{localSession:2},{localUserBinding:'f'.repeat(64)},{policy:{...policy,enabled:false}},{policy:{...policy,validUntil:now+800000}},{policy:{...policy,actions:['maintenance_status','maintenance_browser_diagnose'],releaseDigest:''}},{now:now+60000}])deny(()=>verify(e,x));
});
test('policy digest binds action order, principal, release and expiry',()=>{
 const a=validateMaintenancePolicy(policy,now).scopeDigest;
 for(const p of [{...policy,actions:[...policy.actions].reverse()},{...policy,principalHash:'c'.repeat(64)},{...policy,validUntil:now+86400001},{...policy,releaseDigest:'c'.repeat(64)}])assert.notEqual(validateMaintenancePolicy(p,now).scopeDigest,a);
});
test('separate release signature and complete package digest verified',()=>{
 const r=verifyBrowserRelease(releaseEnvelope(),releaseArgs);
 assert.equal(r.digest,policy.releaseDigest);assert.equal(verifyBrowserPackageBytes(bytes,r),true);
 deny(()=>verifyBrowserPackageBytes(Buffer.from('different bytes'),r));
 deny(()=>verifyBrowserPackageBytes(Buffer.alloc(bytes.length),r));
 deny(()=>verifyBrowserRelease(releaseEnvelope(),{...releaseArgs,expectedDigest:'c'.repeat(64)}));
});
test('gateway cannot approve executable release, release signer and transport signer distinct',()=>{
 const e=issueBrowserRelease({body:release,releaseSigningKey:gateway.privateKey,now});
 deny(()=>verifyBrowserRelease(e,releaseArgs));
 deny(()=>verifyBrowserRelease(e,{...releaseArgs,releasePublicKey:gateway.publicKey}));
 deny(()=>verifyBrowserRelease(releaseEnvelope(),{...releaseArgs,releasePublicKey:other.publicKey}));
});
test('release metadata restricted to pre-reviewed Windows browser and bounded bytes',()=>{
 for(const b of [{kind:'script'},{platform:'win32'},{packageBytes:0},{packageBytes:301*1024*1024},{version:'latest'},{releaseId:'../chrome'},{expires:now},{url:'https://example.test/file'},{packageSha256:'bad'}])deny(()=>issueBrowserRelease({body:{...release,...b},releaseSigningKey:publisher.privateKey,now}));
 const e=releaseEnvelope();e.body.packageSha256='f'.repeat(64);deny(()=>verifyBrowserRelease(e,releaseArgs));
});
test('durable replay adapter, audit failure and policy revocation deny admission',()=>{
 const seen=new Set(),logs=[];let current=policy,unlocked=true,t=now;
 const envelope=issue();
 const a={envelope,readPolicy:()=>current,localIdentity:()=>({...identity,localUnlocked:unlocked}),gatewayPublicKey:gateway.publicKey,consumeOnce:(id)=>{if(seen.has(id))return false;seen.add(id);return true;},audit:x=>{logs.push(x);return true;},clock:()=>t};
 const admission=admitMaintenanceRequest(a);assert.equal(admission.check(),true);deny(()=>admitMaintenanceRequest(a));
 current={...policy,enabled:false};deny(()=>admission.check());current=policy;
 unlocked=false;deny(()=>admission.check());unlocked=true;t=now+60000;deny(()=>admission.check());t=now;
 deny(()=>admitMaintenanceRequest({...a,envelope:issue(),audit:()=>false,consumeOnce:()=>{throw Error('must not consume');}}));
 assert(logs.every(x=>Object.keys(x).sort().join(',')==='action,event,id,requestDigest'));
});
test('terminal receipt authenticates correct operation, request, device and outcome',()=>{
 const r=verify(issue('maintenance_status'));
 const e=createMaintenanceReceipt({request:r,event:'COMPLETED',resultCode:'STATUS_OK',receiptKey:receipt.privateKey,now});
 const a={receiptPublicKey:receipt.publicKey,request:r,now};
 assert.equal(verifyMaintenanceReceipt(e,a),true);assert.equal(verifyMaintenanceReceipt(e,{...a,receiptPublicKey:other.publicKey}),false);
 assert.equal(verifyMaintenanceReceipt(e,{...a,request:verify(issue('maintenance_status'))}),false);
 const wrong=createMaintenanceReceipt({request:r,event:'COMPLETED',resultCode:'BROWSER_LAUNCH_PASS',receiptKey:receipt.privateKey,now});
 assert.equal(verifyMaintenanceReceipt(wrong,a),false);
 const t=clone(e);t.body.resultCode='BROWSER_REPAIR_PASS';assert.equal(verifyMaintenanceReceipt(t,a),false);
 deny(()=>createMaintenanceReceipt({request:r,event:'COMPLETED',resultCode:'arbitrary output',receiptKey:receipt.privateKey,now}));
});
test('release, request and receipt objects cannot be interchanged',()=>{
 const e=releaseEnvelope();deny(()=>verify(e));
 deny(()=>verifyBrowserRelease(issue(),releaseArgs));
 assert.equal(verifyMaintenanceReceipt(issue(),{receiptPublicKey:gateway.publicKey,request:verify(),now}),false);
});

test('fabricated release result cannot authorize package bytes',()=>{
 deny(()=>verifyBrowserPackageBytes(bytes,{body:release,digest:policy.releaseDigest}));
});
test('local identity adapter cannot override the trusted key or policy',()=>{
 const envelope=issue();
 deny(()=>admitMaintenanceRequest({envelope,readPolicy:()=>({...policy,enabled:false}),localIdentity:()=>({...identity,policy,publicKey:gateway.publicKey}),gatewayPublicKey:gateway.publicKey,consumeOnce:()=>true,audit:()=>true,clock:()=>now}));
});
