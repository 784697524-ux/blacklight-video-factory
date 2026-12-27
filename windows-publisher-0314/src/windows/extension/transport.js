import {armWechat} from "./wechat-continuation.js";
import {readWechat} from "./reconcile.js";
import {resultPage} from "./recovery.js";
import {platforms, matches, requireThat} from "./publish.js";

async function request(tab, message) {
  let response;
  try { response = await chrome.tabs.sendMessage(tab, message, {frameId:0}); }
  catch { throw Error("原页面已关闭、刷新或尚未加载扩展，请核对原稿和作品管理。"); }
  requireThat(response?.ok, response?.error || "原页面没有响应，请核对原记录。");
  return response.data;
}
export function send(row, op, data={}) {
  return request(row.tab, {namespace:"yingxu-publish-v2", op, platform:row.platform, runId:row.run, ...data});
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function confirmBili(row,baseline,attempt) {
  const clicked=attempt?.clicked===true;
  if(!Array.isArray(baseline?.known))return {clicked,hint:"未取得投稿前的稿件列表，结果待查，勿重投"};
  const until=Date.now()+60000;
  let hint="未取得本次新增 BV 号，勿重投";
  do {
    const page=await chrome.tabs.get(row.tab).catch(()=>null);
    if(!page)break;
    if(!page.pendingUrl && page.status==="complete"){
      if(!page.url?.startsWith("https://member.bilibili.com/")) break;
      const read=()=>send(row,"readBiliOutcome",{baseline});
      const result=await read().catch(async()=>{
        // Navigation can destroy the original message port. Reattach only
        // the reader. The original submit message must never be sent again.
        const now=await chrome.tabs.get(row.tab);
        if(now.pendingUrl || now.url!==page.url)return null;
        await chrome.scripting.executeScript({target:{tabId:row.tab,frameIds:[0]},files:["simple-content.js"]});
        return read();
      }).catch(()=>null);
      if(result?.proof && /^BV[0-9a-zA-Z]{10}$/.test(result.bvid) &&
         !baseline.known.includes(result.bvid) && result.proof.includes(result.bvid))
        return {clicked:true,proof:result.proof};
      if(result?.hint)hint=result.hint;
    }
    await delay(2500);
  }while(Date.now()<until);
  return {clicked,hint};
}

export async function submitEditor(row, op="submit", task=null) {
  const bili=row.platform==="bilibili";
  const baseline=bili ? await send(row,"biliBaseline",{
    expectedDuration:task?.duration ?? row.duration,expectedDescription:task?.description
  }) : null;
  if(bili)requireThat(baseline?.runId===row.run,"B站原稿与本次任务不符");
  const wx=row.platform==="wechat" && task?.title && task.description;
  const afterPrimary=row.platform==="wechat" ? await armWechat(row) : null;
  const attempt=await send(row,op).catch(error=>{
    if(!bili && !wx)throw error;
    return null; // the click could have destroyed the document
  });
  if(bili)return confirmBili(row,baseline,attempt);
  if(afterPrimary && attempt?.clicked)await afterPrimary().catch(()=>null);
  if(wx){
    const until=Date.now()+45000;
    let hint="视频号未取得可核验的作品编号，请勿重投";
    do{
      await delay(2000);
      const page=await chrome.tabs.get(row.tab).catch(()=>null);
      if(!page)break;
      if(page.pendingUrl || page.status!=="complete")continue;
      const data=await readWechat(row.tab,{...task,submittedAt:row.submittedAt}).catch(()=>null);
      if(data?.state==="verified")return {clicked:true,proof:data.detail};
      if(data?.detail)hint=data.detail;
      await delay(3000);
    }while(Date.now()<until);
    return {clicked:attempt?.clicked===true,hint};
  }
  if (!attempt?.clicked) return attempt;
  if (row.platform==="kuaishou" && await send(row,"readTopicError").catch(()=>false)===true)
    return {clicked:true,reason:"kuaishou_topic_limit"};
  const until=Date.now()+45000;
  do {
    const page=await chrome.tabs.get(row.tab).catch(()=>null);
    if(!page) break;
    if (row.platform!=="wechat" && !page.pendingUrl && resultPage(row.platform,page.url))
      return {clicked:true,proof:"点击后已进入平台作品管理页"};
    if (matches(row.platform,page.url)) {
      const text=await send(row,"readOutcome").catch(()=>"");
      if(typeof text==="string" && text) return {clicked:true,proof:"平台提示："+text};
    } else if (!page.pendingUrl && page.status==="complete") break;
    await new Promise(resolve=>setTimeout(resolve,400));
  } while (Date.now()<until);
  return {clicked:true,reason:"unconfirmed"};
}

export async function identity(tab, platform, readName=true) {
  const target = await chrome.tabs.get(tab);
  requireThat(matches(platform, target.url), "请在原窗口绑定" + platforms[platform][0] + "发布页。");
  try {
    await chrome.scripting.executeScript({target:{tabId:tab}, files:["kuaishou-topics.js","simple-content.js"]});
    const ping=()=>send({tab,platform},"ping");
    const first=await ping();
    requireThat(first?.documentId && first.platform===platform,"创作页握手未完成。");
    await new Promise(resolve=>setTimeout(resolve,350));
    const current=await chrome.tabs.get(tab);
    const second=await ping();
    requireThat(!current.pendingUrl && matches(platform,current.url) &&
      second?.documentId===first.documentId,"创作页仍在跳转。");
    return readName ? send({tab, platform},"identity") : null;
  } catch(error) {
    throw Object.assign(Error("创作页连接尚未稳定："+String(error.message).slice(0,120)),
      {code:"editor_not_ready"});
  }
}
