import {PLATFORMS,platformOf,editorMatches,validateTask,validateProfile,requiredGuards,valueFor,receiptKey,maySubmit,eligibleTabs,validateRank,yesterdayShanghai} from './core.js';
const $=id=>document.getElementById(id);
const selected={};let tabs=[],lastData=null,prepared=new Map(),busy=false,pickedSelector=null;
const log=(s)=>{$("log").textContent=new Date().toLocaleTimeString()+" "+s+"\n"+$("log").textContent};
const error=e=>log("停止："+String(e.message||e));
const actions=["inspect","prepare","submit","oneClick","rank","detail","readReceipt"];
async function run(fn){if(busy)return;busy=true;for(const id of actions)$(id).disabled=true;try{await navigator.locks.request("blacklight-publisher",{ifAvailable:true},async lock=>{if(!lock)throw Error("另一个边栏正在执行，不能并行提交");await fn()})}catch(e){error(e)}finally{busy=false;for(const id of actions)$(id).disabled=false}}
function task(){return validateTask({title:$("title").value,description:$("description").value,tags:$("tags").value.split(/[\n,，]+/).map(s=>s.trim()).filter(Boolean),aiGenerated:$("ai").value===""?undefined:$("ai").value==="true",category:$("category").value,promotion:{mode:$("mode").value,id:$("mode").value==="product"?$("productId").value.trim():undefined,name:$("promoName").value}})}
function taskFiles(){return Object.fromEntries(["video","coverV","coverH"].map(id=>[id,$(id).files[0]]))}
function loadTask(t){$("title").value=t.title||"";$("description").value=t.description||"";$("tags").value=(t.tags||[]).join("\n");$("ai").value=typeof t.aiGenerated==="boolean"?String(t.aiGenerated):"";$("category").value=t.category||"";$("mode").value=t.promotion?.mode||"none";$("productId").value=t.promotion?.id||"";$("promoName").value=t.promotion?.name||""}
async function sha(file){if(!file)throw Error("请先选择成片");if(file.size>1024**3)throw Error("单文件大小上限 1GB");const buf=await file.arrayBuffer();return [...new Uint8Array(await crypto.subtle.digest("SHA-256",buf))].map(x=>x.toString(16).padStart(2,"0")).join("")}
function defaults(platform){const p=PLATFORMS[platform];const steps=[{action:"file",selector:'input[type=file][accept*="video"],input[type=file][accept*=".mp4"]',file:"video"}];if(p.title)steps.push({action:"wait",selector:p.title,kind:"present",timeout:120000},{action:"fill",selector:p.title,key:"title"});steps.push({action:"wait",selector:p.description,kind:"present",timeout:120000},{action:"fill",selector:p.description,key:"caption"});return {platform,account:{selector:"",expected:""},steps,guards:{title:p.title?{selector:p.title,kind:"equals",key:"title"}:undefined,description:{selector:p.description,kind:"contains",key:"description"},tags:{selector:"",kind:"allTags",key:"tagsArray"},video:{selector:"",kind:"fileName",key:"videoName"},coverV:{selector:"",kind:"fileName",key:"coverVName"},coverH:{selector:"",kind:"fileName",key:"coverHName"},ai:{selector:"",kind:"checked"},category:{selector:"",kind:"equals",key:"category"},location:{selector:"",kind:"equals",key:"location"},productId:{selector:"",kind:"equals",key:"productId"},productName:{selector:"",kind:"equals",key:"productName"},promotionMode:{selector:"",kind:"equals",key:"promotionMode"},ready:{selector:"",kind:"present"}},submit:{selector:"",text:p.submit[0]},receipt:{accountSelector:"",rowSelector:"",titleSelector:"",statusSelector:"",timeSelector:"",linkSelector:""}}}
async function getProfile(k){const st=await chrome.storage.local.get("profile:"+k);return st["profile:"+k]||defaults(k)}
async function showProfile(){$("profile").value=JSON.stringify(await getProfile($("profilePlatform").value),null,2)}
async function refresh(){tabs=await chrome.tabs.query({});$("targets").replaceChildren();$("dataTab").replaceChildren();$("resultTab").replaceChildren();
 for(const [k,p] of Object.entries(PLATFORMS)){
  const container=document.createElement("div");container.className="target";
  const label=document.createElement("label");label.className="check";const box=document.createElement("input");box.type="checkbox";box.checked=!!selected[k]?.checked;const name=document.createTextNode(p.name);label.append(box,name);
  const s=document.createElement("select");s.append(new Option("请选择已打开的编辑页",""));for(const t of eligibleTabs(tabs,k))s.append(new Option((t.title||t.url)+" · #"+t.id,String(t.id)));
  if(selected[k]?.id&&eligibleTabs(tabs,k).some(t=>t.id===selected[k].id))s.value=String(selected[k].id);
  else if(eligibleTabs(tabs,k).length===1)s.value=String(eligibleTabs(tabs,k)[0].id);
  function update(){selected[k]={checked:box.checked,id:Number(s.value)||null}}box.onchange=s.onchange=update;update();container.append(label,s);$("targets").append(container)
 }
 $("resultTab").append(new Option("请选择已打开的作品管理页",""));for(const t of tabs){if(platformOf(t.url)&&!editorMatches(t.url,platformOf(t.url)))$("resultTab").append(new Option((t.title||t.url)+" · #"+t.id,String(t.id)))}
 $("dataTab").append(new Option("请选择已打开的数据页",""));for(const t of tabs){try{const u=new URL(t.url);if(["https://www.life-data.cn","https://life.douyin.com"].includes(u.origin))$("dataTab").append(new Option((t.title||u.pathname)+" · #"+t.id,String(t.id)))}catch{}}
 log("扫描完成；未创建或打开任何新标签页。")
}
async function send(tabId,op,args={}){if(!Number.isInteger(tabId))throw Error("请绑定已有标签页");const r=await chrome.tabs.sendMessage(tabId,{namespace:"blacklight",op,...args});if(!r?.ok)throw Error(r?.error||"未收到原标签页响应");return r.data}
async function inject(id){await chrome.scripting.executeScript({target:{tabId:id},files:["content.js"]});return await send(id,"hello")}
const dataURL=(file)=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(",",2)[1]);r.onerror=()=>no(r.error);r.readAsDataURL(file)});
async function transfer(id,base,slot,file){await send(id,"fileBegin",{...base,slot,name:file.name,type:file.type,size:file.size});for(let from=0;from<file.size;from+=1024*1024){const chunk=await dataURL(file.slice(from,from+1024*1024));await send(id,"fileChunk",{...base,slot,chunk})}await send(id,"fileEnd",{...base,slot});log("传输完成 "+slot+"（仅本地浏览器）")}
function values(t,p,f){const out={};for(const key of ["account","title","description","tags","caption","productId","productName","location","promotionMode","category","ai"])out[key]=valueFor(key,t,p.account.expected);out.tagsArray=t.tags;out.videoName=f.video?.name;out.coverVName=f.coverV?.name;out.coverHName=f.coverH?.name;return out}
function fingerprint(t,p,files){return JSON.stringify({task:t,profile:p,files:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,v?{name:v.name,size:v.size,lastModified:v.lastModified}:null]))})}
async function plans({strict=false}={}){const t=task(),f=taskFiles();if(!f.video||!f.coverV)throw Error("请选择成片与竖封面");const videoHash=await sha(f.video);
 const result=[];for(const [k,b] of Object.entries(selected)){if(!b.checked)continue;if(!b.id)throw Error(PLATFORMS[k].name+" 未绑定原编辑页");const tab=await chrome.tabs.get(b.id);if(!editorMatches(tab.url,k))throw Error(PLATFORMS[k].name+" 标签页已离开原编辑页");const p=await getProfile(k);
 const missing=validateProfile(p,k,t);const guards=requiredGuards(k,t).filter(x=>x!=="account");
 if(guards.includes("coverH")&&!f.coverH)throw Error(PLATFORMS[k].name+" 尚未选择横封面");if(k==="bilibili"&&!t.category)throw Error("B站分区必填");
 if(strict&&missing.length)throw Error(PLATFORMS[k].name+" 缺少证据配置："+missing.join("、"));
 const base={origin:PLATFORMS[k].origin,path:PLATFORMS[k].path,profile:p,values:values(t,p,f)};
 const key=receiptKey(k,p.account.expected,videoHash);const state=(await chrome.storage.local.get(key))[key];if(!maySubmit(state))throw Error("本视频此账号已尝试提交："+PLATFORMS[k].name+"，先查原单");
 await inject(b.id);await send(b.id,"account",base);result.push({k,id:b.id,p,t,f,base,key,state,missing,guards,fingerprint:fingerprint(t,p,f)})}
 if(!result.length)throw Error("请先勾选平台");return result
}
async function inspect(){for(const p of await plans())log(PLATFORMS[p.k].name+"：账号匹配，原标签已绑定；"+(p.missing.length?"待校准："+p.missing.join("、"):"全部审核规则已配置（仍需实际回读）"))}
async function prepare(){if(!$("confirm").checked)throw Error("须明确确认本次任务");const pp=await plans({strict:false});for(const p of pp){
 if(p.state?.state==="prepared")throw Error("已有待核对原稿，不重复上传："+PLATFORMS[p.k].name);
 const runId=crypto.randomUUID();await chrome.storage.local.set({[p.key]:{state:"prepare_unknown",platform:p.k,account:p.p.account.expected,title:p.t.title,tabId:p.id,runId,time:new Date().toISOString()}});try{for(const slot of new Set(p.p.steps.filter(s=>s.action==="file").map(s=>s.file))){if(!p.f[slot])throw Error("缺少文件 "+slot);await transfer(p.id,p.base,slot,p.f[slot])}
 await send(p.id,"prepare",{...p.base,runId});const keys=p.guards.filter(k=>!p.missing.includes(k)),checks=await send(p.id,"verify",{...p.base,keys});
 const receipt={state:"prepared",time:new Date().toISOString(),platform:p.k,account:p.p.account.expected,title:p.t.title,tabId:p.id,runId};
 await chrome.storage.local.set({[p.key]:receipt});prepared.set(p.key,{runId,fingerprint:p.fingerprint});log(PLATFORMS[p.k].name+" 已准备，未点击投稿。"+JSON.stringify(checks)+(p.missing.length?"；仍待校准 "+p.missing.join("、"):""));
 }catch(e){await chrome.storage.local.set({[p.key]:{state:"prepare_unknown",platform:p.k,tabId:p.id,time:new Date().toISOString()}});throw Error(PLATFORMS[p.k].name+" 准备中断；先核对原稿，不自动重传："+e.message)}finally{try{await send(p.id,"clearFiles")}catch{}}}}
