// Local RPA tasks share one editor lock and an immutable per-platform run key.
export const platforms = {
  douyin:   ["抖音","creator.douyin.com","/creator-micro/content/upload","/creator-micro/content/post","/creator-micro/content/post/video"],
  kuaishou: ["快手","cp.kuaishou.com","/article/publish/video"],
  wechat:   ["视频号","channels.weixin.qq.com","/platform/post/create"],
  bilibili: ["B 站","member.bilibili.com","/platform/upload/video/frame"]
};
export const states = {loading:"正在填表或上次填表中断", prepared:"已填表，未提交", intent:"提交状态待查",
  unknown:"结果待查，勿重投", submitted:"已点击提交，待平台确认", blocked:"需检查原页"};
export const limit = 256 * 1024 ** 2;
export function requireThat(test, error) { if (!test) throw new Error(error); }
export function editorURL(key) {
  const [,host,path] = platforms[key];
  return "https://" + host + path;
}
export function matches(key, url) {
  try {
    const u = new URL(url), [,host,...paths] = platforms[key];
    return !u.username && !u.password && u.origin === "https://" + host &&
      paths.includes(u.pathname.replace(/\/$/, ""));
  } catch { return false; }
}
export async function digest(value) {
  const data = typeof value === "string" ? new TextEncoder().encode(value) : await value.arrayBuffer();
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))]
    .map(x => x.toString(16).padStart(2,"0")).join("");
}
export function taskFrom(data, keys) {
  const mode = data.promotion?.mode || "none";
  const raw = mode === "none" ? "" : mode === "location" && !data.promotion.id ? data.promotion.name : data.promotion.id;
  const isName = mode === "location" && typeof raw==="string" && raw.trim() && !/^\d+$/.test(raw);
  const promotion = isName ? {mode,id:"",name:raw.trim()} : {mode,id:raw};
  requireThat(["product","location","none"].includes(mode), "挂载方式无效。");
  if (mode !== "none" && keys.includes("douyin")) {
    requireThat(typeof raw === "string" && (isName ?
      raw.length<=100 && !/[\r\n]/.test(raw) && !/^[0-9\s-]+$/.test(raw) :
      /^\d{6,25}$/.test(raw)), "请填写完整的商品编号、门店名或位置编号。");
  }
  if(mode==="location" && raw && !isName && data.promotion.name) promotion.name=data.promotion.name;
  if(mode==="product") for(const k of ["search","name","promotion_title"]) {
    const v=data.promotion[k];
    if(v) {
      requireThat(typeof v==="string" && [...v].length<=(k==="promotion_title"?10:k==="name"?160:120), "团购内容长度超限。");
      promotion[k]=v;
    }
  }
  if(mode==="product") for(const k of ["price","stores"]){
    const v=data.promotion[k];
    if(v==null)continue;
    requireThat(typeof v==="string" && (k==="price" ? /^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(v) && Number(v)>0 :
      /^[1-9][0-9]*$/.test(v)),"商品价格或门店数格式错误。");
    promotion[k]=v;
  }
  const tags = [...new Set((data.tags||[]).map(t => t.replace(/^[#＃]+/, "").trim()).filter(Boolean))];
  requireThat(tags.length <= 20 && tags.every(t => t.length <= 60), "话题请控制在 20 个以内，每个不超过 60 字。");
  return {title:(data.title||"").trim(), description:(data.description||"").trim(), tags, aiGenerated:data.aiGenerated === true,
    category:(data.category||"").trim(), promotion};
}
export function forPlatform(task, key) {
  return {...task, category:key==="bilibili" ? task.category : "",
    promotion:key==="douyin" ? task.promotion : {mode:"none", id:""}};
}
export function identify(row) {
  return "yxpost:run:" + row.platform + ":" + row.run;
}

// A host or browser failure after the intent can never grant another click.
export async function submitOnce(row, io) {
  requireThat(Number.isInteger(row.tab) && row.run && row.local && row.state==="prepared",
    "当前平台尚未准备好。");
  const current=(await io.all())[identify(row)];
  requireThat(current?.local && current.state==="prepared" && current.tab===row.tab && current.fp===row.fp,
    "本次指令已经执行或编辑页已变化。");
  await io.precheck(row);
  await io.save({...row,state:"intent"});
  let state = "unknown";
  let detail;
  try {
    row.submittedAt=Math.floor(Date.now()/1000);
    const attempt = await io.click(row);
    if (row.platform === "kuaishou" && attempt?.clicked && attempt.reason === "kuaishou_topic_limit") {
      detail = "快手页面提示话题超过 4 个，投稿受阻，请核对原稿";
    } else if (attempt?.clicked === true && attempt.proof) {
      state = "submitted";
      detail = attempt.proof;
    } else if (attempt?.clicked === true) {
      detail = attempt.hint || "已点击一次，尚未收到平台投稿确认";
    } else if(attempt?.hint) {
      detail = attempt.hint;
    }
  } catch { /* Navigation can close the message port after the actual click. */ }
  const result = detail ? {...row, state, detail} : {...row, state};
  await io.save(result);
  return result;
}
