# AGENTS.md

给 AI 编程助手（Claude Code 等）的项目导航。SullyOS 是装在浏览器里的虚拟手机系统（React + TS + Vite，local-first，IndexedDB 存储）。详细介绍见 [`README.md`](./README.md)。

这份文件规定每次改动的工程约束，并告诉你遇到某类问题该去翻哪份文档。

> 包管理器统一用 **pnpm**：装依赖 `pnpm install`、跑测试 `pnpm vitest run`、类型检查 `pnpm typecheck`、跑脚本 `pnpm <script>`。别用 npm / yarn（仓库里是 `pnpm-lock.yaml`）。

## 主动探索与影响范围分析

禁止将用户的自然语言需求直接视为完整的技术需求边界。

- 修改前，主动追踪相关功能的完整数据流、调用链、上下游依赖及共享逻辑，而非仅检查用户明确提及的代码位置。
- 主动检查数据存储、状态管理、前端展示、模型输入、配置开关、历史数据兼容性及其他调用入口是否受到影响。
- 不得依赖用户逐项提醒来发现关联逻辑。用户未提及某项机制，不代表该机制不存在或不重要。
- 区分用户的实际业务意图与其提出的具体实现方式，发现潜在遗漏、冲突或副作用时主动指出。
- 主动探索不等于擅自扩大修改范围。对于不属于当前需求的问题，应报告而非自行重构。
- 完成后说明实际修改范围、关联但无需修改的逻辑、兼容性影响，以及尚未确认的风险。
- 不得将测试通过等同于影响范围分析完整。

核心原则：用户负责定义目标，Agent 负责发现实现目标所涉及的技术边界。不得要求用户预先掌握完整代码结构，才能获得完整、可靠的实现。

## 失败必须留下原因

任何失败都要能查到原始错误。只写「保存失败」却不记录原因，远端用户反馈上来就无从排查。

