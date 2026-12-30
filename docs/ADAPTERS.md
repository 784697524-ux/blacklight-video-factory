# 工具适配与扩展
Python的状态机是协调器而不是绕过网站的机器人。下面表格给接收方做真实适配的最小合同；在 Codex/Dot 内，智能体直接执行现有插件/正常浏览器步骤、以 JSON 回填，通常无需再建服务。如果要公司统一无人值守，建议统一有权限的服务端，以该合同暴露只读与审批后写入工具。

| 适配器能力（建议名，不表示真实API已经存在） | 输入 | 返回 evidence |
|---|---|---|
| get_sales_ranking | date、scope、metric、top | 原榜单行；ID字符串、成交金额、成交张数、范围、日期；保留原始导出或截图 |
| get_product | exact SKU | 全详情、真实素材hash、精确售卖起止、附加费、使用门店、范围、实时库存 |
| search_reference | category、goal、selected_case | 原帖URL、可核热度/是否未知、观察时窗、素材权限、评分 |
| make_director_draft | 已核事实、case、style | 脚本和分镜、逐镜动作、机位、声音、素材ID、prompt、计划批次 |
| lock_generation | project、稿件摘要 | project_id, revision, manifest/draft sha，预检回执 |
| quote_generation | 同稿+真实媒体规格 | 正式 quote、固定价格及期限、条款、实际输入角色及hash |
| submit_generation | exact quote+真实授权 | 原 job_id、状态；幂等键 |
| get_generation | exact job_id | 状态、实际扣费、媒体回执与hash；禁止自动新单 |
| prepare_publish | 最终MP4/海报、账号、精确SKU/POI | 预填状态与已确认身份、未公开；重开需再核精确商品 |
| submit_publish | 真正授权、唯一 intent；直挂团购附当下表单回读 | 作品编号/平台回执；必须能恢复原投稿 |
| get_publication | exact work_id | 公开/审核/失败、作品链接、标题、账号、商品/POI、声明核验 |

生产接入建议：
1. 只读端口先接、实测权限；禁止在别人账号或测试假ID上线。对接应用/平台若要求创建应用、管理员权限或回调，由使用者在自己的账户授权；无权限即降级为正常授权网页流程。
2. 工单数据库位于持久目录，同一账号建议单正式执行器。分发包内 SQLite 不是中央服务器；多台机器不能各复制一份独立账本再投稿。需要多人并发时采用共享的业务服务、唯一业务键、事务与完整审计，避免SQLite放在不支持锁的网络盘。
3. record/dispatch 由宿主调用。明确未登记账本就不能提交；遇到 crash、超时、未知状态只读恢复原任务。失败终态可记录、核账，重新付费/改版需版权所有和用户新授权。
4. 批处理靠 rank→为每个 eligible SKU init→每个工单走16阶段，一次完成一个或在单一执行器中有界并发；正式生成可并发查询job，不同时执行同SKU、同作品。若接口支持多批累计预算，扩展独立子批次表，不把多批回执压成一个。
5. 自动化运营可配置日程，但默认关闭。明确授权后才设事先约定的预算、内容范围、发布渠道及异常阈值；不应为接口无权限或发布失败自动扩权限、代付费或永久监测。


### 直挂团购的发布意图回执（新增）

仅对 `mode=direct_coupon` 的新 `publication_intent`，必须提供 `coupon_readback` 对象：

- `source: "live_form"`、`anchor_type: "groupbuy"`；
- 实际显示的 `account`、当前选中 `product_id`（完整数字字符串）、`product_name`、`price` 与本单当前核验详情一致；
- `last_context_change_at`：实际创建、重开、切换账号、恢复/重建或变更当前表单选择的最后时刻；`observed_at`：实际回读时刻，须不早于它及用户最终发布授权，距 `intent_at` 不超过2分钟（这是本工厂保守时限，不是平台规则）；
- `evidence`：当前实际表单回读证据引用，私有保存。不得用请求参数、历史草稿、搜索结果或旧截图假造。

参见脱敏的 `examples/receipts.mock/14_publication_intent.json`；代码只核已取得证据一致性，宿主须采集真实时间/页面并在点击前保持原页与选择不变。表单重开可修复空挂载而不重传；没有真实发布许可不登记最终提交意图。已有意图且结果不明则继续按旧回执查原单。历史账本不回写、不重提。
