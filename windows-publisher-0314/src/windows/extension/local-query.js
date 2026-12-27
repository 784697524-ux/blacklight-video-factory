// One local read pass. No editor commands, media reads, remote queues or retries of a submit.
import {lists, fail, isList, ownerList, probe} from "./query.js";
import {matches,identify} from "./publish.js";
import {identity,send} from "./transport.js";

const eligible = new Set(["intent","unknown","submitted"]);
const idPattern = {
  douyin:/^[1-9]\d{14,20}$/,
  kuaishou:/^[a-zA-Z0-9_-]{6,64}$/,
  wechat:/^(?:[1-9]\d{5,24}|export\/[A-Za-z0-9_-]{20,256})$/,
  bilibili:/^BV[A-Za-z0-9]{10}$/
};
const validID = (k,id) => typeof id==="string" && idPattern[k].test(id) &&
  !/^(?:0+|undefined|unknown|deleted|private)$/i.test(id);

function queryTask(job,k,receipt) {
  const prior=job.results?.[k], custom=job.overrides?.[k];
  const original=receipt.work_id || "";
  const previous=prior?.state==="matched" ? prior.work_id || "" : "";
  if(receipt.platform!==k || (original && previous && original!==previous) ||
    (receipt.video_sha256 && receipt.video_sha256!==job.media?.video?.sha256))return null;
  const work_id=original || previous;
  if(work_id && !validID(k,work_id))return null;
  const read=key=>receipt[key] ?? custom?.[key] ?? job[key];
  const title=read("title")||"", description=read("description")||"";
  const tags=read("tags")||[];
  const submitted_at=receipt.submittedAt || receipt.time;
  if(typeof title!=="string" || typeof description!=="string" ||
    !Array.isArray(tags) || !tags.every(v=>typeof v==="string"))return null;
  if(!work_id && (!Number.isInteger(submitted_at) || submitted_at<1e9 || !description.trim()))return null;
  const seconds=receipt.duration || job.duration;
  return {platform:k,work_id,title,description,submitted_at,
    duration:Number.isFinite(seconds) && seconds>0 ? seconds : 0,
    tags:k==="kuaishou" ? tags.slice(0,4) : tags};
}

// Only accept the canonical work URL for the ID the reader actually saw.
// A WeChat short link is opaque. It must come from the matched row or its
// official share endpoint. An export ID is never itself a share link.
function evidence(task,result) {
  const {platform:k,work_id:expected}=task;
  if(!result || typeof result.detail!=="string")return fail("创作者中心没有返回可核实的结果");
  if(result.state!=="matched")return fail(result.detail,result.state);
  const {work_id:id,url}=result;
  if((expected && expected!==id) || (id && !validID(k,id)))return fail("作品编号与本机记录不一致，未采信","ambiguous");
  const share=k==="kuaishou" && /^\d+$/.test(id) ? result.share_id : id;
  const valid=id && ({
    douyin:url==="https://www.douyin.com/video/"+id,
    kuaishou:validID("kuaishou",share) && !/^\d+$/.test(share) && url==="https://www.kuaishou.com/short-video/"+share,
    bilibili:url==="https://www.bilibili.com/video/"+id+"/",
    wechat:/^https:\/\/(?:weixin\.qq\.com\/sph\/|channels\.weixin\.qq\.com\/finder-preview\/pages\/sph\?id=)[A-Za-z0-9_-]{4,180}$/.test(url)
  })[k];
  if(url && (!valid || result.guest_access==="identity_mismatch"))
    return {...result,url:"",detail:result.detail+"，链接与作品不符，未回传"};
  return result;
}

