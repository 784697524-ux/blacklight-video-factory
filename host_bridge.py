"""Host-call planner. Returns only tool envelopes; never calls a remote service.

The host must discover the current connector tool by semantic name and validate
the real schema. A plan is not an approval or a receipt. In particular after
an intent exists, query/reconcile only, not another side-effecting call.
"""
from factory import next_step

def envelope(tool,args,requires_new_intent=False):
    return {"tool":tool,"arguments":args,"execute_by":"authorized Codex/Dot host","requires_newly_recorded_intent":requires_new_intent}

def plan(task,events):
    s=next_step(task,events);p=s["phase"];out={"task_id":task["id"],"phase":p,"instructions":s.get("action","complete"),"calls":[],"dry_run":True}
    if p=="product":
        out["instructions"]="在本人已授权来客商品管理精确查ID；保存当前库存、真实头图、售卖时间含时区、规则与门店。先用现有连接器，无连接器则用授权云端浏览器。"
    elif p=="references":
        out["calls"]=[envelope("yingxu_get_case",{"case_id":"<用户指定或已选定案例>","target_duration_s":24})]
        out["instructions"]="按 docs/operations/douyin-local.md 逐条复盘生意经高成交达人视频，核验真实成交、逐秒跳出、SKU与参考素材。需要公开作品时，优先已授权现有Chrome；云电脑先核 adapters/native-browser/README.md 的实际原生媒体保存接口，落盘并完整解码、hash、抽帧；无原生能力且 OpenCLI 已获授权并实际联通可按 adapters/opencli/README.md 使用；素材按 docs/material-download.md 获取。否则标记未取得，不猜。非探店场景按真实原帖、案例和目标核验。具体指定案例不重选。"
    elif p=="lock":
        out["calls"]=[envelope("yingxu_local_workflow",{}),envelope("yingxu_director_start",{"model":task["model"],"resolution":task["resolution"],"aspect_ratio":task["ratio"],"duration_s":events["script"]["duration_seconds"],"user_request":"<原始用户请求>","facts":"<已核商品事实>"})]
        out["instructions"]="实际已存在project时恢复现有稿件；本地预检、导入真实素材、review、真实同稿确认后lock。长稿用文件审查，不伪造回执。"
    elif p=="quote":
        l=events["lock"];a=events["storyboard"]["reference_assets"]
        ids=[x["asset_id"] for x in a if x.get("asset_id") and x["kind"]!="exact_product_art"]
        out["calls"]=[envelope("yingxu_quote_locked_project",{"project_id":l["project_id"],"draft_sha256":l["draft_sha256"],"reference_asset_ids":ids,"batch_id":b}) for b in l["batch_ids"]]
        out["instructions"]="逐批正式报价并核实际model、media roles、计费时长、总额、有效期、词稿hash；本版单批可直接登记，多批分各子工单或采用当前MCP累计预算工具，避免将总价冒做单批。"
    elif p=="generation_intent":
        q=events["quote"];out["calls"]=[envelope("yingxu_confirm_generation",{"quote_id":q["quote_id"],"manifest_sha256":q["manifest_sha256"],"fixed_price":q["fixed_price"],"approved":True},True)]
        out["instructions"]="仅当用户同版同价及条款批准、且当前原子record(generation_intent)返回recorded:true，才允许一次调用。无明确回执只能查原单，禁止直接重跑此计划。"
    elif p=="job":
        out["calls"]=[envelope("yingxu_director_status",{"project_id":events["quote"]["project_id"]})]
    elif p=="generation_result":
        out["calls"]=[envelope("yingxu_get_job",{"job_id":events["job"]["job_id"],"include_delivery":True,"accept_crc64":True,"wait_seconds":20})]
    elif p=="qa":
        out["instructions"]="下载真实成片校验供应商哈希、ffprobe/解码，核字幕/标识/价格/券面/音轨、双封面，未知项明确；仅已授权版可进入发布。"
    elif p=="stock_recheck":
        out["instructions"]="再次读取来客精确SKU、状态/库存/时间/价格/核销/门店。变化则中止并请求重新校验，不篡改旧账本。"
    elif p=="publication_intent":
        v=events["publication_approval"];out["calls"]=[{"tool":"user-selected authorized publisher / OpenCLI + Chrome / current official publisher","arguments":{"authorized":True,"verified_account":v["account"],"mode":v["mode"],"target":v["target"],"publish_sha256":v["publish_sha256"]},"execute_by":"host must map to actual current tool schema or existing fixed entry","requires_newly_recorded_intent":True}]
        out["instructions"]="沿用户本轮指定且实际可用的发布入口、原账号及Chrome会话执行；OpenCLI精确团购步骤见 docs/operations/douyin-opencli-publish.md，不强制改换映序扩展。完整商品ID原生填入真实搜索框，等约1秒并检查实际候选，核ID/价格/门店，填写推广标题并添加。暂存离开、重开草稿、换账号或重建发布页后，旧团购选择失效待核；保留已恢复的媒体与封面，只补缺失挂券。用户实际授权发布后、登记 intent 前，从原发布页回读实际账号、团购类型、完整ID、名称和价格，填写 coupon_readback（实际观察时点与最近上下文变化时点；最多2分钟），不可用旧截图、旧回执或搜索候选代替。登记后保持原页；若再次中断/换页，只查原意图及回执，不自行点击。只在新 intent 后提交一次；原草稿明确未投稿时按证据续办，已点击或不明只查原单，拒绝绕过验证码或站点限制。"
    elif p in ("submission","publication_result"):
        out["instructions"]="读取原平台作品/回执，核账号、标题、公开状态、精确商品或正确商场位置、AI声明。已有作品不再提交；审核中不算公开。"
    return out
