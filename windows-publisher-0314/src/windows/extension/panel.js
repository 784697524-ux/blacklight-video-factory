(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const platforms = {douyin:"抖音", kuaishou:"快手", wechat:"视频号", bilibili:"B 站"};
  const actions = {publish:"正式发布", upload:"上传与填表", query:"作品查询"};
  const stages = {
    loading:"上传中", prepared:"已上传", intent:"提交待确认", submitted:"已点提交", blocked:"执行受阻",
    unknown:"回执待核实", matched:"查到作品", not_found:"暂未查到", ambiguous:"无法唯一匹配",
    login_required:"需登录平台", error:"查询失败"
  };
  const reviews = {
    approved:"审核通过", pending:"审核中", processing:"处理中", scheduled:"定时待发布",
    rejected:"审核未通过", removed:"已下架或删除"
  };
  const visibility = {public:"公开", private:"仅自己可见", friends:"好友可见", restricted:"可见范围受限"};
  const label = (dict, key, fallback) => Object.hasOwn(dict, key) ? dict[key] : fallback;
  const node = (tag, text, className) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };

  // Use only reported work links. Never construct a share URL from a creator ID.
  const workURLs = {
    douyin:/^https:\/\/www\.douyin\.com\/video\/([1-9]\d{14,20})\/?$/,
    kuaishou:/^https:\/\/www\.kuaishou\.com\/short-video\/([\w-]{6,64})\/?$/,
    wechat:/^https:\/\/(?:weixin\.qq\.com\/sph\/|channels\.weixin\.qq\.com\/finder-preview\/pages\/sph\?id=)[\w-]{4,180}$/,
    bilibili:/^https:\/\/www\.bilibili\.com\/video\/(BV[\da-zA-Z]{10})\/?$/
  };
  function linkFrom(platform, record) {
    if (typeof record?.url !== "string" || record.guest_access === "identity_mismatch") return "";
    if (platform === "kuaishou" && /^\d+$/.test(record.work_id)) return "";
    const match = workURLs[platform].exec(record.url);
    return match && (!match[1] || !record.work_id || record.work_id === match[1]) ? match[0] : "";
  }

  function platformRow(platform, job) {
    const receipt = job.receipts?.[platform];
    const result = job.results?.[platform];
    const matched = result?.state === "matched";
    const state = result?.state || receipt?.state;
    const stage = label(stages, state, state ? "状态待核实" : "等待回执");
    const badge = node("span", stage, "badge");
    if (["blocked","error","login_required"].includes(state) ||
        (matched && ["rejected","removed"].includes(result.review))) badge.dataset.tone = "issue";
    else if (matched && result.review === "approved") badge.dataset.tone = "ok";
    else if (["intent","unknown","not_found","ambiguous"].includes(state)) badge.dataset.tone = "wait";
    const item = node("li");
    const head = node("div", null, "row");
    head.append(node("h3", platforms[platform]), badge);
    item.append(head);
    const facts = [];
    if (receipt && result) facts.push(label(stages, receipt.state, "回执待核实"));
    if (matched) {
      facts.push(label(reviews, result.review, "审核待核实"),
                 label(visibility, result.visibility, "可见范围待核实"));
    }
    if (facts.length) item.append(node("p", facts.join(" · "), "facts"));
    if (!matched && receipt?.detail && receipt.detail !== result?.detail) item.append(node("p", receipt.detail));
    if (result?.detail) item.append(node("p", result.detail));

    const submitted = receipt?.state === "submitted" ? receipt : null;
    const record = matched ? result : submitted;
    const url = linkFrom(platform, record);
    if (record?.work_id || url) {
      const meta = node("div", null, "row meta");
      if (record.work_id) meta.append(node("small", "作品 ID " + record.work_id));
      if (url) {
        const a = node("a", "查看作品 ↗");
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.setAttribute("aria-label", "查看" + platforms[platform] + "作品");
        meta.append(a);
      }
      item.append(meta);
    }
    return item;
  }

  let lastJob;
  function showJob(job) {
    const snapshot = JSON.stringify(job);
    if (snapshot === lastJob) return; // Keep keyboard focus and avoid duplicate live announcements.
    const keys = [...new Set(job?.platforms || [])].filter(k => Object.hasOwn(platforms, k));
    const rows = keys.map(k => platformRow(k, job));
    $("platforms").replaceChildren(...rows);
    $("idle").hidden = !!job;
    $("job").hidden = !job;
    $("action").textContent = label(actions, job?.action, "本机任务");
    $("title").textContent = job?.title || "视频任务";
    $("jobId").textContent = job?.id ? "任务 ID " + job.id : "";
    $("links").textContent = "作品链接 " + $("platforms").querySelectorAll("a").length + " / " + rows.length;
    lastJob = snapshot;
  }

  let paused, changing = false, requestId = 0;
  function status(title, tone) {
    if ($("status").textContent !== title) $("status").textContent = title;
    $("status").dataset.tone = tone;
  }
  function render(data) {
    paused = data.paused;
    $("toggle").textContent = paused ? "恢复接单" : "暂停接单";
    status(paused ? "已暂停接单" : data.connected ? "本机已绑定" : "本机未连接",
           paused || !data.connected ? "wait" : "ok");
    $("version").textContent = data.version ? "v" + data.version : "";
    $("note").textContent = data.note || "";
    $("note").hidden = !data.note;
    $("warning").hidden = true;
    showJob(data.job || null);
  }

  async function update(op) {
    if (changing) return;
    const current = ++requestId;
    if (op !== "status") {
      changing = true;
      $("toggle").disabled = true;
    }
    try {
      const {id:windowId} = await chrome.windows.getCurrent();
      if (current !== requestId) return;
      const reply = await chrome.runtime.sendMessage({namespace:"yx-local-panel", op, windowId});
      if (current !== requestId) return;
      if (!reply?.ok || typeof reply.data?.paused !== "boolean") {
        throw new Error(reply?.error || "未收到本机状态");
      }
      render(reply.data);
    } catch (error) {
      if (current !== requestId) return;
      paused = undefined;
      status("本机状态待核实", "issue");
      $("note").hidden = true;
      $("warning").textContent = String(error.message || error) +
        ($("job").hidden ? "" : "。下方保留上次回执。");
      $("warning").hidden = false;
    } finally {
      if (current === requestId) {
        changing = false;
        $("toggle").disabled = typeof paused !== "boolean";
      }
    }
  }
  $("toggle").addEventListener("click", () => {
    if (typeof paused === "boolean") update(paused ? "resume" : "pause");
  });
  update("status");
  setInterval(() => update("status"), 2000);
})();