async function submit(){if(!$("confirm").checked)throw Error("须明确确认本次任务");const pp=await plans({strict:true});for(const p of pp){
 const local=prepared.get(p.key);if(!local||p.state?.state!=="prepared"||local.fingerprint!==p.fingerprint||p.state.tabId!==p.id)throw Error("原稿、身份、文件或配置变化；不允许直接投稿");
 const checks=await send(p.id,"verify",{...p.base,keys:p.guards});if(Object.values(checks).some(v=>!v)||Object.keys(checks).length!==p.guards.length)throw Error("提交前证据不完整："+JSON.stringify(checks));
 const receipt={...p.state,state:"submit_unknown",attemptedAt:new Date().toISOString()};await chrome.storage.local.set({[p.key]:receipt});
 const result=await send(p.id,"submit",{...p.base,runId:local.runId,keys:p.guards,submitLabels:PLATFORMS[p.k].submit});log(PLATFORMS[p.k].name+" 已点击一次。"+JSON.stringify(result)+"；请在作品管理核实审核状态和链接，不自动重发。")
 }}
$("refresh").onclick=()=>run(refresh);$("inspect").onclick=()=>run(inspect);$("prepare").onclick=()=>run(prepare);$("submit").onclick=()=>run(submit);$("oneClick").onclick=()=>run(async()=>{if(!$("confirm").checked)throw Error("须明确确认本次任务");await plans({strict:true});await prepare();await submit()});
$("profilePlatform").onchange=showProfile;$("loadProfile").onclick=showProfile;$("saveProfile").onclick=()=>run(async()=>{const p=JSON.parse($("profile").value);if(p.platform!==$("profilePlatform").value)throw Error("平台不一致");await chrome.storage.local.set({["profile:"+p.platform]:p});log("配置已保存在本机，未传送")});
$("pick").onclick=()=>run(async()=>{const b=selected[$("profilePlatform").value];if(!b?.id)throw Error("先绑定标签页");await inject(b.id);$("picked").textContent="请在原标签点击一个元素（ESC取消）";const r=await send(b.id,"pick");$("picked").textContent=JSON.stringify(r,null,2);pickedSelector=r.selector||null});
$("recordAdd").onclick=()=>run(async()=>{if(!pickedSelector)throw Error("请先拾取页面元素");const p=JSON.parse($("profile").value),a=$("recordAction").value,v=$("recordValue").value.trim(),selector=pickedSelector;
 if(a==="account"){if(!v)throw Error("请输入当前账号精确文本");p.account={selector,expected:v}}
 else if(a==="submit"){if(!PLATFORMS[p.platform].submit.includes(v))throw Error("投稿按钮文字不匹配平台");p.submit={selector,text:v}}
 else if(a==="guard"){const g=p.guards[v];if(!g)throw Error("未知证据字段");g.selector=selector}
 else {const step={selector,action:a};if(a==="click")step.text=v;else if(a==="fill"||a==="selectExact")step.key=v;else if(a==="file")step.file=v;else if(a==="wait"){step.kind="present";step.timeout=120000}p.steps.push(step)}
 $("profile").value=JSON.stringify(p,null,2);log("已追加到草稿配置，请检查并保存")});
