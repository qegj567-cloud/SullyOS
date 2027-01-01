# iOS 安装包（TestFlight 内测）

糯米机的 iOS 原生包：用 Capacitor 把网页应用装进 WKWebView，通过 TestFlight 公开链接分发，链接发在 Discord 社区里。这份文档记录这个包**和网页版、安卓包不一样的地方，以及每处为什么这样定**。改 iOS 构建、给 iOS 包增减功能、或提审前核对时先读。

状态：2026-12-02 通过 TestFlight 外部测试审核，开放测试中。

- 年龄靠首次启动确认页的自行确认（见下文「首次启动确认页」），不另做人工核验；澳大利亚另外向系统请求年龄段，见 [`age-signal.md`](./age-signal.md)。出现合规问题时，处理方式是关闭 TestFlight 测试通道。
- TestFlight 的每个构建 90 天后过期，已安装的会打不开，要在过期前上传新构建。

## 代码与构建

- 和网页版、安卓包同一分支、同一套源码。平台差异靠构建时变量和运行时平台判断处理，不另开分支。
- 打包命令是 `pnpm build:ios`：下载 Live2D 核心库、以 `VITE_NATIVE_TARGET=ios` 构建网页部分、同步进 `ios/` 工程，之后在 Xcode 里签名归档。同一条命令里还设了 `VITE_AMSG_NATIVE_PUSH=false`、把 `VITE_APK_UPDATE_MANIFEST_URL` 置空，关掉安卓专用的原生推送通道和 APK 自更新。上架 App Store 的包另用 `pnpm build:ios:store`，见下文「两份构建」。
- 代码里用 [`utils/iosPackage.ts`](../utils/iosPackage.ts) 的 `packageHas(功能名)` 判断这份构建带不带某个功能。判断放在「功能是否生效」处：从网页版导入的备份可能带着已开启的配置，在 iOS 包里同样不生效，数据原样保留。
- iOS 包从 dev / master 构建，不从安卓「同包内置 canary」的分支打包（那套构建不在 dev / master 上）：审核后可切换到另一套前端属于审核指南 2.3.1 / 2.5.2 禁止的隐藏功能。
- `ios/` 原生工程提交进仓库。Xcode 工程不含签名证书，原生改动需要有记录。
- 只支持 iPhone（Xcode 的 `TARGETED_DEVICE_FAMILY` 为 `1`，主 App 和各扩展一致）。界面按手机屏幕设计（竖屏为主，横屏可用），没有在 iPad 上验证过；声明支持 iPad 时审核可能拿 iPad 测。iPad 上仍能以 iPhone 兼容模式安装运行。适配 iPad 的计划见 [`plans/apple-platforms-roadmap.md`](../plans/apple-platforms-roadmap.md)。
- 图标用 `assets/icon.png` 的粉色水母，缩成 1024 并去掉透明通道；启动图是米白底、水母居中。两者替换了 Capacitor 生成工程时自带的蓝色十字，`utils/iosPackageShell.test.ts` 防止换回默认图。
- 主屏显示名用「糯米机」，不带「OS」字样（审核指南 5.2.5 不允许让人误以为是系统组件）。
- 应用包名 `com.friedsully.os`，构建时取 Xcode 工程里的值。`capacitor.config.json` 的 `appId` 是安卓包名，安卓的官方包识别依赖它，两边互不影响。换包名时要同步 `utils/deploymentSource.ts`、通用链接的关联文件、`worker/apns-relay/wrangler.toml` 的 `APNS_TOPIC`，以及各 `.entitlements` 和 `ios/App/Shared/` 里由它拼出的共享文件夹与钥匙串访问组。
- 设置页底部的版本卡在 iOS 包里写平台「iOS TF」（给 App Store 的构建写「iOS」）和苹果构建号（Xcode 的 `MARKETING_VERSION` 与 `CURRENT_PROJECT_VERSION`，每次上传 TestFlight 要把构建号加一），不显示离线缓存那行，也不查询、不上报 Service Worker 版本：WKWebView 没有 Service Worker。目前只走 TestFlight 分发，Xcode 直装的开发包同样显示「iOS TF」。

### 两份构建

| 构建 | 命令 | 自定义 App | 问题反馈 |
|---|---|---|---|
| TestFlight 测试 | `pnpm build:ios` | 只装、只运行过审的，见「自定义 App 只认过审的」 | 带 |
| 上架 App Store | `pnpm build:ios:store`，即 `VITE_IOS_STORE=1` 加上 `build:ios` | 整套不带，见「App Store 构建不带自定义 App」 | 不带 |

两份只有这两处差别，其余不带的功能相同。提交 App Store 审核的包用第二条命令打。区分靠构建变量而不靠运行时判断：审核人员测的包在运行时读不出是不是商店正式版。`VITE_IOS_STORE` 只在 iOS 包里起作用，对网页版和安卓包没有影响。

### 在云端编译

本机的 Xcode 打不了包时用 [`build-ios.yml`](../.github/workflows/build-ios.yml)：手动触发，在 GitHub 的云端 Mac 上按指定的 Xcode 版本编译 TestFlight 用的归档，留存 7 天，下载回本机再签名上传。

