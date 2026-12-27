// Read-only creator-list probes. The caller owns tab selection and navigation.
import "./query-wxbl.js";
const lists=Object.freeze({
  douyin:"https://creator.douyin.com/creator-micro/content/manage",
  kuaishou:"https://cp.kuaishou.com/article/manage/video",
  wechat:"https://channels.weixin.qq.com/platform/post/list",
  bilibili:"https://member.bilibili.com/platform/upload-manager/article/video"
});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fail=(detail,state="error")=>({state,detail,work_id:"",url:"",published_at:0,visibility:"unknown",review:"unknown"});
function isList(page,k) {
  if(!page?.url || page.discarded || page.pendingUrl)return false;
  try{
    const u=new URL(page.url), path=u.origin+u.pathname.replace(/\/$/,"");
    return !u.username && !u.password && (path===lists[k] ||
      (k==="bilibili" && path===lists[k].replace(/\/video$/,"")));
  }catch{return false;}
}
const creatorHome=url=>/^https:\/\/member\.bilibili\.com\/platform\/home\/?(?:[?#].*)?$/.test(url||"");
function loginPage(page,k){
  try {
    const u=new URL(page.url);
    return u.origin===new URL(lists[k]).origin &&
      /^\/(?:platform\/|creator-micro\/)?(?:login|passport|signin|auth)(?:\/|$)/i.test(u.pathname);
  }catch{return false;}
}
async function limited(promise,ms){
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error("timeout")),ms);
  })]);}finally{clearTimeout(timer);}
}
function readSpec(id,doc,task){
  return {
    target:{tabId:id,documentIds:[doc]},
    func:data=>globalThis.yxReadPublication(data),
    args:[{platform:task.platform,title:task.title,description:task.description,tags:task.tags,
      submitted_at:task.submitted_at,work_id:task.work_id,duration:task.duration}]
  };
}
function resultFields(k,raw){
  const {state,review,visibility,work_id,url,published_at,detail}=raw;
  const result={state,review,visibility,work_id,url,published_at,detail};
  if(["wechat","kuaishou"].includes(k) && state==="matched" && work_id &&
     ["public","private","friends","restricted"].includes(raw.audience)){
    result.audience=raw.audience;
  }
  if(state==="matched" && work_id){
    if(k==="kuaishou" && raw.share_id)result.share_id=raw.share_id;
    if(k==="bilibili")result.read_path="stable_document";
    if(k==="wechat" && raw.post_evidence==="posted_card" && published_at>0){
      result.post_evidence="posted_card";
      if(Number.isSafeInteger(raw.view_count) && raw.view_count>=0)result.view_count=raw.view_count;
      if(raw.guest_access)result.guest_access=raw.guest_access;
    }
  }
  return result;
}
// Same allowlisted creator-list GET as the page reader, issued by the MV3
// worker. Requires the exact BV number from the original receipt. No new tab,
// no cookie API, no redirect, no user-controlled host or URL.
async function ownerList(task){
  if(task.platform!=="bilibili" || !/^BV[A-Za-z0-9]{10}$/.test(task.work_id) ||
     typeof location==="undefined" || location.protocol!=="chrome-extension:")return;
  const raw=await globalThis.yxReadPublication({platform:"bilibili",work_id:task.work_id});
  if(raw?.state==="matched" && raw.work_id===task.work_id){
    return {...resultFields("bilibili",raw),read_path:"owner_list"};
  }
  // A cross-origin worker may lack a same-site session. Only the ordinary
  // creator page can then verify whether the user is logged in.
  if(raw?.state==="not_found" || raw?.state==="ambiguous")return resultFields("bilibili",raw);
}
// Chrome can report complete for both documents of a creator-center redirect.
// The first one may even return a successful response after a reload. Check
// the active top document at both ends, and pin all reader work to that ID.
async function probeBili(tabs,id,link,task,{bound,from,active,pinned,abandon,onHome}){
  const until=Date.now()+30000;
  const remaining=()=>Math.max(1,until-Date.now());
  const switched=()=>{abandon();throw Error("owner changed");};
  const mayRedirect=/^BV[A-Za-z0-9]{10}$/.test(task.work_id);
  const listURL=url=>isList({url},"bilibili");
  const redirected=url=>mayRedirect && creatorHome(url) && (arrived || !!onHome);
  const intermediate=url=>/^https:\/\/member\.bilibili\.com\/platform\/upload-manager\/?(?:[?#].*)?$/.test(url);
  let arrived=false;
  async function sample(){
    const tab=await limited(tabs.get(id),remaining());
    if(!tab || tab.id!==id || tab.windowId!==link.windowId ||
      tab.discarded || (tab.pinned&&!pinned) || (tab.active&&!active))switched();
    const url=tab.url||"", pending=tab.pendingUrl;
    if(loginPage(tab,"bilibili") || (pending && loginPage({url:pending},"bilibili")) ||
      /^https:\/\/passport\.bilibili\.com\//.test(pending||url))throw Error("login");
    if(pending && !listURL(pending) && !intermediate(pending) && !redirected(pending))switched();
    // A just-issued tabs.update can briefly show the previous reserved URL.
    // Never inject on that page, a blank tab, or an intermediate route.
    if(!arrived && url===from)return "";
    if((!url || url==="about:blank") && (!arrived || pending))return "";
    if(intermediate(url))return "";
    if(!listURL(url) && !redirected(url))switched();
    arrived=true;
    return !pending && tab.status==="complete" ? url : "";
  }
  const script=spec=>limited(chrome.scripting.executeScript(spec),Math.min(24500,remaining()));
  async function topDocument(){
    const [frame]=await script({target:{tabId:id,frameIds:[0]},func:()=>
      window===window.top && document.readyState==="complete" &&
      location.origin==="https://member.bilibili.com" &&
      /^\/platform\/(?:upload-manager\/article(?:\/video)?|home)\/?$/.test(location.pathname)});
    return frame?.frameId===0 && frame.result===true ? frame.documentId : "";
  }
  let attempts=0;
  while(Date.now()<until && attempts<5){
    try{
      await limited(bound(),remaining());
      const route=await sample();
      await delay(Math.min(remaining(),route?450:250));
      if(!route || Date.now()>=until || await sample()!==route)continue;
      attempts++;
      const doc=await topDocument();
      if(!doc || await sample()!==route)continue;
      const [ready]=await script({target:{tabId:id,documentIds:[doc]},files:["query-wxbl.js"]});
      if(ready?.frameId!==0 || ready.documentId!==doc || await sample()!==route)continue;
      const spec=readSpec(id,doc,task);
      if(redirected(route))spec.args=[{platform:"bilibili",work_id:task.work_id,listRedirect:true}];
      const [reply]=await script(spec);
      if(reply?.frameId!==0 || reply.documentId!==doc || !reply.result || await sample()!==route)continue;
      if(await topDocument()!==doc || await sample()!==route)continue;
      if(reply.result.state==="error" && /^管理页(?:已变化|不匹配)(?:（本机核验）)?$/.test(reply.result.detail))continue;
      if(redirected(route)){
        if(reply.result.state==="matched" && reply.result.work_id!==task.work_id)
          return fail("B 站作品编号不匹配，未采信");
        onHome?.(route);
      }
      return resultFields("bilibili",reply.result);
    }catch(error){
      if(error.message==="login")return fail("请在当前 Chrome 登录 B 站创作中心","login_required");
      if(error.message==="owner changed")return fail("B 站查询页已切换，已停止读取");
      // Only a torn-down document is recoverable. Never retry a login,
      // application error, permissions denial or an interrupted connection.
      if(!/no (?:frame|document)|(?:frame|document|context).*(?:removed|unloaded|destroyed|not found|detached|does not exist)/i.test(error.message))throw error;
    }
  }
  return fail("B 站作品管理页多次跳转或加载超时，未取得稳定回执");
}
async function probe(tabs,id,link,task,guard){
  const k=task.platform;
  if(k==="bilibili")return probeBili(tabs,id,link,task,guard);
  const until=Date.now()+14000;
  do{
    const page=await tabs.get(id);
    if(page.windowId!==link.windowId || page.id!==id || page.discarded || page.pinned)break;
    if(!page.pendingUrl && page.status==="complete"){
      if(isList(page,k)){
        const files=k==="douyin" || k==="kuaishou" ?
          ["kuaishou-topics.js","query-dyks.js"] : ["query-wxbl.js"];
        const [ready]=await chrome.scripting.executeScript({target:{tabId:id,frameIds:[0]},files});
        if(!ready?.documentId || ready.frameId!==0)break;
        await guard.bound();
        const current=await tabs.get(id);
        if(current.windowId!==link.windowId || current.pinned || !isList(current,k))break;
        const [reply]=await limited(chrome.scripting.executeScript(readSpec(id,ready.documentId,task)),24500);
        if(reply?.frameId!==0 || reply.documentId!==ready.documentId || !reply.result)break;
        const after=await tabs.get(id);
        if(after.windowId!==link.windowId || after.pinned || !isList(after,k))break;
        return resultFields(k,reply.result);
      }
      if(/login|passport|signin|\/auth\b/i.test(page.url||""))
        return fail("请在当前 Chrome 登录创作者中心","login_required");
    }
    await delay(250);
  }while(Date.now()<until);
  return fail("作品管理页未就绪或已切换，未能核验本次状态");
}

export {lists, fail, isList, ownerList, probe};