$("taskFile").onchange=()=>run(async()=>{const f=$("taskFile").files[0];if(f){loadTask(validateTask(JSON.parse(await f.text())));log("导入任务，不自动执行")}});
$("receipts").onclick=()=>run(async()=>{const raw=await chrome.storage.local.get(null);lastData=Object.entries(raw).filter(([k])=>k.startsWith("receipt:")).map(([key,value])=>({key,...value}));log(JSON.stringify(lastData,null,2))});
$("readReceipt").onclick=()=>run(async()=>{const id=Number($("resultTab").value);if(!id)throw Error("选择既有作品管理页");const tab=await chrome.tabs.get(id),k=platformOf(tab.url);if(!k||editorMatches(tab.url,k))throw Error("需要作品管理页");const p=await getProfile(k);const hash=await sha(taskFiles().video),key=receiptKey(k,p.account.expected,hash),old=(await chrome.storage.local.get(key))[key];if(old?.state!=="submit_unknown")throw Error("无匹配的待核实投稿原单");await inject(id);const linkHosts={douyin:["www.douyin.com","creator.douyin.com"],kuaishou:["www.kuaishou.com","cp.kuaishou.com"],wechat:["channels.weixin.qq.com"],bilibili:["www.bilibili.com","member.bilibili.com"]};const result=await send(id,"receipt",{origin:PLATFORMS[k].origin,profile:p,title:old.title,attemptedAt:old.attemptedAt,linkHosts:linkHosts[k]});const state={...old,state:"platform_receipt",result};await chrome.storage.local.set({[key]:state});lastData=state;log("平台原单回读："+JSON.stringify(result,null,2)+"；平台状态并非外部公开访问验收")});
$("rank").onclick=()=>run(async()=>{const id=Number($("dataTab").value);await inject(id);const s=await send(id,"rank");lastData={date:yesterdayShanghai(),products:validateRank(s,$("rankMetric").value,Number($("rankLimit").value),yesterdayShanghai())};log(JSON.stringify(lastData,null,2))});
$("detail").onclick=()=>run(async()=>{const id=Number($("dataTab").value);const productId=$("productId").value.trim();if(!/^\d{10,25}$/.test(productId))throw Error("填写查询商品 ID");await inject(id);lastData=await send(id,"detail",{productId});log(JSON.stringify(lastData,null,2))});
$("exportData").onclick=()=>{if(!lastData)return error(Error("没有已核验结果"));const u=URL.createObjectURL(new Blob([JSON.stringify(lastData,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=u;a.download="blacklight-result.json";a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)};
await refresh();await showProfile();
