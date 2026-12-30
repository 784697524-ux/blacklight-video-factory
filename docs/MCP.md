# 映序与平台适配契约
**对接者要动态读取自己账号提供的真实工具 Schema。以下是经实际使用的 2026-12-24 路线和示例字段，不能当永久API。**

## 连接和版本
1. 从官方映序渠道添加「映序主导演套件」或安装账号可用的映序连接器。已使用的公开服务入口为 https://studio.yingxu.art/mcp；只使用自己账号授权。不会把别人的 Bearer token 放进 ZIP、环境文件或日志。
2. 读 yingxu_models 与 yingxu_local_workflow。12/24 实测映序 v0.8.0，执行包0.7.4，构建为当时的最新版；通过官方更新 manifest 获取下载 URL、SHA256、客户端类型等，不硬编码旧包。先 status，只在实际用户授权升级后 apply，校验下载摘要并用官方 updater 绑定工程。确认兼容、自检通过；保留旧工程和账号令牌。
3. HappyWan 当时真实支持2–45秒、9:16、720P/480P/1080P、原生音频、reference_image/reference_audio/reference_video。reference_audio支持 WAV/MP3，每条≥2秒，总计≤45秒，单件≤15MB（以当前回执为准）。24秒720P当次报价180积分；参考视频可能按实际输入视频时长另计，参考音频当次回执未增加计费时长。报价不是永远固定。

## 当前实际制作流程（工具语义）
- yingxu_get_case(case_id,target_duration_s)；根据结果完整分页读取 source prompts、timeline、evidence、production_archive。同已授权案例方可读取原始素材。未取得来源提示词据实说明，不能写“逐字复刻”。
- yingxu_director_start：user_request 原话、facts、creation_mode、case_id、model、resolution、aspect_ratio、duration_s、batch_durations_s。保存 project_id/revision。
- 稿件 JSON：每镜 id,start_s,end_s,visual,camera,sound,prompt；generation_batches 按真实收费批次列 shot_ids、start/end/duration、model/resolution/aspect_ratio/audio、prompt、真实参考媒体；完整改编将 source 观察点、保留维度、目标镜号及实际 prompt excerpt 映射。原案例证据资源与实际送模 reference_video 严格分开，不把证据原片自动送模或算作新增预算。
- 本地 runtime preflight-draft / yingxu_preflight_direction；集中修复必须字段、素材冲突、时长问题。长稿导入 JSON 后用 yingxu_director_review_file（project_id, draft_asset_id, draft_sha256, expected_revision）；实际通过再 lock（project_id, draft_sha256）。非阻断提醒检查语义即可，不反复循环；若已审稿锁定则恢复原项目。
- yingxu_import_media_file：实际可用时以本地文件交接，记录 asset_id、kind、bytes、sha。真实商品图可作为 reference_image 或 exact_product_art；后者用于后期，不一定送模。原始参考音频经授权才作为 reference_audio。媒体文件不混淆角色。
- yingxu_quote_locked_project(project_id,draft_sha256,reference_asset_ids,batch_id)；或当前本地 ready-to-quote / quote_prepared 接口。正式回执需至少验证 model、ratio、resolution、duration、actual media、price、manifest_sha、fixed_price、expires_at、交付条款。当前剧本与实际送模词逐镜核；先把完整准确总额给用户。
- 用户真实同意本版本、本条款、本金额后，数据库先记 generation_approval 与 generation_intent；后者只有首次写成功才允许真实一次调用。
- yingxu_confirm_generation(quote_id,manifest_sha256,fixed_price,approved=true)，参数必须直接来自真实正式报价。旧版本仅在对应回执明确允许时用 create_video 同幂等键及授权，不能两个入口各付费一次。**本包内部演练不会执行调用。**
- yingxu_get_job(job_id,wait_seconds<=20,include_delivery=true,accept_crc64=true)，仅查询唯一实际job。成功下载后比较真实哈希/字节、保留 metadata。
- 若采用多批：一份完整项目锁，分批记录 quote/job ID、固定点数与累计预算；每批真实输入及秒数；一次确认总额不等于允许超出，不改变模型。独立工单或扩展 SQLite 子批次表，在最后聚合生成结果；本版原生 CLI 的单批状态序列不能拿总 quote 冒用到其中某批。 
- 典型异常：完整复刻要求 source.path 指向合法已入库原片 asset；每个保留维度都要映射项目镜；generation_batches 显式写 model/resolution/ratio/audio。先修这些字段，再以同项目当前修订实际确认报价；没付款前可以修正，付款后不盲重下单。

## 发布
发布通道按用户本轮选择和当前实际能力确定。OpenCLI＋本人现有Chrome的抖音精确团购路径已实测，步骤与原草稿恢复见[发布说明](operations/douyin-opencli-publish.md)；映序发布工具、扩展或其他正式发布器按其当前Schema和权限使用，不作为OpenCLI的强制前置条件。已有固定入口时沿该入口、原账号、同一文件及精确目标执行。真实发布授权后登记意图并提交一次，原CLI明确未投稿的填表失败按同草稿证据续办；已点击或结果不明只查原作品。不要逆向非公开接口、调用未授权服务或绕过平台防护。官方开放API是否等同创作者网页全部业务能力，以实际权限与接口文档为准。

## 工单字段与实际映射
`factory.py dispatch` 输出的是宿主调用计划。真实 quote 对象中 media 的 SHA 可来自入库回执及 director_order.reference_sha256；同项 roles 对应一致。实际 remote fields与标准receipt可能不同，宿主做一层只读归一化然后保存；不修改原始回执内容以迎合校验。记录在事件中的 proof/evidence 指向自己真实受控证据，不包含访问令牌、短期签名URL。

## HappyWan 动作深度参考：免费前置兼容检查（2026-12-30）
- [百炼 HappyWan 官方 API](https://help.aliyun.com/zh/model-studio/happywan-video-generation-api-reference) 当前要求参考视频平均帧率 24–60 fps（允许 VFR）；MP4/MOV、H.264/H.265，单条 2–45 秒、参考视频总时长不超过 45 秒，单件尺寸和编码等另有约束。实际映序工具版本、接收字段、可用素材数量及报价仍以当前回执为准。
- 12 fps 动作深度分析版保持原样；不要直接送模。仅对已有合法、无声的深度参考另建兼容文件，重复帧升至 24 fps，不插值、不加速、不把时长翻倍，原始文件不覆盖：
  ```bash
  ffmpeg -nostdin -v error -n -i depth-analysis-12fps.mp4 -map 0:v:0 -vf fps=24 -an -c:v libx264 -pix_fmt yuv420p -movflags +faststart depth-happywan-24fps.mp4
  python media_qc.py depth-happywan-24fps.mp4 --ratio 9:16 --happywan-reference --decode
  ```
  `--ratio` 改为实际参考画幅；生成副本后对两个文件各自回读 SHA256、平均帧率、编码、完整解码和视频流时长，时长差应不超过一个目标帧。单文件本地门禁不等于整批模型预检或服务端接受；未知帧率不通过。
- 在稿件锁定、正式报价及扣费前上传通过检查的兼容副本，绑定**该副本的真实摘要**和回执；12 fps 原素材仅作为分析证据。报价分开核成片时长、实际参考视频秒数与合计积分，不能将帧率翻倍误当作时长/积分翻倍；同一报价确认后单次提交，不自动重试收费任务。如果上次失败，全额退款须从真实回执核验后再处理。
