import {PLATFORMS,platformOf,receiptKey,chooseTabs,inEditor,simpleTask,dateLabels,readSimpleRank,detailUrl} from './simple-core.js';
import {relayOrigin,relayPermission,deviceName,remoteJob,jobOutcome,sizeSafeResult,relayRequest} from './remote-core.js';
const $=id=>document.getElementById(id),selected={},prepared=new Map();let tabs=[],result=null,busy=false;
const state=(text)=>{$("progress").textContent=text+"\n"+$("progress").textContent;$("log").textContent=new Date().toLocaleTimeString()+" "+text+"\n"+$("log").textContent};
const dataStatus=t=>{$("results").textContent=t};
async function run(fn,onError=state){if(busy)return;busy=true;for(const k of ["prepare","publish","rank","refresh"])$(k).disabled=true;try{await navigator.locks.request("blacklight-publisher",{ifAvailable:true},async lock=>{if(!lock)throw Error("另一窗口正在执行，暂不能并行");await fn()})}catch(e){onError("停止："+String(e.message||e))}finally{busy=false;for(const k of ["prepare","publish","rank","refresh"])$(k).disabled=false}}
async function send(id,op,extra={}){const r=await chrome.tabs.sendMessage(id,{namespace:"blacklight-simple",op,...extra});if(!r?.ok)throw Error(r?.error||"原标签没有响应");return r.data}
async function legacy(id,op,extra={}){const r=await chrome.tabs.sendMessage(id,{namespace:"blacklight",op,...extra});if(!r?.ok)throw Error(r?.error||"原数据标签没有响应");return r.data}
async function inject(id,file="simple-content.js"){await chrome.scripting.executeScript({target:{tabId:id},files:[file]})}
async function readAccount(id,k){try{await inject(id);return await send(id,"identity",{platform:k})}catch{return null}}
async function refresh(){tabs=await chrome.tabs.query({});$("platforms").replaceChildren();
 for(const [k,p] of Object.entries(PLATFORMS)){const chosen=chooseTabs(tabs,k,selected[k]?.id);const box=document.createElement("div");box.className="platform";const label=document.createElement("label");const check=document.createElement("input");check.type="checkbox";check.checked=!!selected[k]?.checked;label.append(check,document.createTextNode(p.name));box.append(label);const status=document.createElement("small"),sel=document.createElement("select");sel.append(new Option(chosen.available.length?"请选择已有账号页":"未打开平台",""));
 const identities={};for(const t of chosen.available){identities[t.id]=await readAccount(t.id,k);sel.append(new Option((identities[t.id]||"账号待核对")+" · "+(inEditor(t.url,k)?"发布页":"现有页")+" #"+t.id,String(t.id)))}
 if(chosen.selected)sel.value=String(chosen.selected);if(chosen.available.length!==1||!chosen.selected)box.append(sel);
 function update(){const id=Number(sel.value)||null;selected[k]={checked:check.checked,id,account:identities[id]||null};status.textContent=id?((identities[id]||"账号待人工核对")+" · 已绑定"):(chosen.available.length?"请选择账号":"未打开登录页")}
 check.onchange=update;sel.onchange=update;update();box.append(status);$("platforms").append(box)
 }$("accountNote").textContent="复用现有标签页，多个账号时手动选择；不会另开业务页。"}
