// One immutable local command. No workspace tab, server claims, or remote assets.
import {digest, editorURL, forPlatform, identify, limit, matches, platforms,
  requireThat as check, states, submitOnce, taskFrom} from "./publish.js";
import {identity, send, submitEditor} from "./transport.js";
import {resultPage} from "./recovery.js";

const block=512*1024;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const errorText=e=>String(e?.message||"本机发布操作中断").slice(0,320);

function plan(job,platform) {
  const override=job.overrides?.[platform]||{};
  const data={aiGenerated:job.aiGenerated,promotion:platform==="douyin"?job.promotion:null};
  for(const k of ["title","description","tags","category"])data[k]=override[k]??job[k];
  const task=forPlatform(taskFrom(data,[platform]),platform);
  if(platform==='wechat')check([...task.title].length<=16,'视频号短标题超过16字，请先修正文案，未上传');
  // The page's caption renderer also accounts for inline hashtags in the prose.
  if(platform==="kuaishou")task.tags=task.tags.slice(0,4);
  const slots=["video"];
  if(platform!=="bilibili" && job.media.coverV)slots.push("coverV");
  if(["douyin","bilibili"].includes(platform) && job.media.coverH)slots.push("coverH");
  return {platform,task,slots};
}

function validate(job,io) {
  check(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(job?.id) &&
    Number.isInteger(io.windowId) && io.windowId>=0,"本机任务或窗口编号无效");
  check(job.action==="upload" || (job.action==="publish" && job.confirm_publish===true),
    "正式发布需要本次明确的发布指令");
  const keys=job.platforms;
  check(Array.isArray(keys)&&keys.length>0&&new Set(keys).size===keys.length&&
    keys.every(k=>typeof k==="string"&&Object.hasOwn(platforms,k)),"平台重复或不支持");
  check(job.media?.video,"未提供原片");
  const media={};
  for(const [slot,file] of Object.entries(job.media)) {
    const {name,type,size,sha256}=file||{};
    const video=slot==="video";
    check((video||["coverV","coverH"].includes(slot))&&Number.isSafeInteger(size)&&size>0&&
      size<=(video?limit:10*1024**2)&&/^[a-f0-9]{64}$/.test(sha256)&&typeof name==="string"&&
      !/[\\/\x00-\x1f]/.test(name)&&(video ? /\.mp4$/i.test(name)&&type==="video/mp4" :
        /\.(jpe?g|png|webp)$/i.test(name)&&/^image\/(jpeg|png|webp)$/.test(type)),
      "本机素材信息有误，请检查原片、封面和文件指纹");
    // Never spread user input into a content-script command.
    media[slot]={name,type,size,sha256};
  }
  return {media,plans:keys.map(k=>plan(job,k))};
}

// A tab is reusable only after a confirmed submit or an explicit read-only lookup.
// Never overwrite a live draft, failed form, unresolved click or unrelated page.
async function editor(slot,windowId,row,previous) {
  const {tabs,storage:{session}}=chrome;
  const saved=(await session.get(slot))[slot];
  const target=saved && await tabs.get(saved.tab).catch(()=>null);
  const safe=target && target.windowId===windowId && !target.pinned && !target.discarded && !target.pendingUrl;
  if(previous) {
    check(safe && saved.tab===previous.tab && saved.run===row.run && saved.platform===row.platform &&
      !saved.submitted && matches(row.platform,target.url),"原稿不在专用页，已保留原记录");
    return target.id;
  }
  const route={url:editorURL(row.platform),active:true};
  const reusable=row.draft_recovery?.mode!=="fresh" && safe && saved.submitted===true && (resultPage(saved.platform,target.url) ||
    (!saved.readOnly && matches(saved.platform,target.url)));
  const page=reusable ? await tabs.update(target.id,route) : await tabs.create({...route,windowId});
  check(page?.windowId===windowId && Number.isInteger(page.id),"无法在本机绑定的窗口准备创作页");
  await session.set({[slot]:{tab:page.id,platform:row.platform,run:row.run,submitted:false}});
  return page.id;
}

async function checkTab(row,io,wait=false) {
  const deadline=Date.now()+60000;
  let error;
  do {
    const page=await chrome.tabs.get(row.tab);
    check(page.windowId===io.windowId&&!page.pinned&&!page.discarded,"创作页已移出绑定窗口或不可用");
    if(!page.pendingUrl && page.status==="complete" && matches(row.platform,page.url)) {
      if(!wait)return;
      try {await identity(row.tab,row.platform,false);return;}
      catch(e) {if(e.code!=="editor_not_ready")throw e;error=e;}
    }
    if(!wait)break;
    await pause(300);
  }while(Date.now()<deadline);
  throw error||Error("创作页未就绪，请检查该平台登录状态");
}

