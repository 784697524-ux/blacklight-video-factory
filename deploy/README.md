# 黑灯视频工厂 v0.6 Beta：阿里云自部署指南

## 先看清楚三个端
- 阿里云服务器：运行轻量 MCP HTTP + SQLite 队列，处理任务、分派与回执，不安装浏览器，不使用大模型。单所有者、可信浏览器设备，**不是公用多租户 SaaS**。
- 发布人员电脑：Chrome 114+，安装扩展、登录四个创作平台和来客。只在打开 v0.6 侧栏并点击连接时接单。可独立点击扩展的本地流程；关闭侧栏/浏览器后停止接单。
- AI 客户端：在支持远程 Streamable HTTP MCP 的连接器界面添加 https://你的域名/mcp。使用 Operator Token，不要给它 Worker Token。

本包不会登录、迁移或上传浏览器 Cookie，不会修改阿里云其他服务，不会自动创建日报、定时任务、商品、营销投流。选品数据会随任务回传到你自己的服务器，供已授权智能体读取。需启用 HTTPS，控制访问权限，做好备份。正式发布默认关闭，只允许精确账号和已暂存素材，且平台按钮、推广ID等检查通过后提交。

## 1. 阿里云 Linux：Docker Compose（推荐）
解压到新的独立目录，例如 /opt/blacklight-v06（不要覆盖旧程序）。先检查服务器是否已安装 Docker、Compose，端口 8765 是否占用。若占用，修改新包 deploy/.env 中 BLACKLIGHT_LOCAL_PORT，并同步反代端口。仅此服务新建，现有进程无需停机。

在解压的根目录运行：
```bash
python3 deploy/init_config.py
docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --build
docker compose -f deploy/compose.yaml --env-file deploy/.env ps
curl http://127.0.0.1:8765/healthz
```
预期 healthz 是 {"ok":true,"version":"0.6.0"}。首次下载 Python 镜像需要服务器网络和 Docker 源。
compose 只监听回环地址，不要在阿里云安全组直接开放 8765。给这个服务设置自己的 HTTPS 域名，现有 Nginx/其他反向代理可以参考 deploy/nginx.example.conf；先备份已有配置、确认域名证书、检查配置（nginx -t），由服务器管理员按实际环境启用。不要覆盖整份现有配置。对公网仅需既有 HTTPS 入口。HTTPS 反代验证：
```bash
curl https://你的域名/healthz
```

没有 Docker 时可选择 Python 3.10+ 标准库方式（只需要服务器上的 Python，不影响发布人员电脑）：
```bash
python3 deploy/init_config.py
set -a
. deploy/.env
set +a
python3 -m relay.server --bind 127.0.0.1 --port 8765 --db data/blacklight.sqlite3
```
此方式在前台运行，生产请由你自己的 systemd/进程管理器以非 root 专用账号启动；不覆盖既有系统服务。Docker 的 named volume relay-data 持久保存任务。升级前备份 SQLite（包含 WAL 时使用 SQLite 在线备份，或停本服务后备份整个 volume）；不要用 down -v 清空回执。

## 2. Chrome 扩展（Mac / Windows 无终端）
1. 停用 v0.5 旧扩展（不要删除旧记录）。解压新版；chrome://extensions 打开开发者模式 → 加载已解压扩展程序 → 选含 manifest.json 的 extension 目录。如果已有 v0.5 原目录且想保留扩展ID/收据，先完整备份，按相同路径替换代码并点击重新加载；不要同时启用新旧两套执行端。
2. 已登录的业务标签页保持打开。点击黑灯工厂，勾选目标账号。需要只读选品时，从来客主页进入生意经，保留来客与榜单原标签页。
3. 展开「智能体连接（MCP，可选）」；输入自己的 HTTPS 根地址（不含 /mcp）、设备名（如 office-chrome）、deploy/.env 中 Worker Token。点击连接并允许该技术域名的访问权限。
4. 先让智能体 get_devices 检查状态，再执行 TOP3 只读测试。发布视频时先选择视频和可选封面，点击「暂存当前视频供智能体调用」；面板会显示 asset_id。智能体通过 get_devices 获得这个哈希；视频文件仍留在浏览器本地。此版不支持智能体直接推送本地文件路径，也不上传文件到服务器。若要换素材，重新暂存。
5. 远程发布默认仅填表，验证安全后才启用「允许已明确授权的远程正式提交」。确认设备、账号和素材准确。需要 AI 声明的内容按平台规则勾选。提交后先看原作品管理；同一任务禁止重投。
6. 侧栏保持开启。关闭 / 断线时不会悄悄换电脑。再次连接可补发原任务回执，但不会自动重新执行业务动作。重新打开侧栏需重新暂存视频、勾选账号和开启正式提交权限。

