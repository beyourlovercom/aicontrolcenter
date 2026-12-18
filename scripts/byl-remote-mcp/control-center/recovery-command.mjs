import {closeSync,constants,fstatSync,openSync,readFileSync} from 'node:fs';
import {isAbsolute} from 'node:path';

const fail=()=>{throw new Error('Invalid private Control Center deployment configuration');};
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const strict=(v,keys)=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const idOk=id=>/^[a-z0-9][a-z0-9-]{1,47}$/.test(id);
const localFile=v=>typeof v==='string'&&isAbsolute(v)&&!/[\u0000\r\n]/.test(v);
const text=(v,n)=>typeof v==='string'&&v.length>0&&v.length<=n&&!/[\u0000]/.test(v);
const urlOk=v=>{
  if(typeof v!=='string'||v.length>500)return false;
  try{
    const u=new URL(v);
    return ['https:','http:'].includes(u.protocol)&&Boolean(u.hostname)&&!u.username&&!u.password&&!u.hash&&!u.search;
  }catch{return false;}
};

/** Only operator-provisioned, private configuration. No profiles are inferred from a request. */
export function parseControlDeployment(body){
  let parsed;try{parsed=JSON.parse(body);}catch{fail();}
  if(!strict(parsed,['signingKeyFile','sessionSeedFile','canaryLogFile','gatewayHealthUrl','devices','recoveryCommands']))fail();
  if(!['signingKeyFile','sessionSeedFile','canaryLogFile'].every(k=>localFile(parsed[k]))||!urlOk(parsed.gatewayHealthUrl)
    ||!record(parsed.devices)||!record(parsed.recoveryCommands))fail();
  const ids=Object.keys(parsed.devices);
  if(ids.length<1||ids.length>16||!ids.every(idOk)||!strict(parsed.recoveryCommands,ids))fail();
  const devices=Object.create(null),recoveryCommands=Object.create(null);
  for(const id of ids){
    const dev=parsed.devices[id],r=parsed.recoveryCommands[id];
    if(!strict(dev,['name','subtitle','upstream','settleMs','extraReadinessRetries'])
      ||!text(dev.name,100)||!text(dev.subtitle,160)||!urlOk(dev.upstream)
      ||![3000,12000].includes(dev.settleMs)||![0,5].includes(dev.extraReadinessRetries))fail();
    if(!strict(r,['shell','title','instructions','command'])||!text(r.shell,80)||!text(r.title,160)
      ||!text(r.instructions,600)||!text(r.command,14000))fail();
    devices[id]=Object.freeze({...dev});recoveryCommands[id]=Object.freeze({...r});
  }
  return Object.freeze({...parsed,devices:Object.freeze(devices),recoveryCommands:Object.freeze(recoveryCommands)});
}

export function loadControlDeployment(path){
  if(!localFile(path))return fail();
  let fd;
  try{
    fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);
    const st=fstatSync(fd);
    if(!st.isFile()||(st.mode&0o077)!==0||st.uid!==process.getuid()||st.size<1||st.size>128*1024)fail();
    return parseControlDeployment(readFileSync(fd,'utf8'));
  }catch{fail();}finally{if(fd!==undefined)closeSync(fd);}
}

export function getRecoveryCommand(deployment,deviceId){
  const registry=deployment?.recoveryCommands;
  return typeof deviceId==='string'&&registry&&Object.hasOwn(registry,deviceId)?{...registry[deviceId]}:null;
}
