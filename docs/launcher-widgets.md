# 桌面组件库

居家、手游、电子宠物和陪伴共用一张独立组件页，主屏左右横划或聚焦后按左右方向键进入。点右上角「＋」添加组件，点左上角「主页」或在边界向外划返回。初始显示时钟、音乐、角色和日程，未编辑时不写库。组件实例、照片和横竖屏排布保存在 `theme.homeWidgetPage` 下，与默认和动森主屏分开。组件种类、模板和 CSS 共用。删除模板会同步清理两处实例。外观预设的「桌面布局与组件」包含第二页，照片沿用原有的单独勾选规则。

默认皮肤和动森皮肤的主屏上，组件是网格里大于一格的那些块：时钟、角色卡、最近消息、照片、天气、热点……用户在整理模式里点左上角的加号打开组件库（照 iOS「添加小组件」的样子：搜索、推荐、按 App 列清单，点进 App 左右滑看它的每个组件和尺寸），可以加组件、给每个组件单独换尺寸和设置、移除组件；还可以导入自己写的模板组件，或者给内置组件写一段样式 CSS。

这份文档讲组件本身：有哪些、一个组件实例在主题里怎么存、各组件从哪取数据、模板组件的安全模型、组件样式、照片组件的图、导入导出。网格、摆放规则、整理模式的拖动和保存见 [`launcher-layout.md`](./launcher-layout.md)。

## 代码在哪

| 文件 | 内容 |
|---|---|
| `utils/launcherWidgetKinds.ts` | 内置种类表 `BUILTIN_WIDGET_KINDS`、条目 id 解析、自制模板并进种类表、各方向的可选尺寸 |
| `utils/launcherLayout.ts` | 布局纯函数；组件库的主题补丁 `addWidgetPatch` `removeWidgetPatch` `setWidgetConfigPatch` `removeCustomWidgetPatch`；使用统计的汇总函数 |
| `components/launcher/widgetRegistry.tsx` | 种类 → 渲染组件 |
| `components/launcher/widgetTypes.ts` | 组件的统一接口 `LauncherWidgetProps` |
| `components/launcher/builtin/` | 时钟、角色卡、日程、音乐、装饰图、月历 |
| `utils/launcherSquareImageMigration.ts` | 旧方图迁成照片组件（见下面「方图并入照片组件」） |
| `components/launcher/widgets/` | 其余内置组件（一个组件一个文件）和模板组件 |
| `components/launcher/WidgetCard.tsx` | 信息组件共用的卡片外壳、iOS 式抬头 `WidgetAppHeader`、App 主题色、头像、角标，和给组件样式用的类名 |
| `components/launcher/WidgetMeter.tsx` | 进度环、进度条（真实桌面画在 canvas 里） |
| `components/launcher/widgetData.ts`、`components/launcher/widgetData/<分区>.ts` | 取数 Hook |
| `utils/launcherWidgetData.ts`、`utils/launcherWidgetData/<分区>.ts` | 不碰数据库的纯计算和静态预览的示例数据 |
| `utils/launcherWidgetReads/<分区>.ts` | 组件专用的数据库读法（只取一行、只读索引键这类） |
| `components/launcher/WidgetGallery.tsx`、`components/launcher/gallery/`、`utils/launcherWidgetGallery.ts` | 组件库面板、详情页、实时预览，和分组、推荐、搜索、预览尺寸的纯函数 |
| `components/launcher/WidgetInstanceSheet.tsx`、`components/launcher/widgetFields/` | 一个组件的设置面板：尺寸、指定角色或群、图片、Spark 刷新方式、删除 |
| `components/launcher/CustomWidgetManager.tsx` | 自制模板的导入、复制、删除和多尺寸预览 |
| `utils/launcherWidgetTemplate.ts`、`components/launcher/TemplateWidgetFrame.tsx` | 模板的占位符词表、校验、渲染，和承载模板的隔离 iframe |
| `utils/customApps/widgets.ts`、`components/launcher/widgets/CustomAppWidget.tsx` | 自定义 App 自带的组件：登记的校验、文字位、种类表，和桌面上的组件 |
| `utils/launcherWidgetCss.ts`、`components/launcher/WidgetCustomCss.tsx` | 组件样式的作用域、可用选择器、校验，桌面上挂样式的地方和编辑器 |

## 组件清单

