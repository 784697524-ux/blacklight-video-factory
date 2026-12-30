# 黑灯短视频工厂 · 统一新手入口（2026-12-29）
**使用对象：拥有自己商家账号、合法商品素材、映序 MCP 与具备工具能力的 Codex / Dot。**
本包把商业经验做成可复用代码和执行协议，不是破解登录、平台私有接口逆向工具，也不承诺开箱即用的任意商家全自动 API。

## 先选择运行模式
- 默认：宿主已授权 Chrome / 浏览器 + 自己的终端 + 映序 MCP；无需额外扩展。先读 [模块架构](docs/architecture.md)、[抖音本地运营知识](docs/operations/douyin-local.md)。
- 素材：云电脑优先 [原生媒体保存适配](adapters/native-browser/README.md)，核宿主 `Locator.downloadMedia()` 实际存在，运行 `python3 tools/media_doctor.py --bridge`，MP4落盘、完整解码、SHA256及视觉核验后才算下载成功；无原生能力才选择正常联通的 OpenCLI。
- 可选：[OpenCLI＋现有Chrome](adapters/opencli/README.md)。2026-12-29已在Windows本人授权会话完成抖音精确团购发布与公开回查，见[实测步骤](docs/operations/douyin-opencli-publish.md)；其他环境仍需现场核桥接与账号。用户已指定可用通道时沿其通道执行。
- 可选：[v0.6 自部署与 Chrome RPA](START_V06.md)，操作端无需终端，但需部署服务器和安装扩展。
- 自检：`python tools/runtime_doctor.py --mode native`，仅离线演练则 `--mode offline`；自检不代表已登录。OpenCLI 用户可用 `--mode opencli` 并依上游实际检查 Bridge。

- 短剧投放（含角色、分批成片与旧封面修改）：读 [云端短剧投放 SOP](docs/operations/cloud-short-drama-sop.md)，用 `python tools/short_drama_gate.py work/private/receipt.json` 检查已核实回执；不把待审封面当审核通过。

## 五分钟启动
1. 解压整个目录；保留文件结构。Python 3.10+（Windows 可用 `py -3`）即可做离线演练，无需账号、网络或 pip。
2. 在解压目录运行：
   ```bash
   python factory.py demo --directory work/demo
   python -m unittest discover -s tests -v
   python test_material_download.py -v
   ```
   demo 是虚构商家、商品、报价和链接，不会生成真实视频，不会耗积分，不会公开发布。
3. 在自己的 Codex/Dot 新开任务，上传 ZIP 并让它解压阅读本文件、README、AGENTS.md、skill/blacklight-video-factory/SKILL.md；推荐把解压目录放在自己的持久工作区。若宿主支持安装个人技能，按宿主当前技能安装方式使用本目录内的 SKILL.md，并保留 agents/openai.yaml 中的「黑灯工厂」中文显示名，保持工程根目录可访问。无需把别人的浏览器、Cookie、MCP Key 移过去。
4. 复制 `config.example.json` 为自己本地的 `config.json`，填写实际商家账号、报告范围、生成模型、视频目标、批次/积分上限、是否明确授权公开发布。**配置值是工作意图，不代替扣费或发布审批。**
5. 接入自己的抖音来客、生意经、抖音创作者中心及映序导演 MCP。优先官方连接器/已安装插件，必要时使用自己的授权云端浏览器，登录由账号所有者完成。先读[真实运营路径](docs/operations/douyin-local.md)和[素材获取](docs/material-download.md)，再读映序当前 models/local_workflow，不假定版本固定，不共享账号密码。

## 可直接发送给自己的智能体的指令
> 使用黑灯短视频工厂（仓库）。本次选择昨日北京时间自然日、企业选定范围的成交额 Top20；排除距停售不超过10天、缺库存数据、库存为0以及已经做过的同款。先查询真实商品详情及头图，匹配全网爆款/映序案例，原创改编短剧或指定风格，调用当前映序MCP；HappyWan 720P、9:16、24–30秒。先把准确总积分、来源及条款集中确认，后续按明确授权执行。本次仅生成先发我审核；若我授权发官号，真实核对库存、精确团购SKU及账号，做好标题、话题、双封面和字幕，确认 AI 声明，发布一次并回查可公开访问的作品链接。用 factory.py 而不是记忆管理工单与防重，不编造回执。不恢复任何不相关任务。

指定单品也可直接说：
> 执行黑灯视频工厂，商品ID【填实际ID】；查询详情，用映序指定案例【编号】改编24秒，保留真实价格、限制，先生成不发布。

说明：所有真实业务步骤由具备工具权限的宿主执行；Python负责校验、选品、账本、恢复决策和技术质检。本包不附带商家账户、身份令牌、软件授权、案例原件、真实销售数据或视频素材。

## 默认一句话调用
> 启动黑灯工厂，复盘近7天、查昨日成交额TOP50，按在售库存和指定剩余售期筛选，学同品类达人高成交视频，读取真实商品与素材，先做一条转化样板；已授权后生成、质检、准确挂商品ID发布，并交付真实链接。没有生成/发布授权时止于草稿。