- `catch`、`.catch()`、`onerror`、`onabort` 和各种 `failure` 回调都要接收错误对象，并交给下一层或写进日志。重新包装时用 `cause` 带上原错误；主动 `tx.abort()` 之后 `tx.error` 是空的，要直接 `reject` 手里的错误。
- 给用户看的提示和留给排查的日志是两件事，有了提示也要记日志。进「查看报错」（`console.error`）还是只记 `console.warn`，按 [`docs/dev-debug.md`](./docs/dev-debug.md#哪些失败进查看报错) 分。后台失败可以不打扰用户，不能不留记录。
- 日志写清楚做什么时失败、涉及哪些键或表，不写正文、密钥、角色名。
- 确实可以忽略的失败（取消、有兜底的功能探测），在空 `catch` 里写一句为什么可以忽略。
- 把异步写入改成会抛错时，逐个核对调用方是否接得住；新增的失败路径用测试钉住「原因传到了日志或调用方」。

## 每次改动的联动检查

按以下顺序检查改动影响。已有机制覆盖时复用原路径，收尾说明实际改动与验证结果。

1. **Umami 使用统计**。核对新入口、实际完成的动作与失败信号，先查已有事件，按同一口径计数。设置使用率进冷启动快照。属性只用显式白名单里的固定值，同时更新事件清单和隐私回归。要进 canary 的新功能，在同一批提交里按清单补齐结局、失败原因、分母、立项假设、用户操作、对照组和静默丢弃。[使用统计](./docs/analytics.md) · [canary 效果埋点](./docs/analytics.md#canary-功能的效果埋点)
2. **导入、导出与迁移**。备份是导出那一刻的快照：恢复整合备份后，包里的用户与导出时完全一致，不多也不少，本机多出来的内容要清掉，不与本机合并；例外只有部分备份：仅文字包只换文字、不动本机现有的媒体，仅媒体包只填空位。设计和验收都以此为准，见[基本原则](./docs/backup-pipeline.md#基本原则备份是导出那一刻的快照)。逐项确认新增数据归属、文字／媒体／整合范围、当前用户／全部用户、迁入为独立用户、云备份、旧文件和单项分享。用实际导出的数据恢复一次；媒体补图仅更新匹配记录。文字包置空的图片由媒体包按值补回，两边共用同一个判断（`utils/backupExport.ts` 的 `isBackupImage`）：新增图片字段或数据表不需要登记，也不要为某个功能另写媒体字段名单；图片存成图片池令牌或 data URL，不直接存 Blob 字段。改动存储或备份后先在本地运行 `utils/backupMediaComplete.test.ts`（PR 会自动运行 `pnpm test:backup`），确需豁免的表写进 `utils/backupImagePatch.ts` 并注明理由。App 内的文件导出统一经 `shareOrDownloadBlob` 或 `shareOrDownloadFile` 拉起系统文件分享，大文件启用分块，网页「下载」可直接保存。区分成功、取消和失败。[用户空间](./docs/user-spaces.md) · [分享实现](./utils/shareExport.ts) · [PNG 分享卡](./docs/png-sharing.md)
3. **Sully-11**。入口、按键、可调范围、存储边界或失败处理有变化时，更新对应手册区；涉及用户实际配置时核对设置摘要。[十一号手册](./docs/sully-11-handbook.md)
4. **协同工作制作提示词**。美化改动核对复制给 AI 的说明、选择器、预览和安装器。世界书等可制作格式改动同时检查制作提示词示例、校验、预览、安装、导出和旧作品加载；用新示例沿实际路径验收。[制作器](./features/collaboration/makers.ts) · [美化契约](./docs/chat-decoration.md)

## 文档地图

同行独立 App、轻量接话 / 完整上下文续答、持续看听和打断：先读 [`docs/companion-demo.md`](./docs/companion-demo.md)。不接入 CallApp 管线；长回复复用 ChatApp 组装器与公共上下文范围。

使用帮助里的 Sully-11 使用[操作手册](./docs/sully-11-handbook.md)和[Discord 社区规则](./docs/sully-11-discord.md)。改用户操作时同步对应功能区：二级标题列 App / 系统与别名，首行「能力」供检索，「核对」链接到实现，「构建」标明哪些构建才有这一页或这一区，三级标题直接构成可查阅目录。社区规则每个二级标题为一区。每轮提供短目录，按需读区；应用和系统的实时设置由 `utils/sullyHelpSettings.ts` 投影。本机按用户空间保留完整咨询记录，每段仅最近 200 条可参与本轮上下文。20 分钟无互动或手动新建后归档，历史可续聊。

有改动绕过 canary 直接合进 master（外部 PR、热修）后，顺手把 master 同步到 canary：照 [`docs/canary-channel.md`](./docs/canary-channel.md#master-改动同步到-canary) 走完，直到 `deploy-canary.yml` 部署成功、`origin/canary..origin/master` 为空。说「同步 canary」也是走这一套。

静态资源、Service Worker 缓存、离线启动或网页更新：先读 [`docs/static-resource-cache.md`](./docs/static-resource-cache.md)。不得注销推送 SW、清应用数据库或按整个 `/assets/` 目录设置 immutable。

| 主题 | 文档 | 什么时候看 |
|------|------|-----------|
| **用户空间 / 角色继承 / 共享素材** | [`docs/user-spaces.md`](./docs/user-spaces.md) | 改用户切换、角色专属用户资料、跨空间继承、备份范围或素材删除前必读；会话固定所属空间、配置独立文件共用、继承不带经历；定位设置随个人备份，实时坐标不备份 |
| **备份与恢复 · 内存有界链路** | [`docs/backup-pipeline.md`](./docs/backup-pipeline.md) | 改备份导出/恢复、云端上传下载、备份格式、角色安全快照、故障页抢救导出或主库被清空重建的识别与提示，或往数据库加新表、新增 localStorage 键前必读；备份是导出那一刻的快照，整合备份恢复后不多也不少；文字备份恢复时本机现有的图片、音频和字体不动；整份备份只以磁盘文件存在，内存只放一片（按字节封页），读包按需随机读，恢复逐页写库，媒体包按值补齐文字包置空的图片，上传以远端实际大小为准，GitHub 分片加完成清单，WebDAV 仍是单文件；应用只写一种备份格式，新表和新设置键默认都进备份，只排除 `privateLocalExcluded` 登记的本机状态，以前的单用户格式只读不写；新加存 API 密钥、令牌、密码的地方要登记进 `utils/backupSecrets.ts`，文件导出可不带密钥、恢复时保留本机的；会收到凭据或聊天内容的后端地址登记进 `utils/backendAddresses.ts`，恢复时地址与密钥整组换或整组留；新加会跑很久的任务照「中断留痕」接 `utils/taskTrace.ts` |
| **自动备份（iOS 安装包）** | [`docs/auto-backup.md`](./docs/auto-backup.md) | 改自动备份的触发、写原生文件、保留份数、设置弹窗与设置页，或改 iOS 包的存储相关原生能力前必读；整份备份不出声地写进 `Documents/自动备份`，全程不经 OPFS，有人要独占共享素材锁就让路，只删自动备份命名的旧文件，状态键是设备状态不进备份 |
| **本机存储用量 · 分类登记** | [`docs/storage-usage.md`](./docs/storage-usage.md) | 往数据库加新表、往 `assets` 表存大块数据、新开独立的库，或改设置里的存储用量面板与清理入口前必读；明细一个 App 一行，主库每张表都要登记类别（有覆盖测试），图片池不带归属只有总数，已删除角色留下的数据由用户亲手清理 |
| **字体库 · 外观与字幕共用的导入字体** | [`docs/font-library.md`](./docs/font-library.md) | 改外观字体、字幕字体、外观预设里的字体，或改字体的备份与删除前必读；文件按内容哈希只存一份，各处只记编号，单文件分享时再内嵌；字体算媒体，不进纯文字备份；列表以实际文件对账，删除后引用退回默认 |
| **悬浮球、全局返回与聊天输入栏收起** | [`docs/navigation.md`](./docs/navigation.md) | 改快捷导航开关、拖动安全区、浏览器／Android 返回、美化子页退出、聊天工具栏外部收起或选图挂载前必读 |
| **默认桌面布局 · 坐标网格与整理模式** | [`docs/launcher-layout.md`](./docs/launcher-layout.md) | 改桌面排布、拖动整理、`launcherLayouts` 存储或桌面 DOM 前必读；横竖屏各存一份，组件尺寸等于默认时不写进数据，没整理过不写入，保存时原样带回看不见的条目，竖屏保存顺带写旧图标顺序，网格列行数改动须配迁移 |
| **桌面组件库 · 组件、模板组件与组件样式** | [`docs/launcher-widgets.md`](./docs/launcher-widgets.md) | 加内置组件、改组件取数、实例设置、模板组件的校验与渲染、组件样式或照片组件前必读；新组件在种类表和注册表各登记一行，模板只能经 `TemplateWidgetFrame` 显示，它的沙盒永远不开脚本权限、CSP 禁联网，照片的图存在实例设置里、不进 `launcherWidgets` 槽位表 |
| **自定义 App 与应用市场 · 用户安装的第三方小应用** | [`docs/custom-apps.md`](./docs/custom-apps.md) | 改第三方 App 的运行环境、渲染名单、开放接口（含流式输出、启动参数、选图、识图、语音合成与声音）、自带的桌面组件、供角色使用（包里登记的快捷方式、聊天里的卡片、给角色看的状态、按角色和按群的开关）、联网（登记的请求与密钥、目标提示和确认、自己的联网代理与一键部署）、接口版本、授权与必需的权限、更新后授权的沿用与留底、调模型的确认与次数上限、写入类接口、写入记录与撤销、让 AI 判断、举报、审核名单与撤销提示、应用市场（浏览、搜索、更新、敏感内容、屏蔽）、审核的口径和声明文字、应用内送审与我的送审（登录凭证、上传、中转转交、展示与发布）、链接安装与分享、`worker/app-review` 或 Discord 里的审核命令、运行页全屏、包格式、安装流程、给模型看的开发文档或协同工作里的「App 制作」制作器前必读；App 的代码只在隔离框里的 Worker 中运行、碰不到页面和网络，渲染器只按名单造节点、把 Worker 发来的一切当不可信输入，按角色的接口只认用户挑过的角色，调模型由宿主代发且不带工具、拼进提示词的不超出已授权范围，用户触发由宿主认，写入只由宿主按包里登记的入口执行、每笔写前给用户看原文，连带产生的数据记在同一笔写入上、可撤销，举报经 `worker/app-report` 转发、不改变 App 的状态，过审只认整个包的指纹、不认来源，名单整份拉回本机比对、不把指纹发给服务器，更新时只有两版都过审且登记的是同一位作者才自动沿用授权、作者不看包里写的，其余留底由用户点一次，新加一种授权要登记它放行的是什么，给 manifest 加字段不能改变旧包校验出来的结果，新权限、新字段、新写入目标登记进接口版本表、要求高版本 `api`，审核后端先于前端部署，App 的组件只经 `TemplateWidgetFrame` 显示、文字位只当纯文字，识图和语音合成的凭据与音频不出宿主，没过审的包不联网，过审的 App 联网只能发包里登记过的请求、由宿主拼好发出、不经官方后端，发之前给用户看去向和填的值，联网密钥由宿主代管、绑定主机、App 读不到、不进日志，开发文档的数值和名单取自代码、页面接口以实测为准，协同工作做的 App 经应用管理的安装页安装、算未审，iOS 包不带，角色发起快捷方式只落卡片、不运行 App 的代码，状态只有过审的 App 能写、进提示词时前后包裹，这两段只进开了开关的私聊和群聊 |
| **iOS 27 主屏幕顶部白雾 / 状态栏底色** | [`docs/ios-status-bar-edge.md`](./docs/ios-status-bar-edge.md) | 改顶部取色、viewport 或 iOS 门禁前必读；manifest standalone 使用 contain，零安全区不回退 44px，异步高度收缩要重建基线；纯色接合不等于壁纸贯穿 |
| **3D 小屋 · 布局与功能分区** | [`docs/room3d-layout.md`](./docs/room3d-layout.md) | 设计或重排任何房间/样板房、自动摆家具前必读；先划功能区，再按家具组合摆放，保留连续动线，不能逐件随机找空位；默认黑 × 绿 × 白，可换整体色板 |
| **应用内问题反馈 · 官方社区的反馈论坛** | [`docs/community-feedback.md`](./docs/community-feedback.md) | 改使用帮助里的「问题反馈」、新回复横幅、社区账号登录（应用内送审共用）或中转的 `/_community/*` 接口，或接别的论坛前必读；帖子只存在 Discord、中转现取现给不落盘，能看能发按论坛权限算，归属只认消息末行署名，改首楼要带上提及名单，分清「没有发出」和「结果未知」、结果未知不自动重发，凭证和 webhook 地址不进日志，发出前在中转过违禁词，屏蔽名单只在本机筛，App Store 构建和自部署站点不带，审核 Worker 和中转先于前端部署 |
| **美化分享码与人工审核** | [`docs/beauty-share.md`](./docs/beauty-share.md) | 改美化投稿、作者身份、分享码领取、导入别人作品时的 CSS 检查，或 `worker/beauty-share` 前必读；新增美化导入入口要在写入前经过 `utils/importedCssGate.ts`，新增分享出口要在送出前用同一份规则检查；未审文件保持私有，更新通过后才替换已发布指针，仅作者明确授权且已审作品进入公开静态装扮库，未授权旧作不公开 |
| **ChatApp 装扮、白框与深浅色对比度边界** | [`docs/chat-decoration.md`](./docs/chat-decoration.md) | 改 `.sully-chat-root` 挂载范围、消息时间位置/选择器、白框选择器、聊天弹窗、浮动提示、状态胶囊与多选栏的登记名称、心象/装扮弹窗、深浅色表单控件、毛玻璃与减弱模糊，或预编译工具类和组件 CSS、作品的先后前必读；弹窗与迷你应用挂载在 `.sully-chat-root` 外并带显式深字/浅底边界，深底 `<select>`／日期时间控件配 `[color-scheme:dark]` 与 `[&_option]`，白框用 `:not(:where(...))` 排除色板点/二维码白底/进度条/`qixi_event_card`/`like520_card`；「减弱模糊」开关只负责关掉毛玻璃、默认关，属于设备状态不随备份走 |
| **系统界面的美化名称** | [`docs/system-beauty-names.md`](./docs/system-beauty-names.md) | 改桌面、应用图标、底栏、状态栏、悬浮球、迷你播放器、锁屏、确认弹窗或群聊列表的 DOM，或给系统界面新增可美化的类名前必读；已登记的类名不改名不删除，清单、中文说明和作用域在 `utils/systemBeautyNames.ts`，作用域按完整名字匹配、不按前缀，按应用区分图标用 `data-launcher-item` |
| **美化选择元素** | [`docs/beauty-element-picker.md`](./docs/beauty-element-picker.md) | 改「选择元素」的浮条、高亮、选择器生成、草稿暂存与返回，给新的界面或编辑器开放选择，或新增全屏弹窗后核对能不能选中时必读；只输出登记过的类名和 data 属性，从哪个编辑器出发就只能选那个编辑器能写的，有模态弹窗时浮条挂进最上层弹窗，草稿只在内存里、按宿主恢复 |
| **系统样式 · 桌面与系统界面的自定义 CSS** | [`docs/system-style.md`](./docs/system-style.md) | 改系统样式的校验、注入、确认条、守护样式、桌面自检、外观里的编辑页，或锁屏与确认弹窗的外层结构前必读；常驻在所有应用之上，按白名单校验并挂重新拼出的文本，挂载后再复核；写坏了有确认条、守护样式、桌面自检、设置里还原四层，新增桌面形态要登记根名字；没写系统样式时不加载、不注入 |
| **API 配置交互设计** | [`docs/api-settings-design.md`](./docs/api-settings-design.md) | 修改预设、对话／识图表单或调用记录前必读；预设默认跟随更新，不新增引用同步概念 |
| **角色默认对话 API** | [`docs/character-api.md`](./docs/character-api.md) | 改角色独立 API、API 预设分组或对话模型路由前必读；App 优先，单角色回复才使用角色默认，凭据整套选择 |
| **全站 API 槽位、预设引用与自动保存** | [`docs/api-slots.md`](./docs/api-slots.md) | 改任何 API 配置面板、预设增删改、副 API 回退或流式升级前必读；统一复用 `ApiSlotEditor`，预设按 `presetId` 引用联动并保留内联快照兼容双通道，自动保存仅在完整合法或全空时提交 |
| **推理强度** | [`docs/reasoning-effort.md`](./docs/reasoning-effort.md) | 改 API 高级选项里的推理强度、思考参数、各家档位换算，或新增模型请求前必读；默认「自动」不发任何参数，角色回复跟随所用的对话 API，副 API 和独立应用只认自己单独配的，调用点统一用 `withReasoningEffort`，接口不认时在公共出口去掉重发 |
| **决策模型 · 封闭题判断** | [`docs/decision-model.md`](./docs/decision-model.md) | 改决策模型设置、`utils/decisionApi.ts`、加新厂商格式或新接入点前必读；可选增强，整次失败返回 null、缺题按题回退，调用方一律落回原规则；不回退主对话 API，演示模式不发；每种用途各有开关，目前接了自习室填空题、聊天智能语境和记忆关联，文末列了还没接的候选和评估过不接的位置 |
| **Anthropic 原生接口 / Prompt Caching** | [`docs/anthropic-messages.md`](./docs/anthropic-messages.md) | 改 Messages 转换、SSE、缓存或 amsg 原生模型调用前必读；原生端点随整套凭据保存，不新增代理，旧 Worker 先更新并验证能力 |
| **群聊 · 与私聊共用和不同的地方** | [`docs/group-chat.md`](./docs/group-chat.md) | 改群聊，或改私聊的请求组装、消息气泡、聊天入口后核对群聊要不要跟时必读；两种回复方式共用一套请求拼装，每轮会变的内容放尾段，召回不写私聊回执、不碰私聊谈话状态；消息经 MessageItem 渲染，群聊特有内容走插槽；心象、译文、语音条按群开关加成员私聊设置生效，存库形态与私聊相同；群友（NPC）存在群上、不进成员名单、不单独发请求；轮询模式是并行草稿 → 一次编排 → 依次点名 → 排好后播放，纯逻辑在 `utils/groupChat/orchestrate.ts`；文末表格列了与私聊仍然不同的地方和原因 |
| **私聊可见范围 / 模型上下文顺序** | [`docs/chat-message-visibility.md`](./docs/chat-message-visibility.md) | 改私聊取数、来源过滤、上下文排序、「接着说」续写或气泡判空前必读；界面按 id、模型按时间戳，时间戳偏晚的旧记录要挪回原轮次，家园记录除外 |
| **心象 / 思考摘要与正文分离** | [`docs/thinking-response.md`](./docs/thinking-response.md) | 改 thinking 解析、心象显示或排查思考漏进气泡前必读；只按明确字段和标签分流，不凭语言猜测，空正文不得用思考补齐 |
| **聊天译文样式 / 外挂字幕** | [`docs/chat-translation.md`](./docs/chat-translation.md) | 改双语展示或字幕定位前必读；默认保留气泡内译文，外挂字幕独立浮层贴原文末行，样式按角色保存 |
| **鱼声 Fish Audio 语音合成** | [`docs/fish-audio-tts.md`](./docs/fish-audio-tts.md) | 改鱼声模型列表、默认模型、语气标签收敛、S3 表演指引或语音显示清洗前必读；默认值会随保存落盘，改默认只影响新用户，旧免费版名字在读配置和发请求时都换成新名字；S3 表演指引默认开，没被关掉且实际模型是 S3 时才跳过收敛 |
| **ElevenLabs 角色语音** | [`docs/elevenlabs-tts.md`](./docs/elevenlabs-tts.md) | 改 v4 / Turbo 语音、Audio Tags、模型参数或字幕前必读；v4 保留开放式标签，只发送稳定度与相似度，不自动降级 |
| **网易云音乐代理与播放直链** | [`docs/netease-music-proxy.md`](./docs/netease-music-proxy.md) | 改音乐 App 播放直链、`worker/index.js` `/netease/*`、风控降级或缓存规则前必读；320k 内直走 `weapi`、高解析度失败降级，边缘缓存按凭据摘要分桶且不缓存试听或空直链 |
| **角色统计 / 上下文字数与 Token 估算** | [`docs/character-statistics.md`](./docs/character-statistics.md) | 改神经链接角色统计前必读；可读范围不等于实际请求，概率预览不得抽签，宫殿缓存单列 |
| **使用情况与年度报告** | [`docs/year-review.md`](./docs/year-review.md) | 改本机统计、设置里的使用情况页、年度报告或分位点表前必读；消息表一遍扫完按年份和角色出一份汇总，用户打开页面才算；排名用的数与攒全体分布时同一种数法，本机的数不出设备，分位点表只放百分比；报告连同当时的数字整份存进历史，模型只调一次、失败时报告照样能看 |
| **API 调用记录 / 用途与云端记账** | [`docs/api-call-log.md`](./docs/api-call-log.md) | 新增 `/chat/completions` 调用点、改 `ApiCallMeta` 归属或云端模型用量回传，或处理达到输出上限（`finish_reason: length` / `max_tokens`）、回复为空前必读；显式 `meta` 不混入前台环境角色，推送不回传凭据；达到上限没写出正文由公共层抛带标记的错误，空正文是正常结果的调用点要显式声明，别自己比 `'length'` |
| **世界书管线、分组与角色绑定** | [`docs/worldbook-management.md`](./docs/worldbook-management.md) | 新增 App／角色生成请求或改世界书前必读；新入口使用 ContextBuilder.buildCharacterRequest，世界书自动随角色装载；每个入口声明启用场景，新 App 先登记子场景；绑定按 ID，整书开关与单条停用独立保存，库与角色缓存同事务更新 |
| **协同工作私聊衔接与转发** | [`docs/collaboration-chat-bridge.md`](./docs/collaboration-chat-bridge.md) | 改协同读取 ChatApp 范围、转发消息、作品解析与状态卡片、给角色看的当前版、使用前样式的恢复、单次最大输出或草稿前必读；每轮读 DB，空范围不回退，多选只发当前窗口；作品解析只有一处，没写完和写坏的不当成功、原文留着，当前版从附件本体读、不写进 `extractedText` |
| **canary 版本通道** | [`docs/canary-channel.md`](./docs/canary-channel.md) | 改 canary 加入退出、`/canary/` 跳转脚本、通道配对、`deploy-canary.yml` 或 Worker 的 `bundle_channel` 前必读；dev 合并进 canary 分支发布，master 直接合入的改动要同步过去，同网址子路径共用数据，加入先换 Worker 再换前端，冷启动按通道对齐且跳转未生效时不动 Worker，连续两次启动失败自动退回 |
| **iOS 安装包（TestFlight 内测）** | [`docs/ios-package.md`](./docs/ios-package.md) | 改 iOS 构建、给 iOS 包增减功能、新增只有部分构建带的 App 或功能、写提到浏览器／安卓／系统设置的提示、新增运行时加载的第三方脚本或提审前必读；与网页同一分支，安装包不加载包外代码，不带的功能逐项登记了原因，官方包按团队编号识别 |
| **iOS 原生推送** | [`docs/ios-native-push.md`](./docs/ios-native-push.md) | 改 iOS 包的通知、通知服务扩展、`worker/apns-relay` 转发点或 Worker 发往 `/apns/v1/` 订阅的分支前必读；转发点和苹果只经手密文，私钥只在手机钥匙串，推送只带显示用的精简内容、完整消息照旧打开 App 时补收，静默类在 Worker 侧就不发；通知上的角色头像由主 App 存进 App Group、扩展在本机读，不经过推送 |
| **iOS 灵动岛与实时活动** | [`docs/ios-live-activity.md`](./docs/ios-live-activity.md) | 改通话的接通、挂起、挂断，或给灵动岛、锁屏、主屏小组件加内容前必读；实时活动不能让 App 在后台继续运行，发起和结束都在 App 里、不走推送，新扩展的包名和共享文件夹权限要先在开发者后台建好 |
| **iOS 屏幕使用时间与健康数据** | [`docs/ios-screen-time-health.md`](./docs/ios-screen-time-health.md) | 做系统锁机、读取健康数据或申请相关权限前必读（应用内锁见 [`docs/app-lock.md`](./docs/app-lock.md)）；锁定真机现在由连接 Latch 提供，安装包自己接入的方案尚未实施；系统锁机与应用内锁共用标签和按角色的开关，看不到具体 App 和时长，主 App 和每个扩展分开申请权限；健康数据只读、不存本机库，发给模型与随云端快照上传各有开关 |
| **应用内锁 · 连接 Latch 锁定手机** | [`docs/app-lock.md`](./docs/app-lock.md) | 改角色上锁/解锁标签、遮罩页拦截点、可锁名单、未读判断、一键解除或 Latch 连接前必读；拦截放在渲染入口不放在打开 App 的函数上，被锁时聊天组件不挂载，设置始终可用，开关按角色默认关，教学只进私聊场景，锁的状态不进备份；手机锁以 Latch 返回的状态为准、靠 `reference` 识别，本机记录各用户空间共用、由同步补齐，不在各处另做补救，同步只认领不结束锁（同一把密钥可能被几份糯米机共用），不覆盖别人的锁，真机没锁成糯米机里也不锁，云端生成的由 Worker 执行真机那一半 |
| **角色主动来电与见面邀请** | [`docs/character-invites.md`](./docs/character-invites.md) | 改角色来电、见面邀请的标签、开关、响铃条件、卡片状态，或通话页接通与见面开场的入口前必读；卡片存下时就是未接，不响铃的情况只留记录，接听必须在同一次点按里挂载电话页，教学只进私聊，和 TA 的见面没结束时不发新邀请 |
| **内置应用的停用与启用** | [`docs/builtin-app-toggle.md`](./docs/builtin-app-toggle.md) | 改应用管理里的内置应用开关、让新的内置应用可停用，或给哔哔、彼方、随行桌宠等可停用的应用新增入口、后台任务、聊天提示词内容前必读；新增的入口和后台行为要认停用名单，停用不改应用自己的设置，积压内容重新启用后不一次放出，名单随备份、不放进外观主题 |
| **首次启动确认页与协议正文** | [`docs/legal-consent.md`](./docs/legal-consent.md) | 改首次启动确认页、老用户判定、协议阅读页及其入口，或修改 `legal/` 下的隐私政策与用户协议前必读；确认前应用不挂载，确认记录不进备份、不埋点，正文只用登记过的几种 Markdown 写法 |
| **年龄信号（苹果 Declared Age Range）** | [`docs/age-signal.md`](./docs/age-signal.md) | 改启动时的年龄确认、说明页或需要确认的地区清单前必读；只在 iOS 安装包里、只对清单内的地区请求，澳大利亚只放行苹果核实过的成年人，接口不可用时放行并记日志，通过之前不挂载应用、不启动收件，年龄段只在内存里用一次，不存、不上报、不进备份 |
| **使用过程中的提示** | [`docs/in-use-notices.md`](./docs/in-use-notices.md) | 改聊天输入框的 AI 标识、自伤求助卡片的匹配、热线、地区判断、关闭后多久再弹与计数、连续使用提醒的计时或开关、向模型服务商发送前的同意，或新增把模型地址和密钥交给主动消息 Worker 的出口前必读；四项只在 iOS 安装包里生效；求助匹配只在本机做窄匹配，卡片不进记录、不发给模型，热线按商店地区显示、可手动改，手动选的不影响关闭行为和计数，美国区不分档、关闭后按次数退避、正式版只上报出现次数，提醒只在内存里计时；同意按域名记录、不进备份，未同意的域名其地址和密钥不离开手机，没同意不算故障 |
| **出站数据流盘点** | [`docs/data-flows.md`](./docs/data-flows.md) | 新增后端、出站请求或代理路由，改变某条请求带的内容或留存方式，或修改隐私政策（`legal/privacy-policy.md`）前必读；按官方后端、用户自部署后端、第三方三类列出每条数据流带了什么、存不存、iOS 包是否保留 |
| **本地音乐** | [`docs/local-music.md`](./docs/local-music.md) | 改音乐 App 的本地曲库、导入、播放或存储前必读；文件原样存独立的库、不进备份，iOS 包只有这一个音源 |
| **假模型（端到端调试 / 回归）** | [`docs/fake-llm.md`](./docs/fake-llm.md) | 用不花钱、可重复的假回复测私聊、即时对话、定时主动消息和云端代跑前看；场景按模型名 `fake/<场景>` 选，辅助请求自动给空操作回复；先查「每条链路读哪个 API 槽位」，调试面板一键换过去要能一键换回；iOS 安装包设置里的「演示模式」也是它，在本机作答、不联网 |
| **开发调试面板 / 状态栏报错诊断** | [`docs/dev-debug.md`](./docs/dev-debug.md) | 加 dev-only 开关、加捕获日志，或改顶部「查看报错」日志归属、流式断连分类与 URL 脱敏前必读 |
| **彼方 · 书库分类与阅读偏好** | [`docs/kanata-library.md`](./docs/kanata-library.md) | 改书籍归类、批量整理、角色选书轮换、页边批注编辑删除、动态联动或书库备份前必读；按分类模式不得回退全书库，书内改删批注与删动态双向同步，仅未继续往后读时回退书签 |
| **彼方 · 活动选择与自动范围** | [`docs/kanata-activities.md`](./docs/kanata-activities.md) | 改房间/SAR 随机选取、手动子玩法路由或高级排除设置前必读；自动全禁用不得回退，手动可绕过 |
| **记忆系统** | [`docs/memory-system-overview.md`](./docs/memory-system-overview.md) | 涉及长期记忆、月度总结、向量化记忆宫殿、情感空间、剧情事件盒转化与拆盒回退。改记忆相关逻辑前必读；新增拼角色上下文的入口（含云端快照）要在请求副本上自备召回，召回与门牌不落库 |
| **查手机 · 人际关系系统** | [`docs/relationship-system.md`](./docs/relationship-system.md) | 改「查手机」聊天/通讯录、角色联系人/好感、真假甄别、真角色双向对话、虚构 NPC 约束、虚构应用（与自定义 App 的区别）前必读 |
| **哔哔（原好友圈）· 独立 App 与家园手机** | [`docs/friend-feed.md`](./docs/friend-feed.md)、[`docs/friend-feed-weibo.md`](./docs/friend-feed-weibo.md) | 改哔哔入口、公共广场、动态评论、微博或备份前必读；双入口共用数据，全部角色共用公共广场，关系与身份按账号判断；绑定微博按 RP 身份混排，同步不写记忆；通知提供文本操作格式，微博复用设置代理 |
| **查手机 · 人格模拟与生活记录** | [`docs/persona-sim.md`](./docs/persona-sim.md) | 改「用 TA 的手机活一次」生成、保存、断点续播或完成效果前必读；生成即归档，通知不是唯一剧本，首次到结尾才加情绪效果 |
| **见面 · 观测协议 OBSERVE** | [`docs/date-observe.md`](./docs/date-observe.md) | 改见面（DateApp）的角色观测面板：提示词注入、掉格式解析容错（两层）、全息 HUD 渲染前必读 |
| **银行 / 生活记录 · 收支记账** | [`docs/bank-ledger.md`](./docs/bank-ledger.md) | 改收入、支出、角色代记、预算或 CSV 导出前必读；旧流水默认支出，收入不扣支出预算，全部导出跨月跨年 |
| **彼方 · 信号坠落处（跨用户接龙诗）** | [`docs/signal-poetry.md`](./docs/signal-poetry.md) | 改彼方(VRWorld)「信号坠落处」的纪念馆、星图、归属补回、`/poem/*` 只读端点或管理删稿前必读；活动已落幕，写诗部分仅作归档 |
| **捏人器 PSD 导入与内置素材包** | [`docs/char-creator-psd-import.md`](./docs/char-creator-psd-import.md) | 改捏人器素材管线、PSD 图层组约定或发布内置素材前必读 |
| **随行桌宠 · 身份与动作** | [`docs/desktop-pet-identity.md`](./docs/desktop-pet-identity.md)、[`docs/desktop-pet-motions.md`](./docs/desktop-pet-motions.md) | 改桌宠的说话身份、经历、动作目录或触发条件前必读 |
| **QQ捏人工坊（神经链接手办柜）** | [`docs/chibi-studio.md`](./docs/chibi-studio.md) | 改小小窝/彼方/520 三处 Q 版形象、捏人器 savedState 还原、`chibiStudio` 字段前必读 |
| **3D 小人 · 服装与衣橱** | [`docs/chibi-clothing-assets.md`](./docs/chibi-clothing-assets.md) | 改 3D 服装建模、肩袖/领口、蒙皮遮挡、版型参数、分类与缩略图前必读；使用当前 48 骨素体，复用认可母版，先查参考再局部制作，保留用户确定的窄肩/A 字袖规则 |
| **3D 小屋 · 家具素材与交互** | [`docs/room3d-furniture-assets.md`](./docs/room3d-furniture-assets.md)、[`docs/room3d-seating-assets.md`](./docs/room3d-seating-assets.md)、[`docs/room3d.md`](./docs/room3d.md) | 导入 GLB / 其他家具、改配色/优化/坐位/浇水前必读；清理图片贴图，自行上色，统一项目木色，拆分桌上摆件并验收 chibi 空间 |
| **角色自定义时区** | [`docs/character-timezone.md`](./docs/character-timezone.md) | **写任何跟时间有关的代码前先扫一眼**：prompt 里的「现在是」、角色作息/夜间判断、日期 key、界面上的钟。分清「角色那边几点」和「用户自己的时间」，别自己手搓时差；关闭聊天时间感知默认停用主动消息 2.0（需显式确认才放行）。今日日程什么时候自动生成、生成方式和停止后的规矩也在这份。文末列了还没接时区的地方（几处写进提示词的时间 + 几块界面上的钟），**正式发版前记得过一遍** |
| **通用 MCP 工具服务器** | [`docs/mcp-client.md`](./docs/mcp-client.md)（开发者）、[`docs/mcp-user-guide.md`](./docs/mcp-user-guide.md)（用户教程，设置「MCP 是什么？」弹窗跳转的就是它，改接入行为要同步） | 改用户自配 MCP 接入（设置板块、握手/session、工具循环、`?target=` 代理约定、worker/mcp-proxy）或排查「工具连不上/角色不调工具」前必读；主动消息 2.0 的后台 MCP 路径（配置上云 / fire 时注入 / worker 直连执行）也在这份 |
| **主动消息 2.0（amsg2）** | [`docs/amsg2-overview.md`](./docs/amsg2-overview.md) | 改即时对话、定时主动消息、云端生成与后台整理（日程、人格模拟、梦境、见面、记忆整理、哔哔刷新与接话、查手机刷新）、频率上限、离开后消息、见面离开提醒、凭据上云、云端数据、救援、中转或设置页前必读；先读总纲里的目标与红线，再从文末导航进子文档。云端与本地生成只允许登记过的差异，其余一律按 bug 处理 |
| **用药和饮水提醒** | [`docs/life-reminders.md`](./docs/life-reminders.md) | 改药盒或饮水的到点提醒、药盒排期推导、按角色编号处理推送或云端任务的地方前必读；应用通知不调模型，角色没说成时由应用通知兜底，不受主动频率限制也不消耗额度，到点以云端记录为准，Worker 先于前端部署 |
| **大陆连接优化 · 中转** | [`docs/amsg2-relay.md`](./docs/amsg2-relay.md) | 改中转服务、令牌、哪些功能能走中转、断线后能不能自动重发、限额、打开前的提醒，或 Discord 里楼主删除消息的规则前必读；主动消息和其他联网功能各有开关、共用令牌，其他联网功能只转给官方主代理、只放行小请求、额度单独算，下单和发评论断在半路不重发，提醒读过一次记下来、范围变大要重新确认，中转服务先于前端部署 |
| **即时对话与云端生成的聊天图片** | [`docs/amsg2-chat-blobs.md`](./docs/amsg2-chat-blobs.md) | 改即时对话或云端生成的图片上云、体积上限、`amsg:chat-blob` 的保留与续期或到点填回前必读；图片按内容哈希在云端存一份，缺哪张只听云端的、前端不记已上传清单，填回的图只进本次模型请求、不写回云端状态；云端生成放不下时在本机生成，不把图片降成文字 |
| **Spark 帖子保留** | [`docs/spark-retention.md`](./docs/spark-retention.md) | 改 Spark 帖子清理、保留设置或 `social_posts` 读写前必读；收藏和自己发的不删也不占名额，老用户默认不限，只在刷新后和改严确认后清，旧备份恢复时清掉设置重新判定 |
| **Spark 分享到聊天** | [`docs/spark-share.md`](./docs/spark-share.md) | 改 Spark 帖子卡片、主页卡片，或它们给模型看的文字前必读；给模型看的文字在分享时写进消息正文，私聊里的帖子另按角色补马甲身份，主页卡片是快照、不可点，头像只存图片引用 |
| **浏览器支持范围 · 旧内核的补齐** | [`docs/browser-support.md`](./docs/browser-support.md) | 用到较新的浏览器接口、改 `utils/browserCompat/`、收到「xxx is not a function」这类旧手机报错，或调整最低支持版本前必读；应用代码按标准写法直接用，不逐处判断，缺的能力集中补、只在旧内核上加载 |
| **使用统计** | [`docs/analytics.md`](./docs/analytics.md) | **加任何埋点前必读**。收什么/不收什么的边界、事件名与属性的规矩（属性只能是固定枚举）、构建时门禁与开关、完整事件清单。想加「某功能有多少人开了」看「加新埋点的规矩」第 5 条，别在配置页现场发 |
| **时光契约 / 安卓系统闹钟** | [`docs/android-system-alarm.md`](./docs/android-system-alarm.md) | 改系统时钟联动或 Capacitor 打包前必读；年月日不能转成每周重复，只报告交接结果，插件须重新编译 APK；文首给打包电脑的接入步骤 |
| **界面约定 · 全站通用 UI 规矩** | [`docs/ui-conventions.md`](./docs/ui-conventions.md) | **写或改任何界面前先扫一眼**：不写人人想得到的操作说明和冗余副标题，界面不出现开发用语和英文占位；系统文字用书面说法、不跟用户套近乎，彼方、家园等有主题的应用保留自己的口吻；系统界面跟主题色、按钮分主次危险三层；开关、勾选、返回键用 `components/os/` 的公共积木；弹窗打开时悬浮球不能点；自理安全区的 App 顶栏用 `--chrome-top`、深色顶栏声明 `data-statusbar-tone`；横屏左右刘海用 `--safe-left` / `--safe-right` 让位、背景铺满，判断横竖和矮屏用根节点标记，不比宽高；横屏按钮优先看得见，键盘避让由 `index.html` 一处负责、界面不用自己让，面板高度不用 `vh` / `dvh`，改完跑 `scripts/ios-keyboard/run.mjs`；没配置也展示样式、图片失败用自己的兜底 |
| **选图、裁剪与看大图** | [`docs/image-picking.md`](./docs/image-picking.md) | 新增图片入口、改头像或图标的裁剪、看图器、图片压缩格式前必读；选图、裁剪和看图各只有一套公共件，动图和带数据的 PNG 不经画布，只存裁好的图，识图先预览再发送 |
| **不可逆操作与二次确认** | [`docs/destructive-confirmations.md`](./docs/destructive-confirmations.md) | 改删除、清空、重置、覆盖或 AI 重生成按钮前必读；禁用原生 `confirm()`，统一用 `useConfirmDialog` / `<BeautyConfirmDialog>` / 行内两步，含高价值渔获阈值、单击归档例外与确认后再埋点规矩 |
| **性能约定 · 热路径只读用得到的数据** | [`docs/performance.md`](./docs/performance.md) | 改启动装载、定时轮询、聊天回复期间的界面刷新与流式预览、语音回填、群聊背景或记忆整理的取数前必读；少读必须与读全量结果相同，做不到的保留全量；启动要读新的资源键先登记，新增语音写入路径要让回填记账失效；把聊天记录带进模型请求的新入口要给图片设总量上限 |
| **GitHub Actions 与 PR 自动打标签** | [`docs/github-actions.md`](./docs/github-actions.md) | 改 `.github/workflows/`、`.github/labeler.yml` 或 `scripts/pr-size-labeler.mjs` 前必读；PR 工作流用 `pull_request` 并跳过只读外部 fork，新增标签先建仓库 Label 再写规则，静态站部署不得全局忽略被前端 `?raw` 打包的 `docs/` 与 `legal/` |
| **二改 / 加 App / 数据流 / 后端 Worker** | [`README.md`](./README.md) 「给想二改的人」一节、[`docs/modding-guide.md`](./docs/modding-guide.md) | 新增 App、build badge、sfworker 代理替换、开源协议；改 LICENSE、用户协议或首页声明里的二改口径时，几处与二改指南保持一致 |

> README 的「给想二改的人」区域信息量很大（数据流、ContextBuilder、sfworker 清单），动后端 / 加功能前先扫一遍。

用户定位、隐私区域、地点查询、瑞幸点单的位置与位置提示词：先读 [`docs/user-location.md`](./docs/user-location.md)。命中隐私圈不得查地图；定位请求不得通过 Worker／代理转发；原始坐标不进提示词、日志或 Worker 状态。个人备份包含已保存的隐藏地点中心、地图 Key 与按用户的角色授权，不包含设备实时坐标或查询缓存。

## 什么时候改版本号

[`utils/appVersion.ts`](./utils/appVersion.ts) 里的 `APP_VERSION`（形如 `v3.0 (Ambient Presence)`）是手工维护的，**只有大功能更新才动它**：加了新 App、新系统，或者一整套用户能直接感知到的新玩法。

性能优化、bug 修复、文案调整、重构这些都不算，做完就是做完了，既不用改版本号，也不用在收尾时问一句「要不要顺便升个版本」。拿不准就照这条判断：用户在设置页看到版本号变了，能不能说出多了什么新东西——说不出来就是不该改。

它有三个用处：设置页底部显示的就是它；统计还拿版本号那半截当标签，面板按它切分数据；网页更新也看版本号那半截，变了才给正在用的人弹「新版本已准备好」，没变的更新等下次打开或刷新时悄悄换上。版本号跟着大功能走，标签才对得上「哪一版铺开到什么程度、这版的人在用什么」；小修小补也跳版本的话，标签会碎成一堆没法比的小格子。括号里的代号只在界面上显示，不进标签。构建 hash（`BUILD_LABEL`）是自动生成的，不用管。
