(()=>{if(globalThis.__BLACKLIGHT_V04)return;globalThis.__BLACKLIGHT_V04=true;
const files=new Map(),buffers=new Map(),submittedRuns=new Set();let chosenProfile=null;
const clean=s=>String(s??"").trim().replace(/\s+/g," ");
const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=="hidden"&&getComputedStyle(e).display!=="none";
const all=(s,root=document)=>[...root.querySelectorAll(s)];
const only=(s,{hidden=false}={})=>{const a=all(s).filter(e=>!e.disabled&&(hidden||visible(e)));if(a.length!==1)throw Error("控件必须唯一: "+s+" 实际 "+a.length);return a[0]};
const val=e=>clean(["INPUT","TEXTAREA","SELECT"].includes(e.tagName)&&e.type!=="file"?e.value:e.innerText??e.textContent);
const checked=e=>e.checked===true||e.getAttribute("aria-checked")==="true"||e.getAttribute("aria-selected")==="true";
const read=(s,kind,expected)=>{const e=only(s,{hidden:kind==="fileName"});const a=val(e);switch(kind){case"present":return true;case"checked":return checked(e);case"equals":return a===clean(expected);case"contains":return a.includes(clean(expected));case"allTags":return expected.every(x=>a.includes(x));case"fileName":return e.files?.[0]?.name===expected;default:throw Error("未知回读类型")}};
function setText(e,v){if(e.matches("input,textarea")){const proto=e.matches("textarea")?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(e,v)}else if(e.isContentEditable){e.focus();e.replaceChildren(document.createTextNode(v))}else throw Error("元素不可编辑");e.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText",data:v}));e.dispatchEvent(new Event("change",{bubbles:true}));if(val(e)!==clean(v))throw Error("填表即时回读失败")}
const forbidden=/^(发布|发布作品|发表|立即发表|投稿|立即投稿|删除|确认发布|确认投稿|确认发表)$/;
function clickExact(e,text){if(val(e)!==clean(text)||forbidden.test(clean(text)))throw Error("按钮语义不符或属于提交操作");e.click()}
const wait=async(fn,ms=15000)=>{const end=Date.now()+ms;let err;while(Date.now()<end){try{if(await fn())return true}catch(e){err=e}await new Promise(r=>setTimeout(r,200))}throw Error("等待超时"+(err?"："+err.message:""))};
function account(profile){if(!profile?.account?.selector||!profile.account.expected||!read(profile.account.selector,"equals",profile.account.expected))throw Error("当前账号与预期不一致。停止。")}
function samePage(msg){if(location.origin!==msg.origin||!(location.pathname===msg.path||location.pathname.startsWith(msg.path+"/")))throw Error("已离开绑定编辑页");account(msg.profile)}
async function step(s,values){const e=()=>only(s.selector,{hidden:s.action==="file"});
 const expected=s.key?values[s.key]:s.value;
 if(s.action==="fill"){if(typeof expected!=="string")throw Error("字段值缺失");setText(e(),expected)}
 else if(s.action==="click")clickExact(e(),s.text);
 else if(s.action==="file"){const f=files.get(s.file);if(!f)throw Error("缺少选择的文件 "+s.file);const el=e();if(el.type!=="file")throw Error("不是文件控件");if(el.files?.length)throw Error("文件控件已有文件，请先核对原稿");const dt=new DataTransfer();dt.items.add(f);el.files=dt.files;el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));if(el.files?.[0]?.size!==f.size)throw Error("文件载入回读失败");files.delete(s.file)}
 else if(s.action==="check"){const el=e();if(!el.matches('input[type=checkbox],input[type=radio],[role=checkbox],[role=radio],[role=switch]'))throw Error("不是声明控件");if(!checked(el))el.click();if(!checked(el))throw Error("声明未选中")}
 else if(s.action==="selectExact"){const a=all(s.selector).filter(visible).filter(x=>val(x)===clean(expected));if(a.length!==1||!expected)throw Error("候选不唯一或没有完全匹配");a[0].click()}
 else if(s.action==="assert"){if(!read(s.selector,s.kind||"equals",expected))throw Error("回读不一致 "+s.selector)}
 else if(s.action==="wait")await wait(()=>read(s.selector,s.kind||"present",expected),Math.min(Number(s.timeout)||15000,120000));
 else throw Error("禁止的步骤");
}
function rankSnapshot(){const headers=all("th[aria-colindex]").filter(visible);return {checked:all(".byted-radio-tag-checked").filter(visible).map(val),periods:document.body.innerText.match(/\d{4}-\d{2}-\d{2}\s*[～~至]\s*\d{4}-\d{2}-\d{2}/g)||[],loading:all(".byted-loading-mask-show").some(visible),headers:headers.map(h=>({index:h.getAttribute("aria-colindex"),text:val(h),descending:!!h.querySelector(".byted-TableQueryTrigger-Down_active"),ascending:!!h.querySelector(".byted-TableQueryTrigger-Up_active")})),rows:all("tbody tr").filter(visible).map(tr=>({cells:all("td",tr).map((td,i)=>({index:td.getAttribute("aria-colindex")||headers[i]?.getAttribute("aria-colindex"),text:td.innerText.trim()}))}))}}
function detailSnapshot(productId){const u=new URL(location.href);if(location.origin!=="https://life.douyin.com"||u.pathname!=="/p/tobias/goods/detail"||u.searchParams.get("product_id")!==productId)throw Error("请打开对应 ID 的来客原详情页");const root=document.querySelector("main.life-core-layout-content");if(!root||all(".byted-loading-mask-show,[aria-busy=true]",root).some(visible))throw Error("详情未加载");
 const wanted=["商品名称","售价","适用门店","组品搭配","商品售卖日期","可用日期","限购规则","退款规则描述","其他说明信息"];const fields={};
 for(const label of all("label",root)){const name=clean(label.innerText).replace(/[:：]+$/,"");if(!wanted.includes(name))continue;let box=label.parentElement;while(box&&box!==root){if(all("label",box).length===1&&clean(box.innerText)!==name)break;box=box.parentElement}if(box&&box!==root){const v=box.innerText.trim().slice(label.innerText.trim().length).replace(/^[:：\s]+/,"");if(v)fields[name]=v}}
 if(!fields["商品名称"]||!fields["售价"]||!fields["商品售卖日期"])throw Error("商品名称、价格或售卖日期未核实");
 const poi=root.querySelector('[data-id="poiList"]'),ref=root.querySelector('[data-id="actualAmount"]')?.getAttribute("poilist");const ids=ref==null?null:[...new Set(ref.split(",").filter(x=>/^\d+$/.test(x)))];const displayed=(poi?.innerText||"").match(/已选择(\d+)家适用门店/);
 if(ids===null||!displayed||+displayed[1]!==ids.length)throw Error("门店数量尚未核验");
 return {product_id:productId,fields,store_count:ids.length,image_urls:[...new Set(all("img",root).map(x=>x.currentSrc||x.src).filter(x=>x?.startsWith("https://")))]}
}
function selectorFor(el){if(el.id&&document.querySelectorAll("#"+CSS.escape(el.id)).length===1)return "#"+CSS.escape(el.id);for(const attr of ["data-testid","name","placeholder","aria-label"]){const v=el.getAttribute(attr);if(v){const s=el.tagName.toLowerCase()+"["+attr+"="+JSON.stringify(v)+"]";try{if(document.querySelectorAll(s).length===1)return s}catch{}}}const parts=[];for(let x=el;x&&x!==document.body;x=x.parentElement){const peers=[...x.parentElement.children].filter(n=>n.tagName===x.tagName);parts.unshift(x.tagName.toLowerCase()+":nth-of-type("+(peers.indexOf(x)+1)+")");const s=parts.join(">");if(document.querySelectorAll(s).length===1)return s}return "body>"+parts.join(">")}
function pick(){return new Promise(resolve=>{const on=e=>{e.preventDefault();e.stopImmediatePropagation();document.removeEventListener("click",on,true);document.removeEventListener("keydown",esc,true);resolve({selector:selectorFor(e.target),tag:e.target.tagName})};const esc=e=>{if(e.key==="Escape"){document.removeEventListener("click",on,true);document.removeEventListener("keydown",esc,true);resolve({cancelled:true})}};document.addEventListener("click",on,true);document.addEventListener("keydown",esc,true);setTimeout(()=>{document.removeEventListener("click",on,true);document.removeEventListener("keydown",esc,true);resolve({cancelled:true})},30000)})}
chrome.runtime.onMessage.addListener((msg,sender,respond)=>{if(sender.id!==chrome.runtime.id||!msg||msg.namespace!=="blacklight")return;
(async()=>{switch(msg.op){
case "hello":return {origin:location.origin,path:location.pathname};
case "pick":return await pick();
case "rank":if(location.origin!=="https://www.life-data.cn"||!location.pathname.startsWith("/product/my/chain/list"))throw Error("请在生意经原商品排名页读取");return rankSnapshot();
case "detail":return detailSnapshot(msg.productId);
case "account":samePage(msg);return true;
case "fileBegin":samePage(msg);if(!["video","coverV","coverH"].includes(msg.slot)||!Number.isSafeInteger(msg.size)||msg.size<1||msg.size>1024**3)throw Error("超过文件尺寸上限 1GB");buffers.set(msg.slot,{name:msg.name,type:msg.type,size:msg.size,parts:[],length:0});return true;
case "fileChunk":samePage(msg);{const b=buffers.get(msg.slot);if(!b)throw Error("文件未初始化");const a=Uint8Array.from(atob(msg.chunk),c=>c.charCodeAt(0));b.parts.push(a);b.length+=a.length;if(b.length>b.size)throw Error("文件长度异常");return true}
case "fileEnd":samePage(msg);{const b=buffers.get(msg.slot);if(!b||b.length!==b.size)throw Error("文件传输不完整");files.set(msg.slot,new File(b.parts,b.name,{type:b.type}));buffers.delete(msg.slot);return true}
case "receipt":{if(location.origin!==msg.origin)throw Error("作品管理标签页平台不符");const p=msg.profile,r=p.receipt;if(!r?.accountSelector||!r.rowSelector||!r.titleSelector||!r.statusSelector||!r.timeSelector||!r.linkSelector)throw Error("需先录制作品管理表的账号、行、标题、状态、时间和链接");
if(!read(r.accountSelector,"equals",p.account.expected))throw Error("作品管理账号不匹配");const candidates=all(r.rowSelector).filter(visible).filter(row=>{const t=all(r.titleSelector,row).filter(visible);return t.length===1&&val(t[0])===clean(msg.title)});
if(candidates.length!==1)throw Error("同标题作品未找到或不唯一，需要人工核对原单");
const one=sel=>{const a=all(sel,candidates[0]).filter(visible);if(a.length!==1)throw Error("回执字段不能唯一定位");return a[0]};
const timestamp=val(one(r.timeSelector));let ms=Date.parse(timestamp);if(!Number.isFinite(ms)||Math.abs(ms-Date.parse(msg.attemptedAt))>30*60*1000)throw Error("作品时间不匹配本次提交");
const link=one(r.linkSelector);if(!link.matches("a[href]")||!link.href.startsWith("https://"))throw Error("未发现可核实作品链接");const u=new URL(link.href);if(!msg.linkHosts.includes(u.hostname))throw Error("作品链接域名不匹配");
return {title:msg.title,status:val(one(r.statusSelector)),timestamp,link:u.href,verifiedBy:"原账号+唯一标题+时间窗口+链接域名"}}
case "clearFiles":files.clear();buffers.clear();return true;
case "prepare":samePage(msg);if(chosenProfile)throw Error("当前标签页已有任务，请先核对/刷新原稿");chosenProfile=msg.runId;for(const s of msg.profile.steps){samePage(msg);await step(s,msg.values)}return true;
case "verify":samePage(msg);{const checks={};for(const key of msg.keys){const g=msg.profile.guards[key];const wanted=g?.key?msg.values[g.key]:g?.value;try{checks[key]=!!g&&read(g.selector,g.kind,wanted)}catch{checks[key]=false}}return checks}
case "submit":samePage(msg);if(chosenProfile!==msg.runId||submittedRuns.has(msg.runId))throw Error("原稿任务标识不一致或已尝试提交");{const g=msg.profile.submit;if(!g?.selector||!msg.submitLabels.includes(g.text))throw Error("缺少已录制的正式投稿按钮");const e=only(g.selector);if(val(e)!==g.text||e.disabled||e.getAttribute("aria-disabled")==="true")throw Error("投稿按钮不可用");for(const key of msg.keys){const c=msg.profile.guards[key];if(!c||!read(c.selector,c.kind,c.key?msg.values[c.key]:c.value))throw Error("提交前回读失败 "+key)}if(all('[role=dialog],[role=alertdialog],iframe[src*="qrcode"]').some(visible))throw Error("存在待处理弹窗或验证");submittedRuns.add(msg.runId);e.click();return {clicked:true}}
default:throw Error("未知操作")
}})().then(data=>respond({ok:true,data}),e=>respond({ok:false,error:String(e.message||e)}));return true});
})();
