// Isolated-world content script. One run owns one top-level editor until reload.
// Re-injecting the extension must never install a second submit handler.
(() => {
  "use strict";
  const build=chrome.runtime.getManifest?.().version || "offline";
  if (window !== window.top || globalThis.__yingxuPublisherV2===build) return;
  globalThis.__yingxuPublisherV2 = build;

  const documentId=crypto.randomUUID();
  const editors = {
    douyin: {
      origin: "https://creator.douyin.com",
      paths: ["/creator-micro/content/upload", "/creator-micro/content/post", "/creator-micro/content/post/video"],
      account: '.creator-header .nickname,[class*="header"] [class*="user-name"]',
      title: 'input[placeholder*="作品标题"]',
      desc: '[contenteditable=true][data-slate-editor=true],.zone-container.editor-kit-container[contenteditable=true][data-placeholder*="作品简介"]',
      buttons: ["发布"], ai: ["内容由AI生成"], declaration: ["添加自主声明", "自主声明", "作品声明"],
    },
    kuaishou: {
      origin: "https://cp.kuaishou.com", paths: ["/article/publish/video"],
      account: ".header-user .user-name,.user-info .user-name",
      title: null, desc: '#work-description-edit,div[contenteditable=true][class*="_description_"]',
      submit: 'div[class*="_edit-section-btns_"] div[class*="button-primary"]',
      buttons: ["发布", "发布作品", "立即发布"], ai: ["内容为AI生成", "内容由AI生成"], declaration: ["作者声明"],
    },
    wechat: {
      origin: "https://channels.weixin.qq.com", paths: ["/platform/post/create"],
      account: ".finder-nickname,.finder-name,.account-info .account-name",
      title: 'input[placeholder*="短标题"]', desc: ".input-editor",
      buttons: ["发表", "立即发表"], ai: ["含AI生成内容", "含有AI生成内容"], declaration: ["视频标注"],
    },
    bilibili: {
      origin: "https://member.bilibili.com", paths: ["/platform/upload/video/frame"],
      account: ".user-info .uname,.bcc-header .user-name",
      title: 'input[placeholder*="请输入稿件标题"]',
      desc: '.ql-editor:not(.ql-clipboard),textarea[placeholder*="简介"]',
      submit: '.submit-add,.submit-btn,.submit-button,.submit-panel .bcc-button--primary',
      buttons: ["立即投稿"], ai: ["含有AI生成内容", "含AI生成内容", "内容由AI生成"], declaration: ["创作声明"],
    },
  };
  const modalSelector = '[role=dialog],[role=alertdialog],dialog[open],iframe[src*="qrcode"],.weui-desktop-dialog,.semi-modal-content,.ant-modal';
  const menuSelector = '[role=listbox],[role=menu]:not(nav [role=menu]):not(aside [role=menu]):not(.vertical-menu),.semi-select-dropdown,.ant-select-dropdown,.bcc-select-list,.weui-desktop-dropdown__list';
  const optionSelector = '[role=option],[role=menuitem],.semi-select-option,.ant-select-item-option,.bcc-option,.weui-desktop-dropdown__list-ele';
  const rowSelector = ".semi-form-field,.ant-form-item,.form-item,.weui-desktop-form__control-group,.bcc-form-item";
  const toggleSelector = 'input[type=checkbox],input[type=radio],[role=checkbox],[role=radio],[role=switch]';
  // Channels renders its own editor either inside an open Wujie root or in a
  // visible same-origin frame. Do not search arbitrary frames or other sites.
  function editorRoots() {
    const roots = [document];
    if (location.origin !== editors.wechat.origin) return roots;
    // Newer layouts can put the editor frame under a visible Wujie
    // shadow host rather than in the top document. No cross-origin access.
    for (let i=0;i<roots.length;i++) {
      for(const host of roots[i].querySelectorAll("wujie-app,iframe")){
        if (!visible(host))continue;
        let inner;
        if(host.matches("wujie-app"))inner=host.shadowRoot;
        else {
          inner=host.contentDocument;
          if(inner?.defaultView?.origin!==location.origin ||
              !inner.querySelector('wujie-app,iframe,.input-editor,input[placeholder*="短标题"],.vertical-cover-wrap,input[type=file][accept*="video"]'))continue;
        }
        if(inner && !roots.includes(inner)) roots.push(inner);
      }
    }
    return roots;
  }
  const all = (css, root = document) => css ? (root===document ?
    editorRoots().flatMap(r=>[...r.querySelectorAll(css)]) : [...root.querySelectorAll(css)]) : [];
  const norm = s => String(s ?? "").replace(/[\u200b\ufeff]/g, "").trim().replace(/\s+/g, " ");
  const text = e => norm(e?.innerText ?? e?.textContent);
  const value = e => e?.matches("input,textarea,select") ? norm(e.value) : text(e);
  const visible = e => !!(e?.isConnected && e.getClientRects().length &&
    !e.closest('[hidden],[aria-hidden=true]') && getComputedStyle(e).visibility === "visible" &&
    e.checkVisibility?.({checkOpacity: true, checkVisibilityCSS: true}) !== false);
  const active = e => !e.disabled && !/(?:^|[_ -])disabled(?:$|[_ -])/i.test(e.className) && !e.closest('[disabled],[inert],[aria-disabled=true],.is-disabled,.semi-button-disabled') &&
    !e.closest('.weui-desktop-btn_disabled') && getComputedStyle(e).pointerEvents !== "none";
  const checked = e => e?.checked === true || ["aria-selected", "aria-checked", "aria-pressed"].some(k => e?.getAttribute(k) === "true");
  const shown = (css, root) => all(css, root).filter(visible);
  const dialogs = () => shown(modalSelector).filter(e => !e.parentElement?.closest(modalSelector));
  const files = new Map(), buffers = new Map(), hashes = new WeakMap();
  let run = null;

  function ensure(ok, reason) {
    if (!ok) throw Error(reason);
  }

  function unique(elements, name, optional = false) {
    const nodes = [...new Set(elements)];
    if (optional && !nodes.length) return null;
    ensure(nodes.length === 1, name + "无法唯一确认（找到 " + nodes.length + " 项）");
    return nodes[0];
  }

  function labels(words, root = document) {
    return all("button,label,span,div,p,dt,li,[role=button],[role=option],[role=status]", root).filter(e =>
      words.includes(norm(e.textContent)) && visible(e) && !e.closest("a,[contenteditable],textarea") &&
      words.includes(text(e)) &&
      ![...e.children].some(c => visible(c) && words.includes(text(c))));
  }

  function page(platform, editor = true) {
    const p = editors[platform];
    ensure(location.origin === p?.origin, "已离开绑定平台");
    if (editor) ensure(p.paths.includes(location.pathname.replace(/\/$/, "")), "请使用该平台的视频发布页");
    return p;
  }

  function identity(p) {
    const selectors = [p.account, ".account-info .name", ".user-info .nickname", "[data-current-account]"];
    for (const header of ["header", "[role=banner]", ".creator-header", ".header-user"]) {
      for (const name of [".user-name", ".user-nickname", ".account-name", "[data-account-name]"]) {
        selectors.push(header + " " + name);
      }
    }
    const names = shown(selectors.join(","))
      .filter(e => !e.closest([modalSelector, menuSelector, "[contenteditable],textarea"].join(",")))
      .map(e => e.innerText.trim())
      .filter(n => n && n.length <= 64 && !/退出登录|切换账号|账号管理|^登录$|^个人中心$|^创作者中心$|https?:|[\r\n]/.test(n));
    return new Set(names).size === 1 ? names[0] : null;
  }

  async function sha(file) {
    if (hashes.has(file)) return hashes.get(file);
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
    hashes.set(file, hex);
    return hex;
  }

  const reopen = "无法确认此页的原片，请保留原稿并选择新的空白发布页。";
  async function channelOriginalFile(meta) {
    if(!meta || !/^[a-f0-9]{64}$/.test(meta.sha256) || !Number.isSafeInteger(meta.size) ||
      meta.size<=0 || meta.size>256*1024**2 || !/\.mp4$/i.test(meta.name))return null;
    const video=preview(),src=srcOf(video);
    if(!src?.startsWith('blob:'+location.origin+'/') || video.error || video.readyState<1)return null;
    const response=await fetch(src);
    if(!response.ok)return null;
    const blob=await response.blob();
    if(blob.size!==meta.size || await sha(blob)!==meta.sha256)return null;
    ensure(srcOf(preview())===src,"核对期间视频预览变化，未接管");
    const input=unique(inputs(true).filter(e=>!e.files.length),"视频号保留的上传框",true);
    if(!input)return null;
    return {input,file:new File([blob],meta.name,{type:'video/mp4'}),preview:src,hadInput:false,
      channelBound:{src,sha:meta.sha256,root:field(editors.wechat.desc)?.getRootNode()}};
  }
  async function reusable(m, p) {
    if (m.direct === true) {
      ensure(!run?.preparing && !dialogs().length, "创作页正在处理或有弹窗，请按平台提示完成");
      ensure(/^[a-f0-9]{64}$/.test(m.resumeSha), "缺少本次原片指纹");
      if (run?.file && hashes.get(run.file)===m.resumeSha && !run.changed &&
          (run.input?.isConnected && run.input.files[0]===run.file ||
           run.preview && srcOf(preview())===run.preview)) return run;
      for (const input of inputs(true)) {
        const file = input.files[0];
        if (input.files.length===1 && file.size<=256*1024**2 && await sha(file)===m.resumeSha &&
            input.isConnected && input.files[0]===file) return {input,file,hadInput:true,preview:srcOf(preview())};
      }
      if(m.platform==='wechat' && m.resumeMeta)return channelOriginalFile(m.resumeMeta);
      return null;
    }
    if (!m.resumeSha) {
      ensure(!run, "本页已有任务，请回到原稿或选择新的空白发布页。");
      ensureBlank(p);
      return null;
    }
    ensure(/^[a-f0-9]{64}$/.test(m.resumeSha), "续填文件指纹错误");
    if (run) {
      ensure(!run.preparing && run.id === m.runId && run.platform === m.platform &&
        run.phase !== "attempted" && run.phase !== "receive", "请核查原页的上传或提交状态。");
      guard();
      if (run.file) {
        ensure(hashes.get(run.file) === m.resumeSha, reopen);
        const attached = run.input?.isConnected && run.input.files[0] === run.file;
        ensure(attached || (run.preview && srcOf(preview()) === run.preview), reopen);
        videoState();
        return run;
      }
    }
    // After extension reload a real retained file is required. A filename cannot bind a draft.
    const loaded = inputs(true).filter(e => e.files.length);
    if (loaded.length) {
      const input = unique(loaded, "已选视频");
      const file = input.files[0];
      ensure(input.files.length === 1 && file.size <= 256 * 1024 ** 2 && await sha(file) === m.resumeSha &&
        input.isConnected && input.files[0] === file && !dialogs().length, reopen);
      return {input, file, hadInput: true, preview: srcOf(preview())};
    }
    ensureBlank(p);
    return null;
  }

  async function start(m) {
    const p = page(m.platform);
    ensure(typeof m.runId === "string" && m.runId, "任务标识无效");
    const same = await reusable(m, p);
    const account = m.expected || null;
    ensure(!account || identity(p) === account, "账号不匹配或无法读取");
    if (!m.direct && same === run && run) ensure(run.account === account, "续填账号与原稿不符");
    run?.listeners?.abort();
    files.clear();
    buffers.clear();
    run = {direct:m.direct===true,observed:m.direct ? null : same?.observed || identity(p), id: m.runId, platform: m.platform, p, account, url: location.href, phase: "receive", checks: [],
      resumeSha: m.resumeSha, resume: !!same, input: same?.input, file: same?.file,
      preview: same?.preview, hadInput: same?.hadInput, written: same?.written || new Map(),
      covers: same?.covers || new Map(), verifiedPoi: same?.verifiedPoi, channelStart:same?.channelStart,
      channelBound:same?.channelBound};
    if(m.ownedDraft===true && m.platform==="bilibili") {
      ensure(same && same.input?.isConnected && same.input.files[0]===same.file,
        "原任务视频指纹失效，未接管原稿");
      run.biliFresh=true;
    }
    watchChanges();
    return account;
  }

  function guard() {
    const p = page(run.platform);
    if (run.url !== location.href) {
      // Douyin can switch an empty upload form to a post editor in the same document.
      ensure(run.phase === "upload" && run.platform === "douyin" &&
        new URL(run.url).pathname.replace(/\/$/, "") === p.paths[0] &&
        p.paths.slice(1).includes(location.pathname.replace(/\/$/, "")),
      "发布页面或草稿地址发生变化，请在原页核对");
      run.url = location.href;
    }
    const observed=run.direct ? null : identity(p);
    if(!run.account && observed){
      ensure(!run.observed || run.observed===observed,"创作页登录账号已变化，须核对原稿。");
      run.observed=observed;
    }
    ensure(!run.account || observed === run.account, "本次账号已变化或不能唯一回读，请在原页核对");
    ensure(!run.changed, "视频或封面已更换，请核对原稿");
    ensure(!run.externalSubmit, "原页已尝试手动发布，请查原回执，勿重复提交");
    return p;
  }

  function bind(m) {
    ensure(run && run.id === m.runId && m.platform === run.platform, "任务未绑定到本发布页");
    return guard();
  }

  // Poll only for absence or pending state. Never retry a click, ambiguous match or authorization failure.
  async function wait(read, timeout, reason) {
    const end = Date.now() + timeout;
    do {
      guard();
      const result = read();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 200));
    } while (Date.now() < end);
    throw Error(typeof reason==="function" ? reason() : reason);
  }

  function click(el, purpose) {
    guard();
    ensure(visible(el) && active(el) && !el.closest("a,[type=submit],[contenteditable]") &&
      !el.closest("button:not([type])[form],form button:not([type])") &&
      !run.p.buttons.includes(text(el.closest(buttonSelector()))), purpose + "控件无法安全点击");
    if(typeof el.click==="function")el.click();
    else el.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,view:window}));
  }

  function begin(m) {
    ensure(["video", "coverV", "coverH"].includes(m.slot) && !buffers.has(m.slot) && !files.has(m.slot), "素材槽位无效或重复");
    ensure(Number.isSafeInteger(m.size) && m.size > 0 && m.size <= 1024 ** 3, "文件需在 1 字节到 1 GB 之间");
    const video = m.slot === "video";
    const ext = video ? /\.(mp4|mov|m4v|webm|avi|mkv|mpeg|mpg)$/i : /\.(jpg|jpeg|png|webp)$/i;
    ensure(typeof m.name === "string" && !/[\\/\0]/.test(m.name) && ext.test(m.name) &&
      (!m.type || m.type === "application/octet-stream" || m.type.startsWith(video ? "video/" : "image/")), "文件类型与素材槽位不匹配");
    ensure(!m.sha256 || /^[a-f0-9]{64}$/i.test(m.sha256), "文件指纹格式无效");
    buffers.set(m.slot, {parts: [], length: 0, size: m.size, name: m.name, type: m.type || "", sha256: m.sha256});
    return true;
  }

  function chunk(m) {
    const b = buffers.get(m.slot);
    ensure(b && !b.sealed && (m.offset === undefined || m.offset === b.length), "文件分块顺序错误");
    ensure(typeof m.chunk === "string" && m.chunk.length > 0 && m.chunk.length <= 6 * 1024 ** 2, "文件分块过大或为空");
    const bytes = atob(m.chunk);
    ensure(bytes.length && b.length + bytes.length <= b.size, "文件长度异常");
    const data = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; ++i) data[i] = bytes.charCodeAt(i);
    b.parts.push(data);
    b.length += data.length;
    return true;
  }

  async function end(m) {
    const b = buffers.get(m.slot);
    ensure(b && !b.sealed && b.length === b.size, "文件传输不完整");
    b.sealed = true;
    const file = new File(b.parts, b.name, {type: b.type});
    b.parts = [];
    if (b.sha256) {
      ensure(await sha(file) === b.sha256.toLowerCase(), "素材 SHA-256 不一致，未上传");
    }
    if (m.slot === "video" && run.resumeSha) ensure(await sha(file) === run.resumeSha, reopen);
    ensure(buffers.get(m.slot) === b, "本次传输已取消");
    files.set(m.slot, file);
    buffers.delete(m.slot);
    return true;
  }

  function inputs(video, root) {
    const match = video ? /video\/|\.(mp4|mov|m4v|webm)/i : /image\/|\.(jpg|jpeg|png|webp)/i;
    return all('input[type=file]', root).filter(e => {
      if (e.disabled) return false;
      if (!video || e.accept.trim()) return match.test(e.accept);
      if (e.closest(modalSelector+',.single-cover-uploader-wrap,[class*=cover],[class*=Cover]')) return false;
      if (location.origin===editors.kuaishou.origin)
        return e.matches('div.progress-div [class^="upload-btn-input"]') || !!e.closest('[class*="_upload-btn"]');
      if (location.origin===editors.wechat.origin)
        return !!e.closest('[class*="video-upload"],[class*="upload-video"],.media-upload,.media-uploader') ||
          (e.getRootNode()!==document && !!e.getRootNode().querySelector('.input-editor,input[placeholder*="短标题"]'));
      return false;
    });
  }

  function videoInput() {
    const candidates = inputs(true);
    if (run.platform === "bilibili" && candidates.length > 1) {
      const upload = candidates.filter(e => e.closest(".bcc-upload-wrapper") &&
        !e.closest(modalSelector + ",[hidden],[aria-hidden=true]") && visible(e.closest(".bcc-upload-wrapper")));
      if (upload.length) return unique(upload, "B站视频上传入口");
    }
    return unique(candidates, "视频上传入口", true);
  }

  function attach(slot, input) {
    guard();
    const f = files.get(slot);
    ensure(f && input.isConnected && !input.files.length, "上传控件已有素材、已失效或传输未完成");
    const dt = new DataTransfer();
    dt.items.add(f);
    input.files = dt.files;
    ensure(input.files.length === 1 && input.files[0] === f, "原片文件回读失败");
    const record = {name: f.name, size: f.size};
    // Capture subsequent changes, even if the platform clears its native input on upload.
    run.transferring = input;
    try {
      input.dispatchEvent(new Event("input", {bubbles: true}));
      input.dispatchEvent(new Event("change", {bubbles: true}));
    } finally {
      run.transferring = null;
    }
    files.delete(slot);
    return record;
  }

  function field(selector) {
    return unique(shown(selector), "文案控件", true);
  }

  function fill(e, v) {
    guard();
    ensure(visible(e) && active(e) && !e.readOnly, "无法写入字段");
    if (e.matches("input,textarea")) {
      const proto = e.matches("input") ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(proto, "value").set.call(e, v);
      e.dispatchEvent(new InputEvent("input", {bubbles: true, inputType: "insertText", data: v}));
      e.dispatchEvent(new Event("change", {bubbles: true}));
    } else {
      ensure(e.isContentEditable, "该字段无法编辑");
      e.focus();
      const root = e.getRootNode();
      const selection = root.getSelection?.() || e.ownerDocument.getSelection();
      selection.selectAllChildren(e);
      ensure(root.activeElement === e && e.ownerDocument.execCommand("insertText", false, v), "编辑器拒绝写入，请在原页核对");
    }
    ensure(value(e) === norm(v), "文案回读不一致，请核对原稿");
  }

  function rowFor(node, selector) {
    let row = node.parentElement;
    for (let i = 0; i < 5 && row && !row.matches("body,form,main,html"); i++, row = row.parentElement) {
      if (row.querySelector(selector)) return row;
    }
    return null;
  }

  // Read actual control state; text in a popup, placeholder or the caption is not a selection.
  function toggle(node) {
    if (run.platform==="bilibili" && node.closest('button[aria-pressed]')) return node.closest('button[aria-pressed]');
    const label = node.closest("label," + toggleSelector);
    if (label?.matches(toggleSelector)) return label;
    if (label?.control?.matches(toggleSelector)) return label.control;
    if (!label && node.parentElement?.matches("body,form,main")) return null;
    return unique(all(toggleSelector, label || node.parentElement), "声明控件", true);
  }

  function selectedLabel(words) {
    const rows = labels(words).filter(e => !e.closest([modalSelector, menuSelector, optionSelector].join(",")));
    return rows.filter(e => {
      const control = toggle(e);
      if (control) return checked(control);
      const selected = e.closest('[aria-selected=true],[aria-checked=true],[class*="selectBox-"] [class*="selectText-"],.semi-select-selection-text,.ant-select-selection-item,.weui-desktop-dropdown__value,.bcc-select-input-wrap,[data-selected=true]');
      if (selected && !selected.closest('[aria-expanded=true]')) return true;
      const row = e.closest(rowSelector) || e.parentElement;
      return row && !row.matches("body,form,main") && labels(run.p.declaration, row).length === 1 &&
        !e.closest('[class*="placeholder"],[class*="Placeholder"]') && !shown('[aria-expanded=true],input:not([readonly])', row).length;
    });
  }

  function aiReady() {
    const p = run.p;
    const conflicts = labels(["声明原创", "原创声明", "已声明原创"]).filter(e => checked(toggle(e)));
    ensure(!conflicts.length, "当前页面已选原创声明，请先人工核对");
    return selectedLabel(p.ai).length === 1 && labels(p.ai).length === 1;
  }

  async function markChannelAI(box) {
    const root = box.getRootNode();
    const menu = ".mark-tag-options,.mark-tag-select [role=listbox],.mark-tag-select [role=menu]";
    const controls = () => {
      const select = unique(shown(".post-with-mark-tag .mark-tag-select"), "视频标注栏", true);
      if (!select) return {};
      ensure(select.getRootNode()===root && field(run.p.desc)?.getRootNode()===root &&
        !select.closest(modalSelector+",[contenteditable],nav,a"), "视频标注栏不属于当前编辑器");
      return {select, display:unique(shown(".select-display",select),"视频标注值",true)};
    };
    const matches = el => run.p.ai.includes(text(el).replace(/\s/g,""));
    const original = () => all(".declare-original-checkbox input:checked").length ||
      labels(["声明原创","原创声明","已声明原创"]).some(n=>checked(toggle(n)));
    const verify = () => {
      const {select,display} = controls();
      return !!display && !dialogs().length && !shown(menu).length && !original() &&
        ![select,display].some(n=>n.getAttribute("aria-expanded")==="true") && matches(display);
    };
    if (verify()) return verify;
    const {display} = controls();
    ensure(display && !original() && !dialogs().length && !shown(menu+","+menuSelector).length,
      "请先核对视频标注菜单和原创声明");
    click(display,"选择视频标注");
    const option = await wait(()=>{
      ensure(!dialogs().length && !original(), "视频标注时出现其他弹窗或原创声明");
      const {select,display:current} = controls();
      const panels=shown(menu);
      const panel = unique(panels.filter(e=>!panels.some(p=>p!==e && p.contains(e))),"视频标注菜单",true);
      if (!current || !panel) return;
      const refs = [select,current].flatMap(e=>["aria-controls","aria-owns"].map(a=>e.getAttribute(a)||""))
        .join(" ").split(/\s+/).filter(Boolean);
      const owner = panel.closest(".mark-tag-select,.post-with-mark-tag");
      const labelled = panel.getAttribute("aria-labelledby")?.split(/\s+/) || [];
      const relation = ids => ids.some(id=>id && [select,current].includes(root.getElementById(id)));
      ensure(panel.getRootNode()===root && !panel.closest("[contenteditable],a,nav,textarea") &&
        (!owner || owner===select || owner===select.closest(".post-with-mark-tag")) &&
        (!refs.length || refs.some(id=>root.getElementById(id)===panel)) &&
        (!labelled.length || relation(labelled)) &&
        (refs.length || labelled.length || owner && owner.contains(select)) &&
        !shown(menuSelector).some(other=>other!==panel && !panel.contains(other)),
        "无法确认视频标注菜单归属");
      const rows=shown(".mark-tag-option,[role=option],[role=menuitem]",panel);
      const items=rows.length ? rows : labels(run.p.ai,panel);
      return unique(items.filter(n=>
        !n.closest("a,[contenteditable],.declare-original-checkbox") &&
        !/原创|协议|转载|不含|无需|非AI/.test(text(n).replace(/\s/g,"")) &&
        (matches(n) || (n.firstElementChild && visible(n.firstElementChild) &&
          matches(n.firstElementChild) && !norm(n.firstChild?.nodeValue)))),
        "AI 标注",true);
    },8000,"平台未显示可确认的 AI 标注");
    click(option,"选择 AI 标注");
    await wait(verify,6000,"AI 标注未生效，请核对平台声明");
    return verify;
  }

  // Kuaishou uses a portalled Ant list. Its aria-controls may point to a
  // hidden accessibility mirror, not to the visible clickable rows.
  const ksCompact = s => norm(s).normalize("NFKC").replace(/[\s\u200c\u200d]/g,"").toUpperCase();
  const ksAiNames = new Set(["内容为AI生成","内容由AI生成","含AI生成内容","含有AI生成内容",
    "包含AI生成内容","AI生成内容","内容为人工智能生成","内容由人工智能生成"]);
  const ksAiName = s => ksAiNames.has(ksCompact(s));
  const ksAiConflict = s => /原创|协议|授权|不含|非AI|并非|未使用|无需|不涉及/.test(ksCompact(s));
  function ksAiLabel(label) {
    // The same custom option can render both a title and a help paragraph
    // in the menu and again in the selected value.
    return !ksAiConflict(text(label)) && (ksAiName(text(label) || label.getAttribute("title")) ||
      (visible(label.firstElementChild) && !norm(label.firstChild?.nodeValue) &&
        ksAiName(text(label.firstElementChild))));
  }
  const ksSelect = ".ant-select,select,[role=combobox]";
  const ksUnrelated = "a,nav,aside,[contenteditable],textarea,[type=submit],[inert],"+modalSelector;
  const ksMenus = () => shown(".ant-select-dropdown,[role=listbox]").filter(e =>
    !e.closest(".ant-select-dropdown-hidden,"+ksUnrelated) && !e.parentElement.closest(".ant-select-dropdown,[role=listbox]"));
  function ksAiField() {
    const eligible = el => !el.closest(ksUnrelated+","+menuSelector);
    const outer = el => eligible(el) && !el.parentElement.closest(ksSelect);
    const heads = all("label,span,div,p,dt,strong").filter(e =>
      e.textContent.length<=24 && /^(?:\*)?作者声明:?$/.test(ksCompact(e.textContent)) && eligible(e) && visible(e));
    const head = unique(heads.filter(e=>!heads.some(c=>c!==e && e.contains(c))),"快手作者声明标题",true);
    const row = head && (head.closest(".ant-form-item,.form-item") || rowFor(head,ksSelect));
    const boxes = row ? shown(ksSelect,row).filter(outer) :
      shown(ksSelect).filter(el=>outer(el) && el.getAttribute("aria-label")==="作者声明");
    if (boxes.length) return unique(boxes,"快手作者声明栏");
    // Older forms use an explicit native checkbox or radio instead of a menu.
    return unique(shown("label,[role=radio],[role=checkbox]",row || document).filter(el=>
      eligible(el) && ksAiName(text(el)) && toggle(el) && !el.parentElement.closest("label,[role=radio],[role=checkbox]")),
      "快手 AI 声明控件",true);
  }

  function ksAiOpen(box) {
    return !!box && (box.matches(".ant-select-open,[aria-expanded=true]") ||
      !!box.querySelector("[aria-expanded=true]"));
  }

  function ksAiSelected() {
    const box=ksAiField();
    if (!box || dialogs().length || ksAiOpen(box) || ksMenus().length) return false;
    ensure(!labels(["声明原创","原创声明","已声明原创"]).some(e=>checked(toggle(e))),
      "已勾选原创声明，请核对原稿");
    if (box.matches("select")) {
      const selected=box.options[box.selectedIndex];
      return !box.multiple && !!selected?.selected && ksAiName(text(selected));
    }
    if (!box.matches(ksSelect)) return checked(toggle(box));
    const values=shown(".ant-select-selection-item,.ant-select-selection-selected-value,[data-selected=true]",box)
      .filter(e=>!e.closest(menuSelector+",[class*=placeholder]"));
    if (!values.length && box.matches("input[readonly]")) return ksAiName(value(box));
    return values.length===1 && ksAiLabel(values[0]);
  }

  function ksAiChoice(row) {
    if (!active(row) || row.closest(ksUnrelated+",.ant-select-item-option-disabled") ||
        ksAiConflict(text(row))) return false;
    return ksAiLabel(row.querySelector(".ant-select-item-option-content") || row);
  }

  async function markKuaishouAI() {
    const initial=await wait(()=>ksAiField(),10000,"快手未找到作者声明栏");
    if(ksAiSelected())return ksAiSelected;
    ensure(!dialogs().length && active(initial) && !initial.matches(".ant-select-disabled"),
      "快手声明栏不可操作或有弹窗");
    if(initial.matches("select")){
      ensure(!initial.multiple,"快手声明选择框有多项");
      const item=unique([...initial.options].filter(o=>!o.disabled && !o.closest("optgroup[disabled]") &&
        ksAiName(text(o))),"快手 AI 声明");
      initial.selectedIndex=item.index;
      initial.dispatchEvent(new Event("change",{bubbles:true}));
    }else if(!initial.matches(ksSelect)){
      const control=toggle(initial);
      ensure(!control.disabled && !control.indeterminate && !checked(control),"快手 AI 声明状态不明确");
      click(initial,"快手 AI 声明");
    }else{
      const target=box=>box?.querySelector(".ant-select-selector,.ant-select-container") || box;
      const opening=()=>ksMenus().length || ksAiOpen(ksAiField());
      if(!opening()){
        const elem=target(initial);
        ensure(visible(elem) && active(elem) && !elem.closest("button,form [type=submit],"+ksUnrelated),
          "快手声明入口不可操作");
        elem.scrollIntoView?.({block:"center",inline:"nearest"});
        guard();
        for(const kind of ["mousedown","mouseup"]){
          if(!elem.isConnected) break;
          elem.dispatchEvent(new MouseEvent(kind,{button:0,buttons:kind==="mousedown"?1:0,bubbles:true,cancelable:true}));
        }
        // Some builds open on click. Never toggle an already opened menu shut.
        await new Promise(resolve=>setTimeout(resolve,250));
        guard();
        if(!opening() && !dialogs().length && !ksAiSelected() && target(ksAiField())===elem)
          click(elem,"快手作者声明");
      }else{
        ensure(ksAiOpen(initial),"快手有其他下拉框未关闭");
      }
      let detail="作者声明菜单未展开";
      const item=await wait(()=>{
        ensure(!dialogs().length,"快手声明时出现其他弹窗");
        const box=ksAiField();
        if(!box)return;
        const panels=ksMenus();
        const links=[box,...all("[aria-controls],[aria-owns]",box)].flatMap(n=>
          ["aria-controls","aria-owns"].map(k=>n.getAttribute(k)||"")).join(" ").split(/\s+/).filter(Boolean);
        const owners=links.map(id=>document.getElementById(id)).filter(Boolean);
        const panel=unique(panels.filter(p=>!links.length || owners.some(o=>p===o || p.contains(o) || o.contains(p))),
          "快手作者声明菜单",true);
        if(!panel){
          detail=panels.length?"菜单与作者声明栏不匹配":"作者声明菜单未展开";
          return;
        }
        // Ant sometimes clips, rather than hides, the mirror listbox. Its
        // [role=option] children can have client rects and duplicate real items.
        const ant=shown(".ant-select-item-option,.ant-select-dropdown-menu-item",panel);
        const choices=(ant.length ? ant : shown("[role=option]",panel)).filter(e=>{
          if(e.closest('[aria-hidden=true],[hidden],.ant-select-item-option-hidden'))return false;
          const list=e.closest("[role=listbox]");
          if(!list)return true;
          const style=getComputedStyle(list);
          return !((style.height==="0px" || style.width==="0px") && /hidden|clip/.test(style.overflow));
        });
        detail="作者声明菜单内未找到可选 AI 项（可见选项 "+choices.length+"）";
        return unique(choices.filter(ksAiChoice),"快手 AI 声明选项",true);
      },10000,()=>detail);
      click(item,"快手 AI 声明选项");
    }
    await wait(ksAiSelected,8000,()=>ksAiOpen(ksAiField()) || ksMenus().length ?
      "快手声明菜单未关闭，未继续封面操作":"快手作者声明栏没有回显 AI 选项");
    return ksAiSelected;
  }

  async function markAI(readOnly=false) {
    if(run.platform==="kuaishou")return markKuaishouAI();
    const {ai, declaration} = run.p;
    // These two editors display their selection outside the option text.
    // Read the committed display only. Open menus are not confirmation.
    const wx = run.platform === "wechat";
    const native = wx ? ".post-with-mark-tag .mark-tag-select" :
      run.platform === "bilibili" ? ".statement-content .bcc-select" : null;
    const box = native && unique(shown(native), "平台声明栏", true);
    if (box && wx) return markChannelAI(box);
    if (box) {
      const display = ".bcc-select-input-wrap input[readonly]";
      const current = () => unique(shown(native), "B站声明栏",true);
      const options = () => {
        const container=current();
        if (!container) return [];
        const input=container.querySelector(display);
        const links=[container,input].flatMap(el=>["aria-controls","aria-owns"].map(k=>el?.getAttribute(k)||""));
        const linked=links.join(" ").split(/\s+/).filter(Boolean).map(id=>document.getElementById(id))
          .filter(el=>el && visible(el) && !el.closest('a,nav,[contenteditable],.video-human-type'));
        return [...new Set([container,...linked].flatMap(root=>shown(".bcc-option",root)))];
      };
      const read = () => unique(shown(display,current() || box), "声明回读",true);
      const isAI = el => ai.includes(value(el).replace(/\s/g,""));
      const verify = () => current() && !options().length && isAI(read()) &&
        !labels(["声明原创","原创声明","已声明原创"]).some(n=>checked(toggle(n))) &&
        !shown(".declare-original-checkbox input:checked").length;
      if (readOnly || verify()) return verify;
      ensure(!shown(".declare-original-checkbox input:checked").length,"请先核对已选的原创声明");
      if (!options().length) click(read()?.parentElement, "选择创作声明");
      const option = await wait(()=>unique(options().filter(isAI),
        "AI 标注",true),4000,"平台未显示 AI 标注");
      click(option,"选择 AI 标注");
      await wait(verify,4000,"AI 标注未生效，请核对平台声明");
      return verify;
    }
    if (readOnly) return aiReady;
    if (aiReady()) return;
    let item = unique(labels(ai), "AI 声明选项", true);
    if (!item) {
      const heading = unique(labels(declaration), "AI 声明入口");
      const selector = '[role=combobox],.semi-select,.ant-select,.weui-desktop-dropdown,.bcc-select,select' +
        (run.platform === "douyin" ? ',[class*="selectBox-"]' : "");
      const row = rowFor(heading, selector);
      const field = row && unique(shown(selector, row).filter(e => !e.parentElement.closest(selector)), "声明选择框", true);
      const open = field || heading;
      if (open.matches("select")) {
        const option = unique([...open.options].filter(o => ai.includes(text(o)) && !o.disabled), "AI 声明");
        ensure(active(open), "AI 声明不可选");
        open.value = option.value;
        open.dispatchEvent(new Event("change", {bubbles: true}));
        const verify = () => visible(open) && open.selectedOptions.length === 1 && open.selectedOptions[0] === option;
        ensure(verify(), "AI 声明回读失败");
        return verify;
      }
      click(open, "声明");
      item = await wait(() => {
        const dialog=run.platform==="douyin" && unique(dialogs(),"声明弹窗",true);
        return unique(labels(ai,dialog || document),"AI 声明选项",true);
      }, run.platform==="douyin"?12000:6000, "未显示 AI 声明选项");
    }
    const modal = unique(dialogs(), "平台弹窗", true);
    if (modal) {
      ensure(run.platform === "douyin" && modal.contains(item) && /请选择声明类型|自主声明/.test(text(modal)) &&
        !/协议|授权|扫码|实名|验证码|同意|原创/.test(text(modal)), "声明弹窗需人工核对");
    }
    const control = toggle(item);
    if (control) {
      ensure(!control.disabled && !control.indeterminate, "AI 声明控件不可用");
      if (!checked(control)) click(item.closest("label") || item, "AI 声明");
    } else {
      const option = item.closest(optionSelector);
      ensure(option && option.closest(menuSelector) && !modal, "无法核对 AI 声明控件");
      click(option, "AI 声明选项");
    }
    if (modal) {
      await wait(() => checked(control) || (control && control.closest("label.semi-radio-checked")), 3500, "声明未勾选");
      click(unique(shown("button", modal).filter(e => text(e) === "确定"), "声明确认按钮"), "声明确认");
    }
    await wait(() => !dialogs().length && aiReady(), 8000, "未回读到已选的 AI 声明，请在原页核对");
  }

  // Old editors name the pair 动画 / 综合. The flat editor has a single
  // 动画 tile. Never select another parent's 综合, or use a substring match.
  const animationPath = s => /^动画(?:[·・/>＞→-]?综合|[（(]综合[)）])$/.test(s.replace(/\s/g,""));
  function categoryChoice(options,name,flat=false) {
    const exact=options.filter(o=>text(o)===name);
    if(!exact.length && flat && name==="美食探店")return unique(options.filter(o=>text(o)==="美食" &&
      o.matches(".drop-list-v2-item-cont .item-cont-main") &&
      !o.closest("[aria-haspopup],[aria-expanded],.has-children,[data-children]")),"美食分区",true);
    if(exact.length || !animationPath(name))return unique(exact,"指定分区",true);
    const matches=options.filter(o=>animationPath(text(o)) ||
      (text(o)==="综合" && o.closest("optgroup")?.label==="动画"));
    if(matches.length)return unique(matches,"指定分区",true);
    if(flat)return unique(options.filter(o=>text(o)==="动画" &&
      o.matches(".drop-list-v2-item-cont .item-cont-main") &&
      !o.closest("[aria-haspopup],[aria-expanded],.has-children,[data-children]")),"动画分区",true);
  }
  async function category(name,readOnly=false) {
    const scope = '[class*="category"],[class*="partition"],[class*="typeid"],.type-content,.video-human-type,[data-category],[data-field=tid],[data-field=category]';
    const native = unique(shown("select").filter(e => e.matches('select[name=tid],select[aria-label="分区"]') ||
      e.closest(scope)), "B站分区选择框", true);
    if (native) {
      ensure(active(native) && !native.multiple, "B站分区选择框需人工核对");
      const options=()=>[...native.options].filter(o=>!o.disabled && !o.closest("optgroup[disabled]"));
      const option = categoryChoice(options(),name);
      ensure(option,"未找到指定分区");
      const verify = () => visible(native) && native.options[native.selectedIndex] === option &&
        categoryChoice(options(),name)===option;
      if(readOnly)return verify;
      if (!verify()) {
        native.selectedIndex = option.index;
        native.dispatchEvent(new Event("change", {bubbles: true}));
        await wait(verify, 3000, "B站分区回读不一致");
      }
      return verify;
    }
    const control = () => unique(shown('.bcc-select,.select-controller,[role=combobox]').filter(e =>
      (e.closest(scope) || e.getAttribute("aria-label") === "分区") && !e.parentElement.closest('.bcc-select,.select-controller,[role=combobox]')),
      "B站分区", true);
    if (control()) {
      let chosen=readOnly && control().closest(".video-human-type") &&
        ((animationPath(name) && text(control())==="动画") || (name==="美食探店" && text(control())==="美食"))
        ? text(control()) : name;
      const verify = () => {
        const c = control();
        if (!c || c.getAttribute("aria-expanded") === "true" || shown(menuSelector).length) return false;
        const selected = shown(".select-controller-val,.select-item-cont-inserted,.bcc-select-input-text,.selected-label,.category-name,[data-selected-label],input[readonly]", c);
        const ok=selected.length ? selected.every(e => value(e) === chosen) : value(c) === chosen;
        if(ok)run.categoryName=chosen;
        return ok;
      };
      if(readOnly)return verify;
      if (!verify()) {
        const c = control();
        ensure(!shown(menuSelector).length && !shown("input:not([readonly])", c).length, "B站分区菜单需在原页核对");
        click(c, "B站分区");
        const option = await wait(() => {
          const target = control();
          const list = target?.getAttribute("aria-controls") || target?.getAttribute("aria-owns");
          const local = target?.closest(scope);
          const menu = list ? document.getElementById(list) : local;
          if(!menu)return;
          const nodes=shown(optionSelector+",.drop-list-v2-item-cont .item-cont-main",menu);
          const leaves=nodes.filter(e=>!nodes.some(o=>o!==e && e.contains(o)));
          return categoryChoice(leaves,name,!!target?.closest(".video-human-type"));
        }, 4000, "未找到与分区菜单关联的准确选项");
        chosen=text(option);
        run.categorySelection={chosen,option:option.outerHTML.slice(0,1600),parent:option.parentElement.outerHTML.slice(0,12000)};
        if(targetFlatOption(option)) {
          option.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,cancelable:true,view:window}));
          option.dispatchEvent(new MouseEvent("mouseup",{bubbles:true,cancelable:true,view:window}));
        }
        if(!verify())click(option, "指定分区");
        await wait(verify, 4000, "B站分区未能回读");
      }
      return verify;
    }
    const row = () => unique(labels([name]).filter(e => e.closest(scope)), "B站分区", true);
    const verify = () => {
      const item = row();
      return item && (checked(toggle(item)) || item.closest('[aria-selected=true],.active,.selected,[data-selected=true]'));
    };
    if(readOnly)return verify;
    if (!verify()) {
      const item = row();
      ensure(item, "未找到指定的 B站分区，请在原页选择");
      click(item, "B站分区");
      await wait(verify, 4000, "B站分区选择未能回读");
    }
    return verify;
  }

  const targetFlatOption=e=>e.matches('.drop-list-v2-item-cont .item-cont-main');

  async function bilibiliTags(tags,readOnly=false) {
    // Suggestions can use the same label markup as selected chips. An input
    // echo, suggestion, or truncated prefix alone is never a saved tag.
    const suggestions = '[role=listbox],[role=option],.tag-recommend,.tag-suggest,.tag-suggestions,.recommend-tag,.label-suggest';
    const chips = () => shown("#tag-container .label-item-v2-content").filter(el=>!el.closest(suggestions));
    const clean = s => norm(s).replace(/^[#＃]\s*/, "").replace(/[\u2060\u200e]/g,"");
    const name = el => {
      const displayed = clean(text(el));
      if (!/(?:…|\.{3})$/.test(displayed)) return displayed;
      const prefix = displayed.replace(/(?:…|\.{3})$/, "");
      const full = clean(el.title || el.closest(".label-item-v2-container")?.title);
      return prefix && full.startsWith(prefix) && full.length > prefix.length ? full : displayed;
    };
    tags=tags.map(clean);
    ensure(tags.every(Boolean) && new Set(tags).size===tags.length,"B站标签为空或重复，未投稿");
    // Placeholder text is a hint, not a stable identifier: it disappears
    // on focus and the editor sometimes replaces the input mid-composition.
    const current = () => {
      const candidates=shown("#tag-container input").filter(el=>
        ["text","search"].includes(el.type) && !el.readOnly &&
        !el.closest(".label-item-v2-container,"+suggestions));
      const named=candidates.filter(el=>/enter|回车/i.test(el.placeholder));
      return unique(named.length ? named : candidates,"B站标签输入框",true);
    };
    const has = tag => chips().some(el=>name(el)===tag);
    const verify = () => {
      const names=chips().map(name);
      return names.length===tags.length && tags.every(t=>names.includes(t)) && !value(current()) && !problem();
    };
    const problem=()=>{
      const message=shown('#tag-container .error,.bcc-message-error,[role=alert]')
        .map(text).find(s=>/标签.{0,12}(?:不符合|重复|超出|过长|上限|不可用|违规|不允许)|最多.{0,8}个标签/.test(s));
      return message?.slice(0,60);
    };
    if(readOnly)return verify;
    // Only replace automatic defaults on a newly uploaded, originally empty
    // form. Never delete chips in an existing draft or a resumed upload.
    for (let n=0;n<10;n++) {
      const extra=chips().find(el=>!tags.includes(name(el)));
      if (!extra) break;
      const chip=extra.closest(".label-item-v2-container");
      ensure(run.biliFresh && chip && shown(".label-item-v2-content",chip).length===1,
        "B站原稿已有其他标签，请在原页核对");
      const count=chips().length;
      click(unique(shown(".close",chip),"B站自动标签移除按钮"),"移除自动标签");
      await wait(()=>chips().length<count,2000,"B站自动标签没有移除");
    }
    ensure(chips().every(el=>tags.includes(name(el))),"B站带入其他标签，请在原页核对");
    const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    const setTag=(el,s)=>{
      guard();
      ensure(current()===el && active(el) && !el.form && !dialogs().length,"B站标签输入框已变化");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,s);
      el.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:s?"insertText":"deleteContentBackward",data:s||null}));
      if(current()===el && value(el)===s && (!s || !has(s))){
        guard();
        el.dispatchEvent(new Event("change",{bubbles:true}));
      }
    };
    for (const tag of tags) {
      if (has(tag)) continue;
      const deadline=Date.now()+6000;
      let writes=0, owned=null, action="";
      while(!has(tag) && Date.now()<deadline){
        guard();
        ensure(!dialogs().length,"B站有弹窗，未操作标签");
        const input=current();
        if(!input || !active(input)){
          await pause(100);
          continue;
        }
        ensure(!input.form,"B站标签框绑定表单，未发送回车");
        ensure(!value(input) || value(input)===tag, "B站标签栏有其他手动输入，保留原值");
        input.focus();
        if(current()!==input || document.activeElement!==input){
          await pause(80);
          continue;
        }
        if(!value(input)){
          if(writes>=3)break;
          writes++;owned=input;
          setTag(input,tag);
        }
        // Wait for Vue to apply the value before committing. A redraw may
        // replace or clear the control. Only the text write can be retried.
        await pause(150);
        if(has(tag))break;
        const live=current();
        if(live!==input || !active(live) || !value(live) || document.activeElement!==live)continue;
        guard();
        ensure(!live.form && !dialogs().length && value(live)===tag, "B站标签重绘后内容不符，保留原值");
        // Some autocomplete widgets accept a selected option only. Use
        // exactly one commit method and only an explicitly bound listbox.
        const list=document.getElementById(live.getAttribute("aria-controls") || live.getAttribute("aria-owns") || "");
        if(visible(list) && list.matches('[role=listbox]')){
          const option=unique(shown('[role=option]',list).filter(el=>clean(text(el))===tag),"B站匹配标签",true);
          if(option){
            action="点选";
            click(option,"B站精确标签");
            break;
          }
        }
        const selected=document.getElementById(live.getAttribute("aria-activedescendant")||"");
        ensure(!visible(selected) || clean(text(selected))===tag,"B站高亮候选与标签「"+tag+"」不符，未发送回车");
        const key={key:"Enter",code:"Enter",keyCode:13,which:13,bubbles:true,cancelable:true};
        action="回车";
        live.dispatchEvent(new KeyboardEvent("keydown",key));
        await Promise.resolve();
        guard();
        if(!has(tag) && live.isConnected && current()===live && document.activeElement===live &&
            !live.form && active(live) && !dialogs().length && value(live)===tag) live.dispatchEvent(new KeyboardEvent("keyup",key));
        break;
      }
      let confirmedAt=0,cleared=false;
      await wait(()=>{
        const hint=problem();
        ensure(!hint,"B站标签「"+tag+"」校验提示："+hint);
        const names=chips().map(name);
        ensure(new Set(names).size===names.length,"B站出现重复标签，未投稿");
        if(!names.includes(tag)){confirmedAt=0;return false;}
        confirmedAt ||= Date.now();
        const input=current();
        // Some versions leave the exact text behind after adding the chip.
        // Only clear our own unchanged input once, never a replacement field.
        if(input && value(input)){
          ensure(value(input)===tag,"B站标签栏有其他手动输入，保留原值");
          if(!cleared && input===owned && Date.now()-confirmedAt>=600){
            cleared=true;setTag(input,"");
          }
          return false;
        }
        return Date.now()-confirmedAt>=150;
      }, 8000, ()=>{
        const why=has(tag)?"已显示，输入框未清空":!action?"输入框未稳定":action+(value(current())?"后仍在输入框":"后未出现已选标签");
        return "B站未确认标签「"+tag+"」："+why+"（已识别 "+chips().length+"/"+tags.length+"），未投稿";
      });
    }
    ensure(verify(), "B站标签回读不一致");
    return verify;
  }

  // The two buttons have the same caption. Bind each physical control to its
  // nearest labelled card first, then resolve the action *inside* that card.
  const coverWords = ["选择封面", "编辑封面", "修改封面", "更换封面", "重新选择封面"];
  function coverDirection(node) {
    const t = (text(node)+" "+(node.getAttribute("aria-label")||"")).replace(/\s/g,"").replace(/：/g,":");
    const v = /竖(?:版|向)?封面/.test(t), h = /横(?:版|向)?封面/.test(t);
    if (!v && !h && !t.includes("封面")) return "";
    const portrait = v || /(?:^|\D)3:4(?!\d)/.test(t);
    const landscape = h || /(?:^|\D)4:3(?!\d)/.test(t);
    return portrait && landscape ? "both" : portrait ? "coverV" : landscape ? "coverH" : "";
  }

  function coverCard(slot, word) {
    const candidates = [];
    const controls = shown("[class*=coverControl]");
    const captions = labels(coverWords);
    const paired = new Set();
    // Some editors use four siblings rather than two wrapper cards. Require
    // complete alternating action/label pairs, with strictly opposite labels.
    function flatPair(parent) {
      const parts = [...parent.children].filter(visible).map(el => ({
        el, dir: coverDirection(el), action: captions.some(c=>el.contains(c))
      })).filter(c=>c.dir || c.action);
      if (parts.length!==4 || parts.some(c=>!!c.dir===c.action)) return null;
      const offset = parts[0].action ? 0 : 1;
      if (!parts[offset].action || !parts[offset+2].action) return null;
      const a = parts[1-offset].dir, b = parts[3-offset].dir;
      if (!["coverV","coverH"].includes(a) || !["coverV","coverH"].includes(b) || a===b) return null;
      return parts[offset+(a===slot ? 0 : 2)].el;
    }
    for (const seed of [...controls,...captions]) {
      if (seed.closest(modalSelector + ",[contenteditable],a,textarea")) continue;
      let card = seed;
      for (let depth=0; depth<6 && card && !card.matches("main,body,form,html"); ++depth,card=card.parentElement) {
        const direction = coverDirection(card);
        if (!direction) continue;
        if (direction === slot) candidates.push(card);
        else if (direction === "both") {
          const part = flatPair(card);
          if (part) { paired.add(part); candidates.push(part); }
        }
        break;
      }
    }
    // A nested coverControl wrapper and its child can both carry the same text.
    // Do not discard peer cards: two independent matches must still fail closed.
    const inner = candidates.filter(c=>!candidates.some(d=>c!==d && c.contains(d)));
    const leaf = unique(inner, word+"入口");
    const box = candidates.find(c=>c.contains(leaf) && !candidates.some(d=>d!==c && d.contains(c))) || leaf;
    const entries = captions.filter(el=>box.contains(el));
    const caption = unique(entries, word+"选择按钮", true);
    const filter = shown("[class*=filter]",box).filter(e=>!e.matches("[class*=background-]") &&
      (!caption || e.contains(caption) || caption.contains(e)));
    const target = caption || unique(filter.filter(e=>!filter.some(d=>d!==e && e.contains(d))),word+"按钮",true) || box;
    ensure(target!==box || paired.has(box) || box.matches("[class*=coverControl],button,[role=button]"),word+"按钮不明确");
    // Saving the first side makes the other side a derived image. Its
    // action is now a hover layer; its outer label has no click handler.
    if (target===box && box.matches('[class*="coverControl-"]')) {
      const layer=unique(all('[class^="cover-"] > [class*="filter-"][class*="hover-show-"]',box)
        .filter(el=>norm(el.textContent)==="编辑封面" && el.closest('[class*="coverControl-"]')===box),
        word+"编辑层",true);
      if(layer) {
        const tile=layer.parentElement;
        ensure(visible(tile) && active(layer) && !layer.closest('[hidden],[inert],[aria-hidden=true],a,button,form,[role=button],[contenteditable]') &&
          unique(all('[class*="background-"] > img',tile),word+"预览").naturalWidth>50,word+"编辑入口无法确认");
        return {box,target:layer,hoverTile:tile};
      }
    }
    return {box,target};
  }

  // The original editor preview, not the file picker or a popup, is what
  // must still match when the operator later checks the submission.
  // A Channels 3:4 card can render a native portrait image behind a crop.
  // Accept the decoded portrait ratio only for this run's requested cover.
  function matchesPortrait(w,h,ratio) {
    return w>50 && h>50 && (Math.abs(w/h-.75)<.02 ||
      (ratio>0 && ratio<1 && w<h && Math.abs(w/h-ratio)<.005));
  }
  function channelPoster(platform,ratio=0) {
    if (platform==="kuaishou") {
      const img = unique(shown('[class*="_default-cover_"] img').filter(e=>
        e.complete && e.naturalWidth>50 && e.naturalHeight>50), "快手封面预览",true);
      return !!img && matchesPortrait(img.naturalWidth,img.naturalHeight,ratio) && (img.currentSrc || img.src);
    }
    const card = channelPortrait();
    if (!card || /生成中|上传中|加载中|处理中/.test(text(card))) return;
    const matches = shown(card.querySelector("img.vertical-img-size") ? "img.vertical-img-size" : "img,canvas",card).filter(e=>{
      const [w,h] = e.matches("img") ? [e.naturalWidth,e.naturalHeight] : [e.width,e.height];
      return matchesPortrait(w,h,ratio);
    });
    const values = matches.map(e=>{
      if (e.matches("img")) return e.complete && (e.currentSrc || e.src);
      try {return e.toDataURL();} catch {return null;}
    }).filter(Boolean);
    return unique(values,"视频号竖封面预览",true);
  }

  function channelPortrait() {
    const root = field(run.p.desc)?.getRootNode();
    const eligible = e => e.getRootNode()===root && !e.closest(modalSelector+",[contenteditable],a,nav,.horizontal-cover-wrap,.horizon-cover-wrap");
    const portrait = shown(".vertical-cover-wrap").filter(eligible);
    const card = unique(portrait.length ? portrait : shown('[class*="cover-wrap"]').filter(e=>
      eligible(e) && /3\s*[:：]\s*4/.test(text(e))), "视频号竖封面",true);
    ensure(!card || !/4\s*[:：]\s*3/.test(text(card)), "视频号封面比例冲突");
    return card;
  }

  // Channels mounts the card while it is still generating the first frame.
  // The transparent mask swallows edit attempts, even on the visible card.
  function channelPortraitReady(card) {
    if (!card || !visible(card) || !active(card) ||
        card.matches('[aria-busy=true]') || /生成中|加载中|处理中|上传中|转码中/.test(text(card)) ||
        card.querySelector('.vertical-mask-layer,.loading-wrap,[aria-busy=true]')) return false;
    const branch=card.querySelector('.vertical-img-wrap');
    if (!branch) return !card.matches('.vertical-cover-wrap') ||
      !!card.querySelector('img,canvas,.edit-btn');
    // The edit label may be hover-only. The click handler belongs to the card.
    const img=branch.querySelector('img.vertical-img-size');
    return !!(branch.querySelector('.edit-btn') && img?.complete && img.naturalWidth>0 &&
      img.naturalHeight>0 && (img.currentSrc || img.getAttribute('src')));
  }

  function wechatCoverPanels() {
    const sel='.weui-desktop-dialog,[role=dialog]';
    return shown(sel).filter(e=>!shown(sel,e).length);
  }

  async function openWechatPortrait(ratio=0) {
    let last, src, since=0, reason="竖版卡片尚未生成";
    const entry=await wait(()=>{
      ensure(!dialogs().length,"打开视频号封面前已有其他弹窗");
      const card=channelPortrait();
      const ready=channelPortraitReady(card);
      const image=card?.querySelector('img.vertical-img-size');
      const key=image?.currentSrc || image?.getAttribute('src') || "";
      if (!ready || busy() || card!==last || src!==key) {
        last=card;src=key;since=Date.now();
        reason=!card?"竖版卡片尚未生成":card.querySelector('.vertical-mask-layer')?"平台仍在生成首帧":
          !ready?"竖版编辑入口尚未解锁":"上传或封面生成尚未稳定";
        return false;
      }
      return Date.now()-since>=600 && card;
    },90000,()=>"视频号 · "+reason+"，未点击封面");
    ensure(channelPortrait()===entry && channelPortraitReady(entry),"视频号竖封面卡片已改变");
    const region=entry.closest('.cover-preview-wrap');
    const before=channelPoster("wechat",ratio);
    const recommendations=()=>shown('.img-recommend-wrap',region || entry);
    ensure(!recommendations().length,"封面推荐浮层已打开，请核对原稿");
    click(entry,"视频号封面编辑");
    let selected=false;
    const panel=await wait(()=>{
      const dialog=unique(wechatCoverPanels(),"视频号封面编辑窗口",true);
      if (dialog) {
        const title=text(dialog.querySelector('.weui-desktop-dialog__title'));
        ensure(!/编辑分享卡片|编辑(?:视频号)?动态封面/.test(text(dialog)) &&
          (!title || ["编辑封面","编辑个人主页卡片"].includes(title)),
          "视频号当前弹窗不是竖封面编辑器");
        if (!title && !dialog.closest('.edit-cover-dialog,.edit-cover-dialog-container') &&
            !dialog.querySelector('.single-cover-uploader-wrap')) {
          ensure(!/声明原创|直接发表|授权|登录|扫码|验证码|发表作品/.test(text(dialog)),
            "视频号出现其他弹窗，未选择");
          return false;
        }
        return dialog;
      }
      ensure(!dialogs().length,"视频号存在其他弹窗，未选择");
      if (selected || !region) return false;
      const rec=unique(recommendations(),"视频号竖封面推荐",true);
      if (!rec) return false;
      ensure(region.contains(entry) && rec.querySelector('.recommend-img-horizontal') &&
        !rec.querySelector('.recommend-img-vertical') &&
        text(rec.querySelector('.title'))==="使用此素材作为封面？",
        "视频号封面推荐方向不明");
      const direct=unique(shown('.btn-directly-edit',rec).filter(n=>text(n)==="直接编辑"),
        "视频号直接编辑",true);
      if (!direct || !active(direct)) return false;
      selected=true;
      click(direct,"视频号直接编辑竖封面");
      return false;
    },18000,()=>selected?"视频号直接编辑后未显示竖封面窗口":"视频号竖封面入口已就绪，未检测到对应的编辑窗口");
    return {entry,panel,before};
  }

  function availablePortrait() {
    const card = channelPortrait();
    return card && active(card) && !/生成中|加载中|处理中|上传中|转码中/.test(text(card)) &&
      !card.matches('[aria-busy=true]') && card;
  }

  // Some Channels editors remove the video picker and never render a
  // separate success label. A pre-existing card cannot confirm an upload.
  function channelMediaReady() {
    const start=run.channelStart;
    if ((!start && !run.channelBound) || !run.file || run.changed || busy() || problems() || dialogs().length) return false;
    const root=start?.root || run.channelBound.root;
    const card=availablePortrait(), button=submitButton(true);
    if (!card || card.getRootNode()!==root || !button || button.getRootNode()!==root ||
        !active(button) || field(run.p.title)?.getRootNode()!==root) return false;
    const media=shown(".media-status-content .tag-inner",root).filter(n=>
      !n.closest(modalSelector+",[contenteditable],a,nav") && ["删除","重新上传","更换视频"].includes(text(n)));
    if(run.channelBound)return run.channelBound.sha===run.resumeSha && srcOf(preview())===run.channelBound.src;
    const fresh=!start.hadCard && !start.hadMedia;
    return fresh && (run.input?.files?.[0]===run.file && run.input.isConnected ||
      !!run.preview || (media.length===1 && !run.input.isConnected));
  }

  function coverDialogSafe(panel) {
    ensure(visible(panel) && !/同意|原创|条款|协议|授权|登录|扫码|实名|验证码|发表|投稿|确认发布/.test(text(panel)),
      "封面弹窗需在原页人工核对");
    ensure(!/上传失败|上传出错|图片不符合|尺寸不符合|格式错误/.test(text(panel)), "封面上传失败");
    return !/生成中|加载中|上传中|处理中/.test(text(panel)) && !busy();
  }

  // Bilibili mounts the phone tabs lazily. Use the enabled action in
  // this editor, independent of preview pixels, dimensions or URLs.
  function biliCoverConfirm(root) {
    const footer=".cover-editor-button,.cover-editor-footer";
    const choices=labels(["完成","确认","确定"],root)
      .map(e=>e.closest("button,[role=button]") || e)
      .filter(e=>root.contains(e) && visible(e) && active(e) &&
        ["完成","确认","确定"].includes(text(e)) &&
        !e.closest(".cover-recommend,.cover-template,[aria-busy=true],[class*=btn-loading],.is-loading"));
    const scoped=shown(footer,root).length ? choices.filter(e=>e.closest(footer)) : choices;
    const done=scoped.filter(e=>text(e)==="完成");
    return unique(done.length ? done : scoped,"B站封面确认按钮",true);
  }

  function biliCoverCard(){
    const choose=selector=>unique(shown(selector).filter(el=>!el.closest(
      ".cover-editor,.cover-editor-panel,.cover-recommend,.cover-template,[class*=suggest],a,nav")),
      "B站封面主卡",true);
    return choose(".cover .cover-img") || choose(".cover .cover-slot");
  }

  // Only change an explicitly unchecked control in this editor. Some
  // versions draw a checkmark without exposing state. In that case let
  // the native dialog after "完成" handle synchronization.
  function biliRatioSwitch(root) {
    const name="双比例同步改动";
    const toggles=all('input[type=checkbox],[role=checkbox],[role=switch]',root).filter(e=>{
      if(e.closest('[hidden],[aria-hidden=true],.cover-recommend,.cover-template'))return false;
      const label=e.closest("label");
      const named=[e.getAttribute("aria-label"),text(e),text(label),
        ...Array.from(e.labels || [],l=>root.contains(l)?text(l):"")];
      const parent=e.parentElement;
      if(parent && root.contains(parent) && parent.querySelectorAll(toggleSelector).length===1)
        named.push(text(parent));
      return named.some(s=>norm(s).replace(/\s/g,"")===name);
    });
    if(toggles.length!==1)return null;
    const el=toggles[0];
    if(el.indeterminate)return null;
    const state=el.matches("input")?String(el.checked):el.getAttribute("aria-checked");
    if(!["true","false"].includes(state))return null;
    const target=visible(el)?el:el.closest("label");
    return {on:state==="true",target:target && visible(target) && active(target) &&
      !el.disabled && !el.closest('[aria-disabled=true],[inert],[disabled]') ? target : null};
  }

  const biliCompact=s=>norm(s).normalize("NFKC")
    .replace(/[\s\u200b-\u200f\u2060\ufeff\ue000-\uf8ff]/g,"")
    .replace(/[∶﹕]/g,":");
  const biliButtonName=e=>biliCompact(text(e)).replace(/[,，、]/g,"");

  // The editor and the ratio prompt can both be .bcc-dialog. Start with
  // the action, then bind the choices and copy to its own footer/dialog.
  function biliSyncAction(sync,dialog) {
    // The portal mounts header, body and footer independently. Use the
    // actual pair of choices and the two cover ratios, not a full sentence.
    const content=biliCompact(text(dialog));
    const copy=biliCompact(dialog.textContent);
    const footer=sync.closest(".bcc-dialog__footer");
    const choices=shown("button,[role=button]",footer).filter(e=>e.closest(".bcc-dialog")===dialog);
    const manual=choices.filter(e=>biliButtonName(e)==="不同步手动编辑");
    const alts=all("img[alt]",dialog).map(e=>biliCompact(e.alt)).join(" ");
    const ratios=content+" "+copy+" "+alts;
    const both=ratios.includes("4:3") && ratios.includes("16:9");
    const cover=(content.includes("封面") || copy.includes("封面"));
    ensure(!/协议|条款|授权|声明|投稿|发布|验证|付费|登录|支付|实名|删除/.test(content),
      "B站封面上方有其他操作提示，未确认");
    // Missing labels can be transient. Re-read while mounting, recording
    // only missing signals, without logging page content or personal data.
    if(!cover || !both || !manual.length) {
      const missing=[!cover && "封面提示", !both && "两种比例",
        !manual.length && "手动编辑选项"].filter(Boolean);
      return {reason:"同步弹窗未识别到"+missing.join("、")};
    }
    ensure(choices.length===2 && choices.includes(sync) && manual.length===1,
      "B站封面同步操作不唯一，未点击");
    return {button:sync,reason:"确认同步按钮未就绪"};
  }

  const biliDialogs=()=>shown(".bcc-dialog").filter(d=>d.matches(modalSelector) ||
    shown("button,[role=button],input,select,textarea,.bcc-dialog__footer",d)
      .some(e=>e.closest(".bcc-dialog")===d));
  const biliEditing=()=>shown(".cover-editor-button,.cover-editor-footer,.cover-editor-panel").length>0;
  const biliEmpty=()=>shown(".cover .cover-empty,.cover .cover-empty-pill").length>0 ||
    shown(".cover .cover-slot").some(e=>text(e)==="添加封面");

  async function finishBiliCover(button,editor) {
    let synced=false,reason="等待封面编辑器退出";
    await wait(()=>{
      const candidates=shown(".bcc-dialog__footer button,.bcc-dialog__footer [role=button]")
        .filter(e=>e.closest(".bcc-dialog") && biliButtonName(e)==="确认同步");
      if(candidates.length){
        if(synced){reason="已确认同步，弹窗尚未退出";return;}
        if(candidates.length!==1){reason="同时出现 "+candidates.length+" 个确认同步按钮";return;}
        const modal=candidates[0].closest(".bcc-dialog");
        const action=biliSyncAction(candidates[0],modal);
        reason=action.reason;
        const sync=action.button;
        if(!sync || !active(sync) || sync.closest('[aria-busy=true],.bcc-button--loading'))return;
        if([...shown(modalSelector),...biliDialogs()].some(d=>!d.contains(modal) && !d.contains(editor))){
          reason="封面上方有其他操作弹窗";return;
        }
        const doc=sync.ownerDocument;
        if(doc.elementFromPoint){
          const r=sync.getBoundingClientRect();
          const hit=doc.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          if(!hit || !sync.contains(hit)){reason="确认同步按钮仍被遮挡";return;}
        }
        synced=true;
        click(sync,"B站封面比例同步");
        return;
      }
      if(biliEditing()){reason=synced?"同步后封面编辑器仍打开":"封面编辑器仍打开";return;}
      if(biliDialogs().length){reason="封面弹窗未关闭或尚未显示确认同步";return;}
      if(biliEmpty()){reason="稿件仍提示添加封面";return;}
      return true;
    },15000,()=>"B站已点封面完成，"+reason+"，未投稿");
    run.coverEvidence={button,clicks:1,sync_clicks:Number(synced),editor_closed:true};
    // Bilibili can reuse the URL or render the card later. Never require
    // a second preview, a specific image format or a change of URL.
    return ()=>!biliEditing() && !biliDialogs().length && !biliEmpty();
  }

  // The primary tile has a transparent hover layer. Only that tile (or
  // the old standalone control) can open the editor. Suggested covers,
  // the page-level image picker and the publishing controls are unrelated.
  const ksCard='[class*="_default-cover_"]';
  const ksOverlay='[class*="cover-full-editor"]';
  const ksCropper='[class*="cropper-upload-upload"],[class*="cover-upload-area"],[class*="cover-uploader"]';
  const ksWindow=modalSelector+',.ant-drawer-content,[class*="cover-editor-panel"],[class*="cover-editor-modal"],[class*="cover-dialog"]';
  const ksCoverText=e=>text(e).replace(/\s+/g,"").replace(/：/g,":");

  function ksCoverEntry() {
    const card=unique(shown(ksCard),"快手主封面",true);
    if (!card || card.matches('[aria-busy=true]') || /加载中|生成中|处理中|上传中/.test(text(card))) return;
    const overlays=all(ksOverlay,card).filter(e=>!e.closest('[hidden],[aria-hidden=true]'));
    const choices=overlays.length ? overlays : shown(ksOverlay).filter(e=>
      e.parentElement===card.parentElement &&
      !e.closest(ksWindow+',[class*="recommend"],[class*="suggest"]'));
    const entry=unique(choices,"快手封面编辑层",true);
    if (!entry) return;
    const button=entry.closest("button,[role=button]");
    ensure(["封面设置","设置封面","编辑封面","修改封面"].includes(ksCoverText(entry)) &&
      (!button || (ksCoverText(button)===ksCoverText(entry) && active(button))) &&
      !entry.closest('a,[contenteditable],[type=submit],form button:not([type]),button[form]:not([type]),'+run.p.submit),
      "快手主封面入口不符");
    // opacity:0 is expected before hovering, never accept a hidden card.
    const rect=entry.getBoundingClientRect();
    if (!active(entry) || (!visible(entry) && !(card.contains(entry) && rect.width>0 && rect.height>0 &&
        getComputedStyle(entry).visibility==="visible"))) return;
    return entry;
  }

  function ksCoverPanels() {
    const panels=shown(ksWindow).filter(e=>{
      const s=ksCoverText(e);
      const hasUploader=!!e.querySelector(ksCropper);
      const titled=/封面截取|截取封面|编辑封面|设置封面|封面设置|选择封面|视频封面/.test(s);
      return (titled || hasUploader && s.includes("3:4")) &&
        (/上传封面|本地上传|本地封面|3:4/.test(s) || hasUploader) && !e.closest(ksCard+","+ksOverlay);
    });
    return panels.filter(p=>!panels.some(other=>other!==p && other.contains(p)));
  }

  async function openKsCover() {
    let hovered,hoveredCard;
    function reveal(node) {
      node.scrollIntoView?.({block:"center",inline:"nearest",behavior:"instant"});
      for(const name of ["mouseover","mouseenter","mousemove"]) {
        if(!node.isConnected) break;
        node.dispatchEvent(new MouseEvent(name,{bubbles:name!=="mouseenter",view:window}));
      }
    }
    const entry=await wait(()=>{
      ensure(!dialogs().length && !shown(menuSelector).length && !ksCoverPanels().length,
        "快手页面已有弹窗或下拉菜单，未操作封面");
      if (busy()) return;
      // Some versions mount the control, or enable pointer events on it,
      // only after the primary tile receives the first mouseover.
      const card=unique(shown(ksCard),"快手主封面",true);
      if (card && hoveredCard!==card) {
        hoveredCard=card;
        reveal(card);
        return;
      }
      const current=ksCoverEntry();
      if(!current) return;
      if (current===hovered) return current;
      hovered=current;
      reveal(current);
      // A hover may mount a new React node. Reacquire it before opening.
    },12000,"快手主封面尚未就绪，未点击编辑入口");
    guard();
    ensure(entry===ksCoverEntry() && !dialogs().length && !shown(menuSelector).length,
      "快手主封面已改变，未点击编辑入口");
    const standalone=!entry.closest(ksCard);
    for(const name of ["mousedown","mouseup"]) {
      if (!entry.isConnected || dialogs().length || ksCoverPanels().length || shown(menuSelector).length) break;
      entry.dispatchEvent(new MouseEvent(name,{bubbles:true,cancelable:true,button:0,buttons:name==="mousedown"?1:0,view:window}));
    }
    guard();
    if (!dialogs().length && !ksCoverPanels().length && !shown(menuSelector).length && entry===ksCoverEntry())
      entry.click();
    const panel=await wait(()=>{
      const match=unique(ksCoverPanels(),"快手封面编辑器",true);
      if (!match) return;
      ensure(!dialogs().some(d=>!d.contains(match) && !match.contains(d)) &&
        !match.querySelector('input[type=file][accept*="video"],#work-description-edit,'+run.p.submit),
        "快手封面编辑出现其他窗口，未选择图片");
      return coverDialogSafe(match) && match;
    },16000,()=>dialogs().length ? "快手出现未识别的弹窗，未选择图片" :
      "快手主封面已点击，未检测到封面编辑窗口");
    return {standalone,panel};
  }

  function ksCoverInput(panel,standalone) {
    const zones=shown(ksCropper,panel).filter(e=>e.querySelector("input[type=file]"));
    const cropper=unique(zones.filter(e=>!zones.some(c=>c!==e && e.contains(c))),"快手裁剪上传区",true);
    // The upload tab mounts late and an unrelated picker can already
    // exist beside it. Only the standalone legacy dialog uses a bare input.
    if (!cropper && (!standalone || panel.querySelector(ksCropper))) return;
    const controls=all('input[type=file]',cropper || panel).filter(e=>
      !e.disabled && !e.multiple && !e.accept.includes("video") &&
      !e.parentElement?.closest('[hidden],[aria-hidden=true],[inert],.ant-tabs-tabpane-hidden') &&
      (!e.accept.trim() || inputs(false,panel).includes(e)));
    return unique(controls,"快手本地封面上传框",true);
  }

  function ksPortraitChoice(panel) {
    const list=shown('button,label,span,div,li,[role=radio],[role=button]',panel)
      .filter(e=>ksCoverText(e)==="3:4" && !e.closest("a,[contenteditable]"));
    return unique(list.filter(el=>!list.some(c=>c!==el && el.contains(c))),"快手竖封面 3:4",true);
  }

  async function channelCover(slot) {
    const platform = run.platform;
    const ks = platform==="kuaishou", bili = platform==="bilibili";
    ensure(slot===(bili?"coverH":"coverV"), "平台不支持该方向封面");
    ensure(!dialogs().length, "已有弹窗，请先核对原页");
    let ratio=0;
    if((platform==="wechat" || ks) && typeof createImageBitmap==="function") {
      const bitmap=await createImageBitmap(files.get(slot)).catch(()=>null);
      if(bitmap){ratio=bitmap.width/bitmap.height;bitmap.close();}
    }
    const read = () => channelPoster(platform,ratio);
    let before,entry,panel,panels,standalone;
    if (platform==="wechat") {
      ({entry,panel,before}=await openWechatPortrait(ratio));
      panels=wechatCoverPanels;
    } else if (ks) {
      before=read();
      ({standalone,panel}=await openKsCover());
      panels=ksCoverPanels;
    } else {
      const open=()=>biliCoverCard() ||
        unique(labels(["添加封面","上传封面"]).filter(e=>e.closest(".cover") &&
          !e.closest(".cover-editor,.cover-recommend")),"B站封面入口",true);
      entry=await wait(open,10000,"B站未找到封面主卡");
      click(entry,"封面编辑");
      const sel=".cover-editor-panel";
      panels=()=>shown(sel).filter(e=>!shown(sel,e).length);
      panel=await wait(()=>unique(panels(),"B站封面编辑窗口",true),10000,"B站未打开封面编辑器");
    }
    const biliRoot=bili && (panel.closest(".cover-editor") || panel.closest(".cover-editor-content") ||
      panel.closest(".cover-editor-content-right") || panel);
    let controlsRoot=bili ? panel.closest(".cover-editor-content-right") || panel : panel;
    function current(confirming=false) {
      if(bili){
        const live=unique(panels(),"B站封面编辑窗口",true);
        // Selecting a file can unmount the file panel. The editor and
        // its footer own the confirmation, not the transient file input.
        if(!live && !confirming)return false;
        ensure(!live || biliRoot.contains(live),"B站封面编辑器已更换，未再次选图");
        if(live)panel=live;
        controlsRoot=confirming ? biliRoot : live.closest(".cover-editor-content-right") || live;
        ensure(!shown('[role=alert],.bcc-message-error,.bcc-form-item-error',biliRoot).some(e=>
          /上传失败|上传出错|格式错误|不符合|图片.{0,8}(过大|过小|失败)/.test(text(e))),
          "B站明确提示封面上传失败");
      }
      const bound=confirming && bili ? biliRoot : panel;
      ensure(!dialogs().some(d=>!d.contains(bound) && !bound.contains(d)) &&
        !panels().some(d=>d!==panel), "封面编辑出现其他弹窗");
      return visible(bound) && controlsRoot.contains(bound) && coverDialogSafe(controlsRoot);
    }
    current();
    if (ks) {
      const tab=await wait(()=>{
        if(!current()) return;
        const choices=labels(["上传封面","本地上传","本地封面"],panel);
        const tabs=choices.filter(e=>e.closest('[role=tab],[class*="header-title-item"]'));
        if(!tabs.length && shown(ksCropper,panel).length) return panel;
        return unique(tabs.length ? tabs : choices,"快手上传封面选项",true);
      },8000,"快手封面窗口已打开，未显示上传封面选项");
      if (tab!==panel && !tab.closest('[aria-selected=true],[class*="header-title-item-active"],.ant-tabs-tab-active'))
        click(tab,"快手上传封面");
    } else if (!bili) {
      ensure(!/编辑(?:视频号)?动态封面/.test(text(panel)), "视频号封面方向不符");
    }
    const selector = bili ? '.cover-editor-panel-select .cover-upload input[type=file]' :
      '.single-cover-uploader-wrap input[type=file]';
    let ratioClickedAt=null;
    const input = await wait(()=>{
      if (!current() || (platform==="wechat" && shown(".loading-wrap",panel).length)) return;
      if (ks) return ksCoverInput(panel,standalone);
      // The input itself can be hidden. Its upload tile must be the live one.
      const controls = all(selector,panel).filter(e=>!e.disabled && (!e.accept || inputs(false,panel).includes(e)) &&
        (!bili || (visible(e.closest(".cover-upload")) && !e.closest(".cover-recommend,.cover-template"))));
      const file=unique(controls,"本地封面上传框",true);
      if(bili && file){
        const toggle=biliRatioSwitch(biliRoot);
        if(ratioClickedAt===null && toggle?.target && !toggle.on){
          ratioClickedAt=Date.now();
          click(toggle.target,"B站双比例同步改动");
          return; // Reacquire the file input after the reactive UI updates.
        }
        // If the state disappears on redraw, the ratio prompt is still
        // available on save. Never press the toggle a second time.
        if(ratioClickedAt!==null && !toggle?.on && Date.now()-ratioClickedAt<1000)return;
      }
      return file;
    },platform==="wechat" ? 20000 : ks ? 14000 : 12000,ks?"快手未加载封面裁剪上传框":"未找到封面上传框");
    if(bili)ensure(current() && panel.contains(input) && !input.disabled,"B站封面上传区域已改变，未写入");
    const oldCanvas = ks && new Set(shown("canvas",panel));
    const oldImages = !bili && new Set(shown("img",panel).map(e=>e.currentSrc || e.src));
    if (ks) {
      ensure(current() && ksCoverInput(panel,standalone)===input,"快手封面上传区域已改变");
      before=read() || before;
    }
    attach(slot,input);
    // Give the local change handler a turn to start cropping before
    // accepting an already enabled button. Never retry the click.
    const confirmAfter=bili ? Date.now()+600 : 0;
    if (ks) {
      await wait(()=>current() && (shown("img",panel).some(e=>e.complete && e.naturalWidth>=400 &&
        !oldImages.has(e.currentSrc || e.src)) || shown("canvas",panel).some(c=>!oldCanvas.has(c) &&
        c.width>=250 && c.height>=250)),16000,"封面裁剪预览未更新");
      const portrait=await wait(()=>current() && ksPortraitChoice(panel),8000,"快手裁剪区未显示 3:4 选项");
      if (!portrait.closest('[aria-selected=true],[aria-checked=true],[class*="ratio-item-active"]'))
        click(portrait,"快手 3:4");
    } else if (!bili) {
      let directSince=0;
      const crop = await wait(()=>{
        const targets = panels().filter(d=>d!==panel);
        const dialog = unique(targets,"视频号裁剪窗口",true);
        if (!dialog) {
          const changed=current() && shown('img',panel).some(img=>img.complete &&
            img.naturalWidth>=400 && matchesPortrait(img.naturalWidth,img.naturalHeight,ratio) &&
            !oldImages.has(img.currentSrc || img.src));
          if (!changed) { directSince=0; return; }
          directSince ||= Date.now();
          return Date.now()-directSince>1400 && panel;
        }
        ensure(text(dialog).includes("裁剪封面图") && !dialog.querySelector(".single-cover-uploader-wrap"),
          "视频号封面出现其他弹窗");
        return coverDialogSafe(dialog) && dialog;
      },12000,"视频号未显示封面裁剪，请在原页核对");
      if (crop!==panel) {
        const confirm = unique(shown("button",crop).filter(e=>active(e) && ["确定","确认","保存"].includes(text(e))),
          "视频号裁剪确认");
        click(confirm,"裁剪封面");
        await wait(()=>!visible(crop),8000,"视频号裁剪尚未结束");
      }
    }
    const done = await wait(()=>{
      if (!current(bili)) return;
      if (bili) {
        if (Date.now()<confirmAfter || shown('[aria-busy=true],.bcc-loading,.bcc-button--loading',biliRoot).length) return;
        return biliCoverConfirm(biliRoot);
      }
      const names = ks ? ["确认","确定","保存","完成","确认封面"] : ["保存","确认","确定"];
      if (ks) {
        const ratio=ksPortraitChoice(panel);
        if (!ratio || ratio.closest('[aria-selected=false],[aria-checked=false]')) return;
        const selected=shown('[class*="ratio-item-active"]',panel);
        if (selected.length && !unique(selected,"快手已选比例").contains(ratio)) return;
      }
      return unique(labels(names,panel).filter(e=>active(e) && active(e.closest("button,[role=button]") || e)),
        "封面保存按钮",true);
    },bili?20000:8000,()=>ks?"快手 3:4 裁剪或封面保存按钮未就绪":bili?
      "B站已选图，封面确认按钮未就绪，未点击":"未找到封面保存按钮");
    if(bili)ensure(biliRoot.contains(done) && visible(done) && active(done),"B站封面按钮已变化，未点击");
    const confirmedBy=bili && text(done);
    click(done,"封面保存");
    if(bili)return finishBiliCover(confirmedBy,biliRoot);
    let last;
    const saved=await wait(()=>{
      if(visible(panel) || dialogs().length || busy()){last=null;return;}
      const now=read();
      if(!now || now===before){last=null;return;}
      if(last!==now){last=now;return;}
      return now;
    },15000,"封面未能回读，请在原页核对");
    return ()=>read()===saved && !panels().length;
  }

  function directCoverInput(slot) {
    const word = slot === "coverV" ? "竖封面" : "横封面";
    const direct = inputs(false).filter(e => {
      if(e.closest(modalSelector+",[hidden],[aria-hidden=true]")) return false;
      const card = e.closest("[class*=coverControl]");
      const dir = card && coverDirection(card);
      const label = e.getAttribute("aria-label");
      if ((e.dataset.slot && e.dataset.slot!==slot) || (dir && dir!==slot)) return false;
      if (label && /[横竖]/.test(label) && !label.includes(word)) return false;
      return e.dataset.slot===slot || label===word || dir===slot;
    });
    return unique(direct, word + "上传框", true);
  }

  async function cover(slot) {
    const word = slot === "coverV" ? "竖封面" : "横封面";
    if (run.platform==="kuaishou") return channelCover(slot);
    if (run.platform==="bilibili") return channelCover(slot);
    const directInput = directCoverInput(slot);
    if (directInput) {
      const f = files.get(slot);
      attach(slot, directInput);
      return () => directInput.isConnected && directInput.files[0] === f;
    }
    if (run.platform!=="douyin") return channelCover(slot);
    const {box:original, target,hoverTile} = coverCard(slot, word);
    const cardImage = '[class*="background-"] > img';
    const firstFrame = original.querySelector(cardImage)?.src;
    let nativeEditor = false;
    function preview(asImage=false) {
      const box = original.isConnected && visible(original) && coverDirection(original)===slot ?
        original : coverCard(slot,word).box;
      if (nativeEditor) {
        // Douyin paints decorative cover images with aria-hidden on the img.
        // Keep rendered-image checks and reject hidden ancestor containers.
        const photos = all(cardImage,box).filter(photo =>
          photo.isConnected && photo.getClientRects().length &&
          !photo.parentElement.closest('[hidden],[aria-hidden=true]') &&
          getComputedStyle(photo).visibility === "visible" &&
          photo.checkVisibility?.({checkOpacity:true,checkVisibilityCSS:true}) !== false);
        if (photos.length!==1) return;
        const photo = photos[0];
        if (photo.complete && photo.naturalWidth>50 && photo.naturalHeight>50 &&
            (slot==="coverV" ? photo.naturalHeight>photo.naturalWidth : photo.naturalWidth>photo.naturalHeight)) {
          return asImage ? photo : photo.currentSrc || photo.src;
        }
        return;
      }
      const img = shown("img", box).find(e => e.complete && e.naturalWidth > 50);
      if (img) return img.currentSrc || img.src;
      for (const el of [box, ...shown("[style*=background-image]", box)]) {
        const bg = getComputedStyle(el).backgroundImage;
        if (bg.startsWith("url(")) return bg;
      }
    }
    const previous = preview();
    const coverModals = () => {
      const modals = [...new Set([...dialogs(), ...shown(".dy-creator-content-modal")])];
      return modals.filter(m=>!modals.some(d=>d!==m && d.contains(m)));
    };
    ensure(!coverModals().length, "已有弹窗，请先核对原页");
    if (hoverTile) {
      guard();
      ensure(visible(original) && coverDirection(original)===slot && visible(hoverTile) &&
        target.parentElement===hoverTile && active(target) && norm(target.textContent)==="编辑封面",word+"已变化");
      target.click();
    } else click(target, word);
    const modal = await wait(() => unique(coverModals(), "封面弹窗", true), 6000, "未显示封面窗口");
    function safeDialog() {
      ensure(visible(modal) && !/协议|同意|授权|登录|验证码|扫码|实名/.test(text(modal)), "封面弹窗需人工核对");
    }
    safeDialog();
    // Both directions are named even when the editor only shows one preview.
    // Never click the adjacent "设置横封面" as a substitute for "完成".
    const previewDirection = () => {
      const t = text(modal).replace(/\s/g,"").replace(/：/g,":");
      const matches = [...t.matchAll(/([竖横])封面预览[（(]?(3:4|4:3)?/g)];
      if (!matches.length) return "";
      const [,side,ratio] = matches[0];
      ensure(matches.length===1 && (!ratio || ratio===(side==="竖" ? "3:4" : "4:3")), "封面预览方向不明");
      return side==="竖" ? "coverV" : "coverH";
    };
    nativeEditor = run.platform==="douyin" && !!(modal.querySelector(".dy-creator-content-modal-body") || previewDirection());
    const tabs = labels(["设置竖封面","设置横封面","竖封面","横封面"],modal);
    const activeDirection = () => {
      if (nativeEditor) return previewDirection();
      const chosen = tabs.filter(t=>t.closest('[aria-selected=true],[aria-pressed=true],[data-state=active],.active,[class^="active-"],[class*=" active-"]'));
      return chosen.length===1 ? coverDirection(chosen[0]) : "";
    };
    if(nativeEditor) {
      await wait(()=>{safeDialog();return previewDirection();},3500,"封面预览方向未确认");
      ensure(previewDirection()===slot,"封面方向不符");
    } else if(coverDirection(modal)==="both" && activeDirection()!==slot) {
      const requested = unique(tabs.filter(t=>coverDirection(t)===slot), word+"方向选项");
      click(requested, word+"方向");
      await wait(()=>activeDirection()===slot,3500,"封面方向未确认");
    }
    const verifyDirection = () => {
      safeDialog();
      if (nativeEditor) return ensure(previewDirection()===slot,"封面方向不符");
      const dir = coverDirection(modal);
      ensure(dir===slot || (dir==="both" && activeDirection()===slot) ||
        (!dir && run.platform==="douyin" && text(modal).includes("封面") &&
          modal.querySelector("[class*=upload-] input.semi-upload-hidden-input")), "封面方向不符");
    };
    const local = labels(["上传本地封面","本地上传","本地封面"],modal)
      .filter(el=>el.closest('[role=tab]') && !el.closest('[aria-selected=true]'));
    if(local.length) click(unique(local,"本地封面选项"),"本地封面");
    const nativeArea = '[class*="container-"][class*="upload-"]';
    const input = await wait(()=>{
      safeDialog();
      if (nativeEditor) {
        const zones = shown(nativeArea,modal).filter(e=>/上传封面/.test(text(e).replace(/\s/g,"")) &&
          /点击上传文件|拖拽文件/.test(text(e).replace(/\s/g,"")) && !e.closest("[class^=list-]"));
        const area = unique(zones, word+"上传区域",true);
        if (!area) return;
        return unique(all('.semi-upload > input.semi-upload-hidden-input[type=file]',area)
          .filter(e=>!e.disabled && !e.matches(".semi-upload-hidden-input-replace") &&
            !e.closest("[hidden],[aria-hidden=true]") && (!e.accept || inputs(false,area).includes(e))),word+"上传框",true);
      }
      const imgs = inputs(false,modal).filter(e=>!e.parentElement.closest('[hidden],[aria-hidden=true]') &&
        (!e.closest('[role=tabpanel]') || visible(e.closest('[role=tabpanel]'))));
      const scoped = imgs.filter(e=>e.matches(".semi-upload-hidden-input") &&
        e.closest("[class*=upload-]") && visible(e.closest("[class*=upload-]")));
      return unique(scoped.length ? scoped : imgs, word+"上传框",true);
    },5000,"没有找到本地封面上传框");
    verifyDirection();
    const area = nativeEditor && input.closest(nativeArea);
    const backgrounds = () => {
      if (!area || !modal.contains(area)) return [];
      return shown('[class^="bg-"],[class*=" bg-"]',area)
        .map(e=>getComputedStyle(e).backgroundImage).filter(bg=>/^url\(["']?data:image\/(?:jpe?g|png|webp);/i.test(bg));
    };
    const oldBackgrounds = new Set(backgrounds());
    const canvases = new Set(nativeEditor ? [] : shown("canvas", modal));
    const oldImages = new Set(nativeEditor ? [] : shown("img", modal).map(e=>e.src));
    const coverFile = files.get(slot);
    attach(slot, input);
    const done = await wait(() => {
      verifyDirection();
      const rendered = nativeEditor ? backgrounds().some(bg=>!oldBackgrounds.has(bg)) :
        shown("img",modal).some(e=>e.complete && e.naturalWidth>100 && !oldImages.has(e.src)) ||
        shown("canvas",modal).some(e=>e.width>500 && !canvases.has(e));
      if (!rendered || busy()) return false;
      const actions = shown("button,[role=button]",modal).filter(e=>active(e) &&
        (nativeEditor ? text(e)==="完成" : ["确定","完成"].includes(text(e))));
      return unique(actions,"封面确认",true);
    }, 25000, "封面预览未就绪，请在平台核对");
    click(done, word);
    let last;
    const saved = await wait(() => {
      if (visible(modal)) return false;
      const src = preview();
      const stable = src && src !== previous && src !== firstFrame && src === last;
      last = src;
      return stable && src;
    }, nativeEditor ? 55000 : 10000, "封面未能回读");
    if (!nativeEditor) return () => preview() === saved;
    // Saving the other side can replace a temporary preview with a CDN URL.
    // Recheck the image in the same directional card, never just its aspect.
    const ratio = slot==="coverV" ? 3/4 : 4/3;
    function sample(image,sourceImage=false) {
      if (!image) return null;
      const w=image.naturalWidth || image.width, h=image.naturalHeight || image.height;
      if (!w || !h || (w<h)!==(ratio<1))return null;
      const centerCrop=Math.abs(w/h-ratio)>.02;
      if(centerCrop && !sourceImage)return null;
      // Compare against the platform's centered crop. This small, in-memory
      // readback sample is never an upload file and never changes the asset.
      const sw=centerCrop ? Math.min(w,h*ratio) : w;
      const sh=centerCrop ? Math.min(h,w/ratio) : h;
      const canvas=document.createElement("canvas");
      canvas.width=slot==="coverV" ? 24 : 32;
      canvas.height=slot==="coverV" ? 32 : 24;
      const ctx=canvas.getContext("2d",{willReadFrequently:true});
      try {
        ctx.imageSmoothingQuality="high";
        ctx.drawImage(image,(w-sw)/2,(h-sh)/2,sw,sh,0,0,canvas.width,canvas.height);
        const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;
        if (data.some((v,i)=>i%4===3 && v<245)) return null;
        return data;
      } catch {return null;}
    }
    const initial=sample(preview(true));
    const bitmap=await createImageBitmap(coverFile).catch(()=>null);
    let source;
    try {source=sample(bitmap,true);} finally {bitmap?.close();}
    function same(a,b,limit) {
      if (!a || !b) return false;
      let diff=0, high=0;
      for (let i=0;i<a.length;i+=4) {
        const error=Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]);
        diff+=error;
        if (error>120) high++;
      }
      return diff/(a.length*.75)<limit && high<a.length/4*.035;
    }
    return () => {
      const image=preview(true);
      const src=image && (image.currentSrc || image.src);
      if (!src || src===firstFrame || src===previous) return false;
      if (src===saved) return true;
      if (!/^(https:|blob:)/.test(src)) return false;
      const current=sample(image);
      return same(source,current,10) || (!source && same(initial,current,4));
    };
  }

  const productAttrs = ["data-product-id", "data-spu-id", "data-deal-id", "data-goods-id"];
  const promotionSelector = [...productAttrs,"data-poi-id"].map(a=>"["+a+"]").join(",");
  const popupSelector = [menuSelector, modalSelector, ".semi-popover", ".semi-dropdown"].join(",");
  const chosenSelector = '[data-selected=true],[class*=selectedProduct],[class*=selectedSpu],[class*=selectedPoi],[class*=selectedPOI]';
  const promoNames = ["位置","地理位置","团购","团购商品"];
  const idleNames = ["带货模式","请选择带货模式","输入地理位置","请选择团购商品","选择团购商品","请选择位置"];
  const firstLine = el => norm(el?.innerText?.trim().split(/\r?\n/)[0]);

  function poiTitle(card) {
    const name = unique(shown('[class^="name-"]',card),"门店名称",true);
    return name ? text(name) : firstLine(card).replace(/商场内有多家门店$/, "").trim();
  }

  // Only expand an omitted city on an actual mall row with a corroborating
  // address. Never match a tenant, a substring of an address, or the top rank.
  function poiMatches(card, name) {
    const label=poiTitle(card);
    if (label===name) return true;
    if (name.length<4 || !label.endsWith(name) || !/(百货|广场|购物中心|商城|购物城|商场)$/.test(name) ||
        !labels(["商场内有多家门店"],card).length) return false;
    const city=label.slice(0,-name.length);
    if (!/^[\u4e00-\u9fff]{2,8}$/.test(city)) return false;
    const address=unique(shown('[class^="address-"]',card),"门店地址",true);
    return !!address && new RegExp("^(?:[\\u4e00-\\u9fff]{2,9}(?:省|自治区))?"+city+"市").test(text(address));
  }

  function promotionItems(root, {mode, id, name}, readback = false) {
    const product = mode === "product";
    const attrs = product ? productAttrs : ["data-poi-id"];
    const other = product ? "[data-poi-id]" : productAttrs.map(a=>"["+a+"]").join(",");
    const itemSelector = [optionSelector,chosenSelector,"[class*=selected]","[class*=Selected]",
      product ? '[class*="spu-item"]' : '[class*="poi-item"]'].join(",");
    const nodes = new Set();
    for (const el of shown(promotionSelector + ",[data-id]",root)) {
      if (el.closest("[contenteditable],a,"+other)) continue;
      const ids = attrs.map(a=>el.getAttribute(a)).filter(Boolean);
      if (!ids.length) ids.push(el.dataset.id);
      if (id && ids.includes(id)) nodes.add(el.closest(itemSelector) || el);
    }
    if (id) {
      const keys = product ? ["商品ID","商品 ID"] : ["POI ID","位置ID","位置 ID"];
      if (product) keys.push("商品编号","团购商品ID","团购商品 ID","SPU ID");
      const variants = [id, ...keys.flatMap(key => ["：",": ", "： ",":"].map(sep => key + sep + id))];
      for (const el of labels(variants, root)) {
        const card = el.closest(itemSelector + ",.semi-select");
        if (card && root.contains(card)) nodes.add(card);
      }
    } else if (!product && name) {
      // A store name must be the whole first line, never an address or an arbitrary substring.
      const candidates = readback ? ".semi-select," + chosenSelector + ",[data-poi-id]" :
        optionSelector + ',[class*="poi-item"],[data-poi-id]';
      for (const el of shown(candidates, root)) {
        if (el.closest("a,[contenteditable],[class*=placeholder]")) continue;
        if (readback) {
          if (el.closest(popupSelector+","+optionSelector) || shown(".semi-select-selection-placeholder",el).length ||
              firstLine(el)!==norm(name)) continue;
        } else if (!poiMatches(el,norm(name))) continue;
        const owner = el.closest(readback ? ".semi-select," + chosenSelector : optionSelector);
        nodes.add(owner && root.contains(owner) && firstLine(owner) === norm(name) ? owner : el);
      }
    }
    const matches = [...nodes].filter(card => {
      if (!root.contains(card) || card.closest(other + ",a,[contenteditable]") || shown(other, card).length) return false;
      const marked = [card,...shown(promotionSelector,card)];
      const ids = marked.flatMap(el => attrs.map(a=>el.getAttribute(a)).filter(Boolean));
      if (!ids.length && card.dataset.id) ids.push(card.dataset.id);
      const explicit = product ? /(?:商品\s*(?:ID|编号)|SPU\s*ID)\s*[:：]\s*(\d+)/gi : /(?:位置|POI)\s*ID\s*[:：]\s*(\d+)/gi;
      for (const marker of text(card).matchAll(explicit)) ids.push(marker[1]);
      if (!id) return new Set(ids).size <= 1;
      return ids.every(value => value===id);
    });
    if (id && name && matches.length) {
      ensure(matches.every(e => text(e) === norm(name) || labels([norm(name)], e).length === 1 ||
        norm(text(e).replace(id, "")) === norm(name)), "推广 ID 对应名称不符");
    }
    return matches;
  }

  const isPromoInput = e => /^如\s*[：:]|推广标题/.test(e.placeholder) && !/搜索商品|商品名称|位置名称/.test(e.placeholder);
  const blockedPromoUI = el => /签署协议|同意协议|阅读并同意|授权登录|验证码|签订协议|确认发布/.test(text(el));

  async function addDeal(input, t, promo) {
    // Only the panel containing the product's ID or exact verified full name and the title field owns 添加.
    let panel = input.parentElement;
    while (panel && !panel.matches("body,html,main,form") &&
      !(text(panel).includes("推广标题") && labels(["添加"],panel).length)) panel = panel.parentElement;
    ensure(panel && !panel.matches("body,html,main,form") && !blockedPromoUI(panel), "请在原页核对推广标题及添加按钮");
    const verify = () => {
      ensure(visible(panel) && visible(input) && panel.contains(input) && !blockedPromoUI(panel), "推广标题面板发生变化");
      const ids = [panel, ...shown(promotionSelector,panel)].flatMap(e => productAttrs.map(a=>e.getAttribute(a)).filter(Boolean));
      for (const marker of text(panel).matchAll(/(?:商品\s*(?:ID|编号)|SPU\s*ID)\s*[:：]\s*(\d+)/gi)) ids.push(marker[1]);
      ensure(!shown("[data-poi-id]",panel).length && ids.every(id=>id===t.id), "推广标题面板商品 ID 不符");
      const hasName = !!norm(t.name) && labels([norm(t.name)],panel).length === 1;
      ensure((ids.includes(t.id) || hasName) && (!t.name || hasName), "未能确认推广标题所属商品");
    };
    verify();
    if (promo) {
      ensure(!value(input) || value(input) === promo, "推广标题已有其他内容，未覆盖");
      if (!value(input)) fill(input,promo);
    } else ensure(value(input), "请填写推广标题（最多 10 字）后再上传");
    const button = await wait(() => {
      verify();
      ensure(!promo || value(input) === promo, "推广标题回读不一致");
      const label = unique(labels(["添加"],panel), "商品添加按钮",true);
      const button = label?.closest("button,[role=button]") || label;
      return button && panel.contains(button) && active(button) && text(button)==="添加" && button;
    },3000,"未找到可用的商品添加按钮，请在原页核对");
    click(button,"添加团购商品");
  }

  // When the conversation pins commercial terms, require a unique, visible match
  // on the ID-matched card. Do not use the video caption or an unrelated result.
  function offerTerms(card, t, verified=false) {
    const label=text(card);
    const cents=v=>{const [n,f=""]=v.split(".");return n+"."+f.padEnd(2,"0");};
    if(t.price!==undefined) {
      const values=[...label.matchAll(/(?:[¥￥]|团购价\s*[:：]?\s*|售价\s*[:：]?\s*)\s*([0-9]+(?:\.[0-9]{1,2})?)(?![0-9.,，])/g),
        ...label.matchAll(/(?:^|[^0-9.,，])([0-9]+(?:\.[0-9]{1,2})?)\s*元/g)].map(r=>cents(r[1]));
      ensure((verified || values.length) && values.every(x=>x===cents(t.price)),"商品价格缺失、不符或存在多个价格");
    }
    if(t.stores!==undefined) {
      const counts=[...label.matchAll(/(?:^|[^0-9.,，])([0-9]+)\s*家(?:适用|可用)?(?:门店|店铺|店)?/g)].map(r=>r[1]);
      ensure((verified || counts.length) && counts.every(n=>n===t.stores),"适用门店数无法核实或与指定数量不同");
    }
  }

  async function promote(t) {
    const product = t.mode === "product";
    const byName = t.mode === "location" && t.id === "" && typeof t.name === "string" &&
      !!norm(t.name) && t.name.length <= 100 && !/[\r\n]/.test(t.name) &&
      ![...promoNames,...idleNames].includes(norm(t.name));
    ensure((product || t.mode === "location") && typeof t.id === "string" &&
      (/^\d{6,25}$/.test(t.id) || byName), "请提供完整商品编号、位置编号或完整门店名");
    for (const key of ["name","search","promotion_title"]) {
      if (t[key] == null) continue;
      ensure(typeof t[key] === "string" && !/[\r\n]/.test(t[key]) &&
        [...t[key]].length <= (key === "promotion_title" ? 10 : key==="name"?160:120), "商品名称、搜索词或推广标题格式有误");
    }
    const query = byName ? norm(t.name) : (product && norm(t.search)) || t.id;
    const promo = product ? norm(t.promotion_title) : "";
    const keywords = product ? ["团购","团购商品"] : ["位置","地理位置"];
    const heading = unique(labels(["添加标签"]), "添加标签区");
    const row = rowFor(heading, ".semi-select") || unique(shown("#douyin_creator_pc_anchor_jump"), "挂载栏", true);
    ensure(row, "未找到推广类型选择框");
    // The type, 带货模式 and POI search are often three sibling Semi selects.
    const controls = () => shown(".semi-select",row).filter(e => !e.closest(popupSelector));
    const selector = () => unique(controls().filter(e => promoNames.includes(firstLine(e))), "推广类型选择框");
    const isType = () => keywords.includes(firstLine(selector()));
    const committed = () => {
      const markers = shown(promotionSelector + "," + chosenSelector, row)
        .filter(e => !e.closest(popupSelector+","+optionSelector) && !selector().contains(e));
      const filled = controls().filter(e => e !== selector() && firstLine(e) &&
        !idleNames.includes(firstLine(e)) && !shown(".semi-select-selection-placeholder",e).length);
      return [...markers,...filled];
    };
    let promoVerified = false, termsVerified = false, expected=t;
    const selected = () => {
      if (!row.isConnected || !isType()) return false;
      const items = promotionItems(row, expected, true).filter(e => !e.closest(popupSelector+","+optionSelector));
      if (items.length !== 1 || !committed().every(e => items[0].contains(e) || e.contains(items[0]))) return false;
      if(product)offerTerms(items[0],t,termsVerified);
      const titleInputs = shown("input",row).filter(e => !e.closest(popupSelector) && isPromoInput(e));
      if (!promo) return true;
      if (titleInputs.length) return titleInputs.length === 1 && value(titleInputs[0]) === promo;
      return promoVerified || labels([promo],row).filter(e=>!e.closest(popupSelector)).length === 1;
    };
    if (byName && run.verifiedPoi?.query===query) expected={...t,name:run.verifiedPoi.name};
    if (selected()) {
      if(byName) run.poiName=expected.name;
      return selected;
    }
    expected=t;
    ensure(!committed().length, "页面已有其他推广，请核对原稿");
    if (!isType()) {
      const before = new Set(shown(optionSelector));
      const control = selector();
      click(control, "推广类型");
      const option = await wait(() => unique(shown(optionSelector).filter(e =>
        !before.has(e) && keywords.includes(text(e)) && !e.closest("a,[aria-disabled=true]")), "推广类型", true),
        5000, "当前发布页没有可选的推广类型，请检查团购或位置权限");
      click(option, "推广类型");
      await wait(isType, 5000, "未能回读推广类型");
      if (selected()) return selected;
      ensure(!committed().length, "页面已有其他推广，请核对原稿");
    }
    const entryNames = product ? ["请选择团购商品","选择团购商品"] : ["输入地理位置","请选择位置"];
    const placeholder = product ? /搜索商品|商品名称|商品\s*ID|搜索团购/i : /位置名称|输入相关位置|输入地理位置|搜索位置|搜索地点/;
    const before = new Set(shown(popupSelector));
    const entry = await wait(() => unique(labels(entryNames, row), "推广入口", true) ||
      (shown("input",row).some(e => placeholder.test(e.placeholder)) && row), 5000,"未找到推广入口");
    const trigger = entry.closest(".semi-select");
    const alreadyOpen = !product && trigger?.classList.contains('semi-select-open') &&
      shown('#domestic').length===1 && shown('.semi-popover').length===1;
    if (entry !== row && !alreadyOpen) click(trigger || entry, "推广入口");
    const owned = el => row.contains(el) || (el.closest(popupSelector) &&
      (!before.has(el.closest(popupSelector)) || (alreadyOpen && el.closest('.semi-popover')?.querySelector('#domestic'))));
    let locationMenu, domesticTab;
    if (!product) {
      domesticTab = () => unique(shown("#domestic").filter(owned),"国内位置页签",true) ||
        unique(labels(["国内"]).filter(owned), "位置范围", true);
      const anchor = trigger?.closest("#douyin_creator_pc_anchor_jump");
      const domestic = anchor ? await wait(domesticTab, 5000, "未找到国内位置选项，请在原页核对") : domesticTab();
      if (domestic) {
        locationMenu = domestic.closest(".semi-popover") || domestic.closest(popupSelector);
        if (!checked(domestic) && !checked(toggle(domestic)) && !domestic.querySelector('[class*="item-text-selected"]'))
          click(domestic, "位置范围");
        if (anchor) {
          // Switching region replaces or resets the controlled input. Wait
          // for the region switch, then locate the live field again.
          const start=performance.now();
          await wait(()=>{
            const current=domesticTab();
            if (!current || performance.now()-start<480) return false;
            if (current.querySelector('[class*="item-text-"]') &&
                !current.querySelector('[class*="item-text-selected"]') && !checked(current)) return false;
            locationMenu=current.closest(".semi-popover") || current.closest(popupSelector);
            return !!locationMenu;
          },3500,"国内位置列表未就绪");
        }
      }
    }
    const getSearch = () => {
      if (!product && trigger) {
        const own=unique(shown(".semi-select-input > input.semi-input",trigger)
          .filter(e=>active(e) && !e.readOnly && ["search","text"].includes(e.type)),"门店搜索框",true);
        if(own)return own;
      }
      const candidates = shown("input").filter(e => active(e) && !e.readOnly && owned(e) &&
        ["text","search"].includes(e.type) && !isPromoInput(e));
      return unique(candidates.filter(e => placeholder.test(e.placeholder)), "推广搜索框", true) ||
        unique(candidates.filter(e => !e.placeholder && (trigger?.contains(e) ||
          e.matches(".semi-input") && e.closest(".semi-popover"))), "推广搜索框", true);
    };
    let search = await wait(getSearch, 6000, "未找到推广搜索框");
    const scope = search.closest(popupSelector) || row;
    ensure(!search.value || search.value === query, "已有其他搜索内容，请核对原稿");
    ensure(!blockedPromoUI(scope), "推广弹窗需人工核对");
    async function findCard(term, fallback = false) {
      guard();
      if(product) {
        search.focus();
        fill(search,term);
        search.dispatchEvent(new KeyboardEvent("keyup",{key:term.slice(-1),bubbles:true}));
      } else {
        const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
        for(let n=0;n<2;n++) {
          search=await wait(getSearch,1400,"找不到当前门店搜索框");
          ensure(isType() && (!value(search)||value(search)===term),"门店搜索内容已改变，未覆盖");
          search.focus();
          for (const input of ["",term]) {
            if (!search.isConnected) break;
            setter.call(search,input);
            search.dispatchEvent(new Event("input",{bubbles:true}));
          }
          if(search.isConnected)search.dispatchEvent(new Event("change",{bubbles:true}));
          await new Promise(resolve=>setTimeout(resolve,200));
          guard();
          const current=getSearch();
          if (current && value(current)===term) { search=current; break; }
          ensure(!current || !value(current),"门店搜索内容已改变，未覆盖");
          ensure(!n,"抖音位置搜索框未保留门店名，请核对国内位置选项");
        }
      }
      let last, since;
      const began = Date.now();
      return wait(() => {
        ensure(search.isConnected && value(search) === term && isType(), "搜索内容或推广类型已改变");
        if(locationMenu && !visible(locationMenu)) {
          const tab=domesticTab();
          const popup=tab?.closest(".semi-popover") || tab?.closest(popupSelector);
          last=null;
          if (!popup) return false;
          locationMenu=popup;
        }
        const roots = locationMenu ? [locationMenu] :
          [scope,...shown(popupSelector).filter(e => !before.has(e) && !scope.contains(e))];
        const options = new Set(roots.filter(visible).flatMap(root => promotionItems(root,t))
          .filter(e => e.closest(popupSelector + "," + optionSelector + ",[class*=spu-item],[class*=poi-item]")));
        const candidate = unique([...options],"推广候选",true);
        if (last !== candidate) { last = candidate; since = Date.now(); }
        if (candidate && !busy() && Date.now()-since >= 400 &&
            (product || Date.now()-began >= 800)) return {candidate};
        if (fallback && !candidate && Date.now()-began >= 2800) return {candidate: null};
      }, 8000, byName ? "未找到唯一的完整门店名，请使用位置 ID" : "无法确认推广候选的完整 ID，请在原页核对");
    }
    let {candidate: target} = await findCard(query, product && query !== t.id);
    if (!target) ({candidate: target} = await findCard(t.id));
    ensure(!blockedPromoUI(target.closest(popupSelector) || scope) &&
      !/同意|授权|协议|立即发布/.test(text(target)) && !target.closest("form button:not([type])"),
      "请在原页核对推广选项");
    if(product){offerTerms(target,t);termsVerified=true;}
    if (byName) {
      ensure(poiMatches(target,norm(t.name)),"抖音门店候选已改变");
      expected={...t,name:poiTitle(target)};
    }
    click(target, "推广候选");
    const attached = () => !dialogs().length && !shown(menuSelector).length &&
      (scope === row || !visible(scope)) && selected();
    if (product) {
      // Some cards attach directly; others open a separate product details step.
      const result = await wait(() => {
        const input = unique(shown("input").filter(e => owned(e) && isPromoInput(e)), "推广标题输入框",true);
        if (input) return {input};
        return attached() && {direct:true};
      }, 6000, "未能核对选中的商品 ID，请在原页核对");
      if (result.input) {
        await addDeal(result.input,t,promo);
        promoVerified = true;
      }
      else ensure(!promo || labels([promo],row).length === 1, "未能确认推广标题，请在原页核对");
    }
    await wait(attached, 6000, byName ? "位置未回读到完整门店名" : "推广选择未回读到完整 ID");
    if (byName) {
      run.poiName=expected.name;
      run.verifiedPoi={query,name:expected.name};
    }
    return selected;
  }

  function buttonSelector(p = run.p) {
    return ["button", "[role=button]", p.submit].filter(Boolean).join(",");
  }

  // Read the signed-in creator's own drafts/submissions in the same origin.
  // No page text, redirect, or button click is by itself a Bilibili receipt.
  const biliId=/^BV[0-9a-zA-Z]{10}$/;
  const biliCaption=s=>typeof s==="string" ? s.normalize("NFKC").replace(/[\s\u200b-\u200d\ufeff]/gu,"") : "";
  async function biliArchives() {
    page("bilibili",false);
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),3500);
    try {
      const response=await fetch("/x/web/archives?status=is_pubing,pubed,not_pubed&pn=1&ps=20",{
        method:"GET",credentials:"same-origin",mode:"same-origin",redirect:"error",
        cache:"no-store",signal:controller.signal
      });
      if (!response.ok) return null;
      const json=await response.json(), rows=json?.data?.arc_audits;
      if (json?.code!==0 || !Array.isArray(rows)) return null;
      return rows.map(row=>{
        const arc=row?.Archive;
        ensure(typeof arc?.title==="string" && norm(arc.title),"稿件列表数据不完整");
        const time=Number(arc.ctime)||0;
        return {title:norm(arc.title), bvid:typeof arc.bvid==="string" && biliId.test(arc.bvid)?arc.bvid:null,
          created:time>1e12 ? time/1000 : time, duration:Number(arc.duration)||0,
          description:biliCaption(arc.desc ?? arc.description),
          state:["审核中","已通过","已发布","已退回","未通过","已锁定","待审核","转码中"].includes(arc.state_desc) ?
            arc.state_desc : ""};
      });
    } catch { return null; }
    finally { clearTimeout(timeout); }
  }

  async function biliBaseline(m) {
    ensure(m.platform==="bilibili" && m.runId,"B站回执任务无效");
    const p=page("bilibili");
    const title=value(field(p.title));
    const at=Date.now(), description=biliCaption(m.expectedDescription);
    // The page may have no player, or still be showing a cover editor clip.
    const seconds=Number.isFinite(m.expectedDuration) && m.expectedDuration>0 ?
      m.expectedDuration : Number(preview()?.duration);
    const duration=Number.isFinite(seconds) && seconds>0 ? seconds : 0;
    const rows=title ? await biliArchives() : null;
    const known=rows && !rows.some(row=>row.title===title && !row.bvid) ?
      rows.map(row=>row.bvid).filter(Boolean) : null;
    return {runId:m.runId,documentId,title,known,at,duration,description};
  }

  async function readBiliOutcome(m) {
    const base=m.baseline;
    ensure(m.platform==="bilibili" && base?.runId && base.runId===m.runId,"B站回执与本次指令不符");
    page("bilibili",false);
    if (!base.title || !Array.isArray(base.known) || !Number.isFinite(base.at) ||
        Date.now()<base.at || Date.now()-base.at>180000)
      return {hint:"未获取有效的投稿前稿件列表，需核对原稿，勿重投"};
    if (base.documentId===documentId && (observed?.runId!==m.runId || observed.platform!=="bilibili"))
      return {hint:"未发现本次投稿动作"};
    const rows=await biliArchives();
    if (!rows) return {hint:"B站稿件列表暂时不可用，勿重投"};
    const found=rows.filter(row=>row.title===base.title && !base.known.includes(row.bvid));
    if (found.length>1) return {hint:"本次发现多条新增同名稿件，需核实，勿重投"};
    const item=found[0];
    if (item?.bvid) {
      if (!(item.created>0 && item.created>=base.at/1000-20 && item.created<=Date.now()/1000+20))
        return {hint:"B站同名稿件缺少有效的本次投稿时间，暂不采信"};
      if (base.duration && !(item.duration>0 && Math.abs(item.duration-base.duration)<=1.5))
        return {hint:"B站同名稿件时长缺失或与原片不符，暂不采信"};
      if (base.description && item.description && base.description!==item.description)
        return {hint:"B站同名稿件简介与原稿不符，暂不采信"};
      return {proof:"B站稿件列表已核验本次新增投稿 "+item.bvid+(item.state ? "，"+item.state : ""),bvid:item.bvid};
    }
    const alert=shown('[role=alert],[role=dialog],.bcc-message-content,.bcc-form-item-error,[class*=toast]')
      .filter(node=>!node.closest('[contenteditable],.ql-editor,textarea,nav,a')).map(text);
    if (alert.some(msg=>msg.includes("请添加创作声明"))) return {hint:"B站仍要求添加创作声明，未再次点击"};
    if (alert.some(msg=>/投稿失败|视频上传失败|安全验证|验证码|必填/.test(msg)))
      return {hint:"B站出现验证或表单提示，未再次点击"};
    const success=observed?.runId===m.runId && observed.read();
    return {hint:success ? "B站显示投稿成功，尚未核验新增 BV 号" : "B站尚未返回可核验的新增 BV 号"};
  }

  const results = {
    douyin:["发布成功","作品发布成功","作品已提交审核"],
    kuaishou:["发布成功","作品发布成功","作品已提交审核"],
    wechat:["发表成功","已提交审核","视频发表成功"],
    bilibili:["投稿成功","稿件投递成功","投稿成功！"]
  };
  let observed;
  function feedbackNodes(platform) {
    return shown('[role=alert],[role=status],.semi-toast-content,.ant-message-notice-content,.weui-desktop-toast,main h1,main h2,.bcc-message-content')
      .filter(node=>results[platform].includes(text(node)));
  }
  function observedClick(button,platform,runId) {
    const seen=new Map(feedbackNodes(platform).map(node=>[node,text(node)]));
    observed={runId,platform,proof:""};
    observed.read=()=>{
      const fresh=feedbackNodes(platform).find(node=>seen.get(node)!==text(node));
      if(fresh) observed.proof=text(fresh);
      return observed.proof;
    };
    if(platform==="douyin") {
      const events={bubbles:true,view:window};
      button.dispatchEvent(new MouseEvent("mousedown",events));
      button.dispatchEvent(new MouseEvent("mouseup",events));
    }
    button.click();
    observed.read();
  }

  function submitButton(optional = false, p = run.p) {
    let choices=shown(buttonSelector(p)).filter(e => p.buttons.includes(text(e)) &&
      !e.closest([modalSelector, menuSelector, "a,[contenteditable],nav,[role=menubar],.vertical-menu"].join(",")));
    if (p===editors.bilibili) {
      // A standalone span.submit-add is clickable. Inside a real button it
      // is the label, not a second action. Never collapse sibling buttons.
      const owner="button,[role=button]";
      choices=choices.filter(e=>!e.closest(".bcc-dialog,.cover-editor,label,[role=checkbox]") &&
        !e.parentElement?.closest(owner) &&
        !e.querySelector(owner+",a,input,label,[role=checkbox]") &&
        !/同意|协议|条款|授权|声明/.test([e.title,e.getAttribute("aria-label")].join(" ")) &&
        (e.matches(owner) || !choices.some(child=>child!==e && e.contains(child))));
    }
    return unique(choices,"正式发布按钮",optional);
  }

  function channelStatus(pattern) {
    if (![editors.kuaishou.origin, editors.wechat.origin, editors.bilibili.origin].includes(location.origin)) return false;
    return all('.media-status-content,.status-msg,[class*="upload-progress"],.weui-desktop-form__tips_warn,[role=alert],div,span,p')
      .some(e=>!e.children.length && e.textContent.length<100 && pattern.test(e.textContent.replace(/\s/g,"")) &&
        visible(e) && !e.closest('[contenteditable],.input-editor,.ql-editor,textarea,nav,a'));
  }

  function busy() {
    if (channelStatus(/^(?:视频|文件)?(?:正在上传(?:视频)?|上传(?:视频)?中|正在转码|转码中|视频处理中)(?:[:：]?\d+%)?$/)) return true;
    if (location.origin===editors.wechat.origin && shown('.vertical-cover-wrap,.horizontal-cover-wrap,.horizon-cover-wrap')
      .some(e=>/生成中|加载中|处理中/.test(text(e)))) return true;
    return shown('[role=progressbar],[aria-busy=true],.semi-spin-spinning,.semi-upload-file-status-uploading,.ant-upload-list-item-uploading')
      .some(e => {
        // A cover timeline or a recommendation widget is not a video transfer.
        if(run?.platform==="bilibili" && e.matches('[role=progressbar]') &&
          !e.closest(biliFileRow+",.bcc-upload-wrapper,[class*=video-upload],[class*=upload-progress]"))return false;
        return !e.hasAttribute("aria-valuenow") || +e.getAttribute("aria-valuenow") < +(e.getAttribute("aria-valuemax") || 100);
      }) ||
      labels(["上传中", "视频上传中", "正在上传", "转码中", "视频处理中", "正在上传视频"]).length > 0;
  }

  function problems() {
    if (channelStatus(/^(?:标题包含特殊字符|短标题.{0,12}(不合规|不符合|不能|至少)|(?:短标题|标题|视频描述|描述|作品描述|视频封面|封面)(?:为|是)?(?:必填|不能为空)|(?:视频)?(?:上传失败|转码失败|上传出错|格式不支持)|请添加创作声明)/)) return true;
    const errors = shown('[role=alert],.semi-form-field-error-message,.ant-form-item-explain-error,.weui-desktop-form__tips_warn,.bcc-form-item-error')
      .filter(e => /必填|不能为空|请输入|不符合|失败|违规|验证码|安全验证|错误/.test(text(e)));
    return errors.length || labels(["上传失败", "视频上传失败", "转码失败", "安全验证", "验证身份"]).length;
  }

  function preview() {
    return unique(shown("video").filter(e => !e.closest('.capture-video-container,.edit-cover-dialog') &&
      (e.currentSrc || e.src || e.querySelector("source[src]"))),
      "视频预览", true);
  }

  const srcOf = video => video?.currentSrc || video?.src || video?.querySelector("source")?.src;

  async function restoreDouyinPreview() {
    if (preview() || dialogs().length) return;
    // Saving a cover unmounts the player. Return to the video preview
    // in the same post, never click the adjacent "重新上传" action.
    const tabs=shown('[class*="previewTab-"] [class*="tabContainer-"] > [class*="tabItem-"]');
    if (!tabs.length) return;
    const player=unique(tabs.filter(n=>text(n)==="预览视频"),"视频预览页签");
    const covers=unique(tabs.filter(n=>text(n)==="预览封面/标题"),"封面预览页签");
    const selected=n=>[...n.classList].some(s=>s.startsWith("active-")) || n.getAttribute("aria-selected")==="true";
    ensure(tabs.length===2 && player.parentElement===covers.parentElement && selected(player)!==selected(covers),
      "预览页签状态不明确");
    if (selected(covers)) click(player,"预览视频");
    await wait(()=>!dialogs().length && !busy() && preview()?.readyState>=1 && videoState(),
      15000,"切回视频预览后仍未能确认原片，保留原页，请勿重复上传");
  }

  function confirmed() {
    const messages = ["上传成功", "上传完成", "视频上传成功", "视频上传完成", "转码完成", "视频转码完成", "替换视频", "更换视频"];
    const unrelated = [modalSelector, menuSelector, '[class*=cover],[class*=Cover],[data-slot^="cover"]'].join(",");
    if (labels(messages).some(e => !e.closest(unrelated))) return true;
    // These editors replace the picker with a dated preview and a separate re-upload action.
    // Do not treat a lone picker or "重新上传" shown for an error as a success.
    if (["douyin","kuaishou","wechat"].includes(run?.platform)) {
      const video = preview();
      const retry = labels(["重新上传"]).filter(e => !e.closest(unrelated));
      if (retry.length === 1 && video?.readyState >= 1 && Number.isFinite(video.duration) &&
        video.duration > 0 && !video.error && !busy() && !problems() && submitButton(true)) return true;
    }
    // A completed unrelated progress bar (e.g. a cover upload) cannot confirm a video.
    return shown('[data-upload-status="success"],[data-upload-status="done"],.semi-upload-file-status-success,.ant-upload-list-item-done,[role=progressbar][aria-valuenow]')
      .some(e => {
        if (e.closest(unrelated)) return false;
        if (e.matches("[role=progressbar]") &&
          +e.getAttribute("aria-valuenow") !== +(e.getAttribute("aria-valuemax") || 100)) return false;
        const area = e.closest('[data-slot=video],[class*=video],[class*=Video]');
        return !!(area || (run?.file && text(e.parentElement).includes(run.file.name)));
      });
  }

  // The title bar and the individual part can both say "上传完成".
  // Only the part row couples the original filename to its own status.
  const biliFileRow=".file-item,.upload-item,.video-item,.part-item,.upload-file-item,.video-upload-item,[data-slot=video],[data-upload-item]";
  const biliUnrelated=modalSelector+","+menuSelector+",[class*=cover i],.ql-editor,[contenteditable],textarea,nav,a,#tag-container";
  const biliComplete=["上传完成","上传成功","视频上传完成","视频上传成功","转码完成","视频转码完成"];
  function biliPartStatus(file,retained) {
    const filename=norm(file.name).normalize("NFC");
    const base=filename.replace(/\.mp4$/i,"");
    const exact=s=>{const name=norm(s).normalize("NFC");return !!name && (name===filename || name===base);};
    const inForm=e=>!e.closest(biliUnrelated);
    const names=[],done=[],swaps=[];
    // The current editor can render a bare filename text node next to
    // icons and a status span. Scan text once without joining adjacent rows.
    const tree=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    for(let node=tree.nextNode();node;node=tree.nextNode()){
      if(node.length>filename.length+64)continue;
      const word=norm(node.nodeValue);
      const list=exact(word)?names:biliComplete.includes(word)?done:
        ["更换视频","替换视频"].includes(word)?swaps:null;
      const e=node.parentElement;
      if(list && e && inForm(e) && visible(e) && !list.includes(e))list.push(e);
    }
    for(const e of all("[title],[data-filename],.file-name,.file-status")){
      if(!inForm(e))continue;
      if(!names.includes(e) && (exact(e.title)||exact(e.dataset.filename)||exact(e.textContent)) && visible(e))names.push(e);
      if(e.matches(".file-status") && !done.some(d=>e.contains(d)) && biliComplete.includes(text(e)) && visible(e))done.push(e);
    }
    const rows=shown(biliFileRow).filter(e=>inForm(e) &&
      !shown(biliFileRow,e).some(inForm) &&
      (names.some(n=>e.contains(n)) || (done.some(d=>e.contains(d)) && !e.matches(".video-item,[data-slot=video]")) || swaps.some(s=>e.contains(s)) ||
        /上传中|未完成|上传失败/.test(text(e))));
    const pending=reason=>({ready:false,reason});
    if(rows.length>1 || swaps.length>1)return pending("分 P 列表中存在多个视频");
    let row=rows[0];
    if(!row){
      // On builds without named CSS classes, follow the filename up to
      // the nearest part controls. Never join evidence across the form.
      const roots=new Set();
      for(const name of names) {
        for(let box=name;box && !box.matches("body,main,form,html");box=box.parentElement) {
          if(box.querySelector('#tag-container,.cover,.submit-add,input[placeholder*="稿件标题"]'))break;
          if(swaps.some(s=>box.contains(s)) || (!swaps.length && done.some(d=>box.contains(d)))){
            roots.add(box);break;
          }
        }
      }
      if(roots.size>1)return pending("原片对应多个分 P 行");
      row=[...roots][0];
    }
    if(row) {
      const line=text(row).replace(filename,"").replace(base,"");
      if(!names.some(n=>row.contains(n)))return pending("分 P 文件名与本次原片不符");
      if(/上传失败|转码失败|上传出错|上传错误|格式不支持/.test(line))throw Error("B站分 P 行提示上传或转码失败，未投稿");
      if(/未上传|未完成|上传中|正在上传|上传暂停|等待上传|正在转码|转码中|处理中/.test(line))
        return pending("原片仍在上传或处理中");
      if(done.filter(d=>row.contains(d)).length!==1)return pending("原片所在的分 P 行还未显示上传完成");
      if(shown('[role=progressbar][aria-valuenow]',row).some(e=>
        +e.getAttribute('aria-valuenow')<+(e.getAttribute('aria-valuemax')||100)))return pending("原片进度尚未完成");
      run.biliNamed=true;
      return {ready:true,source:"part_row"};
    }
    if(run.biliNamed || swaps.length || run.draftTime)return pending("没有找到与原片匹配的分 P 行");
    // Older layouts keep the exact File/preview and a separate status label.
    // A replace button, global progress bar or typed title alone is not proof.
    if(!retained || names.length)return pending("原片控件已重绘，等待同一行的文件名和上传完成标记");
    return done.length===1 ? {ready:true,source:"retained_media"} : pending("原片上传完成标记未就绪");
  }

  function videoState() {
    const {input, file} = run;
    const video = preview();
    const src = srcOf(video);
    const bili=run.platform==="bilibili";
    ensure(!run.preview || run.preview === src || (bili && !src), "视频预览已更换或丢失");
    if (src) run.preview = src;
    for (const control of inputs(true)) {
      ensure(!control.files.length || (control === input && control.files[0] === file && control.files.length === 1),
        "发现其他视频，请核对原稿");
    }
    if (input?.isConnected && input.files.length) {
      ensure(input.files.length === 1 && input.files[0] === file, "视频已更换");
      run.hadInput = true;
    } else if (run.hadInput && !src && !bili && run.platform!=="wechat") {
      throw Error("视频上传控件已重置，无法核实原片");
    }
    if(bili){
      const retained=(input?.isConnected && input.files[0]===file) || !!src;
      run.biliUpload=biliPartStatus(file,retained);
      return run.biliUpload.ready;
    }
    // Platform-side acknowledgement is required even when the file input echoes our File.
    // If the platform destroys its input we additionally require a stable preview or filename.
    const bound = (input.isConnected && input.files[0] === file) || src || labels([file.name]).length;
    return !!((bound && confirmed()) || (run.platform==="wechat" && channelMediaReady()));
  }

  async function waitForBiliUpload() {
    const owner=run;
    let why="原片上传状态待确认", first=null;
    await wait(()=>{
      ensure(run===owner && run.phase==="prepared","B站稿件已变化，未投稿");
      ensure(!problems(),"B站提示上传、转码或表单错误，未投稿");
      const ready=videoState();
      const processing=busy();
      if(!ready || processing) {
        why=processing?"平台仍在上传或转码":run.biliUpload.reason;
        first=null;return false;
      }
      if(first===null)first=Date.now();
      return Date.now()-first>=200;
    },120000,()=>"B站原片核对超时 · "+why+"，未投稿，勿重复上传");
  }

  function ensureBlank(p) {
    ensure(!dialogs().length && !busy() && !preview() && !confirmed() &&
      !value(field(p.title)) && !value(field(p.desc)) &&
      !all('input[type=file]').some(e => e.files?.length), "发布页已有原稿、上传或弹窗，请保留原稿并选择新的空白发布页。");
  }

  function rememberField(selector, wanted, label) {
    const el = field(selector);
    if (!el && !wanted) return;
    ensure(el, label + "尚未加载");
    const generated = label === "标题" && [run.file.name, run.file.name.replace(/\.[^.]+$/, "")].includes(value(el));
    const previous = run.written.get(label);
    const ours = previous?.el === el && previous.value === value(el);
    ensure(run.direct || !value(el) || generated || value(el) === norm(wanted) || (ours && wanted), label + "已有其他内容，未覆盖");
    if (wanted && value(el) !== norm(wanted)) fill(el, wanted);
    const initial = value(el);
    if (wanted) run.written.set(label, {el, value: initial});
    run.checks.push([label, () => field(selector) === el && value(el) === initial]);
  }

  function watchChanges() {
    run.listeners = new AbortController();
    const options = {capture: true, signal: run.listeners.signal};
    const onChange = e => {
      if (e.target.matches?.("input[type=file]") && e.target !== run.transferring) run.changed = true;
    };
    const listen = (event, handler) => {
      for (const root of editorRoots()) root.addEventListener(event, handler, options);
    };
    listen("change", onChange);
    listen("input", onChange);
    listen("drop", e => { if (e.dataTransfer?.files.length) run.changed = true; });
    // Observe manual submissions, never suppress them or issue a second click.
    listen("click", e => {
      const button = e.target.closest?.(buttonSelector());
      if (button && run.phase !== "attempted" && run.p.buttons.includes(text(button))) run.externalSubmit = true;
    }, options);
    listen("submit", e => {
      if (run.phase !== "attempted" && all(buttonSelector(), e.target).some(b => run.p.buttons.includes(text(b)))) {
        run.externalSubmit = true;
      }
    }, options);
  }

  // A freshly attached reader has no run listeners yet. Observe, but never
  // cancel, a manual click during the handshake or the file hash check.
  let biliClickSeen=false, watchingBili=false;
  function watchBiliHandoff() {
    if(watchingBili)return;
    watchingBili=true;
    const p=editors.bilibili;
    const seen=el=>el && p.buttons.includes(text(el));
    document.addEventListener("click",e=>{
      if(seen(e.target.closest?.(buttonSelector(p))))biliClickSeen=true;
    },{capture:true,passive:true});
    document.addEventListener("submit",e=>{
      if(seen(e.submitter)||all(buttonSelector(p),e.target).some(seen))biliClickSeen=true;
    },{capture:true,passive:true});
  }

  // Discovery is read only. A different tab must present evidence beyond
  // visible text. Older records may lack a document origin, so verify bytes.
  async function inspectBiliDraft(m) {
    const p=page("bilibili"), prior=m.prior, meta=m.media?.video;
    ensure(m.platform==="bilibili" && prior?.run && Number.isFinite(prior.time) &&
      /^[a-f0-9]{64}$/.test(meta?.sha256) && m.title,"缺少原稿核对信息");
    watchBiliHandoff();
    const answer=kind=>({kind:biliClickSeen?"attempted":kind,documentId});
    const sameDoc=Number.isFinite(prior.origin) && prior.origin===performance.timeOrigin;
    const legacy=m.sameTab===true && prior.origin==null && performance.timeOrigin<=prior.time;
    const own=run?.id===prior.run;
    const title=value(field(p.title));
    const selected=inputs(true).filter(e=>e.files.length);
    if(!sameDoc && !legacy && !own && title!==norm(m.title))return answer("different");
    if(manualAttempt||observed||run?.externalSubmit||run?.phase==="attempted")return answer("attempted");
    if(run && (!own||run.changed||run.preparing||run.phase!=="prepared"))return answer("changed");
    if(!title && !selected.length && !confirmed() && !preview() && !busy() &&
       !value(field(p.desc)) && !run && !dialogs().length && !biliEditing())return answer("empty");
    if(title!==norm(m.title))return answer("changed");
    if(performance.timeOrigin>prior.time || (prior.origin!=null && !sameDoc))return answer("different");
    if(sameDoc || legacy || own)return answer(m.sameTab?"same":"match");
    if(selected.length!==1 || selected[0].files.length!==1)return answer("different");
    const el=selected[0],f=el.files[0];
    if(f.size!==meta.size || await sha(f)!==meta.sha256)return answer("different");
    return answer(el.isConnected && el.files[0]===f?"match":"changed");
  }

  // One already populated Bilibili editor, retained after a pre-intent
  // failure. No file write, keypress, field edit, cover click or navigation.
  // The worker verifies the old tab, run, asset hashes and exact task first.
  async function resumeBiliDraft(m) {
    const {task:t,media,prior}=m;
    ensure(!m.expectedDocument || m.expectedDocument===documentId,"B站原稿文档在核对后发生变化，未投稿");
    const owned=run && run.id===prior?.run && run.phase==="prepared" && !run.preparing &&
      !run.changed && !run.externalSubmit && run.resumeSha===media?.video?.sha256;
    ensure(!biliClickSeen && (!run || owned) && !manualAttempt && !observed && m.platform==="bilibili" && m.runId &&
      (prior?.origin==null || prior.origin===performance.timeOrigin) &&
      prior?.run && prior.run!==m.runId && prior.cover_evidence?.editor_closed===true &&
      Number.isFinite(prior.time) && prior.time>=performance.timeOrigin && prior.time<=Date.now() &&
      t?.title && t.description && t.tags?.length && t.category && media?.coverH &&
      /^[0-9a-f]{64}$/.test(media?.video?.sha256),"B站原稿页面已刷新或任务不匹配，未重新上传");
    const p=page("bilibili");
    ensure(!dialogs().length && !biliDialogs().length && !biliEditing() && !shown(menuSelector).length,
      "B站原稿仍有弹窗，请保留原页");
    const input=unique(inputs(true).filter(e=>e.files.length),"B站原稿视频",true);
    ensure(!m.rebound || prior.origin===performance.timeOrigin || !!input || owned,
      "B站候选页缺少原片或原文档证据，未投稿");
    if(owned){guard();checkFields();}
    const file=input?.files[0] || media.video;
    const cover=biliCoverCard();
    ensure(cover && !biliEmpty(),"B站原稿横封面未保存");
    const imageKey=()=>cover.querySelector("img")?.src || getComputedStyle(cover).backgroundImage;
    const original=imageKey();
    run?.listeners?.abort();
    run={direct:true,id:m.runId,platform:m.platform,p,account:null,url:location.href,phase:"binding",
      input,file,checks:[],resume:true,resumeSha:media.video.sha256,coverEvidence:prior.cover_evidence,draftTime:prior.time};
    watchChanges();
    if(input)ensure(input.files.length===1 && file.size===media.video.size &&
      await sha(file)===media.video.sha256 && input.isConnected && input.files[0]===file,
      "B站原稿文件指纹已变化，未投稿");
    run.checks.push(["标题",()=>value(field(p.title))===norm(t.title)],
      ["简介",()=>value(field(p.desc))===norm(t.description)],
      ["B站标签",await bilibiliTags(t.tags,true)],["B站分区",await category(t.category,true)],
      ["横封面",()=>biliCoverCard()===cover && !biliEmpty() && imageKey()===original]);
    if(t.aiGenerated)run.checks.push(["AI 声明",await markAI(true)]);
    guard();
    checkFields();
    ensure(videoState() && run.biliUpload.source==="part_row","B站原稿的原片行或上传结果不符，未重新上传");
    run.phase="prepared";
    return {verified:true,origin:performance.timeOrigin};
  }

  async function prepare(m) {
    const p = bind(m), t = m.task;
    ensure(run.phase === "receive" && !buffers.size && files.has("video"), "原片传输未完成或已尝试上传");
    ensure(t && Array.isArray(t.tags || []) && (!t.promotion || ["none", "location", "product"].includes(t.promotion.mode)),
      "发布参数无效");
    if(m.requireBlank){
      ensure(["bilibili","wechat"].includes(m.platform) && !run.resume,"恢复页已绑定素材，未覆盖");
      ensureBlank(p);
    }
    run.phase = "prepare";
    let video;
    if (run.resume) {
      ensure(hashes.get(files.get("video")) === run.resumeSha, reopen);
      videoState();
      video = {name: run.file.name, size: run.file.size};
      files.delete("video");
    } else {
      if (!run.direct || m.requireBlank) ensureBlank(p);
      const input = await wait(videoInput, m.platform==="wechat"?60000:15000, "未找到视频上传入口");
      if (!run.direct || m.requireBlank) ensureBlank(p);
      run.phase = "upload";
      run.input = input;
      run.file = files.get("video");
      if (m.platform==="bilibili") {
        run.biliFresh=!shown("#tag-container .label-item-v2-content").length &&
          !value(field(p.title)) && !value(field(p.desc)) && !confirmed() && !preview();
      }
      if (m.platform==="wechat") {
        const root=input.getRootNode();
        run.channelStart={root,hadCard:!!channelPortrait(),
          hadMedia:!!shown(".media-status-content .tag-inner",root).length};
      }
      video = attach("video", input);
    }
    const tags = t.tags || [];
    const body = [!p.title && t.title, t.description].filter(Boolean);
    // Whether tags belong in a platform control must not depend on the frame
    // in which Vue happens to mount that control.
    const nativeTags = m.platform === "bilibili" && tags.length > 0;
    const caption = m.platform === "kuaishou" ? globalThis.yingxuKuaishouTopics.caption(body, tags) :
      [...body, ...(nativeTags ? [] : tags.map(tag => "#" + tag))].join(" ");
    let quietSince = 0, waitingFor="编辑器";
    // A ready-looking SPA form may render before an async upload even starts.
    await wait(() => {
      ensure(!dialogs().length, "平台出现弹窗，请在原页核对");
      ensure(!labels(["上传失败", "视频上传失败", "转码失败"]).length, "平台报告上传失败");
      waitingFor=busy() ? "视频转码" : "编辑器";
      if (waitingFor==="视频转码" || !submitButton(true) || (p.title && t.title && !field(p.title)) || (caption && !field(p.desc))) {
        quietSince = 0;
        return false;
      }
      if (m.platform==="kuaishou") {
        // A newly attached input and enabled caption do not prove that the
        // creator page has hydrated the editor. Don't bind transient blob URLs.
        const video=preview();
        if (document.visibilityState==="hidden" || (video && (video.readyState<1 ||
            !Number.isFinite(video.duration) || video.duration<=0 || video.error)) || !confirmed()) {
          waitingFor=document.visibilityState==="hidden" ? "快手发布页仍在后台，视频预览" : "快手上传回执或视频预览";
          quietSince=0;
          return false;
        }
        quietSince ||= Date.now();
        return Date.now()-quietSince>=600 && videoState();
      }
      if (m.platform==="wechat") {
        const progress = shown('.media-status-content,.status-msg,[class*="upload-progress"]')
          .some(e=>!e.closest("[contenteditable],.input-editor") && /^(?:正在上传|转码中|处理中|\d{1,2}%$)/.test(text(e)));
        // A blank Channels form can keep its publish button disabled until
        // the caption is filled. Require final video proof after filling.
        waitingFor=progress ? "视频转码" : "原片绑定";
        const owned=run.input.isConnected && run.input.files[0]===run.file;
        const freshCard=run.channelStart && !run.channelStart.hadCard && (availablePortrait() || null)?.getRootNode()===run.channelStart.root;
        if (progress || !(videoState() || owned || freshCard)) {
          quietSince = 0;
          return false;
        }
        quietSince ||= Date.now();
        return Date.now() - quietSince >= 1000;
      }
      quietSince ||= Date.now();
      return Date.now() - quietSince >= (confirmed() ? 400 : 1600);
    }, 120000, ()=>waitingFor+"尚未就绪，保留原页，请勿重复上传");
    run.phase = "fill";
    videoState();
    rememberField(p.title, p.title && t.title, "标题");
    rememberField(p.desc, caption, "正文或话题");
    const fields = {title: !!(p.title && t.title), caption: !!caption, ai: t.aiGenerated === true,
      coverV: files.has("coverV"), coverH: files.has("coverH"),
      category: m.platform === "bilibili" && !!t.category,
      promotion: m.platform === "douyin" && !!t.promotion && t.promotion.mode !== "none"};
    // Do not let an unavailable optional field prevent other independent requested fields.
    // An unresolved request still blocks submission. Never continue through an open popup.
    const errors=[];
    async function attempt(label,fn){
      guard();
      try {run.checks.push([label,await fn()]);}
      catch(e){
        guard();
        errors.push(label+" · "+e.message);
        ensure(!dialogs().length && !shown(menuSelector).length,errors.join(" / "));
      }
    }
    // Changing Bilibili categories can repopulate the automatic tags.
    if (fields.category) await attempt("B站分区",()=>category(t.category));
    if (nativeTags) await attempt("B站标签", async()=>{
      await wait(()=>unique(shown("#tag-container"),"B站标签区",true),12000,
        "原生标签区未就绪，未将标签写入正文，未投稿");
      return bilibiliTags(tags);
    });
    if (m.platform==="kuaishou" && (fields.ai || fields.coverV)) {
      // Leave the caption suggestion list before opening another portal.
      const editor=field(p.desc);
      if (editor && editor.contains(document.activeElement)) editor.blur();
      await wait(()=>!busy() && !dialogs().length && !shown(menuSelector).length &&
        document.visibilityState!=="hidden" && videoState(),12000,"快手视频未就绪或文案候选未关闭");
      checkKuaishouTopics();
    }
    if (fields.ai && m.platform!=="wechat") {
      await attempt("AI 声明", async()=> (await markAI()) || aiReady);
      if (m.platform==="kuaishou") {
        ensure(!errors.length,errors.join(" / "));
        ensure(ksAiSelected(),"快手作者声明未确认，未继续操作封面");
      }
      // Douyin animates its consent sheet. Do not stack a cover editor
      // over a delayed disclosure dialog even when opacity is still zero.
      if(m.platform==="douyin" && errors.length && all(".semi-modal-content").some(e=>
        e.getClientRects().length && /请选择声明类型|对作品内容添加声明/.test(e.textContent)))
        throw Error(errors.join(" / "));
    }
    for (const slot of ["coverV", "coverH"]) {
      const previous = run.covers.get(slot);
      if(previous)ensure(fields[slot] && hashes.get(files.get(slot))===previous.sha && previous.read(),
        "原封面已更改，请在平台原页核对");
      if(fields[slot])await attempt(slot==="coverV"?"竖封面":"横封面",async()=>{
        if(!previous) {
          const digest=await sha(files.get(slot));
          run.covers.set(slot,{sha:digest,read:await cover(slot)});
        }
        return run.covers.get(slot).read;
      });
    }
    if (fields.ai && m.platform==="wechat") await attempt("AI 声明", async()=> (await markAI()) || aiReady);
    if(fields.promotion) await attempt("抖音推广挂载",()=>promote(t.promotion));
    ensure(!errors.length,errors.join(" / "));
    if(m.platform==="douyin" && fields.coverV && fields.coverH)
      await wait(()=>run.covers.get("coverV").read() && run.covers.get("coverH").read(),4500,
        "双封面保存后与所选图片不一致或无法复核，请在原页核对");
    if (m.platform==="douyin" && (fields.coverV || fields.coverH)) await restoreDouyinPreview();
    if (m.platform === "douyin" && !fields.promotion) {
      run.checks.push(["推广选项", () => !shown('#douyin_creator_pc_anchor_jump .semi-select-filterable .semi-select-selection-text')
        .some(e=>!e.closest(popupSelector) && text(e) && !idleNames.includes(text(e))) && !shown("[data-product-id],[data-poi-id]")
        .some(e => !e.closest([menuSelector, optionSelector, modalSelector].join(",")))]);
    }
    guard();
    checkFields();
    if (m.platform==="wechat" && !videoState()) {
      await wait(()=>!busy() && videoState(),12000,"视频号未确认原片上传完成，保留原页，请勿重复上传");
      checkFields();
    }
    if (m.platform==="kuaishou" && preview() && !confirmed()) {
      await wait(()=>!busy() && videoState(),12000,
        "快手未确认视频加载完成，请切到原创作页等预览就绪，再续填同一稿件");
      checkFields();
    }
    run.phase = "prepared";
    const ready = !!(videoState() && !busy() && !dialogs().length &&
      !problems() && !!submitButton(true) && active(submitButton()));
    return {video, account: run.account, fields, ready,...(m.platform==="bilibili"?{origin:performance.timeOrigin}:{}),...(run.poiName?{location_name:run.poiName}:{}),
      ...(run.coverEvidence?{cover_evidence:run.coverEvidence}:{}),
      ...(fields.category?{category:run.categoryName||t.category}:{})};
  }

  function checkFields() {
    for (const [name, read] of run.checks) {
      ensure(read(), name + "已改变或无法复核，请在原页核对");
    }
  }

  function kuaishouTopicError() {
    // Some editors display “最多4个话题” as permanent help text.
    // Treat a plain limit hint as an error only inside a platform validation alert.
    const errors = shown('[role=alert],.ant-message-error,.ant-form-item-explain-error');
    const limitAlert = errors.some(el => /话题.{0,12}(?:超过|上限|过多)|(?:最多|至多).{0,8}个话题/.test(text(el)));
    return limitAlert || channelStatus(/话题(?:数(?:量)?)?(?:已超[出过]|过多|超限)/);
  }

  function checkKuaishouTopics() {
    if (run.platform !== "kuaishou") return;
    const topics = globalThis.yingxuKuaishouTopics;
    const editor = field(run.p.desc);
    ensure(editor && topics.count(value(editor)) <= topics.limit,
      "快手作品描述最多可含 4 个话题，请核对原稿");
    ensure(!kuaishouTopicError(), "快手提示话题数量超限，请核对原稿");
  }

  function checkPage() {
    guard();
    ensure(run.phase === "prepared", "原稿未准备好或已尝试提交");
    ensure(!dialogs().length && !shown(menuSelector).length, "页面仍有弹窗、声明或选项待确认");
    if(run.platform==="bilibili")ensure(!biliDialogs().length && !biliEditing(),"B站仍有弹窗待处理，未投稿");
    checkKuaishouTopics();
    ensure(!problems(), "平台有必填项或错误提示，请在原页核对");
    if(run.platform==="bilibili"){
      ensure(videoState(), "B站原片核对 · "+(run.biliUpload?.reason||"未收到上传完成标记"));
      ensure(!busy(),"B站视频仍在处理，未投稿");
    }else ensure(!busy() && videoState(), "未能确认视频上传完成，请核对原页，勿重复上传");
    checkFields();
    const b = submitButton();
    ensure(active(b), "平台发布按钮仍不可用，请在原页检查");
    return b;
  }

  async function checkSubmit(m) {
    bind(m);
    run.permit = null;
    await wait(()=>{
      ensure(!problems(), "平台有必填项或错误提示，请核对原稿");
      const candidate=submitButton(true);
      return candidate && active(candidate) && !busy() && (run.platform!=="bilibili" || videoState());
    },120000,"平台发布按钮在 120 秒内未就绪");
    const button = checkPage();
    run.permit = {button, time: performance.now()};
    return {ready: true};
  }

  function submit(m) {
    bind(m);
    const permit = run.permit;
    run.permit = null;
    ensure(permit && performance.now() - permit.time <= 30000, "请先复核原稿，已尝试提交的任务不可重试");
    const button = checkPage();
    ensure(permit.button === button, "发布按钮已变化，请回原页复核");
    run.phase = "attempted";
    try {
      observedClick(button,run.platform,m.runId);
    } finally {
      run.checks.length = 0;
      if (!run.direct) run.input = run.file = null;
    }
    // A click is only a dispatch attempt. Receipt verification belongs to the operator.
    return {clicked: true};
  }

  // A side-panel Publish click acts on the selected native editor, including a
  // form filled by the user before the panel opened. No saved upload is required.
  let manualPermit, manualAttempt;
  function currentSubmitButton(platform) {
    const p = page(platform);
    ensure(!dialogs().length && !shown(menuSelector).length, "请先完成平台弹窗或选项");
    ensure(!busy() && !problems(), "平台正在处理视频，或有必填项待处理");
    if (platform==="kuaishou") {
      const fieldValue = value(field(p.desc));
      ensure(globalThis.yingxuKuaishouTopics.count(fieldValue)<=4 && !kuaishouTopicError(),
        "快手最多允许 4 个话题，请先点上传更新文案");
    }
    const clip = preview();
    const channelVideo = platform==="wechat" && shown(".media-status-content .tag-inner").some(
      el=>["删除","重新上传","更换视频"].includes(text(el)));
    ensure(inputs(true).some(el=>el.files.length) || (clip && srcOf(clip) && !clip.error) ||
      confirmed() || channelVideo, "当前创作页尚无就绪的视频，请先上传");
    const button = submitButton(false,p);
    ensure(active(button), "平台发布按钮暂不可用，请查看创作页提示");
    return button;
  }

  async function route(m) {
    switch (m.op) {
      case "inspectRetainedFile": {
        const p=page(m.platform);
        ensure(["bilibili","wechat"].includes(m.platform) && m.media?.video?.sha256 && m.task?.title && m.task?.description,
          "缺少原任务核对参数");
        ensure(!biliClickSeen && !manualAttempt && !observed && !run?.externalSubmit && run?.phase!=="attempted",
          "原页已尝试投稿，只能查结果");
        const selected=inputs(true).filter(e=>e.files.length);
        if(m.platform==="wechat") {
          const empty=!selected.length && !preview() && !confirmed() && !busy() &&
            !dialogs().length && !value(field(p.title)) && !value(field(p.desc));
          if(empty)return {matched:true,empty:true,documentId};
          // This is a retained, pre-submit RPA draft. The current explicit
          // command restores its approved title/caption only after exact
          // original-media bytes are verified; rich topic rendering is not
          // a media identity proof.
          return {matched:!!await channelOriginalFile(m.media.video),empty:false,documentId};
        }
        if(selected.length!==1 || selected[0].files.length!==1)return {matched:false};
        const input=selected[0],file=input.files[0],meta=m.media.video;
        if(file.name!==meta.name || file.size!==meta.size || await sha(file)!==meta.sha256)return {matched:false};
        ensure((!value(field(p.title)) || value(field(p.title))===norm(m.task.title)) &&
          (!value(field(p.desc)) || value(field(p.desc))===norm(m.task.description)),
          "原稿文案已变化，未接管");
        ensure(input.isConnected && input.files[0]===file,"原片控件核对期间已变化");
        return {matched:true,documentId};
      }
      case "editorDiagnostics": {
        const p=page(m.platform);
        const describe=e=>({tag:e.tagName,role:e.getAttribute('role')||'',type:e.getAttribute('type')||'',
          cls:String(e.className||'').slice(0,180),placeholder:e.getAttribute('placeholder')||'',
          text:text(e).slice(0,e.matches('.input-editor')?1500:100),visible:visible(e),disabled:!active(e),
          ...(e.matches('input:not([type=file]),textarea')?{value:e.value,maxLength:e.maxLength,validation:e.validationMessage||''}:{})});
        const collect=css=>all(css).slice(0,40).map(describe);
        return {documentId,path:location.pathname,visibility:document.visibilityState,roots:editorRoots().length,
          title:collect(p.title),description:collect(p.desc),
          editors:collect('input[placeholder],textarea[placeholder],[contenteditable=true]'),
          buttons:collect('button,[role=button],.submit-add,.submit-btn,.submit-button'),
          files:inputs(true).map(e=>({connected:e.isConnected,accept:e.accept,files:[...e.files].map(f=>({name:f.name,size:f.size}))})),
          players:all('video').map(e=>({visible:visible(e),src:!!srcOf(e),ready:e.readyState,duration:Number.isFinite(e.duration)?e.duration:null})),
          media:collect('.media-status-content,.status-msg,.file-item,.upload-item,.part-item,.file-name,.file-status'),
          category:collect('.video-human-type,.type-content,[data-field=tid]'),
          categoryTree:m.platform==='bilibili'?all('.video-human-type,.type-content,[data-field=tid]').map(e=>e.outerHTML.slice(0,16000)):[],
          categorySelection:run?.categorySelection || null,
          warnings:all('span,p,label,div').filter(e=>visible(e) && !e.children.length &&
            /短标题|字数|上传|转码|处理|失败|(?:封面|标题).{0,12}(?:空|限|必填|不符合)/.test(text(e)) && text(e).length<150).slice(0,25).map(describe),
          frames:all('iframe,wujie-app').map(e=>({tag:e.tagName,visible:visible(e),src:e.getAttribute('src')?.split('?')[0]||'',shadow:!!e.shadowRoot})),
          run:run?{id:run.id,phase:run.phase,hadInput:!!run.hadInput,inputConnected:!!run.input?.isConnected,fileName:run.file?.name||''}:null};
      }
      case "ping":
        page(m.platform,false);
        if(m.platform==="bilibili")watchBiliHandoff();
        return {documentId,platform:m.platform};
      case "biliBaseline": return biliBaseline(m);
      case "readBiliOutcome": return readBiliOutcome(m);
      case "readOutcome":
        if (m.platform==="bilibili") return "";
        return observed?.runId===m.runId && observed.platform===m.platform ? observed.read() : "";
      case "currentReady": {
        const button=currentSubmitButton(m.platform);
        if(m.expectedSha) {
          const input=unique(inputs(true).filter(el=>el.files.length),"当前视频",true);
          if(input) ensure(await sha(input.files[0])===m.expectedSha,"当前页视频与侧栏所选文件不同，请先点上传");
        }
        manualPermit={button, action:m.runId, url:location.href, at:performance.now()};
        return {ready:true};
      }
      case "currentSubmit": {
        const permit=manualPermit;
        manualPermit=null;
        const button=currentSubmitButton(m.platform);
        ensure(permit?.action===m.runId && permit.url===location.href && permit.button===button &&
          performance.now()-permit.at<30000, "创作页已变化，请再次点击发布");
        manualAttempt={action:m.runId,url:location.href};
        observedClick(button,m.platform,m.runId);
        return {clicked:true};
      }
      case "identity": return identity(page(m.platform, false));
      case "binding":
        page(m.platform);
        if(!run)return "empty";
        if(run.platform!==m.platform || run.id!==m.runId || run.externalSubmit || run.phase==="attempted")return "foreign";
        return run.phase==="prepared" ? "prepared" : "resumable";
      case "available": {
        const p = page(m.platform);
        await reusable(m, p);
        return true;
      }
      case "inspectBiliDraft":return inspectBiliDraft(m);
      case "resumeBiliDraft":return resumeBiliDraft(m);
      case "start": return start(m);
      case "begin": case "chunk": case "end":
        bind(m);
        ensure(run.phase === "receive", "该任务已进入填表阶段，不接受新文件");
        return m.op === "begin" ? begin(m) : m.op === "chunk" ? chunk(m) : end(m);
      case "prepare": {
        bind(m);
        ensure(!run.preparing, "当前正在上传，请勿重复操作");
        run.preparing = true;
        try { return await prepare(m); }
        finally { run.preparing = false; }
      }
      case "checkPrepared": {
        bind(m);
        run.permit=null;
        ensure(run.phase==="prepared" && !dialogs().length && !shown(menuSelector).length,"原稿或平台弹窗待核对");
        if(m.platform==="bilibili"){
          await waitForBiliUpload();
          bind(m);
          ensure(!dialogs().length && !shown(menuSelector).length && !biliEditing() && !biliDialogs().length,
            "B站仍有弹窗待处理，未投稿");
        }else ensure(!busy() && videoState(),"未能确认视频上传完成，请核对原页，勿重复上传");
        checkFields();
        checkKuaishouTopics();
        const button=submitButton(true);
        return {uploaded:true,ready:!!button && active(button) && !problems(),
          ...(m.platform==="bilibili"?{upload_evidence:run.biliUpload.source}:{})};
      }
      case "precheck": case "checkSubmit": return checkSubmit(m);
      case "submit": return submit(m);
      case "readTopicError": {
        for (let sample=0; sample<6; sample++) {
          if (manualAttempt?.action===m.runId && manualAttempt.url===location.href) {
            page("kuaishou");
          } else {
            bind(m);
            ensure(run.platform==="kuaishou" && run.phase==="attempted", "不是本次快手投稿");
          }
          if (kuaishouTopicError()) return true;
          if (sample<5) await new Promise(resolve=>setTimeout(resolve,250));
        }
        return false;
      }
      case "clear":
        if (m.runId) ensure(m.runId === run?.id, "任务不匹配");
        files.clear();
        buffers.clear();
        if (run) {
          run.permit = null;
          if (run.phase !== "prepared") {
            run.checks.length = 0;
            if (run.phase === "receive") run.phase = "interrupted";
          }
        }
        return true;
      default: throw Error("未知发布操作");
    }
  }

  chrome.runtime.onMessage.addListener((m, sender, respond) => {
    if (sender.id !== chrome.runtime.id || m?.namespace !== "yingxu-publish-v2") return;
    route(m).then(data => respond({ok: true, data}), error => respond({ok: false, error: error.message || "页面操作失败"}));
    return true;
  });
})();
