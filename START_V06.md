# 黑灯视频工厂 v0.6 beta.1
**先读 [阿里云自部署指南](deploy/README.md)。**
原有 v0.3 生成技能和 v0.5 Chrome 操作能力保留；本版新增远程 MCP 队列、同浏览器固定 RPA、任务回执及本机授权开关。使用已有原标签页，不再要求终端或 Python/Node/OpenCLI 安装在操作人员电脑上。
- 阿里云 Linux：deploy/；标准库 relay/server.py。
- 浏览器：extension/，解压后加载含 manifest.json 的目录。
- 研发和验证：tests/relay_tests、tests/extension，模拟业务网页和无真实账号；真实四平台仍需仅填表验收。
- 使用前检查自己的服务器端口、HTTPS、身份与业务授权。不要在公共仓库提交 deploy/.env。
