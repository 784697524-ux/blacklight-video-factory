export const PLATFORMS={
 douyin:{name:"抖音",origin:"https://creator.douyin.com",path:"/creator-micro/content/upload",submit:["发布"],title:'input[placeholder*="作品标题"]',description:'[contenteditable=true][data-slate-editor=true]',ai:["内容由AI生成"]},
 kuaishou:{name:"快手",origin:"https://cp.kuaishou.com",path:"/article/publish/video",submit:["发布","发布作品"],title:null,description:'#work-description-edit',ai:["内容为AI生成","内容由AI生成"]},
 wechat:{name:"微信视频号",origin:"https://channels.weixin.qq.com",path:"/platform/post/create",submit:["发表","立即发表"],title:'input[placeholder*="短标题"]',description:'.input-editor',ai:["含AI生成内容","含有AI生成内容"]},
 bilibili:{name:"B站",origin:"https://member.bilibili.com",path:"/platform/upload/video/frame",submit:["立即投稿"],title:'input[placeholder*="请输入稿件标题"]',description:'.ql-editor:not(.ql-clipboard),textarea[placeholder*=简介]',ai:["含有AI生成内容","含AI生成内容"]}
};
export function platformOf(url){
 try{const u=new URL(url);return Object.keys(PLATFORMS).find(k=>PLATFORMS[k].origin===u.origin)||null}catch{return null}
}
export function editorMatches(url,platform){
 try{const u=new URL(url),p=PLATFORMS[platform];return !!p&&u.origin===p.origin&&(u.pathname===p.path||u.pathname.startsWith(p.path+"/"))}catch{return false}
}
export function normalize(s){return String(s??"").trim().replace(/\s+/g," ")}
export function validateTask(t){
 if(!t||typeof t!=="object")throw Error("缺少发布任务");
 const title=normalize(t.title),description=normalize(t.description);
 if(!title||!description)throw Error("标题、描述不能为空");
 if(!Array.isArray(t.tags)||!t.tags.length||t.tags.length>5||t.tags.some(x=>typeof x!=="string"||!x.trim()))throw Error("需要 1–5 个话题");
 const tags=t.tags.map(s=>s.replace(/^#+/,"").trim());
 if(new Set(tags).size!==tags.length)throw Error("话题重复");
 const mode=t.promotion?.mode||"none";
 if(!["none","product","location"].includes(mode))throw Error("推广模式无效");
 const id=t.promotion?.id,name=t.promotion?.name;
 if(mode==="product"&&(!/^\d{10,25}$/.test(id||"")||typeof id!=="string"||!normalize(name)))throw Error("商品 ID 必须是 10–25 位数字字符串，同时填写商品名称");
 if(mode==="location"&&!normalize(name))throw Error("请填写准确商场名称");
 if(mode==="product"&&t.promotion.location||mode==="location"&&t.promotion.id)throw Error("商品和位置不能同时挂载");
 if(typeof t.aiGenerated!=="boolean")throw Error("必须明确 AI 生成状态");
 return {...t,title,description,tags,promotion:{mode,id:mode==="product"?id:null,name:mode==="none"?null:normalize(name)}};
}
export function requiredGuards(platform,task){
 const names=["account","video","description","tags","coverV","ready"];
 if(PLATFORMS[platform].title)names.push("title");
 if(platform==="douyin"||platform==="wechat"||platform==="bilibili")names.push("coverH");
 if(platform==="bilibili")names.push("category");
 if(task.aiGenerated)names.push("ai");
 if(platform==="douyin"&&task.promotion.mode!=="none")names.push(...(task.promotion.mode==="product"?["productId","productName"]:["location"]),"promotionMode");
 return names;
}
export function valueFor(key,t,account){
 const values={account,title:t.title,description:t.description,tags:t.tags.map(x=>"#"+x).join(" "),caption:[t.description,...t.tags.map(x=>"#"+x)].join(" "),productId:t.promotion?.id,productName:t.promotion?.name,location:t.promotion?.name,promotionMode:t.promotion?.mode==="product"?"团购":"位置",category:t.category||"",ai:t.aiGenerated?"true":"false"};
 if(!(key in values))throw Error("未知变量 "+key);return values[key]
}
export function validateProfile(profile,platform,task){
 if(!profile||profile.platform!==platform||!profile.account||!profile.account.selector||!profile.account.expected)throw Error("先录制账号身份元素并填写预期账号 ID/名称");
 if(!Array.isArray(profile.steps)||!profile.guards||typeof profile.guards!=="object")throw Error("流程结构不完整");
 const allowed=["fill","click","file","assert","wait","selectExact","check"];
 for(const step of profile.steps){
  if(!allowed.includes(step.action)||typeof step.selector!=="string"||!step.selector.trim())throw Error("流程步骤不合法");
  if(step.action==="file"&&!["video","coverV","coverH"].includes(step.file))throw Error("文件类型不合法");
  if(step.action==="click"&&(!step.text||/^(发布|发布作品|发表|立即发表|投稿|立即投稿|删除|确认发布|确认投稿|确认发表)$/.test(step.text)))throw Error("准备阶段不能点击投稿/删除等外部提交按钮");
  if(step.action==="selectExact"&&!step.key)throw Error("候选必须绑定任务变量");
 }
 const guards=requiredGuards(platform,task).filter(x=>x!=="account");
 const contract={
  title:["equals","title"],description:["contains","description"],tags:["allTags","tagsArray"],
  productId:["equals","productId"],productName:["equals","productName"],location:["equals","location"],
  promotionMode:["equals","promotionMode"],category:["equals","category"],ai:["checked",null],
  video:["fileName","videoName"],coverV:["fileName","coverVName"],coverH:["fileName","coverHName"],ready:["present",null]};
 return guards.filter(k=>{const g=profile.guards[k],c=contract[k];return !g||!g.selector||!c||g.kind!==c[0]||(c[1]!==null&&g.key!==c[1])});
}
export function receiptKey(platform,account,videoHash){if(!videoHash||!account)throw Error("缺少防重键");return "receipt:"+platform+":"+encodeURIComponent(account)+":"+videoHash}
export function maySubmit(receipt){return !receipt||receipt.state==="prepared"}
export function eligibleTabs(tabs,platform){return tabs.filter(t=>editorMatches(t.url,platform)&&Number.isInteger(t.id))}
export function validateRank(snapshot,metric="商品成交金额",limit=10,expectedDate){
 if(!Number.isInteger(limit)||limit<1||limit>20)throw Error("仅支持 1–20 条");
 if(!snapshot||snapshot.loading||!snapshot.checked?.includes("昨天")||!snapshot.periods?.some(p=>{const m=p.match(/\d{4}-\d{2}-\d{2}/g);return m?.length===2&&m.every(x=>x===expectedDate)}))throw Error("榜单日期或加载状态未核实");
 return parseRankRows(snapshot,metric,limit);
}
export function parseRankRows(snapshot,metric="商品成交金额",limit=10){
 if(!Number.isInteger(limit)||limit<1||limit>20||!snapshot||snapshot.loading)throw Error("榜单数量或加载状态未核实");
 const compact=x=>normalize(x).replace(/\s/g,"").replace(/[（(](元|张)[）)]$/,"").replace(/^商品/,"");
 const header=name=>{const h=snapshot.headers.filter(h=>compact(h.text)===compact(name));if(h.length!==1)throw Error("表头不唯一 "+name);return h[0]};
 const amt=header("成交金额"),count=header("成交券数"),sort=header(metric);
 if(!sort.descending||sort.ascending)throw Error("榜单不是页面实际降序");
 const numeric=s=>{const x=String(s).replace(/[¥￥,元张\s]/g,"");if(!/^\d+(\.\d+)?$/.test(x))throw Error("指标不可解析");return Number(x)};
 const rows=[],seen=new Set();for(const row of snapshot.rows){
  const match=row.cells.filter(c=>/\bID\s*[:：]\s*\d{10,}/i.test(c.text));if(!match.length)continue;
  if(match.length!==1)throw Error("商品行多个 ID");const m=match[0].text.match(/\bID\s*[:：]\s*(\d{10,})/i),id=m[1];
  if(seen.has(id))throw Error("商品 ID 重复");seen.add(id);
  const value=h=>numeric(row.cells.find(c=>c.index===h.index)?.text);
  const amount=value(amt),n=value(count),v=value(sort);if(!Number.isInteger(n))throw Error("成交券数不是整数");
  const name=match[0].text.slice(0,m.index).trim();if(!name)throw Error("商品缺名称");
  rows.push({rank:rows.length+1,product_id:id,name,sales_amount_fen:Math.round(amount*100),coupon_count:n,metric,value:v});
  if(rows.length===limit)break;
 }
 if(rows.length!==limit||rows.some((r,i)=>i&&rows[i-1].value<r.value))throw Error("当前页不足或数值非降序，不可冒充全站排名");
 return rows;
}
export function yesterdayShanghai(now=new Date()){
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return new Date(Date.UTC(+p.year,+p.month-1,+p.day)-86400000).toISOString().slice(0,10)
}
