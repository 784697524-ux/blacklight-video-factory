import {runLocal} from './local-run.js';
import {queryLocal} from './local-query.js';
import {execute} from './bridge.js';

const version=chrome.runtime.getManifest().version;
const enable=()=>chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(()=>{});
const clean=e=>String(e?.message||e||'本机桥接中断').slice(0,240);
let port=null, seq=0, connected=false, paused=false, job=null, busy=false, windowId=null;
let note='本机连接中', lastAttempt=0;
const pending=new Map();
let checking=false,reloading=false,lastCheck=0;

// Local installer + native host + extension only. A site, task or panel
// message cannot nominate a package or trigger a reload.
async function checkInstalled(p) {
  if(checking || reloading || busy || !p || p!==port || pending.size)return false;
  checking=true;
  try{
    const last=(await chrome.storage.local.get('yxRefresh')).yxRefresh;
    if(busy || p!==port || last?.from===version)return false;
    const target=await call({op:'installed_update',version},p);
    if(!target || busy || p!==port)return false;
    const parts=v=>typeof v==='string' && /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(v)
      ? v.split('.').reduce((n,x)=>n*100000+Number(x),0) : -1;
    if(parts(target)<=parts(version))return false;
    await chrome.storage.local.set({yxRefresh:{from:version,target,windowId,at:Date.now()}});
    if(busy || p!==port)return false;
    reloading=true;
    try{chrome.runtime.reload();}catch(e){reloading=false;throw e;}
    return true;
  }finally{checking=false;}
}
function idleCheck(){
  if(connected && !busy && Date.now()-lastCheck>=5000){
    lastCheck=Date.now();
    checkInstalled(port).catch(e=>{note=clean(e);});
  }
}

function call(msg,p=port){
  if(!p || port!==p)return Promise.reject(Error('本机连接已中断'));
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{
      pending.delete(id);reject(Error('本机通信超时'));
      if(port===p){p.disconnect();lost(p,'本机通信超时');}
    },20000);
    pending.set(id,{resolve,reject,timer});
    try{p.postMessage({...msg,seq:id});}catch(e){clearTimeout(timer);pending.delete(id);reject(e);}
  });
}
function lost(p,reason){
  if(p!==port)return;
  port=null;connected=false;note=clean(reason);
  for(const v of pending.values()){clearTimeout(v.timer);v.reject(Error(note));}
  pending.clear();
  setTimeout(connect,4000);
}
async function announce(p){
  if(!Number.isInteger(windowId))throw Error('请在发布窗口打开映序侧栏');
  const saved=await call({op:'ready',version,paused,windowId},p);
  if(port!==p)return;
  connected=true;
  if(!busy){job=saved;note=paused?'暂停接单':saved?.note||'已连接本机';}
}
async function receive(m,p){
  if(p!==port)return;
  if(m.type==='reply'){
    const item=pending.get(m.seq);
    if(!item)return;
    clearTimeout(item.timer);pending.delete(m.seq);
    if(m.ok)item.resolve(m.data);else item.reject(Error(m.error||'本机未确认'));
  }else if(m.type==='hello'){
    if(m.version!==version){
      if(await checkInstalled(p))return;
      throw Error('本机桥接与扩展版本不同，请在扩展管理页重载映序');
    }
    await announce(p);
  }else if(m.type==='job'){
    if(!connected||busy){
      await call({op:'done',run:m.run,id:m.job.id,error:'本机暂停或忙碌，未执行'},p);return;
    }
    busy=true;
    try{
      await execute(m,windowId,x=>call(x,p),runLocal,queryLocal,row=>{
        job=row;note=row.note||({running:'本机正在执行',querying:'正在核对作品',finished:'执行结束，请查看各平台回执'})[row.phase]||'请核对各平台回执';
      });
    }finally{busy=false;idleCheck();}
  }
}
async function connect(force=false){
  if(port || busy || (!force && Date.now()-lastAttempt<3000)) return;
  lastAttempt=Date.now();
  try{
    const cfg=await chrome.storage.local.get('yxLocalPaused');
    paused=!!cfg.yxLocalPaused;
    const wins=(await chrome.windows.getAll({windowTypes:['normal']})).filter(w=>!w.incognito);
    const refresh=(await chrome.storage.local.get('yxRefresh')).yxRefresh;
    const prior=refresh?.target===version && Date.now()-refresh.at<60000 ? refresh.windowId : null;
    const stored=(await chrome.storage.session.get('yxWindow')).yxWindow ?? prior;
    const win=wins.find(w=>w.id===stored)||wins.find(w=>w.focused)||wins[0];
    if(!win)throw Error('请在普通 Chrome 窗口打开映序侧栏');
    if(port)return;
    windowId=win.id;
    const p=chrome.runtime.connectNative('art.yingxu.publisher');
    port=p;
    p.onDisconnect.addListener(()=>lost(p,chrome.runtime.lastError?.message||'本机桥接已断开'));
    p.onMessage.addListener(m=>receive(m,p).catch(e=>{p.disconnect();lost(p,e);}));
  }catch(e){note=clean(e);}
}
async function panel(m){
  if(!['status','pause','resume'].includes(m.op))throw Error('不支持的请求');
  if(!busy && Number.isInteger(m.windowId) && m.windowId!==windowId){
    const win=await chrome.windows.get(m.windowId);
    if(!win.incognito&&win.type==='normal'){
      windowId=m.windowId;await chrome.storage.session.set({yxWindow:windowId});
      if(connected)await announce(port);
    }
  }
  if(m.op!=='status'){
    paused=m.op==='pause';
    await chrome.storage.local.set({yxLocalPaused:paused});
    if(connected)await announce(port);
  }
  if(!port)await connect(m.op==='resume');
  if(m.op==='status')idleCheck();
  return {connected,version,paused,note,job,busy};
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(m?.namespace!=='yx-local-panel'||sender.id!==chrome.runtime.id||
     sender.url!==chrome.runtime.getURL('panel.html'))return false;
  panel(m).then(data=>reply({ok:true,data})).catch(e=>reply({ok:false,error:clean(e)}));
  return true;
});
chrome.windows.onRemoved.addListener(id=>{
  if(id===windowId&&!busy&&port){const p=port;p.disconnect();lost(p,'原窗口已关闭');}
});
chrome.windows.onCreated.addListener(()=>connect());
const boot=()=>{enable();chrome.alarms.create('yx-local-reconnect',{periodInMinutes:1});connect();};
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='yx-local-reconnect'){connect();idleCheck();}});
chrome.runtime.onInstalled.addListener(boot);
chrome.runtime.onStartup.addListener(boot);
boot();