// Only a new explicit command can recover a Bilibili editor. Never navigate a
// stale tab, and never turn an uncertain submit or failed verification into a retry.
const usableBili=(tab,io)=>tab && tab.windowId===io.windowId && !tab.incognito &&
  !tab.pinned && !tab.discarded && !tab.pendingUrl && matches("bilibili",tab.url);

async function oldPage(id){
  try{return await chrome.tabs.get(id)}
  catch(e){
    if(/No tab with id|Invalid tab ID|Tab not found/i.test(e.message))return null;
    throw e;
  }
}

function priorInfo(old) {
  return {run:old.run,time:old.draftTime||old.time,origin:old.draftOrigin,cover_evidence:old.cover_evidence};
}

async function retainedBili(row,io,task,media) {
  const saved=await chrome.storage.local.get(null);
  const records=Object.entries(saved).filter(([key,item])=>
    key.startsWith("yxpost:run:bilibili:") && item?.local && item.platform==="bilibili" &&
    key===identify(item) && item.sha===row.sha).map(([,item])=>item).sort((a,b)=>b.time-a.time);
  check(!records.some(r=>r.submittedAt || ["intent","submitted","unknown"].includes(r.state)),
    "同一原片已经尝试提交，只能核对原回执");
  const old=records.find(r=>r.title===task.title && r.state==="blocked" && r.cover_evidence?.editor_closed &&
    r.fields?.coverH && r.fields.title && r.fields.caption && r.fields.category &&
    (r.detail==="未能确认视频上传完成，请核对原页，勿重复上传" ||
      r.detail?.startsWith("B站原片核对") || r.resumed_from));
  if(!old)return null;
  check(old.fp===row.fp && task.tags.length && Number.isInteger(old.tab),
    "B站原稿与这次的封面或发布参数不符，未修改、未重传");
  const inspect=async tab=>{
    await io.check();
    check(usableBili(tab,io)&&tab.status==="complete","B站候选页正在跳转或未就绪，保留原稿");
    await identity(tab.id,"bilibili",false);
    const result=await send({...row,tab:tab.id},"inspectBiliDraft",{
      prior:priorInfo(old),sameTab:tab.id===old.tab,media:{video:media.video},title:task.title});
    check(result?.kind!=="attempted","B站原页已尝试投稿，只能核对结果");
    check(result?.documentId && ["same","match","empty","different"].includes(result.kind),
      "B站原稿有修改或正在处理，保留原页，未重新上传");
    return result;
  };
  const attach=async(tab,probe)=>{
    await io.check();
    const current=await oldPage(tab.id);
    check(usableBili(current,io)&&current.status==="complete"&&current.url===tab.url,
      "B站原稿在核对期间已切换，保留原页");
    const activated=await chrome.tabs.update(tab.id,{active:true});
    check(usableBili(activated,io),"B站原稿已离开绑定窗口，未投稿");
    row.draft_recovery={mode:tab.id===old.tab?"original":"rebound",previous_run:old.run};
    return {...old,tab:tab.id,documentId:probe.documentId};
  };
  const tab=await oldPage(old.tab);
  check(!tab || !resultPage("bilibili",tab.url),"原稿已进入B站管理页，先核对作品，勿重复投稿");
  check(!tab?.pendingUrl,"B站原页正在跳转，保留原记录");
  let reason=!tab?"closed":tab.windowId!==io.windowId?"other_window":
    tab.pinned?"pinned":tab.discarded?"discarded":"navigated";
  if(usableBili(tab,io)){
    const probe=await inspect(tab);
    if(["same","match"].includes(probe.kind))return attach(tab,probe);
    reason=probe.kind;
  }
  // Only inspect upload pages in this bound window. Never choose by title,
  // URL, tab position or a filename alone.
  const candidates=await chrome.tabs.query({windowId:io.windowId,url:"https://member.bilibili.com/platform/upload/video/*"});
  let found;
  for(const candidate of candidates) {
    if(candidate.id===old.tab||!usableBili(candidate,io)||candidate.status!=="complete")continue;
    const probe=await inspect(candidate);
    if(probe.kind!=="match")continue;
    check(!found,"有多个符合原片的B站编辑页，未选页、未投稿");
    found={candidate,probe};
  }
  if(found)return attach(found.candidate,found.probe);
  await io.check();
  row.draft_recovery={mode:"fresh",previous_run:old.run,reason};
  return null;
}

