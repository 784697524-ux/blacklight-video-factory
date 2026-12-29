# 黑灯工厂 · 模块架构与移植指南

## 一个调用入口，三类运行方式
新使用者先读 [START_HERE](../START_HERE.md)。当前保留已有 Python/Chrome 模块的路径和旧版本，避免破坏已接入项目。仓库提供可移植业务知识、状态机、适配契约、下载/质检程序；没有捆绑账号、投流、模型积分或无权限的万能浏览器。宿主执行实际网页、连接器、生成与发布，状态机利用可信回执决定下一步。

| 模块 | 入口 / 文件 | 输出与门禁 |
|---|---|---|
| 0. 环境 | [运行诊断](../tools/runtime_doctor.py)、[OpenCLI](../adapters/opencli/README.md) | 检查工具，不自动授权、不误报浏览器已连 |
| 1. 经营数据 / 货盘 | [运营知识](operations/douyin-local.md)、[销售SOP](sales-loop-sop.md)、`factory.py rank` | 实际排名、精确商品 ID、状态、库存/时间；工作日独立核算 |
| 2. 对标 / 复盘 | [达人逐秒留存](creator-video-retention-sop.md)、宿主浏览器 | 逐秒跳出、真实成交、SKU、可用创意证据 |
| 3. 素材 | [云浏览器原生保存](../adapters/native-browser/README.md)、[下载SOP](material-download.md)、`material_download.py` | 真实素材、来源、文件 SHA/画幅/时长及完整解码；视觉检查、授权单独核 |
| 4. 导演与生成 | [映序 MCP](MCP.md)、[执行技能](../skill/blacklight-video-factory/SKILL.md) | 脚本、分镜、提示词、媒体角色、正式报价、生成任务 ID |
| 5. 质检及交付 | `media_qc.py` + 宿主视觉/ASR | 原片、完成版、音画字幕对齐、双封面、标题、话题 |
| 6. 发布 | 运营知识、`host_bridge.py`、可选 `extension/` + `relay/` | 同 SKU 同账号回查、授权后一次提交、审核/公开回执及链接 |
| 7. 数据回流 | 销售SOP、同作品ID、私有账本 | 24h/72h/7d同口径对照，依据成交再投入 |
| 贯穿全流程 | `factory.py`、`config.example.json`、`tests/` | SQLite 16阶段、证据绑定、原子意图及超时防重 |
| 历史兼容 | `legacy/`、`START_V06.md`、`deploy/` | 原有项目及可选RPA远程队列，按需使用 |

## 宿主选择
- **有受授权浏览器+项目终端**：直接使用本工厂原生路线。Python 3.10+ 状态机；云端优先实际宿主 Locator.downloadMedia，FFmpeg 素材质检，curl 下载器为已核验媒体源的备用路径。无需额外Chrome扩展。若只有浏览器没有终端，先做只读运营/素材识别，不虚构文件或执行状态。
- **有授权OpenCLI Bridge**：可选复用OpenCLI 的公开作品详情与浏览器能力；并非每个平台有专门CLI。仍需要实际网页登录、商家权限和映序MCP。
- **希望仅操作前端插件**：现有 Chrome 扩展/自部署MCP 路线见 [START_V06](../START_V06.md)，发布人端无需装终端运行时，但仍需后端及已授权浏览器。区别于无需扩展的宿主路线。
- 云端与本地账号完全隔离。不同工具的可用性由宿主现场探测，不能以安装源码、历史成功或读取文档等同本次实际执行。

## 私有工作目录建议（不进仓库）
```
work/
  ranking/          # 原导出、采集证据
  tasks/<job>/      # 独立SKU+创意+账号
    product/        # 事实、库存、售期和图
    references/     # 逐秒复盘及来源
    assets/         # 获得许可的素材、门头、券面
    direction/      # 分镜、提示词、锁稿和正式报价
    generation/     # 原 job ID/原片
    delivery/       # 最终MP4/双封面/文案/质检
    publication/    # 真实平台回执和链接
  factory.sqlite    # 防重、状态、证据链；单个正式执行端
```

使用样例先离线验收；实际业务选品时从 `factory.py rank` 开始，每个SKU用 `init`、`next`、`dispatch`、真实 `record` 管理。现有16阶段详见 [ADAPTERS](ADAPTERS.md)。未知生成或发布状态先查原单，不复制任务再次提交；所有付费及发布单独授权，无付费/发布指令则只完成可逆只读工作。
