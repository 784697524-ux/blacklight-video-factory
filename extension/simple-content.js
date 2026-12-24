(()=>{if(globalThis.__BLACKLIGHT_SIMPLE_05)return;globalThis.__BLACKLIGHT_SIMPLE_05=true;
const norm=s=>String(s??"").trim().replace(/\s+/g," "),all=(s,r=document)=>[...r.querySelectorAll(s)],vis=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=="hidden"&&getComputedStyle(e).display!=="none";
const leaf=(labels,root=document)=>all('button,[role=button],label,span,div,[role=option]',root).filter(e=>vis(e)&&labels.includes(norm(e.innerText))&&![...e.children].some(c=>labels.includes(norm(c.innerText))));
const uniq=(arr,msg)=>{const a=[...new Set(arr)];if(a.length!==1)throw Error(msg+"（候选 "+a.length+"）");return a[0]};
const val=e=>norm(["INPUT","TEXTAREA","SELECT"].includes(e.tagName)&&e.type!=="file"?e.value:e.innerText??e.textContent);
const enabled=e=>!e.disabled&&e.getAttribute("aria-disabled")!=="true"&&!e.closest('[disabled],[aria-disabled=true]');
const checked=e=>e.checked===true||e.getAttribute("aria-checked")==="true"||e.getAttribute("aria-selected")==="true";
const wait=async(fn,ms=25000)=>{const end=Date.now()+ms;let err;while(Date.now()<end){try{const x=await fn();if(x)return x}catch(e){err=e}await new Promise(r=>setTimeout(r,250))}throw Error(err?.message||"等待页面就绪超时")};
const identitySelectors={
 douyin:['.creator-header .nickname','[class*="header"] [class*="user-name"]'],
 kuaishou:['.header-user .user-name','.user-info .user-name'],
 wechat:['.finder-nickname','.finder-name','.account-info .account-name'],
 bilibili:['.user-info .uname','.bcc-header .user-name']};
function identity(k){const s=[...identitySelectors[k]||[],'.account-info .name','.user-info .nickname','[data-current-account]',...['header','[role=banner]','.creator-header','.header-user'].flatMap(h=>['.user-name','.user-nickname','.account-name','[data-account-name]'].map(n=>h+' '+n))].join(',');const names=[...new Set(all(s).filter(e=>vis(e)&&!e.closest('[role=dialog],[role=menu],[role=listbox],[contenteditable]')).map(e=>norm(e.innerText)).filter(t=>t&&t.length<65&&!/退出登录|切换账号|账号管理|^登录$|^个人中心$|^创作者中心$|https?:/.test(t)))];return names.length===1?names[0]:null}
const platforms={
 douyin:{origin:"https://creator.douyin.com",path:"/creator-micro/content/upload",alt:"/creator-micro/content/post",title:'input[placeholder*="作品标题"]',desc:'[contenteditable=true][data-slate-editor=true]',submit:["发布"],ai:["内容由AI生成"],declare:["添加自主声明","自主声明","作品声明"]},
 kuaishou:{origin:"https://cp.kuaishou.com",path:"/article/publish/video",title:null,desc:"#work-description-edit",submit:["发布","发布作品"],ai:["内容为AI生成","内容由AI生成"],declare:["作者声明"]},
 wechat:{origin:"https://channels.weixin.qq.com",path:"/platform/post/create",title:'input[placeholder*="短标题"]',desc:'.input-editor',submit:["发表","立即发表"],ai:["含AI生成内容","含有AI生成内容"],declare:["视频标注"]},
 bilibili:{origin:"https://member.bilibili.com",path:"/platform/upload/video/frame",title:'input[placeholder*="请输入稿件标题"]',desc:'.ql-editor:not(.ql-clipboard),textarea[placeholder*=简介]',submit:["立即投稿"],ai:["含有AI生成内容","含AI生成内容"],declare:["创作声明"]}};
let run=null;const buffers=new Map(),files=new Map();
function page(k,editor=true){const p=platforms[k];if(!p||location.origin!==p.origin)throw Error("已经离开选定平台");if(editor&&!(location.pathname===p.path||location.pathname.startsWith(p.path+"/")||location.pathname===p.alt))throw Error("当前不是该平台发布编辑页");return p}
function bind(m){const p=page(m.platform);if(!run||run.id!==m.runId||run.platform!==m.platform)throw Error("发布任务与原标签不一致");const current=identity(m.platform);if(run.account&&current&&run.account!==current)throw Error("账号在执行过程中改变");if(!run.account&&current)run.account=current;return p}
function fileInput(slot,root=document){const a=all("input[type=file]",root).filter(e=>!e.disabled);const re=slot==="video"?/video|\.mp4|\.mov|\.webm/i:/image|\.jpg|\.png|\.jpeg/i;const matches=a.filter(e=>re.test(e.accept||""));return uniq(matches,"找不到唯一 "+(slot==="video"?"视频":"封面")+" 上传入口")}
function sendFile(slot,input){const f=files.get(slot);if(!f)throw Error("所选文件未传输完整");if(input.files?.length)throw Error("原稿文件控件已有内容，请先核对，不重复上传");const dt=new DataTransfer();dt.items.add(f);input.files=dt.files;input.dispatchEvent(new Event("input",{bubbles:true}));input.dispatchEvent(new Event("change",{bubbles:true}));if(input.files?.length&&input.files[0].size!==f.size)throw Error("文件回读失败");files.delete(slot);return {name:f.name,size:f.size}}
function textField(selector,optional=false){if(!selector)return null;const a=all(selector).filter(e=>vis(e)&&enabled(e));if(a.length===1)return a[0];if(optional&&a.length===0)return null;throw Error("字段控件不唯一或未加载")}
function fill(el,v){if(!el)throw Error("控件不存在");if(["INPUT","TEXTAREA"].includes(el.tagName)){const proto=el.tagName==="INPUT"?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(el,v);el.dispatchEvent(new InputEvent("input",{bubbles:true,data:v,inputType:"insertText"}));el.dispatchEvent(new Event("change",{bubbles:true}))}else if(el.isContentEditable){el.focus();const sel=window.getSelection(),r=document.createRange();r.selectNodeContents(el);sel.removeAllRanges();sel.addRange(r);if(!document.execCommand("insertText",false,v)){el.replaceChildren(document.createTextNode(v));el.dispatchEvent(new InputEvent("input",{bubbles:true,data:v,inputType:"insertText"}))}}else throw Error("不是可写控件");if(val(el)!==norm(v))throw Error("字段回读失败")}
function submitButton(p){return uniq(all('button,[role=button]').filter(e=>vis(e)&&p.submit.includes(norm(e.innerText))),"未找到唯一正式发布按钮")}
function busy(){return all('[role=progressbar],[aria-busy=true],.semi-spin-spinning,.semi-upload-file-status-uploading').some(e=>vis(e)&&((e.getAttribute("aria-valuenow")!==null&&e.getAttribute("aria-valuemax")!==null)?+e.getAttribute("aria-valuenow")<+e.getAttribute("aria-valuemax"):true))}
function dialog(){return all('[role=dialog],[role=alertdialog],iframe[src*="qrcode"],.weui-desktop-dialog').filter(vis)}
function errors(){return all('[role=alert],.semi-form-field-error-message,.ant-form-item-explain-error,.weui-desktop-form__tips_warn,.bcc-form-item-error').filter(vis).map(e=>norm(e.innerText)).filter(t=>t&&/必填|不能为空|请输入|不符合|失败|违规|验证码|安全验证/.test(t))}
function checkAI(p){let els=leaf(p.ai);if(!els.length){const entry=leaf(p.declare);if(entry.length===1)entry[0].click();return null}const item=uniq(els,"AI声明选项不唯一");const parent=item.closest('label,[role=checkbox],[role=radio]')||item.parentElement;const controls=all('input[type=checkbox],input[type=radio],[role=checkbox],[role=radio],[role=switch]',parent);const c=parent.matches?.('[role=checkbox],[role=radio]')?parent:controls.length===1?controls[0]:null;if(!c)throw Error("不能回读AI声明状态，请在原页确认");if(!checked(c))item.click();return checked(c)}
async function applyCover(slot){let direct=all("input[type=file]").filter(e=>!e.disabled&&/image|\.jpg|\.png/i.test(e.accept||""));
 if(direct.length===1&&files.has(slot)){const d=sendFile(slot,direct[0]);return d}
 // Exact Douyin cover entry; never click an ambiguous editor or arbitrary image input.
 const word=slot==="coverV"?"竖封面":"横封面",controls=all('[class*=coverControl]').filter(x=>vis(x)&&norm(x.innerText).includes(word));
 if(controls.length!==1)throw Error(word+"入口未唯一识别，请在原页手选封面（未发布）");controls[0].click();
 const modal=await wait(()=>{const ds=dialog().filter(x=>norm(x.innerText).includes(word));return ds.length===1&&ds[0]},10000);
 const d=sendFile(slot,fileInput(slot,modal));await wait(()=>!busy()&&all('canvas,img',modal).some(x=>vis(x)&&((x.tagName==="IMG"&&x.complete&&x.naturalWidth>100)||(x.tagName==="CANVAS"&&x.width>100))),20000);
 const done=uniq(leaf(["完成","确定"],modal),"封面确认按钮不唯一");done.click();await wait(()=>!vis(modal),10000);return d
}
function candidateById(id,mode){const attrs=mode==="product"?["data-product-id","data-id"]:["data-poi-id","data-id"];const nodes=all(attrs.map(a=>"["+a+"]").join(",")).filter(e=>vis(e)&&attrs.some(a=>e.getAttribute(a)===id));const textNodes=leaf([id]);return [...new Set([...nodes,...textNodes])].filter(e=>!e.closest('[contenteditable],input,textarea'))}
async function promotion(t){const {mode,id,name}=t.promotion;if(mode==="none")return true;const keyword=mode==="product"?"团购":"位置";const exact=leaf(["添加标签"]);if(exact.length!==1)throw Error("未找到唯一添加标签区");
 let row=exact[0];for(let n=0;n<4&&!row.querySelector(".semi-select");n++)row=row.parentElement;if(!row)throw Error("推广模式未识别");
 const dropdown=uniq(all(".semi-select",row).filter(vis),"推广模式控件不唯一");if(!norm(dropdown.innerText).includes(keyword)){dropdown.click();const option=await wait(()=>{const a=all('.semi-select-option,[role=option]').filter(e=>vis(e)&&norm(e.innerText)===keyword);return a.length===1&&a[0]},7000);option.click()}
 const entry=leaf(mode==="product"?["请选择团购商品"]:["输入地理位置"]);if(entry.length===1)entry[0].click();
 if(mode==="location"){const domestic=leaf(["国内"]);if(domestic.length===1)domestic[0].click()}
 const qs=await wait(()=>{const a=all("input").filter(e=>vis(e)&&enabled(e)&&/搜索商品|商品名称|商品ID|商品 ID|位置名称|输入相关位置|输入城市\+位置名称搜索|输入地理位置|搜索位置/i.test(e.placeholder||""));return a.length===1&&a[0]},7000);
 fill(qs,id);const item=await wait(()=>{const a=candidateById(id,mode);if(a.length!==1)return false;if(name&&!norm(a[0].innerText).includes(norm(name)))throw Error("候选商品/位置名称不匹配");return a[0]},12000);
 item.click();
 // Require positive readback from selected area; no first-result/name-only fallback.
 const verify=()=>{const candidates=candidateById(id,mode).filter(e=>!e.closest('[role=listbox],.semi-select-option'));return candidates.length===1&&norm(row.innerText).includes(keyword)&&(row.contains(candidates[0])||candidates[0].closest('[class*=selected],[class*=Selected]'))};
 await wait(verify,7000);run.promotionVerify=verify;return true
}
async function prepare(m){const p=bind(m),t=m.task;run.task=t;
 if(run.started)throw Error("本任务已经上传过，先核对原稿");run.started=true;
 const priorTitle=textField(p.title,true),priorDesc=textField(p.desc,true);if((priorTitle&&val(priorTitle))||(priorDesc&&val(priorDesc)))throw Error("当前编辑页存在文案，保护原稿，不覆盖");
 run.video=sendFile("video",await wait(()=>fileInput("video"),15000));
 await wait(()=>{page(m.platform);const btns=all('button,[role=button]').filter(e=>vis(e)&&p.submit.includes(norm(e.innerText)));return btns.length===1&&(textField(p.desc,true)||textField(p.title,true)||all('video').some(vis))},120000);
 if(t.title&&p.title){const e=await wait(()=>textField(p.title,true));fill(e,t.title);run.titleEl=p.title}
 const caption=[!p.title?t.title:"",t.description,...t.tags.map(x=>"#"+x)].filter(Boolean).join(" ");
 if(caption){const e=await wait(()=>textField(p.desc,true));fill(e,caption);run.caption=caption}
 if(m.platform==="bilibili"&&t.category){const hits=leaf([t.category]);if(hits.length!==1)throw Error("B站分区不唯一，请在原页核对");hits[0].click();run.category=t.category}
 if(files.has("coverV"))run.coverV=await applyCover("coverV");if(files.has("coverH"))run.coverH=await applyCover("coverH");
 if(t.aiGenerated===true){await wait(()=>checkAI(p),15000);run.ai=true}
 if(m.platform==="douyin"&&t.promotion.mode!=="none"){await promotion(t);run.promotion=true}
 const ready=await wait(()=>{const b=submitButton(p);if(errors().length)throw Error(errors().join("；"));return !busy()&&!dialog().length&&b},120000);
 run.prepared=true;return {video:run.video,account:run.account,fields:{title:!!run.titleEl,caption:!!run.caption,ai:!!run.ai,coverV:!!run.coverV,coverH:!!run.coverH,promotion:!!run.promotion},ready:enabled(ready)};
}
function finalSubmit(m,doClick=true){const p=bind(m);if(run.submitted||!run.prepared)throw Error("原稿未准备好或已尝试提交");if(run.account&&identity(m.platform)!==run.account)throw Error("提交前账号未能复核");
 if(run.titleEl&&val(textField(run.titleEl))!==norm(run.task.title))throw Error("标题有变化");
 if(run.caption&&val(textField(p.desc))!==norm(run.caption))throw Error("内容或话题有变化");
 if(run.ai){const items=leaf(p.ai);if(!items.length)throw Error("AI声明待复核");const el=items[0].closest('label,[role=checkbox],[role=radio]')||items[0].parentElement;const cc=el.matches?.('[role=checkbox],[role=radio]')?el:el.querySelector('input[type=checkbox],input[type=radio],[role=checkbox],[role=radio]');if(!cc||!checked(cc))throw Error("AI声明未勾选")}
 if(run.promotion&&!run.promotionVerify?.())throw Error("推广 ID 无法复核，未提交");
 const es=errors();if(es.length)throw Error(es.join("；"));if(busy()||dialog().length)throw Error("上传未完成或有平台确认弹窗");
 const b=submitButton(p);if(!enabled(b))throw Error("平台发布按钮仍不可用，请补充页面实际必填项");if(!doClick)return {ready:true};run.submitted=true;b.click();return {clicked:true}
}
function rankHeader(metric){const key=norm(metric).replace(/^商品/,"");return uniq(all('th[aria-colindex]').filter(e=>vis(e)&&norm(e.innerText).replace(/^商品/,"").replace(/[（(](元|张)[）)]$/,"")===key),"榜单表头不唯一")}
async function rankSelect(m){if(location.origin!=="https://www.life-data.cn"||location.pathname!=="/product/my/chain/list")throw Error("不是生意经商品榜单");const a=all(".byted-radio-tag").filter(e=>vis(e)&&m.labels.includes(norm(e.innerText)));const tag=uniq(a,"未找到唯一日期选项");if(!tag.classList.contains("byted-radio-tag-checked"))tag.click();await wait(()=>all(".byted-radio-tag-checked").some(e=>vis(e)&&m.labels.includes(norm(e.innerText)))&&!all(".byted-loading-mask-show").some(vis),25000);
 let h=rankHeader(m.metric);for(let i=0;i<2&&!h.querySelector(".byted-TableQueryTrigger-Down_active");i++){const b=uniq(all("button",h).filter(vis),"指标排序按钮");const before=!!h.querySelector(".byted-TableQueryTrigger-Up_active");b.click();await wait(()=>{const n=rankHeader(m.metric);return !all(".byted-loading-mask-show").some(vis)&&(!!n.querySelector(".byted-TableQueryTrigger-Down_active")||!!n.querySelector(".byted-TableQueryTrigger-Up_active")!==before)},25000);h=rankHeader(m.metric)}if(!h.querySelector(".byted-TableQueryTrigger-Down_active"))throw Error("榜单未确认降序");return true}
function detailImages(){const root=document.querySelector("main.life-core-layout-content");if(!root)throw Error("详情未加载");const labels=all("label",root).filter(e=>/商品头图|商品主图|商品图片|头图|主图/.test(norm(e.innerText)));const urls=[];for(const e of labels){let p=e.parentElement;for(let i=0;p&&p!==root&&i<4;i++,p=p.parentElement){const imgs=all("img",p).filter(x=>x.complete&&(x.currentSrc||x.src)?.startsWith("https://"));if(imgs.length){urls.push(...imgs.map(x=>x.currentSrc||x.src));break}}}return [...new Set(urls)]}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{if(sender.id!==chrome.runtime.id||m?.namespace!=="blacklight-simple")return;
 (async()=>{switch(m.op){
 case "identity":page(m.platform,false);return identity(m.platform);
 case "start":page(m.platform);if(run)throw Error("当前标签已有任务，核对原稿后再打开新的空白发布页");{const current=identity(m.platform);if(m.expected&&current!==m.expected)throw Error("账号不匹配");if(!current&&!m.confirmAccount)throw Error("当前账号无法识别，请先人工核对所在账号");run={id:m.runId,platform:m.platform,account:current,submitted:false};return current}
 case "begin":bind(m);if(!["video","coverV","coverH"].includes(m.slot)||!Number.isSafeInteger(m.size)||m.size<1||m.size>1024**3)throw Error("文件超出 1GB 上限");buffers.set(m.slot,{parts:[],length:0,size:m.size,name:m.name,type:m.type});return true;
 case "chunk":bind(m);{const b=buffers.get(m.slot);if(!b)throw Error("文件未初始化");const a=Uint8Array.from(atob(m.chunk),c=>c.charCodeAt(0));b.parts.push(a);b.length+=a.length;if(b.length>b.size)throw Error("文件长度异常");return true}
 case "end":bind(m);{const b=buffers.get(m.slot);if(!b||b.length!==b.size)throw Error("文件传输不完整");files.set(m.slot,new File(b.parts,b.name,{type:b.type}));buffers.delete(m.slot);return true}
 case "prepare":return await prepare(m);
 case "checkSubmit":return finalSubmit(m,false);
 case "submit":return finalSubmit(m);
 case "clear":files.clear();buffers.clear();return true;
 case "rankSelect":return await rankSelect(m);
 case "detailImages":if(location.origin!=="https://life.douyin.com")throw Error("不是来客详情");return detailImages();
 default:throw Error("未知操作")
 }})().then(data=>respond({ok:true,data}),e=>respond({ok:false,error:String(e.message||e)}));return true});
})();