async function retainedFile(row,io,task,media) {
  const all=await chrome.storage.local.get(null);
  const records=Object.entries(all).filter(([key,r])=>key===identify(r||{}) && r?.local &&
    r.platform===row.platform && r.sha===row.sha).map(([,r])=>r);
  check(!records.some(r=>r.submittedAt || ["intent","submitted","unknown"].includes(r.state)),
    "同一原片已尝试投稿，只能核对结果");
  const seen=new Set(),found=[];
  for(const old of records.filter(r=>r.state==="blocked" && (row.platform==='wechat' || r.title===task.title) && Number.isInteger(r.tab)).reverse()) {
    if(seen.has(old.tab))continue;
    seen.add(old.tab);
    const tab=await oldPage(old.tab);
    if(!tab || tab.windowId!==io.windowId || tab.pinned || tab.discarded || tab.pendingUrl ||
      !matches(row.platform,tab.url) || tab.status!=="complete")continue;
    await io.check();
    await identity(tab.id,row.platform,false);
    const probe=await send({...row,tab:tab.id},"inspectRetainedFile",{task,media:{video:media.video}});
    if(probe?.matched) {
      found.push({...old,verifiedEmpty:probe.empty===true});
      if(row.platform==="wechat")break;
    }
  }
  check(found.length<=1,"多个原稿保留相同原片，未接管或重传");
  if(!found.length)return null;
  const old=found[0];
  await chrome.tabs.update(old.tab,{active:true});
  return old;
}

async function prepare(row,io,media,{task,slots},previous,draft) {
  await checkTab(row,io,true);
  const binding=await send(row,"binding");
  check(draft || binding==="empty" || ["verified_empty","verified_media"].includes(row.draft_recovery?.mode) ||
    previous&&["resumable","prepared"].includes(binding),"当前页有其他稿件或已尝试发表，保留原页");
  if(draft) {
    const prior=priorInfo(draft);
    const reply=await send(row,"resumeBiliDraft",{task,media:{video:media.video,coverH:media.coverH},prior,
      expectedDocument:draft.documentId,rebound:row.draft_recovery.mode==="rebound"});
    check(reply?.verified===true,"B站原稿未核实，未重新上传");
    row.fields={...draft.fields};
    row.draftOrigin=reply.origin||draft.draftOrigin;
    row.cover_evidence=draft.cover_evidence;
    row.category=draft.category;
  } else if(binding!=="prepared") {
    const resume={direct:true,resumeSha:row.sha,ownedDraft:row.draft_recovery?.mode==="verified_file",
      ...(row.platform==='wechat'?{resumeMeta:media.video}:{})};
    await send(row,"available",resume);
    check(await send(row,"start",{expected:null,...resume})===null,"发布页未确认任务");
    try {
      for(const slot of slots) {
        const meta=media[slot];
        await send(row,"begin",{slot,...meta});
        for(let offset=0;offset<meta.size;offset+=block) {
          const chunk=await io.chunk(slot,offset);
          const length=Math.min(block,meta.size-offset);
          check(typeof chunk==="string"&&chunk.length===4*Math.ceil(length/3),"原片或封面分块不完整");
          await send(row,"chunk",{slot,offset,chunk});
        }
        // The isolated editor checks exact bytes and SHA-256 before attaching.
        await send(row,"end",{slot});
      }
      await io.check();
      await checkTab(row,io);
      const prep=await send(row,"prepare",{task,requireBlank:["fresh","verified_empty"].includes(row.draft_recovery?.mode)});
      if(row.platform==="bilibili" && Number.isFinite(prep.origin))row.draftOrigin=prep.origin;
      check(prep?.video?.size===media.video.size&&prep.account===null,"未确认本次原片");
      if(prep.location_name)row.location_name=prep.location_name;
      if(prep.category)row.category=prep.category;
      if(row.platform==="bilibili" && prep.cover_evidence)row.cover_evidence=prep.cover_evidence;
      row.fields=prep.fields;
    } finally {await send(row,"clear").catch(()=>{});}
  }
  const status=await send(row,"checkPrepared");
  check(status?.uploaded===true,"平台未确认收到原片");
  if(row.platform==="bilibili" && status.upload_evidence)row.upload_evidence=status.upload_evidence;
  return status.ready;
}

function receipt(row,task) {
  const {platform,state,submittedAt,fields,location_name,duration}=row;
  const detail=row.detail||states[state];
  const data={platform,state,detail,video_sha256:row.sha,title:task.title,description:task.description,tags:task.tags};
  if(submittedAt)data.submittedAt=submittedAt;
  if(duration)data.duration=duration;
  if(fields)data.fields=fields;
  if(location_name)data.location_name=location_name;
  if(row.category)data.category=row.category;
  if(platform==="bilibili" && row.cover_evidence)data.cover_evidence=row.cover_evidence;
  if(platform==="bilibili" && row.upload_evidence)data.upload_evidence=row.upload_evidence;
  if(platform==="bilibili" && row.draft_recovery)data.draft_recovery=row.draft_recovery;
  if(platform==="bilibili" && row.resumed_from)data.resumed_from=row.resumed_from;
  if(row.diagnostics)data.diagnostics=row.diagnostics;
  if(state==="submitted"&&platform==="bilibili") {
    const id=/^B站稿件列表已核验本次新增投稿 (BV[a-zA-Z0-9]{10})(?:，|$)/.exec(detail)?.[1];
    if(id){data.work_id=id;data.url="https://www.bilibili.com/video/"+id+"/";}
  }
  if(state==="submitted"&&platform==="wechat") {
    const id=/^视频号作品ID ((?:export\/)?[a-zA-Z0-9_-]{1,256})，/.exec(detail)?.[1];
    if(id)data.work_id=id;
  }
  return data;
}