// Share the submitter's reserved slot. An unconfirmed click, a failed form
// and a tab a user navigated elsewhere all keep their original page. In
// these cases one temporary list-only tab is reused across the read pass.
function queryPages(job,io) {
  const {tabs,storage:{session}}=chrome, {windowId}=io;
  const key="localSlot:"+windowId;
  let temporary;
  const live=async slot=>{
    if(!Number.isInteger(slot?.tab))return null;
    return tabs.get(slot.tab).catch(()=>null);
  };
  function reusable(slot,tab) {
    if(!tab || tab.windowId!==windowId || tab.id!==slot.tab || tab.discarded ||
      tab.pinned || tab.pendingUrl || slot.submitted!==true || !Object.hasOwn(lists,slot.platform))return false;
    if(isList(tab,slot.platform))return true;
    return !slot.readOnly && slot.run===job.id && job.receipts?.[slot.platform]?.state==="submitted" &&
      matches(slot.platform,tab.url);
  }
  async function read(task) {
    const k=task.platform;
    const background=await ownerList(task);
    if(background)return background;
    await io.check();
    const slot=temporary || (await session.get(key))[key];
    const current=await live(slot);
    let tab, from;
    if(reusable(slot,current)){
      if(isList(current,k))tab=current;
      else {
        from=current.url;
        tab=await tabs.update(current.id,{url:lists[k]});
      }
    } else {
      tab=await tabs.create({url:lists[k],windowId,active:false});
    }
    if(!Number.isInteger(tab?.id) || tab.windowId!==windowId)throw Error("wrong window");
    const next={tab:tab.id,run:job.id,platform:k,readOnly:true,submitted:true};
    if(temporary || (current && current.id!==tab.id))temporary=next;
    else await session.set({[key]:next});
    return probe(tabs,tab.id,{windowId},task,{
      bound:()=>io.check(),from,active:tab.active,abandon:()=>{},onHome:()=>{}
    });
  }
  async function close() {
    if(!temporary)return;
    const current=await live(temporary);
    if(reusable(temporary,current) && !current.active)await tabs.remove(current.id).catch(()=>{});
  }
  return {read,close};
}

async function inspect(job,io) {
  const pages=queryPages(job,io);
  const results={};
  try{
    for(const k of job.platforms) {
      const receipt=job.receipts?.[k];
      if(receipt?.state==="blocked" && ["bilibili","wechat"].includes(k)) {
        // Fixed, read-only diagnostics of this job's retained editor. Never
        // create a tab, attach media, fill fields or grant a submission.
        let diagnostics=null,detail="原稿编辑页无法读取";
        try {
          const key=identify({platform:k,run:job.id});
          const row=(await chrome.storage.local.get(key))[key];
          const tab=row && await chrome.tabs.get(row.tab);
          if(!row?.local || row.state!=="blocked" || row.sha!==job.media?.video?.sha256 ||
            tab.windowId!==io.windowId || tab.pendingUrl || !matches(k,tab.url))throw Error(detail);
          await io.check();
          await identity(row.tab,k,false);
          diagnostics=await send(row,"editorDiagnostics");
          detail="已只读核对原任务编辑页，未上传、填表或提交";
        }catch(e){detail=String(e.message||detail).slice(0,240);}
        const result={state:"blocked",detail,diagnostics,checked_at:Math.floor(Date.now()/1000)};
        await io.result(k,result);results[k]=result;continue;
      }
      if(!eligible.has(receipt?.state))continue;
      await io.check();
      const task=queryTask(job,k,receipt);
      let result;
      if(!task)result=fail("原稿、提交时间或作品编号不足以核实，保留原记录","unknown");
      else {
        try {result=evidence(task,await pages.read(task));}
        catch {result=fail("作品管理页暂时无法读取，已保留原记录");}
      }
      await io.check();
      result.checked_at=Math.floor(Date.now()/1000);
      await io.result(k,result);
      results[k]=result;
    }
  }finally{await pages.close();}
  return results;
}

export async function queryLocal(job,io) {
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(job?.id) ||
    !Number.isInteger(io.windowId) || io.windowId<0 || !Array.isArray(job.platforms) ||
    !job.platforms.length || job.platforms.length!==new Set(job.platforms).size ||
    !job.platforms.every(k=>typeof k==="string" && Object.hasOwn(lists,k)))
    throw Error("本机作品核验参数无效");
  return navigator.locks.request("yingxu-short-video",()=>inspect(job,io));
}
