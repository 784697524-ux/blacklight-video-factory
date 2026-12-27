// The only confirmation path is bound to the original, freshly clicked document.
import {matches,requireThat as check} from "./publish.js";

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function pin(tab) {
  const page=await chrome.tabs.get(tab);
  check(!page.pendingUrl && !page.discarded && matches("wechat",page.url),"原视频号页面已变化");
  const [frame]=await chrome.scripting.executeScript({
    target:{tabId:tab,frameIds:[0]},files:["wechat-confirm.js"]
  });
  check(frame?.frameId===0 && frame.documentId,"未确认原视频号文档");
  return {tabId:tab,documentIds:[frame.documentId]};
}
async function invoke(target,task,run=null){
  const [frame]=await chrome.scripting.executeScript({
    target,func:(copy,id)=>id===null ? globalThis.yxWechatConfirm.inspect(copy) :
      globalThis.yxWechatConfirm.commit(copy,id),args:[task,run]
  });
  check(frame?.frameId===0 && frame.documentId===target.documentIds[0] && frame.result,
    "视频号确认窗口已切换");
  return frame.result;
}
// Only invoked after a genuine primary submit. Loading the helper, probing
// a tab, filling, verifying or checking a receipt cannot activate it.
export async function armWechat(row){
  const target=await pin(row.tab);
  return async function afterPrimary(){
    const until=Date.now()+8000;
    do{
      const {ready}=await invoke(target,null);
      if(ready)return invoke(target,null,row.run); // one commit only
      await pause(200);
    }while(Date.now()<until);
  };
}
