# 出站数据流盘点

这份文档列出应用里所有会离开用户设备的数据，按接收方分成三类：官方运营的后端、用户自己部署的后端、第三方服务。它是隐私政策的事实底稿，内容以代码为准，代码位置只写文件名和函数名。

新增任何后端、出站请求、代理路由，或改变某条请求带的内容、留存方式时，同步更新这份文档。

## 先交代的几件事

- **官方主代理是默认值。** 很多功能经 `proxy.friedsully.com` 转发（`utils/proxyWorker.ts`）。用户可以在「设置 → 网络代理 (Worker)」换成自己部署的地址，换了之后这些流量不再经过官方。下文说「经官方代理」都指默认配置。
- **部署形态影响路由。** `utils/staticWebDeployment.ts` 把 `friedsully.com`、测试站 `test.friedsully.com`、`github.io`、`*.workers.dev` 和 `file:` 认作静态部署。官方网页版属于这一类，语音合成与识别在这里走官方主代理；只有 Vercel 这类带 serverless 的部署才走同源 `/api/*`，登记为官方网址的 `sully-os-nu.vercel.app` 属于这一类。
- **iOS 包。** `docs/ios-package.md` 列了 iOS 包不带的功能，各功能在自己的启用判定和请求出口处用 `utils/iosPackage.ts` 的 `packageHas()` 拦截。表中「iOS 包」一列写「不带」的，在 iOS 包里不发出对应请求；从网页版导入的相关配置和凭据留在本机，不使用。
- **自定义 App 自己不发出站请求，全部由宿主代发。** 用户在应用管理里装的第三方小应用，代码只在隔离框里的 Worker 中运行，内容策略禁止它联网。没过审的 App 能引出的只有发给用户自己配置的服务的请求（下面几种）；过审的 App 另外可以让宿主发送包里登记过的网络请求，目标是 App 登记的第三方服务，见「自定义 App 的联网请求」。它调模型时，宿主用用户自己配置的对话 API（角色默认对话 API，否则全局）把请求发到用户选的模型服务，App 拿不到凭据；请求里是 App 给的提示词，以角色身份生成时再加上这个 App 已获授权范围内的角色数据（角色设定、世界书；用户资料和记忆要另有授权才带），聊天记录只有 App 自己读来放进提示词时才有。不挂 MCP 工具和联网搜索，不经官方后端。调用前会请用户确认，用户可以选这次打开期间不再询问，也可以在应用管理里关掉逐次询问；次数有上限。App 识图时，宿主用用户配置的独立识图 API 把 App 给的那张图片（只收内嵌数据，可以是用户在宿主的选图弹窗里亲手选的照片，选图时已重新编码、去掉了位置等信息）和 App 的提问发出去；App 让角色朗读时，宿主把 App 给的文字按这个角色的音色、走主应用语音合成的同一条路（`utils/ttsRouter.ts`）发给用户配置的语音服务商：按部署形态和服务商，经官方主代理、同源 `/api/*` 或直连，和主应用的语音合成一样，见「主代理」「`api/` serverless 函数」「客户端直连的服务」里语音的几行；音频由宿主播放、不交给 App，也不存。这两种同样先请用户确认（可以选这次打开期间不再询问；过审的 App 还可以选不再提醒），各有次数上限，凭据不出宿主。App 请求写入时，用户在确认框上点「让 AI 判断」，宿主用用户的全局对话 API 把这次要写入的内容发给模型：App 的名字、入口文案、写到哪（含角色名）、内容原文，HTML 卡片再加角色读到的文字和卡片里的图片地址；不带角色设定、聊天记录和用户资料，不占这个 App 的调模型次数。App 往记忆宫殿写一条记忆、用户放行后，宿主用用户配置的向量服务把这条正文向量化，开了云端向量的照常同步到用户的 Supabase，和聊天整理出的记忆走同一条路。用户给某个 App 打开「供角色使用」后，对应私聊或群聊发给模型的提示词会带上这个 App 的快捷方式清单（包里登记的名字、说明、参数名）和状态文字（过审的 App 自己写的，每段最长 200 字，内容由 App 决定，可以来自用户在它里面输入的东西或它联网取回的内容）；私聊的这两段在即时对话、定时主动消息里也发往用户自己的主动消息 Worker。它存的数据在主库里，跟着用户自己的备份走，见 [`custom-apps.md`](./custom-apps.md)。用户举报某个 App 时，宿主把举报发给官方的举报转发点，见「自定义 App 举报」。宿主为它拉审核名单和应用市场的目录、下载过审的包，见「自定义 App 审核」。
- **Apple 健康只读到内存。** iOS 包在用户连接后读取睡眠、步数、活动消耗和体能训练，在生活记录里显示，不写库、不进备份。开着「发给角色」时，用户手动打开的请求抓取和调试日志会把含摘要的整份请求存在本机，同样不进备份。用户另行同意「发给角色」后，当天的一两句摘要才随角色的提示词发往用户配置的模型服务商（按用户给角色开的生活记录、锻炼、睡眠开关）；「云端生成也带健康数据」开着时，摘要还随即时对话请求和角色快照存到用户自己的 Worker，关掉时云端那份重传或清除。不经官方后端。实现在 `utils/appleHealth.ts`，取舍见 [`ios-screen-time-health.md`](./ios-screen-time-health.md)。
- **年龄段只在内存里用一次。** iOS 包在部分地区（目前只有澳大利亚）启动时向系统请求用户的年龄段，判断是否成年后就丢弃，不写库、不进备份、日志和统计，也不发往任何后端。系统怎样取得和核实年龄由苹果处理，应用只拿到范围和确认方式的类别。实现在 `utils/ageSignal.ts`，取舍见 [`age-signal.md`](./age-signal.md)。
- **虚构剧场的剧情记忆。** 归档模型随原文收到所选记录类别，续写模型收到筛选后的当前世界状态、前情目录和相关往事，随正文返回所选类别的状态变化。目录合并、状态重建、文字筛选在本机完成。查独立向量时，本轮推进、最近场景及正文节选、可召回的相关状态提示可组成最多两段查询发给用户配置的 Embedding 服务。云端检索沿用用户配置的 Supabase。不同分支和角色按编号隔离。虚构剧场保留旧剧情的记忆输入选择，新建默认关闭。启用时，按角色附上的日常记忆和近期原文进入续写请求。开启记忆宫殿的角色沿用其检索配置，剧情推进及日常原文片段可参与查询，启用重排时查询和候选会送到已配置的重排服务。剧情档案不会自动进入普通聊天。统计不包含正文、命中内容或未读计数。
- **创作纪念。** 用户选中档案、指定角色、写好摘记并确认后，仅把预览中的带作品、分支和档案来源说明的摘记交给已配置的 Embedding 服务，存入该角色记忆宫殿。开启远端向量时沿用其同步路径。之后角色对话可能召回这些成品，不附带剧场原文、状态或剧情分区的向量。
- **统计以外没有报错上报。** 仓库里没有 Sentry 之类的报错上报，报错只写本机日志。

## 总表

