import {PLATFORMS,platformOf,receiptKey,normalize,yesterdayShanghai,validateRank} from './core.js';
export {PLATFORMS,platformOf,receiptKey,yesterdayShanghai};
export const dateLabels={yesterday:["昨天"],week:["近7天","最近7天","近七天","最近七天","近 7 天"]};
export function simpleTask(input){
 const t=input||{},title=String(t.title||"").trim(),description=String(t.description||"").trim();
 const tags=[...new Set((Array.isArray(t.tags)?t.tags:[]).map(x=>String(x).replace(/^[#＃]+/,"").trim()).filter(Boolean))];
 const mode=t.promotion?.mode||"none",id=String(t.promotion?.id||"").trim(),name=String(t.promotion?.name||"").trim();
 if(!["none","product","location"].includes(mode))throw Error("推广方式无效");
 if(mode!=="none"&&!/^\d{6,25}$/.test(id))throw Error("推广 ID 须为准确的数字字符串；不挂载时选择无");
 if(t.aiGenerated!==undefined&&t.aiGenerated!==true&&t.aiGenerated!==false)throw Error("声明选项无效");
 return {title,description,tags,aiGenerated:t.aiGenerated,category:String(t.category||"").trim(),promotion:{mode,id:mode==="none"?"":id,name:mode==="none"?"":name}};
}
export function chooseTabs(tabs,platform,boundId){
 const available=tabs.filter(t=>platformOf(t.url)===platform&&Number.isInteger(t.id));
 const old=available.find(t=>t.id===boundId);
 return {available,selected:old?.id??(available.length===1?available[0].id:null),ambiguous:available.length>1&&!old};
}
export function inEditor(url,key){
 try{const u=new URL(url),p=PLATFORMS[key];if(!p||u.origin!==p.origin)return false;return u.pathname===p.path||u.pathname.startsWith(p.path+"/")||(key==="douyin"&&u.pathname==="/creator-micro/content/post")}catch{return false}
}
export function caption(t){return [t.description,...t.tags.map(x=>"#"+x)].filter(Boolean).join(" ")}
export function requestedFields(t,files,key){
 const f=["video"];
 if(t.title)f.push("title");if(t.description)f.push("description");if(t.tags.length)f.push("tags");
 if(files.coverV)f.push("coverV");if(files.coverH)f.push("coverH");if(t.aiGenerated===true)f.push("ai");
 if(key==="bilibili"&&t.category)f.push("category");
 if(key==="douyin"&&t.promotion.mode!=="none")f.push("promotion");
 return f;
}
export function periodWindow(snapshot,range,now=new Date()){
 if(!dateLabels[range]||!snapshot?.checked?.some(x=>dateLabels[range].includes(normalize(x))))throw Error("日期筛选未确认");
 const yesterday=yesterdayShanghai(now),localToday=new Date(Date.parse(yesterday+"T00:00:00Z")+86400000).toISOString().slice(0,10);
 for(const raw of snapshot.periods||[]){const ds=raw.match(/\d{4}-\d{2}-\d{2}/g);if(ds?.length!==2)continue;const [start,end]=ds;
  if(range==="yesterday"&&start===yesterday&&end===yesterday)return {start,end};
  if(range==="week"&&[yesterday,localToday].includes(end)&&Date.parse(end)-Date.parse(start)===6*86400000)return {start,end};
 }
 throw Error("实际页面时间范围未与选择匹配");
}
export function readSimpleRank(snapshot,range,metric,limit,now=new Date()){
 const period=periodWindow(snapshot,range,now);
 // reuse proven rank parser without falsifying the output period.
 const rank=validateRank({...snapshot,checked:["昨天"],periods:[period.end+" 至 "+period.end]},metric,limit,period.end);
 return {period,metric,products:rank};
}
export function detailUrl(groupid,id){if(!/^\d{5,25}$/.test(groupid)||!/^\d{6,25}$/.test(id))throw Error("商品或商家 ID 无效");return "https://life.douyin.com/p/tobias/goods/detail?"+new URLSearchParams({groupid,product_id:id,industry:"tobias"});}
