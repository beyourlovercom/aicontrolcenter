import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,chmodSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {getRecoveryCommand,loadControlDeployment,parseControlDeployment} from './recovery-command.mjs';

const fixture=()=>({
  signingKeyFile:'/srv/example/signing-key',sessionSeedFile:'/srv/example/session-seed',
  canaryLogFile:'/srv/example/canary.log',gatewayHealthUrl:'https://gateway.example.invalid/healthz',
  devices:{'fixture-device':{name:'Fixture',subtitle:'Local only',upstream:'http://fixture.example.invalid',settleMs:3000,extraReadinessRetries:0}},
  recoveryCommands:{'fixture-device':{shell:'Synthetic shell',title:'Fixture',instructions:'Do not execute',command:'print fixture'}}
});
const parse=v=>parseControlDeployment(JSON.stringify(v));

test('configured device selects and copies only its own fixed record',()=>{
  const cfg=parse(fixture());
  for(const invalid of ['not-present','constructor','__proto__',['fixture-device'],null])assert.equal(getRecoveryCommand(cfg,invalid),null);
  const command=getRecoveryCommand(cfg,'fixture-device');
  assert.equal(command.command,'print fixture');command.command='modified';
  assert.equal(getRecoveryCommand(cfg,'fixture-device').command,'print fixture');
});
test('invalid profiles, auth-bearing endpoint, extra parameters, or missing command fail closed',()=>{
  let f=fixture(); f.devices['fixture-device'].upstream='http://actor@example.invalid';assert.throws(()=>parse(f));
  f=fixture();delete f.recoveryCommands['fixture-device'];assert.throws(()=>parse(f));
  f=fixture();f.recoveryCommands['fixture-device'].override='unexpected';assert.throws(()=>parse(f));
  f=fixture();f.signingKeyFile='relative-key';assert.throws(()=>parse(f));
  f=fixture();f.devices['fixture-device'].settleMs=9999;assert.throws(()=>parse(f));
});
test('only local owner-private files can be loaded',()=>{
  const d=mkdtempSync(join(tmpdir(),'byl-control-config-test-'));
  try{
    const path=join(d,'fixture.json'),link=join(d,'link.json');
    writeFileSync(path,JSON.stringify(fixture()),{mode:0o600});symlinkSync(path,link);
    assert.equal(loadControlDeployment(path).devices['fixture-device'].name,'Fixture');
    assert.throws(()=>loadControlDeployment(link));
    chmodSync(path,0o644);assert.throws(()=>loadControlDeployment(path));
    assert.throws(()=>loadControlDeployment(undefined));
  }finally{rmSync(d,{recursive:true,force:true});}
});
