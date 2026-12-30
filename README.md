# 黑灯短视频工厂 | 统一入口（2026-12-29）

**先读 [START_HERE.md](START_HERE.md)。** 面向拥有自身账号权限的 Codex、Dot 和其他可操作浏览器、终端、MCP 的智能体。一次任务串联：选品→达人/官号成交复盘→素材→生成→质检→挂载发布→回执→转化复盘。代码负责确定性校验、防重、文件处理；宿主负责真实平台操作。没有硬性要求终端使用者安装扩展，若选可选的服务器/Chrome RPA 路线则按其部署说明操作。

| 快速导航 | 内容 |
|---|---|
| [模块架构](docs/architecture.md) | 按8个模块执行与跨宿主移植 |
| [抖音本地店铺运营知识](docs/operations/douyin-local.md) | 来客、生意经、货盘、销售排行、逐帧复盘、门店素材、挂券、发布 |
| [OpenCLI + Chrome](adapters/opencli/README.md) / [抖音团购发布实测](docs/operations/douyin-opencli-publish.md) | 已验证的现有Chrome发布路径、精确商品ID检索、原草稿续办与平台回执 |
| [参考素材下载](docs/material-download.md) / [云浏览器原生保存](adapters/native-browser/README.md) | 云电脑首选宿主 downloadMedia、环境诊断、真实 MP4 解码和哈希；OpenCLI 备用 |
| [销售闭环](docs/sales-loop-sop.md) / [映序 MCP](docs/MCP.md) | 策划、审核锁稿、正式报价、单次生成与发布、结果回查 |
| [v0.6 远程 MCP/RPA](START_V06.md) | 可选：自部署服务与浏览器扩展，不替代宿主路线 |

公开通用版不包含真实商家数据、账号凭据或源视频；不同智能体是否可直接运行以自己的工具、浏览器会话及授权为准。

## 2026-12-30：云端短剧投放与封面返修

新增[完整短剧投放 SOP](docs/operations/cloud-short-drama-sop.md)：精确商品、授权素材、HappyWan 1080P 分批、零积分剪辑修复、音画字幕验收、真实卡面尾卡、团购商品 ID 精确挂载、原作品 3:4 封面修改及独立审核回查。新增只读回执一致性工具 `python tools/short_drama_gate.py work/private/receipt.json`，不自动生成、投稿或修改平台内容。

## 2026-12-29：云电脑原生媒体保存已端到端验收

在已授权 Dot 云浏览器中，`Locator.downloadMedia({timeout:45000})` 实际保存无配乐样片，MP4 落盘、完整解码、SHA256 和抽帧通过。无需额外扩展或 OpenCLI Bridge。若该宿主不支持原生能力，才选择已正常联通的 OpenCLI 或平台允许的保存方式。详见[原生适配](adapters/native-browser/README.md)、[诊断 JSON](adapters/native-browser/example-diagnosis.json)。不同宿主接口需现场核验。

## 2026-12-29：OpenCLI＋Chrome抖音团购发布已走通

Windows环境下，已通过官方Python发布CLI＋OpenCLI复用本人现有Chrome，完成字幕成片上传、指定3:4封面、标题话题、AI声明、精确团购商品挂载、单次投稿及公开作品核验。团购按**完整商品ID搜索，等待约1秒并检查真实结果，再选择商品、填写推广标题、添加**。这次原CLI选品失败后，在同一原草稿中用OpenCLI完成了商品填写，再提交一次；完整过程见[操作与恢复说明](docs/operations/douyin-opencli-publish.md)。

实测通道名称是OpenCLI。已有固定发布入口继续使用原入口及账本；用户指定可用的OpenCLI时不强制改走映序扩展。技能显示名称为「黑灯工厂」。本次实测不扩大为其他商家、平台、云电脑或所有自动化分支已验收。

---

# v0.6 Beta · 自部署 MCP + 本地 Chrome RPA

新版本入口：[START_V06.md](START_V06.md) · [阿里云部署指南](deploy/README.md)。保留旧版工厂技能和本地扩展；远程连接无需发布人员配置 Python、Node.js、OpenCLI。固定流程由浏览器执行，真实平台待验收。

> **v0.5 Beta 极简三板块**：内容（仅视频必填）、四平台勾选发布、生意经昨日/近7天 TOP X 与来客详情。无需旧版账号选择器录制即可启动。
> [使用说明](extension/README.md) · [极简版测试复盘](docs/integration/REVIEW-v0.5.md)。线上真实发布仍需实际平台校准。

> **v0.4 Beta · 浏览器端四平台整合**：新增无需 Python、Node、OpenCLI 的 Chrome 扩展；与既有 v0.3 视频工厂并存。
> [扩展安装及使用](extension/README.md) · [历史仓库整合与测试实录](docs/integration/REVIEW-v0.4.md) · [三套完整历史源码](legacy/README.md)。已通过隔离 Chromium 四平台 fixture 与 23 项离线模拟测试；真实登录后四站发布仍待逐端校准。

