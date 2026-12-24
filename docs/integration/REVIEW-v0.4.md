# v0.4 Beta · 四平台发布扩展整合复盘
## 结论
用户端仅需已有 Chrome 114+ 和一次加载 extension 文件夹。不另开浏览器实例、业务标签，不需要安装 Python、Node.js 或 OpenCLI。开发端与旧 CLI 仍保留。绝对的“识别所有网页”不可保证：Automa 的核心是流程块+CSS/XPath/录制选择器+条件和等待，浏览器只提供允许访问的 DOM；跨域 iframe、关闭式 Shadow DOM、Canvas、验证码、受信任事件、原生文件选择和网站变更仍有边界。新版采用独立实现（未复制 Automa 上游代码）。
参考：
- https://github.com/AutomaApp/automa （AGPL / 商业双许可）
- https://github.com/AutomaApp/documentation/blob/main/docs/workflow/element-selector.md
- https://developer.chrome.com/docs/extensions/reference/api/scripting
- https://developer.chrome.com/docs/extensions/get-started/tutorial/scripts-activetab

## 历史仓库与迁移范围
| 原仓库 | 整合成果 | 暂未迁移/线上待验 |
|---|---|---|
| automa-flow | 有限步骤 DSL、元素拾取、配置本地保存、任务 JSON 导入、校验及防重 | 原有钉钉自动化触发器、13个 Webhook 节点、同一行写回（不能复用真实地址/表认证） |
| douyin-groupbuy-publisher | 生意经昨日金额/券数核验、来客已有详情字段与图片链接；精准 POI/商品 ID 互斥、候选精确唯一 | 从来客主页进入排名排序与详情打开由使用者完成；在线商场候选、完整封面上传、推广标题等流程需录制并校准 |
| social-media-auto-publish | 四端平台已有编辑页定位、账号校对、文件分块传输、标题/描述/话题/AI证据、四端原稿防重、管理页原单读回工具 | 真实 UI 的封面弹窗、B站分区、视频号原创/声明、抖音真实团购面板须逐端校准 |
| 黑灯 v0.3 | 原选品/脚本/生成/审核/发布意图/回执工作流继续保留；扩展可 import task.example.json 同类任务 | 映序生成本身仍由其模型服务与授权承担，Chrome 扩展只负责已经制作好的素材与网页工作流 |

三套完整历史源码均以固定版本 Git submodule 收录；历史代码并未自动变成扩展的运行依赖，也不修改原仓库。通过带 --recurse-submodules 的 clone 可选查看完整源码。另有两条用户提供的 Automa 流程经结构核对：单条点击 71 节点、多行轮询 69 节点，分别含 30/29 JavaScript 块、各13 webhook、各1 new-tab、各2 close-tab。原录制文件含真实生产连接可能性，不随公开仓库复制，也不直接运行。这里只抽象其流程和安全门禁。

## 测试记录（隔离/无真实账号投稿）
| 项目 | 实测结果 |
|---|---|
| 黑灯 v0.3 Python unittest | 46/46，退出 0 |
| 历史 douyin-groupbuy-publisher unittest | 66/66，退出 0 |
| 历史抖音 CLI --help | 退出 0，8 个子命令 |
| 历史 bundled OpenCLI 2.0.3 --version | 退出 0 |
| 旧 OpenCLI doctor --help | 退出 1，undici 缺 ./lib/web/cookies |
| 历史四端 Node 回归 | 108/111，退出 1（HTTP 服务/重置/停止三项失败） |
| 历史 Automa-flow npm ci / vitest | 退出 254/127；下载完整性/依赖失败，未跑通，不能沿用历史测试数字 |
| 新扩展 core + content 模拟 DOM | 23/23，退出 0；四端文件分块、表单填充/回读、显式提交、账号和商品不一致停止、重复提交拒绝 |
| Chromium 浏览器端端到端 | 本机缺完整 Chromium；已改用独立 GitHub Actions 标准 runner 的 Playwright 1.62.1 Chromium，四平台 fixture 成功（见下）。未接真实后台 |

## 真实验收门槛
按平台依次在用户已有 Chrome 个人资料内手动进入编辑页；只填表、检查真实上传进度/标题/原生话题 chip/两种封面/AI声明/正确账号；抖音商品必须核对精确数字字符串与名字，位置必须核对商场全名，两者互斥；B站分区必须核对；禁止默认选择搜索第一条。若平台重建文件输入导致无法回读文件名，需升级专用适配，不把 present 当成已完成。再由用户明确授权一条测试视频发布，原单核对状态与链接后才能认定线上通过。钉钉 AI 表按钮/写回需要独立授权和去重设计，当前不修改生产表。

## 开发者回归命令
```sh
python -m unittest discover -s tests -q
node --test tests/extension/core.test.mjs tests/extension/content.test.mjs
# 开发机需要 Playwright 与实际 Chrome/Chromium；模拟四站，不访问真实后台
CHROMIUM=/path/to/chromium node tests/extension/browser.test.mjs
```

## Beta.2 隔离 Chromium 验收（2026-12-24）
- 第一次 [CI #51607642972](https://github.com/784697524-ux/blacklight-video-factory/actions/runs/51607642972) 实际找到一个缺陷：HTML button 默认 value 为空，导致精准候选和投稿按钮误判。离线纯 DOM 模拟之前未覆盖真实浏览器行为。
- 修复为仅输入框/文本域/select 读取 value，按钮及其他元素读可见文字；调整单元测试的 button.value 为空，测试不再依赖假行为。
- 第二次 [CI #51608099936](https://github.com/784697524-ux/blacklight-video-factory/actions/runs/51608099936) 退出 0：23/23 unit、Chromium 四端 fixture PASS。两个抖音原编辑页必须显式选择；另一个账号未投稿、三文件上传、精确商品 ID、回读、仅准备不提交、每端只点击一次、无新增业务标签均通过。
- 版本更新为 0.4.0-beta.2。该结果只验证在隔离真实 Chromium 内对模拟平台页面的扩展运行；受管云 Chrome 停在系统侧载权限，真实抖音账号/真实作品与真实平台 UI 仍未验收。无真实投稿、无业务数据或 Cookie。