function task(){return simpleTask({title:$("title").value,description:$("description").value,tags:$("tags").value.split(/[,，\n#＃]+/).map(x=>x.trim()).filter(Boolean),category:$("category").value,aiGenerated:$("ai").value===""?undefined:$("ai").value==="true",promotion:{mode:$("mode").value,id:$("promotionId").value}})}
function files(){return Object.fromEntries(["video","coverV","coverH"].map(k=>[k,$(k).files[0]]))}
const fingerprint=(t,f)=>JSON.stringify({t,f:Object.fromEntries(Object.entries(f).map(([k,v])=>[k,v?{name:v.name,size:v.size,lastModified:v.lastModified}:null]))});
async function hash(f){if(!f)throw Error("请选择视频文件");if(f.size>1024**3)throw Error("单文件最大 1GB");return [...new Uint8Array(await crypto.subtle.digest("SHA-256",await f.arrayBuffer()))].map(x=>x.toString(16).padStart(2,"0")).join("")}
const encode=f=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(",",2)[1]);r.onerror=()=>reject(r.error);r.readAsDataURL(f)});
async function transfer(id,base,slot,f){await send(id,"begin",{...base,slot,name:f.name,type:f.type,size:f.size});for(let n=0;n<f.size;n+=1024*1024)await send(id,"chunk",{...base,slot,chunk:await encode(f.slice(n,n+1024*1024))});await send(id,"end",{...base,slot});}
async function waitTab(id,validate,timeout=25000){const end=Date.now()+timeout;while(Date.now()<end){const t=await chrome.tabs.get(id);if(t.status==="complete"&&validate(t.url))return t;await new Promise(r=>setTimeout(r,300))}throw Error("原标签导航未完成或登录过期")}
async function locate(k,b){if(!b?.id)throw Error("请先打开并选择该平台已有登录标签页");let t=await chrome.tabs.get(b.id);if(platformOf(t.url)!==k)throw Error("原标签已离开该平台");if(!inEditor(t.url,k)){await chrome.tabs.update(t.id,{url:PLATFORMS[k].origin+PLATFORMS[k].path});await waitTab(t.id,u=>inEditor(u,k))}await inject(t.id);return t.id}
async function operate(publish,remote=null){const t=remote?simpleTask(remote.args):task(),f=remote?remote.files:files(),videoHash=await hash(f.video);const fp=fingerprint(t,f),keys=remote?remote.args.platforms:Object.keys(PLATFORMS).filter(k=>selected[k]?.checked),report=[];if(remote&&videoHash!==remote.args.asset_id)throw Error("暂存视频哈希不符");if(!keys.length)throw Error("请勾选至少一个平台");
 if(t.promotion.mode!=="none"&&!keys.includes("douyin"))throw Error("抖音推广设置仅适用于勾选抖音");
 $("progress").textContent="";
 for(const k of keys){const p=PLATFORMS[k],b=selected[k];let id,base,key,submitted=false,ready=true;try{
  if(remote&&(!b?.checked||!b.account||b.account!==remote.args.accounts[k]))throw Error("远程任务账号不符，请在面板勾选并核对准确账号");
  if(remote&&publish&&!$("allowRemotePublish").checked)throw Error("未启用远程正式提交；仅允许本地操作");
  id=await locate(k,b);
  let account=await send(id,"identity",{platform:k});if(b.account&&account!==b.account)throw Error("原账号不一致或无法回读，先核对标签页");let manual=false;
  if(remote&&account!==remote.args.accounts[k])throw Error("远程任务中实际账号无法精确回读");if(!account){manual=window.confirm(p.name+" 未能读取账号名称。请确认当前绑定标签 #"+id+" 显示的是你本次要发布的账号。继续？");if(!manual)throw Error("未确认账号")}
  // Unknown accounts share a conservative platform-wide lock, not an unsafe tab-specific retry.
  key=receiptKey(k,account||"未识别账号",videoHash);
  // Never downgrade an existing account-specific receipt to unknown.
  const st=await chrome.storage.local.get(null),same=Object.entries(st).filter(([x,v])=>x.startsWith("receipt:"+k+":")&&x.endsWith(":"+videoHash)&&(!account||x===key||x===receiptKey(k,"未识别账号",videoHash)));
  const existing=st[key],local=prepared.get(key);
  if(same.some(([x,v])=>x!==key||!local||v.state!=="prepared"))throw Error("已有此视频任务或提交回执，先在作品管理核对原单；不自动重复上传");
  if(local){if(local.id!==id||local.fp!==fp)throw Error("素材或标签已有变化，请核对原草稿");base=local.base}
  else{
   const runId=crypto.randomUUID();base={platform:k,runId};await chrome.storage.local.set({[key]:{state:"prepare_unknown",platform:k,account:account||null,title:t.title,tabId:id,time:new Date().toISOString()}});
   await send(id,"start",{...base,expected:account,confirmAccount:manual});state(p.name+"：上传视频中…");
   for(const slot of ["video","coverV","coverH"])if(f[slot])await transfer(id,base,slot,f[slot]);
   const prep=await send(id,"prepare",{...base,task:t});ready=prep.ready;await chrome.storage.local.set({[key]:{state:"prepared",platform:k,title:t.title,account:prep.account||account||null,time:new Date().toISOString(),tabId:id,runId,fields:prep.fields}});prepared.set(key,{id,base,fp});state(p.name+"：素材和已填写字段准备完成，未发布。"+(prep.ready?"":"平台按钮暂不可用，可在原页检查上传进度及实际必填项。"));
  }
  if(publish){if(remote&&!$("allowRemotePublish").checked)throw Error("远程提交权限已撤回，保留草稿");await send(id,"checkSubmit",base);const previous=(await chrome.storage.local.get(key))[key];await chrome.storage.local.set({[key]:{...previous,state:"submit_unknown",attemptedAt:new Date().toISOString()}});submitted=true;await send(id,"submit",base);state(p.name+"：已点击发布，等待平台审核；请查看作品管理，不自动重投。")}
  report.push({platform:k,account:account||null,state:publish?"submitted_unverified":"prepared",ready,title:t.title,receipt_key:key,public_url:null});
 }catch(e){state(p.name+"："+String(e.message||e)+"。已保留原页，未自动重试。");report.push({platform:k,state:submitted?"unknown":"blocked",error:String(e.message||e),receipt_key:key||null,public_url:null})}finally{if(id)try{await send(id,"clear")}catch{}}}
 return report;
}
function chooseDataPage(all,hostname){const match=all.filter(t=>{try{return new URL(t.url).hostname===hostname&&Number.isInteger(t.id)}catch{return false}});if(match.length===1)return match[0];const active=match.filter(t=>t.active);if(active.length===1)return active[0];if(!match.length)throw Error("请从来客打开并登录 "+hostname);throw Error("有多个 "+hostname+" 标签页，请激活目标页后再查询")}
async function query(remote=null){result=null;$("export").disabled=true;dataStatus("读取排名中…");const current=await chrome.tabs.query({}),rank=chooseDataPage(current,"www.life-data.cn"),laike=(remote?remote.details:$("details").checked)?chooseDataPage(current,"life.douyin.com"):null;
 const groupid=laike?new URL(laike.url).searchParams.get("groupid"):new URL(rank.url).searchParams.get("groupid");if(!groupid||!/^\d{5,25}$/.test(groupid))throw Error("无法核验当前商家 groupid，请从来客对应商家打开生意经");
 const ru=new URL(rank.url);if(ru.pathname!=="/product/my/chain/list"||ru.searchParams.get("groupid")!==groupid){await chrome.tabs.update(rank.id,{url:"https://www.life-data.cn/product/my/chain/list?"+new URLSearchParams({groupid})});await waitTab(rank.id,u=>{const q=new URL(u);return q.hostname==="www.life-data.cn"&&q.pathname==="/product/my/chain/list"&&q.searchParams.get("groupid")===groupid})}
 await inject(rank.id);await inject(rank.id,"content.js");const range=remote?remote.range:$("range").value,metric=remote?remote.metric:$("metric").value,limit=remote?remote.limit:Number($("limit").value);if(!Number.isInteger(limit)||limit<1||limit>20)throw Error("排名数量 1–20");
 await send(rank.id,"rankSelect",{labels:dateLabels[range],metric});
 const end=Date.now()+30000;let list,lastErr;while(Date.now()<end){try{const snap=await legacy(rank.id,"rank");list=readSimpleRank(snap,range,metric,limit);break}catch(e){lastErr=e;await new Promise(r=>setTimeout(r,350))}}if(!list)throw lastErr;
 result={...list,groupid,queriedAt:new Date().toISOString(),details_status:laike?"pending":"not_requested"};render();$("export").disabled=false;
 if(laike){for(const item of result.products){try{dataStatus("读取第 "+item.rank+" / "+result.products.length+" 款："+item.name);await chrome.tabs.update(laike.id,{url:detailUrl(groupid,item.product_id),active:true});await waitTab(laike.id,u=>{const q=new URL(u);return q.origin==="https://life.douyin.com"&&q.pathname==="/p/tobias/goods/detail"&&q.searchParams.get("product_id")===item.product_id&&q.searchParams.get("groupid")===groupid});
 await inject(laike.id,"content.js");await inject(laike.id);const until=Date.now()+25000;let info,err;while(Date.now()<until){try{info=await legacy(laike.id,"detail",{productId:item.product_id});break}catch(e){err=e;await new Promise(r=>setTimeout(r,300))}}if(!info)throw err;
 item.detail=info;item.head_images=await send(laike.id,"detailImages");if(remote?remote.screenshots:$("screenshots").checked){try{const focused=await chrome.tabs.get(laike.id);if(!focused.active)throw Error("页面未激活");item.screenshot=await chrome.tabs.captureVisibleTab(focused.windowId,{format:"jpeg",quality:75})}catch{item.screenshot_status="浏览器未授予当前页面截图权限"}}
 }catch(e){item.detail_error=String(e.message||e);result.details_status="partial";render();return result}}
 result.details_status="complete";render()}
 return result;
}
function render(){const root=$("results");root.replaceChildren();if(!result)return;const message=document.createElement("p");message.textContent=result.period.start+" 至 "+result.period.end+"｜已取得 "+result.products.length+" 款；详情 "+({pending:"读取中",partial:"部分完成",complete:"完整",not_requested:"未请求"}[result.details_status]||"");root.append(message);for(const item of result.products){const card=document.createElement("div");card.className="result";const img=item.head_images?.[0];if(img&&img.startsWith("https://")){const e=document.createElement("img");e.src=img;e.alt="已识别头图";e.loading="lazy";card.append(e)}const a=document.createElement("strong");a.textContent=item.rank+". "+item.name;card.append(a);const p=document.createElement("p");p.textContent="ID "+item.product_id+"｜¥"+(item.sales_amount_fen/100).toFixed(2)+"｜"+item.coupon_count+"张";card.append(p);if(item.detail){const d=document.createElement("small");d.textContent=Object.entries(item.detail.fields||{}).map(([k,v])=>k+"："+v).join("｜");card.append(d)}if(item.detail_error){const e=document.createElement("p");e.textContent="详情未完成："+item.detail_error;card.append(e)}root.append(card)}}
$("video").onchange=()=>{$("videoName").textContent=$("video").files[0]?.name||"MP4 / MOV 等";invalidateStage()};
$("mode").onchange=()=>{$("promotionBox").hidden=$("mode").value==="none";$("promotionLabel").textContent=$("mode").value==="product"?"团购商品 ID":"门店位置 POI ID"};
$("refresh").onclick=()=>run(refresh);$("prepare").onclick=()=>run(()=>operate(false));$("publish").onclick=()=>run(()=>operate(true));$("rank").onclick=()=>run(query,dataStatus);
$("receipts").onclick=()=>run(async()=>{const st=await chrome.storage.local.get(null);$("log").textContent=JSON.stringify(Object.entries(st).filter(([k])=>k.startsWith("receipt:")).map(([,v])=>v),null,2)});
$("export").onclick=()=>{if(!result)return;const u=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download="blacklight-goods-"+result.period.end+".json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
// Remote execution remains local to this explicitly connected panel and uses the same fixed engine.
let session=null,stage=null,stageEpoch=0,timer=null;
function invalidateStage(){stage=null;stageEpoch++;$("assetStatus").textContent="素材已改变，请重新暂存供智能体调用。"}
for(const id of ["coverV","coverH"])$(id).addEventListener("change",invalidateStage);
$("stageVideo").onclick=()=>run(async()=>{const chosen=files(),epoch=stageEpoch;const asset=await hash(chosen.video);if(epoch!==stageEpoch)throw Error("素材已改变");stage={asset,files:chosen};$("assetStatus").textContent="已暂存视频（仅当前面板）："+chosen.video.name+"\nasset_id: "+asset;},e=>{$("assetStatus").textContent=e});
const relayState=t=>$("relayStatus").textContent=t;
async function saveConnection(c){await chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"});await chrome.storage.local.set({blacklightRelay:{origin:c.origin,device:c.device,token:c.token}})}
function schedule(){clearTimeout(timer);if(session)timer=setTimeout(poll,1500)}
function setRemoteUI(connected){$("connectRelay").disabled=connected;$("disconnectRelay").disabled=!connected;for(const id of ["relayUrl","deviceId","workerToken"])$(id).disabled=connected}
$("connectRelay").onclick=async()=>{try{
 const origin=relayOrigin($("relayUrl").value),device=deviceName($("deviceId").value),token=$("workerToken").value.trim();if(token.length<32)throw Error("请填写浏览器专用 Worker Token");
 if(!await chrome.permissions.request({origins:[relayPermission(origin)]}))throw Error("未授权此服务器域名");
 const c={origin,device,token};await saveConnection(c);session=c;setRemoteUI(true);relayState("连接中；等待任务…");schedule();
 }catch(e){relayState(String(e.message||e))}};
$("disconnectRelay").onclick=()=>{session=null;clearTimeout(timer);$("allowRemotePublish").checked=false;setRemoteUI(false);relayState("已断开；正在执行中的原任务仍保留。")};
async function finish(c,item){
 const path="/api/worker/jobs/"+item.id+"/finish";
 // Same exact receipt can safely be retried; never retry the business action.
 await chrome.storage.local.set({["relayReceipt:"+item.id]:{device:c.device,origin:c.origin,body:item.body}});
 await relayRequest(c.origin,c.token,path,item.body);
 await chrome.storage.local.remove("relayReceipt:"+item.id);
}
async function poll(){const c=session;if(!c)return;if(busy){schedule();return}
 busy=true;for(const k of ["prepare","publish","rank","refresh","stageVideo"])$(k).disabled=true;
 try{await navigator.locks.request("blacklight-publisher",{ifAvailable:true},async lock=>{
 if(!lock||session!==c)return;
 const acc=Object.fromEntries(Object.entries(selected).filter(([,b])=>b.checked&&b.account).map(([k,b])=>[k,b.account]));
 // Recover only acknowledgements after a connection failure.
 const saved=await chrome.storage.local.get(null);
 for(const [k,v] of Object.entries(saved))if(k.startsWith("relayReceipt:")&&v.origin===c.origin&&v.device===c.device){
  await relayRequest(c.origin,c.token,"/api/worker/jobs/"+k.slice("relayReceipt:".length)+"/finish",v.body);await chrome.storage.local.remove(k);
 }
 const response=await relayRequest(c.origin,c.token,"/api/worker/claim",{device_id:c.device,asset_id:stage?.asset||null,accounts:acc});
 if(!response.job){relayState("已连接 · "+c.device+" · 等待任务");return}
 const j=remoteJob(response.job),start=Date.now();relayState("执行任务 "+j.id+" · "+j.kind);
 let status="failed",data=null,error="";
 try{
  if(session!==c)throw Error("连接已断开，未开始执行");
  if(j.kind==="get_top_products"){data=await query(j.args);status=jobOutcome(j.kind,data)}
  else{
   if(!stage||stage.asset!==j.args.asset_id)throw Error("等待选择并暂存本地视频，无匹配 asset_id");
   if(!Array.isArray(j.args.platforms)||!j.args.platforms.length||j.args.platforms.some(k=>!PLATFORMS[k]||acc[k]!==j.args.accounts?.[k]))throw Error("请勾选并核对远程任务指定的全部账号");
   if(j.args.mode==="publish"&&!$("allowRemotePublish").checked)throw Error("远程正式提交尚未获本机允许；未触碰发布页");
   data=await operate(j.args.mode==="publish",{args:j.args,files:stage.files});status=jobOutcome(j.kind,data);
  }
 }catch(e){error=String(e.message||e).slice(0,2000);status="needs_attention"}
 try{data=sizeSafeResult(data)}catch(e){data=null;error=String(e.message||e);status="needs_attention"}
 await finish(c,{id:j.id,body:{device_id:c.device,claim_token:j.claim_token,status,result:{data,worker_run_ms:Date.now()-start},error}});
 relayState("任务已回传 · "+status+" · "+j.id);
 });}catch(e){relayState("连接/回传异常："+String(e.message||e)+"；保留原任务，不重复执行。")}
 finally{busy=false;for(const k of ["prepare","publish","rank","refresh","stageVideo"])$(k).disabled=false;if(session)schedule()}}
const relayConfig=(await chrome.storage.local.get("blacklightRelay")).blacklightRelay;
if(relayConfig){$("relayUrl").value=relayConfig.origin;$("deviceId").value=relayConfig.device;$("workerToken").value=relayConfig.token;relayState("已保存连接信息，点击连接后才会接单。")}
await refresh();