# 黑灯短视频工厂 · Blacklight Video Factory v0.3.0
从已有商品/排名到可验证短视频交付与发布的 **智能体 Skill + Python 协调器**。根据 2026 年 12 月实际本地生活试产、爆款改编、映序生成和精确团购发布复盘重新整理，适合多商家复用。与之前的 v0.2 相比，支持跨账号运行、精确时刻停售、实际参考音频绑定、发布精确 SKU、超时状态恢复及 SQLite 原子防重。

## 目录
- START_HERE.md：小白直接交接指令
- AGENTS.md + skill/blacklight-video-factory/SKILL.md：Codex/Dot 可直接遵循的任务入口与阶段
- factory.py：Python 标准库协调器，SQLite事务、SHA链、排序及筛选、工单状态校验、成本和权限门禁
- host_bridge.py：输出下一步当前宿主工具调用计划（不偷偷调用在线接口）
- material_download.py：已在云电脑实测的独立参考素材下载及解码模块（[操作说明](docs/material-download.md)），无需扩展的网页播放器路径，OpenCLI Bridge 云端暂未验证；只处理符合来源/音轨要求的素材。
- media_qc.py：ffprobe、解码、文件哈希、AI 元数据存在检查；不假装视觉或音色已验收
- demo.py、examples/、tests/：全虚构16阶段演练、46项测试、样例、真实运行结果
- docs/：业务SOP、映序/发布接口映射、真实案例复盘、接入契约及排障说明

## 低代码调用
```bash
python factory.py demo --directory work/demo
python factory.py rank examples/ranking.mock.json --date 2030-01-01 --scope 演示范围 --top 20 --at 2030-01-01T10:00:00+08:00 --min-days 10 --exclude 1880000000000004
python factory.py --db work/factory.sqlite init --product-id 1880000000000001 --account "本人测试账号" --creative-version v1 --date 2030-01-01
python factory.py --db work/factory.sqlite status <task_id>
python factory.py --db work/factory.sqlite dispatch <task_id>
python factory.py --db work/factory.sqlite record <task_id> product work/receipts/product.json
python factory.py --db work/factory.sqlite next <task_id>
python media_qc.py work/video.mp4 --expected 24 --ratio 9:16 --decode
```
实际任务中的所有商品ID/账户/日期由宿主根据已核实资料填入。演练数据不能用作真实商品。注意全局 `--db` 在子命令前；整批共用同一数据库，任务工作目录不同。每个商品+账号+创意版本唯一。数据库哈希可检出意外改动；它不是数字签名或防篡改公证。

### 销售闭环入口（2026-12-28）
- 只读复盘：黑灯工厂：复盘最近7天官号视频和达人高成交案例，以实际成交为主，给我下一步方向。
- 制作发布：启动黑灯工厂：先复盘、再选昨日TOP50中剩余售卖≥10个工作日的合格卡券，先做一条，合格后精准挂商品ID发布并回传链接。生成须满足当次报价及条款授权。
- 新增[销售闭环SOP](docs/sales-loop-sop.md)，含账号/时间口径、成交归因、单条试验、双封面、原始/最终文件保存、既有作品封面修改和授权群分发。此处仅更新智能体工作流与文档，不宣称新增RPA自动化已实测。

### 如何让黑灯工厂运行
- **人工/半工程模式**：宿主执行只读查询、文案、导演、真实程序/浏览器操作，Python状态机决定下一步，只有明确授权后写入意图并提交一次。凭据不进入工单。
- **生产模式**：将已授权连接器/官方 API 封装成自己的适配器，为宿主提供实质工具回执。代码 `host_bridge.py` 给出调用意图，须用当前 connector Schema 映射；不提供虚构平台私有接口，不携带真实 Key。
- **定时黑灯**：所有者另行明确任务周期、预算上限、发布及例外规则，才由各自 Dot 建立自动化。默认关闭；可设置排队巡检，状态不明只查询原单。单品外部付费和发布不能仅凭配置的一个布尔值通过，必须持有具体授权。已有任务停止指令优先，不复活他人计划。

### 本版范围与限制
经过本地离线演练和自动测试；真实选品、生成、发布流程对应既有已实战验证路径，但本包本次未拿其他商家账户实测登录/扣积分/公开发布。生产入口需要自己的连接器、账号权限/素材授权、网络与实际平台允许。符合同一稿锁、正式报价、授权再调用，不对任意平台版本保证固定字段。当前 Python 核心采用单批一工单，HappyWan适用24–45秒等短视频；多批项目须按映序累计预算并为每批独立记录、对齐接缝、合并校验，不能把总价当某批单价；接口适配详见 docs。默认仅抖音；B站、快手等需要独立平台适配、独立账号及发布授权。

分发包全部采用虚构测试数据；无真实商家销量、账号、密码、Token、Cookie、模型服务令牌和源视频。仅供有权限账户与合法素材使用。

已制历史自动过滤：运行 python factory.py --db work/factory.sqlite history --account "本人实际账号" 查询已完成生成/发布记录；rank 加 --exclude-made-account "本人实际账号" 可自动排除已完成生成的SKU。导入旧历史须由宿主真实核验，不伪造旧收据。