async function execute(job,io,{media,plans}) {
  const local=chrome.storage.local,slot="localSlot:"+io.windowId;
  const results=[];
  for(const spec of plans) {
    await io.check();
    const {platform,task,slots}=spec;
    const fp=await digest(JSON.stringify([job.action,task,slots.map(s=>media[s].sha256)]));
    const row={platform,local:true,run:job.id,sha:media.video.sha256,fp,
      title:task.title,state:"loading"};
    if(Number.isFinite(job.duration)&&job.duration>0)row.duration=job.duration;
    const key=identify(row),all=()=>local.get(key);
    const previous=(await all())[key];
    check(!previous || (previous.local && previous.fp===fp && previous.run===job.id &&
      previous.platform===platform),"本机任务编号已绑定其他内容");
    const report=async value=>{
      const data=receipt(value,task);
      await io.receipt(data);
      return data;
    };
    // On reconnect, replay only the evidence. In particular an intent without
    // a final response is ambiguous even if the browser never saw the click.
    if(previous && !(previous.state==="loading" || previous.state==="prepared"&&job.action==="publish")) {
      results.push(await report(previous.state==="intent" ?
        {...previous,state:"unknown",detail:"上次已登记提交意图，需只读核对，未再次点击"}:previous));
      continue;
    }
    let last=previous,failedWrite=false;
    const save=async value=>{
      try {
        const current={...value,time:Date.now()};
        if(current.state==="intent")current.submittedAt=Math.floor(Date.now()/1000);
        await local.set({[key]:current});
        last=current;
        // This awaited write is the durable local host ACK before submitOnce clicks.
        return await report(current);
      } catch(e) {failedWrite=true;throw e;}
    };
    try {
      const draft=!previous && platform==="bilibili" && job.action==="publish" &&
        plans.length===1 ? await retainedBili(row,io,task,media) : null;
      if(draft){
        row.tab=draft.tab;
        row.resumed_from=draft.run;
        row.draftTime=draft.draftTime||draft.time;
        await chrome.storage.session.set({[slot]:{tab:row.tab,platform,run:row.run,submitted:false}});
      }else{
        check(!previous?.resumed_from,"B站原页续办已中断，未重传原片");
        if(previous?.draft_recovery?.mode==="fresh")row.draft_recovery=previous.draft_recovery;
        const retained=!previous && ["bilibili","wechat"].includes(platform) && job.action==="publish" ?
          await retainedFile(row,io,task,media) : null;
        if(retained) {
          row.tab=retained.tab;
          row.draft_recovery={mode:platform==="bilibili"?"verified_file":retained.verifiedEmpty?"verified_empty":"verified_media",previous_run:retained.run};
          await chrome.storage.session.set({[slot]:{tab:row.tab,platform,run:row.run,submitted:false}});
        }else row.tab=await editor(slot,io.windowId,row,previous);
      }
      if(!previous)await save(row);
      const ready=await prepare(row,io,media,spec,previous,draft);
      row.state="prepared";
      if(!ready&&job.action==="upload")row.detail="已上传，平台仍有必填项或正在处理";
      if(!previous||previous.state!=="prepared")await save(row);
      if(job.action==="publish") {
        await submitOnce(row,{all,save,
          precheck:async target=>{
            await io.check();
            await checkTab(target,io);
            check((await send(target,"checkSubmit"))?.ready===true,"发布前回读失败，保留原稿");
          },
          click:async target=>{
            await io.check();
            await checkTab(target,io);
            return submitEditor(target,"submit",{...task,duration:row.duration});
          }
        });
      }
    } catch(e) {
      if(failedWrite)throw e;
      if(["bilibili","wechat"].includes(platform) && !["intent","unknown","submitted"].includes(last?.state))
        row.diagnostics=await send(row,"editorDiagnostics").catch(()=>null);
      if(!["intent","unknown","submitted"].includes(last?.state))
        await save({...row,state:"blocked",detail:errorText(e)});
    }
    results.push(receipt(last,task));
    if(last.state==="submitted") {
      await chrome.storage.session.set({[slot]:{tab:row.tab,run:row.run,platform,submitted:true}});
    }
  }
  return results;
}

export async function runLocal(job,io) {
  const spec=validate(job,io);
  return navigator.locks.request("yingxu-short-video",()=>execute(job,io,spec));
}
