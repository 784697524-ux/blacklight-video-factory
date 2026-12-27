// Installed only in the isolated top frame of a creator's work-management tab.
// Fixed same-origin work lists only. No editor or submission verbs.
(() => {
  "use strict";
  const sites = {
    douyin: ["https://creator.douyin.com", "/creator-micro/content/manage", /^[1-9]\d{14,20}$/, "https://www.douyin.com/video/"],
    kuaishou: ["https://cp.kuaishou.com", "/article/manage/video", /^[a-zA-Z0-9_-]{6,64}$/, "https://www.kuaishou.com/short-video/"]
  };
  const clean = v => typeof v === "string" ? v.normalize("NFKC").replace(/[\s\u200b-\u200d\ufeff]/gu,"") : "";
  const seconds = n => /^\d{10}(?:\d{3})?$/.test(String(n)) ? Math.floor(+n / (String(n).length === 13 ? 1000 : 1)) : 0;
  const yes = v => [true,1,"1"].includes(v);
  const no = v => [false,0,"0"].includes(v);
  const empty = (state, detail) => ({state, detail, work_id:"",url:"",published_at:0,review:"unknown",visibility:"unknown"});
  const pause = ms => new Promise(done=>setTimeout(done,ms));
  function context(task) {
    const site = sites[task?.platform];
    if (!Array.isArray(site)) return null;
    const allowed = () => window===window.top && location.origin===site[0] && location.pathname.replace(/\/$/,"")===site[1];
    const id = n => (typeof n==="string" || Number.isSafeInteger(n)) && site[2].test(String(n)) &&
      !/^(?:0+|undefined|unknown|deleted|private)$/i.test(n) ? String(n) : "";
    const dy = task.platform==="douyin", title=clean(task.title), body=clean(task.description);
    const at=seconds(task.submitted_at), duration=Number(task.duration);
    const target=id(task.work_id);
    if (!allowed() || (task.work_id && !target) || (!target && (!body || !at || body===title))) return null;
    const tags=Array.isArray(task.tags) ? task.tags.filter(t=>typeof t==="string").map(t=>t.replace(/^#+/,"")) : [];
    const suffix=tags.slice(0,dy?tags.length:4).map(t=>"#"+clean(t)).join("");
    const captions=new Set([body,body+suffix,title+body,title+body+suffix].filter(Boolean));
    if (!dy && globalThis.yingxuKuaishouTopics) {
      const raw=[task.title,task.description].filter(Boolean);
      captions.add(clean(globalThis.yingxuKuaishouTopics.caption(raw,tags)));
    }
    function matchesContent(row) {
      if(!body || body===title || !at)return false;
      if(!row.time || row.time<at-120 || row.time>at+600)return false;
      if(duration>0 && row.length>0 && Math.abs(row.length-duration)>1.5)return false;
      if(row.title && title && clean(row.title)!==title)return false;
      return row.captions.some(s=>captions.has(clean(s)) && clean(s)!==title);
    }
    const match=row=>target ? row.id===target : matchesContent(row);
    return {dy,target,lowerBound:at-120,allowed,id,match,matchesContent,captions,prefix:site[3]};
  }

  // These flags are independent. A permission setting alone says nothing
  // about review. A still-reviewing post must never be marked publicly visible.
  function evidence(raw,dy,management=false) {
    const s=raw.status && typeof raw.status==="object" ? raw.status : raw;
    const labels=[raw.status,raw.statusText,raw.statusDesc,raw.status_text,raw.auditStatusText,
      raw.reviewStatusText,raw.review_status_text,raw.status_desc,s.status_desc,s.review_status_text,
      s.visibility,raw.visibility,raw.visibilityText,raw.privacyText,raw.permissionText,
      raw.publishStatusText,raw.auditStatusDesc,raw.publishStatusDesc,raw.photoStatusText,
      raw.visibleScopeDesc,raw.visibilityDesc,raw.permissionDesc,raw.privacyDesc,raw.reviewStatusDesc,
      ...(Array.isArray(raw.photoStatusTags)?raw.photoStatusTags.flatMap(t=>[t?.tagText,t?.text]):[])].map(clean);
    // Creator Center articleManage.f297ace2: publishStatusText and
    // photoStatusText belong specifically to /video/pc/photo/list.
    if(management){
      const state=raw.publishStatus;
      if(state===4)labels.push("已发布");
      else if(state===5)labels.push("已删除");
      else if([3,6,9,11,15].includes(state))labels.push("审核未通过");
      else if([2,8,10].includes(state)||(state===1&&raw.publishType===1))labels.push("审核中");
      else if(state===1&&raw.publishType===2)labels.push("待发布");
      labels.push(clean(raw.judgementTitle));
    }
    if(!dy){
      // Only explicit labels for the current selection. Never read the option list.
      for(const x of [raw.visibility,raw.visibleScope,raw.privacy,raw.permission]){
        labels.push(...[x,x?.currentText,x?.selectedText,x?.current?.label].map(clean));
      }
      for(const label of labels.slice()){
        const m=label.match(/^(?:当前)?(?:作品)?(?:可见范围|谁可以看|谁能看|观看权限|权限设置|作品权限|权限|隐私设置):(.{1,18})$/);
        if(m)labels.push(m[1]);
      }
    }
    const any=pattern=>labels.some(t=>pattern.test(t));
    let review="unknown",visibility="unknown";
    if(yes(s.is_delete)||yes(raw.deleted)||any(/^(?:已删除|已下架|已移除|deleted|removed)$/i))review="removed";
    else if(yes(s.is_prohibited)||any(/^(?:未通过|不通过|审核不通过|审核未通过|审核失败|已拒绝|发布失败|禁止发布|rejected|prohibited)$/i))review="rejected";
    else if(yes(s.in_reviewing)||yes(raw.inReviewing)||any(/^(?:审核中|审核进行中|待审核|已提交审核|机审中|复审中|reviewing|pending)$/i))review="pending";
    else if(any(/^(?:处理中|转码中|发布中|processing)$/i))review="processing";
    else if(seconds(raw.public_time)>Date.now()/1000||any(/^(?:定时发布|待发布|预约发布|scheduled)$/i))review="scheduled";
    else if(any(/^(?:已发布|已发表|审核通过|已通过审核|已过审|approved|published)$/i) ||
      (dy && yes(s.reviewed) && no(s.in_reviewing) && no(s.is_prohibited) && no(s.is_delete)))review="approved";
    // Creator Center cp.d20b4659.js module 33018 gP: PUBLIC=0, PRIVATE=1,
    // FRIEND=3, PARTIALLY_VISIBLE=7, PARTIALLY_INVISIBLE=8. articleManage
    // f297ace2 confirms 1/3 on videoInfo.photoStatus. Do not reuse the
    // upload form's VISIBLE_LIST or the collection item's ONLINE enum.
    // Zero is only corroborating evidence; require the exact author card.
    const ks=dy ? null : raw.photoStatus;
    if(ks===1||any(/^(?:仅自己|仅自己可见|自己可见|仅本人可见|私密|私密作品|private)$/i)||yes(s.is_private)||yes(raw.isPrivate))visibility="private";
    else if(ks===3||any(/^(?:好友可见|仅好友可见|朋友可见|互关可见|friends)$/i))visibility="friends";
    else if(ks===7||ks===8||any(/^(?:部分人可见|部分人不可见|仅粉丝可见|粉丝可见|部分可见|限制可见|仅关注者可见|restricted)$/i) ||
      yes(s.self_see) || (dy && s.private_status!=null && !no(s.private_status)))visibility="restricted";
    else if(any(/^(?:公开|已公开|公开可见|所有人可见|所有人可看|所有人|公开作品|公开\(所有人可见\)|public)$/i) || yes(raw.isPublic) || yes(raw.is_public) ||
      (dy && no(s.is_private) && no(s.private_status) && (no(s.self_see)||s.self_see==null)))visibility="public";
    if(!dy && visibility==="public" && ks!=null && ks!==0)visibility="unknown";
    return {review,visibility};
  }
  function join(row,other) {
    if (other.shareConflict || (row.shareId && other.shareId && row.shareId!==other.shareId))row.shareConflict=true;
    row.shareId ||= other.shareId;
    const rank=["unknown","approved","scheduled","processing","pending","rejected","removed"];
    if(rank.indexOf(other.review)>rank.indexOf(row.review))row.review=other.review;
    const levels=["unknown","public","restricted","friends","private"];
    if(levels.indexOf(other.visibility)>levels.indexOf(row.visibility))row.visibility=other.visibility;
  }
  const lossless=(k,v,src)=>typeof v==="number" && !Number.isSafeInteger(v) && /^\d+$/.test(src?.source) ? src.source : v;
  async function list(ctx,signal,filter=0,known=[]) {
    const rows=[],seen=new Set();
    let cursor="";
    for(let n=0;n<12;n++) {
      if(!ctx.allowed())throw Error("route");
      let url,init={credentials:"same-origin",cache:"no-store",redirect:"error",signal};
      if(ctx.dy){
        url="/janus/douyin/creator/pc/work_list?page_size=30&status="+filter+(cursor?"&max_cursor="+cursor:"");
        init.method="GET";
      } else {
        // Read-only lists used by the creator dashboard and /article/manage/video.
        url=filter?"/rest/cp/works/v2/video/pc/photo/list":"/rest/cp/works/v2/video/pc/home/photo/list";
        const endTime=Date.UTC(2030,0,1);
        const body=filter?{queryType:"0",cursor:endTime,startTime:new Date().setHours(0,0,0,0)-364*86400000,
          endTime,limit:30,timeRangeType:5,keyword:""}:{limit:30};
        init={...init,method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
      }
      const res=await fetch(url,init);
      if(res.status===401)throw Error("login");
      if(!res.ok)throw Error("http");
      const doc=JSON.parse(await res.text(),lossless),d=doc?.data || doc;
      if([doc?.status_code,d?.status_code].some(x=>x!=null && !no(x)) || (!ctx.dy && doc?.result!=null && !yes(doc.result))) {
        if(/登录|login/i.test(String(doc?.message||doc?.status_msg||"")))throw Error("login");
        throw Error("list");
      }
      const batch=ctx.dy ? d?.aweme_list??d?.work_list??doc?.aweme_list??doc?.work_list : d?.list??d?.photoList??d?.works??d?.workList??d?.worksList??doc?.list;
      if(!Array.isArray(batch))throw Error("list");
      const first=rows.length;
      for(const item of batch) {
        if(!item||typeof item!=="object")continue;
        const v=ctx.dy?item:{...item,...item.photoInfo,...item.photo};
        const links=[v.shareUrl,v.photoUrl,v.shareInfo?.url,v.shareInfo?.shareUrl];
        const shareIds=ctx.dy ? [] : [...new Set(links.filter(url=>typeof url==="string" &&
          /^https:\/\/(?:www\.|video\.)?kuaishou\.com\/short-video\/[A-Za-z0-9_-]{6,64}\/?(?:[?#].*)?$/.test(url))
          .map(u=>linkID(u,ctx)).filter(id=>id && !/^\d+$/.test(id)))];
        const id=ctx.id(ctx.dy?v.aweme_id??v.item_id:v.workId??v.photoId??v.photoIdStr??v.photo_id) ||
          (shareIds.length>1 ? "" : links.map(u=>linkID(u,ctx)).find(Boolean))||"";
        // Numeric internal photo IDs are never converted. A public identifier
        // can only supplement them from this exact API row's share URL.
        const numeric=!ctx.dy && /^\d+$/.test(id);
        const shareId=numeric && shareIds.length===1 ? shareIds[0] : "";
        const shareConflict=shareIds.length>1 || (!!id && !numeric && shareIds.some(v=>v!==id));
        const time=ctx.dy?seconds(v.create_time)||seconds(v.public_time):seconds(v.publishTime)||seconds(v.createTime)||seconds(v.uploadTime)||seconds(v.timestamp);
        const len=Number(v.duration??v.video?.duration);
        const row={id,time,shareId,shareConflict,title:ctx.dy?v.item_title:"",length:len>=1000?len/1000:len,
          captions:ctx.dy?[v.caption,v.desc]:[v.title,v.caption,v.description,v.photoCaption,v.photoTitle,v.content],
          ...evidence(v,ctx.dy,!ctx.dy && filter===1)};
        if(!ctx.dy && !filter && id && id===ctx.id(v.workId)){
          row.scoped=[0,1,3,7,8].includes(v.photoStatus);
          const restrictions=[v.judgementTitle,v.statusText,v.permissionText,v.privacyText,v.visibilityText,
            ...(Array.isArray(v.photoStatusTags)?v.photoStatusTags.flatMap(t=>[t?.tagText,t?.text]):[])];
          row.publicCandidate=v.photoStatus===0 && v.publishStatus===4 && ctx.matchesContent(row) &&
            !no(v.isPublic) && !no(v.isVisible) && !yes(v.isHidden) && !yes(v.isRestricted) &&
            !restrictions.some(t=>/违规|限制|私密|仅自己|仅好友|互关|部分|不可见|未公开|隐藏|下架|屏蔽|审核中|未通过/.test(clean(t)));
        }
        if(ctx.match(row)||(!ctx.dy && filter && id && known.some(r=>r.id===id)))rows.push(row);
      }
      if(filter || !ctx.dy || ctx.target && rows.length || rows.length>first && new Set(rows.map(r=>r.id)).size>1)break;
      const more=d.has_more??doc.has_more;
      if(!yes(more))break;
      const end=seconds(batch.at(-1)?.create_time);
      if(!ctx.target && end && end<ctx.lowerBound && batch.every(v=>seconds(v?.create_time)<ctx.lowerBound))break;
      const next=d.max_cursor??doc.max_cursor;
      if(!/^\d{1,24}$/.test(String(next))||typeof next==="number"&&!Number.isSafeInteger(next)||seen.has(String(next))||n===11)
        throw Error("pagination");
      cursor=String(next);seen.add(cursor);
    }
    return rows;
  }

  // Match a single visible card, not the document's global filter tabs.
  // Creator dates without offsets are in Beijing time.
  function dates(text) {
    const found=new Set();
    for (const m of text.matchAll(/\b(20\d\d)[年./-](\d\d?)[月./-](\d\d?)日?\s+(\d\d?):(\d\d)(?::(\d\d))?\b/g)) {
      const [,y,month,day,hour,minute,second]=m;
      const t=Date.UTC(+y,+month-1,+day,+hour,+minute,+(second||0))/1000-28800;
      if(seconds(t))found.add(t);
    }
    return [...found];
  }
  function linkID(raw,ctx) {
    if(typeof raw!=="string" || !raw || raw.length>2048)return "";
    try {
      const url=new URL(raw,location.href);
      if(url.protocol!=="https:" || url.username || url.password || url.port)return "";
      const host=ctx.dy?/^(?:www\.)?douyin\.com$/:/^(?:www\.|video\.)?kuaishou\.com$/;
      if(host.test(url.hostname)){
        const path=ctx.dy?/^\/video\/([^/]+)\/?$/:/^\/short-video\/([^/]+)\/?$/;
        return ctx.id(path.exec(url.pathname)?.[1]);
      }
      if(url.origin!==location.origin)return "";
      if(!ctx.dy && url.pathname==="/article/comment")return ctx.id(url.searchParams.get("photoId"));
      if(!ctx.dy)return ctx.id(/^\/statistics\/article\/detail\/([^/]+)\/?$/.exec(url.pathname)?.[1]);
      if(url.pathname.startsWith("/creator-micro/"))return ctx.id(url.searchParams.get("aweme_id"));
    }catch{}
    return "";
  }
  const fields=["data-photo-id","data-aweme-id","data-work-id","data-photoid","data-awemeid","data-item-id","data-clipboard-text","data-share-url","data-url","href"];
  const marker=fields.map(a=>"["+a+"]").join(",");
  function cardIDs(node,ctx) {
    const ids=new Set();
    for(const el of [node,...node.querySelectorAll(marker)]){
      for(const field of fields){
        const raw=el.getAttribute(field);
        if(!raw)continue;
        const key=field.endsWith("id")?ctx.id(raw):linkID(raw,ctx);
        if(key)ids.add(key);
      }
    }
    return [...ids];
  }
  function scopeLabels(node,texts) {
    const labels=[];
    // Read state from this card only. Commands such as “设为公开” and
    // unselected options in a privacy menu are never current-state evidence.
    const scope='[class*="privacy" i],[class*="permission" i],[class*="visibility" i],[class*="scope" i],[aria-label="谁可以看"],[aria-label="可见范围"]';
    const selected='[aria-checked=true],[aria-selected=true],input[type=radio]:checked,option:checked';
    for(const item of node.querySelectorAll('[data-visibility],[data-visible-scope],[data-permission],'+selected)){
      if(item.closest('[hidden],[aria-hidden=true],nav,header,footer,[role=tablist]'))continue;
      if(item.matches(selected)){
        if(!item.closest(scope))continue;
        labels.push(texts(item),item.getAttribute("aria-label"));
        if(item.matches("input:checked") && item.closest("label"))labels.push(texts(item.closest("label")));
      }else if(!item.closest('button,[role=menu],[role=option],[role=radio],[role=menuitemradio]')){
        labels.push(item.getAttribute("data-visibility"),item.getAttribute("data-visible-scope"),item.getAttribute("data-permission"));
      }
    }
    return labels;
  }
  function cards(ctx,api) {
    const rows=[],visited=new Set(),pages=[document];
    for(const doc of pages) {
      if(!doc?.body)continue;
      for(const f of doc.querySelectorAll("iframe")){
        try{
          if(f.contentDocument?.location.origin===location.origin && !pages.includes(f.contentDocument) && pages.length<5)pages.push(f.contentDocument);
        }catch{}
      }
      const texts=el=>(el.innerText ?? el.textContent ?? "").trim();
      const caption=el=>[texts(el),el.title,el.getAttribute("aria-label")].find(s=>s && ctx.captions.has(clean(s)));
      for(const el of doc.querySelectorAll(marker+', [title], [aria-label], [class*="caption"],[class*="desc"],[class*="title"],p,span,div')){
        if(el.closest("[hidden],[aria-hidden=true],nav,header,[role=tablist],footer,button") || !el.getClientRects().length)continue;
        const text=caption(el);
        if(!text && (!ctx.target || !el.matches(marker) || !cardIDs(el,ctx).includes(ctx.target)))continue;
        // Responsive layouts may render two copies of a caption. Coalesce only
        // within a bounded, single-ID item. Never collapse separate author rows.
        const boundary="article,li,tr,[role=listitem],[data-photo-id],[data-aweme-id]";
        const card=el.closest(boundary);
        let node=el;
        if(card && card!==doc.body && !card.querySelector(boundary+",nav,[role=tablist]") &&
           texts(card).length<=4200 && dates(texts(card)).length===1 && cardIDs(card,ctx).length===1 &&
           !/全部作品|共\s*\d+\s*个作品/.test(texts(card)))node=card;
        for(let i=0;i<9 && node && node!==doc.body;i++,node=node.parentElement){
          if(visited.has(node))break;
          const block=texts(node);
          if(block.length>4200||/全部作品|共\s*\d+\s*个作品/.test(block))break;
          const times=dates(block);
          if(times.length>1)break;
          if(!times.length)continue;
          const ids=cardIDs(node,ctx);
          if(ids.length>1)break;
          const lines=block.split(/\n/).map(v=>v.trim()).filter(v=>v && clean(v)!==clean(text));
          // Include the card shell where copy/share and privacy options are siblings of its caption.
          const parent=node.parentElement;
          if(node!==card && parent && parent!==doc.body && !visited.has(parent) &&
            !/全部作品|共\s*\d+\s*个作品/.test(texts(parent)) && dates(texts(parent)).length===1 &&
            parent.matches('[role=listitem],li,tr,article,[class*="item"],[class*="card"],[data-photo-id],[data-aweme-id]') &&
            cardIDs(parent,ctx).length<=1 && !parent.querySelector('nav,[role=tablist]'))continue;
          const options='button,[role=menu],[role=listbox],[role=radiogroup],[role=radio],[role=option],[role=menuitemradio],select,label';
          const statuses=[...node.querySelectorAll('[role=status],[class*="status" i],[class*="judgement" i],[class*="audit" i],[class*="privacy"],[class*="permission"],[class*="visibility"],[class*="visible"],[class*="scope"],[class*="access"],[aria-label],[title]')]
            .filter(k=>k.getClientRects().length && !k.closest('[aria-hidden=true],[hidden],'+options)).flatMap(k=>[texts(k),k.title,k.getAttribute("aria-label")]);
          if(!ctx.dy)statuses.push(...scopeLabels(node,texts));
          const labels=ctx.dy?lines:lines.filter(label=>evidence({statusText:label},false).visibility==="unknown");
          const row={id:ids[0]||"",time:times[0],captions:[text],...evidence({photoStatusTags:[...statuses,...labels].map(tagText=>({tagText}))},ctx.dy)};
          if(!ctx.dy)row.published=statuses.some(t=>clean(t)==="已发布") &&
            !statuses.some(t=>/违规|限制|私密|仅自己|仅好友|互关|部分|不可见|未公开|隐藏|下架|屏蔽|审核中|未通过/.test(clean(t)));
          const exactContext=!ctx.dy && ctx.target && !row.id && api.length===1 && api[0].id===ctx.target &&
            ctx.matchesContent(row) && row.time===Math.floor(api[0].time/60)*60;
          if(ctx.match(row)||exactContext){rows.push(row);visited.add(node);}
          break;
        }
      }
    }
    return rows;
  }
  function result(ctx,api,dom) {
    const rows=[];
    const unique=api.length===1 && api[0].id && api[0];
    // An empty permission label, a successful upload, or photoStatus=0
    // alone is insufficient. Require all matching author cards to concur.
    const corroborated=!ctx.dy && unique && unique.publicCandidate && dom.length>0 &&
      dom.every(d=>(!d.id || d.id===unique.id) && ctx.matchesContent(d) && d.published && d.review==="approved" &&
        Math.floor(d.time/60)===Math.floor(unique.time/60) && ["unknown","public"].includes(d.visibility));
    // An exact, timestamped author-list record can be evaluated on its own.
    // Repeated minute-rounded cards count as one only if all labels agree.
    if(!ctx.dy && unique && dom.length>1 && dom.every(d=>!d.id && d.time===Math.floor(unique.time/60)*60)){
      if(dom.every(d=>d.review===dom[0].review && d.visibility===dom[0].visibility) &&
        (unique.visibility==="unknown" || dom[0].visibility==="unknown" || unique.visibility===dom[0].visibility) &&
        (unique.review==="unknown" || dom[0].review==="unknown" || unique.review===dom[0].review)){
        dom=dom.slice(0,1);
      }
    }
    for(const row of [...api,...dom]) {
      const same=rows.find(r=>row.id && row.id===r.id);
      if(same){join(same,row);continue;}
      // The management page often omits the ID and rounds to minutes.
      const pair=dom.includes(row) && api.filter(r=>(!row.id || !r.id) && Math.abs(row.time-r.time)<60);
      if(pair && pair.length===1) {
        if(pair[0].paired)return empty("ambiguous","同一时间有多个同文案的候选，无法唯一确定");
        join(pair[0],row);pair[0].paired=true;pair[0].id ||= row.id;continue;
      }
      rows.push(row);
    }
    if(rows.length!==1)return empty("ambiguous","多个作品匹配正文与提交时间，无法确认唯一作品");
    const r=rows[0];
    const review=r.review;
    if(corroborated && review==="approved" && r.visibility==="unknown")r.visibility="public";
    const audience=!ctx.dy && r.id && r.visibility!=="unknown" ? r.visibility : "";
    const visibility=r.visibility==="public" && (review!=="approved" || !r.id || (!ctx.dy && audience!=="public")) ? "unknown" : r.visibility;
    const labels={approved:"已发布或审核通过",pending:"审核中",processing:"处理中",removed:"已删除或下架",unknown:"审核待核",rejected:"审核未通过",scheduled:"待发布"};
    const scopes={public:"公开可见",private:"仅自己可见",restricted:"可见范围受限",friends:"好友可见",unknown:"公开范围待核"};
    const detail=(ctx.target?"作品编号匹配":"原文与提交时间唯一匹配")+"，"+labels[review]+"，"+scopes[visibility]+(r.id?"":"，未返回作品编号");
    const published_at=review==="scheduled" || r.time>Date.now()/1000+300 ? 0 : r.time;
    const linkable=!r.shareConflict && r.id && (ctx.dy || !/^\d+$/.test(r.id) || r.shareId);
    const extra=r.shareConflict?"，平台分享编号不一致":!linkable && r.id ? "，未返回公开短链编号" : "";
    return {state:"matched",work_id:r.id,url:linkable?ctx.prefix+(r.shareId || r.id):"",
      ...(linkable && r.shareId ? {share_id:r.shareId} : {}),review,visibility,...(audience?{audience}:{}),published_at,detail:detail+extra};
  }
  const inspectList=async task=>{
    const ctx=context(task);
    if(!ctx)return empty("unknown","管理页、作品编号或原稿关键信息不符");
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),10500);
    const end=Date.now()+15000;
    try{
      let failure="",rows=[];
      try{rows=await list(ctx,controller.signal);}catch(err){failure=err?.message||"network";}
      if(failure==="login")return empty("login_required","作者作品列表要求重新登录");
      if(failure==="pagination")return empty("unknown","作品分页不完整，未能唯一核验");
      if(ctx.dy && rows.length===1 && rows[0].id && rows[0].review==="unknown"){
        // Creator work_list uses filter 1 for published and 3 for reviewing.
        // Require both filtered reads to succeed. A site ignoring the filter
        // cannot demonstrate publication by returning identical results.
        const [published,reviewing]=await Promise.all([1,3].map(n=>list(ctx,controller.signal,n).catch(()=>null)));
        if(published && reviewing){
          const work=rows[0], find=items=>items.find(r=>r.id===work.id);
          const pub=find(published),pending=find(reviewing);
          if(pub && !pending){join(work,pub); if(work.review==="unknown")work.review="approved";}
          if(pending && !pub)join(work,{review:"pending",visibility:"unknown"});
        }
      }else if(!ctx.dy && (!rows.length || rows.some(r=>!r.id || (!r.scoped && (r.visibility==="unknown" || r.review==="unknown"))))){
        const management=await list(ctx,controller.signal,1,rows).catch(()=>[]);
        for(const item of management){
          const existing=rows.filter(r=>(item.id && item.id===r.id)||((!r.id || !item.id)&&item.time===r.time));
          if(existing.length===1){join(existing[0],item); existing[0].id ||= item.id;}
          else rows.push(item);
        }
      }
      // The account list often resolves before /article/manage/video hydrates,
      // especially when reusing the background tab from another platform.
      // Wait locally for two stable matching samples, with no second lookup.
      const waitCard=!ctx.dy && rows.length===1 && rows[0].publicCandidate;
      const until=Math.min(end, Date.now()+(waitCard?10500:rows.length?2000:4200));
      let previous="";
      do{
        if(!ctx.allowed())return empty("unknown","已离开作品管理页");
        const text=document.body?.innerText || "";
        if(/(?:^|\n)\s*(?:扫码登录|登录后查看|立即登录|请先登录|请重新登录)\s*(?:\n|$)/.test(text))
          return empty("login_required","当前创作者页面需要登录");
        const dom=cards(ctx,rows);
        const complete=waitCard && dom.length && dom.every(r=>r.review!=="unknown" &&
          (!r.id || r.id===rows[0].id) && Math.floor(r.time/60)===Math.floor(rows[0].time/60));
        const sample=complete?JSON.stringify(dom.map(r=>[r.id,r.review,r.visibility,r.time,r.published])):"";
        const ready=waitCard?sample && previous===sample:dom.some(r=>r.id) ||
          rows.length && rows.every(r=>r.id && r.review!=="unknown" && r.visibility!=="unknown");
        previous=sample;
        if(ready || Date.now()>=until) {
          if(rows.length || dom.length)return result(ctx,rows,dom);
          if(failure)return empty("unknown","作品列表未返回有效数据，管理页未找到可核验的作品");
          return empty("not_found",ctx.dy?"当前账号作品列表没有唯一匹配项":"最近作品和管理页没有匹配项，不能据此判定未发布");
        }
        await pause(350);
      }while(Date.now()<=end+500);
      return empty("unknown","管理页读取超时");
    }catch{return empty("error","未能读取作品列表或管理页");}
    finally{clearTimeout(timer);}
  };
  globalThis.yxReadPublication=async task=>{
    const reply=await inspectList(task);
    return {...reply,detail:reply.detail+"（本机核验）"};
  };
})();
