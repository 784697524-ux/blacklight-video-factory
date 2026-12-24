# 三套历史源代码
本仓库用固定 Git submodule 引用完整历史版本，保留原提交、授权文件、历史 CLI 与测试。可选择递归 clone（开发者才需要）。Chrome 扩展自身不加载这些目录，不运行 Python/Node/OpenCLI，不读取任何既有账号配置。
- automa-flow：工作流 DSL/录制/钉钉按钮模板及校验；不复制用户运行中的 Webhook、表 ID 或 token。
- douyin-groupbuy-publisher：抖音来客、生意经、国内 POI、团购视频与回执；浏览器版迁移已观察的 DOM 证据规则。
- social-media-auto-publish：四平台旧桌面版、CLI、OpenCLI 桥和已知平台选择器；兼容性回归报告见 docs/integration。
原仓库保持原样；本仓库不声称这些旧模块是新版发布插件的运行依赖，也不添加未授权的第三方许可。