- **云端只编译，不签名。** 仓库公开，归档任何登录 GitHub 的人都能下载，证书、描述文件和团队密钥只留在本机。
- **每个归档都带构建证明**（GitHub artifact attestation），写明由哪个 workflow、哪个提交编出。本机签名前先核对：来自本仓库的 `build-ios.yml`、提交在 master 上、下载到的文件没有变过，对不上就不签。任何人都能用 `gh attestation verify App.xcarchive.tar.gz -R qegj567-cloud/SullyOS` 核对归档；签名并经苹果处理之后的安装包不在证明范围内。
- 未签名的归档不带权限。导出前先按工程里三份 `.entitlements` 签一遍，否则推送、健康数据和共享文件夹的权限会丢。
- 默认用 Xcode 26.4.1。用 iOS 27 SDK（Xcode 27）编译的 App 必须采用场景生命周期（[TN3187](https://developer.apple.com/documentation/technotes/tn3187-migrating-to-the-uikit-scene-based-life-cycle)），否则在 iOS 27 上无法启动；工程目前没有适配，最低版本也还是 Xcode 27 不接受的 iOS 13。
- 苹果从 2027 年 4 月起只接收 iOS 27 SDK 编译、最低支持 iOS 15 以上的包，在那之前要完成适配。

## 安装包里不加载包外代码

审核指南 2.5.2 要求应用自包含，不下载、不执行会改变功能的代码。对应到这个仓库：

| 项目 | 做法 |
|---|---|
| KaTeX、html2canvas | 作为依赖打进包，不从 CDN 取 |
| Live2D Cubism Core | 构建 iOS 包时下载到 `public/vendor/`，随包分发，不提交进仓库 |
| pdf.js 的字符映射表（CMap） | 部分中日韩 PDF 只写字形编号、不带文字对照（macOS 用冬青黑体导出的就是），没有映射表会丢掉全部中文。168 个文件由 `utils/pdfCMaps.ts` 随构建进 `assets/build/`（带内容 hash，网页版、安卓包和 iOS 包相同），原始大小 1.1 MiB，4 KB 以下的内联进一个按需分包；读到用得上的 PDF 时才加载所需的几个，不从 CDN 取。标准字体数据只影响画面，应用只取文字，所以没有带 |
| 内置角色 Sully 的图片 | 立绘、Q 版形象、小屋家具、专属表情和头像都在包内 `sully/`，不从图床取，见 [`static-resource-cache.md`](./static-resource-cache.md) 的「内置角色的图片」 |
| 彼方房间底图、梦境盒子、520 合影底图、纹理小图、表情符号图 | 都在包内，不从图床取，见 [`static-resource-cache.md`](./static-resource-cache.md) 的「其他随应用发布的图片」 |
| 使用统计 | 原生包直接向统计服务发送事件，不加载远程统计脚本 |
| 高德地点查询 | 直接请求 JSON 接口，不使用返回脚本的 callback 方式 |
| 网页更新、canary 切换、APK 自更新 | iOS 包里不启用 |

Live2D 的处理依据是 Live2D Proprietary Software License Agreement 第 5 条：Redistributable Code 可以随作品分发给最终用户，但须原样分发，且不得置于要求公开源码的许可之下。所以它能进安装包，不能进仓库；用户协议里要有一句不得提取、再分发该组件（5.2.2）。

AI 生成的 HTML 卡片、协同工作作品、美化装扮、桌面的自制模板组件都是不可执行的内容（卡片和模板组件的 iframe 不带 `allow-scripts`，作品与装扮只有样式和数据），不在此限。协同工作里唯一带代码的作品是「App 制作」：这个制作器在 iOS 包里不出现，备份恢复来的这类作品只能看静态预览、装不了。模板组件的沙盒为什么永远不开脚本权限，见 [`launcher-widgets.md`](./launcher-widgets.md) 的「安全模型」。

### 自定义 App 只认过审的

自定义 App（[`custom-apps.md`](./custom-apps.md)）是用 JavaScript 写的小应用，按 2.5.2 属于包外代码。审核指南 4.7 允许应用里运行 HTML5 / JavaScript 小应用，条件是宿主对它提供的每一个小应用负责，包括确保它们符合审核指南和适用的法律。近期审核对「运行用户导入或 AI 生成的代码」的应用收得很紧。

所以 iOS 包只装、只运行通过人工审核的包（指纹在审核名单的「过审」里，见 [`custom-apps.md`](./custom-apps.md)「审核」）。审核名单就是宿主对这些小应用负责的记录：每个过审的包都有人看过源码，有问题可以撤销，撤销后 iOS 包里打不开。没过审的包没人看过，宿主没法为它负责，所以导入文件、协同工作的「App 制作」和应用管理里的「下载开发文档」都不出现。授权方面和网页版一样：过审 App 的写入「不再询问」、调模型的逐次询问开关、联网照常可用。

4.7.4 要求每个小应用都有能直接打开的通用链接。过审的包本来就有安装链接 `https://friedsully.com/?install-app=<指纹>`，主 App 声明了关联域名 `applinks:friedsully.com`（`ios/App/App/App.entitlements`），站点上的 `public/.well-known/apple-app-site-association` 只认带 `install-app` 参数的根路径和 `/canary/`，其他网址照常在浏览器里打开。在装了 iOS 包的手机上点安装链接会直接进 App 的链接安装，时机和网页带着参数打开一样，排在首次启动确认、锁屏和版本公告之后（`components/PhoneShell.tsx`）。

- 关联文件没有扩展名，`public/_headers` 让它按 `application/json` 返回。苹果从自己的 CDN 取这个文件，不跟随跳转，站点上不能给这个路径加跳转。
- 文件里的应用标识是「团队编号 + 包名」，团队编号和 `utils/deploymentSource.ts` 里登记的官方值一致。换团队或包名要一起改，`utils/customAppsPackageGate.test.ts` 会挂。
- 在开发者后台的 App ID 上要开 Associated Domains 能力，自动签名会在构建时开好。

这一节说的是 TestFlight 构建。App Store 构建沿用同一份关联域名，点安装链接会进 App 并提示「此版本不支持自定义应用」。

### App Store 构建不带自定义 App

`packageHas('customApps')` 为 false 时，不能安装、运行自定义 App，也不能供角色使用；不拉审核名单和目录，不发举报。应用管理保留，里面只有[内置应用的停用与启用](./builtin-app-toggle.md)。

从网页版、安卓包或 TestFlight 版的备份带来的 App、它们的数据、授权和开关、桌面上的格子和组件都原样留着、照常进出备份，换回那几个版本照常可用。TestFlight 版直接更新成商店版时同样如此。这份构建里没有卸载自定义 App 的入口，它们的占用在「存储用量」里仍算在「自定义 App」一行。

## iOS 包不带的功能

| 功能 | 原因 |
|---|---|
| 彼方 · 邮局 / 漂流瓶 | 用户之间互相可见的内容。审核指南 1.2 要求过滤、举报、屏蔽和公开联系方式，现有手段只有「踩」 |
| 彼方 · 信号坠落处诗集 | 同上，且活动已结束 |
| 网易云音乐音源 | 非官方接口播放有版权的音乐（5.2.3）；改用本地导入的音频 |
| 小红书自由活动、小红书图库 | 用用户的登录凭据在第三方平台自动发帖评论，无官方接口（5.2.2） |
| 哔哔的微博接入 | 同上；哔哔本体保留 |
| 美化投稿 | 投稿有作者账号，但没有删除账号的途径（5.1.1(v)）；凭码领取与装扮库浏览保留，装扮库补举报入口 |
| 打赏入口（赞赏码） | 给开发者的打赏须走应用内购买（3.1.1） |
| 主屏图标编辑器 | 注入网页图标对原生应用无效 |
| 没过审的自定义 App（导入文件、安装、运行） | 没人看过的包外代码，宿主没法为它负责（2.5.2、4.7）；过审的照常装、照常用，见上文「自定义 App 只认过审的」 |
| 带敏感内容标签的自定义 App（浏览、安装、运行） | 审核时标为成人、血腥猎奇或其他敏感内容的版本，按没过审处理；见 [`custom-apps.md`](./custom-apps.md)「敏感内容标签」 |
| 协同工作「App 制作」、应用管理「下载开发文档」、应用内送审（应用市场的「我的送审」和「App 制作」预览里的「送审」） | 做出来的都是没过审的包，装不上；手里也就没有可送审的包，审核后端和中转同样不接受 iOS 包的来源 |
| 使用帮助「问题反馈」（浏览和发布官方社区论坛的内容）、它的新回复横幅（只有 App Store 构建不带） | 显示用户发布的内容，又要用 Discord 登录，在审核里有风险（1.2、4.8），首次上架不带；TestFlight 构建带，1.2 要求的过滤、举报、屏蔽和联系方式都有，见 [`community-feedback.md`](./community-feedback.md#ios-审核要求)。没有这一页时，常见问题和 Sully-11 仍指去官方 Discord 社区 |
| 整套自定义 App（只有 App Store 构建不带） | 运行包外代码的小应用在审核里风险最高（2.5.2、4.7），首次上架不带；TestFlight 构建照上面几行处理，见「App Store 构建不带自定义 App」 |

这些功能在网页版和安卓包里不受影响。

### 新增一项按构建区分的内容时改哪里

功能、App 和文字各有一处登记，其他地方都从它推出：

| 要加的东西 | 改哪一处 |
|---|---|
| 部分构建才有的功能 | [`utils/iosPackage.ts`](../utils/iosPackage.ts) 的 `PACKAGE_FEATURES` 加一个名字，用 `packageHas(名字)` 判断。默认 iOS 包两份构建都不带；只有 App Store 构建不带的，另加进 `TESTFLIGHT_FEATURES` |
| 部分构建才有的 App | 照常写进 `constants.tsx` 的 `ALL_APPS`，再在同文件的 `APP_FEATURES` 登记它属于哪个功能。桌面和应用管理的清单、快捷导航、能不能打开（`isAppInPackage`）、分享来的模板组件怎么处理（`LAUNCHER_WIDGET_OMITTED_APPS`）都由它推出 |
| 只给这种 App 用的世界书场景 | `utils/worldbookSceneEditing.ts` 的 `SCENE_APPS` 登记场景属于哪个 App。不带时场景收进「其他」一行，不单列名字 |
| 能走官方中转的功能 | `utils/relayFeatures.ts` 的 `RELAY_FEATURES`。设置里的开关、打开前的提醒、十一号的设置摘要和使用统计都取自它 |
| 手册里只对部分构建成立的页、区或行 | 标「构建：<功能名>」；没登记成功能、只在网页版才有的写「网页版」，网页版和安卓包都有的写「非 iOS」（[手册](./sully-11-handbook.md)开头） |
| 更新说明 | `apps/FAQApp.tsx` 的条目写 `mentions`，列出说明页提到的功能，这份构建少一项就整条不列；说明页与 `mentions` 对不上时 `utils/iosPackageWording.test.ts` 会挂。只想去掉其中一条的，不写静态页，改用 `highlights`，条目按 `packageHas` 取舍，和启动公告共用（例：`utils/releaseV325.ts`） |
| 平台相关的提示 | 见下一节 |

`packageHas` 在运行时判断，不带的代码和文字仍在包里，只是不显示。直接写 `IS_IOS_PACKAGE ? … : …` 的分支，打包时会去掉用不到的一支。

### 平台相关的提示从哪里取

安装包（iOS 与安卓）里没有浏览器、标签页和刷新，数据在 App 自己的存储里；iOS 包另外不提安卓（审核指南 2.3.10）。

- 「系统 / 浏览器」「设备 / 浏览器」「重新打开 App / 刷新页面」、会让本机数据一起消失的操作（iPhone 是删除 App，安卓是卸载或清除应用数据）和「去哪里打开某项权限」取自 [`utils/platformWording.ts`](../utils/platformWording.ts)，不在各处另写三元。权限提示分三种：iPhone 的「设置」、手机的应用设置、浏览器设置。
- 只在一处出现、或安装包和网页版整句意思就不同的，用 `IS_PACKAGED_APP` 就地分写。只有 iOS 包才成立的（苹果推送、「使用 App 期间」）用 `IS_IOS_PACKAGE`。
- 会打进 Worker 的文件不能引用平台判断，由界面把 `IS_PACKAGED_APP` 传进去，见 [`dev-debug.md`](./dev-debug.md)。
- 网页版不再细分桌面和手机浏览器。
- 守卫是 `utils/platformWordingScan.test.ts`：按语法树扫描前端源码（不含 `worker/` 和只在构建、测试时用的目录），对 TestFlight、App Store、安卓三种构建各走一遍，安装包看得到的文字里出现「浏览器」「地址栏」「标签页」「刷新页面」，或 iOS 包看得到的文字里出现「安卓」「APK」就会挂。新文件不用登记。确实要提到的写进同文件的豁免表并写明原因，这张表只许减少。

### 各项的闸落在哪里

- 使用帮助的功能目录、检索和给 Sully-11 的资料由 `utils/sullyHelpDesk.ts` 按手册里的「构建：」标记过滤，`utils/sullyHelpDesk.package.test.ts` 钉住。少一项功能时到手册里补标记。
- 给美化作者和模型看的说明对所有构建是同一份，用不提自定义 App 的叫法：系统样式里状态栏图标写「应用生成中图标」，白框说明里 `data-pill="app"` 写「应用生成」。装扮预览的「应用快捷方式」样例在 App Store 构建里没有（`utils/chatPreviewFixtures.ts`），备份带来的旧卡片在「选择元素」里照样有名字；复制给 AI 的白框说明不列 `app_shortcut_card` 和 App 消息下的「打开」按钮的用法，`.sully-chat-app-open` 只在选择器总表里保留类名。
- 组件库在 iOS 包里不列「TA 在听」：它要角色有音乐资料，资料只在网易云的角色页里生成。从网页版带来的已摆好的组件和资料照常显示。
- 「自定义网络代理」的说明在 iOS 包里去掉小红书和音乐。
- 常见问题第 1 条在安装包里只讲白屏和无响应：安装包不需要打开网页，网络代理工具那段说法也不适合出现在商店版里。
- 粘贴小红书分享链接仍会变成卡片：卡片内容取自分享文案和公开链接，不用登录凭据。解析失败时的提示在 iOS 包里不提小红书配置。
- 小红书没有统一的启用判断，闸在配置的来源处：`gateXhsForPackage`（`utils/xhsMcpConfig.ts`）让界面、提示词、聊天工具和云端快照读到的小红书配置一律是关闭，存储和备份导出用原值。新增直接读 `os_realtime_config` 的地方也要过这道闸。
- 邮局、诗集、微博、网易云、美化投稿的闸在各自的请求出口和「是否已接入」的判定处；彼方的房间用 `vrRoomInPackage`（`utils/vrWorld/constants.ts`）。
- 问题反馈的闸是 `canUseFeedback`（`utils/community/forum.ts`，`packageHas('communityFeedback')` 加官方来源），使用帮助的标签、常见问题第 7 条、给 Sully-11 的说法和启动检查都看它；新回复横幅在 `components/PhoneShell.tsx` 里另按 `packageHas` 不挂载。
- 自定义 App（[`custom-apps.md`](./custom-apps.md)）的入口在 TestFlight 构建里都开着：应用管理在桌面上，拉审核名单，安装链接和通用链接都能进链接安装，启动时照常提示「上次未正常退出」，冷启动快照报安装数。闸用 `packageHas('unreviewedCustomApps')`、`packageHas('restrictedCustomApps')` 和 `packageHas('customAppMaker')` 判断，落在这几处：
  - 安装：`installCustomApp`（`utils/customApps/installed.ts`）在写库之前现拉一次名单，不在「过审」里就拒装并给出「此版本仅支持安装通过审核的应用」；拉不到名单也拒装。不用本机存的那份，那份可能是撤销之前的。
  - 运行：`checkCustomAppBeforeLaunch`（`utils/customApps/reviewSync.ts`）照常限时拉名单，拉不到用本机存的；一份名单都没有、核对失败或不在「过审」里，运行页不启动 App 的代码，只显示「此版本仅支持运行通过审核的应用」和返回。撤销的照常弹撤销提示，但没有「继续作为未审 App 使用」，只有「导出数据并停用」和「返回」；在网页版点过的「继续使用」在 iOS 包里不算数。
  - 带敏感内容标签的版本：本机记成未审（`reviewSourceOf`），安装和运行因此走上面两道闸，拦下时的文案换成「此应用包含敏感内容，不支持在此版本中使用」；链接安装在下载之前就拦（`installLink.ts`）；应用市场滤掉带标条目（`apps/AppMarketApp.tsx`）。
  - 桌面只画过审的 App 的图标，没过审的格子按「数据往返无损」原样写回。
  - 「能不能打开」是同一道判断 `canOpenCustomApp`（`utils/customApps/installed.ts`）：停用的打不开，iOS 包里没过审（含带敏感内容标签）的也打不开。除了桌面图标和运行页，它还管着：私聊里 App 消息下的「打开」按钮不画（`customAppOpenButton`）；已经在桌面上的这个 App 的组件原位显示「应用不可用」占位（停用的显示「应用已停用」，`customAppWidgetState`）；整理模式的组件库不列它的组件（`customAppWidgetKinds` 的 `openable`）；应用管理里它的「打开」不可用。
  - 制作器：协同工作不列「App 制作」，备份恢复来的这类作品只能预览，安装按钮被校验报错挡住；`openAppManagerToInstall` 一开头就返回。

  从网页版备份恢复来的没过审的 App 和它们的数据照常留在库里、照常进出备份，导回网页版照常可用。`utils/customAppsPackageGate.test.ts` 钉住。

  过审的 App 在 iOS 包里接口和网页版一样，选取图片、识图、语音合成和播放声音照常可用，没有另加的闸。选图弹窗里的「选择图片」拉起 WKWebView 的文件输入框，从相册选图走系统选择器、不申请读相册；网页容器设了播放不需要用户点按，声音不靠打开 App 时的静音解锁；iPhone 上网页改不了 `<audio>` 的音量，`volume` 不起作用。联网也照常可用：请求登记在包里、随包过审，由宿主走原生网络请求（`CapacitorHttp`）发出，不受跨域限制；目标提示和带填值的确认同网页版。联网代理只为绕开网页的跨域限制，iOS 包用不上，它的设置和一键部署不出现，从网页版备份带来的代理设置留在本机不使用。细节见 [`custom-apps.md`](./custom-apps.md)「平台」。
- 自定义 App 整套（App Store 构建），闸用 `packageHas('customApps')`，`utils/customAppsStoreBuild.test.ts` 钉住：
  - 「能不能打开」：`canOpenCustomApp` 一律为 false。桌面不画图标，桌面组件画「应用不可用」占位、不进组件库，私聊里的「打开」按钮不画；快捷方式和状态不进私聊、群聊和云端快照的提示词，角色发起的快捷方式不落卡片，已有的卡片按钮不可用。
  - 运行页：`isAppInPackage` 不让进；`checkCustomAppBeforeLaunch` 另有一道，直接拦下，不拉名单，也不拿本机存的旧名单改写库里的来源和授权。
  - 安装：`installCustomApp` 和 `fetchReviewedCustomAppPackage`（`installLink.ts`）一开头就拒绝；`openAppManagerToInstallLink`（`context/OSContext.tsx`）收到安装链接时只弹一句提示。
  - 联网：审核名单、目录、举报三个请求出口（`reviewList.ts`、`catalog.ts`、`report.ts`）不发请求。App 的调模型、识图、朗读、联网和写入都由运行页代做，不运行就都没有。
  - 应用管理：默认导出换成只有内置应用开关的一页（`apps/AppManagerApp.tsx`）。
  - 应用市场：桌面、快捷导航都没有它，也打不开；存着的桌面位置原样留着。
  - 启动时不提示「上次未正常退出」（`takeCustomAppRunning`）；冷启动快照的安装数报 0；十一号的设置摘要写「此版本不支持自定义应用」。
- 音乐 App 在 iOS 包里只有本地导入的音频，见 [`local-music.md`](./local-music.md)。
- 公开装扮库的举报入口见 [`beauty-share.md`](./beauty-share.md)。读者给作者的留言（Repo）经人工审核后才转交，iOS 包保留。

### 内置剧情预设

内置剧情预设「夜班放映室」在 iOS 包里保留全部条目，只把相处场景的镜头轴默认放在 M0（含蓄，关键处切镜）；网页版和安卓包默认 M1。

- 预设里接触轴管日常身体距离，余波轴管事后留痕，只有镜头轴决定相处场面写到多细。审核包的默认内容不宜带「把场面完整写出来」的指令（审核指南 1.1），所以只收这一轴的默认值。
- M1、M2 两档照常保留。内置预设只读，复制一份后在自己的预设里开关条目即可换档。
- 已保存的剧情带着自己的预设快照，从网页版导入的剧情和用户自己的预设原样使用，不经过这道默认值。
- 实现是 `tightenNightScreeningForIosPackage`（`utils/storyTheater.ts`），按条目 id 改默认。预设正文更新后镜头轴的 id 或档位有变化，`utils/storyTheaterIos.test.ts` 会挂，两处一起改。

### 数据往返无损

用户把数据从网页版迁到 iOS 包，在 iOS 包里正常用一段时间，再导回网页版，这些功能的数据要和迁过来时一样：不清掉、不改写、不标记结束、不重排、不截断。iOS 包里只是没有入口、不生效。

做法是读的时候在内存里做一份视图，写的时候以存储里的原值为底，只合并用户这次真正改动的部分，看不到的条目原位保留。不靠「iOS 包里不让保存」来回避。闸在网页版和安卓包里走原来的代码路径。

| 数据 | 保存时怎么保留 | 实现 |
|---|---|---|
| 桌面图标顺序 | 小红书两个 App 和没过审的自定义 App 留在存储顺序里原来的格子上 | `launcherOrderForSave`（`utils/packageHiddenEntries.ts`） |
| 桌面坐标布局 | 小红书两个 App 和没过审的自定义 App 带着原来的页号和格子写回存储，回到网页版优先占回原位 | `mergeLayoutForSave`（`utils/launcherLayout.ts`） |
| 桌面底栏 | 看不见的 App 留在存储里原来的位置 | `dockForSave`（`apps/Launcher.tsx`） |
| 悬浮球快捷导航 | 只写改动的那一格，其余格子按存储原值写回 | `setNavigationBallSlot`（`utils/navigationBall.ts`） |
| 音乐播放队列 | 网易云歌留在原位置，本地歌那几格换成现在的；没在放本地歌时仍指向原来那首 | `saveState`（`context/MusicContext.tsx`） |
| 哔哔接话任务 | 挂在微博帖子上的任务不因「帖子看不到」被标记结束 | `prepareFriendFeedEmotionTask`（`utils/friendFeedEmotion.ts`） |
| 彼方自动活动排除项 | 「恢复全部可去」不清掉邮局的排除项 | `VRActivityRestrictions`（`apps/vrWorld/VRActivityPicker.tsx`） |
| 实时感知里的小红书配置 | 保存时不写这两项；存储与备份导出用原值 | `gateXhsForPackage`、`updateRealtimeConfig` |

从没保存过桌面顺序的用户，在 iOS 包里第一次重排后，小红书两个 App 回到网页版时排在末尾：存储里本来就没有它们的位置可以保留。桌面坐标布局同理，第一次在 iOS 包里整理桌面时存储里还没有它们的坐标，回到网页版后它们补到从第一页起的第一个空位。

新增「按这份构建过滤列表再保存」或「看不到就当失效清理」的代码时按同样的方式处理，并在 `utils/iosPackageRoundTrip.test.ts` 或对应功能的 iOS 测试里加一条往返用例。

保留并在提审备注里说明的：麦当劳、瑞幸点单。两者接的是品牌官方开放平台，用户使用自己申请的令牌，购买的是实物商品（3.1.3(e) 不要求应用内购买）。若审核要求品牌授权证明，退路是改为由用户在通用 MCP 设置里自行添加。

## 官方包识别

安卓靠核对安装包签名证书，iOS 对应核对「开发者团队编号 + 应用包名」，由一个原生插件读出后与代码里登记的官方值比对。自行构建或重新签名的包团队编号不同，照常显示来源提示；官方包不显示。原生插件是 `ios/App/App/AppIdentityPlugin.swift`，团队编号取自钥匙串默认访问组的前缀，随实际签名变化。官方团队编号登记在 `utils/deploymentSource.ts`，是在真机上由这个插件读出来核对过的值。

官方 iOS 包可以用官方中转（「大陆连接优化」），能开的有主动消息 2.0、点单、搜索与笔记，不列小红书和网易云。中转服务端按请求来源放行（`infra/amsg-relay/relay.py` 的 `ALLOWED_ORIGINS`），名单里有 iOS 安装包的来源 `capacitor://localhost`；重新签名的包来源相同，服务端分不出来，由客户端按团队编号挡下。

中转令牌对应 Discord 账号，中转按账号记每日流量，所以隐私清单和后台的隐私标签申报「用户 ID」：关联身份、不用于跟踪、用途为 App 功能。按账号记的流量字节数和请求次数只用于限额，不描述用户在 App 里做了什么，不另报「使用数据」；「其他使用数据」那一项已按使用统计申报为不关联身份，改成关联会让标签误称统计数据关联身份。

## 使用统计

原生包（iOS 与安卓）参与使用统计，见 [`analytics.md`](./analytics.md)。只有被识别为官方包的才上报：统计地址随 `.env.capacitor` 提交在仓库里，自行构建的包不应把数据发到官方统计。首次上报前向用户展示一次告知弹窗。唯一不受开关和弹窗控制的是美国区正式版里求助卡片出现的次数，见 [`analytics.md`](./analytics.md#求助卡片)。页面打开耗时不在原生包里上报，安装包从本机读页面，和网页版不可比。苹果后台的隐私标签与隐私清单一致，统计申报四类，都不关联身份、不用于跟踪、用途为分析：产品交互、其他使用数据、粗略位置（统计服务器按截短后的 IP 记到国家或地区）、其他诊断数据。隐私政策写明。

## 提审需要的材料

- 应用内可打开的隐私政策与用户协议，以及后台填写的网址。隐私政策的事实依据是 [`data-flows.md`](./data-flows.md)。
- `Info.plist` 权限用途说明：相机、麦克风、语音识别、使用期间定位、存入相册、健康数据（应用只读取，写入那条是上传时的要求，见 [`ios-screen-time-health.md`](./ios-screen-time-health.md#读取范围)）。从相册选图走系统选择器，不申请读相册；定位只申请使用期间。
- 开发区域与本地化只声明简体中文。应用进程里的系统界面跟这个声明走，显示中文：网页里长按出现的拷贝菜单、文件输入框弹出的「照片图库 / 选取文件」菜单。由系统另起进程画的界面跟手机的系统语言走：权限弹窗的标题和按钮、分享面板、文件选择器；用途说明是我们写的，始终是中文。网页里的 `navigator.language` 和不写地区的日期、数字格式也跟系统语言走，不跟这个声明。（模拟器把系统语言设为日语时实测）
- 隐私清单 `ios/App/App/PrivacyInfo.xcprivacy`：收集的数据见「使用统计」和「官方包识别」里的官方中转，共五类：用户 ID（中转，关联身份，App 功能），产品交互、其他使用数据、粗略位置、其他诊断数据（使用统计，不关联身份，分析）；故障类事件（崩溃兜底页、加载超时、数据库故障等）走使用统计，所以报「其他诊断数据」。App Store Connect 的「App 隐私」按同一份填，两处一起改；需要申报理由的系统接口只有文件时间戳（`C617.1`，来自 `@capacitor/filesystem`，该插件没有自带清单）。新增 Capacitor 插件时重新核对这几类接口。读者给作者的留言（Repo）符合苹果的可选披露条件（不常用、非主要功能、表单显示用户自己填的署名、每次提交都要勾选同意），不申报；这几个条件有变化就改为申报「其他用户内容」。问题反馈发到 Discord 的文字、图片和日志没有申报：只有 TestFlight 构建带它，隐私标签只在商店页显示；App Store 构建要带时，先在清单和后台补上「客户支持」与「照片或视频」，关联身份、用途为 App 功能。健康数据不申报：项目方不接收，经用户同意后只发给用户自己配置的模型服务商和自己的 Worker，和聊天内容同一口径。
- 出口合规：`Info.plist` 里 `ITSAppUsesNonExemptEncryption` 为 `false`，上传构建后不用再答加密问卷。安装包里的 pdf.js 和 zip.js 各带一份用 JavaScript 实现的标准加密算法（打开加密 PDF、WinZip AES），属于「系统之外的业界标准算法」这一档；按苹果的要求，这一档只有在法国区 App Store 上架时才需要提交法国的加密声明。应用目前只走 TestFlight 内测，所以不需要材料。将来若在 App Store 上架，且上架地区包含法国，先补这份声明，再决定这个键是否还能保持 `false`。
- 审核演示入口：应用需要用户自带模型接口，审核人员无法自备。「设置 → API 配置 → 对话」里的「演示模式」给私聊和大部分 App 提供事先写好的示例内容，由随包的假模型在本机作答，不联网。要用户另接服务才能运行的功能（语音合成、独立识图、记忆宫殿的向量整理、MCP 工具、点单、第三方自定义 App）没有示例。覆盖范围、实现与取舍见 [`fake-llm.md`](./fake-llm.md#应用内演示模式)。它是所有还没接模型的用户都看得到的普通入口，位置在提审备注里写明。
- 通知权限在用到时申请，不在启动时申请：角色约好稍后发消息、要排本地通知时才问（`utils/chatParser.ts`）。
- 上架地区包含美国时，先完成求助卡片的待办：在 friedsully 主域名公布做法说明、安排每年公布出现次数等，见 [`in-use-notices.md`](./in-use-notices.md#上架美国区之前要做的)。

## 推送

iOS 的 WKWebView 没有 Service Worker 和 Web Push，iOS 包的主动消息通知走苹果的原生推送（APNs）：用户自己的 Worker 把通知加密后发给官方的转发点，转发点用开发者账号的推送密钥交给 APNs，手机上的通知服务扩展解密后显示。转发点和苹果只经手密文。链路、取舍、转发点的部署与待验证项见 [`ios-native-push.md`](./ios-native-push.md)。

- 原生推送是默认，iOS 15 及以上通知显示角色头像（头像存在本机，不经过推送）。Bark 等第三方推送 App 仍可选，由用户自己的 Worker 发给对应服务器，正文不加密。
- 仓库里的 `utils/nativeAmsgPush.ts` 按 FCM 编写，FCM 需要设备连接谷歌服务，现有的安卓包和 iOS 包都不走这条，见 [`capacitor-fcm-tiao.md`](./capacitor-fcm-tiao.md)。

## 状态栏与键盘

iOS 包按 iOS 全屏 PWA 处理：`isIOSStandaloneWebApp()`（`utils/iosStandalone.ts`）在 iOS 包里恒为真。两者都常驻系统状态栏、没有地址栏，安全区、键盘避让、应用自带状态栏的默认显隐共用一套逻辑；WKWebView 不报 `display-mode: standalone`，所以按构建认。

- **状态栏用系统的**。应用自带的时间电量条默认隐藏，用户在外观里显式选过的照旧。系统状态栏的字色不设置，由系统按底下的颜色自动切换（iOS 26 模拟器上深色底显示白字、浅色底显示黑字）。启动时隐藏系统状态栏、改字色那几步只在安卓包里做；`setOverlaysWebView` 在 iOS 上没有实现，调用会抛错。
- **键盘弹出时整个网页窗口缩短**：`capacitor.config.json` 的 `Keyboard.resize` 是 `native`（这个选项只对 iOS 生效）。`body` 模式只改 body 的高度，会被样式里的 `min-height` 撑回去，网页可视区也不变矮，输入框整个压在键盘下面。`native` 模式下可视区跟着变矮，全屏 PWA 的「应用高度跟随可视区」直接生效。
- **键盘浅色、窗口底色白色**：网页声明的配色方案是浅色，Safari 里键盘因此是浅色，`Keyboard.style` 也写 `light`，两边一致（这个选项也只对 iOS 生效）。WebView 缩短后，键盘底部地球仪和麦克风那一排是半透明的，透出来的是原生窗口的底色；窗口默认没有底色、显示成黑色，第三方输入法下尤其明显，所以在 `AppDelegate` 里把窗口底色设成白色。
- 回归守卫在 `utils/iosPackageShell.test.ts`。

## WebKit 残留的临时文件

网页每次用 `createWritable()` 往私有文件区（OPFS）写文件，WebKit 都先在 App 的 `tmp/com.apple.WebKit.Networking/` 下写一份同样大小的 `FileSystemWritableStream*` 副本。写完关闭、连正式文件也删掉以后，这份副本仍然留着。文件选择器选中的文件也会被拷到 `tmp/WKFileUploadPanel-*`，用完同样不删。2026-12 真机实测：这些文件放了 3 天、经过多次冷启动都还在，系统也没有清理，计入设置里的「文稿与数据」。备份导出、云端下载都会写 OPFS，所以每做一次就多占一份和备份一样大的空间。

网页碰不到 `tmp`，所以由 `AppDelegate` 在冷启动时删掉这两类文件。这个时候页面还没开始运行，不会有正在写的流，也不会有正在读的选中文件。从后台切回前台不清，残留留到下次冷启动。回归守卫在 `utils/iosPackageShell.test.ts`。

App 容器里有哪些文件、各多大，可以用 `xcrun devicectl device info files --device <设备> --domain-type appDataContainer --domain-identifier com.friedsully.os` 查看。TestFlight 装的包也能列出来，不需要装开发版。

## 自动备份与「文件」App

iOS 包定期把整合备份写进 `Documents/自动备份`，只留最近几份，细节见 [`auto-backup.md`](./auto-backup.md)。

- `Info.plist` 打开了 `UIFileSharingEnabled` 和 `LSSupportsOpeningDocumentsInPlace`，`Documents` 出现在「文件」App 的 我的 iPhone › 糯米机 里，用户可以直接拷走或在导入时选中。
- 原生插件 `ios/App/App/AutoBackupPlugin.swift`（页面里叫 `AutoBackup`，在 `MainViewController.swift` 注册）提供可用空间、建文件夹并排除出 iCloud 设备备份、`beginBackgroundTask` 续时三样；写文件用 `@capacitor/filesystem`。
- 网页数据（IndexedDB 等）在 WKWebView 里拿不到持久化许可，存储用量面板和存储空间组件里原来的「持久化许可」在 iOS 包里换成自动备份的状态。

## 后台音频

`Info.plist` 的 `UIBackgroundModes` 开了 `audio`，本地音乐切到后台或锁屏后继续播放。原生侧不设置 `AVAudioSession` 的类别：网页音频的会话由 WebKit 自己管理，应用设置的类别对它不生效，还可能打断正在播放的声音。

## 灵动岛

通话期间在灵动岛和锁屏显示「通话中」，见 [`ios-live-activity.md`](./ios-live-activity.md)。

## 震动

iPhone 的网页内核不支持 `navigator.vibrate`。iOS 包启动时把它接到原生触感（`utils/iosHaptics.ts` 与 `ios/App/App/NativeHapticsPlugin.swift`），页面里照旧调用 `navigator.vibrate`。手机马达只能「敲一下」，振动模式里每段「震」换成一下触感，按时长分轻、中、重，停顿照原样排开。用户在系统设置里关了「系统触感」时不震。

## 调试工具

设置「关于」里有一行「调试工具」，点「打开」调出调试面板，只在 iOS 安装包里显示。打开后只在这次运行有效，重启 App 收起。iOS 包不认网页版「连点版本号 5 下」的手势：审核指南 2.3.1(a) 不允许隐藏、未写明的功能，入口要看得见，并在提审备注里写明位置。面板只有本机的诊断开关、日志记录和假模型切换，不下载代码，也不会让上文停用的功能生效。

## 首次启动确认页

实现与判定规则见 [`legal-consent.md`](./legal-consent.md)。

新安装的用户在所有平台上看到：成年确认、隐私政策与用户协议、对话对象是 AI、聊天内容发往用户自己配置的服务商。已有用户不重新确认。

内置角色 Sully 的人设不暗示背后有真人操作，与这一页的「对话对象是 AI」保持一致。

## 年龄信号

商店地区在清单里（目前只有澳大利亚）时，过了首次启动确认页还要向系统请求年龄段，经苹果核实的成年人才能进入应用。清单外的地区不调用这个接口。判断规则、加地区的办法和测试方法见 [`age-signal.md`](./age-signal.md)。

打包前的待办：在开发者后台 `com.friedsully.os` 的 App ID 上手动打开 Declared Age Range 能力，对应的签名权限 `com.apple.developer.declared-age-range` 已写在 `App.entitlements`。打包脚本带 `-allowProvisioningUpdates`，可能会自动开好，没有实测；没开时签名会失败。上架澳大利亚之前还有一项真机确认，见 [`age-signal.md`](./age-signal.md#上架澳大利亚之前要做的)。

## 使用过程中的提示

前四项只在 iOS 安装包里生效，网页版和安卓包不带，实现见 [`in-use-notices.md`](./in-use-notices.md)。

- **AI 标识**：内置聊天主题的输入框占位文字写明对方是 AI。它常驻可见，又不出现在气泡上，截图里不显眼。商店地区是韩国时这一句显示为韩语，对应韩国《人工智能基本法》的事先告知要求。用户自己导入的美化可以改掉输入框外观，那是用户的选择。
- **自伤求助信息**：只在本机匹配用户自己发出的、表达自伤或轻生的说法，口头禅不算。意图明确时在聊天记录之外显示一张可关闭的求助卡片，只是倾诉绝望时给一行轻提示（美国区同样给卡片），都不进聊天记录、不发给模型。热线按 App Store 商店地区显示，可手动改；设置里的「心理援助」随时能看到。美国区的正式版上报卡片出现的次数，不受使用统计开关控制，TestFlight 包不报。不交给模型判断，是为了结果确定，也不往角色提示词里加东西。
- **连续使用提醒**：连续使用每满 2 小时弹窗提醒一次，默认开启，设置里可以关。依据是《人工智能拟人化互动服务管理暂行办法》第十八条；用弹窗是因为点掉即消失，不在聊天记录里留痕。
- **发送前同意**：把内容发给某家模型服务商之前先弹确认卡，写明发送什么、发到哪个域名，按域名记一次，可在「设置 → 模型服务商」撤回（审核指南 5.1.2(i)）。手机直接发出的和交给主动消息 Worker 代发的都要先有同意；不再同意时清掉云端存的模型凭据。
- **反馈与联系方式**：设置里的反馈入口、隐私政策和用户协议统一写 `legal@yukine.cc`，运营方署名「糯米机开发组」。

## 屏幕使用时间与健康数据

生活记录可以读取 Apple 健康的睡眠、步数、活动消耗和体能训练，经用户单独同意后把摘要发给角色；打包的账号要在 App ID 上打开 HealthKit 能力。角色锁住用户选定的 App 还在计划中。实现、审核风险与退路、要申请的权限与包名见 [`ios-screen-time-health.md`](./ios-screen-time-health.md)。

其他原生能力（小组件、闹钟、灵动岛的更多用法、来电等）和更多设备（iPad、Mac、Apple Watch）的后续方向记在 [`plans/apple-platforms-roadmap.md`](../plans/apple-platforms-roadmap.md)。

## 模型请求的跨域

iOS 包的模型请求不走原生网络通道，和网页版一样直接从网页发。

页面来源是 `capacitor://localhost`。在同一台模拟器里，用 iOS 包和 Safari 里的普通 https 网页对 15 家常见服务商（OpenAI、Anthropic、DeepSeek、Gemini、OpenRouter、硅基流动、Moonshot、通义、智谱、xAI、Groq、Mistral、火山方舟、MiniMax、Together）各发模型列表和对话请求，结果逐项一致；服务端对两种来源的预检和响应头也相同。两边一起失败的几项，是服务商在 401 报错里不带跨域头，带有效 Key 时不受影响。

只按来源放行的服务（例如官方中转，见上文「官方包识别」）会挡掉 iOS 包，这类要在服务端名单里加上 `capacitor://localhost`。`CapacitorHttp` 在 iOS 上可用，自定义 App 的联网请求走的就是它；模型请求将来真需要原生通道时可以照安卓的做法接。

## 真机验证清单

模拟器（iOS 26.4）上已经确认：自动备份写出、改名、保留份数和「文件」可见的标记（见 [`auto-backup.md`](./auto-backup.md)）、复制按钮、首启确认页与告知弹窗、演示模式聊天、备份导出拉起分享面板、本地音频的文件选择器、麦克风 / 语音识别 / 定位三条用途说明的显示、模型服务商的跨域（见上文）、系统界面语言（见「提审需要的材料」）、键盘弹出与收起时的布局。

还要装到真机上确认的：

- 键盘：真机上的键盘动画、切换输入法、收起后高度是否完全恢复
- 相机的权限弹窗与拍照（模拟器直接放行，不弹授权）；语音识别的实际转写
- 大备份导出的内存与配额。导出文件写在 `Library/Caches`，分享完成或取消后都不删除，下次同名导出覆盖
- 聊天图片保存、长按图片「存储图像」、分享面板里的存图是否正常弹出相册授权
- 后台音频：切到后台和锁屏后当前这首是否继续播放；在后台能否自动切到下一首（有用户报告 WKWebView 在后台起播下一首会失败，届时要么接受，要么改用原生播放插件）；锁屏控制条能否显示和操作；用过通话语音识别之后音乐是否正常
- 本地音频：大文件的存储配额
- 换一个团队重新签名后是否判为非官方
- 上传 TestFlight 后后台有没有隐私清单或推送权限相关的警告邮件
- 原生推送整条链路，清单见 [`ios-native-push.md`](./ios-native-push.md#还没验证的)
- 装扮库举报入口的复制按钮与邮件链接
- 自动备份，清单见 [`auto-backup.md`](./auto-backup.md#还没在真机上验证的)
- AI 标识：韩国商店账号登录时，私聊和群聊输入框显示「AI가 생성한 답변」，iPhone SE 上单行放得下
- 年龄信号，清单见 [`age-signal.md`](./age-signal.md#还没在真机上验证的)
- 求助卡片（设计见 [`in-use-notices.md`](./in-use-notices.md#求助卡片)）：
  - 读取商店地区时有没有弹出登录或权限窗口；模拟器、开发包、TestFlight 包和正式包各返回什么代码，与账号是否一致
  - 首次读取商店地区要多久。超过 1 秒时，商店是美国、系统地区不是美国的设备第一次会按其他地区处理
  - `isAppStoreRelease` 在模拟器、开发包、TestFlight 包里返回 false，在 App Store 下载的包里返回 true；调用时有没有弹出登录窗口
  - `tel:`、`sms:`、官网和国际目录链接是否由系统应用打开
  - iPhone SE 上键盘弹起时卡片能否滚到底
  - 打开旁白时，卡片出现是否念出第一句，点开轻提示后焦点是否落到卡片
  - 倾诉绝望的说法（「活着没意思」）在美国区直接出卡片，在其他地区出轻提示
- 读取 Apple 健康，清单见 [`ios-screen-time-health.md`](./ios-screen-time-health.md#还没在真机上验证的)
