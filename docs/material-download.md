# 视频参考素材获取（2026-12-29）

这是黑灯工厂的独立素材准备模块，不是新发布渠道或后台接口。云电脑已两次验证无需浏览器扩展的路径：通过已正常播放的网页可见播放器确认作品身份、时长和媒体源，再下载可以保存的原始媒体文件。第二次选择作者明确标注无配乐的自然实拍片，重新通过本模块下载，与第一次保存的文件逐字节一致，完整 FFmpeg 解码退出码 0。OpenCLI 2.2.0 在云电脑已安装，但 Browser Bridge 未联通；不能把其 detail 命令说成已通过云端下载实测。具备正常授权的 OpenCLI detail 也可作为源描述输入。

## 云电脑首选路线（2026-12-29 23:20实测）

先读 [原生浏览器适配](../adapters/native-browser/README.md)。宿主支持 `Locator.downloadMedia({timeout:45000})` 时，使用已授权页面上的真实播放器直接保存，不要求额外扩展或 OpenCLI Bridge。本次新下载无配乐样片 15.233333 秒、960×720、1,205,759 字节，完整解码与 SHA256 `7f0cea145f07d9d10e8113172572769334d2fb2ea7debf79fca14561b982b33e` 通过，与此前样片字节一致。Bridge 仍未连接。先完成文件复制、解码、SHA256、视觉和权利核验；本地文件不需要二次用 curl 下载。若宿主无原生能力，才使用正常授权的 OpenCLI 或平台允许的保存渠道。运行 `python3 tools/media_doctor.py --bridge` 诊断，按真实宿主文档调用接口。

## 固化步骤（通用与备用下载器）
1. 对标作品先读作者、标题、作品 ID、时长、画面和音轨来源。纯学习优先网页播放/抽取可见画面的镜头信息。若计划商用，另确认与实际门店、SKU、套餐、拍摄日期及使用授权一致。
2. 只从正常授权且已加载的网页视频播放器，或已授权正常运行的 OpenCLI detail 取真实媒体地址。无需扩展的路径是前者。不得以浏览器受限、验证码、权限不足为由切换绕过方式。不要抓取 Cookie、私有接口或伪造签名。
3. 下载前确认来源明确无受保护配乐（例如作者明确说明无 BGM 的自然声音），或独立原生无音频的视频源。静音播放、未知音轨、音频轨存在/为空不是无乐证明；不能先下载含受保护音乐的文件再静音。用户自己提供的原始文件按本地素材工作流读取。音轨不明仅分析网页可见画面，或等待可用原片。
4. 原生下载路线只需记录来源与实际文件回执（不必再次取媒体地址）；使用 Python 备用下载器时在私有工作目录生成证据 JSON（字段如下），将真实媒体地址填写在本地，勿提交到 GitHub；签名链接短期有效，失效报告，不自动尝试备用路线。
5. 按选定路线运行原生保存及 `media_qc.py`，或备用下载命令；成功后查看原始MP4，抽帧核对水印、镜头与画幅；解码及视觉验收两者不能互相替代。仅学习的文件不能自动转为商用投放素材，不能因此宣布同店餐饮素材到位。
6. 商用素材验证后存原始文件、实际引用片段时码、sha256、店名与 SKU、权利证据；与真实门头、卡面共同进入映序预检。素材缺失不能用其他店或商品冒充。

## 备用模块命令
输入结构可参考 [虚构 source JSON](../examples/reference-source.mock.json)，仅允许用 `--check` 离线演示，其媒体地址不是真实素材。生产时用私有、已核实证据替换。
```bash
python material_download.py --source work/private/review.json --output work/reference.mp4 --check
python material_download.py --source work/private/review.json --output work/reference.mp4
python test_material_download.py -v
```

OpenCLI 已获授权且真实 detail 返回后，可用 `python3 tools/prepare_media_source.py work/private/detail.json work/private/review.json --id <实际ID> --audio nonmusical_original --evidence <实际核验依据>` 转换；该工具不联网、不自动证明权限。

source JSON 必填字段：`video_id`、`page_url`（标准作品页）、`duration_s`、`media_url`、`source_method`（browser_visible_player/opencli_authorized_detail）、`audio_review`（nonmusical_original/verified_video_only）、`audio_evidence`、`purpose`（private_visual_study/authorized_production）；商用需另填真实 `rights_evidence`。字段必须来自实际核验，禁止猜测或将输入标记当作技术自动版权认证。

模块需 Python 3、curl、ffprobe、ffmpeg；只允许指定 HTTPS 域名，限制文件大小 50MiB 和 180 秒时长，核对作品身份，拒绝未知音频和不完整文件；完整解码后原子保存，不覆盖。返回大小、画幅、时长、hash、解码结果；visual_review=pending 需人工或宿主检查。不会自动访问作品、登录、发布或扣积分。仅适用于平台可正常获取的来源，不能保证任意链接可下载。

## 验证
- 2026-12-29 云电脑：新原片约 15.23 秒、960×720、1.21MB；完整解码退出 0，五张抽帧无明显水印。模块输出与初次直接下载字节一致；仅私用技术测试。
- 10 个本地离线测试通过，包括音频未知、商用缺证据、非可信域名、视频ID错误、HTTP、凭据 URL、时长等拒绝场景。
- 不公开原片、真实签名媒体 URL、登录信息、商品数据或私人素材。
