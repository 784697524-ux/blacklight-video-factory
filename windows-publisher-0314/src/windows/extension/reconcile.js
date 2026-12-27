// The Channels work-list reader has no submit operation.
import {resultPage} from "./recovery.js";
import {matches} from "./publish.js";

const readable=tab=>tab && !tab.pendingUrl && !tab.discarded &&
  (matches("wechat",tab.url)||resultPage("wechat",tab.url));
const uncertain=detail=>({state:"unknown",detail:"视频号只读核验 · "+detail+"，未重投"});
export async function readWechat(tab,task) {
  const page=await chrome.tabs.get(tab);
  if(!readable(page))return uncertain("原页尚未就绪");
  await chrome.scripting.executeScript({target:{tabId:tab,frameIds:[0]},files:["verify-wechat.js"]});
  const {title,description,tags,submittedAt,duration,through}=task;
  let timer;
  const response=await Promise.race([
    chrome.tabs.sendMessage(tab,{namespace:"yingxu-verify-wechat",title,description,tags,submittedAt,duration,through},{frameId:0}),
    new Promise(resolve=>{timer=setTimeout(()=>resolve(null),12000);})
  ]).finally(()=>clearTimeout(timer));
  const result=response?.data;
  if(response?.ok && ["verified","unknown"].includes(result?.state) && typeof result.detail==="string")
    return {state:result.state,detail:result.detail.slice(0,160),empty:result.empty===true};
  return uncertain("作品列表响应异常");
}
