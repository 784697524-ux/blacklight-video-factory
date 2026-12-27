# 映序 Windows 本机发布 0.3.14

适用于 Windows 10/11 x64 与 Chrome 116 及以上版本。包内附带官方 Python 3.13.17 嵌入式运行组件，无需另外安装 Python，无需管理员权限。32 位与 ARM64 原生运行不在本次验收范围。

右键 ZIP 选择「全部解压」，双击 Install-Windows.cmd，等待安装完成。到 chrome://extensions/ 开启开发者模式，加载 %LOCALAPPDATA%\YingxuPublisher\extension。

把安装器生成的 %LOCALAPPDATA%\YingxuPublisher\mcp-config.json 合并到支持本机 stdio MCP 的智能体。Codex 可用同目录的 codex-config.toml。保留其他已有 MCP 配置。只查连接，确认扩展与 MCP 都为 0.3.14。

图文教程位于 docs/安装与升级.html，包含首次安装、两类老用户升级和可复制的对话指令。安装器自动备份旧文件，保留本机任务记录。不要重复投稿已提交或结果未明的作品。

本包只含程序、通用技能、独立运行组件和教程，不含任何用户账号、令牌、Cookie、发布记录或视频。发布时使用你自己电脑 Chrome 的平台登录状态。云端视频生成服务独立运行。当前版本由安装器更新本地文件，不会自动从工作台下载安装包。
