// Isolated top frame only. The author-list endpoint takes a POST for pagination.
// No page navigation, button clicks, editor mutation or arbitrary request URLs.
(() => {
  "use strict";
  if (window !== window.top || globalThis.__yingxuWechatVerifier0210) return;
  const allowed = () => location.origin === "https://channels.weixin.qq.com" &&
    /^\/platform\/post\/(create|list)\/?$/.test(location.pathname);
  if (!allowed()) return;
  globalThis.__yingxuWechatVerifier0210 = true;
  const compact = s => typeof s === "string" ? s.normalize("NFKC").replace(/[\s\u200B-\u200D\uFEFF]/gu, "") : "";
  function awaitingConfirmation(){
    if(typeof document==="undefined")return false;
    const roots=[document];
    for (const root of roots) {
      for(const modal of root.querySelectorAll('.weui-desktop-dialog,[role="dialog"]')){
        if(modal.getClientRects().length && /直接发表|确认发表|确认发布/.test(modal.innerText))return true;
      }
      for(const frame of root.querySelectorAll("wujie-app,iframe")){
        if(!frame.getClientRects().length)continue;
        const nested=frame.shadowRoot || frame.contentDocument;
        if(nested && !roots.includes(nested))roots.push(nested);
      }
    }
    return false;
  }
  const unknown = reason => ({state:"unknown", detail:("视频号只读核验，" + reason + "。未再次点击发表。").slice(0,140)});
  const seconds = n => {
    if (!/^\d{10}(?:\d{3})?$/.test(String(n))) return NaN;
    return Number(n) / (String(n).length === 13 ? 1000 : 1);
  };
  // Native IDs include "export/<base64url>". Keep the whole opaque ID, never
  // interpret it as a URL, and reject unrelated paths or malformed numbers.
  function safeID(n) {
    if (Number.isSafeInteger(n) && n > 0) return String(n);
    if (typeof n !== "string" || /^(?:0+|null|undefined|nan|-\d+)$/i.test(n)) return "";
    return /^(?:[A-Za-z0-9_-]{1,256}|export\/[A-Za-z0-9_-]{20,256})$/.test(n) ? n : "";
  }
  function titleOf(value) {
    if (Array.isArray(value)) {
      const titles = new Set(value.map(titleOf).filter(Boolean));
      return titles.size === 1 ? [...titles][0] : "";
    }
    return value && typeof value === "object" ? titleOf(value.shortTitle ?? value.title) : compact(value);
  }
  function statusOf(row) {
    // Never infer "public" from undocumented numeric platform codes.
    for (const v of [row.statusDesc,row.statusText,row.status]) {
      if (typeof v === "string" && /^(?:draft|unpublished|failed)$/i.test(v)) return "未发表";
      if (typeof v === "string" && /^(?:待发布|待发表|待审核|审核中|已提交审核|审核通过|已发布|已发表|已公开|公开|审核不通过|审核未通过|审核失败|不通过|未通过|发表失败|发布失败|仅自己可见|已删除|已下架|处理中|草稿|草稿箱|未发表|未发布|定时发表)$/.test(v)) return v;
    }
    return /^-?\d{1,6}$/.test(String(row.status)) ? "状态码" + row.status + "，审核结果待核" : "审核状态未明";
  }
  function matching(row, request) {
    const desc = row.desc ?? {};
    const title = titleOf(desc.shortTitle) || titleOf(row.shortTitle) || titleOf(desc.title) || titleOf(row.title);
    const text = compact(typeof desc === "string" ? desc : desc.description || row.description);
    const created = seconds(row.createTime);
    const inWindow = created >= request.time - 60 && created <= Math.max(request.time + 300,request.through || 0);
    // Platforms sometimes split topic chips out of the caption. A different
    // caption, conflicting visible topics or an old post cannot prove this click.
    const captionOK = [request.body,request.bodyWithTags].some(body => text === body || text === request.title + body);
    if (title !== request.title || !captionOK) return {related:title === request.title || captionOK};
    if (!Number.isFinite(created)) return {incomplete:true};
    if (!inWindow) return {related:true};
    const list = desc.media || row.media;
    if (Array.isArray(list) && list.length > 1) return {related:true};
    const media = list?.length === 1 ? list[0] : null;
    const length = Number(media?.videoPlayLen ?? media?.duration ?? row.duration);
    const duration = length >= 1000 && Math.abs(length / 1000 - request.duration) <= 1 ? length / 1000 : length;
    if (request.duration && duration > 0 && Math.abs(duration - request.duration) > 1) return {related:true};
    return {created,duration:request.duration && duration > 0 ? duration : 0,status:statusOf(row)};
  }
  async function verify(m, signal) {
    const title = compact(m.title), body = compact(m.description), time = seconds(m.submittedAt);
    const tags = Array.isArray(m.tags) ? m.tags : [];
    if (!title || !body || !Number.isFinite(time)) return unknown("缺少原短标题、正文或点击时间");
    const bodyWithTags = body + tags.map(t => "#" + compact(t).replace(/^#+/, "")).join("");
    const request = {title,body,bodyWithTags,time,duration:Number(m.duration),through:seconds(m.through)};
    const seen = new Set(), hits = [];
    let total, related = false, incomplete = false;
    for (let page = 1; page <= 100; page++) {
      if (!allowed()) return unknown("页面已离开视频号创作区");
      const response = await fetch("/cgi-bin/mmfinderassistant-bin/post/post_list?__lang=zh_CN", {
        method:"POST", credentials:"same-origin", redirect:"error", cache:"no-store", signal,
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({pageSize:10,currentPage:page,tabType:0})
      });
      if (!response.ok) return unknown("作品列表请求失败 HTTP " + response.status);
      // Use raw integer source for large objectIds. Never quote a rounded ID.
      const value = JSON.parse(await response.text(), (k,v,c) =>
        k === "objectId" && typeof v === "number" && /^\d+$/.test(c?.source) ? c.source : v);
      const data = value?.data;
      if (!Array.isArray(data?.list) || [value.errCode,value.errcode,value.baseResp?.ret,value.ret].some(n=>n!=null && n!==0 && n!=="0"))
        return unknown("平台未返回有效作者作品列表，请检查登录状态");
      for (const n of [data.totalCount,data.total]) {
        if (n == null) continue;
        if (!/^\d+$/.test(String(n)) || (total != null && total !== Number(n))) return unknown("作品总数变化或异常");
        total = Number(n);
      }
      const flags = [data.hasMore,data.continueFlag].filter(n=>n!=null).map(n=>String(n));
      const more = flags.some(n=>/^(1|true)$/.test(n)), last = flags.some(n=>/^(0|false)$/.test(n));
      if ((more && last) || flags.some(n=>!/^(0|1|true|false)$/.test(n))) return unknown("作品分页标记异常");
      for (const row of data.list) {
        const id = safeID(row?.objectId);
        if (!id || seen.has(id)) return unknown("作品编号缺失、精度不足或列表翻页重复");
        seen.add(id);
        const match = matching(row,request);
        if (match.created) hits.push({id,...match});
        if (match.incomplete) incomplete = true;
        if (match.related) related = true;
      }
      if (hits.length > 1) return unknown("同一时间段存在多条相符作品，无法唯一归属");
      if (seen.size > total || (last && total!=null && seen.size!==total) || (more && total===seen.size))
        return unknown("作品分页不完整");
      if (last || total === seen.size) {
        if (incomplete) return unknown("存在同稿记录缺少有效时间，无法唯一归属");
        if (!hits.length && awaitingConfirmation())return {...unknown("作品列表未匹配，原页仍显示发表确认弹窗"),empty:true};
        if (!hits.length) return unknown(related ? "候选作品未同时匹配短标题、全文、时间和可用时长" : "作品列表暂未找到匹配稿件");
        const {id,created,duration,status} = hits[0];
        const at = new Date((created+28800)*1000).toISOString().slice(0,19).replace("T"," ");
        const evidence = "短标题、全文和时间唯一匹配" + (duration ? "，时长" + duration + "秒" : "");
        const detail = "视频号作品ID " + id + "，" + status + "，北京时间" + at + "，" + evidence;
        const brief = "视频号作品ID " + id + "，" + status + "，唯一匹配";
        if (brief.length > 140) return unknown("匹配记录编号过长，不能完整回传");
        const rejected = /^(?:草稿|未发|待发|发表失败|发布失败|审核失败|审核不通过|审核未通过|不通过|未通过|已删除|已下架)/.test(status);
        return {state:rejected ? "unknown" : "verified",detail:detail.length <= 140 ? detail : brief};
      }
      if (!data.list.length || (total==null && !more)) return unknown("作品分页未读全，无法确认唯一性");
    }
    return unknown("作品列表超出核验范围");
  }
  chrome.runtime.onMessage.addListener((m,sender,respond) => {
    if (sender.id !== chrome.runtime.id || m?.namespace !== "yingxu-verify-wechat") return;
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),10000);
    verify(m,controller.signal)
      .catch(()=>unknown(controller.signal.aborted ? "作品列表核验超时" : "作品列表读取失败或响应格式异常"))
      .then(data=>respond({ok:true,data}))
      .finally(()=>clearTimeout(timer));
    return true;
  });
})();
