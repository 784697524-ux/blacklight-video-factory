// Isolated world. The authorized submit path supplies the run identifier.
// No listeners: merely loading this file never authorizes or clicks anything.
(() => {
  "use strict";
  if (window !== window.top || globalThis.yxWechatConfirm ||
      location.origin !== "https://channels.weixin.qq.com") return;
  const runs=new Set(), used=new WeakSet();
  const dialogSelector='.weui-desktop-dialog,[role="dialog"],[role="alertdialog"],dialog[open]';
  const normalize=x=>String(x??"").normalize("NFKC").replace(/[\u200b\uFEFF]/g,"").trim().replace(/\s+/gu," ");
  const compact=x=>normalize(x).replace(/\s/gu,"");
  const read=e=>e.innerText??e.textContent;
  const text=e=>compact(read(e));
  const visible=(e,background=false)=>{
    if(!e.isConnected || !e.getClientRects().length || e.closest("[hidden]") ||
       (!background && e.closest('[aria-hidden="true"],[inert]')))return false;
    const style=e.ownerDocument.defaultView.getComputedStyle(e);
    return style.visibility==="visible" && style.display!=="none" &&
      e.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true})!==false;
  };
  function check(ok,reason){if(!ok)throw new Error(reason);}
  function roots(){
    const result=[document];
    for(const root of result)for(const host of root.querySelectorAll("wujie-app,iframe")){
      if(!visible(host,true))continue;
      const child=host.shadowRoot || host.contentDocument;
      if(!child || result.includes(child))continue;
      if(child.defaultView && child.defaultView.origin!==location.origin)continue;
      result.push(child);
    }
    return result;
  }
  const one=(list,message)=>{check(list.length===1,message);return list[0];};
  function resolve(task){
    check(location.origin==="https://channels.weixin.qq.com" && /^\/platform\/post\/create\/?$/.test(location.pathname),
      "视频号原创作页已变化");
    const allRoots=roots();
    const all=selector=>allRoots.flatMap(root=>[...root.querySelectorAll(selector)]);
    const boxes=all(dialogSelector).filter(el=>visible(el));
    const dialog=one(boxes.filter(el=>!boxes.some(other=>other!==el && el.contains(other))),
      boxes.length?"存在多个视频号弹窗":"未发现视频号发表确认弹窗");
    check(!used.has(dialog),"本次弹窗已经处理");
    const wording=text(dialog);
    check(wording.includes("声明原创的视频有机会获得广告分成") &&
      !/验证码|扫码|授权|协议|签署|风险|违规|付费|封禁|实名|验证身份|确认删除|转账/.test(wording) &&
      !dialog.closest("nav,a,[contenteditable=true],.input-editor"),"不是指定的原创广告分成提醒");
    const buttons=[...dialog.querySelectorAll('button,[role="button"],.weui-desktop-btn')].filter(e=>visible(e));
    const exact=word=>one(buttons.filter(e=>text(e)===word),"无法唯一定位「"+word+"」");
    const target=exact("直接发表");
    exact("声明原创"); // Presence is evidence of the dialog type only.
    check(!target.form && !target.disabled && !target.closest('a,label,[disabled],[aria-disabled=true],[aria-busy=true],.weui-desktop-btn_disabled,.is-disabled,.declare-original-checkbox') &&
      (!target.ariaLabel || compact(target.ariaLabel)==="直接发表") &&
      (!target.getAttribute("aria-label") || compact(target.getAttribute("aria-label"))==="直接发表") &&
      target.ownerDocument.defaultView.getComputedStyle(target).pointerEvents!=="none","直接发表按钮当前不可用");
    const picked='input:checked,[aria-checked=true],[aria-pressed=true],[aria-selected=true],[data-selected=true]';
    const declarations=all('.declare-original-checkbox,[aria-label="声明原创"],[aria-label="原创声明"]');
    check(!declarations.some(el=>el.matches(picked) || el.querySelector(picked) ||
      el.classList.contains("checked") || el.classList.contains("is-checked")), "原稿已勾选原创，未操作");
    for(const el of all("label,[role=checkbox],[role=switch],.weui-desktop-checkbox,span")){
      if(dialog.contains(el) || !visible(el,true))continue;
      if(text(el)==="已声明原创")throw Error("原稿已声明原创，未操作");
      if(!["声明原创","原创声明"].includes(text(el)))continue;
      const group=el.closest("label,[role=checkbox],[role=switch],.weui-desktop-checkbox")||el.parentElement;
      check(!group || !(group.matches(picked) || group.control?.checked || group.querySelector(picked)),"原稿已选原创声明，未操作");
    }
    if(task!=null){
      check(typeof task.title==="string" && normalize(task.title) && typeof task.description==="string" &&
        normalize(task.description) && Array.isArray(task.tags||[]),"缺少原稿短标题或正文");
      const fields=css=>all(css).filter(el=>!el.closest(dialogSelector) && visible(el,true));
      const title=one(fields('input[placeholder*="短标题"]'),"无法核对视频号原稿短标题");
      const desc=one(fields(".input-editor"),"无法核对视频号原稿正文");
      check(title.getRootNode()===desc.getRootNode() && normalize(title.value)===normalize(task.title),"短标题与原稿不符");
      const normalizeCaption=s=>normalize(s).replace(/\s*#\s*/gu,"#");
      const expected=[task.description,...(task.tags||[]).map(t=>"#"+normalize(t).replace(/^#+/,""))].join(" ");
      check(normalizeCaption(read(desc))===normalizeCaption(expected),"正文或话题与原稿不符");
      if(task.aiGenerated===true){
        const ai=one(fields(".post-with-mark-tag .mark-tag-select .select-display"),"无法核对视频号 AI 标注");
        check(ai.getRootNode()===desc.getRootNode() && !ai.closest('[aria-expanded=true]') &&
          ["含AI生成内容","含有AI生成内容"].includes(text(ai)),"AI 标注与原稿不符");
      }
    }
    return {dialog,target};
  }
  function inspect(task){
    try{resolve(task);return {ready:true};}
    catch(e){return {ready:false,reason:e.message};}
  }
  function commit(task,runId){
    try{
      check(typeof runId==="string" && runId.trim() && !runs.has(runId),"缺少确认编号或本次已尝试");
      const {dialog,target}=resolve(task);
      // Consume permission before dispatch, including synchronously reentrant listeners.
      runs.add(runId);used.add(dialog);
      target.click();
      return {clicked:true};
    }catch(e){return {clicked:false,reason:e.message};}
  }
  globalThis.yxWechatConfirm=Object.freeze({inspect,commit});
})();
