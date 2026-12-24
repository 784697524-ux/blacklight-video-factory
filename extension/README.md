# 黑灯视频工厂 · Chrome 四平台发布 Beta 0.4.0-beta.2
本目录本身可加载，无需 npm 安装或打包。适用于已安装的 Chrome 114+ 浏览器，不需要再安装 Python、Node、OpenCLI 或新 Chrome 实例。
1. 下载本仓库 ZIP 并解压；Chrome 输入 chrome://extensions，打开开发者模式，加载已解压扩展，选择 **extension** 文件夹。固定扩展图标；点图标打开边栏（不创建业务标签）。
2. 在自己正在使用且已登录的同一 Chrome 个人资料中，保留抖音、快手、视频号及 B 站已有的创作发布页；选择账号和标签页。不同浏览器资料的 Cookie 是隔离的，不会复制或接管其他人的登录。
3. 导入任务 JSON（示例为虚构商品），选择 MP4 及 3:4/4:3 封面，填写或调整标题、描述、话题、AI 声明、B站分区、抖音推广选项。位置和商品 ID 二选一。
4. 首次校准每端 JSON 流程：点击拾取选择器后，在已绑定原标签点目标元素。将返回 CSS 复制到对应字段，保存配置。优先唯一 ID、name、data-testid、placeholder；不要持久化页面 token 或账号 Cookie。已有旧版选择器已作为模板提供，封面、账号、声明、分区、团购等复杂控件未在线校准者留空。
5. 预检 → 仅准备表单（可用时分块传输文件给原编辑页、填写文本及已校准控件）→ 亲眼核对原页 → 核对并提交已准备稿件。不能查明账号、挂载、文件、AI声明或控件变化时停止，不自动选择首个结果、不尝试验证码，不接受未核实声明条款。提交只点一次且预记防重回执；中断后从平台作品管理查原单。
6. 生意经必须通过来客原主页进入相应商品排行；选昨天/成交指标降序后从当前原页面读取，检查上海时区、日期、排序指示、数据降序与数量。来客商品详情打开对应原商品页后读选定公开字段、门店计数和图片链接；不修改业务表、不读取 Cookie 或采购成本正文。
7. “本机回执”只表示工具状态，不等于平台审核发布成功。真正公开链接由作品管理逐条核验。本 Beta 尚不自动回写钉钉生产表。AI表可将审核过的任务字段导出/粘贴为任务 JSON，使用者导入后仍需本地选视频与权限。

## 录制的有限 DSL
profile.platform 必须是 douyin/kuaishou/wechat/bilibili；account.selector 取可见唯一身份元素，account.expected 为实际账号文本。steps 可用 fill、click（精确文本）、file、check、wait、assert、selectExact。selectExact 只允许确切一个候选。不得把“发布”“投稿”“发表”当作准备步骤。可用变量 title、description、caption、tags、productId、productName、location、promotionMode、category、ai、videoName、coverVName、coverHName、tagsArray。文件控件必须唯一，视频/封面由用户选择并分块本地传输。publish 守卫必须能回读选中文件名、标题、描述、话题、封面、声明、分区或推广确切值；某些网站会重建文件输入或拒绝合成事件，这时 Beta 保守停止，需要原页手动完成或针对平台补适配，不能把 present 当成已上传证据。

## 安全与范围
无需额外自动化环境是指最终使用端仅需要已有 Chrome + 此扩展（首次手动安装）；开发/回归仍用 Node/Python。无 Chrome Web Store 审核发布；站点在线按钮和账户权限尚需真实、仅填表验收。数据只保存在本机 storage 和显式 JSON 下载，没有服务端、Cookie/Key 读取或外传。浏览器时必须保持边栏打开；关闭/掉线后有防重记录，不自动重试。不得将资料包或运行回执直接公开。
