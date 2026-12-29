# OpenCLI 适配器（可选）与浏览器衔接

- 上游源码：[jackwener/OpenCLI](https://github.com/jackwener/OpenCLI)
- 抖音适配器：[官方文档](https://github.com/jackwener/OpenCLI/blob/main/docs/adapters/browser/douyin.md)
- 已核版本 2.2.0，Apache-2.0，Node.js >=20.18.1（上游 package.json）。本仓库不复制上游源码、不携带它的浏览器会话或凭据。

## 使用路线（按宿主实际能力选一种）
1. **零额外扩展路线（Dot 云浏览器实测）**：使用宿主授权的现有 Chrome/Chromium 页面，来客商品/数据查询按[运营知识](../../docs/operations/douyin-local.md)；创作参考在正常播放页面读取可见播放器的作品 ID、时长、来源，按[素材流程](../../docs/material-download.md)运行下载校验脚本。浏览器由宿主负责，Python 不启动浏览器，也不迁移 cookies。
2. **OpenCLI 路线（可选）**：适合宿主有终端、可按官方指引建立自己的 Browser Bridge 的用户。先看上游 README 与安装要求，安装到自己的环境：
   ```bash
   npm install -g @jackwener/opencli@2.2.0  # 在本人有权限的环境；或按上游安装方式
   opencli --version
   opencli doctor --strict -f json
   opencli douyin detail --help -f json
   ```
   按上游建立授权浏览器桥接，不要复制他人标签、Cookie、调试端口或账号。对于支持浏览器桥接的环境，使用自己的已登录 Chrome，读取必要资料；不支持则选路线1。 
   ```bash
   opencli douyin detail "https://www.douyin.com/video/实际作品ID" -f json
   ```
   输出字段 aweme_id、desc、author、duration_s、music、play_url、cover、images 等（见当前 help）。这是只读详情，不是抖音 MP4 专门下载命令。需要从真实详情映射到私有 source JSON 并执行素材 SOP，不把媒体地址当做本地文件。
   云电脑已运行 2.2.0 CLI 帮助，Browser Bridge 尚未验证连接，不能宣称该路径在线通过。Google Chrome 原有会话本身不能证明桥接已授权。
3. **来客/生意经/创作者中心**：当前未验证 OpenCLI 存在这些商家后台的专用适配器。若宿主有其正常授权通用浏览器能力，可按实时网页操作；或者用已授权的正式业务连接器。检查 `opencli list` 及 `--help -f json`，不要假定存在不存在的命令。正常浏览器的路径已有实际验证，页面元素不固定时核对 UI。真实数据以宿主正式回执为准，不自动扩大账号权限。
4. **MCP 自部署**：希望终端操作者不装 Python/Node 的团队，参考 [START_V06](../../START_V06.md)。这是需要部署服务器及安装现有 Chrome 扩展的可选路线，不等于 OpenCLI，也不宣称所有平台已经真实端到端验收。

## 自检
从仓库根运行 `python tools/runtime_doctor.py --mode native` 或 `python tools/runtime_doctor.py --mode opencli`。若 OpenCLI 是自己的 wrapper 路径，使用 `--opencli-path PATH`。命令可用与在线授权是两回事。实际在线自检请本人明确执行 `opencli doctor --strict -f json`，其输出保留在私有工作目录。