| 接收方 | 归属 | 用途 | 触发 | 带了什么 | 是否留存 | iOS 包 |
|---|---|---|---|---|---|---|
| `receipts.friedsully.com` | 官方 | 11、12 月投喂名单、纪念小票和车票认领 | 翻页只送页码。查找与长按认领仅在提交表单时发送 | 账单分钟、时区与实付金额，或留言前两字搭配实付金额或完整署名。快捷认领同时提交账单分钟、时区和实付金额，另带目录版本与行号或未署名标记 | 月度索引保存在 Worker Secrets，查询不写库 | 不带 |
| `proxy.friedsully.com` | 官方 | 语音、搜索、Notion、飞书、WebDAV、微博、小红书、网易云、链接展开、作曲、点单、一键部署（主动消息后端、自定义 App 的联网代理） | 用户开启对应功能 | 用户的各类凭据、文本、录音、备份文件、Cookie | 不落库；有边缘缓存；日志不带目标地址 | 保留；微博、小红书、网易云三路不带 |
| 网易云上游（Vercel 上的 api-enhanced 实例） | 官方 | 网易云接口 | 打开音乐 App | Cookie、搜索词、手机号和验证码，都在 POST 表单正文里，请求地址只带 `timestamp` | 不落库；每个成功的请求把地址写进 Vercel 运行日志，地址里没有用户数据；上游自带缓存被请求头关掉 | 不带 |
| `beauty.friedsully.com` | 官方 | 美化投稿、凭码领取、读者 Repo | 用户点 | 作者码和密码、作品、署名、联系说明、留言、设备 id 哈希、IP 哈希 | D1 与 R2；作者删除作品后说明和封面清掉 | 不带投稿；凭码领取、读者 Repo 保留 |
| `beauty-library.friedsully.com` | 官方 | 公开装扮库 | 打开装扮库 | 不带用户数据 | 静态文件 | 保留 |
| `bifang.friedsully.com` | 官方 | 彼方漂流信、诗集 | 用户点；进彼方时自动查回信 | 本机设备 id、笔名、信件正文、IP 哈希 | D1，无期限 | 不带 |
| `noir2.cc.cd` | 旧后端，已失去控制 | 认领旧诗句 | 用户在信号坠落处的纪念馆点「认领旧诗句」时发一次，不自动重试 | 由彼方服务端代发设备 id | 旧数据原样留着 | 同上 |
| `amsg-relay.friedsully.com` | 官方 | 主动消息中转、一键部署中转；点单、小红书、网易云、搜索与笔记发往主代理的请求；自定义 App 的应用内送审；应用内问题反馈 | 用户主动开启，每类一个开关；应用内送审由作者点，问题反馈由用户打开，和开关无关；发过反馈的人启动时自动查一次新回复 | 经过的全部明文，含 API Key、后端密钥、点单 token、平台 Cookie、搜索词和笔记内容；送审时的凭证、App 标识、更新内容和新简介；问题反馈的凭证、搜索词、标题、正文、图片和可选的报错日志 | 按 Discord 账号记每日流量，90 天；送审和问题反馈的内容不存 | 保留（仅官方包）；小红书、网易云两类和应用内送审不带，问题反馈只有 App Store 构建不带 |
| `apns-relay.friedsully.com` | 官方 | iOS 包的系统通知转交 APNs | 用户在 iOS 包里开了系统推送，用户自己的 Worker 发推送时 | 设备令牌、加密后的通知（角色名与正文）、发送时间 | 不落库、不写日志；限流计数在 Cloudflare 边缘短暂保存 | 只有 iOS 包用 |
| `report.atsully.to0v0.com` | 官方（单独的 Cloudflare 账号） | 自定义 App 举报，转进维护者的 Discord 私密频道 | 用户拒绝一次写入后点「举报」，或在应用管理里点「举报」，再点发送 | App 的标识、名字、版本、来源、代码指纹；被拒写入的入口、目标、身份、触发方式；用户填的原因；应用版本。勾选了才带：被拒的内容原文、App 的安装包（`app.js` 和 `manifest.json`） | Worker 不落库、不写日志；限速计数在 Cloudflare 边缘短暂保存；举报内容留在 Discord | 保留，转发点放行 iOS 包的来源 |
| `apps.atsully.to0v0.com` | 官方（单独的 Cloudflare 账号） | 自定义 App 的审核名单、应用市场的目录、图标和宣传图、过审包的下载；作者的应用内送审（上传文件）；送审和问题反馈共用的 Discord 登录 | 打开应用管理、进安装页、打开某个自定义 App、下载过审的包之前、更新给过授权的 App 时拉名单，iOS 包装着没有指纹的 App 时显示桌面也拉一次；打开应用市场时拉目录、图标和最近更新的几张宣传图，点进详情时取那个 App 的宣传图；用户用链接或在应用市场安装时下载那一个包；作者上传文件时；用户用 Discord 登录时 | 拉名单、目录不带任何参数；取图标、下载包时地址里是那个包的指纹；送审时是作者上传的包和截图（过审后就是应用市场里的宣传图），Discord 登录时是登录编号 | 不写日志；库里是审核登记、过审的包、图标和截图、作者的几项设置、送审记录（处理过的 90 天）、待审的上传、登录记录（10 分钟过期）和登录凭证的哈希（连续 30 天没用过期），没有 App 使用者的记录 | 读取的几个保留；没有送审入口，上传不发；登录只有带问题反馈的 TestFlight 构建会发 |
| `stats.friedsully.com` | 官方 | 使用统计 | 默认开，网页版新安装和原生包先看告知弹窗 | 页面路径、事件枚举、屏幕、语言、UA、截断后的 IP | 服务器 35 天，网盘归档 12 个月 | 保留，直发 |
| 静态站托管（Cloudflare、GitHub Pages 等） | 官方 | 加载网页 | 打开网页版 | 平台的普通访问记录 | 平台侧 | 安装包从本机读页面 |
| `api/*` serverless | Vercel 类部署，含官方登记的 Vercel 站 | 语音合成与识别 | 该部署形态下用语音 | 用户 Key、文本、录音 | 函数日志里有文本长度、音色编号和上游报错片段 | 不适用 |
| 用户自己的主动消息 Worker | 用户自部署 | 主动消息、即时对话、云端生成 | 填了 Worker 地址后默认每轮 | 完整提示词、聊天、图片、模型凭据、工具凭据、推送订阅 | 用户的 D1；部分无期限 | 保留，推送走 APNs 转发点 |
| 用户自配 MCP 与其代理 | 用户自部署或第三方 | 工具调用 | 用户添加后 | 工具参数、用户的 token | 用户侧 | 保留 |
| Latch `api.latchmcp.cn` | 第三方应用的服务器 | 角色锁定手机 | 用户在「设置 › 应用锁」连接后 | 密钥、到期时刻、预设编号、留言、角色与用户空间的内部编号；网页版加入白名单时带当前域名 | 锁的状态；记录和处理结果 24 小时 | 保留 |
| 自定义 App 登记的服务 | 第三方，由 App 作者选定 | 过审的自定义 App 联网 | 过审的 App 调用联网；第一次连某个主机时用户同意，带填值的请求每次确认（可以选这次打开期间不再问） | App 填的值，可以是用户授权它读的角色资料、聊天、记忆等；用户给这个 App 填的那个服务的密钥 | 对方决定，宿主管不了 | 保留，走原生网络请求 |
| 用户自己的联网代理（`sullyos-proxy`） | 用户自部署 | 网页版上转发自定义 App 的联网请求 | 用户配好代理的地址和密钥后，自定义 App 的全部联网请求都经它 | 同上一行，另有代理密钥 | 代理不存数据；平台日志看用户自己账号的设置 | 不用，没有入口 |
| 用户填的模型、向量、Supabase、WebDAV、GitHub 地址 | 用户选择 | 对话生成、记忆、备份 | 用户配置后；iOS 包里第一次向某个域名发送对话、向量化、重排或决策模型请求之前经用户同意（按域名记一次，可撤回，见 [`in-use-notices.md`](./in-use-notices.md#发送前同意)）；自定义 App 调模型、识图时经用户确认；用户在写入确认上点「让 AI 判断」时；自定义 App 往记忆宫殿写入、用户放行后 | 聊天全文、记忆、备份文件、Key；自定义 App 的提示词和已授权的角色数据；用户打开「供角色使用」后，聊天请求里的快捷方式清单和 App 写的状态文字；自定义 App 要写入的内容；自定义 App 交来识图的图片和提问；自定义 App 写进记忆宫殿的正文（发给向量服务，开了云端向量时连向量一起传到 Supabase） | 服务商侧 | 保留 |
| 决策模型（默认 `generativelanguage.googleapis.com` 或 `openrouter.ai`，地址可改） | 第三方，用户配置 | 自习室填空题批改时复核同义答案；开着智能语境时判断每条私聊消息的语境，群聊里每位成员召回记忆前各判断一次；日常记忆整理时判断记忆之间的关联 | 用户配了决策模型，且对应用途开关开着（三项默认开，可在决策模型设置里逐项关掉）；交卷时有没精确对上的填空题（自习室填空题）／开着智能语境发私聊消息或群聊成员回复前（聊天智能语境）／自动整理出新记忆（记忆关联） | 题目的题干、标准答案和用户答案；或最近几轮对话（当前用户轮和之前 6 条，用「用户 / 角色」标注，不带名字；群聊里其他成员标「群成员 名字」）；或新旧记忆的房间、心情和正文前 80 字；Key 在请求头 | 服务商侧；Gemini 免费额度的请求内容会被服务商用于改进产品 | 保留 |
| 语音服务商（ElevenLabs、Fish Audio、MiniMax、Replicate、火山引擎的豆包语音） | 第三方 | 合成、识别、作曲 | 用户配置后；自定义 App 让角色朗读时经用户确认 | 文本、录音、Key；自定义 App 交来朗读的文字 | 服务商侧 | 保留 |
| 语音合成型号目录 | 第三方直连 | 查询候选 | 用户点击刷新模型 | 鱼声、MiniMax 匿名 GET 官方规范。ElevenLabs 匿名 GET /v1/models，要求认证时仅向同一官方地址发送专用 Key | 不带 Cookie、来源页、音色或文本。目录只在内存中保留，服务商按自身规则处理 | 保留 |
| MiniMax 音乐 | 第三方直连，开发环境可走 Vite 代理 | 付费录制 | 用户确认录制 | 歌词、风格、音频参数、密钥和可选 Group ID，按地区发至官方音乐接口 | 不自动重发，服务商按自身规则处理 | 保留 |
| 地图（BigDataCloud、高德、Geoapify） | 第三方 | 把定位换成地名 | 用户开启真实定位后 | 设备坐标 | 服务商侧 | 保留 |
| 天气、热搜、节日数据源 | 第三方 | 实时信息 | 用户开启后 | 城市名、平台名、国家代码 | 服务商侧 | 保留 |
| `v1.apizero.cn` | 第三方 | 链接卡片的正文提取、视频解析 | 默认开，首次询问 | 用户分享的链接 | 服务商侧 | 保留 |
| 推送服务（Web Push、APNs、FCM、Bark、WxPusher、MeoW） | 第三方 | 主动消息推送 | 用户开启推送后 | 消息正文（Web Push 与 APNs 加密，其余明文） | 服务商侧 | APNs（经官方转发点），Bark 等可选；Web Push 不可用 |
| CDN、字体、图床 | 第三方 | 静态素材 | 默认 | IP、UA、Referer | 服务商侧 | 保留 |
| Cloudflare API、GitHub raw | 第三方 | 一键部署、Worker 自动更新 | 用户一键部署后 | 用户的 CF Token 与后端密钥（经官方代理或中转） | 用户的 CF 账号 | 保留 |

## 官方运营的后端

### 打赏小票查询

名单按月分页，最多 12 个展示名。核验走独立 Worker 的 POST 请求，前端在全局请求记录、网络诊断和代理转发前直接放行。11 月沿用旧索引，含金额（分）、北京收款分钟、名单位置、署名或固定小名和原始留言。12 月只保留人民币金额（分）、北京时间（分钟）、展示名及是否为小名、打赏附言和用于查找的原始留言前两字，位置由数组顺序确定。导入不保存微信昵称、订单号、转账单号、电子钱包参考号、截图或付款人资料。

两个月的快捷认领都一次提交账单付款时间（精确到分钟）、时区和实付金额（分）。长按认领限当前月指定行和版本，未署名认领限更正后仍分配小名的记录。仅在时间与金额共同匹配且结果唯一时，快捷认领才返回当笔备注，原有双线索查询保留。核验共用边缘 IP 限流，Worker 关闭运行日志，响应禁止缓存。认领仅在当前目录内存生效。车票姓名、角色、桌宠工程、寄语和图片在设备内合成，只有手动保存时进入本机下载或系统分享。详见 [打赏页](./sully-support.md)。

### 主代理 `proxy.friedsully.com`

线上 Worker 名为 `sully-n`（`docs/friend-feed-weibo.md`），代码在 `worker/index.js`。由 CI 的 `scripts/deploy-proxy-worker.mjs` 部署，部署时只替换脚本正文，面板上的环境变量、密钥、日志设置原样保留（`scripts/deploy-proxy-worker.mjs`）。所以 `worker/wrangler.proxy.toml` 写的日志关闭不代表线上状态。

整体行为：

- 不鉴权、不限速。CORS 把请求的 Origin 原样回写，没有 Origin 时给 `*`（`worker/index.js`）。
- 没有绑定 KV、D1、R2。用到的存储只有边缘缓存和 isolate 内存。
- console 输出都不打凭据、请求体和目标地址。`/webdav`、`/github`、`/cf-api`、`/fetch-webpage` 只记路由、方法、上游状态码和正文长度；其余几处记的是回退原因和上游报错的文字。
- 读三个可选环境变量作为运营方凭据兜底：`XHS_COOKIE`、`RNOTE_API_KEY`、`JINA_API_KEY`。线上配没配，代码看不出。

各路由（客户端什么时候调、带了什么、Worker 转给谁）：

| 路由 | 客户端触发 | 带了什么 | 转给 | 留存 |
|---|---|---|---|---|
| `/elevenlabs/tts`、`/fishaudio/tts` | 官方网页版用语音合成；安卓或 iOS 包用 ElevenLabs 流式合成 | 要朗读的文本、voice_id、用户 Key | ElevenLabs、Fish Audio | 无 |
| `/minimax/stt`、`/fishaudio/stt`、`/elevenlabs/stt` | 私聊、通话和同行选付费识别 | 录音、用户 Key、鱼声和 ElevenLabs 的声音事件选项 | 对应服务商 | 无 |
| `/doubao/asr`（WebSocket，由单独的 Worker `sully-n-doubao-asr` 接管） | 私聊、通话和同行选豆包识别 | 连续录音；用户的豆包语音 Key 在首帧里，不进地址 | 火山引擎 `openspeech.bytedance.com` | 无；单次最长 30 分钟 |
| `/replicate/*` | 作曲 App 里用户点生成 | 歌词、风格、用户的 Replicate token | Replicate | 无 |
| `/search`、`/news` | 开启联网搜索或新闻后 | 搜索词、用户的 Brave Key | Brave Search | 无 |
| `/notion/*` | 开启 Notion 后 | 用户的 Notion token、数据库 id、日记和笔记内容 | Notion | 无 |
| `/feishu/*` | 开启飞书后 | 请求体里有用户的 app_id 和 app_secret，加上表格记录 | 飞书开放平台 | 无 |
| `/mcp/mcd`、`/mcp/luckin` | 开启麦当劳、瑞幸点单后 | 用户的 MCP token、点单请求；瑞幸查门店和下单带所选位置的经纬度，用户选「使用我的定位」时是设备坐标 | 两家品牌的官方 MCP 服务器 | 无 |
| `/netease/*` | 用户在音乐 App 搜歌、播放、登录 | 请求头里的网易云登录 Cookie、搜索词、歌曲 id；验证码登录时的手机号和验证码 | 网易云上游，见下一节 | 边缘缓存，见下 |
| `/weibo`、`/weibo-image` | 用户扫码绑定微博后 | 每次请求的 body 里带整个微博 Cookie 和 UID | 微博，只读 | 无 |
| `/api/*` | 开启小红书后（默认地址就是这里），含设置中手动测试笔记和私聊手动补卡 | 请求头里的小红书 Cookie、笔记编号和分享参数、搜索词、评论、发帖内容和图片地址 | 小红书各接口；评论不全时把笔记 id 发给 rnote.dev，测试笔记不取评论 | 评论边缘缓存 300 秒 |
| `/expand-url`、`/fetch-webpage` | 聊天里发出带链接的消息（默认开，首次询问） | 用户分享的链接 | 链接本身；`/fetch-webpage` 先把完整链接发给 `r.jina.ai` | 无 |
| `/webdav` | 网页版做 WebDAV 云备份或恢复 | 整份备份文件、WebDAV 用户名和密码 | 用户的 WebDAV 服务器 | 无 |
| `/github` | 用户在风险提示后开启 GitHub 备份代理 | GitHub token、备份文件 | GitHub API | 无 |
| `/cf-api` | 一键部署主动消息后端（没开中转或中转失败时） | 用户的 Cloudflare API Token；上传的 Worker 里带新生成的主密钥、VAPID 私钥、服务端令牌 | Cloudflare API | 无 |
| `/cf-api` | 网页版一键部署自定义 App 的联网代理（不走大陆中转） | 用户的 Cloudflare API Token；上传的脚本里带新生成的代理密钥 | Cloudflare API | 无 |
| `/amsg-bundle` | 一键部署 | 不带用户数据 | GitHub raw | 120 秒缓存 |

私聊、电话和同行沿用现有录音转写路径。豆包流式经 /doubao/asr 请求分句情绪，鱼声和 ElevenLabs 可返回声音事件。客户端将已知线索转为估计提示，随当前轮发给用户选择的对话模型，适用该请求原有的调试与调用记录规则。提示不写入聊天消息、备份或使用统计。没有新增音频接收方。

代码位置：路由都在 `worker/index.js` 的 `fetch`，按路径名搜即可。客户端调用处在 `utils/elevenLabsTts.ts`、`utils/elevenLabsStream.ts`、`utils/fishAudioTts.ts`、`utils/speechToText.ts`、`utils/companion/doubaoListening.ts`、`utils/aceStepApi.ts`、`utils/realtimeFetchCore.ts`、`utils/mcdMcpClient.ts`、`utils/luckinMcpClient.ts`、`context/MusicContext.tsx`、`utils/friendFeedWeibo.ts`、`utils/realtimeContext.ts`、`utils/xhsMcpClient.ts`、`apps/Chat.tsx`、`utils/webpageExtractor.ts`、`utils/webdavClient.ts`、`utils/githubClient.ts`、`utils/cfProvision.ts`。

几个细节：

- 网易云边缘缓存（`worker/index.js`）：缓存键去掉了 Cookie，播放直链与歌单曲目按 Cookie 的哈希前 16 位分桶，其余接口不分用户，共用一个桶。歌词存 30 天，播放直链 180 秒，搜索与歌单曲目 600 秒。登录、验证码、用户信息不缓存。
- 网页版的 WebDAV 备份所有请求都经 `/webdav`（`utils/webdavClient.ts`）；原生包的读写直连，只有列目录和建目录经代理。个人云备份固定带上主动消息的后端连接，里面有主密钥和服务端令牌（`context/OSContext.tsx`）。所以网页版用 WebDAV 备份时，这些密钥连同整份备份经过官方主代理，只转发，不落盘。
- 用户自己的主动消息 Worker 在后台调搜索、Notion、飞书、小红书工具时，用的也是这个代理，带着对应凭据（`worker/amsg/src/index.ts`）。
- 删除：Worker 不持久化用户数据，没有删除接口；边缘缓存等到期自动失效。

### 网易云上游

主代理把网易云请求以 POST 表单转给写死的 Vercel 实例 `api-enhanced-ochre-kappa.vercel.app`（`worker/index.js` 的 `NETEASE_UPSTREAMS`、`buildNeteaseUpstream`、`fetchFromAnyUpstream`）。用户的网易云 Cookie（`cookie=`）、请求体里的其他字段（含手机号、验证码和密码）和一个写死的 `realIP` 都在表单正文里，请求地址只有接口路径和一个 `timestamp`。这个实例是项目维护者在自己的 Vercel 账号上部署的，代码来自维护者 fork 的 `api-enhanced`，线上版本与 fork 一致，没有改动。

`api-enhanced` 每处理成功一个请求，就用 `console.info` 打一行 `Request Success: <解码后的请求地址>`（上游 `server.js`，日志工具 `util/logger.js` 直接写控制台）；Vercel 会把控制台输出和请求路径、查询参数记进运行日志。表单正文不在这两处，所以日志里只有类似 `/cloudsearch?timestamp=…` 的一行。上游取参时把 `req.query` 和 `req.body`（已开 `express.urlencoded`）合并，正文里的 `cookie` 字符串和查询参数里的一样转成键值对，业务行为不变。这些按线上实例的版本 4.31.0 核对过，并在本地跑同版本做过冒烟。

上游请求失败时，`api-enhanced` 会把网易云的返回（状态码、返回正文和网易云下发的 Cookie）打进日志，这是网易云的响应，不是用户发出的凭据。

`api-enhanced` 自带 apicache，对 POST 也缓存 2 分钟，缓存键是主机名、请求地址和 Cookie 请求头，不含正文。凭据挪进正文后，地址相同的两个请求会被当成同一个；Worker 转发时带 `x-apicache-bypass: 1`，让上游完全跳过这层缓存，不会出现一个用户拿到另一个用户的登录结果、歌单或播放直链。Worker 自己的边缘缓存另外按账号分桶。

### 美化分享 `beauty.friedsully.com`

代码在 `worker/beauty-share`，部署在官方 Cloudflare 账号，自定义域名写在 `worker/beauty-share/wrangler.jsonc`。日志关闭，源码里没有 console 输出。客户端默认地址在 `utils/beautyShareConfig.ts`，只在用户主动操作（注册、登录、投稿、领码、写 Repo）时请求。

收到并存下的内容（D1 `sullyos-beauty-share`，R2 两个桶）：

| 表或位置 | 内容 |
|---|---|
| `authors` | 作者码、角色、密码哈希（PBKDF2 加服务端 pepper，`worker/beauty-share/src/auth.ts`）、创建时间 |
| `sessions` | 会话 token 的 SHA-256；作者会话 30 天，管理员 8 小时（`auth.ts`） |
| `submissions` | 作者码、类型、分享码、版本指针、删除时间、是否隐藏 |
| `revisions` | 作品元数据（名字、署名、联系说明最多 160 字、发放平台、许可、作者留言最多 2000 字，`utils/beautyShareContract.ts`）、文件位置、大小、哈希、审核意见、封面图 |
| `beauty_repos` | 读者写给作者的 Repo：读者署名（60 字）、反馈正文（1200 字）、状态、时间；幂等键是 `sha256(pepper:设备id:请求id)`（`index.ts`），不存原始设备 id |
| `limits` | 限流键，含 `sha256(pepper:IP)`（`index.ts`）和设备 id 的哈希 |
| R2 私有桶 | 作品包 `packages/<workId>/<revision>.json`（`index.ts`） |
| R2 公开桶 | `catalog.json`（每次重新验证，不缓存）与已公开作品的文件和封面（CDN 缓存 600 秒），`worker/beauty-share/src/catalog.ts` |

设备 id 是客户端 localStorage `sully-beauty-repo-device` 里的随机 UUID（`utils/beautyUsage.ts`）。

清理：每天一次的定时任务（`wrangler.jsonc`，`index.ts`）删除已删作品和被替换版本的 R2 文件，以及过期会话和限流记录。作者删除的作品，`revisions` 里的作品元数据、封面和审核意见清空，`beauty_repos` 里附的作品元数据只留作品名，包括以前删除的；两张表和 `submissions` 的行本身不删；作者账号没有删除接口。

用户能做的删除：

- 作者删除作品：`DELETE /api/submissions/:id`（`index.ts`）。立即撤销访问、清空作品元数据和封面并重建公开目录，公开桶里的旧文件随之删除（`catalog.ts`）；CDN 上可能还有最多 600 秒缓存。
- 作者取消公开：`POST /api/submissions/:id/hide-catalog`（`index.ts`）。
- 读者写的 Repo，读者和作者都删不了；管理员只能改它的状态（`index.ts`）。

公开装扮库 `beauty-library.friedsully.com` 是同一个 Worker 生成的静态快照，客户端读取时 `credentials: 'omit'`（`utils/beautyCatalogClient.ts`），不带用户数据。

### 彼方公共后端 `bifang.friedsully.com`

代码在 `worker/bifang`，复用 `worker/post-office` 的逻辑，部署在官方账号（`worker/bifang/wrangler.toml`）。日志关闭，原因写在同一文件的注释里：公开读取接口在 URL 参数里带匿名身份码。客户端默认地址在 `utils/vrWorld/bifangConfig.ts`，旧地址 `noir2.cc.cd/po` 会自动迁过来。

请求带的标识符：

- 设备 id：客户端 localStorage `vr_po_device` 里的随机 UUID（`utils/vrWorld/postOffice.ts`），出现在 GET 请求的 URL 参数里（`worker/post-office/src/index.ts`）。
- IP 只用来限流，存的是 `sha256(盐:IP)` 的前 32 位（`hashIp`），写进 `po_ratelimit` 和 `po_votes`；认领旧诗句的限流存完整的 64 位哈希（`recoverOwnership.ts`）。

触发：用户寄信、抽信、回信、投票时；进入彼方时，如果寄过信，会自动带设备 id 查一次回信（`apps/VRWorldApp.tsx`）。诗集写入已关闭，所有写诗接口返回 410（`index.ts`）。

D1 表（`index.ts`，`worker/bifang/schema.sql`）：`po_letters`（设备 id、笔名、正文最多 400 字）、`po_replies`（设备 id、笔名、正文）、`po_picks`、`po_devices`、`po_votes`、`po_ratelimit`、诗集相关的 `po_poems`、`po_poem_lines`（设备 id、笔名、诗句）、`po_poem_writers`，以及认领用的 `po_archive_recovery`、`po_archive_manifest`。

保留：没有过期时间，也没有定时清理。信件只在点踩数达到阈值、管理员删除或作者自己删除时消失。

用户能做的删除：作者可以删自己寄出的信，连同信上的回复、抽取记录、投票一起删（`POST /release`，`index.ts`）。自己写的回信、投的票、写的诗句，用户自己删不了；删诗只有管理员能做。

认领旧诗句：用户在信号坠落处的纪念馆点「认领旧诗句」时才发一次（`utils/vrWorld/signalRecovery.ts`），没点过不发，也不自动重试。`/poem/recover-ownership`（`worker/bifang/src/recoverOwnership.ts`）由彼方服务端拿着用户提交的设备 id 去请求旧后端 `noir2.cc.cd/po/poem/feed?device=…&mine=1`。按 `docs/bifang-migration.md`，旧后端的原账号已失去访问权限，上面的旧信件和带设备 id 的旧诗句原样留着，无法删除。

### 主动消息中转 `amsg-relay.friedsully.com`

运营方自费的 VPS（`docs/amsg2-relay.md`），服务端代码 `infra/amsg-relay/relay.py`，配置 `infra/amsg-relay/Caddyfile`。客户端写死在 `utils/amsgRelay.ts`。

触发：三个条件同时满足才走中转：官方渠道、用户打开开关、令牌格式合法（`utils/amsgRelay.ts`）。令牌由 Discord 机器人发放（`relay.py`）。第一次打开前有倒数 5 秒的确认窗，写明中转看得到经过的全部内容（`components/settings/RelaySettings.tsx` 的 `RelayConsentDialog`）；以前只为主动消息开过中转的人，打开其他功能前也要先确认。自定义 App 的应用内送审（`/_apps/*`）和应用内问题反馈（`/_community/*`）不看开关，见下面两条。服务端按 Origin 只放行官方来源（`relay.py`）。

经过的流量：

- 浏览器发给用户主动消息 Worker 的全部请求，按路径白名单放行（`relay.py`），包括取解密钥匙的 `/get-user-key`、角色快照、模型凭据、即时对话、推送订阅。
- 一键部署：`/_cf-api` 转到 Cloudflare API（`relay.py`），请求头里有用户的 CF Token，上传的 Worker 里有主密钥、VAPID 私钥、服务端令牌；`/_deploy/<文件>` 转到 GitHub raw，代码包在内存缓存 2 分钟。
- 其他联网功能：`/_proxy/<路径>` 转到官方主代理 `proxy.friedsully.com`，四类各有开关、默认关（`utils/proxyRelay.ts`、`relay.py` 的 `PROXY_PATH_ALLOWLIST`）：点单 `/mcp/mcd`、`/mcp/luckin`，小红书 `/api/*`，网易云 `/netease/*`，搜索与笔记 `/search`、`/news`、`/expand-url`、`/fetch-webpage`、`/notion/*`、`/feishu/*`。带的内容和直接发给主代理时一样（见「主代理」的路由表），之后仍由主代理转给各服务商。中转走不通时客户端改回直连主代理。
- 应用内送审：`/_apps/<接口>`，由中转自己处理，不转给用户的后端。地址里是中转令牌或登录凭证，请求体里是 App 标识、上传凭单编号、更新内容、新简介或开关状态，不含包和截图（合计不超过 4 MB 的，机器人之后从审核 Worker 取来传给 Discord，在内存里经过这台服务器）。中转向 Discord 核对账号还在不在社区里、有没有被禁言，通过的结果在内存里记 10 分钟，再带管理令牌调审核 Worker。不存审核数据，不记访问日志，出错时只记接口名、状态码和错误类型；字节不计入下面两张流量表。见「自定义 App 审核」。
- 应用内问题反馈：`/_community/<接口>`，由中转自己处理，向 Discord 读写官方社区的反馈论坛。见下面「应用内问题反馈」。
- 推送不经过中转。

能看到什么：Caddy 在中转机上解开 TLS 再交给本机服务（`infra/amsg-relay/Caddyfile`），所以中转在内存里能拿到明文的路径、请求头（含服务端令牌、用户 id、UA）和请求体、响应体。主动消息的加密钥匙由 Worker 下发（见「用户自己部署的后端」一节），经过中转的 `/get-user-key` 响应里就有这把钥匙。令牌能对应到 Discord 账号。Caddy 和中转服务都去掉了 IP 相关的头（`Caddyfile`、`relay.py`），UA、Origin、Referer、Accept-Language 原样转给用户的 Worker（`relay.py`）。

日志：Caddy 运行时日志丢弃，站点没有访问日志（`Caddyfile`）；aiohttp 访问日志关闭（`relay.py`）；服务自身只记启动、网关状态和错误类型名，进 systemd journal。

落盘：SQLite `/var/lib/amsg-relay/relay.db`（`relay.py`）。

| 表 | 内容 | 保留 |
|---|---|---|
| `tokens` | Discord 用户 id、令牌的 SHA-256、领取日、最后使用日、最后核对日 | 30 天不用即删 |
| `usage` | Discord 用户 id、日期、上下行字节数、请求次数 | 90 天 |
| `proxy_usage` | 同 `usage`，记其他联网功能的合计，不分是哪个功能 | 90 天 |
| `banned` | Discord 用户 id | 无期限 |
| `stable_api` | 正式版的自定义 App 接口版本号，不含用户数据 | 覆盖更新 |

不存路径、Worker 域名、IP 和具体时刻。清理每小时跑一次（`relay.py`），每天用 Discord 接口复查成员身份。

删除：用户在 Discord 里重新领令牌，旧令牌立即作废；流量记录用户删不了，90 天后自动删除。

过渡站点：统计服务器的 `infra/Caddyfile` 还留着一段转发，DNS 缓存未过期、仍连到旧机器的客户端会在统计服务器上解开 TLS，再转给中转机。这段同样去掉了 IP 头，不写日志。

统计服务器的每日隐私自检（`infra/assert-privacy.sh`）和审计 CI 不连中转机，中转机的配置也不在配置指纹清单里（`infra/README.md`）。

iOS 包：保留，只有官方包能用。`utils/deploymentSource.ts` 按包名 `com.friedsully.os` 加签名的团队编号识别官方 iOS 包，其他团队签的包客户端不走中转。中转服务端的来源白名单（`relay.py` 的 `ALLOWED_ORIGINS`）里有 iOS 安装包的来源 `capacitor://localhost`，重签的包来源相同，服务端分不出来；应用内送审的接口不放行这个来源（退出登录除外），问题反馈放行。隐私清单申报「用户 ID」（关联身份，用途为 App 功能），见 `docs/ios-package.md`「官方包识别」。

#### 应用内问题反馈

「使用帮助 → 问题反馈」，客户端 `utils/community/`，服务端 `infra/amsg-relay/community.py`，设计见 [`community-feedback.md`](./community-feedback.md)。只对官方网址、官方安卓包和官方 iOS 包的 TestFlight 构建开放。

- **身份**：地址里是中转令牌或登录凭证。中转令牌在中转本机核对；登录凭证由中转交给审核 Worker 查是谁的。中转再用机器人向 Discord 查这个人的社区成员信息（昵称、头像、身份组、有没有被禁言），在内存里留 10 分钟。
- **浏览**：打开列表、搜索、看帖子、加载图片和头像时，请求里是搜索词、标签或帖子、消息、附件的编号。搜索词由中转以机器人的身份发给 Discord。填新反馈的标题时，停下约 0.7 秒就把标题发给中转找相似的帖子，还没点发布也会发，这一步不发给 Discord。
- **发布、回复、修改**：用户点了才发。带了什么：
  - 标题、正文，最多 4 张图片（发之前在本机去掉拍摄地点等附带信息）。
  - 应用采集、写进正文的环境信息：应用版本和构建、系统与机型、浏览器版本、窗口尺寸、运行方式，每个反馈和「我也有相同问题」都带，普通回复不带，发布前列出全部内容；当前对话模型的名称，默认附带，用户可以关掉。
  - 报错日志，默认不带。打开后先显示全文再发，内容和「查看报错」里的「复制记录」相同：报错文字、脱敏后的请求信息、构建、当前网址的来源、联网和前后台状态、完整的 User-Agent。
  - 中转再加上：本人的社区昵称和头像地址，以及消息末行的 Discord 用户编号。
- **违禁词**：中转在发往 Discord 之前按一份写在代码里的词表检查标题和正文，有就拒绝。不调用别的服务，不记录命中了什么。
- **举报**：应用不发请求，只打开 Discord 里的那条消息，或用邮件应用写一封带消息链接的邮件。
- **去处**：中转用论坛的 webhook 发到 Discord（第三方），由 Discord 保存，能看到这个论坛的社区成员都能看。社区维护者运行的自动初审机器人会读取论坛的帖子、文字和图片，交给 AI 模型（Claude）判断，从应用发的和在 Discord 里直接发的一样。
- **启动检查** `POST check`：只对本机有已读记录的人（从应用发过反馈，或打开过「我的反馈」并且有帖子）。启动后自动发一次，两次至少隔 30 分钟，带自己各个帖子的编号和看到的最后一条消息编号。
- **中转留什么**：不落盘，不记访问日志，也不计入下面的流量表。内存里短暂缓存帖子内容和搜索结果（10 秒到 1 分钟）、论坛的帖子标题列表、提交的结果（15 分钟，用来认出重复提交）、当天每个账号的新帖数和图片流量，重启就没了。图片边收边转。出错时只记接口名、状态码、错误类型和代码位置，不记账号、帖子编号和内容。
- **本机留什么**：登录凭证、已读记录（帖子编号、消息编号、条数、上次检查时间）、看过反馈规则的标记，都不进备份。屏蔽名单（对方的 Discord 编号和屏蔽时的昵称）也只在本机，不发给中转，随备份走。填到一半的内容只在内存里。图片和头像由浏览器缓存一天。
- **删除**：自己从应用发的回复可以在应用里删，Discord 里同时删掉。首楼可以改文字，要删除首楼或附件，联系社区管理员在 Discord 里处理。

iOS 包：TestFlight 构建保留；App Store 构建不带，没有入口，也不做启动检查。两种构建的来源相同，服务端分不出来。

### iOS 通知转发 `apns-relay.friedsully.com`

开发者账号下的 Cloudflare Worker，代码 `worker/apns-relay/`，设计见 [`ios-native-push.md`](./ios-native-push.md)。APNs 的推送签名密钥绑定开发者账号，不能下发到各用户的 Worker，所以 iOS 包的通知由用户自己的 Worker 发到这里，再由它交给 APNs。

- 收到的是标准 Web Push 投递：地址里是设备令牌，请求体是 RFC 8291 加密的密文（`worker/apns-relay/src/index.ts` 的 `handleRequest`）。转发点不解密，原样转成 base64 交给 APNs。
- 密文里只有角色名、截短的正文、角色 id 和是否静音（`utils/amsgApnsPush.ts` 的 `buildApnsAlertContent`），不带头像、任务 id、思考和情绪等附加信息。解密私钥只在手机钥匙串里。通知上的角色头像由主 App 存在手机本地的共享文件夹里，扩展在本机读取，不联网。
- 不写数据库，`wrangler.toml` 显式关闭 Workers Logs（请求地址里就是设备令牌）。每个设备令牌每分钟最多 30 条，计数由 Cloudflare 的限流绑定在边缘保存。
- 返回给用户 Worker 的报错只有苹果的原因代码，不带令牌。

### 自定义 App 举报 `report.atsully.to0v0.com`

部署在单独的 Cloudflare 账号上，用自定义域名 `report.atsully.to0v0.com`（`*.workers.dev` 在大陆网络下连不上；`report.yukine.cc` 指向同一个 Worker，供旧版使用，最后一个写着旧地址的 TestFlight 包过期后可以撤掉），不在 `friedsully.com` 那个账号里。代码 `worker/app-report/`，客户端 `utils/customApps/report.ts`。它只做一件事：收举报、限速、转给维护者 Discord 私密频道的 webhook。

- 触发：用户在自定义 App 的写入确认上点了拒绝，顶部出「已拒绝 · 举报」的胶囊，点「举报」打开举报面板；或在应用管理里这个 App 的详情页点「举报」。面板列出会发出去的内容，用户点「发送」才发。
- 带了什么：App 的标识、名字、版本、来源（文件导入或已审核）、代码的 SHA-256 指纹；从拒绝进来时，再带被拒写入的入口 id 与文案、目标、以谁的名义、触发方式；用户填的原因（选填，最多 500 字）；应用版本与构建标签。不带用户名、角色名、设备信息。
- 附件只在用户勾选时带：
  - 被拒的内容原文（默认不勾，只有从拒绝进来时才有这一项），超过 10 MiB 时不能勾选。
  - App 的安装包，即代码 `app.js` 和 `manifest.json` 两个文件（文件导入的 App 默认勾上）。`manifest.json` 里有它登记的全部写入入口和卡片图片地址。代码超过 10 MiB 时不带代码，只发指纹，`manifest.json` 照样带。
- 请求来源只认官方网页版（`friedsully.com`、GitHub Pages、Vercel）、安卓包（`https://localhost`）、iOS 包（`capacitor://localhost`）和官方测试站点（Netlify 上的站点及其分支、预览部署），按来源 IP 每分钟限 3 次；IP 只用于限速计数，不进转发内容。`wrangler.toml` 显式关闭 Workers Logs，Worker 不写库。
- 转发：举报经 Discord 的 webhook 进入 Discord（第三方），留在维护者的私密频道里，由 Discord 保存。所有提及都不解析，用户填的文字按字面显示。
- 发不出去时，面板给出可复制的举报文字和联系邮箱，由用户自己决定要不要发邮件。文字里是上面的元数据和原因，勾了被拒的内容就带上原文；安装包带不进文字，只有指纹。

iOS 包：保留。重新签名的包来源相同，转发点分不出来，靠限速兜底。

### 自定义 App 审核 `apps.atsully.to0v0.com`

和举报转发点在同一个 Cloudflare 账号上，另开的一个 Worker，代码 `worker/app-review/`，客户端 `utils/customApps/review.ts`、`reviewList.ts`。它存审核登记、过审的包和包里的图标、截图，以及作者在应用里上传的待审文件。对外公开的有五个读取接口，和作者在应用里登录、上传文件用的几个接口；登记、通过、撤销这些只能由审核机器人带管理令牌调用。设计见 [`custom-apps.md`](./custom-apps.md) 的「审核」。

使用者这一侧：

- **拉名单** `GET /list`：打开应用管理、进安装页、打开某个自定义 App、用链接或在应用市场下载之前、更新给过授权的 App 时各拉一次；iOS 包装着没有指纹的自定义 App 时，显示桌面也拉一次。请求不带参数、凭据和来源页地址。返回全部过审的指纹、已撤销的指纹和撤销原因，以及每个指纹的归属编号（同一个 App、同一位作者的各版相同，用来判断更新能不能沿用授权，和 Discord ID、目录里的作者编号都没有关系），App 在本机比对，所以服务器看不出谁装了、开了哪个 App。名单存一份在本机当备用，不进备份。
- **拉目录** `GET /catalog`：打开应用市场时拉一次。请求不带参数、凭据和来源页地址。返回作者同意展示的过审 App：指纹、App 标识、名字、版本、作者署名、简介、包的大小、通过时间、宣传图的哈希、这一版的更新内容、申请的权限和其中必需的几项、敏感内容标签（带标签的单列在 `restrictedApps`）、作者编号（随机数，同一位作者的 App 相同，用来列出同一作者的其他 App，和 Discord ID 没有计算关系）；旧版本的更新内容和权限可能为空。目录存一份在本机当备用，不进备份。
- **取图标** `GET /icons/<指纹>`：应用市场列出的每个 App 各取一张，经 `<img>` 加载，不带来源页地址。服务器由此知道某个 IP 打开过应用市场、看到了哪些 App 的图标，看不出装了什么。
- **取宣传图** `GET /screenshots/<哈希>`：应用市场首页给最近更新的几个 App 各取第一张；点进某个 App 的详情时取它的全部宣传图（最多 4 张）；看大图时保存会再读一次这张图。都不带来源页地址。服务器由此知道某个 IP 打开过应用市场、点开过哪个 App 的详情。
- **下载过审的包** `GET /packages/<指纹>.zip`：只在用户用链接安装、或在应用市场点获取、更新时发。地址里带着这个包的指纹，服务器由此知道某个 IP 下载了哪个包；这是下载本身免不了的。
- Worker 关闭了 Workers Logs，不记访问记录，没有按使用者落库的东西。

作者和审核人这一侧（审核在官方 Discord 社区里，经审核机器人；作者送审可以在社区里，也可以在应用里，见下面「在应用里送审」；机器人由主动消息中转那台服务器运行，见 [`amsg2-relay.md`](./amsg2-relay.md) 的「自定义 App 审核」）：

- 作者用 `/应用送审` 交一个包，可附最多 4 张截图；之后可以用 `/应用截图` 单独换截图。机器人把附件地址发给审核 Worker，由它下载、验包验图。送审的包重新打成只含 manifest、代码和图标的规范包，和截图一起存在审核 Worker（同下面「上传」），机器人再把它们传到只有审核人能看的私密频道；单独换的截图不存，由机器人直接转到频道。送审时可以写一段更新内容（最多 500 字），写进审核消息，通过后显示在公开的目录里，作者发布到论坛时也接在帖子后面。审核 Worker 记一张送审表，中转不存：送审编号、审核消息 ID、作者的 Discord ID、送审日期、App 名字、版本、App 标识、指纹和更新内容（换截图、改简介的另记 App 标识，改简介的新简介记在更新内容那一栏）、所交内容的哈希（用来认出重复提交）、处理结果和时间、退回原因或通过时的附言；处理过的保留 90 天，没能发到审核频道的只放一天。
- 审核通过时，审核 Worker 存下这个包（R2）和一行登记（D1）：指纹、App 标识、名字、版本、作者署名、简介、更新内容、申请的权限、代码指纹、包的大小、作者和审核人的 Discord ID、通过时间，作者发布到论坛后再加帖子地址。另有一张表按作者的 Discord ID 记作者编号，不设期限。撤销时删掉存着的包，登记留着，加上撤销原因、撤销人和时间。登记不设期限：名单要一直对得上已经装出去的包。登记里的更新内容随登记留着，作者删除这个 App 时删掉。
- 通过时把包里的图标另存一份（R2），撤销时和包一起删。
- 截图在审核人点「通过」后才公开：图片按内容哈希存 R2，D1 里按「App 标识 + 作者的 Discord ID」记哪几张、什么格式、多大、什么时候换的。换下来没人再用的图删掉；按作者撤销时此人的截图一起删。
- 作者在自己 App 的论坛帖子里用 `/应用简介` 改简介时，新简介先记在审核 Worker 的送审表上，审核人点「通过」后按「App 标识 + 作者的 Discord ID」记一行简介和修改时间；这个作者再有新版本通过时删掉。
- 作者用 `/应用删除` 删除自己的 App 时，这个 App 名下的版本记成撤销（原因「作者已删除此应用」，撤销人记作者本人），截图、同意展示、改过的简介和登记里的更新内容删掉，存着的包和图标删掉，登记行留着，另记删除时间。送审记录和待审时存下的那份文件不提前删，照 90 天算。
- 作者在私聊里点「同意在应用内展示」或用 `/应用展示` 时，审核 Worker 记一行「App 标识 + 作者的 Discord ID + 同意时间」，撤回就删掉这一行。有这一行，这个作者最新过审的版本才进公开的目录。
- 作者在 `/应用管理` 里打开自动发布时，审核 Worker 记一行「App 标识 + 作者的 Discord ID」，关掉或删除 App 时删掉这一行。
- 审核结果由机器人私聊作者。撤销原因会出现在公开的名单里，装了这个版本的人打开时能看到。审核人按作者撤销时，此人名下所有过审的版本一起撤销，包、图标和截图一起删。

在应用里送审（入口在协同工作的「App 制作」预览和应用市场；只对官方网址和官方安卓包开放，客户端 `utils/customApps/submit.ts`）：

- **查开没开放**：作者打开送审页时 `GET /submit/config`，不带参数和凭据。
- **确认身份**：用本机的中转令牌，或者 Discord 登录换到的登录凭证。登录和凭证与应用内问题反馈共用。
- **Discord 登录**：`POST /login/start` 要登录编号，这一步不落库。用户在浏览器里打开 Discord 的授权页（第三方），授权范围只有 `identify`。审核 Worker 随后向 `discord.com` 发三个请求：用授权码换访问令牌，带令牌读账号信息，再把令牌作废。账号信息里只取用户 ID 和名称，访问令牌不落库、不交给应用。用户在登录页确认后，应用用 `POST /login/result` 凭编号取结果，10 分钟内重复取得到同一张凭证。
- **登录记录**（D1）：登录编号的哈希、状态、确认按钮编号的哈希、Discord 用户 ID 和名称、时间。10 分钟过期，应用取走结果时删掉里面的 ID 和名称，整行由每天的定时任务删。
- **登录凭证**：应用存在本机（`sullyos_notice_custom_app_submit_session_v1`，不进备份）；审核 Worker 只存哈希、对应的 Discord 用户 ID 和到期时间。连续 30 天没用才过期，每次送审或使用问题反馈时顺延；退出登录时删，过期的由每天的定时任务删。
- **上传**：包和截图由应用直接传给审核 Worker（`PUT /uploads/<编号>/…`），不经过中转，存在 R2，提交时包换成规范包；从 Discord 送审的包和截图由审核 Worker 自己存进来。D1 里记凭单编号、查看编号、作者的 Discord ID、种类、张数、各文件的哈希、从包里读出来的 manifest 和代码指纹，以及时间。没提交的一到两天内由每天的定时任务删掉，提交过的随送审记录保留，处理过的 90 天后和记录一起删。
- **下单和管理**：换凭单、提交、改简介、开关、发布、删除都经中转（见「主动消息中转」的「应用内送审」）。
- **送到 Discord 的**：合计不超过 4 MB 的包和截图，由机器人作为附件传到私密审核频道。超过的只在消息上放审核 Worker 的下载地址，截图由 Discord 的服务器来取。地址里是随机编号，只写进审核频道，送审记录删掉后失效。

iOS 包：TestFlight 构建保留，五个读取请求都发；没有送审入口，上传和经中转的送审请求都不发，服务端也不放行它的来源；Discord 登录由问题反馈使用，登录的几个接口放行。iOS 包只装、只运行过审的 App，安装前会现拉一次名单，见 [`ios-package.md`](./ios-package.md) 的「自定义 App 只认过审的」。App Store 构建不带自定义 App，这几个请求和举报都不发。

### 使用统计 `stats.friedsully.com`

自托管 umami，部署在官方 VPS。唯一上报出口是 `utils/analytics.ts`。

触发（求助卡片的次数除外，见下）：默认开。网页版新安装和原生包首次上报前弹一次告知弹窗，点「参与」之前一条都不发；告知弹窗上线前就在用网页版的用户不弹，照常上报（`utils/analytics.ts` 的 `resolveNoticePending`）。以下情况不发任何请求：没被识别为官方的原生安装包、构建时没配统计地址（自行部署的网页版）、本机或局域网地址、设置里关闭、浏览器开了 Do Not Track。网页版的统计地址来自构建环境变量，不在仓库里；原生包的写在 `.env.capacitor`。

带了什么：

- 网页版加载远程 `script.js`（`utils/analytics.ts`），上报页面路径（不含查询串和 `#` 后内容）、版本标签、事件名和固定枚举属性、页面性能耗时；浏览器自带的 UA、语言、屏幕、来源域名。
- 原生包直接 `POST /api/send`（`utils/analytics.ts`），带屏幕尺寸、语言、页面标题、固定主机名（`sullyos-ios` 或 `sullyos-android`）、路径、版本标签、事件，`credentials: 'omit'`。不发页面性能。
- 数据规模快照带浏览器内核的版本档位（`utils/browserEngine.ts`），只报区间，不报完整版本号；另有几条事件带构建日期，只到天。
- 事件属性只用代码里写死的枚举，不含对话、设定、输入文字、配置内容和报错原文（`docs/analytics.md`「永远不会收集」）。
- 活跃计数（`utils/analytics.ts` 的 `countActive()`）：每天第一次打开或切回前台时发一条 `活跃计数`，受使用统计的开关和其他门禁控制。请求正文只有网站编号、固定平台名、路径 `/`、事件名、`首次`（`当月` / `当日`）和一个所有设备相同的 `id`，不带会话令牌、屏幕、语言和版本号。本机存的最近计数日期不上传（见 `docs/analytics.md`「活跃计数」）。
- 求助卡片的出现次数（`utils/selfHarmNoticeCount.ts`）：只有真的读到商店地区是美国、从 App Store 正式下载的 iOS 包上报，每次出现发一个不带属性的 `显示求助卡片`。这一项不受使用统计开关和告知弹窗控制，由 `sendSelfHarmCardCount()` 单独发送，请求正文只有网站编号、固定主机名、路径 `/`、事件名和一个所有设备相同的 `id`，不带会话令牌、屏幕、语言和版本号，对不上同一设备的其他事件（见 `docs/analytics.md`「求助卡片」）。原文、判断结果的细节、退避记录和商店地区都不出设备；商店地区只用来决定报不报。

服务器侧（`infra/`）：

- Caddy 把 IP 截断成 IPv4 /24、IPv6 /48 后再交给 umami，清掉可伪造的真实 IP 头和 CDN 地理头，运行时日志与访问日志都丢弃（`infra/Caddyfile`）。
- umami 开了 `PRIVATE_MODE`、`DISABLE_TELEMETRY`、`DISABLE_UPDATES`，只读截断后的 IP 头，数据库不对外开端口（`infra/docker-compose.yml`）。
- umami 的 `session` 表存浏览器、系统、设备类型、屏幕、语言、国家（`infra/umami-schema.sql`）；数据库触发器在写入时清空地区和城市（`infra/umami-privacy-trigger.expected.txt`）。访客 id 是服务端算的哈希，盐每月轮换。
- 保留（`infra/prune.sh`）：服务器上留最近 35 天明细；更早的按月导出成压缩 CSV，归档到 Google Drive（`gdrive:umami-archive`），归档留 12 个月；长期只留月度汇总。
- `/mcp*` 是只读分析接口，Bearer token 鉴权，不对外开放数据（`infra/Caddyfile`）。

删除：统计数据不关联账号，应用里没有删除自己统计记录的入口；关掉开关后不再上报。

iOS 包：保留，原生包直发，不加载远程脚本。

### 网页托管

官方网页版是静态站点，由 Cloudflare Worker `sully-os-site` 托管静态资源（`wrangler.jsonc`，`worker/static-site-not-found.ts`），canary 是同域名下 `/canary*` 路径（`wrangler.canary.jsonc`），测试站 `test.friedsully.com` 由 Worker `sully-os-test` 托管（`wrangler.test.jsonc`），另有 GitHub Pages 部署（`.github/workflows/deploy-pages.yml`）。代码里还把 `sully-os-nu.vercel.app` 登记为官方网址（`utils/deploymentSource.ts`），它带 serverless 函数，见下一节。其余几处只提供页面文件，不处理用户数据，托管平台自身会有访问记录。网页更新检查和 canary 跳转都是同源请求，不带用户数据（`public/release-channel-gate.js`）。

iOS 和安卓安装包从本机读页面，不从这里加载。安卓包的更新检查读 GitHub Pages 上的 `sullyos-update.json`（`.env.capacitor`，`utils/androidAppUpdate.ts`），只在安卓、用户点了才发；iOS 构建里这个地址为空。

### `api/` serverless 函数

`api/elevenlabs`、`api/fishaudio`、`api/minimax` 只在 Vercel 类部署上生效；官方网页版属于静态部署，不走这里（`utils/staticWebDeployment.ts`）。函数只转发，不持久化。配了环境变量时会用运营方的 Key 兜底（`api/elevenlabs/tts.ts`、`api/fishaudio/tts.ts`、`api/minimax/t2a.ts`）。会进函数日志的内容：MiniMax 合成打待合成文本的长度、voice_id，返回不是 JSON 时再打上游返回的前 120 字（`api/minimax/t2a.ts`）；Fish Audio 打 reference_id 和文本长度，合成失败时再打上游返回的前 200 字（`api/fishaudio/tts.ts`）；捏声音的 `api/minimax/bake-voice.ts` 打 file_id、voice_id 和报错文字。

## 用户自己部署的后端

### 主动消息 2.0 Worker

每个用户部署在自己的 Cloudflare 账号里，脚本名 `sullyos-amsg`，带 D1 和 Durable Object（`worker/amsg/wrangler.toml`，一键部署见 `utils/cfProvision.ts`）。服务端逻辑主要在上游包 `@rei-standard/amsg-server` 和 `worker/amsg/src/`。

触发：

- 没填 Worker 地址时一个请求都不发。填了地址、总开关没被关掉，即视为开启（`utils/amsgGlobalGate.ts`）。
- 即时对话：连接验证成功过就默认开（`utils/activeMsgStore.ts`）。除非某个角色被显式关掉（`utils/amsgInstantChat.ts`），每次发消息都 POST `/instant-chat`（`hooks/useChatAI.ts`），包括从没打开过主动消息面板的角色。
- 定时主动消息：角色开启主动消息并有待发任务时上传角色快照（`utils/amsgStateSync.ts`）。
- 云端生成（日程、人格模拟、梦境、见面、哔哔、哔哔接话、查手机）：各有开关，默认开（`utils/cloudGen/settings.ts` 的 `resolveCloudGenFeatureSwitches`）。见面只有会话里的对话和重掷回复走这条，感知开场在本机生成。查手机只有刷新各 App 数据和扫描通讯录走这条。哔哔里带私聊上下文的请求可能含 Apple 健康摘要，用户没开「云端生成也带健康数据」时留在本机。
- 记忆提取：由「云端生成 → 记忆整理」开关管，默认开；2.0 开着且角色开了记忆宫殿时，日常自动触发的交给 Worker，积压较多、要分成几份请求时先交最前面一份，其余由之后的触发接着交（`utils/memoryPalace/pipeline.ts` 的 `extractAndStoreMemories`）；手动整理在本机直接发给模型服务商。
- 事件压缩、认知消化、门牌整理：同样由「记忆整理」开关管，日常自动触发的交给 Worker（`utils/memoryPalace/compressionCloud.ts`、`digestionCloud.ts`、`roomPlateCloud.ts`），手动触发的在本机直接发；手动消化只有审视那一次留在本机，尾声的门牌整理仍交给 Worker。门牌整理的提示词在本机拼好，和其他云端生成一样整份上传、跑完即删。
- 云端生成重新发起之前，上一份还没有结论的，先向 Worker 查一次任务状态、必要时拉一次收件箱（`utils/cloudGen/registry.ts` 的 `askCloudGenSlot`），只带任务编号，不带内容。
- 启动时自动补传快照和凭据、补收消息、检查 Worker 更新（`context/OSContext.tsx`、`utils/activeMsgRuntime.ts`）。

上传的内容：

| 内容 | 说明 | 位置 |
|---|---|---|
| 角色快照 | 完整系统提示词：角色设定、世界书、用户资料（名字、简介）、群聊背景、生活记录摘要（经期、用药、记账、运动，允许角色感知药盒时含打包时的下次计划日和已启用的顺延规则）、Apple 健康摘要（iOS 包，两个发送开关都开着才有）、Notion 和飞书日记标题、记忆召回、最近对话转写、作息、歌单、角色与设备时区；对这个角色打开了「供角色使用」的自定义 App 的快捷方式清单和状态文字 | `utils/activeMsgClient.ts` 的 `buildFirePack`，`utils/lifeRecords.ts` 的 `buildMedSummary`，`utils/customApps/shortcuts.ts` 的 `loadCustomAppChatPrompt` |
| 即时对话 | 本轮发给模型的完整消息（同样含上一行的自定义 App 两段），图片还原成 base64；Worker 认图片外置时，图片按内容哈希单独上传（大图切成 2 MiB 一段）、只传云端还没有的，消息里换成令牌（带图总量超过 16 MiB 时从最老的开始降成文字）；Worker 太旧时图片内联（超过 2 MiB 时降级）；角色名、公网头像地址 | `utils/activeMsgClient.ts` 的 `sendInstantChat`、`packInstantChatMessages`，`utils/amsgChatBlobs.ts` |
| 云端生成 | 本机这次会发给模型的完整请求，原样。请求里的图片（见面，和哔哔里用户自己带图的动态）与即时对话同样按内容哈希单独上传、只传云端还没有的，任务里只带引用；带图总量超过 16 MiB、外置图片后的文字超过 2 MiB、或图片没能备齐时，这次在本机生成，任务不上传，已经传上去的图片按保留期清理。见面：角色设定、世界书、用户资料、地名文字（角色被授权看位置时）、记忆召回、最近对话（含其中的图片）等与本机相同的完整对话请求；重掷时另带被换掉的那条回复。哔哔：公开动态和评论，按轮次另带抽中角色的完整对话上下文，或只带角色设定和世界书。查手机：角色设定、世界书、用户资料、记忆召回、最近对话、其他角色的名字和设定开头、已有联系人的称呼与备注。记忆提取：角色名字、设定和世界观，用户名字和设定，待提取的对话原文，相关旧记忆和便利贴的开头片段。事件压缩：角色和用户的名字，盒名，盒内近期记忆原文和旧总结；正文太长再精简时是第一次的总结全文。认知消化：角色名字和设定开头、用户名字，送审的困惑、期盼、知识、用户信息、自我认知和近期经历原文。另带角色名、完成通知的文案和这次用的模型凭据。只发到用户自己的 Worker，再由它发给用户配置的模型服务商，不经官方后端；开了大陆连接优化时经中转 | `utils/cloudGen/submit.ts`，`utils/activeMsgClient.ts` 的 `packCloudGenMessages`、`ensureChatBlobs`，`apps/DateApp.tsx` 的 `replyFromCloud`，`utils/memoryPalace/extraction.ts` 的 `buildExtractionRequest` |
| 用药和饮水提醒 | 用户打开提醒后上传：药名、剂量、频率、起止日、最近的打卡日期、当天饮水量与目标、通知文案（不含计划备注）；选角色提醒时，这些内容会进入发给模型的指令 | `utils/lifeReminders.ts`，`utils/lifeReminderCore.ts` |
| 定位 | 即时对话和见面的云端生成里带地名文字，前提是该角色被授权看位置；不带坐标。定时任务固定写「位置未知」 | `utils/chatRequestPayload.ts`，`utils/datePrompts.ts`，`utils/userLocation.ts` 的 `getUserLocationContext` |
| 模型凭据 | 每个角色的 API 地址、Key、模型名；即时对话每轮都带 | `utils/amsgLlmCredentials.ts` |
| 工具配置 | 天气城市和 Key、热搜 Key、Notion Key 和库 id、飞书 app_id 和 app_secret、小红书 Cookie 与账号信息、自配 MCP 的地址和 token 与自定义请求头、Latch 密钥、代理地址 | `utils/amsgToolPack.ts`，`utils/mcpClient.ts` |
| 推送订阅 | Web Push 的 endpoint 和密钥（iOS 包是 APNs 转发点地址加本机生成的公钥），或 FCM token，或第三方推送服务的 token | `utils/activeMsgClient.ts` |
| 身份 | `X-User-Id`（本机生成的 UUID）和服务端令牌 | `utils/activeMsgStore.ts` |

加密方式：请求体用 AES-GCM 加密，钥匙是 `SHA256(主密钥 + 用户 id)`。Worker 自己能算出这把钥匙，并通过 `/get-user-key` 下发给客户端（上游包 `@rei-standard/amsg-server` 的 `deriveUserEncryptionKey`）。Worker 收到后解开，再加密写进 D1。所以它是传输加密加静态加密，Worker 能读到全部内容。主密钥存两处：用户 Worker 的 secret，和本机 IndexedDB 库 `ActiveMsg` 表 `kv` 的 `global-config`（`utils/activeMsgStore.ts`）。

主密钥会随这些途径离开本机：个人云备份（WebDAV、GitHub）固定带上后端连接（`context/OSContext.tsx`）；分享备份时勾了「带上后端连接」；连接码 `SULLY-AMSG2:` 是未加密的 base64 JSON，含 Worker 地址、用户 id、服务端令牌、主密钥（`utils/amsgConnectionCode.ts`）。

D1 表与保留（建表在上游包里，清理在每次定时触发时执行，`runTickCleanup`）：

| 数据 | 保留 |
|---|---|
| 已发送或失败的定时任务 | 7 天；一次性任务发送成功后立即删 |
| 待收消息 `message_outbox` | 客户端确认收到后 7 天，最长 28 天 |
| 即时对话输入 | 本轮结束即删，7 天兜底（`worker/amsg/src/index.ts`） |
| 即时对话，以及见面、哔哔云端生成的图片 `amsg:chat-blob` | 按最后一次被引用保留 7 天：每次查缺时给超过一天没动的图续期，没有新的引用后 7 天内清掉；全部图片在库里最多占 250 MB，超了从最久没被引用的清起（`worker/amsg/src/index.ts` 的 `clientStateTtl` 与 `clientStateQuota`，`docs/amsg2-chat-blobs.md`） |
| 后台任务输入 `amsg:job`、`amsg:cloud-gen` | 跑完即删，3 天兜底 |
| 每个角色最近一条见面云端回复的正文（同在 `amsg:cloud-gen`，重掷的另含被换掉的旧正文，给见面离开提醒用） | 3 天，新的一条覆盖旧的；停止那一轮或删除角色时清掉（`worker/amsg/src/dateCloudReply.ts`） |
| 诊断 `amsg:diagnostic` | 7 天 |
| 附件 `amsg:attachments`（超长的推送、云端生成的结果正文） | 30 天 |
| 用药和饮水提醒 `amsg:life-reminder` | 无过期时间；关掉提醒时清空内容 |
| 角色快照、全局配置（含工具配置）、推送订阅、模型凭据、`cloud_data_owners`、`worker_diagnostics` | 无过期时间 |

用户内容所在的列都是密文；明文列只有时间、状态、角色 id、打码后的错误摘要和诊断计数。

日志进用户自己账号的 Workers Logs（`worker/amsg/wrangler.toml`，一键部署也打开，`utils/cfProvision.ts`）。不打 IP、推送 endpoint、用户 id。会带用户内容的有：每次 MCP 调用的参数和返回内容前 800 字（`utils/mcpFireCore.ts`）；小红书用户 id、昵称、笔记标题和片段（`utils/agenticTools.ts`）；天气城市名（`worker/amsg/src/realtimeWorld.ts`）；重复副作用的完整内容（`worker/amsg/src/classifier.ts`）；打过码的上游错误摘要（`worker/amsg/src/index.ts`）；设了 `AMSG_DEBUG_LLM_RAW=1` 时的模型原文片段（`worker/amsg/src/skipDiagnostics.ts`）。

Worker 之外的出站（都从用户自己的 Worker 发出）：模型服务商；天气、热搜、节日数据源直连；搜索、Notion、飞书、小红书默认经官方主代理（`worker/amsg/src/index.ts`）；用户自配的 MCP 直连；推送服务；自动更新时从 GitHub raw 拉代码包（`worker/amsg/src/selfUpdate.ts`，6 小时一次，canary 30 分钟），并用 Worker 自己的 CF Token 调 Cloudflare API。

删除：

- 「云端数据管理」可以按选中项清，也可以按角色彻底移除（`components/settings/AmsgCloudDataModal.tsx`）。
- 删角色时同步清云端数据（`context/OSContext.tsx`，`utils/amsg2CharCleanup.ts`）；总开关关着时先记在本机，开启后补送。即时对话的聊天图片不归单个角色，删角色不清，按保留期过期。
- 「重置全部数据」会调用 `wipeAmsgCloudData`（`utils/amsgStateSync.ts`），清任务、快照、凭据、推送订阅，不清已投递的待收消息、`cloud_data_*`、`worker_diagnostics`；总开关关着时跳过云端。
- 关掉总开关只暂停本机并摘掉云端定时触发，云端数据保留（`utils/amsgGlobalSwitch.ts`）。
- 应用里没有删除 Worker 本身的入口，要去用户自己的 Cloudflare 面板删。

iOS 包：保留，包括一键部署。WKWebView 没有 Web Push，推送走 APNs 转发点（见上文「iOS 通知转发」），第三方推送可选。

### MCP 代理与 MCP 服务器

用户自配的 MCP 由客户端直连用户填的地址，可选套一层用户自己的 CORS 代理（`<代理>?target=<地址>`，本机程序或用户部署的 `worker/mcp-proxy`），不走官方代理（`utils/mcpClient.ts`）。带用户的 token、自定义请求头和工具参数。`worker/mcp-proxy` 不存数据，有内网地址拦截（`worker/mcp-proxy/worker.js`），模板里打开了平台日志（`wrangler.toml`），记不记目标地址取决于用户自己的账号设置。开启主动消息后，MCP 配置会上传到用户的 Worker，标成破坏性的工具默认不上传（`utils/mcpClient.ts`）。

### Latch

用户连接 Latch 后，角色锁定、解锁手机时由客户端或用户自己的主动消息 Worker 直连 `https://api.latchmcp.cn/v1`（`utils/latch.ts`），不经官方代理。什么时候锁、为什么由 Worker 执行见 [`app-lock.md`](./app-lock.md#锁手机)。

- 每个请求都在 `Authorization` 头里带密钥。上锁带到期时刻、白名单预设编号、角色写的留言（最多 120 字），以及识别用的 `reference`，内容是固定前缀加用户空间和角色的内部编号，不含名字，接在同一把密钥上的其他应用和 AI 也读得到；解锁带锁的编号和固定的理由「由糯米机解除」。防重发的 `Idempotency-Key` 是哈希值。
- 读取的是锁的状态、白名单预设和网站名单，在连接、打开设置页、上锁、解锁、启动和回到前台，以及处理过带手机锁的云端消息之后读。预设名会写进提示词发给模型。
- 网页版用户点「加入 Latch 白名单」时，发送当前网站的域名。
- 角色名、聊天内容不发送。
- 对方保存锁的状态，以及最近 24 小时的记录和接口处理结果（含留言和上述编号），到时删除。
- 密钥存在本机（`sullyos_latch_v1`），开启主动消息后随工具配置上传到用户的 Worker。

### 自定义 App 的联网代理

网页版用户可以给自定义 App 的联网请求配一个自己的代理，用的是同一份 `worker/mcp-proxy`，约定也相同，另加一个不跟随跳转的标记。配好以后自定义 App 的联网请求全部经它，没配就由浏览器直接发。带的内容见「自定义 App 的联网请求」，外加代理密钥 `X-Proxy-Key`；目标地址在 `?target=` 参数里。代理设置存在本机（`sullyos_custom_app_proxy_v1`）。

一键部署（`utils/customApps/proxyDeploy.ts`）：用户粘一枚 Cloudflare API Token，浏览器经主代理的 `/cf-api` 把脚本装进用户自己的账号，脚本名 `sullyos-proxy`。经手的是用户的 Cloudflare Token 和本机新生成的代理密钥，主代理都不留存；Token 用完即弃，不存本机，也不写进代理。上传时没有带平台日志的设置，手动照 `worker/mcp-proxy/wrangler.toml` 部署的会打开。装完后浏览器直接请求这个新地址，确认它能用。

iOS 包和安卓包：不用代理，没有入口。

### 用户自己填的其他地址

| 地址 | 用途 | 带了什么 | 位置 |
|---|---|---|---|
| 模型 API（OpenAI 兼容或 Anthropic） | 所有对话与生成 | 聊天内容、角色设定、世界书、记忆、图片；Key 在请求头 | `hooks/useChatAI.ts`，`utils/anthropicApi.ts` |
| 模型 API | 彼方布告板的角色与临时访客决策 | 对应库存、挂单的鱼获摘要含鱼种、体长、星级及已有万圣帽或圣诞帽标记。节日对白和期末彩蛋选项留在本机。 | `utils/vrWorld/fishingCharacter.ts`，`utils/vrWorld/marketNPCs.ts` |
| 角色对话 API | 存钱罐茶席生成角色留言 | 角色上下文、近期对话节选、店名、餐牌、店员、当日虚构剧情和近期留言。收支流水与预算金额留在本机。 | `apps/BankApp.tsx`，`utils/bank/cafeGuestbook.ts` |
| Embedding、Rerank | 记忆宫殿 | 记忆文本、Key | `utils/memoryPalace/embedding.ts`，`rerank.ts` |
| 同行视频 API | 摄像头片段理解 | 向配置的服务商发送无声 MP4 和观察提示，Key 放在请求头。用户开了补充截图时，视频里的关键帧另发给辅助识图 API，或随对话请求发给对话 API。安卓 MiniMax 必要时在 App 私有缓存里将 WebM 转成 MP4；转换插件只处理片段，不接收 Key 或地址。 | `utils/companion/vision.ts`，`utils/companion/androidVideo.ts` |
| Supabase | 远程向量库 | 记忆正文、向量，角色 id、房间、心情、标签、群聊名称等元数据，anon key | `utils/memoryPalace/supabaseVector.ts` |
| WebDAV、GitHub | 云备份 | 整份备份（含主动消息后端连接）、凭据 | `utils/webdavClient.ts`，`utils/githubClient.ts` |
| 本机程序（QQ 桥，默认 `ws://127.0.0.1:3001`） | QQ 桥 | 把聊天内容发给本机 NapCat | `apps/QQBridge.tsx` |
| 假模型 | 调试 | 完整提示词；配了口令时在内存留最近 20 条请求体 | `utils/fakeLlmSwitch.ts`，`worker/fake-llm/src/index.ts` |

模型请求由浏览器直连用户填的地址，没有经官方后端的路径（`utils/anthropicApi.ts`）。安卓包的非流式请求走系统网络栈直连（`utils/androidModelHttp.ts`）。Embedding 输入框默认预填 `api.siliconflow.cn`（`apps/MemoryPalaceApp.tsx`）。

## 第三方服务

### 经官方主代理转发的上游

ElevenLabs、Fish Audio、MiniMax（识别）、火山引擎（豆包识别）、Replicate、Brave Search、Notion、飞书开放平台、麦当劳与瑞幸的 MCP 服务器、微博、小红书、网易云上游、`r.jina.ai`、`rnote.dev`、用户的 WebDAV 服务器、GitHub API、Cloudflare API。这些上游收到的是用户自己的凭据和对应内容，经由官方主代理发出，所以上游看到的来源 IP 是 Cloudflare 的，不是用户的。细节见「主代理」一节。

运营方凭据兜底：没带 Cookie 的小红书请求以 `XHS_COOKIE` 发出；rnote.dev 在线上配了 Key 时一律用运营方的 Key；`/fetch-webpage` 配了 `JINA_API_KEY` 就带上。

### 客户端直连的服务

小小窝的[梦境剧场](../apps/DreamTheater.tsx)沿用主对话 API 和角色上下文、最近可见对话。启用梦境云端生成时，同一份请求交给用户自己的 Worker。选择「梦的失物招领」会在同一轮提示词内指定梦型，并以旧车站为整场梦的主题，沿用原有碎片格式。梦型避重和首次画面抽取均在本机完成，画面参数随剧本保存，过往的梦、风格和收藏进度不附加到请求中。新画面和失物票根在本机排版。

圣诞特别时光[《第五分钟》](../utils/christmas2026/fifthWriter.ts)使用所选角色的对话 API 和现有模型适配器生成角色台词、夜市节目、信件和结尾。请求会发送双方称呼、角色设定和圣诞场景世界书，服务商按其原规则处理。写台词时会附上「见面」当前套装的可用情绪名，含自定义情绪，最多 32 个。立绘图片和地址不发给模型。选中的情绪名随进度保存，显示时按当前套装取图。

新开《第五分钟》点「拆开邀请函」后，沿用当前角色的普通上下文，包括角色设定、用户画像、角色印象、启用的世界书、月结和可读日记。开场和回信还参考可见的最近 8 条私聊文字，每条至多 180 字，沿用旧圣诞的消息范围。新票只新增读取方式标记，既有进度使用原有范围。另把[按月选出的有限片段](../utils/christmas2026/fifthMemory.ts)发给模型选材。未开启宫殿时也能使用月度总结和允许读取的日记。开启宫殿时优先使用宫殿记忆，每月最多 20 个候选，按月轮流选入，优先覆盖 2026 年，也可选到更早的片段。累计检索命中至少 3 次的事件可附一处同盒细节，优先取同月命中 0–1 次的可读活节点，也可取自该事件盒的长摘要。归档节点只核对来源和日期，不读取正文。开场候选含细节最多 9000 个 JSON 字符，不附盒名、原始编号或命中次数。

新局首次生成最多四次对话请求，最多同时两次。首个请求在有可用片段时同时选材，写开场、百货和研究所。角色给各店构思新场面，后三家在普通上下文之外只接收各自的场面。信件另一路单独生成，带开场选出的最多 12 段和按月补入的最多 36 段，月结摘录尽量保留相邻的两句，不跨过过滤内容或段落。两组片段在本机按 JSON 计算，合计最多 9000 个字符。写信时保留角色亲选的顺序，和按月补入、额外找回的往事一起作为背景，心愿单独标明。写信邀请附收信人称呼，不再附逛店的场景说明。确认交换礼物后才附上挂饰、礼物、已收藏的店铺和节目片段，生成窗边台词、角色打算画的图案名、旁白、问题、选项、银幕回应和祝福。请求只列可选图名，手绘素材和玩家的实际笔迹留在本机。

开启记忆宫殿的新局在首次生成前使用角色副本走一次常规圣诞主题召回。读取门牌，按已有向量配置检索，沿用访问计数和权重机制。当前会话内复用，重新进入后有生成请求时再准备，不存储召回文本。首次写信前还可[查找相关往事和心愿](../utils/christmas2026/fifthRecall.ts)。有可比对的本地向量时，向已配置的向量服务商另发最多一次批量请求，按其规则处理与计费。只发模型生成并过滤的最多两个中文短语和一条固定的愿望查询，不附候选清单。相似度在本机计算，只从本角色当年可用的节点选取，额外给写信模型最多 4 段相关内容、2 段单独标出的窗台心愿。缺少向量或匹配失败时仍可使用直接来自窗台的心愿。写信专用的额外检索不更新召回计数。停止可中断这次额外查询，续玩和重发回信不重复这次查询。查询短语、额外命中与开场的人物印象不存进活动进度。已选片段只留本局标记，未成稿的店暂存创作场面，成稿后清除。

续玩之前采用六次请求的进度时沿用原有批次，选材单独调用。生成失败或中断后不会自动重发。顶部与双人票里的手动重试共用单步确认，可能另计费用。未完成的场次可按步骤保留固定错误分类与 HTTP 状态码，重试该步或完成场次后移除。复制错误信息只向本机剪贴板写入步骤、分类、固定说明和可用的状态码，不附带原始报错、模型内容、凭据或角色标识，不新增上报。并发已满时只在本次会话排队，停止或关闭后不自动重发。选材未完成时重试会重发候选。选材完成后只为缺少的店发送对应材料。只缺开场邀请时会附上已有的百货商品名。停止生成或清除进度无法收回已发出的请求。

接话选择、画作和黑幕选择不会发给模型。候选清单只在内存中。商品包装与各店插画在本机匹配，火漆挂饰随新票配好，确认交换礼物时才把挂饰名称交给模型。进度、店内选项与成稿随角色备份，主动带回私聊只写路线卡和祝福。界面和动画在本机呈现。

选角搜索和筛选仅在当前页面内存中处理。每次完成的《第五分钟》按角色与玩家身份分别留存，直到用户清除。私聊票根只按原消息的场次编号在当前身份下重开收藏，不复制信或画，不向模型请求回放。

《第五分钟》的生成请求区分市集时间与现实日期，同行方式沿用角色设定。带回私聊后，聊天和归档上下文为票根和圣诞祝福分别标明活动来源，避免由活动推断现实日期或线下见面。消息原文与时间戳不变。

有旧档时仍可进入对应版本。旧版[《第六分钟》](../utils/christmas2026/windowWriter.ts)在线游玩按需提交语气与设定特征、路线和固定选项、礼物与改词。共同回忆需要另行允许，第四幕自填回答需要单独同意。更早的[圣诞约会](../components/events/christmas/ChristmasDateSession.tsx)角色版会发送角色资料、启用的记忆、世界书、最近至多 8 条可见私聊文本、本局选择、礼物与挂饰。[旧版守夜](../components/events/christmas/ChristmasVigilEvent.tsx)回放不调用模型，若选择重新进行角色版守夜，模型会收到角色设定、选择、近期聊天、回忆和写下的祈愿。

随行桌宠选择「自己」后，用户点按[生成或改写语料](../utils/desktopPet/scanCorpus.ts)时，桌宠专用对话 API 接收所需场景、定制要求、对应原稿和近期桌宠经历的类型与名称。自己带队时，勾选归来写信或主动[补写、重写](../utils/desktopPet/returnNote.ts)会发送地标、卡面介绍、纪念品、是否同行及单项改写时保留的另一段文字。未配置桌宠专用 API 时使用全局对话 API。两类请求均不自动附带姓名、用户简介、头像、造型、私聊、世界书、记忆或屏幕内容。服务商按既有对话 API 的方式处理。保存在本机的造型、已保存语料和旅行记录随用户选择的备份范围迁移。

只有角色桌宠能借眼。角色生成语料、带队写信和借眼沿用角色的可见私聊上下文。角色带队时，自己的桌宠在旅伴栏只标为「对方自己的桌宠」。自己的桌宠加入个人表情分组在本机完成，不触发私聊签收或模型请求。

私聊的等待、指向和趴气泡通过本机内存通知当前角色的桌宠，只用等待状态、编号和已显示的气泡位置。桌宠不为这些动作读取聊天正文或调用模型。安卓悬浮窗只从本机应用接收所需的互动短句，不接收私聊动作信号。

[借桌宠看一眼](../utils/desktopPet/commentary.ts)在同一用户空间、同一角色的可见私聊后附上当次观察材料。角色设定、专属用户资料、记忆、日程和情绪按原有配置读取，世界书只允许随行桌宠场景适用的条目。聊天时间感知开启时，附上当前时间及距可见范围内最近一次有效互动的间隔。页面文字和本次图片描述不作为记忆检索词。观察材料不写成用户发言，手动短评写入私聊和手记，定时或随机短评只写手记。

对话接口按桌宠专用、角色默认、全局主对话的顺序选用。未启用独立识图时，本次分享的图片随对话请求发送。启用时，识图接口只接收本次图片和识图要求，对话接口接收文字描述，配置缺失或识图失败时不转发原图。旧图不重传、不补识，独立识图开启时可沿用已有描述。

安卓安装包的手机桌宠可由用户选择本机截图目录。支持持久授权时，安卓端按本机用户空间的随机标记保存目录和只读授权，收回暂停，重新放出角色时从当前文件建立基线。关闭提醒清除当前空间的设置，其他空间没有使用同一目录时释放授权。临时授权仅在本次会话使用。悬浮可见时在设备上监听目录变更、定期核对目录修改时间及文件标识，检查新文件的类型、时间与大小，等待文件写完。点预览才解码候选图片。另可在应用内或从悬浮菜单调用系统选择器手选单张图片，无需授权截图目录。悬浮窗本地预览后由用户确认发送。逐张确认后，压缩图通过原有角色借眼管线发给用户配置的识图 API 或对话 API，开启识图时对话 API 收到图片描述。对话上下文与普通借眼一致。回到应用时暂停目录检查并关闭未确认的悬浮预览，已确认的请求可以在本次确认后的 150 秒期限内继续，不重复发送。锁屏、收回、换人或权限失效时取消等待。图片不写入桌宠存档、私聊或手记，短评写入私聊和手记。服务商按所选 API 的规则处理。目录授权不随备份迁移，关闭提醒或收回伙伴会停止监听。未新增服务器、代理、相册读取权限或持续录屏。桌宠气泡、菜单与预览可能出现在用户的截屏中。iOS 不含安卓悬浮窗与目录入口。

哔哔中用户自发帖的即时评论和手动刷新评论区，会将本帖上传的配图发送至本轮评论所用的对话 API。若开启独立识图，原图发送至该识图 API，评论模型接收文字描述。描述随本机帖子图片缓存。配图的私聊分享设置另行生效。

群聊小游戏沿用成员的对话 API、人设、群聊场景世界书和记忆召回。画手收到谜底，暗选的成员各自只收到自己的回合；「谁最懂 TA」揭晓时由主角读猜测并评选。角色猜画只向已配置并开启的独立识图 API 发送渲染好的 PNG 和固定猜词说明。用户不启用识图时可以自己猜画。游戏没有独立后端，服务商侧按原 API 的留存方式处理。

私聊与记忆总结按原消息范围读取契约卡片。创建胶囊只记标题、作者和解锁日，主动拆封才将正文写入私聊。角色在云端回复中写的信会作为待执行动作随回执送回本机。已开启生活记录和待办分项的角色可读取覆盖用户当天的未完成个人待办；全局隐藏优先。

时光契约中的查看、计数、编辑、选择桌面纪念日均使用本机数据。手动要求角色留言、见证或拆封回信时，条目标题及相应的打卡次数或已拆胶囊正文沿角色对话 API 发送。生成角色日程时包含该角色当天已确认的约定时间和活动；已配置日程云端代跑时，这部分内容随该次请求发给用户自己的 Worker。关闭网页后的通知与安卓闹钟沿用各自已有的设置。

| 服务 | 触发 | 带了什么 | 位置 |
|---|---|---|---|
| ElevenLabs、Fish Audio（原生包普通合成） | 用户配置语音后 | 文本、Key | `utils/elevenLabsTts.ts`，`utils/fishAudioTts.ts` |
| MiniMax 合成、作曲、读取音色列表（官方网页版和原生包都直连） | 用户配置语音后；用户确认录制；用户读取音色列表 | 合成发文本，作曲发歌词和风格描述，都带 Key | `utils/minimaxEndpoint.ts` |
| 浏览器或系统语音识别 | 私聊、通话和同行选免费识别 | 音频交给浏览器或系统处理 | `utils/speechToText.ts` |
| BigDataCloud | 开启真实定位，选免费档 | 设备坐标（URL 参数）；`credentials: 'omit'`，不带 Referer | `utils/userLocation.ts` |
| 高德 | 开启真实定位，选高德 | 用户的高德 Key、GCJ02 坐标（URL 参数） | `utils/amapUserLocation.ts` |
| Geoapify | 开启真实定位，选 Geoapify | 用户的 Key、坐标（URL 参数） | `utils/geoapifyUserLocation.ts` |
| wttr.in、Open-Meteo、OpenWeatherMap | 开启天气后聊天取天气；桌面放了天气组件时，组件挂载或回到前台、缓存满 30 分钟才再取一次（失败后也隔 30 分钟，多个组件只发一个请求） | 用户手填的城市名；OpenWeatherMap 的 Key 在 URL 参数里。不带设备坐标，直连、不经过 Worker 或代理 | `utils/realtimeWorldCore.ts`（当前天气和桌面组件的预报），频率控制在 `components/launcher/widgetData/online.ts` |
| `news.orz.ai`、Hacker News | 开启新闻 | 平台名 | `utils/realtimeWorldCore.ts` |
| jsDelivr（holiday-cn）、`date.nager.at`、`malaysia-holiday.dydxsoft.my` | 开启节日 | 国家代码、年份 | `utils/userHolidays.ts` |
| `v1.apizero.cn` | 聊天里发链接（默认开，首次询问） | 用户分享的链接、项目方共享的 Key（URL 参数） | `utils/videoParser.ts`，`utils/webpageExtractor.ts` |
| 用户分享的网页本身 | 上面的正文提取和主代理抓取都失败后的兜底 | 直接请求这个链接，对方看到用户的 IP 和浏览器标识；浏览器多半因跨域读不到返回，但请求已经发出 | `utils/webpageExtractor.ts` 的 `fetchHtmlDirect` |
| Firecrawl | 用户填了 Key | 要抓取的链接、Key | `utils/firecrawl.ts` |
| Brave Search（浏览器 App） | 实验开关加用户 Key | 搜索词、Key | `apps/BrowserApp.tsx` |
| Open Food Facts（`world.openfoodfacts.org`） | 用户在生活记录「饮食」主动扫描或输入商品条码查询时 | 商品条码数字（EAN/UPC URL 路径）；`credentials: 'omit'`，不带账号身份或饮食记录 | `utils/foodBarcodeApi.ts` |
| 微博图片 CDN | 好友圈显示微博图片 | IP | `utils/friendFeedWeibo.ts` |
| 决策模型：Google Gemini（`generativelanguage.googleapis.com/v1beta/decisions`）、OpenRouter（`openrouter.ai/api/alpha/decisions`），或用户改填的地址 | 用户在「设置 → API 配置 → 决策模型」填了 Key，且对应用途开关开着（默认开）：自习室交卷时有写了答案、又没精确对上的填空题（自习室填空题）；开着智能语境时每条私聊消息（聊天智能语境）（含 3D 家园、同行、协同工作和主动消息打包，同一条消息重复构建不重发），以及群聊每位成员发言前的召回，每位成员一次；日常记忆整理出新记忆、又有旧记忆可比时（记忆关联）；设置页点「测试连接」（不看用途开关） | 填空题：题干、标准答案、用户答案（合成一份 JSON）和固定的判断问题。智能语境：清洗后的当前用户轮和之前 6 条消息（去掉图片和 data URI，每条最多 500 字；用「用户 / 角色」标注，群聊里其他成员标「群成员 名字」）和固定的是非题。记忆关联：新记忆和最近 8 条旧记忆的房间、心情、正文前 80 字和固定的是非题。Gemini 的 Key 在 `x-goog-api-key` 头，OpenRouter 的在 `Authorization` 头。测试连接只发一句固定的天气描述。演示模式下不发；直连，不经过 Worker 或代理 | `utils/decisionApi.ts`，`utils/studyQuizGrading.ts`，`utils/memoryPalace/contextDecisions.ts`，`utils/memoryPalace/links.ts` |

定位的规则：默认关闭；落在用户设置的隐藏地点圈内时不发任何地图请求；三家地图都由设备直连，不经 Worker 或代理；原始坐标不进提示词，模型只看到地名文字（`docs/user-location.md`）。

瑞幸点单另有自己的「使用我的定位」，由用户当场点选。这组坐标经官方主代理（开了中转时先经中转）发给瑞幸，只留在内存里，不发给模型服务商，不存进聊天记录，不进备份；处在隐藏地点内时不能使用（`docs/user-location.md`「瑞幸点单」）。

### 自定义 App 的联网请求

只有过审的自定义 App 能用（[`custom-apps.md`](./custom-apps.md)「联网」）。App 把每条请求的方法、地址和格式登记在包里，运行时只能选第几条、给占位填值，请求由宿主从用户的设备发出，不经官方后端。

- 触发：App 调用时。用户第一次连某个主机要同意目标提示；带填值的请求每次都给用户看完整地址、请求头和内容，可以选这次打开期间不再问；不带填值的同意过主机后不再问。每个 App 每分钟最多 30 次、每天 500 次。
- 带了什么：登记的固定内容，加上 App 填的值。值由 App 决定，可以是用户授权它读的角色资料、聊天、记忆，也可以是用户在它里面输入的东西。用户给这个 App 填过密钥的，密钥填进登记的位置，只发往它绑定的主机，App 读不到。对方还会看到用户的 IP 和浏览器标识。
- 发往哪里：App 登记的主机，可以是公共服务，也可以是作者自己的后端。
- 怎么发：网页版由浏览器直接发，不带 Cookie 和来源页；用户配了自己的联网代理就经代理。iOS 包和安卓包走原生网络请求，用系统的 Cookie 存储，对方设的 Cookie 会留下来、下次带上。三条路都不跟随跳转。
- 留存：对方怎么存、怎么用由对方决定，宿主管不了。本机不记请求内容，也不进 API 调用记录。

iOS 包：保留。

### 推送服务

只给主动消息 2.0 用，由用户自己的 Worker 发出。

- Web Push（Apple、Google、Mozilla 及 UnifiedPush）：推送内容里带消息正文、角色名、头像地址、任务 id、思考与情绪评估等附加信息（`worker/amsg/src/agentic.ts`、`worker/amsg/src/index.ts`），按 RFC 8291 aes128gcm 加密，推送服务只看到密文和 endpoint。VAPID 密钥由每个用户本地生成（`utils/vapidGen.ts`）；Worker 没配联系邮箱时，VAPID 声明里填占位地址 `mailto:noreply@sullyos.app`（`worker/amsg/src/index.ts`）。
- FCM：用户 Worker 配了 FCM 密钥才启用，推送标题、正文和整条内容是明文（`worker/amsg/src/nativeFcm.ts`）。官方安卓包用 UnifiedPush，iOS 构建关闭了这条（`package.json`）。
- Bark（`api.day.app`）、WxPusher、MeoW（`api.chuckfang.com`）：用户填了对应 token 后启用，请求体是明文正文加带角色 id 的跳转链接（`utils/amsgThirdPartyPush.ts`）。
- APNs（iOS 包）：订阅地址指向官方转发点时，Worker 只发显示用的精简内容（角色名、截到 2000 字节的正文、角色 id、是否静音），同样按 RFC 8291 加密，静默类不发（`worker/amsg/src/nativeFcm.ts` 的 `createHybridPushTransport`）。转发点与苹果只看到密文和设备令牌。iOS 包的 WKWebView 没有 Service Worker 和 Push API，Web Push 不可用；Bark 等第三方推送仍可选。

### Cloudflare API 与 GitHub

- 一键部署时，用户的 CF Token 发往 `api.cloudflare.com`，中途经中转（开启时）或官方主代理（`utils/cfProvision.ts`）。这枚 Token 之后写进用户 Worker 的 secret，供自动更新和定时触发开关使用，由 Worker 直接调 Cloudflare API（`worker/amsg/src/selfUpdate.ts`、`worker/amsg/src/cronTrigger.ts`）。
- 代码包从项目方维护的部署仓库 `sullyos-workers` 经 GitHub raw 拉取，只读，不带用户数据（`worker/amsg/src/selfUpdate.ts`）。浏览器一键部署时依次试中转、主代理、GitHub raw 直连、同源静态包（`utils/cfProvision.ts`）。

### 静态素材、字体、脚本

默认加载，带的只有 IP、UA 和 Referer。

| 来源 | 用途 | 位置 |
|---|---|---|
| `fonts.googleapis.com`、`fonts.gstatic.com` | 启动时加载字体 | `index.html` |
| jsDelivr、`cdn.statically.io`、`raw.githubusercontent.com` 上的素材仓库 | 背景音乐；SAR 立绘的本地文件取不到时的后备。镜像轮换（界面图片随应用发布，不从这里取，见 [`static-resource-cache.md`](./static-resource-cache.md)）。年度报告仅在未静音时请求选中的配乐文件，不附带报告数据 | `utils/assetUrl.ts`、`components/yearReview/YearReviewMusic.tsx` |
| `api.dicebear.com`、`p1.music.126.net` | 各 App 的图片；dicebear 的参数是 AI 生成的 NPC 名 | `apps/SocialApp.tsx`，`utils/sparkRefresh.ts`，`apps/music/NeteaseProfilePage.tsx` |
| `cubism.live2d.com` | 网页版本地没有 Live2D 核心库时加载远程脚本；iOS 包只用包内文件 | `utils/live2dCore.ts` |
| 统计脚本 | 网页版加载，见「使用统计」 | `utils/analytics.ts` |

Service Worker 刷新缓存时会重新请求上面白名单里的字体和素材（`worker/staticCache.ts`）。KaTeX、html2canvas、Tailwind 都打进包里，不从 CDN 取。

## 没能从代码确认的

- 官方主代理 `sully-n` 线上跑的是不是当前代码；配没配 `XHS_COOKIE`、`RNOTE_API_KEY`、`JINA_API_KEY`；Workers Logs、Tail Worker、Logpush 实际开没开、日志保留多久。部署脚本沿用面板设置，仓库里的配置不能作证。
- 美化分享、彼方的日志与 Logpush 是否确实关闭；这两个 Worker 没有部署流水线，线上代码是否与仓库一致。
- Cloudflare 平台自身对官方 Worker 和静态站请求的元数据（IP、UA、URL）记录与保留期。
- 登记为官方的 Vercel 站上，`api/*` 函数日志由谁保管、保留多久。
- GitHub Pages、Cloudflare 静态托管、Vercel 的访问日志与保留期。
- 网页版构建注入的统计地址与站点 id（来自仓库变量）。统计服务器线上配置与 `infra/` 副本一致，由每日审计 CI 比对，比对结果要看 CI 记录。
- Google Drive 上统计归档的访问权限与实际保留情况。
- 中转机 journald 的保留期；线上 `relay.py` 和 Caddyfile 与仓库副本是否一致（审计 CI 不覆盖中转机）。
- 统计服务器上那段过渡用的中转转发是否已经删除。
- 旧彼方后端 `noir2.cc.cd` 现在由谁控制、留着哪些数据、会不会记录彼方服务端发过去的设备 id。
- 旧的 `worker/post-office` 独立部署是否仍在运行（模板里日志是开的）。
- `beauty-library.friedsully.com` 的 CDN 缓存实际时长。
- `report.atsully.to0v0.com` 线上代码与日志设置是否与仓库一致（没有部署流水线）；Discord 对 webhook 消息和附件的保存期限。
- `sullyos.app` 域名的归属（推送服务会看到这个占位联系地址）。
- 第三方服务各自的日志与留存：apizero、jina、rnote、Firecrawl、wttr.in、Open-Meteo、`news.orz.ai`、`date.nager.at`、jsDelivr、Bark、WxPusher、MeoW、各推送服务、各地图与语音服务商。
- iOS 真机上推送能力检测的实际结果，以及各模型服务商在 WKWebView 里会不会因跨域限制连不上。
