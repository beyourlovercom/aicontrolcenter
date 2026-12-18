import {escapeHtml} from './escape-html.mjs';
import {createStatusController,deviceStatusLabel} from './ui-state.mjs';
import {withRequestTimeout,restartErrorMessage,requestErrorMessage,STATUS_REQUEST_TIMEOUT_MS,CHECK_REQUEST_TIMEOUT_MS,RESTART_REQUEST_TIMEOUT_MS} from './request-timeout.mjs';
const $=s=>document.querySelector(s);
const $$=s=>[...document.querySelectorAll(s)];
const fmtTime=v=>v?new Date(v).toLocaleString():'—';
const fmtSeen=v=>v?'刚刚':'离线';
let currentData=null;
const toast=msg=>{
  const el=$('#toast');el.textContent=msg;el.classList.add('show');
  clearTimeout(window.__toast);window.__toast=setTimeout(()=>el.classList.remove('show'),2200);
};

$$('.nav-item').forEach(btn=>btn.addEventListener('click',()=>{
  $$('.nav-item').forEach(x=>x.classList.remove('active'));btn.classList.add('active');
  $$('.view').forEach(x=>x.classList.remove('active'));
  $('#'+btn.dataset.view+'View').classList.add('active');
}));

function deviceRow(d){
  const recoveryAction = status.isBusy(d.id)
    ? '<button class="danger" disabled>重连中…</button>'
    : status.isRestarting()
    ? (!d.online && d.recovery ? '<button class="ghost recovery-button" data-recovery="'+escapeHtml(d.id)+'">离线恢复</button>' : '')+'<button class="danger" disabled>等待另一设备重连完成</button>'
    : !d.online && d.recovery
    ? '<button class="ghost recovery-button" data-recovery="'+escapeHtml(d.id)+'">离线恢复</button>'
    : '<button class="danger" data-restart="'+escapeHtml(d.id)+'" '+(d.online?'':'disabled')+'>重连</button>';
  return '<div class="device-row">'+
    '<div class="device-name"><span class="status-dot '+(d.online?'ok':'')+'"></span><div><strong>'+escapeHtml(d.name)+'</strong><small>'+escapeHtml(d.subtitle)+'</small></div></div>'+
    '<div class="metric"><small>状态</small><strong>'+escapeHtml(deviceStatusLabel(d))+'</strong></div>'+
    '<div class="metric"><small>DC</small><strong>'+escapeHtml(d.version)+'</strong></div>'+
    '<div class="metric"><small>延迟</small><strong>'+(d.online?escapeHtml(d.latencyMs)+' ms':'—')+'</strong></div>'+
    '<div class="metric"><small>最后在线</small><strong>'+fmtSeen(d.lastSeen)+'</strong></div>'+
    '<div class="device-actions"><button class="ghost" data-check="'+escapeHtml(d.id)+'">检查</button>'+recoveryAction+'</div>'+
  '</div>';
}function render(data){
  currentData=data;
  $('#loginUser').textContent=data.user||'Cloudflare Access';
  const online=data.devices.filter(d=>d.online).length;
  $('#gatewayStatus').textContent=data.gateway.ok?'Healthy':'Offline';
  $('#gatewayLatency').textContent=data.gateway.ok?data.gateway.latencyMs+' ms':'—';
  $('#deviceSummary').textContent=online+' / '+data.devices.length;
  $('#updatedAt').textContent='更新 '+new Date(data.generatedAt).toLocaleTimeString();
  $('#deviceList').innerHTML=data.devices.map(deviceRow).join('');
  const allOk=data.gateway.ok&&online===data.devices.length;
  $('#sideDot').className='dot '+(allOk?'ok':'bad');
  $('#sideText').textContent=allOk?'全部在线':'需要检查';

  const c=data.canary;
  $('#canaryStatus').textContent=c.failed===0&&c.checks>0?'PASS':'CHECK';
  $('#canaryChecks').textContent=c.checks+' 次检查';
  $('#cChecks').textContent=c.checks;
  $('#cPassed').textContent=c.passed;
  $('#cFailed').textContent=c.failed;
  $('#cLatest').textContent=c.last?.ok?'PASS':(c.last?'FAIL':'—');
  $('#canaryTime').textContent=c.first?'开始：'+fmtTime(c.first)+' · 最近：'+fmtTime(c.last?.ts):'尚未开始';
  const start=c.first?new Date(c.first).getTime():Date.now();
  const pct=Math.max(0,Math.min(100,(Date.now()-start)/(7*24*3600*1000)*100));
  $('#canaryBar').style.width=pct+'%';

  const rows=[['Gateway',data.gateway.ok,data.gateway.ok?data.gateway.latencyMs+' ms':'未响应']].concat(
    data.devices.map(d=>[d.name,d.online,d.online?(d.latencyMs+' ms · DC '+d.version+' · '+d.toolCount+' tools'):deviceStatusLabel(d)])
  );
  $('#healthRows').innerHTML=rows.map(r=>'<div class="health-row"><span>'+escapeHtml(r[0])+'</span><strong class="'+(r[1]?'ok':'bad')+'">'+(r[1]?'Healthy · ':'')+escapeHtml(r[2])+'</strong></div>').join('');
  bindActions();
}
async function fetchStatus(){
  return withRequestTimeout(async signal=>{
    const r=await fetch('/control/api/status',{cache:'no-store',signal});
    if(!r.ok)throw new Error('status '+r.status);
    return r.json();
  },STATUS_REQUEST_TIMEOUT_MS);
}
const status=createStatusController({fetchStatus,render});
let pendingLoads=0;
async function load(){
  pendingLoads++;$('#refreshBtn').disabled=true;
  try{return await status.refresh();}
  catch(e){ $('#sideDot').className='dot bad';$('#sideText').textContent='状态读取失败';toast(requestErrorMessage(e));return false; }
  finally{pendingLoads--;$('#refreshBtn').disabled=pendingLoads>0;}
}
async function checkDevice(id,btn){
  btn.disabled=true;
  try{
    const data=await status.refresh({request:()=>withRequestTimeout(async signal=>{
      const r=await fetch('/control/api/check',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({deviceId:id}),signal});
      if(!r.ok)throw new Error('check '+r.status);
      return r.json();
    },CHECK_REQUEST_TIMEOUT_MS)});
    if(data)toast('检查完成');
  }catch(e){toast(requestErrorMessage(e))}finally{btn.disabled=false}
}
async function restartDevice(id){
  if(status.isRestarting())return;
  if(!confirm('确认重连该设备？Agent 会重启一次并自动恢复。'))return;
  const pending=status.restart(id,()=>withRequestTimeout(async signal=>{
    const r=await fetch('/control/api/restart',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({deviceId:id}),signal});
    const data=await r.json();
    if(!r.ok||!data.ok)throw new Error(restartErrorMessage(data));
  },RESTART_REQUEST_TIMEOUT_MS));
  if(currentData)render(currentData);
  try{if(await pending)toast('重连成功');}
  catch(e){toast('重连失败：'+requestErrorMessage(e))}
  finally{if(currentData)render(currentData)}
}
function openRecovery(id){
  const device=currentData?.devices.find(item=>item.id===id);
  if(!device?.recovery){toast('该设备当前没有可用的本地恢复命令');return;}
  $('#recoveryTitle').textContent=device.recovery.title||device.name+' — 离线恢复';
  $('#recoveryShell').textContent=device.recovery.shell||'本机终端';
  $('#recoveryInstructions').textContent=device.recovery.instructions||'请在目标设备本机执行。';
  $('#recoveryCommand').textContent=device.recovery.command;
  $('#recoveryModal').classList.add('open');
  $('#recoveryModal').setAttribute('aria-hidden','false');
  if(navigator.clipboard?.writeText){
    navigator.clipboard.writeText(device.recovery.command)
      .then(()=>toast('恢复命令已复制，请在目标设备本机执行'))
      .catch(()=>toast('命令已显示，请手动复制'));
  }else{
    toast('命令已显示，请手动复制');
  }
}
async function copyRecoveryCommand(){
  try{
    await navigator.clipboard.writeText($('#recoveryCommand').textContent);
    toast('恢复命令已复制');
  }catch{
    toast('复制失败，请手动选中命令');
  }
}
function closeRecovery(){
  $('#recoveryModal').classList.remove('open');
  $('#recoveryModal').setAttribute('aria-hidden','true');
}
function bindActions(){
  $$('[data-check]').forEach(btn=>btn.onclick=()=>checkDevice(btn.dataset.check,btn));
  $$('[data-restart]').forEach(btn=>btn.onclick=()=>restartDevice(btn.dataset.restart,btn));
  $$('[data-recovery]').forEach(btn=>btn.onclick=()=>openRecovery(btn.dataset.recovery));
}
$('#refreshBtn').addEventListener('click',load);
$('#copyRecoveryBtn').addEventListener('click',copyRecoveryCommand);
$('#closeRecoveryBtn').addEventListener('click',closeRecovery);
$('#recoveryModal').addEventListener('click',event=>{if(event.target===$('#recoveryModal'))closeRecovery();});
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeRecovery();});
load();
setInterval(load,15000);