尺寸写成「宽x高」，单位是格，第一个是默认尺寸。组件库和设置面板的尺寸按钮用同一比例画出占格形状，设置面板高亮当前尺寸。卡面的上下沿和图标对齐，算法见 [`launcher-layout.md`](./launcher-layout.md#组件和图标对齐)：手机上 1x1 是 56px 的正方形，2x1 和 4x1 高 74px，2x2 是 150px 上下的正方形。排版要放得进这些高度；多行截断用 `line-clamp-*` 时不要再写 `block`，后者会让截断失效。竖屏一页 4 × 6 格，横屏 8 × 4 格；横屏放不下的尺寸在横屏下不出现。

分区（`app`）是组件在组件库里归属的 App：`AppID` 的取值，或 `system`（系统）、`custom`（自制）。同一个 App 下的组件按种类表的先后排在详情页里。「角色」= 可以指定角色（没指定时跟随当前聊天角色），「群」= 可以指定群聊。

| 种类 | 名字 | 分区 | 可选尺寸 | 可设置 | 显示的数据 | 点击 |
|---|---|---|---|---|---|---|
| `clock` | 时钟 | system | 4x2、2x2 | — | 当前时间、日期 | 无 |
| `weather` | 天气 | system | 2x2、4x2、4x4 | — | 实时感知里设置的城市的当前天气；4x2 加逐时，4x4 加未来几天 | 打开设置的实时感知 |
| `battery` | 电量 | system | 2x1、2x2 | — | 电量、是否在充电 | 无 |
| `todaySpecial` | 今天是什么日子 | system | 2x1、2x2 | — | 今天的节日，或距下一个节日几天 | 打开时光契约 |
| `imageTL` `imageTR` `imageWide` | 三张装饰图 | system | 2x2 / 4x2 | — | 外观设置里的 `tl` `tr` `wide` 槽位图 | 无 |
| `character` | 角色卡 | chat | 4x1 | 角色 | 头像、名字、末条私聊消息、未读数 | 打开聊天，指定了角色时先切到 TA |
| `chatShortcut` | 聊天快捷入口 | chat | 1x1、2x1 | 角色 | 头像、名字、未读数；2x1 另显示末条消息 | 进这个角色的聊天 |
| `chatPreview` | 最近消息 | chat | 2x2、4x2 | 角色 | 末条私聊消息和时间、未读数；没聊过时显示角色简介 | 进这个角色的聊天 |
| `chatDays` | 相识天数 | chat | 2x1、2x2 | 角色 | 从第一条私聊消息算起的天数、消息条数 | 进这个角色的聊天 |
| `unreadSummary` | 未读消息 | chat | 2x2、4x2 | — | 各角色的未读数一览和总数 | 点某一行进 TA 的聊天，点别处打开 Message |
| `schedule` | 今日日程 | character | 4x2 | 角色 | 角色今天的日程 | 打开全屏日程面板 |
| `charStatus` | 角色此刻 | character | 2x2、4x1 | 角色 | 当前日程项、情绪；4x1 另显示下一项的时间 | 进这个角色的聊天 |
| `charImpression` | TA 眼中的你 | character | 2x2、4x2 | 角色 | 角色对用户的印象：MBTI、一句总结、几个特质 | 进神经链接这个角色的印象页 |
| `palaceAnticipation` | TA 在期待 | memory_palace | 2x2、4x2 | 角色 | 记忆宫殿里正在期待的事 | 进这个角色的记忆宫殿 |
| `memoryNote` | 记忆便利贴 | memory_palace | 2x2、4x2 | 角色 | 置顶的记忆；没有置顶时每小时换一条回忆 | 进这个角色的记忆宫殿 |
| `lastCall` | 最近通话 | call | 2x1、2x2 | 角色 | 上一次通话的时间、时长、语音或视频 | 进电话并选好这个角色 |
| `groupLatest` | 群聊最新 | group_chat | 2x2、2x1、4x2 | 群 | 群名、末条消息 | 直接进这个群 |
| `phoneSnoop` | TA 的手机动态 | check_phone | 2x2、4x2 | 角色 | 查手机翻到的最新几条记录 | 进这个角色的手机 |
| `friendFeedLatest` | 哔哔新动态 | friend_feed | 2x2、4x2、4x4 | — | 最新 1 / 2 / 4 条动态、给用户的未读回复数 | 打开哔哔 |
| `dateResume` | 继续见面 | date | 2x2、4x2 | 角色 | 挂着的见面（含页面重开后[还原的那场](./date-leave-reminder.md#页面关掉后回到那一场)）：当时的立绘；否则「上次见面 X 天前」 | 切到这个角色打开见面，有挂起的见面时回到那一场 |
| `userCard` | 我的名片 | user | 2x1、2x2 | — | 用户的头像、名字、简介 | 打开档案 |
| `bankMonth` | 本月收支 | bank | 2x2、2x1 | — | 本月支出、收入、结余；2x1 只显示支出和结余 | 打开存钱罐 |
| `bankToday` | 今日预算 | bank | 2x1、2x2 | — | 今天的支出、日预算剩多少 | 打开存钱罐 |
| `bankGoals` | 存钱目标 | bank | 2x2、4x2 | — | 存钱目标的进度 | 打开存钱罐 |
| `journalLatest` | 交换日记 | journal | 2x1、2x2 | 角色 | 最新一篇的日期和开头，TA 回信了有标记 | 切到这个角色打开交换日记 |
| `studyProgress` | 学习进度 | study | 2x1、2x2 | — | 最近学的课程、当前章节、进度 | 打开自习室 |
| `trpgProgress` | 冒险进度 | game | 2x2、4x2 | — | 最近一局的标题、主题、HP/SAN/金币、地点、GM 最后一句 | 打开 TRPG |
| `novelLatest` | 正在写的书 | novel | 2x2、4x2 | — | 最近一本书的书名、最新一段的开头、合写角色 | 打开笔友会 |
| `songLatest` | 我们的歌 | songwriting | 2x2 | — | 最近一首歌的歌名、曲风、状态、合写角色 | 打开写歌 |
| `vrRecent` | TA 刚才在彼方 | vrworld | 2x2、4x2 | 角色 | 最近一张彼方活动卡、下次登入时间 | 切到这个角色打开彼方 |
| `vrMusicRoom` | 听歌房 | vrworld | 2x2 | — | 听歌房在放的歌、谁点的 | 打开彼方 |
| `vrGuestbook` | 留言簿 | vrworld | 2x2、4x2 | — | 留言簿最新几条 | 打开彼方 |
| `calendar` | 时光契约月历 | schedule | 竖屏 4x6，横屏 4x4 | 全部、跟随或固定角色 | 纪念日、角色约定与个人待办 | 打开对应分册或档案待办 |
| `anniversary` | 纪念日 | schedule | 2x2、2x1 | 固定纪念日或自动最近、独立图片、无图样式 | 小卡图优先，其次为纪念日图，无图可用纸笺或经典半透明 | 打开时光契约 |
| `taskList` | 待办清单 | schedule | 2x2、4x2 | — | 未完成的个人待办，按截止时间排 | 档案 → 生活记录 → 待办 |
| `hotNews` | 热点榜 | hot_news | 2x2、4x2、4x4 | — | 最近一次热点快照的前 3 / 4 / 8 条、更新时间 | 打开热点 |
| `askSully` | 问 Sully | faq | 1x1、2x1 | — | 固定文案 | 直达使用帮助的咨询台 |
| `photo` | 照片 | gallery | 2x2、1x1、2x1、4x2、4x4 | 图片 | 这个组件自己的一张图 | 没图时弹出选图，有图时打开这个组件的设置面板 |
| `charGallery` | TA 的相册 | gallery | 2x2、4x2、4x4 | 角色 | 角色相册里的照片，每到整点按顺序换下一张；宽尺寸下叠一行 TA 的评语 | 切到这个角色打开相册 |
| `apiUsage` | API 用量 | settings | 2x2 | — | 今天的调用次数、失败次数、Token | 打开设置的 API 调用记录 |
| `storage` | 存储空间 | settings | 2x1、2x2 | — | 本机已用空间、配额、是否持久化（iOS 包换成自动备份的状态） | 打开设置的「使用情况」页 |
| `music` | 正在播放 | music | 2x2 | — | 音乐播放状态 | 打开音乐；卡上的按键控制播放 |
| `charListening` | TA 在听 | music | 2x1、2x2 | 角色 | 角色此刻在听的歌（不显示远程封面）。iOS 包的组件库不列 | 切到这个角色打开音乐 |
| `sparkHot` | Spark 热帖 | social | 2x2、4x2 | 刷新方式 | 点赞最多的帖子 | 打开 Spark；手动刷新模式下右上角按钮刷新 |
| `roomTodo` | TA 的今日待办 | room | 2x2、4x2 | 角色 | 角色今天在小小窝里列的待办 | 切到这个角色打开小小窝 |
| `roomNote` | TA 的小纸条 | room | 2x1、2x2 | 角色 | 小小窝里最新一张纸条 | 切到这个角色打开小小窝 |
| `guidebookProgress` | 攻略进度 | guidebook | 2x2 | 角色 | 最近一局的好感变化、回合，结束了显示结局 | 打开攻略本 |
| `custom:<模板 id>` | 模板里的 `name` | custom | 模板声明的尺寸 | 用到角色类占位符时可指定角色 | 占位符换成的数据 | 打开模板 `open` 声明的 App |
| `capp:<App 标识>:<组件 id>` | 包里登记的 `name` | `capp:<App 标识>` | 登记的尺寸 | — | App 用 `sully.widget.set` 给的文字 | 打开这个 App |

都市人生、家园、小红书自由活动、小红书图库、世界书、特别时光、外观没有组件：前两个的存档单条记录只增不减、读一次代价大，家园也没有自己的桌面图标；小红书两个 App 不在 iOS 安装包里，图库的图都是外链；世界书是配置、没有随时间变的状态；特别时光的活动是写死日期的。同行、随行桌宠、生活记录、应用管理、空间管家和应用市场也没有自己的分区，个人待办以「待办清单」归在时光契约下。

在应用管理里停用的内置应用，它的组件不进组件库，桌面上已有的不画，实例和坐标留着，重新启用后回来，见 [`builtin-app-toggle.md`](./builtin-app-toggle.md)。自定义 App 停用时是原位画占位，见「自定义 App 的组件」。

不在组件库里出现的：三张装饰图。它们跟着各自槽位里有没有图，不另开实例，在整理模式里也不能移除。

聊天快捷入口、最近消息、角色此刻没有角色时显示「暂无角色」，点击打开神经链接。整理模式里点任何组件都不触发它自己的动作。

## 组件库界面

照 iOS「添加小组件」：底部面板，顶在屏幕高度 20% 处，露出桌面第一排；深浅色跟着系统主题的深色模式。

- **尺寸**：照 iOS 26 的截图量出来（iPhone 16 Pro，按 402pt 宽折算），数值写在 `WidgetGallery.tsx` 文件开头。主页不放关闭按钮，点面板上方露出的桌面关掉，系统返回也能关；子页的标题栏照旧有关闭按钮。推荐格的圆角取桌面组件卡片的 1.75rem，不取 iOS 的 22：格子比卡片圆角小，四角会露出垫在底下的壁纸。

- **主页**：搜索框（按组件名、App 名、说明匹配，不分大小写和全半角）、两列 4 个推荐预览（只挑 2x2，先看偏好表，不够按清单补，不挑自制模板）、按 App 列的清单（系统在最前，自制在最后，没有组件的 App 不出现）、最底下「管理自制模板」「组件样式」两个子页。
- **详情页**：这个 App 每个组件的每个可选尺寸各占一页，左右滑，标题和说明跟着当前页变；「＋ 添加组件」按当前页的种类和尺寸加到桌面。
- **预览用真组件、真数据**：`launcherWidgetComponent(kind)` 渲染，传 `editing` 让它点了不动作，外层整块 `inert`，推荐格的点击交给盖在上面的透明按钮（组件根元素本身是按钮，按钮不能套按钮）。组件按桌面一格的真实布局尺寸渲染再整体等比缩小，排版和桌面上一致，不用为预览另做一套；格子大小在打开组件库或转屏时量当前桌面的 `[data-launcher-grid]`。预览后面铺用户的壁纸，毛玻璃卡片放在纯色底上看不见。
- **只挂必要的预览**：详情页只挂当前页和左右相邻页，组件多的 App 不会一次跑十几个组件的取数。子页盖在主页上面，主页一直挂着，退回来时搜索词和滚动位置还在，代价是推荐区那 4 个预览也一直挂着。
- **返回**：子页的返回处理比关面板高一层，系统返回先退子页再关面板。

## 实例模型

### 条目 id

组件在布局里的 id 有两种写法：

- `widget:<种类>`：这种组件的默认实例。只有八个，就是 `LAUNCHER_WIDGET` 里那几个（时钟、角色卡、日程、音乐、三张装饰图、月历），它们按开关和槽位自动出现在桌面上。旧数据里还可能有方图的 `widget:image`，由迁移换成照片实例。
- `widget:<种类>#<后缀>`：从组件库加出来的实例，后缀是 5 位小写字母和数字（`newWidgetInstanceId`，撞上已有 id 就多加一位）。其余内置组件和所有模板组件都只以这种形式存在。

模板组件的种类是 `custom:<模板 id>`，所以它的条目 id 形如 `widget:custom:my-card#k3x9a`。解析时去掉 `widget:`，第一个 `#` 之前就是种类；模板 id 不允许带 `#` 和 `:`，免得解析错位。

### 主题里的字段

全部存在主题（`OSTheme`）里：

| 字段 | 内容 |
|---|---|
| `launcherWidgetInstances` | 以条目 id 为键的实例表，每项是 `{ config?: Record<string, string> }`。带 `#` 的键同时表示这个实例在桌面上；默认实例也可以有设置（比如默认角色卡指定角色），这时键不带 `#` |
| `launcherRemovedWidgets` | 被移除的默认组件 id 列表（音乐除外） |
| `launcherCustomWidgets` | 自制模板列表 |
| `launcherWidgetCss` | 组件样式 CSS |
| `launcherLayouts.<方向>.items[*].w / h` | 组件在这个方向上选的尺寸，只在不等于这个方向的默认尺寸时才写 |

尺寸存在布局条目上而不是实例上，是因为同一个组件在竖屏和横屏可以选不同的尺寸。等于默认尺寸时不写，以后调整某种组件的默认尺寸不需要迁移存量数据。

设置项：`charId`（指定角色）、`groupId`（指定群聊，没指定或群被删了退回第一个群）、`image`（照片组件的图，或纪念日小卡的独立配图，是图片池里的令牌）、`scope`（月历范围）、`anniversaryId`（固定的纪念日）、`style` 和 `showAvatars`（纪念日小卡的样式和是否显示双人头像）、`sparkRefresh` 和 `sparkInterval`（Spark 热帖的刷新方式 `manual` / `auto` 和自动刷新间隔的小时数，只显示缓存时两个键都不写）、`face`（显示大小，只有 `fill` 一个值，默认不写）。值都是字符串，`setWidgetConfigPatch` 每次整份替换 `config`。

### 显示大小

设置面板里的「显示大小」二选一：

| 选项 | 样子 | 存法 |
|---|---|---|
| 对齐图标（默认） | 上下沿、左右沿和图标对齐，见 [`launcher-layout.md`](./launcher-layout.md#组件和图标对齐) | 不写 `face` |
| 铺满格子 | 按所选宽高比铺满占格，手机上 2×2 比默认大约 16px | `config.face: 'fill'` |

- **给两种大小的原因**：桌面组件原来都是铺满格子的画法，改为与图标对齐后，有人更喜欢原来的大小。
- **只换外框**：卡片里的排版是同一套，按默认那种较小的尺寸排，铺满时更宽松。不为两种大小各留一套排版，否则每改一个组件都要改两遍。
- **「应用到全部组件」**（`setWidgetFacePatch`）把当前选项写给桌面上的全部组件，别的设置不动，横竖屏一起生效。它只改当时已有的组件，之后新加的仍是默认。全部已经一样时不显示这个按钮。
- **没有这一项的**（`hasWidgetFaceOption`）：自定义 App 自带的组件（下面要写 App 的名字）、只有 1×1 的组件，以及特殊皮肤的组件页（没有图标可对齐，本来就铺满）。组件当前是 1×1 时也不显示，但「应用到全部组件」会带上它，换成大尺寸后生效。
- 更新后首次打开有一条公告（`components/os/WidgetFaceUpdatePopup.tsx`）说明在哪里换回，正式版和 canary 都弹；特殊皮肤的桌面没有变化，换回默认或动森桌面后再弹。「去整理桌面」经 `appShortcutLaunch` 让桌面挂载时直接进入整理模式，这次启动不再弹年度报告开场页。

### 移除与加回

`removeWidgetPatch` 和 `addWidgetPatch` 管这件事：

- **音乐**：移除时把 `launcherMusicVisible` 设成 `false`。沿用这个开关，是因为同一网址下没有组件库的旧版本代码也读它，两边看到的桌面一致；外观设置里勾回开关也能加回。
- **其他默认组件**（时钟、角色卡、日程、月历）：移除时把 id 写进 `launcherRemovedWidgets`。
- 以上两类移除时布局里的坐标都留着。从组件库再加同一种组件时，先恢复这个默认实例，回到原来的格子；原格子被占了，就落在原来那一页第一个放得下的位置。只有默认实例没被移除时，才新建一个 `#` 实例。
- **`#` 实例**：从实例表删掉，并从竖屏和横屏两份存储布局里一起删掉。不删布局的话，它会被当成「这个环境看不见的条目」一直留在存储里（见 `launcher-layout.md` 的保存规则）。
- **删除一个自制模板**（`removeCustomWidgetPatch`）：连同这个模板的所有实例和它们在两个方向上的坐标一起删。

移除组件是单击生效的。组件随时能从组件库加回，默认组件还会回到原位。实例里放了图时例外（照片组件、设了独立配图的纪念日小卡），要先确认，因为图会跟着实例一起移除。

### 方图并入照片组件

桌面上原来有一个方图（默认实例 `widget:image`）：图放在外观设置「桌面方形图片」里，存在 `launcherWidgets.dsq`（IndexedDB `assets` 表另有一行 `widget_dsq`），显隐看 `launcherImageVisible`，没设图时显示「Add Image」占位。它和照片组件是同一件事，现在只留照片组件，外观设置里那一节也去掉了。旧数据由 `utils/launcherSquareImageMigration.ts` 迁过来：

| 旧数据 | 迁移后 |
|---|---|
| `dsq` 有图、方图开着 | 新建一个照片实例，`config.image` 直接用 `dsq` 的值（已经是令牌，不重压），在存过的竖屏、横屏布局里原位顶替 `widget:image` |
| 同上，但竖屏布局没存过（没整理过桌面） | 布局是按旧字段实时推的，存储里没有方图的坐标。先把推出来的竖屏布局落盘，照片放在原来方图那一格；横屏没存过的照旧从竖屏推，照片跟着走 |
| 同上，但已经有一个照片实例放着同一张图 | 不再加第二个。重复套用同一套外观预设时会碰到：同内容的图去重后令牌相同 |
| `dsq` 没图（包括 localStorage 里剥成空串的） | 方图直接拿掉，不留占位，不建照片 |
| 方图被用户关掉过（`launcherImageVisible` 为 `false`） | 同上。用户已经把它从桌面拿掉了，不再变成照片放回去 |

几种情况最后都清掉 `dsq` 槽位（连带 `widget_dsq` 那一行）、把 `launcherImageVisible` 写成 `false`、存储布局里不再留 `widget:image`。迁移把 `dsq` 消费掉，所以天然幂等。

**什么时候迁**：`OSContext` 里一个挂在主题变化上的 effect，看到主题里还有 `dsq`、`launcherImageVisible` 不是 `false`、或存储布局里还有 `widget:image`，就算补丁、走一次 `updateTheme`。不在启动、套用预设、恢复备份几个入口各写一遍，是因为它们最后都只是把带 `dsq` 的主题写进状态，一处接住就都覆盖到了。会带进 `dsq` 的有：

- 启动加载（老用户第一次打开新版本）；
- 套用别人分享的旧外观预设，或内置的 SULLY 外观（它还是用 `dsq` 带那张图）。内置外观是叠在本机主题上的，本机的 `launcherImageVisible` 迁过之后恒为 `false`，原样叠上去迁移会把 SULLY 的图当成「用户关掉的方图」丢掉，所以 `readBuiltinAppearance` 在预设带 `dsq` 时把它设成 `true`，迁完再写回 `false`；
- 恢复旧备份（`updateTheme(data.theme)`，旧备份没有坐标布局时先按备份里的图标顺序推，再落盘）。

内置 SULLY 外观没改成照片组件的写法：要写成照片就得在预设里带 `launcherWidgetInstances`，而应用预设时「桌面布局与组件」勾着就会整份换掉本机的实例，用户已经加的组件会被冲掉。留着 `dsq` 让迁移去加一个照片实例，只多不少。

`dsq` 还留在 `OSContext` 的四个固定槽位清单里：旧预设、旧备份带进来的 `dsq` 照常落库，迁移后再经同一条路把 `widget_dsq` 删掉。风车顺序 `launcherPinwheelOrder` 里的 `image` 格也留着，平时不占位，只在落盘推出来的布局时放迁出来的照片。

**同网址的旧版本**：canary 和正式版共用一份数据。旧版本代码（没有组件库）读到迁移后的数据，`launcherImageVisible` 是 `false`、`dsq` 是空的，方图那一格不再出现；照片实例它不认识，只当看不见的条目原样留着。也就是说在新版本迁过之后切回旧版本，桌面上少了那张方图，图本身还在照片实例里，回到新版本就能看到。选择让旧版本也不显示方图，是为了两边不各显示一份、也不在旧版本里留一个「Add Image」空占位；反过来保留 `dsq` 让旧版本照常显示的话，迁移就要另记「迁过了」的标记，用户在新版本删掉照片后旧版本还会把图摆出来，图也一直被 `dsq` 引用着清不掉。旧版本里重新放了方图，回到新版本会再迁一次，多出一个照片。

## 加一个新的内置组件要动哪几处

1. **种类表**：在 `utils/launcherWidgetKinds.ts` 的 `BUILTIN_WIDGET_KINDS` 里登记一行，写 `kind`、组件库里显示的 `name`、所属 App（`app`）、详情页的一句说明（`description`）、可选尺寸（第一个是默认）；横竖屏尺寸不同时加 `landscapeSizes`，有设置项时写 `fields`。新组件只以 `#` 实例存在，不用改 `LAUNCHER_WIDGET` 和 `deriveLegacyPortraitLayout`；要让它开箱就出现在每个人的桌面上，属于改默认布局，按 `launcher-layout.md` 的规则做。
2. **组件文件**：在 `components/launcher/widgets/` 下写一个接收 `LauncherWidgetProps` 的组件。取数 Hook 放 `components/launcher/widgetData/<分区>.ts`，纯计算和示例数据放 `utils/launcherWidgetData/<分区>.ts`，专用的数据库读法放 `utils/launcherWidgetReads/<分区>.ts`。
3. **注册表**：在 `components/launcher/widgetRegistry.tsx` 的 `LAUNCHER_WIDGET_COMPONENTS` 里加一行 `kind: 组件`。
4. **新设置项**（需要时）：在 `WidgetField` 类型里加一个取值，在 `WidgetInstanceSheet.tsx` 的 `FIELD_EDITORS` 里登记它的编辑器，值存在 `config` 的一个键里。值是图片令牌的话，照「照片组件的图」一节把写主题、预设、备份、清理、投稿几处都过一遍。
5. **使用统计**：在 `utils/launcherLayout.ts` 的 `WIDGET_ADD_KIND_LABELS` 里登记它的种类名，用了新尺寸就补进 `WIDGET_ADD_SIZE_LABELS`。这是「添加桌面组件」事件的白名单，没登记的种类报「其他」，`utils/launcherLayout.test.ts` 会挂。
6. **测试**：`utils/launcherWidgetKinds.test.ts` 按完整清单断言种类表，要跟着改；给它写静态预览（每个尺寸都同步渲染出内容）和毒药串（属性里没有私人数据）两类用例，放在对应分区的 `utils/launcherWidgets<分区>.test.ts`（`components/launcher/` 下的测试 vitest 不收）；`utils/launcherWidgetCss.test.ts` 会自动检查组件源码里用到的 `sully-widget-*` 类名都在可用选择器清单里。
7. **文档与手册**：更新本文的组件清单，和 [`sully-11-handbook.md`](./sully-11-handbook.md) 的「桌面」一区。

`scripts/chat-preview.tailwind.cjs` 已经用通配覆盖 `components/launcher/`，新文件里的 Tailwind 类名在美化预览里照样生效，不用改。

写组件时要守的约定：

- **卡片底子跟桌面走，里面照 iOS 排**。底子一律用 `WidgetCard`，跟着纸感、动森、毛玻璃、减弱模糊四种外观变，不自己画底色，例外是纪念日小卡：默认画成一张纸笺，有图时整张铺图，选「经典半透明」才用标准底子；卡片里左上角放 `WidgetAppHeader`（App 小图标加标题，用这个 App 的主题色 `useWidgetAccent`），下面是主要内容。iOS 的小组件每个 App 自带一套底色，这里没照搬：纸感和动森桌面上放一排各色卡片会很杂，用户写的组件样式也是按这套外观定位的。强调色只用 App 主题色，例外是电量不超过 20% 且没在充电时环变成角标那种红，以及天气图标和温度条按天气取色。
- **按尺寸给排版**。同一种组件的每个尺寸都要有像样的样子，按 `size` 切换布局，内容撑满父元素。
- **整理模式不响应点击**。`editing` 为真时什么都不做；用 `WidgetCard` 的话它已经处理好了。长按拖动、点一下进设置都交给桌面。平时在桌面上点一下也该进设置的组件（比如放了图的照片组件），调用 props 里的 `onSettings`。
- **静态预览要同步渲染**。美化分享的预览走 `renderToStaticMarkup`，不跑 effect。`staticPreview` 为真时直接用 `utils/launcherWidgetData.ts` 和 `utils/launcherWidgetData/<分区>.ts` 里的示例数据排出内容，不能是空白或加载态。
- **图片用 `TokenImg`**，不写裸 `<img>`：头像和图片可能是图片池令牌。`utils/launcherWidgetsBlobRef.test.ts` 数着 `Launcher.tsx` 和 `components/launcher/` 下的裸 `<img>`，只允许自由贴纸和照片组件两处，后者的令牌先经 `useLauncherImage` 换成地址。
- **类名**。信息组件用 `WidgetCard` 和它的部件（`sully-widget-header`、`sully-widget-title`……），用户的组件样式靠这些类名定位，改名等于打断别人的美化。要新增部件类名时同步 `utils/launcherWidgetCss.ts` 的清单。
- **用户数据只放在文本里，不放进属性**。消息、金额、未读数、日程活动和地点、心情、纪念日标题和天数都只能出现在文本节点里，不能写进 `aria-label`、`title`、`alt`、`data-*` 或内联样式。卡片显示了数据时 `WidgetCard` 不传 `label`，读屏从卡片里的文字取名字；需要补一句时用不含数据的固定文案。角色名、组件名、模板名不算私人数据，可以放在属性里；头像的 `alt` 用空串。理由见「模板组件 · 安全模型」里「属性里不放用户内容」一条，`utils/launcherWidgetPrivacy.test.ts` 和各分区的 `utils/launcherWidgets<分区>.test.ts` 用带毒药串的数据渲染组件来钉住，角色卡、今日日程、正在播放和月历还没有这类用例。
- **比例和状态也算数据**。进度环、进度条用 `WidgetMeter`：真实桌面上画在 canvas 里，静态预览（示例数据）才退回 SVG 和百分比宽度。勾没勾这类状态写成文本里的字符，不按数据切换 class 或样式。唯一的例外是天气 4x4 的温度条位置写在内联样式里，它只编码几天气温的相对高低，不含城市名。
- **桌面不联网**。组件只读本机数据；远程封面、外链图片一律不显示，换成主题色渐变。例外只有天气和 Spark 热帖，条件见「取数规则」。
- **只读用得到的数据**。桌面是热路径：effect 只依赖角色 id 这类原始值，不依赖整个角色数组；某个尺寸用不到的数据就别读（1x1 的聊天快捷入口不读末条消息）。

## 取数规则

取数 Hook 在 `components/launcher/widgetData.ts` 和 `components/launcher/widgetData/<分区>.ts`，纯计算在 `utils/launcherWidgetData.ts` 和 `utils/launcherWidgetData/<分区>.ts`。

- **实例对应哪个角色**（`resolveWidgetCharacter`）：设置里指定的角色还在就用它；否则跟随当前聊天角色；再否则第一个角色。指定的角色被删了，自动回落到后两步。今日日程多一层：全屏日程面板里临时切到的角色优先，指定了角色的卡关掉面板后回到指定的那位。
- **末条消息**：按 `charId` 索引倒序读取私聊消息，和聊天列表预览共用 `isChatPreviewMessage` 来源过滤，找到首条匹配消息就停止，跳过总数统计。`lastMsgTimestamp` 变化时重读。
- **日程**：按角色时区算「今天」和「现在」，跨过角色那边的午夜自动换成新一天的日程。收到这个角色的日程生成或修改事件时回库重读。角色没开日程功能时不读库，组件显示「未开启日程」。
- **情绪**：只有开了家园情绪的角色才有，取第一个状态。
- **本月收支**：按设备时间的自然月。流水表没有按日期的索引，只能整表读；流水写入不派发事件，所以挂载时读一次、窗口回到前台时再读一次。没有类型的旧流水按支出算。存钱罐只有日预算，组件不显示预算。
- **纪念日**：自动挑今天或即将发生的最近一条，再回退最近过去的一条。每个小组件可在整理时固定自己的纪念日，按记录 ID 跟随编辑。年度日期按下一次纪念日倒数，累积日期按设备日历计数。固定目标删除后显示重新选择入口。时光契约改了数据或窗口回到前台时重读。
- **未读数**：锁屏、桌面图标与组件共用 OSContext 的角色计数。启动补收前就监听落库事件，按用户空间保存在本机 `os_chat_unread_v1`，不含消息正文，不进备份。刷新或重开后保留，在前台打开对应聊天并读取成功后清除。浏览器阻止本机写入时仅保留到本页关闭。
- **模板组件**：只读模板里用到的那几类占位符的数据（`widgetTemplateNeeds`），没用 `bank.*` 就不读流水。时间类每分钟更新一次。
- **一般规矩**：没有专门事件的数据，挂载时读一次、窗口回到前台时再读（桌面从 App 回来也会重新挂载）；有事件的照事件重读（日程、时光契约 `time-contract-changed`、彼方 `vr-session-*` 与 `vr-guestbook-updated`、记忆 `sully:memory-nodes-changed`、查手机 `phone-generation-committed`、哔哔 `friend-feed-changed`）。结果带着角色 id，换角色时不闪上一个角色的数据。
- **一行就够的**：相识天数的第一条私聊消息在 `charId` 索引上正向取一行、跳过群消息；最近通话和「上次见面」在 `charId_source` 索引上按 `[charId,'call-end-popup']` / `[charId,'date']` 倒着取一行；TA 的相册先只取这个角色照片的主键，按小时挑一个再读那一条，整本相册不进内存。「聊了 N 条」用索引计数，会把这个角色在群里的发言也算进去，要分开得整段扫，没做。
- **学习进度、冒险进度**：课程带整本教材、跑团带全部日志，单条记录就大。保存课程和跑团时，`db.ts` 在记录上顺手写一份几十字的摘要 `widgetDigest`（课程：最近学习时间、课程名、当前章节、进度；跑团：最近游玩时间、标题、主题、HP/SAN/金币、地点、GM 最后一句），并在它上面建同名索引。组件只读索引键（`openKeyCursor`），记录本身不读。摘要跟着记录走，备份、恢复、删除都不会和正文对不上。表里条数和索引条数对不上时，说明有旧记录缺摘要，读的一方补一次再读（旧课程没有学习时间，用创建时间）。「最近学的」按课程最后一次保存的时间。改摘要字段时换字段名和索引名，让旧摘要整体重算。
- **攻略进度**：按 `charId_lastPlayedAt` 索引倒着取这个角色最近的一局，只读这一条。
- **记忆便利贴**：角色没开记忆宫殿时不读库。有没过期的置顶时，走 `charId_pinnedUntil` 索引只取这几条。没有置顶时，在 `charId` 索引上数一下条数，按「角色 + 小时」的种子 `advance` 到一条，挑到已归档的就往后顺延，到底了从头接着找。
- **哔哔新动态**：摘要存在 `friend_feed_v1` 同一行的 `widgetDigest` 字段，由写哔哔的事务顺手写：最新 4 条可见动态和未读回复数，口径与哔哔一致。整行还是要读出来，省掉的是整份 JSON 的解析校验和读全部角色。不单独开一行放摘要，是因为恢复、导入、媒体合并有好几条路径直接写整行，单独那行会悄悄过期；这些路径写的行没有摘要，组件读到缺摘要时按哔哔自己的读法完整读一次，算好写回。
- **API 用量**：调用记录一次调用一行，每行带摘要索引 `usageDigest`（见 [`api-call-log.md`](./api-call-log.md)「存储」）。组件只读这一天时间范围内的索引键现算次数、失败次数和 Token，记录本身不读，口径与调用记录页一致：被顶替的不算一次调用，生成中的不算失败。
- **今日预算**：今天的支出从流水现算（和本月收支同一套口径）。
- **TA 在听**：用 `computeCurrentListening` 按角色当天完整日程现算，不联网；没有音乐人格或没开日程的角色不读库。
- **热点榜**：只读本机最近一次热点快照，不调热点 App 的加载（那个会联网），显示快照时间。
- **天气**（例外一：会联网）：数据源是设置「实时感知」里的天气：填了 OpenWeatherMap Key 先走 OWM，再走用户选的免费源（wttr / Open-Meteo），另一个免费源兜底。用户没在实时感知里打开天气、或没填城市时一律不联网，用示例数据画出调淡的完整样式，中间提示去打开；取数中、取不到时同样用示例数据垫底。打开了的话先显示本机缓存（`sullyos_weather_widget_cache_v1`，只有城市名和天气数字，不进备份），缓存超过 30 分钟、页面可见时才请求，多个天气组件只发一个请求，失败继续显示旧的。只发城市名，不发设备坐标，设备直连天气服务。各源的预报粒度：Open-Meteo 逐小时、5 天；OWM 免费档 3 小时一档、5 天；wttr 3 小时一档、3 天。
- **Spark 热帖**（例外二：会调模型 API）：Spark 的刷新是用对话 API 现场生成帖子，会花用户的额度，所以每个实例自己选刷新方式：只显示缓存（默认，从不请求）、手动刷新（卡片右上角的按钮）、自动刷新（1 / 3 / 6 / 12 / 24 小时，组件挂着且页面可见、离最新帖子超过间隔时才生成）。设置里选了后两种会提醒这会消耗额度。生成逻辑在 `utils/sparkRefresh.ts`，App 和组件共用一把锁，同时只会有一次刷新。手动刷新时按钮变为停止；失败时卡片写「刷新失败」，原因和重试在 Spark 首页。`social_posts` 整表读，每次刷新存完新帖后按 Spark 的帖子保留设置清掉较早的帖子，见 [`spark-retention.md`](./spark-retention.md)。

## 模板组件

用户自带的组件：一段 HTML 加一段 CSS，用 `{{占位符}}` 取数据。可以在组件库的「管理自制模板」里粘贴 JSON 或选 `.json` 文件导入，也可以在协同工作里选「桌面组件」制作器让角色写一个。

### 字段

```json
{
  "id": "sample-char-now",
  "name": "角色此刻",
  "sizes": ["2x2", "4x2"],
  "html": "<div class=\"card\">…</div>",
  "css": ".card{…}",
  "open": "chat"
}
```

| 字段 | 规则 |
|---|---|
| `id` | 小写字母、数字、`-`、`_`，1 到 32 个字符。同一个 id 再导入会替换旧模板（先确认），桌面上已经放着的实例跟着变 |
| `name` | 组件库里显示的名字，去掉首尾空白后 1 到 30 个字 |
| `sizes` | 1 到 6 个「宽x高」，宽 1 到 4、高 1 到 6，第一个是默认；重复的去掉 |
| `html` | 不能为空，最多 20000 个字符 |
| `css` | 可以是空串，最多 50000 个字符 |
| `open` | 可选。点击后打开的 App id，必须是已安装的 App；别的构建有、这份构建不带的 App（`LAUNCHER_WIDGET_OMITTED_APPS`）也收，点击不起作用，免得分享来的模板整份装不上；写 `chat` 且实例对应某个角色时，进这个角色的聊天 |

完整的示例模板是 `SAMPLE_CUSTOM_WIDGET`（`utils/launcherWidgetTemplate.ts`），制作提示词也用它。

模板的 html 里用到 `char.*`、`chat.*`、`schedule.*`、`mood.*` 任意一类占位符时，实例的设置面板会出现「角色」一项。模板声明的尺寸在横屏下都放不下时（比如只声明了 2x6），横屏用第一个尺寸压进 4 行，渲染时 `data-size` 是压过之后的值。

### 占位符

词表的唯一出处是 `WIDGET_TEMPLATE_FIELDS`，制作提示词和预览的示例值都从那里取。当前的词表：

| 占位符 | 内容 |
|---|---|
| `time.hhmm` | 现在的时间，时:分 |
| `date.month` | 今天是几月（数字） |
| `date.day` | 今天是几号（数字） |
| `date.weekday` | 今天星期几 |
| `user.name` | 用户的名字 |
| `char.name` | 组件指定的角色的名字 |
| `char.avatar` | 角色头像的图片地址，只能写在 src 属性或 url() 里 |
| `chat.lastMessage` | 和这个角色的最近一条消息 |
| `chat.lastTime` | 最近一条消息的时间 |
| `chat.unread` | 这个角色的未读消息条数 |
| `schedule.time` | 角色当前日程的开始时间 |
| `schedule.activity` | 角色当前在做的事 |
| `schedule.emoji` | 当前日程的表情符号 |
| `schedule.location` | 当前日程的地点 |
| `schedule.nextTime` | 下一项日程的开始时间 |
| `schedule.nextActivity` | 下一项日程要做的事 |
| `mood.label` | 角色此刻的心情 |
| `mood.emoji` | 心情对应的表情符号 |
| `bank.currency` | 记账用的货币符号 |
| `bank.expense` | 本月支出 |
| `bank.income` | 本月收入 |
| `bank.balance` | 本月结余（收入减支出） |
| `anniversary.title` | 纪念日的名称 |
| `anniversary.days` | 距离纪念日还有几天，或已经过了几天 |
| `anniversary.date` | 纪念日的日期；每年重复时为下一次日期，累计天数时为开始日 |
| `anniversary.state` | 纪念日状态：`future` 还没到 / `today` 就是今天 / `past` 已经过了 / `elapsed` 正在累计 / 空表示没有纪念日 |

取不到的值是空串。值一律做 HTML 转义后再替换进去，替换只走一趟，值里的 `{{…}}` 原样显示，不会被二次展开。加占位符时要同时改 `WIDGET_TEMPLATE_FIELDS`、`WIDGET_TEMPLATE_KEYS`、`buildWidgetTemplateValues` 和 `useWidgetTemplateData`，`utils/launcherWidgetTemplate.test.ts` 和 `utils/launcherWidgetData.test.ts` 会对照这几处。

### 校验规则

`validateCustomWidget` 在导入、协同安装和每次渲染前都会跑。除了上面的字段规则，html 和 css 还要过这些：

- html 里不能有这些标签：`script` `iframe` `frame` `frameset` `object` `embed` `applet` `portal` `link` `meta` `base` `form` `style` `foreignObject`，以及 SVG 动画元素 `set` `animate` `animateMotion` `animateTransform` `discard` `mpath`。大小写、标签名里插空白、带命名空间前缀的写法都按同一个名字认。样式统一写在 css 字段，所以 `<style>` 也不行。清单的唯一出处是 `WIDGET_TEMPLATE_BANNED_TAGS`，制作提示词从它生成。
- html 里不能有 `on` 开头的事件属性，不能有 `srcdoc` 属性。
- html 和 css 里不能出现 `javascript:`，html 里也不能出现 `vbscript:`。先解码 HTML 实体（`&#106;` 这类）、去掉空白和控制字符再比，挡住拆开或编码过的写法。
- 地址属性（`href` `src` `srcset` `poster` `background` `action` `formaction` `ping` `data`，含 `xlink:href`）的值只能是空、`data:` 开头的地址，或者恰好一个 `{{char.avatar}}`；`href` 和 `xlink:href` 另外允许 `#id` 片段（SVG 的 `<use>`、渐变引用）。`srcset` 里的每个地址分别检查。
- html 里（内联样式和 `fill="url(#g)"` 这类属性）和 css 里的 `url(…)` 只能是 `data:` 地址或 `#id` 片段；html 里另外允许 `url({{char.avatar}})`。CSS 转义（`u\72l(` 这类）先解码再查。
- 放进属性的占位符必须带引号，比如 `src="{{char.avatar}}"`。
- html 的 `style` 属性里只允许 `url({{char.avatar}})` 这一种占位符写法。要按数据换样式，把占位符放进 class 或 `data-` 属性，再在 css 里写选择器。
- html 里只能用词表里的占位符，不认识的会在报错里列出名字。
- css 里不能出现 `</style`、占位符、`@import`、`expression(`、`image-set(`、`src(`、`image(`、`javascript:`。这几项和 `url()` 的检查由 `findUnsafeCss` 做，桌面组件样式共用它：先用 `utils/cssLiterals.ts` 按浏览器的方式分词，把字符串和 `url()` 的内容取出来，再解开转义逐个查地址；去掉注释后再查一遍，`@im/**/port` 这类拆开的写法也拒绝。分词要在解转义之前：`url(\'data:x), url(https://…)` 解开转义后，第二个地址看起来还在引号里。组件样式挂在主页面上，没有 CSP 兜底，这一步漏掉就会真的联网。
- 校验的正则都是线性耗时的：桌面每次拿到模板都要重新校验，`url(` 后面跟一长串空白这类输入不能拖慢渲染。`utils/launcherWidgetTemplate.test.ts` 用 2 万字符的几种输入计时。

每条不通过都返回一句能照着改的中文报错，给用户和协同里的角色看。这些规则在 `features/collaboration/makers.ts` 的 `LAUNCHER_WIDGET_BRIEF` 里也写了一份给模型看，改规则时两边一起改。

### 渲染环境

模板只渲染在 `TemplateWidgetFrame` 的 iframe 里，`renderWidgetTemplate` 拼出整份文档。真实桌面上（`TemplateWidget` 传 `live`）文档放进 `blob:` 临时地址经 `src` 加载，文档内容变了换新地址并回收旧的，卸载时回收，地址生成前的首帧是一个空 iframe；用示例值的预览（美化分享静态预览、组件库导入预览、协同作品预览）不传 `live`，用 `srcdoc`。

- 文档第一项是 CSP：`default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:`。
- 基础样式固定 `color-scheme: light`、透明背景、`box-sizing: border-box`、页面不滚动。
- `body` 带 `data-size="2x2"` 这样的当前尺寸，和 `--widget-w`、`--widget-h` 两个变量，模板按它们给每个尺寸写排版。
- iframe 带 `inert`，不可交互；另外保留 `pointer-events:none`、`tabIndex=-1`、`aria-hidden` 给不支持 `inert` 的旧浏览器兜底。点击、读屏名字由外层的按钮承接。
- 用 `srcdoc` 时能被 `renderToStaticMarkup` 同步渲染，桌面静态预览和协同里的作品预览都用它。

### 安全模型

模板的来源不可信：可能是 AI 写的，也可能随别人分享的外观预设或美化包原样进来。安全分两层：

1. **隔离是闸**。模板只在 `TemplateWidgetFrame` 的 iframe 里渲染，校验漏掉什么都由这一层兜底。显示模板只能走这个组件，不能用 `dangerouslySetInnerHTML`、裸 `srcDoc` 或别的 iframe，协同窗口的作品预览和组件库的导入预览也走它（`utils/collaborationMakers.test.ts` 钉着）。
2. **校验只为尽早报错**。安装时给作者一句能照着改的报错，顺带把明显有害的内容挡在存储之外。它是尽力而为的文本扫描，不是安全的依据。

各项设计的理由：

- **沙盒永远不开脚本权限**。iframe 的 `sandbox` 只有 `allow-same-origin` 一项，脚本、事件属性、`javascript:` 链接、`meta refresh` 都不执行，表单、弹窗、顶层跳转也都不开。脚本一旦能跑，就能读到本机存着的 API Key 和全部本地数据；iOS 安装包「不执行包外代码」的口径也靠这一点成立（见 [`ios-package.md`](./ios-package.md)）。`utils/launcherWidgetTemplate.test.ts` 逐字检查这一行，`TemplateWidgetFrame.tsx` 里不能出现别的沙盒权限名。
- **开同源只为本机图片**。角色头像是 `blob:` 地址，只有同源文档能显示。没有脚本权限时，同源不带来额外能力：CSS 和 HTML 本身读不到父页面的存储和 DOM。
- **禁联网**。占位符会把角色名、消息、收支这些私人数据换进模板。CSS 属性选择器配外链背景图（比如 `[data-msg^="a"]{background:url(https://…/a)}`）可以把换进去的值逐字带出去，所以 CSP 禁止一切联网，图片只放行 `data:` 和 `blob:`。校验里拒绝外链地址是为了尽早报错，真正拦住请求的是 CSP。
- **真实数据的文档不进主页面的属性**。`srcdoc` 是主页面上 iframe 元素的一个属性，组件样式和仓库里别的自定义 CSS（比如日程卡的自定义 CSS，它在桌面的日程组件里也会注入主页面）都能用 `iframe[srcdoc*="…"]` 这类属性选择器配外链背景图，把换进去的消息、收支逐字探测出去。所以真实桌面上用 `blob:` 临时地址加载，地址里只有一串随机 id。blob 文档和主页面同源，sandbox 的同源项让头像的 `blob:` 地址照样能显示，文档里的 CSP 照样生效。示例值的预览不含用户数据，继续用 `srcdoc`。
- **属性里不放用户内容**。上一条防的是同一类问题的一个入口；更一般的线是：主页面上任何元素的属性里都不出现从数据库或用户内容来的值（见「写组件时要守的约定」）。只收紧组件样式这一个入口不够，别的自定义 CSS 也插在主页面上，它们的校验各自不同。
- **`inert`**。组件样式能用 `pointer-events:auto!important` 盖掉 iframe 的内联样式，模板里通过了校验的 SVG 链接就能被点到；`sandbox` 不拦 iframe 自己导航，CSP 也不管导航，带着数据的地址就跳出去了。`inert` 是 HTML 层面的不可交互，CSS 盖不掉。React 18 不认识这个属性，写成空字符串经展开传入，测试断言它真的出现在渲染结果里。
- **禁用 SVG 动画元素**。`<set attributeName="href" to="…">` 这类元素能在运行时把地址属性改写成校验时看不到的值（比如拼上 `{{chat.lastMessage}}` 的外站地址），校验只看得到静态文本，所以整类不允许。动画写在 css 里。
- **地址位置只放行头像占位符**。`char.avatar` 的值在取数时就限定成 `data:` 或 `blob:`，且不能含括号、引号、反斜杠、空白和尖括号（`buildWidgetTemplateValues` 里的 `safeAvatar`）：它会被放进内联样式的 `url(...)`，HTML 转义管不住右括号。其他占位符是消息、日程这类自由文本。把它们放进地址位置，等于让一段任意文字决定去哪加载资源，即使有 CSP 拦着也不放行。
- **属性里的占位符必须带引号**。转义后的值在引号里逃不出去；不带引号的属性值里，值中的一个空格就能拆出一个新属性。
- **`style` 属性里只允许 `url({{char.avatar}})`**。值进了 `style` 就成了 CSS，HTML 转义管不住分号和冒号，一段消息就能改写组件的样式。
- **渲染前再校验一次**。模板会随别人分享的外观预设进来，没经过导入时的校验。`TemplateWidget` 每次拿到模板都先过 `validateCustomWidget`（依赖是模板对象本身，主题里别的字段变了不重跑），不合格的平时不画，整理模式下显示虚线占位「模板有误，无法显示」，好让用户看到这一格、把它删掉；「管理自制模板」的列表里给这类模板标「模板有误」和报错的第一句。

已知并接受的剩余风险：

- **模板能在自己那几格里画出以假乱真的界面**，比如一个像系统弹窗的框。它画不出格子，点下去也只会打开它在 `open` 里声明的 App（或不做任何事），拿不到输入。
- **校验是文本扫描，会误伤**。正文里写了 `javascript:`、`onclick=`、`<style` 这类字样也会被拒，作者需要换个写法。

## 自定义 App 的组件

用户装的自定义 App 可以在包里带几个组件（[`custom-apps.md`](./custom-apps.md) 的「桌面组件」）。它们就是模板组件：

- **共用的**：模板格式（`id`、`name`、`sizes`、`html`、`css`）、`validateCustomWidget` 的全部校验、`TemplateWidgetFrame` 的隔离 iframe（沙盒不开脚本、CSP 禁联网、`inert`）、真实桌面上经 `blob:` 地址加载、每次拿到模板都再校验一遍、外框的 `.sully-widget-template` 类名。
- **不同的**：
  - 模板来自已装 App 的 manifest，不在主题里，不进「管理自制模板」。种类表由 `customAppWidgetKinds` 按已装的 App 现算，作为 `launcherWidgetKinds` 的第二个参数并进去；`availableLauncherWidgets`、`resolveLauncherLayout`、`addWidgetPatch`、`removeWidgetPatch` 都收这个参数。停用、在这台设备上打不开的 App 也进表，只是标成不进组件库：已在桌面上的原位画占位（「应用已停用」「应用不可用」），不挂模板、不读数据。没传（安装列表还没读出来）时实例按「种类不认识」处理，不画、保存时原样带回。
  - 会被主动删掉：App 卸载时删它的全部组件，包更新后删不再登记的，套用预设、恢复备份时删没主人的（`removeWidgetEntriesPatch`，见 [`launcher-layout.md`](./launcher-layout.md) 的「自定义 App」）。
  - 不用词表占位符，只用 App 给的文字位 `{{app.名字}}`，文字位只能写在文字里；文字填进去时会和前后文拼出标签的字符写成字符引用。不收 `open`：点组件总是打开这个 App，带启动参数 `{ source: 'widget', widgetId }`。
  - 组件下面由宿主写一行 App 的名字当来源标记，和桌面图标的名字用同一个组件、同一套外观，在同一条线上；本体除 2x1、4x1 外和同尺寸的内置组件一样大（算法见 [`launcher-layout.md`](./launcher-layout.md#组件和图标对齐)）。名字在 iframe 外面，模板碰不到。组件库里的预览照桌面的结构画整块占格，连名字一起。
  - 组件库里按 App 分区（`capp:<App 标识>`），分区名和图标取自已装列表，排在内置 App 后面；不进推荐区。
  - 不随外观预设、美化分享、投稿带出去（`withoutCustomAppEntries`）；外来的预设进本机时去掉（`incomingAppearanceTheme`）；自己存的预设套回来时照原样恢复有主人的；见「导入导出与分享」。
  - 「添加桌面组件」的种类报 `自定义 App`。

## 组件样式 CSS

组件库最下面的「组件样式」里可以给内置组件写一段 CSS，存在 `launcherWidgetCss`，也可以在协同工作里选「桌面组件样式」制作器让角色写。

- **作用域**：每条选择器都要以 `.sully-widget` 或 `.sully-widget-<部件>` 开头（`LAUNCHER_WIDGET_CSS_SCOPE_REGEX`），`@media` 里面和逗号后面的选择器同样检查。不能出现 `<script>`、`<style>`、`<html>`、`<iframe>` 字样，最长 1 MB。保存前还会做一次浏览器渲染检查。
- **可用选择器**：`LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS`，种类和尺寸从内置种类表生成。编辑器里的「可用选择器」和制作提示词都用这份。组件格子 `.sully-widget` 带 `data-widget-kind` 和 `data-widget-size`；信息组件的卡片 `.sully-widget-card` 另带 `data-widget-look`（`paper` 纸感、`acnh` 动森、`glass` 毛玻璃、`reduced` 减弱模糊），跟着桌面外观变。时钟、角色卡、今日日程、正在播放、月历和三张装饰图没有这些卡片和部件类名，只能用 `.sully-widget[data-widget-kind="…"]` 加后代选择器定位。
- **覆盖内联样式要加 `!important`**：内置组件的底色、边框大多写在内联样式里。
- **选择元素**：编辑器上的「选择元素」可以在桌面上点选组件和部件，见 [`beauty-element-picker.md`](./beauty-element-picker.md)。系统样式的作用域也包含 `.sully-widget*`，两处写了同一项时按 `!important` 和选择器权重决定，见 [`system-style.md`](./system-style.md)。
- **改不到模板组件**：模板的内容在隔离 iframe 里，只有外框 `.sully-widget-template` 能定位。模板的样式写在模板自己的 css 字段里。
- **不联网**：不能用 `@import`、`image-set()`、`src()`、`image()`、`expression()`，不能出现 `javascript:`；`url()` 里只能放 `data:` 地址或 `#id` 片段，外链图片和字体都会被拒。检查和模板的 css 共用 `findUnsafeCss`。理由：样式插在主页面上，属性选择器配外链背景图能把元素属性里的文字逐字探测出去，而桌面组件的可访问名称这类属性可能带用户内容，所以这里不放行任何外链。这道闸只加在组件样式自己的校验里，共用的 `utils/scopedCss.ts` 不动：聊天、日程的自定义 CSS 也在用它，收紧会让用户已经写好的样式失效。
- **不支持嵌套规则和 `&` 选择器**：按 CSS Nesting 规范，`.sully-widget{ :has(&){…} }` 等于 `:has(.sully-widget)`，能选中 html、body，作用域检查只看最外层的选择器管不住。每条规则单独写；`@media`、`@supports`、`@container`、`@layer` 里放普通规则仍然可以，`@keyframes` 里的关键帧块不受影响。
- **挂载**：样式挂在普通桌面和特殊主题的组件页上（`LauncherWidgetCssStyle`），每次挂之前都校验一遍，因为它也会随别人的外观预设进来；校验不过就不挂。编辑器保存、桌面挂载和协同安装走的都是 `validateLauncherWidgetCss` 这一个函数。

## 照片组件的图

每个照片组件放一张用户自己选的图，存在这个实例的 `launcherWidgetInstances[<条目 id>].config.image` 里，值是图片池令牌（`blobref:`）。选图时压到最宽 800px、质量 0.9（`savePhotoWidgetImage`）。纪念日小卡的独立配图存在同一个键里，下面的规则同样适用。

图不放进 `launcherWidgets` 那张槽位表：应用外观预设时那张表只认 `tl` `tr` `wide` `dsq` 四个固定槽位（`dsq` 是方图的旧槽位，见上面「方图并入照片组件」），多出来的键会被丢掉；写 IndexedDB 的 `assets` 表时也只落这四个槽位。实例的图只存在主题的 `os_theme` 里，没有 `assets` 表兜底，所以下面每一处都要单独处理：

| 环节 | 行为 |
|---|---|
| 写主题 | `updateTheme` 收到 `data:` 图时先转成令牌再进状态（`migrateWidgetInstanceImages`）；写 `os_theme` 前再剥一次 `data:` 和 `blob:`（`stripInlineWidgetInstanceImages`），`data:` 会撑爆配额，`blob:` 重启就失效 |
| 保存外观预设 | 预设里存的是令牌 |
| 导出、分享、投稿外观预设 | 默认不带照片组件里的图，要在「本次分享包含」里勾上「照片组件里的照片」才带；勾了的令牌解析成 `data:` 一起导出，没勾时组件本身保留，对方看到的是没图的占位 |
| 导入外观预设 | `migrateAppearancePresetBlobRefs` 把 `data:` 转回令牌 |
| 应用外观预设 | 勾了「桌面布局与组件」时实例连同图换成预设里的，取消「照片组件里的照片」则只换组件、不带图；没勾「桌面布局与组件」时本机的实例和图原样留着。还压着 `data:` 的先转成令牌 |
| 整机备份、多用户空间备份 | 备份按令牌通用扫描主题，图随媒体一起带上 |
| 仅文字备份 | 令牌被清空，恢复后照片组件显示「选择照片」的占位 |
| 孤儿清理 | `os_theme` 整段是清理的引用面之一（`utils/blobGc.ts` 文件头的清单），放在照片组件里的图不会被当成孤儿 |
| 图片去重 | 换图和移除只去掉令牌、不当场删旧图，交给孤儿清理，所以去重合并它是安全的 |
| 存储优化 | 外观预设里各实例的图也会转成令牌并写回预设（`presetImageFields`） |

## 导入导出与分享

- 模板、实例和它们的设置、移除列表、组件样式都在主题里，跟着整机备份、外观预设和美化分享走。桌面外观按用户空间各自独立。
- 自定义 App 的组件实例（`widget:capp:…`）例外：外观预设导出、美化分享和投稿时连坐标一起去掉，和 `capp:` 图标同一个出口（`withoutCustomAppEntries`），装了哪些 App 是用户的隐私；别人的预设在进本机（导入、领取、更新）时也去掉。本机保存的预设和备份照常带，套用时照预设恢复，只去掉没主人的（App 已卸载或不再登记这个组件）。详见 [`custom-apps.md`](./custom-apps.md)「桌面组件」的「外观预设」。
- 外观预设在导出、分享、投稿和应用时都按内容勾选，见下面「按内容勾选」。
- 协同工作有两种制作器：「桌面组件」的作品就是一个模板对象，字段同上；「桌面组件样式」的作品是 `{ "css": "…" }`。安装前在协同窗口的作品预览里校验和预览，模板经 `TemplateWidgetFrame` 按每个声明尺寸预览；会替换同 id 模板或已有组件样式时先确认。
- 单个模板靠组件库里的「复制」拿到 JSON（剪贴板不可用时显示一个可全选的文本框），再到另一台设备「粘贴导入」或选 `.json` 文件导入。

### 按内容勾选

外观预设往外带（导出文件、分享图片、投稿）和往本机换（应用）时，都先列出这份预设里有什么，让用户勾选。清单由 `beautyShareContents` 生成，界面是 `components/share/BeautyShareContents.tsx`，两个方向共用。桌面组件库占其中四项，其余是图标和聊天相关的各项（白框、聊天布局、气泡、背景、心象、提示音等）。

| 勾选项 | 管的内容 | 什么时候列出 |
|---|---|---|
| 桌面布局与组件 | `launcherLayouts`、`launcherAppOrder`、`launcherDockOrder`、`launcherPinwheelOrder`、`launcherWidgetInstances`、`launcherRemovedWidgets`、`launcherMusicVisible`、`launcherImageVisible`，以及特殊主题的常用应用 `homeShortcuts` 和组件页 `homeWidgetPage` | 每份外观预设都列 |
| 自制组件模板 | `launcherCustomWidgets` | 预设里有模板时 |
| 组件样式 | `launcherWidgetCss` | 预设里有组件样式时 |
| 照片组件里的照片 | 各实例的 `config.image` | 预设里有放了图的照片组件时 |

**往外带**（`selectBeautyShareContents`）：没勾的部分从这次带出去的副本里去掉，本机的预设不变。

- 照片要主动勾选才带，其余默认勾上。照片是用户自己的，带出去就收不回来，投稿还可能进公开装扮库。判断写成「明确为 `true` 才带」，所以没有勾选记录的旧投稿关联在一键更新时也不会带出照片。
- 不带模板时，用这些模板的组件连同它们在两个方向上的位置一起去掉，对方桌面上不会留下画不出来的格子。
- 不带「桌面布局与组件」时照片也就不在了，因为图存在实例上。

**往本机换**（`mergeAppliedTheme`，由 `applyAppearancePreset` 调用）：勾选的部分用预设的，取消勾选的部分保留本机现有的。应用前的确认框里默认全部勾上，包括照片。

- 预设里没有的部分不出现在勾选项里，照旧跟着预设整份替换。比如预设没带组件样式，应用后本机的组件样式就清空了。「桌面布局与组件」是例外，每份预设都列出来：预设里没存布局时，应用它等于回到默认布局，同样会换掉本机排好的桌面和加出来的组件，用户需要能选择不换。系统样式、特殊主题的常用应用和组件页也例外：预设里没带时沿用本机的。
- 自制模板是本机的模板库，应用预设只往里加，同 id 的换成预设里的，本机独有的留着；预设里没带模板、或者取消了这一项，本机的模板库都原样不动。模板是用户自己导入或让角色写的东西，不属于「当前外观」，不能因为换了一套外观就没了。气泡预设也是这样合并进本机的。
- 取消「自制组件模板」时，预设里用这些模板的组件不放到桌面上。
- 布局和实例合成一项，是因为布局条目按 id 引用实例：只换布局会留下没有组件的位置，只换实例会让本机的组件丢掉位置。
- 内置桌面主题不出确认框。它只盖桌面样式，别的字段本来就沿用本机当前的。

应用入口有两处，都走同一份清单：外观设置「外观预设」页签里的「应用」，和装扮库里的「立即应用」（领取或导入之后问的「是否立即应用」是同一个确认框）。导出入口同样是「外观预设」页签的「导出」、装扮库收藏卡的导出，以及「分享装扮」页。

回归：`utils/beautyShareContents.test.ts` 钉住两个方向的取舍，`utils/launcherPhotoWidget.test.ts` 用真的 `OSProvider` 走一遍带勾选的导出和应用。

## 使用统计

组件库的事件：「打开桌面组件库」「添加桌面组件」「导入桌面组件模板」「保存桌面组件样式」，以及「完成桌面整理」里汇总的这次整理有没有加过、移除过、换过尺寸、改过设置。冷启动的外观快照报桌面上加了几个组件、有几个自制模板、有没有组件样式、有没有移除过默认组件（方图迁移后人人都关着，不算在内）。只报固定取值和档位，模板名字和内容、CSS、角色 id、图片、实例 id、坐标都不上报。口径见 [`analytics.md`](./analytics.md) 的「桌面」一组。

「添加桌面组件」的种类：自制模板报 `自制`，自定义 App 的组件报 `自定义 App`，都不带 id 和名字。

组件自己触发的事件沿用原功能的事件名、加一个固定取值区分来源：「问 Sully」报 `打开 Sully-11`（`入口: 桌面组件`），Spark 热帖的刷新报 `刷新 Spark 推荐流`（`来源: 桌面组件`）。

「导入桌面组件模板」的失败原因分开报读文件失败（`读不了文件`）和写进主题失败（`保存失败`）。

几处会悄悄不做事的分支没有单独打点：选图期间组件被删了，选好的图不写；随外观预设进来、校验不过的模板平时不画（整理模式下有占位，管理面板里有标记）；加组件时补丁或落点算不出来就直接返回。前两种是有意为之，最后一种按现在的规则走不到。

## 已知限制和还没做的

- 同一种读库的组件放多个时，每个各读一次库。
- 「正在彼方」只认组件挂载之后开始的那一轮：彼方没有对外的「谁正在跑」，只能听开始和结束两个事件。
- wttr 的逐时时刻按设备时区解读，城市和设备不在一个时区时「几时」会错位。
- 电量在 iOS Safari 里读不到；iOS 和安卓安装包要把 `@capacitor/device` 编进包里才读得到，没编进去时组件显示读不到。
- 美化分享封面截图里，模板组件那一块是空白：截图工具画不出 iframe 里的内容。
- 模板组件里的 `prefers-color-scheme` 跟着系统，不跟 App 的深色模式。
- 照片组件的图被清理掉之后，组件显示一张空白卡片。
- 组件库和组件设置面板打开时，Android 返回键和悬浮球「上一级」先关面板；浏览器自带的返回在桌面这一页不拦截。
- 联系人的聊天窗口被应用内锁锁住时，「最近消息」「聊天快捷入口」、角色卡和模板里的 `chat.*` 占位符照常显示末条消息和未读数，点进去是锁的遮罩页。应用内锁拦的是窗口，被锁的联系人照常收消息、计未读、弹通知（见 [`app-lock.md`](./app-lock.md)），桌面组件和通知是同一个口径。
- 特殊主题首页不摆放网格组件，统一在第二页管理。
- 不支持拖拽边角缩放，换尺寸在组件的设置面板里点。
- 组件库只在整理模式里进得去。
- 日程全屏面板开着时转屏，面板会关掉：横竖屏下日程卡在不同的页，组件会重新挂载。
- 布局数据里组件的 `w` / `h` 只有带组件库的版本认识，所以坐标网格和组件库要在同一个版本里发布。
- 真实桌面上模板 iframe 用 `blob:` 地址加载，在 iOS Safari / WKWebView 里的透明底、头像显示和换地址时会不会闪还没有真机验证过。