## 3. 智能体接入
协议：远程 Streamable HTTP MCP、HTTPS URL https://你的域名/mcp，使用自定义请求头 Authorization: Bearer <Operator Token>。两种 Token 不可互换。身份由自部署者发放；不包含 OAuth 自动登录授权页。若客户端只支持 OAuth 或市场审核连接器，自建静态请求头的能力需先确认。

- Codex（支持远程 MCP 的客户端）：可选择远程 HTTP；若采用 config.toml 配置，示例：
```toml
[mcp_servers.blacklight]
url = "https://你的域名/mcp"
bearer_token_env_var = "BLACKLIGHT_OPERATOR_TOKEN"
```
环境变量仅是 Codex 客户端可选接入方法；若桌面客户端提供 Header 配置界面，用 UI 填 Token 即可，不装 Node/Python/CLI。Dot 的连接器安装受当前客户端和工作区权限约束。
- 千问办公：新建 HTTP MCP 连接器，选择 Streamable HTTP，URL + Authorization Header；启用工具。参见 https://www.alibabacloud.com/help/zh/qwenwork/qw-connectors
- 豆包工作：远程 MCP 官方开发接入要求以实际账号、插件及授权方式为准；可能需企业自建插件静态鉴权或审核。参见 https://open.doubao.com/document/plugin-docs-center/02-mcp/01-mcp-server
- 本包验证了通用 MCP SDK 直连，不宣称已联机验收每种商业客户端。

工具：
- get_devices()：已连接设备、最后心跳、已暂存视频哈希、勾选的明确账号。
- get_top_products(device_id, range="yesterday", limit=3, metric="商品成交金额", details=true, screenshots=false, request_id="rank-001")：只读。返回 job_id，随后 get_task_status。
- publish_video(device_id, request_id, asset_id, platforms, accounts, mode="prepare", title?, description?, tags?, aiGenerated?, category?, promotion?)：平台枚举 douyin/kuaishou/wechat/bilibili；accounts 必须是每个勾选平台准确账号名。promotion.mode 为 none/product/location，数字ID必须字符串。要实际提交才使用 mode="publish"，仍受本机开关约束；多平台各自记录，成功点击不能直接认定公开视频。
- get_task_status(job_id)：原单回执及 dispatch_ms / run_ms。queued 等待面板、running 执行中、succeeded 仅指指定只读/填表动作成功、needs_attention 需要人工核对、unknown 表示真实发布或任务结束不确定，failed 表示未执行/失败。unknown 不自动重新提交；核对原平台作品。此 Beta 没有自动准确核验全部四平台公开链接的能力；public_url=null 时不能编造链接。旧版高级区的作品回读需要独立录制并核验。

示例自然语言：「请对 office-chrome 执行昨日成交金额 TOP3，读取详情但不要截图；用 get_task_status 取回原任务。」「使用已暂存的视频，账号必须匹配；先只填抖音，不公开发布。」 
正式生产必须核验商品真实可售期、实际买家成交价、核销限制、正确 SKU/POI、AI 生成声明和真实授权；选品、写脚本及映序生成仍由已有 v0.3 工厂技能完成，MCP 中的固定 RPA 不另外消耗模型 Token。浏览器点击工作不需要 AI，上传/审核耗时仍由平台、网络决定。

## 4. 安全、断点与边界
- 每个部署只面向一个可信所有者；不要将 Token 发到公共仓库、视频或群聊。建议使用 IP/VPN/反向代理限流、HTTPS、专用域名，以及最小账号权限。Worker Token 可接收任务和结果，有敏感业务数据读取能力，仅给自己的设备。Operator Token 可触发任务，不等于平台登录凭据。
- 任务入队后最多等一小时；原任务 claim 原子化。运行超过两小时未知状态，不自动重派。已有 request_id 必须复用，只要参数不同即拒绝；浏览器防重收据还会阻止同一视频和账号的重复提交。重连只能补发同一回执。
- 日志不会输出 Token，但 SQLite 包含账号、商品资料、截图和任务回执。根据公司授权与保留策略保护该数据库、备份与日志；如不需要截图不要请求。只允许 HTTPS/本机开发 HTTP，扩展仅需对指定服务器域名授权。
- 远程任务不能指定任意 URL、JavaScript、操作系统命令或任意文件路径。不会绕过验证码、登录、网页访问权限或管理员策略；页面改版、上传失败、平台必填字段不满足等停下，保留原单。支持固定业务范围，不是任意网站 RPA。
