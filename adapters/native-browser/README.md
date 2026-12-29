# 云电脑浏览器原生媒体保存（首选）

适用于已经有正常授权浏览器的 Codex Cloud、Dot 或其他真正提供 Locator 媒体保存能力的智能体。普通 Playwright 的 Locator 默认**没有** `downloadMedia()`；不需要为这条路线安装 OpenCLI、Bridge 或其他额外浏览器扩展。它也不启动第二个浏览器、不迁移登录信息。普通桌面 Chrome/没有此宿主接口的环境不能照抄调用。

## 路由与执行

1. 从同一执行任务的终端运行 `python3 tools/media_doctor.py --bridge`（如果没有 OpenCLI，报告 missing 即可，不影响原生保存）。`python3 tools/runtime_doctor.py --mode native` 是已有核心工具检查；两者都不代表登录或媒体下载完成。
2. 在当前宿主文档中核对 `Locator.downloadMedia()` 是否存在、参数名、返回值与文件共享方式。优先复用已获授权的浏览器标签页。没有此能力时才考虑 [OpenCLI](../opencli/README.md) + 正常连接的 Browser Bridge，按 [素材 SOP](../../docs/material-download.md)。站点拒绝访问、验证码、无权保存或不支持下载时停止；不切换工具绕过访问控制。
3. 正常打开已核验作品页（或本人创作者中心预览）。确认作品ID、标题、作者、时长、画面、保存许可和音轨；仅下载已确认没有受保护配乐的原声素材或独立原生视频-only轨道。静音按钮不能证明音轨无乐。用户提供的本地原件直接进入质检。商用另外确认权利。下面示例只针对公开标准抖音作品页；创作者中心应在真实预览页核对相同作品，不机械套用公开页 URL 检查。
4. 在宿主浏览器 JavaScript 会话中执行下面的只读播放器检查。`tab` 是当前工具实际提供的标签页对象，按宿主文档获取；不是通过 shell 启动的 Playwright 对象。

```js
const videos = tab.playwright.locator('video');
const states = await videos.evaluateAll(list => list.map((v,index) => {
  const r = v.getBoundingClientRect();
  return {index,duration:v.duration,width:v.videoWidth,height:v.videoHeight,
          ready:v.readyState,visible:r.width>0 && r.height>0,paused:v.paused};
}));
// 按宿主方式回读 states。不能直接假设第一个 video 就是目标。
// 核作品页面、时长、画幅及真实可见播放器，再确定 verifiedIndex。
const selected = videos.nth(verifiedIndex);
if (typeof selected.downloadMedia !== 'function') throw Error('NATIVE_DOWNLOAD_UNAVAILABLE');
const result = await selected.downloadMedia({timeout:45000});
const privatePath = typeof result === 'string' ? result :
    typeof result?.path === 'function' ? await result.path() : result?.path;
if (!privatePath) throw Error('NO_LOCAL_FILE_PATH');
```

2026-12-29 在 Dot 宿主实测参数为 `timeout`（毫秒），不是其他 Codex 宿主例子中的 `timeoutMs`；先读当前宿主文档。返回的是本地路径字符串，不能再次调用 `path()`。定位前后若播放器变化、存在多名候选或宽高/时长不匹配，重新读取真实页面，不盲选。提供的 [save-media.mjs](save-media.mjs) 是可复制到宿主会话的增强版：先检查证据、匹配作品URL、选唯一可见且就绪的播放器、复核宽高时长，再调用该宿主接口，返回 `saved_pending_qc`。它不是普通 Node CLI，也不自动证明素材权限。若宿主允许导入可直接 import，否则复制函数，用当前宿主 JS 会话解释执行（去掉 export）；不要通过系统文件或隐藏接口绕过浏览器限制。

## 文件落盘、验收与持久化

浏览器返回的路径可能在另一机器或只读目录。用受支持的共享目录或文件交付能力取得真实字节，复制到本单私有工作区，命名新 MP4，不覆盖已有文件。不把路径字符串、媒体 URL 或 `saved_pending_qc` 当完成。后续在实际文件所在终端执行：

```bash
# 已取得实际本地文件 work/reference.mp4，规格按目标改写
ffprobe -v error -show_entries format=duration,size,format_name:stream=codec_type,codec_name,width,height -of json work/reference.mp4
ffmpeg -nostdin -v error -xerror -i work/reference.mp4 -f null -
python3 media_qc.py work/reference.mp4 --expected 15.23 --ratio 4:3 --decode
sha256sum work/reference.mp4
```

核真实容器（必须 MP4 而不是网页）、时长、画幅、音轨数量、原始大小、解码退出 0、SHA256，抽首中尾画面确认目标与是否穿帮/水印。已经确认视频-only的源若实际出现音轨，必须拒收和隔离；不能下载未知配乐后再静音。交接仅保留脱敏字段、剪辑引用和文件哈希。用户可以将允许保存的原片与报告放自己的资料空间；公共仓库只放代码、文档和脱敏结果，不放原片、登录 Cookie、账号或签名地址。技术成功不代表可商用。

## 真实实测及失败恢复

- 2026-12-29 晚，Dot Linux 执行用户交接包的 `diagnose.py --bridge`：Python 3.12.16、Node v24.24.0、OpenCLI 2.2.0、curl 8.14.1、FFmpeg/FFprobe 7.1.6，工作目录写入与硬链接正常。10 项原下载器离线测试全部通过。OpenCLI daemon 正常，`extensionConnected=false`、`connectivity=false`、strict doctor exit 1。
- 原生能力 `typeof Locator.downloadMedia === 'function'`；一条既有样片页面出现 `Page.getFrameTree timed out`，刷新一次仍加载中。另一条之前验证的无配乐海浪样片正常播放，原生下载直接返回文件路径字符串。
- 新下载文件：真实 H.264 + AAC MP4，960×720，15.233333 秒，1,205,759 字节，完整解码通过；SHA256 `7f0cea145f07d9d10e8113172572769334d2fb2ea7debf79fca14561b982b33e`，与此前保存样片逐字节一致，3张抽帧复核通过。仅作为原声测试，不声称拥有商业使用权限，不上传原片。[脱敏实测回执](example-diagnosis.json)。这并非 OpenCLI Bridge 下载成功，也不是对任何视频或 TikTok/B站的下载承诺。
- `NATIVE_DOWNLOAD_UNAVAILABLE`：当前宿主没有媒体保存接口，正常开放的官方保存按钮或已连接 OpenCLI 是可选路线；不能伪造接口。`PLAYER_NOT_UNIQUE_OR_READY` / `PLAYER_CHANGED`：核对页面和目标播放器一次，仍不明确就停止。`NO_LOCAL_FILE_PATH`：检查宿主返回类型和文件共享，不重下已完成文件。`403` / 明确访问拒绝：报告真实错误，不绕过。`FFmpeg` 非0、时长/身份不符、非MP4：文件未验收，不进入生成。

离线 JS 回归：`node --test adapters/native-browser/save-media.test.mjs`。该测试使用模拟播放器，不进行真实下载。上面成功证据来自实际 Dot 浏览器调用、文件字节与完整解码，而不是模拟测试。
