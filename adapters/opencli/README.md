# OpenCLI＋Chrome适配与发布

- 上游源码：[jackwener/OpenCLI](https://github.com/jackwener/OpenCLI)
- 抖音适配器：[官方文档](https://github.com/jackwener/OpenCLI/blob/main/docs/adapters/browser/douyin.md)
- 已验证的抖音精确团购路径：[操作、恢复与回执](../../docs/operations/douyin-opencli-publish.md)。本仓库不复制上游源码、不携带浏览器会话或凭据。

## 2026-12-29 Windows实测

通过官方Python发布CLI＋OpenCLI复用本人已登录Chrome，已完成30秒字幕成片、指定3:4封面、标题话题、AI生成声明、精确团购挂载、单次投稿和公开作品回查。实测OpenCLI为2.0.3、OpenCLI浏览器扩展为1.0.29；这是环境记录，不要求其他人安装或升级到这些版本。

原CLI的团购搜索分支曾返回无结果；在同一草稿的真实商品搜索框用OpenCLI原生填写完整商品ID、等候结果、选择并填写推广标题后，完成一次投稿。不能把本次宿主续办成功写成原CLI全部分支无人干预通过。此前云电脑仅验证过2.2.0的CLI帮助，未验证该云端Bridge；Windows实测不替代其他环境自检。

已有固定发布入口时，沿原入口、账号、素材哈希、防重账本和Chrome会话执行。用户指定可用的OpenCLI时不要求先连接映序扩展；其他执行器按用户选择与当前宿主实际约束分别核验。不因更新提示自动升级冻结组件。

## 使用路线（按宿主实际能力选一种）
1. **首选零额外扩展路线（Dot 云浏览器实测）**：[原生 Locator.downloadMedia 保存路线](../native-browser/README.md) 已于2026-12-29实测端到端通过；无需 OpenCLI。使用宿主授权的现有 Chrome/Chromium 页面，来客商品/数据查询按[运营知识](../../docs/operations/douyin-local.md)；创作参考在正常播放页面读取可见播放器的作品 ID、时长、来源，按[素材流程](../../docs/material-download.md)运行下载校验脚本。浏览器由宿主负责，Python 不启动浏览器，也不迁移 cookies。
2. **OpenCLI 路线（可选）**：适合宿主有终端、可按官方指引建立自己的 Browser Bridge 的用户。现有环境先检查版本、帮助和连接；新环境确需安装时按上游当前说明及用户授权办理：
   ```bash
   opencli --version
   opencli doctor
   opencli list -f json
   opencli browser --help
   opencli douyin detail --help
   ```
   按上游建立授权浏览器桥接，不要复制他人标签、Cookie、调试端口或账号。对于支持浏览器桥接的环境，使用自己的已登录 Chrome，读取必要资料；不支持则选路线1。 
   ```bash
   opencli douyin detail "https://www.douyin.com/video/实际作品ID" -f json
   ```
   输出字段 aweme_id、desc、author、duration_s、music、play_url、cover、images 等（见当前 help）。这是只读详情，不是抖音 MP4 专门下载命令。需要从真实详情映射到私有 source JSON 并执行素材 SOP，不把媒体地址当做本地文件。
   使用通用浏览器时先state/find读取真实字段，用fill/click等结构化命令操作并回读关键值；只读eval用于页面证据，填表不靠固定输入框宽度或DOM注入。session参数按本机帮助保持同一会话，不机械套用其他版本示例。Chrome原有会话本身不能证明桥接已授权。
3. **来客/生意经/创作者中心**：当前未验证 OpenCLI 存在这些商家后台的专用适配器。若宿主有其正常授权通用浏览器能力，可按实时网页操作；或者用已授权的正式业务连接器。检查 `opencli list` 及 `--help -f json`，不要假定存在不存在的命令。正常浏览器的路径已有实际验证，页面元素不固定时核对 UI。真实数据以宿主正式回执为准，不自动扩大账号权限。
4. **MCP 自部署**：希望终端操作者不装 Python/Node 的团队，参考 [START_V06](../../START_V06.md)。这是需要部署服务器及安装现有 Chrome 扩展的可选路线，不等于 OpenCLI，也不宣称所有平台已经真实端到端验收。

## 自检
从仓库根运行 `python tools/runtime_doctor.py --mode native` 或 `python tools/runtime_doctor.py --mode opencli`。若 OpenCLI 是自己的 wrapper 路径，使用 `--opencli-path PATH`。命令可用与在线授权是两回事。媒体环境可运行 `python3 tools/media_doctor.py --bridge`。实际在线自检使用当前版本支持的 `opencli doctor`，其输出保留在私有工作目录，不提交公开仓库。
