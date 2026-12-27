// Shared by the isolated creator top frame and the extension worker (Bilibili only).
// Fixed same-origin author list and video short-link lookups; no clicks, editor actions, storage or navigation.
(() => {
  "use strict";
  const clean = s => typeof s === "string" ? s.normalize("NFKC").replace(/[\s\u200B-\u200D\uFEFF]/gu,"") : "";
  const titleOf = v => {
    if (Array.isArray(v)) {
      const names = [...new Set(v.map(titleOf).filter(Boolean))];
      return names.length === 1 ? names[0] : "";
    }
    return v && typeof v === "object" ? titleOf(v.shortTitle ?? v.title) : clean(v);
  };
  const seconds = n => /^\d{10}(?:\d{3})?$/.test(String(n)) ? Math.floor(Number(n)/(String(n).length===13 ? 1000 : 1)) : 0;
  const worker=typeof window==="undefined" && typeof document==="undefined" &&
    typeof location!=="undefined" && location.protocol==="chrome-extension:";
  function allowed(platform) {
    if (worker)return platform==="bilibili";
    if (window !== window.top) return false;
    if (platform === "wechat") return location.origin==="https://channels.weixin.qq.com" &&
      /^\/platform\/post\/list\/?$/.test(location.pathname);
    return platform==="bilibili" && location.origin==="https://member.bilibili.com" &&
      /^\/platform\/upload-manager\/article(?:\/video)?\/?$/.test(location.pathname);
  }
  function safeId(value,wx) {
    if (wx && Number.isSafeInteger(value)) value=String(value);
    if (typeof value !== "string") return "";
    if (wx) return /^(?:[1-9]\d{5,24}|export\/[A-Za-z0-9_-]{20,256})$/.test(value) ? value : "";
    return /^BV[A-Za-z0-9]{10}$/.test(value) ? value : "";
  }
  // Do not turn an export ID into a guessed share URL, or expose signed media URLs.
  function shortLink(value) {
    if (typeof value!=="string" || value.length>2048 || /[\s\\]/.test(value))return "";
    const sph=/^(https:\/\/weixin\.qq\.com\/sph\/[A-Za-z0-9_-]{4,180})\/?(?:[?#].*)?$/.exec(value);
    if(sph)return sph[1];
    return /^https:\/\/channels\.weixin\.qq\.com\/finder-preview\/pages\/sph\?id=[A-Za-z0-9_-]{4,180}$/.test(value)?value:"";
  }
  const outcome = (state,detail) => ({state,detail,work_id:"",url:"",review:"unknown",visibility:"unknown",published_at:0});

  // Read only explicit labels in the matching author's row. Never interpret titles,
  // captions, buttons, unrelated rows, or an account's global filters as status.
  const rendered = node => node?.getClientRects().length &&
    !node.closest('[hidden],[aria-hidden="true"],[role="menu"],[role="dialog"],[contenteditable]');
  const textOf = node => clean(node.innerText ?? node.textContent);
  const wxRows = '.post-feed-item,tr,[role="row"],li,[role="listitem"],.weui-desktop-table__tr,.weui-desktop-list__item,'+
    '[class*="post-item"],[class*="feed-item"],[class*="video-item"],[class*="post-card"],[class*="list-item"]';
  const attrsWX=["data-object-id","data-objectid","data-post-id","data-feed-id","data-export-id"];
  const attrSelector=attrs=>attrs.map(k=>"["+k+"]").join(",");
  function datesFor(item) {
    const t=seconds(item.createTime);
    if(!t)return [];
    const beijing=n=>new Date(n+28800000).toISOString().slice(0,10);
    const day=beijing(t*1000);
    const [year,month,date]=day.split("-");
    const prefix=day===beijing(Date.now())?"今天":day===beijing(Date.now()-86400000)?"昨天":"";
    const full=[day,day.replaceAll("-","/"),day.replaceAll("-","."),year+"年"+month+"月"+date+"日",
      year+"年"+Number(month)+"月"+Number(date)+"日"];
    const clock=new Date(t*1000+28800000).toISOString().slice(11,16);
    return [...full, ...(prefix?[prefix+clock]:[]), month+"月"+date+"日"+clock,month+"-"+date+clock];
  }
  // Some creator rows have no data ID. Require independent evidence from the
  // API record and a unique rendered row. Never include the entire list.
  function wxRowCandidates(root,record,task,id) {
    const title=titleOf(record.desc?.shortTitle)||titleOf(record.shortTitle)||titleOf(record.desc?.title)||titleOf(record.title);
    const body=clean(task.description);
    const caption=clean(typeof record.desc==="string" ? record.desc : record.desc?.description || record.description);
    const dates=datesFor(record);
    const tags=Array.isArray(task.tags) ? task.tags.map(t=>"#"+clean(t).replace(/^#+/,"")).join("") : "";
    const known=record.objectId===id && id===task.work_id && body.length>=16 && caption.includes(body);
    const full=!!title && title===clean(task.title) && [body,body+tags,title+body,title+body+tags].includes(caption);
    if (!body || !dates.length || (!known && !full))return [];
    const cards=[...root.querySelectorAll(wxRows)].filter(card=>{
      if(!rendered(card) || card.matches('[role="menuitem"],[role="dialog"]'))return false;
      const keys=[card,...card.querySelectorAll(attrSelector(attrsWX))].flatMap(el=>attrsWX.map(k=>el.getAttribute(k)).filter(Boolean));
      if(keys.some(k=>k!==id))return false;
      const content=textOf(card);
      const feed=known && card.matches(".post-feed-item") &&
        [...card.querySelectorAll(".post-title,.desc")].some(el=>rendered(el) && textOf(el).includes(body));
      if ((!feed && (!full || !content.includes(title))) || !content.includes(body)) return false;
      if(feed && dates.slice(-2).some(d=>content.includes(d)))return true;
      const fields=[...card.querySelectorAll('[title],[class*="title"],[class*="desc"],[class*="caption"],td,span,div,p')].filter(rendered);
      const parts=fields.map(textOf);
      if (!feed && (!parts.includes(title) || !parts.some(t=>[body,body+tags].includes(t))))return false;
      const nodes=card.querySelectorAll('time,[datetime],[class*="time"],[class*="date"],[class*="publish"],td,span,div');
      return [...nodes].some(el=>{
        if(!rendered(el) || el.closest('button,a,[class*="caption"],[class*="desc"],[class*="title"]'))return false;
        const stamp=el.getAttribute("datetime") || textOf(el);
        if (stamp.length>40 || !dates.some(d=>stamp.includes(d)))return false;
        const clock=/(\d{1,2}):(\d\d)/.exec(stamp);
        if(feed && !clock)return false;
        if(!clock || el.hasAttribute("datetime") && !feed)return true;
        const at=new Date(seconds(record.createTime)*1000+28800000);
        return Math.abs(at.getUTCHours()*60+at.getUTCMinutes()-Number(clock[1])*60-Number(clock[2]))<=2;
      });
    });
    return cards.filter(c=>!cards.some(inner=>inner!==c && c.contains(inner)));
  }
  function rowLabels(id,wx,record,task) {
    const labels=[], links=[];
    if (typeof document==="undefined") return {labels,links};
    const roots=[document], matches=new Set();
    const attrs=wx ? attrsWX : ["data-bvid","data-bv-id"];
    for (const root of roots) {
      for (const host of root.querySelectorAll('wujie-app,iframe')) {
        const nested=host.shadowRoot || host.contentDocument;
        if (nested && !roots.includes(nested)) roots.push(nested);
      }
      for (const el of root.querySelectorAll(attrSelector(attrs))) {
        if (rendered(el) && attrs.some(a=>el.getAttribute(a)===id)) matches.add(el);
      }
    }
    if (wx && !matches.size) {
      for (const root of roots) for (const candidate of wxRowCandidates(root,record,task,id)) matches.add(candidate);
    }
    if (matches.size!==1) return {labels,links};
    const [row]=matches;
    const unrelated='.original,.ad,.promotion,.collection,.post-status-info,[class*="original-"],[class*="copyright"],[class*="campaign"],[class*="commercial"],[class*="music"],[class*="product-"],[class*="collection-"],[class*="member-"],[class*="ad-status"],[class*="promotion-"]';
    const skip=unrelated+',.opr,[class*="caption"],[class*="title"],[class*="description"],[class*="post-desc"],[class*="feed-desc"],[class*="nickname"],[class*="comment"]';
    for (const el of row.querySelectorAll('[class*="status"],[class*="state"],[class*="visibility"],[class*="privacy"],[class*="permission"],[class*="scope"],[class*="audit"],[role="status"],[data-status],[data-visibility],[title],[aria-label],span,td,div')) {
      if(!rendered(el) || el.closest('button,a,[role="button"],[role="menu"],[role="menuitem"],'+skip))continue;
      if(wx && el.querySelector(unrelated))continue;
      for (const field of [textOf(el),el.getAttribute("title"),el.getAttribute("aria-label"),el.getAttribute("data-status"),el.getAttribute("data-visibility"),el.getAttribute("aria-description")]) {
        const label=clean(field).replace(/^(?:审核状态|发表状态|作品状态|可见范围|谁可以看|观看权限|权限|可见性|状态):/,"");
        if(!label || label.length>22 || [clean(task.title),clean(task.description)].includes(label))continue;
        if(wx && /^(?:已通过|approved|不通过|未通过)$/i.test(label) &&
            !el.matches('.video-audit,.feed-audit,.audit-status,[data-status],[role=status]'))continue;
        labels.push(label);
      }
    }
    if (wx) {
      const attrs=["href","data-clipboard-text","data-copy-text","data-clipboard","data-share-url","data-share-link","data-copy-url","data-link"];
      for (const el of [row,...row.querySelectorAll(attrSelector(attrs))]) {
        if (!rendered(el) || el.closest(skip))continue;
        for (const k of attrs) links.push(el.getAttribute(k));
      }
    }
    // The video list renders the time only under the posted branch. Scheduled
    // and failed items have their own containers. Bind the timestamp to this
    // exact post as well, so a stale or adjacent card cannot certify it.
    if(wx && row.matches(".post-feed-item")){
      const visible=q=>[...row.querySelectorAll(q)].filter(rendered);
      const times=visible(".posted-info .post-time .time-label");
      if (visible(".post-processed-fail").length)labels.push("发表失败");
      if (visible(".unposted-info").length)labels.push("待发表");
      const time=seconds(record.createTime);
      if(times.length===1 && time && !visible(".unposted-info,.post-processed-fail").length){
        const stamp=textOf(times[0]), clock=new Date(time*1000+28800000).toISOString().slice(11,16);
        const dateOK=datesFor(record).some(day=>stamp.startsWith(day));
        if(dateOK && stamp.endsWith(clock) && !times[0].closest(".post-title,.opr,button,a"))
          return {labels,links,posted:true};
      }
    }
    return {labels,links};
  }
  function describe(row,id,wx,byId,task,other={},hint={labels:[],links:[]}) {
    let dom;
    try { dom=!wx && (worker || !allowed("bilibili")) ? {labels:[],links:[]} : rowLabels(id,wx,row,task); } catch { dom={labels:[],links:[]}; }
    dom.labels.push(...hint.labels);dom.links.push(...hint.links);
    const statuses=(wx ? [row.statusDesc,row.statusText,row.auditStatusDesc,row.reviewStatusDesc,row.publishStatusDesc,
      row.auditStatus,row.reviewStatus,row.status,row.statusName,row.statusInfo?.statusDesc,row.statusInfo?.statusText,
      row.auditInfo?.statusDesc,row.auditInfo?.statusText,row.reviewInfo?.statusDesc,row.publishInfo?.statusDesc,
      other.statusDesc,other.statusText,other.statusName,other.reviewStatusDesc,other.auditStatusDesc,other.publishStatusDesc,other.status] : [row.state_desc,row.stateDesc,row.audit_status_desc]).map(clean).concat(dom.labels);
    const privacy=[row.visibility,row.visibilityDesc,row.visibleScopeDesc,row.privacyDesc,row.permissionDesc,
      row.visibleStatusDesc,row.visibilityText,row.privacyText,row.viewPermissionDesc,row.permissionInfo?.visibilityDesc,
      other.visibleStatusDesc,other.visibility,other.visibilityDesc,other.privacyDesc,other.visibleScopeDesc,other.permissionDesc,row.visibility_desc,row.privacy_desc,row.permission_desc].map(clean);
    const own=wx?[row,other].filter(v=>v.objectId===id):[];
    for(const v of own){
      const code=v.handleStatus;
      if (code===1)statuses.push("处理中");
      if ([3,4,5].includes(code))statuses.push("发表失败");
      if (Number(v.effectiveTime)>0)statuses.push("定时发表");
      for(const field of [v.disableInfo?.disableShowWording,v.postTipsInfo?.wording,v.auditInfo?.auditStatusDesc,
          v.reviewInfo?.reviewStatusDesc,v.reviewStatusText,v.auditStatusText,v.reviewInfo?.statusText,
          v.auditInfo?.statusText,v.auditInfo?.statusDesc,v.reviewInfo?.statusDesc]){
        const label=clean(field).replace(/^(?:视频|作品|内容)(?:正在|已)?/,"");
        if(label && label.length<32)statuses.push(label);
      }
    }
    // A bare "passed" badge, an originality review, or a linked product
    // is not a video audit. Only video-scoped fields may use the short form.
    const explicit=own.some(v=>[v.reviewStatus,v.auditStatus,v.reviewStatusDesc,v.auditStatusDesc,v.auditInfo?.statusDesc,
      v.reviewInfo?.statusDesc,v.auditInfo?.statusText,v.reviewInfo?.statusText,v.reviewStatusText,v.auditStatusText]
        .some(t=>/^(?:已通过|approved)$/i.test(clean(t))));
    const any=re=>statuses.some(s=>re.test(s));
    const postEvidence=wx && dom.posted && own.length && row.objectId===id &&
      own.every(v=>(v.handleStatus===undefined || v.handleStatus===2) &&
        (v.effectiveTime==null || v.effectiveTime===0) && v.status===1 &&
        seconds(v.createTime)===seconds(row.createTime)) && !any(/^(?:未发表|未发布|草稿箱?|draft|unpublished)$/i);
    const adverse=wx && own.some(v=>v.disableInfo?.disableShowWording || v.postTipsInfo?.wording ||
      (typeof v.status==="number" && v.status!==1) || (v.handleStatus!=null && v.handleStatus!==2));
    const scope=re=>statuses.concat(privacy).some(s=>re.test(s));
    let review="unknown", visibility="unknown", note="审核结果未明";
    if (any(/^(已删除|已下架|已锁定|已屏蔽|已失效|已撤回|removed|deleted)$/i)) {
      review="removed";note="已下架、移除或锁定";
    } else if (any(/^(?:审核不通过|审核未通过|审核失败|不通过|未通过|已退回|已退稿|发表失败|发布失败|rejected|failed)$/i)) {
      review="rejected";note="审核未通过或发表失败";
    } else if (any(/^(?:待审核|审核中|已提交审核|复审中|正在审核|pending|reviewing)$/i)) {
      review="pending";note="待审核或审核中";
    } else if (any(/^(?:定时发表|定时发布|待发布|待发表|scheduled)$/i)) {
      review="scheduled";note="等待发表";
    } else if (any(/^(?:处理中|转码中|转码等待|发布中|发表中|processing)$/i)) {
      review="processing";note="处理中";
    } else if (any(/^(?:未发表|未发布|草稿箱?|draft|unpublished)$/i)) {
      note="未发表或草稿";
    } else if (wx && adverse) {
      note="存在额外状态提示，审核结果待核";
    } else if (wx && (explicit || any(/^(?:审核通过|已通过审核)$/i))) {
      review="approved";note="审核通过";
    } else if (wx && (postEvidence || any(/^(?:已发布|已发表|已公开|已发布并公开|published)$/i))) {
      note="已发表，平台未单列审核结论";
    } else if (!wx && any(/^(?:审核通过|已通过|已发布|已发表|已公开|已发布并公开|approved|published)$/i) ||
        (!wx && (row.state===0 || row.state==="0") && any(/^开放浏览$/))) {
      review="approved";note="平台标明已通过或已发表";
    } else {
      const code=wx ? row.status : row.state;
      if (/^-?\d{1,6}$/.test(String(code))) note="平台状态码"+code+"，审核结果未明";
    }
    const yes=n=>n===1 || n===true || n==="1";
    const no=n=>n===0 || n===false || n==="0";
    // Video author list visibleType controls audience. permissionFlag is about
    // interactions. Neither flag, the presence of a URL, nor views prove review.
    const settings=wx?[row.visibleType,other.visibleType].filter(v=>v!=null):[];
    const codes=settings.filter(n=>Number.isInteger(n) && [1,2,3].includes(n));
    const configured=codes.length===settings.length && new Set(codes).size===1 ? codes[0] : null;
    let audience="unknown";
    if (yes(row.isPrivate) || yes(row.is_private) || yes(other.isPrivate) || codes.includes(3) ||
        scope(/^(?:仅我可见|仅自己可见|仅本人可见|私密|private)$/i)) audience="private";
    else if (scope(/^(?:仅好友可见|好友可见|朋友可见|仅朋友可见|friends)$/i)) audience="friends";
    else if (no(row.isPublic) || no(row.is_public) || no(other.isPublic) || codes.includes(2) ||
        scope(/^(?:部分可见|部分人可见|部分不可见|仅粉丝可见|仅关注者可见|不可见|不公开|受限|限制访问|restricted)$/i)) audience="restricted";
    else if ((!settings.length || configured===1) && (configured===1 || yes(row.isPublic) || yes(row.is_public) || yes(other.isPublic) ||
        scope(/^(?:已公开|公开可见|所有人可见|所有人可看|已发布并公开|公开|public)$/i) ||
        (!wx && (row.state===0 || row.state==="0") && any(/^开放浏览$/)))) audience="public";
    if (["removed","rejected"].includes(review))visibility="restricted";
    else if (audience!=="public" || review==="approved")visibility=audience;
    const shares=wx ? [...new Set([other.creatorShortUrl,row.shareUrl,row.shareLink,row.shortLink,row.shareInfo?.shareUrl,
      row.shareInfo?.url,row.shareInfo?.shareLink,row.desc?.shareUrl,row.desc?.shareLink,row.shareInfo?.shortLink,row.shareInfo?.shortUrl,
      row.shortUrl,row.share_url,row.share_link,row.desc?.shareInfo?.shareUrl,row.desc?.shareInfo?.url,
      other.shareUrl,other.shareLink,other.shareInfo?.url,other.shareInfo?.shareUrl,other.shareInfo?.shareLink,...dom.links].map(shortLink).filter(Boolean))] : [];
    const url=wx ? (shares.length===1 ? shares[0] : "") : "https://www.bilibili.com/video/"+id+"/";
    const what={public:"公开可见",private:"仅自己可见",friends:"好友可见",restricted:"可见性受限",unknown:"公开范围未明"};
    const detail=[byId?"作者列表作品编号匹配":"作者列表标题、正文和提交时间唯一匹配",note,what[visibility]];
    if (wx && settings.length && !configured)detail.push("权限码不一致或无法识别");
    if (wx && audience==="public" && visibility!=="public")detail[2]=visibility==="restricted"?"权限设为公开，当前受限":"权限设为公开，实际公开待核";
    if (wx && configured===2 && audience==="restricted")detail[2]="关注范围可见";
    if (wx && !url) detail.push("未返回唯一分享链接");
    if (wx && hint.labels.length===1 && !settings.length)detail.push("权限提示为"+hint.labels[0]);
    const at=seconds(wx ? (row.publishTime || row.pubTime ||
      (postEvidence && !adverse && !["removed","rejected","processing","scheduled"].includes(review) ? row.createTime : 0)) : row.pubdate);
    const checked={};
    if(wx && postEvidence && !adverse && at>0 && at<=Date.now()/1000 && ["unknown","pending","approved"].includes(review)){
      checked.post_evidence="posted_card";
      if(Number.isSafeInteger(row.readCount) && row.readCount>=0){
        checked.view_count=row.readCount;
        detail.push("累计播放"+row.readCount+"次");
      }
    }
    return {state:"matched",work_id:id,url,review,visibility,...checked,...(wx && audience!=="unknown"?{audience}:{}),
      published_at:review!=="scheduled" && at<=Date.now()/1000+120 ? at : 0,detail:detail.join("，")};
  }
  function fallback(row,task,wx) {
    const expected=clean(task.title), body=clean(task.description), start=seconds(task.submitted_at);
    const title=wx ? titleOf(row.desc?.shortTitle) || titleOf(row.shortTitle) || titleOf(row.desc?.title) || titleOf(row.title) : titleOf(row.title);
    const caption=clean((typeof row.desc==="string" ? row.desc : row.desc?.description) || row.description);
    const tags=Array.isArray(task.tags) ? task.tags.map(t=>"#"+clean(t).replace(/^#+/,"")).join("") : "";
    if (!expected || !body || !start || expected!==title ||
        ![body,body+tags,expected+body,expected+body+tags].includes(caption)) return false;
    const t=seconds(wx ? row.createTime : row.ctime);
    if (!t || t<start-90 || t>start+300) return false;
    const media=row.desc?.media || row.media;
    if (wx && Array.isArray(media) && media.length>1) return false;
    const duration=Number(media?.[0]?.videoPlayLen ?? media?.[0]?.duration ?? row.duration);
    return !(task.duration>0 && duration>0 && Math.abs((duration>=1000 ? duration/1000 : duration)-task.duration)>1.5);
  }

  // This alternate list path is also used by the micro-frontend. It is only a
  // supplement to a known author-list match, never a source of guessed IDs.
  async function supplement(id,init) {
    const abort=new AbortController(), expire=()=>abort.abort();
    init.signal.addEventListener("abort",expire,{once:true});
    const timer=setTimeout(expire,2800);
    try {
      if(init.signal.aborted || !allowed("wechat"))return null;
      const res=await fetch("/micro/content/cgi-bin/mmfinderassistant-bin/post/post_list?__lang=zh_CN",
        {...init,signal:abort.signal});
      if(!res.ok || res.redirected)return null;
      const p=JSON.parse(await res.text());
      if([p?.errCode,p?.errcode,p?.baseResp?.ret,p?.ret,p?.code].some(n=>n!=null && n!==0 && n!=="0"))return null;
      const rows=p?.data?.list || p?.data?.objectList || p?.data?.postList;
      if(!Array.isArray(rows))return null;
      const matches=[];
      for(const entry of rows){
        const row=entry?.objectId ? entry : entry?.object;
        if(safeId(row?.objectId,true)===id)matches.push(row);
      }
      return matches.length===1 ? matches[0] : null;
    } catch { return null; }
    finally {clearTimeout(timer);init.signal.removeEventListener("abort",expire);}
  }
  // A passive tooltip is the only additional interaction. Use a hidden
  // management tab, never an editor, a visible working tab or an action menu.
  async function authorHints(row,id,task,signal){
    const hint={links:[],labels:[]};
    if(typeof document==="undefined" || document.visibilityState!=="hidden" || !allowed("wechat"))return hint;
    const rows=new Set(), roots=[document];
    for(const root of roots){
      for(const host of root.querySelectorAll("wujie-app,iframe")){
        const sub=host.shadowRoot || host.contentDocument;
        if(sub && !roots.includes(sub) && roots.length<6)roots.push(sub);
      }
      for(const item of wxRowCandidates(root,row,task,id))if(item.matches(".post-feed-item"))rows.add(item);
    }
    if(rows.size!==1)return hint;
    const [card]=rows;
    const alive=()=>!signal.aborted && allowed("wechat") && card.isConnected &&
      document.visibilityState==="hidden" && rendered(card) && textOf(card).includes(clean(task.description));
    const popup='[role="tooltip"],.weui-desktop-popover,[class*="tooltip"],[class*="popover"],[class*="qrcode"],[class*="qr-code"]';
    const elements=()=>roots.flatMap(r=>[...r.querySelectorAll(popup)]).filter(rendered);
    const briefPause=ms=>new Promise(r=>setTimeout(r,ms));
    for(const label of ["可见权限","分享"]){
      if(!alive())break;
      const nodes=[...card.querySelectorAll("span,a,div,button,i")].filter(e=>rendered(e) && textOf(e)===label &&
        !e.closest('form,[role=menu],[class*="desc"],[class*="title"],[contenteditable]'));
      const exact=nodes.filter(n=>!nodes.some(m=>m!==n && n.contains(m)));
      if(exact.length!==1)continue;
      const trigger=exact[0],view=trigger.ownerDocument.defaultView;
      const before=new Set(elements());
      try{
        trigger.dispatchEvent(new view.MouseEvent("mouseenter",{view}));
        trigger.dispatchEvent(new view.MouseEvent("mouseover",{view,bubbles:true}));
        await briefPause(750);
        if(!alive())continue;
        const fresh=elements().filter(el=>!before.has(el) && !el.closest('[role=menu],form'));
        const panels=fresh.filter(p=>!fresh.some(other=>p!==other && other.contains(p)));
        if(panels.length!==1)continue;
        const tip=panels[0];
        if(tip.closest(".post-feed-item") && tip.closest(".post-feed-item")!==card)continue;
        const described=(trigger.getAttribute("aria-describedby")||"").split(/\s+/);
        if(!card.contains(tip) && !(tip.id && described.includes(tip.id)))continue;
        if(label==="可见权限"){
          const value=textOf(tip).replace(/^(?:当前)?(?:作品)?(?:可见范围|可见权限|权限)[:：]?/,"");
          if(/^(?:仅自己可见|仅朋友可见|部分可见|所有人可见|公开|公开可见|私密)$/.test(value))hint.labels.push(value);
        }else{
          for(const el of [tip,...tip.querySelectorAll("[href],[data-url],[data-clipboard-text],[data-share-url],input[readonly]")]){
            for(const k of ["href","data-url","data-clipboard-text","data-share-url","value"]){
              const link=shortLink(el.getAttribute(k)); if(link)hint.links.push(link);
            }
          }
          if(!hint.links.length && typeof BarcodeDetector!=="undefined"){
            const qr=[...tip.querySelectorAll("canvas,img")].filter(rendered);
            if(qr.length===1){
              const detector=new BarcodeDetector({formats:["qr_code"]});
              const codes=await Promise.race([detector.detect(qr[0]),briefPause(900).then(()=>[])]);
              if(codes.length===1 && alive() && shortLink(codes[0].rawValue))hint.links.push(shortLink(codes[0].rawValue));
            }
          }
        }
      }catch{/* Missing tooltip evidence cannot change a result. */}
      finally{
        if(trigger.isConnected && allowed("wechat")){
          trigger.dispatchEvent(new view.MouseEvent("mouseout",{view,bubbles:true}));
          trigger.dispatchEvent(new view.MouseEvent("mouseleave",{view}));
        }
      }
    }
    return hint;
  }
  // The creator's video-share lookup (scene 40). No clipboard, share action
  // or permission dialogs. A nonce stays inside the authenticated reader.
  async function creatorLink(row,other,id,init){
    if(!allowed("wechat") || init.signal.aborted || !id.startsWith("export/") ||
      row.objectId!==id || (other && other.objectId!==id))return "";
    const values=[...new Set([row.objectNonce,other?.objectNonce].filter(v=>v!=null && v!==""))];
    if(values.length!==1 || typeof values[0]!=="string" || !/^[\x21-\x7e]{1,512}$/.test(values[0]))return "";
    const controller=new AbortController(),stop=()=>controller.abort();
    const timer=setTimeout(stop,3800);
    init.signal.addEventListener("abort",stop,{once:true});
    try{
      const res=await fetch("/cgi-bin/mmfinderassistant-bin/post/get_object_short_link?__lang=zh_CN",{
        ...init,signal:controller.signal,body:JSON.stringify({exportId:id,nonceId:values[0],scene:40})});
      if(!res.ok || res.redirected || !allowed("wechat"))return "";
      const p=JSON.parse(await res.text());
      if([p?.errCode,p?.errcode,p?.baseResp?.ret,p?.ret,p?.code].some(v=>v!=null && v!==0 && v!=="0"))return "";
      const data=p?.data;
      if(!data || [data.objectId,data.exportId].some(key=>key!=null && key!==id) ||
        !allowed("wechat") || controller.signal.aborted)return "";
      return shortLink(data.shortUrl);
    }catch{return "";}
    finally{clearTimeout(timer);init.signal.removeEventListener("abort",stop);}
  }
  // Ask the official share viewer without carrying the creator's session.
  // Never fetch media, follow links, infer audit from plays or use private tokens.
  async function guestAccess(result,task,row,other,signal) {
    if(!allowed("wechat") || signal.aborted || result.state!=="matched" ||
       result.work_id!==task.work_id || row.objectId!==task.work_id ||
       result.post_evidence!=="posted_card" || result.audience!=="public" ||
       !["unknown","approved"].includes(result.review))return;
    const uri=/^https:\/\/(?:weixin\.qq\.com\/sph\/|channels\.weixin\.qq\.com\/finder-preview\/pages\/sph\?id=)([A-Za-z0-9_-]{4,180})$/.exec(result.url)?.[1];
    if(!uri)return;
    const timeout=new AbortController(),abort=()=>timeout.abort();
    const timer=setTimeout(abort,4500);
    signal.addEventListener("abort",abort,{once:true});
    const limited=feed=>!!feed && (feed.isPreview===true || feed.isPreview===1 || feed.flagMap?.Member ||
      feed.memberOnly || feed.isMemberOnly || (Number.isSafeInteger(feed.flag) && (feed.flag & (256|1024))));
    const check=async()=>{
      if(limited(row) || limited(other))return "preview_only";
      const res=await fetch("/finder-preview/api/feed/get_feed_info",{
        method:"POST", mode:"same-origin", credentials:"omit",referrerPolicy:"no-referrer",
        redirect:"error",cache:"no-store",signal:timeout.signal,
        headers:{"Content-Type":"application/json","Accept":"application/json"},
        body:JSON.stringify({baseReq:{generalToken:""},shortUri:uri})
      });
      if(!allowed("wechat") || timeout.signal.aborted || res.redirected)return "inconclusive";
      if(res.status===401 || res.status===403)return "auth_required";
      if(!res.ok || !/^application\/json\b/i.test(res.headers.get("content-type")||""))return "inconclusive";
      const body=JSON.parse(await res.text());
      const data=body?.data||body;
      if([body?.errCode,body?.code,data?.errCode].some(v=>v!=null && v!==0))return "inconclusive";
      if(data?.errMsg?.type || data?.isWarning || data?.error)return "inconclusive";
      const feed=data?.feedInfo;
      if(!feed)return "inconclusive";
      const id=feed.exportId || feed.objectId;
      if(id && id!==task.work_id)return "identity_mismatch";
      const description=clean(feed.description);
      const wanted=clean(task.description);
      const textMatches=wanted.length>=16 && description.includes(wanted);
      if(description && wanted.length>=16 && !textMatches)return "identity_mismatch";
      if(!id && !textMatches)return "inconclusive";
      if(limited(feed) || feed.trial || feed.payRequired)return "preview_only";
      if(feed.isPrivate || feed.isDeleted || feed.unavailable)return "unavailable";
      // Even a video entry is not proof of playback. Never return media URLs.
      const video=[feed.videoUrl,feed.h264VideoInfo?.videoUrl,feed.h265VideoInfo?.videoUrl];
      return feed.mediaType===4 && video.some(v=>typeof v==="string" && /^https:\/\/[^/]+\/.+/.test(v))
        ? "video_offered":"metadata_only";
    };
    let value;
    try{value=await check();}catch{value="inconclusive";}
    finally{clearTimeout(timer);signal.removeEventListener("abort",abort);}
    if(!allowed("wechat") || signal.aborted)return;
    if(["unavailable","identity_mismatch","preview_only"].includes(value)){
      result.visibility="unknown";
      result.detail=result.detail.replace("公开可见","权限设为公开，实际公开待核");
    }
    result.guest_access=value;
    result.detail+="，"+({
      auth_required:"匿名访问需要身份验证",metadata_only:"访客仅取得作品摘要",
      video_offered:"匿名访客可取得本条视频入口，未试播",preview_only:"含会员或预览限制",
      unavailable:"访客页面提示不可用",identity_mismatch:"访客内容不匹配",inconclusive:"未取得有效访客凭证"
    })[value];
  }
  async function inspect(hit,task,wx,id,init) {
    const {row,value}=hit;
    let primary=describe(row,value,wx,!!id,task);
    if(!wx || !value.startsWith("export/"))return primary;
    // Without a receipt ID, scan() reaches this point only after a complete
    // list and one exact title + body + time hit. Use that exact export ID in
    // this same read for the official share lookup and guest verification.
    const byId=!!id;
    if(!byId){
      id=value;
      task={...task,work_id:value};
    }
    const other=await supplement(id,init);
    let evidence=other || {};
    primary=describe(row,value,true,byId,task,evidence);
    if(!primary.url && !["removed","rejected","scheduled"].includes(primary.review) &&
        !["friends","private","restricted"].includes(primary.visibility)){
      const link=await creatorLink(row,other,id,init);
      if(link) {
        if (!allowed("wechat") || init.signal.aborted)return outcome("error","管理页已变化");
        // Keep independent row/list/short-link evidence together. A conflicting
        // valid URL on a second read must never override the first one.
        evidence={...evidence,creatorShortUrl:link};
      }
    }
    // The list response can precede hydration of the author card by seconds.
    // Re-read only the same local row, with no further network requests.
    for(const ms of [0,350,700,1100]){
      if(ms && typeof document==="undefined")break;
      if(ms)await new Promise(resolve=>setTimeout(resolve,ms));
      if(!allowed("wechat") || init.signal.aborted)return outcome("error","管理页已变化");
      primary=describe(row,value,true,byId,task,evidence);
      if(primary.url && primary.audience && (primary.review!=="unknown" || primary.published_at))break;
    }
    if(typeof document!=="undefined" && (!primary.url || !primary.audience)){
      const hint=await authorHints(row,value,task,init.signal).catch(()=>null);
      if(!allowed("wechat") || init.signal.aborted)return outcome("error","管理页已变化");
      if(hint && (hint.links.length || hint.labels.length))primary=describe(row,value,true,byId,task,evidence,hint);
    }
    await guestAccess(primary,task,row,other,init.signal);
    if(!allowed("wechat") || init.signal.aborted)return outcome("error","管理页已变化");
    return primary;
  }
  async function scan(task,signal) {
    const wx=task.platform==="wechat", id=task.work_id || "";
    const home=()=>!worker && !wx && task.platform==="bilibili" && !!safeId(id,false) &&
      window===window.top && location.origin==="https://member.bilibili.com" && /^\/platform\/home\/?$/.test(location.pathname);
    // Existing unrelated home tabs are not query targets. Only a list document
    // redirected in place or an extension-verified transition may use this path.
    if (!allowed(task.platform) && !(task.listRedirect===true && home())) return outcome("error","管理页不匹配");
    if (id && !safeId(id,wx)) return outcome("error","原作品编号格式不正确");
    if (!id && !(clean(task.title) && clean(task.description) && seconds(task.submitted_at)))
      return outcome("unknown","缺少作品编号及可唯一核对的原稿资料");
    if(worker && (!id || wx))return outcome("error","后台查询必须有原稿 BV 号");
    // Re-check the route inside the current document as well. The extension
    // worker that initiated this read can predate the document-bound bridge.
    let settled="";
    if(!wx && !worker && typeof document!=="undefined"){
      const listRoot=()=>location.origin==="https://member.bilibili.com" &&
        /^\/platform\/upload-manager\/?$/.test(location.pathname);
      for(let n=0;n<5;n++){
        const route=location.href;
        await new Promise(done=>setTimeout(done,650));
        if(signal.aborted)return outcome("error","管理页已变化");
        if(!allowed("bilibili") && !home()){
          if(listRoot())continue;
          return outcome("error","已离开 B 站稿件列表，未读取其他页面");
        }
        if(location.href===route){settled=route;break;}
      }
      if(!settled)return outcome("error","管理页已变化");
    }
    const current=()=>(allowed(task.platform) || (settled && home())) && (!settled || location.href===settled);
    const seen=new Set(), hits=[];
    let total;
    for (let page=1; page<=100; page++) {
      if (!current()) return outcome("error","管理页已变化");
      const path=wx ? "/cgi-bin/mmfinderassistant-bin/post/post_list?__lang=zh_CN" :
        "/x/web/archives?status=is_pubing,pubed,not_pubed&pn="+page+"&ps=20";
      const init={method:"GET",credentials:"same-origin",mode:"same-origin",cache:"no-store",redirect:"error",signal};
      if (wx) Object.assign(init,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({pageSize:10,currentPage:page,tabType:0})});
      if(worker)Object.assign(init,{mode:"cors",credentials:"include",referrerPolicy:"no-referrer"});
      const response=await fetch(worker?"https://member.bilibili.com"+path:path,init);
      if (!current()) return outcome("error","管理页已变化");
      if (response.status===401) return outcome("login_required","作者登录状态已失效");
      if (!response.ok || response.redirected) return outcome("error","作者列表请求失败");
      const payload=JSON.parse(await response.text(),(k,v,context)=>
        k==="objectId" && typeof v==="number" && /^\d+$/.test(context?.source) ? context.source : v);
      if(!current() || signal.aborted)return outcome("error","管理页已变化");
      const data=payload?.data, rows=wx ? data?.list : data?.arc_audits;
      if (Number(payload?.code)===-101 || /未登录|请登录|登录过期|登录失效|重新登录/.test(payload?.message || payload?.errMsg || ""))
        return outcome("login_required","请登录对应创作者账号");
      if (!Array.isArray(rows) || (wx ? [payload.errCode,payload.errcode,payload.baseResp?.ret,payload.ret,payload.code].some(n=>n!=null && n!==0 && n!=="0")
                                    : payload.code!==0)) return outcome("error","作者作品列表格式异常或未授权");
      for (const count of wx ? [data.total,data.totalCount] : [data.page?.count]) {
        if (count==null) continue;
        if (!/^\d+$/.test(String(count)) || !Number.isSafeInteger(Number(count)) || (total!=null && total!==Number(count)))
          return outcome("unknown","作品列表总数不一致");
        total=Number(count);
      }
      const flags=wx ? [data.hasMore,data.continueFlag].filter(f=>f!=null).map(String) : [];
      const more=flags.some(f=>/^(?:1|true)$/.test(f)), last=flags.some(f=>/^(?:0|false)$/.test(f));
      if ((more && last) || flags.some(f=>!/^(?:1|true|0|false)$/.test(f))) return outcome("unknown","作品分页标记不一致");
      for (const item of rows) {
        const row=wx ? item : item?.Archive;
        const value=safeId(wx ? row?.objectId : row?.bvid,wx);
        if (!value) return outcome("unknown","作品编号缺失或精度不足");
        if (seen.has(value)) return outcome("ambiguous","作品编号重复，列表可能已更新");
        seen.add(value);
        if (id ? id===value : fallback(row,task,wx)) hits.push({row,value});
      }
      if (hits.length>1) return outcome("ambiguous","同一时段存在多条同稿，无法确定作品");
      if (seen.size>total || (last && total!=null && seen.size!==total) || (more && seen.size===total))
        return outcome("unknown","作品分页数据不完整");
      const complete=last || total===seen.size;
      if (hits.length && (id || complete)){
        const reply=await inspect(hits[0],task,wx,id,init);
        if(!current() || signal.aborted)return outcome("error","管理页已变化");
        if(home())reply.detail+="，创作中心跳转后已按原 BV 号核对";
        return reply;
      }
      if (complete) return outcome("not_found","当前账号的作者列表未找到可核实的作品");
      if (!rows.length || (total==null && !more)) return outcome("unknown","作品列表分页未读全");
    }
    return outcome("unknown","作品列表超出核验范围");
  }
  globalThis.yxReadPublication=async task=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),worker?6500:18000);
    try {
      const reply=await scan(task,controller.signal);
      return {...reply,detail:reply.detail+"（本机核验）"};
    }
    catch { return outcome("error",controller.signal.aborted?"作者列表查询超时":"作者列表读取失败，无法核实"); }
    finally { clearTimeout(timer); }
  };
})();
