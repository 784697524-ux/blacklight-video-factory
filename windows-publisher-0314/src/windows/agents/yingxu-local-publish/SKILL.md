---
name: yingxu-local-publish
description: "本机短视频发布唯一入口。对抖音、快手、视频号、B 站进行视频上传填表、挂团购或位置、正式发布、续办和核验审核状态及作品链接。仅使用 yingxu-local-publisher 和本机映序 Chrome 扩展。"
---

# 映序本机发布

只使用本机 stdio MCP `yingxu-local-publisher`，由映序扩展复用本机 Chrome 登录状态。适用于单平台、多平台和接续旧会话。不要把产品名相近的云端映序制作工具当作发布服务。

## 调用

- 当前客户端能直接调用此服务器时，用它的原生工具。不显示本机工具时，有本地进程能力的客户端可把同一份工具请求经标准输入交给已安装的 `call.py`。它只向同一本机 MCP 发一次 tools/call。两种方式选一种，工具出现超时、拒绝或报错后不得切换方式重试。
- 无本机工具且不能启动本地进程、版本不合、连接未就绪、账号掉线或出现验证时，报告具体阶段，停止受影响的操作。不要调用旧技能、OpenCLI、Computer Use、Automa、其他浏览器自动化、发布 CLI、本地生成 Runtime、远程 MCP、杭州服务器或任何网络中转。禁止将本机原片先传到云端准备发布稿。
- 用 JSON 序列化参数，经 stdin 传入，不把标题、正文、路径拼入命令。以下命令只查看连接，不上传、不发布。

```sh
# Windows 客户端优先使用已安装的 yingxu-local-publisher 原生工具。
# 无原生工具时读取安装器生成的 mcp-config.json，用其中的 command 启动 native/bootstrap.py call。
# JSON 请求从 stdin 传入，不把参数拼入命令。
```

## 操作范围

- 只问连接、进度或故障，调用 `publication_status`。提供任务 `id` 时只读该任务。未提供时返回本机最近任务，先核实是用户所指的作品。
- 只查审核、可见性和作品链接，调用 `query_publications`，传原任务 `id` 和可选平台子集，随后读 `publication_status`。旧系统记录不在本机 MCP 里时只读现存回执，不能把空记录当成从未提交。
- 只上传或试填用 `upload_video`。用户明确要求正式发表才用 `publish_video`，传 `confirm_publish=true`。同一授权只发一个写入请求，后续状态查询不限于一次，正式发布内含上传、回读、提交和查作品，不先调上传。不要替用户同意条款或声明原创。
- 每次新授权建立一个 UUID 作为 `id`。沿用已有任务号查询进度。续办只处理用户授权且确认未提交的平台，已点击、已登记提交意图、状态不明或已受理的平台只查不投。既有任务不能换号整批重跑。续办未提交的子集使用新 UUID，另用各自旧编号查询之前已点击的平台。

## 参数与回执

`platforms` 仅包含用户要求的平台，使用 douyin、kuaishou、wechat、bilibili。`video` 是本机原始 MP4 绝对路径，`coverV` 和 `coverH` 分别是本机竖版和横版封面。原片不加工。沿用获准的 title、description、tags 数组、aiGenerated、duration、video_sha256、category 和 overrides。抖音 promotion 使用 location + name 或 id，或 product + 字符串 id。未要求挂载则省略，位置与商品互斥。快手正文及追加话题合计最多四个。B 站按原分区，视频号需要不含标点的短标题时仅调整该平台的 overrides.wechat.title。

按任务 id 每 5 至 10 秒查询一次，状态未变时逐步延长间隔。15 分钟仍未结束则报告当前进度和任务编号，不重投。查到 finished 或 interrupted 后逐平台核对 receipts、results，分开报告上传、点击、受理、审核、公开范围与真实链接。流程结束不代表发表成功。无明确作品链接时如实说明，不能编造、重发或自行切换通道。

## 请求结构

通过标准输入调用时，顶层为 name 和 arguments。使用原生 MCP 工具时只传 arguments 的内容。示例只核对指定任务，请替换为真实编号。

```json
{"name":"publication_status","arguments":{"id":"00000000-0000-4000-8000-000000000001"}}
```

可按平台指定差异，例如 `{"overrides":{"kuaishou":{"tags":["话题一","话题二"]},"wechat":{"title":"无标点短标题"}}}`。其余参数与公共稿件共用。未经授权不发帖，不手动改浏览器页面。查询旧任务找不到记录时，明确说明证据不足。
