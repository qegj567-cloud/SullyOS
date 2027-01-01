# ChatApp 装扮与整套预设

聊天「聊天装扮」打开与外观 App 共用的 `BeautyShareChannel` 装扮库。`ChatAppearanceWardrobe` 默认选中入口角色，只展示聊天收藏；可以切换「当前角色」，确认时也可主动勾选应用到全部角色。领取码统一识别桌面与聊天预设。角色装扮应用后留在装扮库，不切换 activeCharacterId、不重新打开聊天。

右上角「我」打开 `DecorationDraftEditor` 的「我的搭配」：展示当前角色有效搭配、各分类缩略图和布局浮窗，只选择预设组合，不显示 CSS 编辑器。应用前确认角色范围。每个分类各有制作器，气泡制作器内嵌原气泡工坊；白框、头像框、背景和心象仅编辑对应范围 CSS，提示音使用音频配置。头像框与背景 CSS 使用独立标记段，应用时合并而不清除已有白框。自制、二改副本及本机旧版预设支持「更新原预设，否则另存一份」直接覆盖更新，导入原件保留并在首次编辑时另存二改副本。来源采用最严格的二改和传播限制，禁止二改时锁定编辑。

「用码领取」只领取；「分享装扮」提供文件分享、图片分享、码分享。文件按原 JSON/ZIP 导出，图片沿用嵌入可导入数据的 PNG 分享卡，码分享进入私有投稿与我的提交。PNG 聊天装扮导入保留包内署名和权限。预览内容下拉框旁提供上一条/下一条。

`decorationLibrary.ts` 管理来源与编辑权限：分享码元数据优先；导入文件始终标为导入，禁止二改时同时禁用详情编辑与当前角色装扮编辑入口。来源不明的历史预设标为旧版预设，不猜测作者身份。旧白框 CSS 收藏和自定义气泡也在库中展示。来源侧记保存在 `decoration_origin_*`，角色应用记录在 `decoration_applied_*`；权限是客户端的使用规范，不是文件 DRM。

旧气泡收藏可能仍用 `blobref:` 存放本机图片，装扮库通过 `readBubbleDecoration` 先解析素材再校验可分享格式。读取失败要显示实际错误，不能永远显示「正在读取来源」；列表与详情的删除入口不依赖预览或来源读取成功，仍经过本机删除确认。来源未读出时不开放编辑或分享；不按同名自动合并或删除旧收藏。

白框、气泡、心象、角色名片、日程表和交换日记的 CSS 编辑器带「选择元素」，在真实界面上点选后把选择器带回编辑器，见 [`beauty-element-picker.md`](./beauty-element-picker.md)。

白框制作器保持旧 `ChromeCssEditor` 的兼容边界：通用类名、页面变量及旧选择器不作为保存失败的理由，不自动改写作者 CSS；仍检查语法和装扮文件格式。稳定 `.sully-*` 钩子是新作品提示词的推荐约定，气泡、心象等单项制作器继续限制各自范围。错误只显示前三条及总数，避免整屏重复红字。CSS 校验解析时区分注释、字符串、函数参数逗号和动画步骤。

气泡制作器载入允许二改的旧作后，如果只调整尾巴等设置，原有 CSS 的选择器越界只提示兼容，保留原文。比较时忽略文本框自动转换的换行符，切换作品后按新载入的代码判断。语法、有效规则、来源权限和低对比度提示仍生效。新写或改过的 CSS 仍须符合气泡范围，协同工作的生成、校验与安装也沿用原限制。校验渲染使用独立样式表，避免在当前页面短暂应用旧白框。

装扮库的列表缩略图只在靠近可见区域时挂载预览内容，移出后释放样式、节点和图片地址。缩略图停用持续动画、过渡和实时背景模糊，完整预览、导出和实际应用保留作品样式。

气泡制作器的实时提示、保存与协同工作共用 `utils/bubbleCss.ts`。气泡、分组首尾、尾巴和语音条选择器可带 `.sully-chat-root` 或 `.sully-chat-message-content` 前缀，`:is()`、`:where()` 中的每个选项都要属于气泡或语音条。例如 `.sully-chat-root :is(.sully-bubble-user, .sully-bubble-ai):not(:has(.sully-voice-bar-shell))` 只选中不含语音条的气泡。兼容 `.sully-chat-message-content div:has(> div > .sully-bubble-ai)` 及其 `> div`，指向包住指定气泡的两层容器。纯语音消息的语音条外面没有气泡类名，要区分两侧时在前面加 `.sully-chat-message-user` 或 `.sully-chat-message-ai`（可带属性和伪类），例如 `.sully-chat-message-ai .sully-voice-bar`；这层前缀后面只能是气泡或语音条的选择器（中间可以有 `.sully-chat-message-content`），单独写前缀是在改消息行，归白框，接头像、卡片、`*` 或用 `~`、`+` 跳到别的消息行也不接受。直接改聊天根、消息行、头像、时间或输入栏需用白框。群聊按成员、制作器按预览栏分别限定样式，保存和导出保留原文；成员类名和预览栏标记就在消息行上，所以带两侧前缀的规则把限定写到同一个元素（`.sully-chat-message-ai.成员类名 .sully-voice-bar`）。群聊里角色主题的 `-ai` 规则只作用于该成员，用户主题的 `-user` 规则只作用于自己的消息，另一侧各用各的主题。回归见 `utils/bubbleCss.test.ts`。

各处 CSS 代码框（制作器的 `CssCodeEditor`、白框 `ChromeCssEditor`、心象 `PsycheAppearanceEditor`、气泡制作器 CSS 页）均提供「搜索」与「放大」按钮，经 `CssCodeExpandModal` 在 `document.body` 的原生顶层 `<dialog>` 中展开编辑（脱离 `.sully-chat-root`，显式声明浅/深色表面与对比度边界，大屏居中弹窗、窄屏适配 `var(--visual-viewport-height, 100dvh)` 与安全区）。展开窗支持不区分大小写的关键词搜索（含单字符查询数量上限保护）、匹配计数、上一处／下一处跳转、匹配行片段预览与滚动定位，并保留 `Ctrl/Cmd+F` 聚焦搜索框及内嵌图片短占位符折叠与「复制完整 CSS（含图片）」。

白框保存时用缩短内嵌 base64 后的副本校验语法，原 CSS 与图片按原格式入库。保存成功直接使用本次提交返回的本机预设及收藏列表，供立即应用与显示。

制作器输入即时更新草稿，预览在停笔 300 ms 后更新；保存和应用始终读取最新草稿，不等预览。缩略图仅在接近可视区域时构建，按帧串行处理并取消离屏任务；同一份预览数据通过 memo 避免无关状态变化引发重绘。独立预览的心象、转账和加号交互仍即时响应。

头像框分类的「摘下头像框」按当前角色移除聊天双方的框，保留收藏与其他部件。删除收藏前弹框确认，已应用的头像框继续生效。一周年赠礼的头像框和壁纸保留原图路径，让已应用的继续显示，见 [`anniversary-gifts.md`](./anniversary-gifts.md)。

头像框上传保留原图、透明度和动画；上传完成后可用滑杆调整左右、上下、缩放和旋转。图片原始 Blob 存入 IndexedDB `blob_assets`，草稿、预设库与角色/全局 `chromeCustomCss` 的 `url(...)` 中只保留 `blobref:` 短引用。旧 CSS 内嵌图片在保存或应用时迁移；旧代码输入框仍折叠长图片。聊天、群聊和装扮缩略图显示时解析为临时 object URL，切换或卸载后回收；不持久化 object URL。复制完整 CSS、单文件导出和码分享才内嵌图片，缺图时报错。完整备份沿用 Blob 旁路，GC 扫描 CSS 中的引用，删除预设不直接删除共享图片。预览场景识别复用 `cssRuleSelectors` 单次扫描，避免大图 base64 触发正则反复回溯。

「我的搭配 → 当前使用的心象」提供「编辑并另存当前心象」，直接读取当前角色有效的旧版 `thinkingChainCustomCss`、风格及颜色，不要求它已在预设库。另存只保存心象部件，应用搭配前不改角色；仍遵守来源的二改权限。

自由组合主预览使用 `sceneScope="all"`，提供完整聊天记录、表情包、图片以及全部卡片场景，未定制的部分按默认样式展示。收藏详情和选择预设的缩略图继续按预设内容筛选；增加预览场景不扩大 AI 提示词的默认生成范围。

聊天装扮打开公开装扮库时继承当前分类。领取成功只关闭作品详情，列表保留当前分类、搜索、页码与浏览位置，可继续领取。返回聊天装扮后可从收藏中选择角色应用。本机及公开聊天作品的详情提供「试用」，通过当前会话临时渲染所选角色的外观，使用前不写入角色、素材或使用记录。中央使用和返回操作位于 Shadow DOM 的原生顶层对话框内，系统返回也可退出；取消后保留原详情与浏览位置。公开作品在试用与确认使用时校验最新作品和作者条款。

批量展示与独立预览分开：白框/整套缩略图保留完整聊天；气泡仅展示双方对话气泡，背景仅展示壁纸，心象仅展示卡片。分类选择器明确指定缩略图部件，收藏列表对单一部件自动识别，混合作品保留整套。独立详情及自由组合主预览仍显示聊天顶栏、情绪栏和输入栏。所有样例均为虚构静态渲染。

独立预览支持本机交互演示：点击心象展开/折叠，点击转账卡查看详情、接收/退回并生成虚构回执，点击聊天加号展开/收起真实菜单及翻页。使用 `decorationPreviewInteraction.ts` 的内存状态重新静态渲染，不挂载真实聊天副作用，不写 DB、不发消息、不调用支付、音频或其他 App。非演示菜单操作保持不可用，缩略图仍不可交互。切换场景或点击「重置演示」清空演示状态；导出只截取当前外观，不把演示状态写入预设。

聊天库顶部由导航栏统一消费安全区，外层不重复留白；详情与草稿编辑器使用 visual viewport 高度及上下安全区，输入文字至少 16px，避免 iOS 聚焦缩放。

私聊「＋」→「聊天装扮」打开上面的装扮库，作品应用到角色。群聊加号同样只有一个「聊天装扮」，打开群聊自己的面板，有布局、声音、白框三个分类和「看效果」：白框和声音写到本群、叠加在全局之上；布局页用同一个 `ChatLayoutSettings`，改的是全局默认，因为群没有自己的布局字段。气泡、背景、心象按角色存，群里不提供，见 [`group-chat.md`](./group-chat.md#群聊装扮布局与看效果)。全局白框没有单独的编辑入口，随桌面主题预设带入，在「设置」里还原全部聊天白框时一并清除。

私聊停在最新消息后，从消息区底部向上再拉一次可打开角色名片。单指净上移须达到消息区高度的 18%（96–128 CSS px），明显斜划、回拉、选择消息、从历史滚到底的同一次触摸均不触发。

角色名片是独立聊天部件 `profile`。三栏共用 `.chat-profile-dialog` 和 `.chat-profile-sheet`，制作器列出当前、设定、日程的各区选择器。名片单项只替换名片样式。切换白框时，气泡、头像和时间戳以默认设置打底，再应用新作品，同时保留用户的字号、行距、表情包大小等阅读偏好（新白框显式声明布局字号时按新白框生效）。在布局中调整时间戳、字号、行距或头像显隐/位置时，不撤下白框原 CSS：头像选择经 `@layer sully-manual-avatar` 生效，时间戳显示经 `@layer sully-manual-timestamp` 生效，非默认字号/行距经 `@layer sully-fine-tune-text` 生效，避免误伤白框的头像隐藏、时间戳样式与引用消息美化。头像框和背景单项继续按部件合并。

「我」打开当前角色的搭配。可编辑的搭配在「布局」里调整头像，确认应用后穿上。作者锁定二改时，「头像」只调整当前角色的个人显示偏好，直接生效。作品的编辑与分享权限沿用作者设定。

聊天装扮按部件记录当前选择。应用带有气泡、头像框、背景或心象的白框会接管相应部件，之后可单独替换。白框给引用块写的样式在单换气泡时保留。新作品可用 `.sully-chat-reply` 定位引用块，`.sully-chat-reply-name` 和 `.sully-chat-reply-text` 分别控制被引用人的名字和消息摘要。头像框与背景可使用制作器的命名 CSS 块。角色单选只影响该角色，选择跟随全局可恢复继承。搭配、试用和导出使用生效后的样式。

单换壁纸时，白框画在聊天根节点或消息区伪元素上的独立夜间遮罩应继续覆盖壁纸。作者可将半透明遮罩与带图片的图层分开，用 `@media (prefers-color-scheme: dark)` 控制底色，并给遮罩设置 `pointer-events: none`。写在 `sully-composer:background` 命名块里的效果属于该背景作品，会随它一起更换。「聊天背景 → 恢复默认」恢复当前白框的原配背景，其余部件保留各自的选择。

## 导入 / 分享流程

普通消息正文容器使用 `.sully-chat-prose`。用户在外观里选了全局字体时，原文、译文及粗体和斜体沿用该字体。装扮可继续调整字号、行距、颜色，以及卡片、标签和标题的字体。

装扮库的「导入装扮」页分「用码领取」「直接 CSS」「文件 / 图片」三栏（`BeautyImportHub`）。文件和图片统一接受：版本化的整套 JSON、带 Sully 数据的分享 PNG、CSS/TXT 原文件、原气泡 JSON、存成文本的提示音分享码、桌面主题 JSON/ZIP 和普通图片。CSS 内容转到「直接 CSS」栏，没有署名时先选类型和来源。分享 PNG 优先解析元数据，角色卡等其他类型明确提示到相应功能导入；损坏文件不降级为普通图片。

导入的作品先检查样式，再存入收藏，然后询问是否立即应用，不应用也留在收藏里。聊天装扮整份应用，可选角色、头像框应用对象和「应用到所有角色」；桌面主题可以勾选要换上的内容。普通图片作为聊天背景。应用过程中禁止切换目标和离开页面，防止异步应用目标变化。

当前整套装扮用「我的搭配 → 保存当前搭配」存进搭配收藏；收藏里的作品在「分享装扮」以 JSON 文件、PNG 分享图或分享码导出。本地图片及 CSS 中的 Blob URL/令牌会内嵌；缺失素材导出报错，不能把无效令牌分享出去。HTTP(S) 外链保持原样，需要联网。导入文件上限 40 MB，PNG 分享图内的数据上限 64 MB，分享码上限 20 MB。预设列表位于资产键 `chat_decoration_presets_v1`，随已有资产备份机制保留。

## 数据边界

- 格式为 `sullyos-chat-decoration` version 1，聊天 `parts` 包含 profile、layout、bubbles、background、sound、css、psyche。协同工作、见面界面、剧情界面、日程表、交换日记分别使用 collaboration、date、story、schedule、journal，每份只装一种，不与聊天部件混装，也不进入「我的搭配」。前三种位于提示音后的独立分类，后两种归外观装扮。未知版本拒绝导入。
- 使用聊天视觉字段白名单，只导出当前有效的视觉设置，不包含角色人设、API、聊天内容或整机设置。气泡以新 ID 安装，不覆盖已有同 ID 主题。
- 全局布局继续写 OSTheme；角色整套布局存 `chatAppearance`（运行时只读取白名单），原有 `chatFineTune` 为可视化微调层。关闭角色布局开关会停用布局覆盖并保留数据。
- `theme.chatDefaultBubbleStyle` 与 `theme.chatBackground` 为全局默认；角色的 `bubbleStyle`、`chatBackground` 优先。群没有背景字段，群聊直接铺 `theme.chatBackground`，有图时不叠底纹，和私聊一样。角色背景 undefined 表示继承，空字符串表示明确无图片，避免“预设无背景”被接收方旧背景覆盖。
- `chatWhiteboxBackground` 在角色或全局主题内保留白框原配的图片引用、底纹和背景 CSS，供清除单独壁纸时使用。整合备份可带走原图，角色媒体包按角色恢复。分享当前搭配时只导出生效的外观。旧版已经剪掉的壁纸，仅在能匹配原版作品时从收藏恢复。
- 全套导出会将生效的全局 CSS 与角色 CSS 合成。导入到角色后设置 `chatDecorationCssIsolated`，防止接收方全局 CSS 再次混入；普通已有角色仍维持原叠加关系。还原角色 CSS 后恢复全局继承。
- CSS 与声音拆分保存。声音 null 在应用时转成 `{src:'none'}`（明确静音），而缺少 sound 是保留原声音。仅替换 CSS 时先保留当前声音；手动编辑 CSS 删除旧 `@sully-sound` 注释时也转存到独立声音字段。
- 解码和所有资源准备完成后，先保存新气泡，再一次更新目标角色/全局设置。保存错误会展示，不声称成功。旧主题不删除，避免破坏别的角色。可能尚未引用的新素材交由既有 GC 处理。
- 装扮库应用同一作品到多个角色时，共用同一个气泡 ID；重复应用会按完整气泡内容和来源权限复用已有记录，不按名称或导入文件中的 ID 合并。气泡单项仍保留角色已有头像框，确实不同的头像框组合才单独准备一份；不影响未选择的角色设置，不自动删除历史重复收藏。准备失败不更新任何角色，全部所需气泡保存后再应用角色补丁。

## 回归入口

- `utils/chatDecoration.test.ts`：白名单、有效快照、文件识别、分享 PNG、缺失素材、选择性应用、声音/CSS 保留、全局/角色隔离。
- `utils/beautyChatEntry.test.ts`：装扮库从聊天进入、领取与导入后的确认、切换角色与应用到全部角色。
- `utils/decorationComposer.test.ts`：「我的搭配」与制作器的预览、组合、保存和禁止二改。
- `utils/decorationApplication.test.ts`、`utils/decorationPriority.test.ts`、`utils/decorationReset.test.ts`：多角色共用气泡、各部件的接管与保留、分类恢复默认。

`scripts/test-chat-decoration*.mjs` 和 `test/fixtures/chat-decoration.html` 操作的是 `ChatDecorationPanel`，应用里已不显示此面板，不作为回归依据。

外观 App 没有「聊天界面」分类。布局控件（含内置布局、在线状态、头像频率、表情包尺寸、输入栏）在「我的搭配」和白框制作器的布局浮窗里，聊天背景在聊天背景制作器里选图。加号保留一个「聊天装扮」入口。

CSS 编辑器的旧预设及分享格式不迁移。群聊白框页保留 body portal 的 `#sully-safe-reset`（「还原本群白框」），收起面板时也能还原；私聊在装扮库对应分类里点「恢复默认」。角色切换处的气泡快捷入口继续可用。

## 转账和头像框 CSS

协同「白框制作」与 CSS 编辑器的复制提示词共用 `utils/chatWhitebox.ts` 的选择器清单，包含下述转账和头像框选择器；新增选择器只改那里，制作提示词和作品校验随之更新，避免模型误判这些类名未开放。

进阶 CSS 的复制提示词包含 `.sully-chat-transfer-*`：主卡 `card`、回执 `receipt`、金额 `amount`、备注 `note`、状态 `status`、收款方 `recipient`、标题 `header`、图标 `icon`、品牌 `brand`、水印 `watermark`，以及详情弹窗 `overlay` / `dialog`、操作区 `detail-actions`、操作按钮 `accept` / `return`。主卡和回执带 `data-status`，用于区分 pending / accepted / returned（回执没有 pending）。

消息头像通用容器 `.sully-chat-avatar-wrap` 仅在该头像可见时提供，含普通消息头像及组首头像。用它的 `::after` 配合透明背景图绘制外框，设置 `pointer-events:none`；容器保持 overflow:visible，图片形状单独通过 `.sully-chat-message-avatar-img` 的圆角或 clip-path 控制。气泡工坊已有框图是 `.sully-chat-avatar-frame`，可按需隐藏以避免叠加。以上 CSS 随原有 CSS 预设保存、分享和切换，不要求额外配置气泡贴图。

消息时间位置由布局字段 `chatTimestampPosition` 控制，随角色装扮、整套预设导出与装扮预览保存。内置 `WeChat` 布局使用 `top_center`，「银晕」使用 `below_avatar`。

「银晕」以聊天舞台宽高换算 941 × 1670 展示稿的比例。双方文字气泡共用字号与上下内边距，短句随内容收窄，长句在消息行宽度的三分之二处换行。角色连续发言、独立消息和语音各用对应底图，文字气泡通过九宫格保留原稿切角。收发时间在头像下方时，每个用户本地日期的首条对话上方显示 `.sully-chat-day-divider` 日期。

私聊和群聊的每日日期默认显示在当天首条可见对话处，跟随时间戳的隐藏或悬停设置。气泡下方和头像下方的日期用 `.sully-chat-day-divider`，白框可用 `--sully-chat-day-divider-display: none` 隐藏；时间戳在顶部时，日期与时分共用 `.sully-chat-time-divider`。
- `below`（默认）：在同侧连续发言的末条气泡下方 `.sully-chat-timestamp-slot` 中显示 `HH:mm`，与即时对话发送进度 `<ChatSendProgress />` 独立渲染，美化时间样式不影响发送状态提示。
- `top_center`：按相邻消息绝对时间差（≥ 5 分钟）分段，在每段首条非系统消息上方渲染整行居中的 `.sully-chat-time-divider`（脱离气泡宽度与左滑引用层），跨本地日历日自动附带「昨天 / 月日 / 年月日」（统一使用设备本地时区）；`chatBubbleStyle: 'wechat'`（含内置 `WeChat` 布局预设）默认渲染 4px 小圆角浅灰半透明时间胶囊，其余布局保持无底色灰字以免干扰深色白框。
- `below_avatar` 在可见的双方头像下居中显示该条消息的收发时间。`.sully-chat-avatar-timestamp` 与头像同处一个槽位，随每条、分组或组首上方头像布局一起移动。独立模块和系统通知沿用其自身布局，发送进度仍在气泡下方。

三种模式共用时间文字节点 `.sully-chat-timestamp`。

私聊和群聊的消息都由 `MessageItem` 渲染，类名和结构相同。群聊另在消息行上挂成员作用域类（`.sully-group-user-theme`、`.sully-group-member-theme-<序号>`、`.sully-group-default-theme`），组首成员气泡上方有发言人名 `.sully-chat-message-sender`，红包卡是 `.sully-chat-packet`，详见 [`group-chat.md`](./group-chat.md#消息渲染)。私聊和群聊按同一规则把消息并成一组：同一发言人（群聊里再区分是哪位成员）、相邻消息间隔不到 5 分钟。HTML 卡片和音乐卡片所在的消息行带 `.sully-chat-message-module`，卡片外层带 `.sully-html-wrap`，按聊天细节微调的模块位置居中或贴气泡列，不带消息头像。「加载历史消息」按钮带 `.sully-chat-history-load`。

云端即时对话那一轮跑过工具时，最后一条气泡下方显示工具记录胶囊 `.sully-chat-tool-trace`（「调用了工具：搜索网页 ×2 · 读取记忆」）。胶囊放在气泡列的正常文档流里，气泡下方的时间是绝对定位、贴着气泡列底边，所以会自动排在胶囊下面，两者不会叠在一起；改样式时不要把胶囊改成绝对定位或负外边距，否则又会压到时间上。胶囊自带浅底深字，任何壁纸上都看得清。布局字段 `chatHideToolTrace` 控制显示与否（默认显示），随角色装扮与整套预设保存；关掉只是不画，消息里的记录照常保留，再打开就回来。白框预览「普通聊天」第二条气泡带一份示例胶囊。

回复因达到输出上限被截断时（`metadata.outputLimitTruncated`，见 `docs/api-call-log.md`「达到输出上限、回复被截断」），这一轮最后一条正文气泡下方显示一行说明 `.sully-chat-output-limit-note`（点开后多一行去处提示 `.sully-chat-output-limit-hint`），私聊和群聊共用。和工具记录胶囊同一套写法：放在气泡列的正常文档流里，时间自动排在它下面；自带浅底深字，深浅色白框下都看得清；多选时不画。它是界面说明，不是正文，不进复制、上下文和导出。

自定义 App 写进私聊的消息，入口登记了 `openButton` 时，消息下方有一颗「打开」加 App 名字的小按钮 `.sully-chat-app-open`（规则见 [`custom-apps.md`](./custom-apps.md) 的「写入」）。和工具记录胶囊同一套写法：放在气泡列的正常文档流里、卡片外面，`.sully-chat-card` 和卡面的选择器碰不到它；自带浅底和主题色字，深浅色白框下都看得清；多选时不画。它是界面按钮，不是正文，不进复制、上下文和导出。

私聊加号功能按用户排序每页 8 项自动分页，未整理和装扮预览使用默认顺序；各页固定两行，避免第三页内容少导致面板和翻页圆点跳动。

## 白框统一契约（2026-09）

「全部」是收藏的汇总筛选，不是一种独立美化格式。复制提示词和协同提示词始终提供完整接口说明（包括 App 卡片、文件、日程和子类型），并保留布局与设计指导；接口参考不是必须全部输出的清单。实际输出默认保留原有聊天外壳、输入与头像结构，内容只要求普通聊天、语音条、转账、心象。各 App 卡片仅在用户明确点名时设计，未点名保留原样；局部作品只设计对应部分。

- `utils/chatWhitebox.ts`：固定选择器分组、卡片种类、CSS 作用域和完整设计要求的唯一来源。白框编辑器复制给 AI 的提示词与协同工作白框制作共用；协同验证器同样接受 `.sully-psyche*`。每个登记的类名都有一句中文说明，`describeChatClass('sully-chat-card-title')` 返回「卡片标题」，没登记的返回 `undefined`；说明面向用户，写短名词。新增稳定类名时，分组清单和说明各补一条，说明互不相同，两条之间一眼能分清。类名和区分用的 data 属性取值是给用户美化用的对外约定，发布后不得改名或删除，登记过的名称和取值由 `utils/beautyNamesSnapshot.ts` 的快照核对。`utils/chatWhitebox.test.ts` 检查清单里的名字都在源码里（只写在注释里的不算）、都有说明，`components/` 和 `apps/` 里用到的稳定类名都已登记，每种样例卡片都带着必有的部件。
- `components/chat/ChatCardSurface.tsx`：私聊/群聊共用的卡片边界。外层 `.sully-chat-card`，包含 `.sully-chat-card-surface` 和 `.sully-chat-card-content`。`data-card-kind` 对应 MessageType，`data-card-variant` 标识结算/日记等子类型，`data-role` 区分 user/assistant/system。旧卡片业务组件、操作回调和元数据继续保留，未写新 CSS 时保留原样。
- 圣诞活动卡沿用 `score_card`，用 `[data-card-variant="christmas_event_card"]` 单独选中。《第五分钟》的路线卡和旧守夜卡共用这个选择器。`ChristmasEventCard.css` 让外壳保持透明，卡片图文由 `.xmas-chat-card` 绘制，装扮预览中可用「圣诞卡片」样例检查。
- `utils/psycheAppearance.ts`：心象样式目录、解析和外观字段白名单。旧 `thinkingChainStyle/CustomColors/CustomCss` 继续读取；全局默认是 `OSTheme.chatPsyche`。角色设置优先于全局。心象设置保留显示开关、手动翻译 API 和可按用户空间共用或角色覆盖的心象提示词；内置风格和自定义颜色/CSS 都在聊天装扮的「心象」分类。翻译凭据、原文及译文不进入装扮分享。
- 导出格式仍是 `sullyos-chat-decoration` v1，新增可选 `parts.psyche={styleId,customColors?,customCss?}`。旧文件没有这个字段则不改变现有心象；整套导出包含它；显示开关、追加提示词、角色资料和聊天记录绝不导出。领取并应用心象外观不会开启模型推理。
- 样式顺序：布局基础 → 心象外观 CSS → 全局白框 → 角色白框 → 气泡 CSS → 关键操作保护。已有气泡 CSS 的覆盖顺序不变，白框现在可以明确覆盖旧心象 CSS。

### 预览与验收

`utils/chatPreviewFixtures.ts` 维护纯虚构的消息样例，类型表覆盖全部 MessageType，供开发回归使用。用户菜单由 `utils/decorationPreviewScenes.ts` 按预设 parts 和 CSS 明确指向的选择器筛选：心象只有折叠/展开，气泡显示普通聊天与语音，整套白框显示四类基础内容。App 卡片只有明确的 data-card-kind（及可选 data-card-variant）或专用选择器才出现，如 `.sully-chat-call-card` 对应通话回忆，`.sully-chat-system-notice` 对应系统提示。菜单不提供全类型记录，CSS 注释和声明值不作为内容声明。

`ChatDecorationSample.tsx` 通过 React 静态渲染复用真实 MessageItem，不挂载副作用或事件处理，不读取聊天 DB，不发送消息、不生成语音、不执行支付和跳转。`BeautyPresetPreview` 将样例与作者 CSS 放入 Shadow DOM；装扮库、白框编辑器和协同作品预览共用。缩略图只渲染首个相关场景，切换作品时不可沿用不受支持的场景。心象外观目录从 MessageItem 提取，避免再复制预设颜色。

基础工具类单独编译为 `components/chat/chatPreview.generated.css`，不依赖浏览器 CDN Tailwind 是否扫描过某条真实消息，也不复制当前角色的自定义 CSS。命令 `pnpm build:chat-preview`；`pnpm dev` 和 `pnpm build` 自动先生成。新增布局类后需重新生成，不手改生成文件。同一条命令还生成真实聊天用的 `chatRuntime.generated.css`，见下一节。

### 样式的先后

真实聊天里，一个元素上的样式按下面的顺序叠加，优先级相同时后面的盖过前面的：

1. **预编译工具类**（`components/chat/chatRuntime.generated.css`）：由 `components/chat/ChatRuntimeStyle.tsx` 装到 `<head>` 最前面，装一次后留着。它和第 3 项是同一批类名，只负责聊天第一次渲染时就有正确的布局，不用等浏览器编译；编译完成后以第 3 项为准。
2. `index.html` 里的公共规则和入口 CSS。
3. **页面 Tailwind** 在浏览器里生成的工具类，含 `short:`、`sm:` 等变体。同一元素上有两个同类的类（如 `w-2 w-5`）时，两份工具类都按类名排序，结果一致。
4. 按需加载的组件 CSS（`components/chat/*.css` 等）。
5. `ChatRuntimeStyle` 写在聊天节点里的三段：提示条兼容（`ChatNoticeCompat.css`）、左右让位（`chatSideInset.css`）、横屏收紧（`chatShort.css`）。它们要改掉工具类的结果，又要让作者的 CSS 盖得过，所以在页面样式之后、作品之前。
6. **作者的 CSS**：布局微调、心象、白框、气泡、头像框，最后是守护样式。

预编译工具类不放进聊天节点里：那样它排在第 3、4 项之后，叠在聊天上的弹窗、协同窗口里写的响应式类和组件 CSS 会被同名的普通类盖掉。第 5 项里也不放工具类。组件 CSS 里给卡片、面板兜底的规则写成 `:where(…)`，不和元素自己的工具类比先后（例：`ChatCardSurface.css` 的 `max-width`）。

没有用 CSS 层叠层（`@layer`）：层里的规则输给所有不在层里的规则，包括页面 Tailwind 自带的基础重置，第一次渲染时工具类会被重置盖掉。

`utils/chatRuntimeStyle.test.ts` 检查第 1 项的位置，以及第 5 项里没有放工具类。

HTML 卡片仍在独立 iframe 沙盒中；白框控制其外层和排版，不越过沙盒修改 HTML 内容。预览头部/输入栏是有同名钩子的示例外壳，卡片内容复用真实渲染器。

预览、缩略图和分享封面里没有弹窗（`.sully-chat-dialog`）、浮动提示（`.sully-toast`）、聊天提示条（`.sully-chat-strip`）和状态胶囊（`.sully-pill`）的样例，仅写了这几类的白框看上去和默认一样。检查它们要在真实界面里打开，用「选择元素」点到（见 [`beauty-element-picker.md`](./beauty-element-picker.md)）。

### 作者的写法

从 `.sully-chat-root` 定义配色，检查顶栏、输入栏、消息首尾/双方、心象折叠/展开、语音和转账各状态。不要依赖 Tailwind 类名或子元素序号。仅当用户明确需要 App 卡片样式时，使用对应类型的选择器；以下外壳变量也应限定在指定卡片上：

```css
.sully-chat-card[data-card-kind="world_card"] {
  --sully-card-background: #fffaf2;
  --sully-card-border: 1px solid #e6d9c8;
  --sully-card-radius: 18px;
  --sully-card-shadow: 0 4px 14px #4e382012;
}
.sully-chat-card[data-card-kind="world_card"] .sully-chat-card-content {
  font-size: 13px;
  line-height: 1.7;
}
.sully-psyche-card { border-radius: 18px !important; }
```

普通卡片将 `.sully-chat-card-face`（底板）挂在真正绘制底色的元素上，系统卡也只标记居中的底板。银晕用这个入口绘制银纸、深银底和金色切角。带有原作配色的封面及图片上的控件用 `.sully-chat-card-media`，可换色的标题横幅用 `.sully-chat-card-banner`。转账沿用专属入口，七夕、520 和 HTML 作品保留各自的画面。

内置白框会清掉卡片内按钮的底色、淡化边框颜色，已经套用的白框 CSS 又存在角色和主题里，改内置文件影响不到。自定义 App 快捷方式卡片的「打开」按钮因此始终带一圈与文字同色的描边（`ring-current`），不可用时整颗降低透明度，任何白框下都看得出是按钮、能不能点。

除顶栏、输入栏和消息布局的主要类名外，以下位置也有稳定类名：

| 位置 | 类名 |
|---|---|
| 顶栏 | `.sully-chat-online-status`、`.sully-chat-custom-status`、`.sully-chat-extra-action`、`.sully-chat-task-badge`（情绪分析中、记忆整理中） |
| 多选栏 | 顶栏 `.sully-chat-selection-bar`、`-selection-cancel`、`-selection-count`；消息旁的圆圈 `-selection-check`；底部操作栏 `-selection-actions`、`-selection-action` |
| 提示与历史 | `.sully-chat-poke`、`.sully-chat-system-notice`、`.sully-chat-history-load`、`-history-older`、`-history-newer`、`-history-end`、`-history-return`、`-history-latest` |
| 消息下方 | `.sully-chat-send-progress`、`.sully-chat-output-limit-note`、`.sully-chat-output-limit-hint` |
| 表情面板 | `.sully-chat-emoji-categories`、`.sully-emoji-thumb` |
| 加号里的换气泡 | `.sully-chat-bubble-search`、`-bubble-chip`、`-bubble-pill`、`-bubble-danger`、`.sully-chat-swatch-dot` |
| 加号里的功能按钮 | `.sully-chat-action`（带 `data-chat-action`）、`.sully-chat-action-icon`、`.sully-chat-action-label` |
| 切换会话 | `.sully-chat-switch-title`、`-switch-item`、`-switch-avatar`、`-switch-badge`、`-switch-name`、`-switch-description` |
| 圆点 | `.sully-chat-page-dot`、`.sully-chat-badge-dot` |
| 心象 | `.sully-psyche-subtitle`、`-status`、`-parallel`、`-parallel-pair`、`-parallel-original`、`-parallel-translation`、`-translation-tools`、`-view-switch`、`-translation-error`、`-actions-button` |
| 心象操作菜单 | `.sully-psyche-actions`、`-actions-title`、`-actions-item`、`-actions-cancel` |

加号功能按钮的 `data-chat-action` 标明是哪个功能，排序后请按功能编号定位，按页码或位置写的样式会随位置变化。取值登记在 `utils/chatActions.ts` 的 `CHAT_ACTIONS`，私聊和群聊共用，例如 `.sully-chat-action[data-chat-action="transfer"]`。「发语音」另带 `.sully-chat-action-voice`。

心象操作菜单挂在 `body` 下的弹窗里，选择器写 `.sully-psyche-actions-item`，前面不加 `.sully-chat-root` 或 `.sully-psyche`。

确认弹窗（`.sully-confirm*`）属于系统界面，归系统样式。角色名片的类名以 `.chat-profile-` 开头，清单 `PROFILE_SELECTORS` 和中文说明 `describeProfileClass` 在 `utils/chatProfileAppearance.ts`，内部的栏目按钮、角色名、心声正文、单条情绪、日程条目，以及名片自己的编辑框、输入框和按钮都有各自的名称。「设定」栏目里嵌的是神经链接的编辑器，除整体 `.chat-profile-editor` 和设定输入框外没有名称。群聊列表、桌面、状态栏等聊天以外的界面见 [`system-beauty-names.md`](./system-beauty-names.md)。

#### 卡片内部部件

卡片内部的标题、描述、角标等节点带统一的部件类名 `sully-chat-card-<部件>`，用卡片整体的 `data-card-kind` 区分是哪种卡片：

```css
.sully-chat-card[data-card-kind="music_card"] .sully-chat-card-title { font-size: 15px; }
.sully-chat-card[data-card-kind="music_card"] .sully-chat-card-subtitle { color: #7a6a9a !important; }
```

卡片从外到内是：`.sully-chat-card`（整体）、`-surface`（外壳）、`-content`（全部内容）、`-face`（绘制底色的底板），底板里才是头部、中部、底部。`-media` 是封面所在区域，`-cover` 是里面的图片本身。

每个部件对应固定的一种信息，同一种信息在不同卡片上用同一个部件名：

| 部件 | 标在什么上 |
|---|---|
| `-header` / `-body` / `-footer` | 头部、中部、底部三段区域 |
| `-item` | 列表里的一条：商品、门店、评论、答题、逐拍回放、参数 |
| `-label` | 品牌名、栏目名、小节名，以及数值前的名称（订单、合计、取餐码、好感度、事情经过） |
| `-title` | 卡片或条目的主文字（歌名、商品名、门店名、题目、第几章） |
| `-subtitle` | 标题下的一行、规格、作者、说话人、落款 |
| `-desc` | 正文、描述、预览文字 |
| `-quote` | 原话、点评、引用的原文 |
| `-value` | 数字本身，可带单位：分数、件数、距离、点赞、回合、取餐码的号码 |
| `-price` | 金额，包括合计与优惠 |
| `-badge` | 状态短词和标签（已签收、失败、未达标、TA 已察觉） |
| `-note` | 补充说明：整句的状态提示、报错、「共几条」「还有几项」、订单号 |
| `-time` | 日期与时间 |
| `-source` | 来源和归档标记（来自查手机、Shizuku Music、＋记忆） |
| `-action` | 按钮和可点的文字 |
| `-icon` / `-avatar` | 图标 / 头像 |
| `-cover` | 图片本身，没有图片或加载失败时是占位元素；不标在图片外面的容器上 |

- 每种卡片只带自己用到的部件。同一部件出现多次时（如点单卡的头部和每件商品都有标题），用 `-header`、`-item`、`-footer` 限定位置。
- 部件类名只用来定位，默认不写任何样式。节点上原有的 Tailwind 类、内联颜色和层级是已发布美化的依赖，加新名字时只追加。内联颜色要用 `!important` 覆盖。`-media`、`-banner`、`-face`、`-surface`、`-content` 在内置白框里有规则，不能为了定位挂到新节点上。
- 通话回忆卡的外层是 `.sully-chat-call-card[data-card-kind="call_card"]`，与契约票根一样不挂 `.sully-chat-card`：已发布的白框用 `.sully-chat-card[data-card-kind]` 统一重画卡片，挂上会改变它在这些白框下的样子。群红包的底板是 `.sully-chat-packet`，卡片整体的 `data-card-kind` 与转账同为 `transfer`。
- 桌宠发来的明信片、观察卡和表情包存成 `score_card`，用 `data-card-variant` 的 `pet_postcard`、`pet_view_card`、`pet_sticker_pack` 区分。
- 转账、协同文件、契约票根和七夕卡用各自前缀的类名，不重复加部件名。文件卡只有扩展名角标和底部说明用部件名。
  - 契约票根：`.tc-chat-ticket`，内部是 `.tc-chat-ticket-head`、`-brand`、`-badge`、`-title`、`-meta`、`-seal`、`-note`、`-foot`。
  - 七夕卡：`.qixi-chat-card`，内部是 `.qixi-chat-card__body`、`__eyebrow`、`__title`、`__en`、`__summary`、`__pair`、`__stats`、`__nodes`、`__footer`、`__orbit`、`__moon`。
- HTML 卡片的内容在沙盒里，只能调整外层，下方源码栏是 `.sully-html-source-bar`、`.sully-html-source-toggle`、`.sully-html-copy-button`。`.sully-html-wrap` 和 `.sully-chat-message-module` 由 HTML 卡片与音乐卡片共用；只改 HTML 卡片时写 `.sully-chat-card[data-card-kind="html_card"]`。

#### 弹窗与提示条

聊天里的弹窗、浮动提示、状态胶囊和提示条归白框写，不属于气泡的范围。清单和说明在 `utils/chatWhitebox.ts`，私聊和群聊共用。

弹窗只有一套部件名，靠 `data-chat-dialog` 区分是哪个弹窗，取值登记在 `CHAT_DIALOGS`。整体 `.sully-chat-dialog` 与遮罩 `.sully-chat-dialog-backdrop` 是并列的两个元素，各带一份标识：

```css
/* 所有弹窗 */
.sully-chat-dialog { border-radius: 14px !important; }
/* 只改消息操作菜单 */
.sully-chat-dialog[data-chat-dialog="message-options"] .sully-chat-dialog-title { color: #7a4b2a; }
/* 只改菜单里的删除键 */
.sully-chat-dialog[data-chat-dialog="message-options"] .sully-chat-dialog-item[data-chat-dialog-item="delete"] { background: #ffe9e6 !important; }
```

| 部件 `.sully-chat-dialog-…` | 标在什么上 |
|---|---|
| `-header` / `-title` / `-subtitle` / `-close` | 头部、主标题、标题下的一行、关闭键或返回键 |
| `-body` / `-footer` | 可滚动的内容区、底部按钮区 |
| `-section` / `-section-header` / `-section-title` / `-section-desc` | 一组设置、分组的标题行、分组标题、分组概述 |
| `-label` / `-desc` / `-note` | 栏目名与字段名、正文与功能说明、次要说明（共几条、第几页、空列表、报错文字） |
| `-callout` | 带底色的提示块，含带底色的报错 |
| `-item` / `-item-title` / `-item-desc` | 列表、菜单、设置里的一条，它的名称和说明 |
| `-icon` / `-avatar` / `-image` | 图标、头像、图片 |
| `-badge` / `-value` / `-time` | 小标签、数字、时间 |
| `-input` / `-input-wrap` / `-switch` / `-slider` | 输入框与下拉框、金额框这类画在输入框外面的外框、开关、滑杆 |
| `-choice` / `-choice-group` / `-check` | 几选一的每个选项、分段控件的轨道、勾选标记 |
| `-primary` / `-secondary` / `-danger` / `-action` | 主按钮、次要按钮、危险按钮、行内小按钮 |

- 转账详情 `.sully-chat-transfer-dialog`、心象操作菜单 `.sully-psyche-actions` 和角色名片沿用自己的类名，不带 `.sully-chat-dialog`。
- 条目名称用 `-item-title`，不用 `-title`：改弹窗标题时条目不会跟着变。
- 操作菜单（消息、表情包、分类）里的按钮都是 `-item`，另带 `data-chat-dialog-item`，取值登记在 `CHAT_DIALOG_ITEMS`。
- 选中的选项和条目、已勾选的圆圈带 `data-selected="true"`，分段控件的选项也一样；开关用自带的 `aria-checked="true"`。
- 公共组件 `Modal` 的 `chatDialog` 属性传标识，外层部件由它带上；不传时不输出任何聊天名称，别的应用里的弹窗不受影响。新增聊天弹窗时登记标识、传入属性，再标内部部件。
- 语音输入、发送异常说明和外挂字幕设置是原生 `<dialog>`，名称在 `<dialog>` 上，遮罩写 `.sully-chat-dialog::backdrop`。
- 字幕保存提醒（`subtitle-save`）嵌在字幕设置（`subtitle-settings`）里，日程项的长按菜单（`schedule-item`）嵌在日程与情绪（`schedule`）里，给外层写的部件样式对里面的同样生效。只改外层时在末尾加 `:not([data-chat-dialog="schedule-item"] *)`，「选择元素」给出的选择器已经带上。再出现嵌套的弹窗时登记到 `utils/elementPicker.ts` 的 `NESTED_DIALOGS`。
- 云端生成说明（`cloud-gen`）由系统外壳绘制，和「云端生成」胶囊一样在各应用里都带名称，白框样式只在聊天时生效。
- 弹窗大多挂在 `.sully-chat-root` 之外，选择器前不加它，也继承不到写在它上面的变量。顶栏里的情绪列表和情绪详情在它之内。
- 选项里显示气泡真实颜色的色点没有名称，改掉会误导选择。

其余几类：

| 界面 | 类名 | 区分用的属性 |
|---|---|---|
| 浮动提示 | `.sully-toast`、`-icon`、`-text` | `data-toast` 为 `success`、`error`、`info` |
| 状态胶囊 | `.sully-pill`、`-icon`、`-title`、`-note`、`-dots` | `data-pill`，取值登记在 `PILLS` |
| 聊天提示条 | `.sully-chat-strip`、`-title`、`-desc`、`-action`、`-close` | `data-chat-strip`，取值登记在 `CHAT_STRIPS` |
| 等待回复 | `.sully-chat-typing`、`-avatar`、`-bubble`、`-note`、`-dot` | |
| 生成状态提示 | `.sully-chat-generation` | |
| 转发记录展开页的消息 | `.sully-chat-forward-message`、`-sender`、`-bubble` | `data-role` 为 `user`、`assistant` |
| 多选操作按钮 | `.sully-chat-selection-action` | `data-selection-action` 为 `favorite`、`forward`、`delete` |

浮动提示和多数胶囊由系统外壳绘制，在各应用里都会出现；白框 CSS 只在会话页加载，所以样式只在聊天时生效。名称不用 `sully-chat-` 开头。

以下界面不开放，没有名称：

- 聊天装扮页、装扮制作器和日程卡片美化面板：样式写坏时要靠它们还原。
- 自助求助卡片、AI 服务同意、自定义应用请求调用模型的确认卡、失败提示和举报入口：内容必须完整可读，不接受改动。
- 协同工作、点单小程序、小剧场、群小游戏、表情库、收藏、对话校准、相机、看大图、裁剪图片、明信片等整页工具：各有独立版式。瑞一杯的定位弹窗和使用说明弹窗例外，带弹窗部件名（`luckin-location`、`luckin-help`）。节日活动、520 信纸和切换角色时的过场保留各自的画面。
- 弹窗里嵌的 API 配置表单，及其选择预设、编辑预设、选择模型、填写密钥的弹窗和保存提示：与设置共用，样式写坏会影响填写配置。
- 哔哔新互动提醒、通话中与见面中横条：由系统外壳绘制，未命名。

乐谱未指定 `coverStyle` 时，封面带 `.sully-chat-card-media[data-default-cover="true"]`。黑猫织雪只替换这种默认封面，作者选过的配色继续保留。好友圈分享与评论进入独立预览时会加载对应的折叠卡片样式。

外壳变量不强制抹除各卡片原有的内部背景；需要重画内容区时使用 `.sully-chat-card-content` 的后代选择器并覆盖相应内联样式。不要隐藏转账金额、状态、接收/退回、文件打开或返回/发送按钮。图片和表情保持比例，长文字能换行，避免持续模糊动画。

回归：`pnpm vitest run utils/chatWhitebox.test.ts utils/chatDecoration.test.ts utils/collaborationMakers.test.ts utils/beautyShare.test.ts`；另做手机宽度下的心象、转账、长卡片、滚动和旧预设验证。

内置白框「星轨 · 深空」「星轨 · 雾紫」「银晕」「黑猫织雪」在聊天装扮的全部/白框分类和「我的搭配」选择器中展示。入口由 `utils/builtinWhitebox.ts` 注册，使用本地静态素材，应用沿用角色选择确认流程。「银晕」的布局与配色在 `presets/chat/silver-halo.ts`，它合并同目录下的 `silver-halo.css` 和 `silver-halo-spacing.css` 供预览、安装和导出。图标下的淡星影只作用于加号功能页，发起转账的独立表单通过 `.sully-chat-transfer-compose` 定向适配。

黑猫织雪仅在显示时将两张原版 SVG 气泡边框缓存为三倍像素位图，同步放大切片坐标。原图或切片不匹配、解码失败时沿用原样。保存、分享及编辑继续使用 SVG。只有动画重置声明的样式无需注册逐行的动画监听。

「黑猫织雪」的布局和配色在 `presets/chat/snow-knit/index.ts`。同目录 `knit.css` 通过相对路径引用手绘 SVG，装扮加载时将图案内嵌到 CSS，预览、角色安装、单独更换背景和导出都走现有白框流程。围巾猫、蕾丝心垫和毛线团随壁纸撤换。顶栏用心形蒙版裁切头像，在线圆点跟随头像右下角。自定义状态和群聊人数保留原文。名字行沿用聊天备注开关，下面的情绪行超宽时显示省略号。聊天顶栏和输入栏共用带蝴蝶结的雪边。雪人的对话框显示实际 Token 数。生成星星和停止方形根据 `.sully-chat-trigger[data-icon]` 切换。加号与纸飞机使用 `tools.svg` 的左右两半，切换到底部生成或停止时保留操作提示。菜单的小配件共用 `charms.svg`，每格 80 × 80，四列五行，按功能定位。

左右气泡分别使用 `cloud.svg` 和 `blush.svg`，用 `border-image` 九切片保留雪团边缘和小雪点。图案仅用于 `.sully-bubble-tail-visible`。隐藏尾巴、单独替换气泡或素材尚未载入时，文字和底色仍需成对匹配。

标准顶栏沿用 `.sully-chat-name` 的备注开关。备注生效且和原名不同时，白框可显式显示默认隐藏的 `.sully-chat-original-name`。用量单位用 `.sully-chat-token-unit`。情绪栏提供默认隐藏的 `.sully-chat-buff-signature`，用 `display:inline-flex!important` 显示第一条情绪，同时收起同级 `.sully-chat-buff-chips`。需要并列显示时，可将签名按钮设为单行省略，隐藏 `.sully-chat-buff-signature[data-labels] > span`，在按钮的 `::before` 上用 `content: attr(data-labels)` 读取按原顺序用「 | 」连接的全部情绪。签名复用全部状态面板 `.sully-chat-buff-panel` 和详情 `.sully-chat-buff-detail`，不受原本需溢出才能展开的限制。关闭情绪栏或无情绪时不渲染签名。默认白框继续按可用宽度显示胶囊。

`.sully-chat-inputbar[data-panel]` 的当前状态为 `none`、`actions`、`emojis`、`chars` 或 `voice`。私聊普通菜单的图标外层用 `.sully-chat-action-page [data-action-icon="transfer"]` 等选择器，值见 `utils/chatWhitebox.ts` 的布局说明。精简模式和语音偏好都会影响按钮所在页及顺序。只替换直接子 SVG，保留按钮文字、禁用态和角标。自带图案的家园入口和群聊自定义面板沿用原组件。

银晕普通文字气泡按头像高度和时间戳留出间距，单行、自动折行和手动换行共用同一规则。正文行高仍可在聊天细节里调整。旧副本按原版分组高度和间距识别，显示时补上规则，保留个人覆盖，不回写存档。语音条、卡片和多选模式仍使用原布局。

显示银晕时，聊天页只对与原作一致的整组渐变使用预绘制纹理，保留中间的矢量轨道、用户改色和追加的覆盖规则。改动原版渐变后，运行 `pnpm exec node scripts/build-chat-textures.mjs` 并检查生成的背景和纸张。生成物只参与显示，预设、编辑、导出和历史存档仍用作者的 CSS。Android 自定义白框下的桌面壁纸在键盘占用底部时维持原尺寸，聊天舞台和输入栏仍按可用空间布局。

两款星轨的源文件与构建脚本在 `art/acid-orbit`。依次执行 `build-lace.mjs`、`build.mjs`、`build-builtins.mjs`、`build-preview.mjs` 可同步 CSS、导入文件和内置包。雾紫的小卡片使用 `lavender-card-palette.css` 的浅色卡底和深色文字。已有角色和全局白框显示时会识别旧雾紫的原始卡底规则，原位替换后仍按原顺序应用用户后续添加的 CSS。两款星轨的输入栏外壳和功能面板交界处不画边线，输入框保留描边。已经套用旧星轨的角色和全局装扮在显示时同样生效。蕾丝为用户提供的 CC0 scallop2（来源见 `art/acid-orbit/SCALLOP-LICENSE.txt`）。

### 舞台隔离与深浅色对比度边界

星轨深空和雾紫把输入焦点画在包住文字区与表情按钮的整圈圆角边框上。文字区内部保留光标，按钮键盘导航继续显示自己的焦点轮廓。显示旧版星轨时，原位替换对应的内置焦点规则，保留其后的个人覆盖。

- `.sully-chat-root` 仅包裹聊天舞台本身（顶栏、消息流、底部输入区／加号与表情面板，以及舞台内直出的转账详情弹层 `.sully-chat-transfer-overlay` / `.sully-chat-transfer-dialog`、日程变更卡 `.sully-schedule-change`）。设置弹窗（如心象设置）、装扮工坊与自由搭配面板、麦当劳小程序、瑞幸定位与帮助弹窗、全屏语音／图片预览、消息内展开的全屏转发／520 信纸弹层及全局确认弹窗均挂载或 Portal 到 `.sully-chat-root` 之外，独立聊天页外层带 `text-slate-900`（家园小手机 `homePhone` 模式除外，保留小手机自身配色与 `.home-phone .fixed` 高度约束），使深色白框的文字配色仅作用于聊天舞台，不向通用弹窗或表单继承。
- Tailwind Preflight 为 `input`、`textarea`、`select` 设置 `color: inherit`：浅色背景上的输入框与下拉框需要显式声明文字色与占位符色（如 `text-slate-800 placeholder:text-slate-400`；聊天默认浅色输入栏将 `text-slate-800` 放在 `.sully-chat-inputbar` 外壳上，兼顾防顶层白字继承与白框对输入栏的继承覆盖），深色底上的原生 `<select>` 与 `<input type="date">`／`<input type="time">` 声明 `[color-scheme:dark]` 并用 `[&_option]` 覆盖含 `<optgroup>` 在内的选项配色，避免 Windows / Chromium 原生弹出列表出现白底浅字。
- 内置白框的通用面板／卡片覆盖使用零权重的 `:not(:where(...))` 排除语义功能元素，避免抬高选择器权重压过后续状态规则：颜色色板点（`.sully-chat-swatch-dot`）、未读或状态角标点（`.sully-chat-badge-dot`）、分页指示点（`.sully-chat-page-dot`）、可扫描二维码白底区（`.sully-chat-qr-surface`）、进度条填充（`.sully-chat-meter-fill`），以及自带独立视觉设计的七夕活动卡（`[data-card-variant="qixi_event_card"]`）与 520 典藏卡（`[data-card-variant="like520_card"]`）。时光契约卡片的外层是 `.sully-chat-contract-card[data-card-kind="contract_card"]`，四套信笺主题直接应用在票根上。回归守卫见 `utils/__tests__/themeContrastInheritance.test.ts`。

角色名片心声保持原 `.chat-profile-thought` / `.chat-profile-caption` 选择器，长按展开编辑区采用显式浅底深字；不改变制作器示例格式，装扮预览不允许写心声。删除用顶层确认框，空值阻止回退日程心声。

角色名片 `.chat-profile-emotions` 内的单条情绪支持长按、右键或聚焦条目后回车编辑。编辑区 `.chat-profile-emotion-editor` 为显式浅底深字，预览不挂载写入操作。保留原列表/详情选择器；编辑仅修改名称、说明与强度，删除需确认。

### 减弱模糊（`data-reduced-blur`）

根节点带 `data-reduced-blur` 时，全站不做实时毛玻璃：`index.html` 的全局样式去掉 `backdrop-filter` 和聊天、桌面滚动区里的投影滤镜；聊天顶栏、输入栏、群聊顶栏、桌面卡片、日程小组件和外壳通过 `useReducedBlur()`（`utils/blurPolicy.ts`）换成更不透明的底色，保证去掉模糊后文字仍然可读。聊天页顶栏和输入栏各有一层全宽毛玻璃压在滚动列表上，中端机滚动掉帧主要来自这里。

三种情况任意一种成立就生效：

- Gecko 内核的浏览器（Firefox）；
- 系统开了「减弱透明度」；
- 用户打开了「外观 → 系统主题 → 动画与过场 → 减弱模糊」。

开关只负责把模糊关掉，默认关闭。它关着的时候，前两种情况照旧自动生效：那两种情况下实时模糊要么掉帧，要么违背系统的无障碍设置，所以没有「强行开回模糊」这个方向。开关也不按机型自动打开，要不要关由用户自己决定。前两种情况已经生效时，设置页的说明文字会提示这个开关不改变画面。

开关存在 localStorage 的 `sullyos_reduced_blur_v1`（值 `'1'` 是开，没有这个键是关），不放进 `OSTheme`：它是针对这台设备性能做的选择，不跟着外观预设和装扮分享走。它是各用户空间共用的键（登记在 `utils/userSpaces.ts`），因为 `index.html` 的内联脚本要在 React 启动之前按原键名读它并打上标记，冷启动不会先画一帧毛玻璃再变。运行时由 `installReducedBlurPolicy` 同步标记，切换开关立即生效；系统偏好变化时会把开关一起算进去。

写新界面时：用了 `backdrop-blur` 且去掉模糊后底色偏透的，用 `useReducedBlur()` 换一档更不透明的底色。桌面非纸感模式下的玻璃卡片（组件库的公共卡片 `WidgetCard`、角色消息栏与默认透明日程小组件）通过 `resolveReducedGlassCardStyle` 与桌面图标框、Dock 保持同一浅白半透容器底色（`rgba(255, 255, 255, 0.42)`），使各主题预设下桌面容器色调统一；由于减弱模糊会一并关掉桌面滚动区里的 `drop-shadow` 滤镜，卡片按 sRGB 相对亮度识别浅色前景字（`>= 0.5`）并补充轻量 `text-shadow` 保证亮色壁纸上的白字清晰度，中深色与彩色文字则保持无阴影干净显示。白框作者写的 `backdrop-filter` 在减弱模糊下同样会被全局规则去掉（带 `!important` 且选择器权重更高的规则除外），底色本身要够不透明，可读性不能只靠模糊。

启用率在使用统计的 `当前外观` 快照里（`减弱模糊`：开 / 自动 / 关，见 [`analytics.md`](./analytics.md#当前在用哪套外观)）。回归测试在 `utils/blurPolicy.test.ts`，其中一条会直接执行 `index.html` 里那段内联脚本。

### 文字备份后的空素材兼容
文字备份会清空装扮背景和自定义提示音。预设校验将空背景、空提示音规范化为未设置，保留布局、CSS、收藏编号和来源限制；旧收藏缺图不再阻止新装扮入库。不会从文字包恢复原图片或音频，非空的非法资源地址仍拒绝。


## 语音输入按钮与旧白框兼容

私聊与白框预览都使用 `ChatInputArea`。麦克风和笑脸使用 Phosphor 的 regular 图标，以可见轮廓等高居中。输入栏麦克风的 SVG 宽高用数字 24 兜底，`chatInputIcon.css` 负责缩放。银晕的 `--halo-mic-shift` 只将图标向笑脸移 4px，按钮和点击区域保持原位。旧版按输入框底图识别，保留自定义偏移。静态预览在独立的 Shadow DOM 中加载同一份样式。请勿把含变量的计算式写回 SVG 宽高属性，尺寸失效时图标会占满 36 像素的按钮。录音面板保留独立的 32 像素图标。

`utils/chatInputCssCompatibility.ts` 在显示时适配旧输入栏规则，真实聊天与静态预览共用。只有旧 `display:block/inline-block` 包裹层在出现麦克风时改为 flex；`display:contents` 和 grid 保持原布局。旧 `textarea + button` 定位继续作用于表情按钮，未明确指定语音按钮的输入区定位和隐藏规则排除麦克风及其子元素，避免通用隐藏规则吞掉新入口；纯配色规则继续作用于麦克风。明确指定 `.sully-chat-voice-button` 或语音 aria-label 的新样式保持原样。

输入框、麦克风和表情按钮的直接子节点关系保持不变；表情按钮仍是最后一个按钮，原有 `.p-2.shrink-0` 保留。没有语音入口的群聊和家园小手机维持旧层级。兼容处理仅作用于渲染副本，原作者 CSS、收藏、导入导出和分享内容不变；真实聊天按 CSS 内容变化记忆计算结果，不在输入时重复解析。

私聊「＋」最后一页提供「发语音」。在「设置 → 输入与发送」开启「语音键仅在『＋』中显示」后，输入行只渲染文字框与表情键，麦克风不占宽度，也没有透明热区。该偏好独立于白框和装扮分享文件。

新作品用 `.sully-chat-voice-button` 与 `.sully-chat-emoji-button` 分别设计输入行麦克风和表情按钮，文字输入用 `.sully-chat-textarea`。仅在 `.sully-chat-input-wrap:has(> .sully-chat-voice-button)` 下为麦克风留位。装扮静态样例演示默认双入口布局，录音与发送只在真实私聊中执行。

### 剧情放映厅的阅读美化

默认剧情使用游戏式输入栏。已有阅读作品保留原布局，输入框仍为 `.meeting-story-composer` 的第二个子元素，`.story-send-button` 仍在末位。原左侧「继续」键的位置由隐藏的占位元素保留。现在只有一个推进键，单独为左侧按钮写的样式需要移到 `.story-send-button[data-action="continue"]`。

选好阅读底稿后，在样式里使用以 `.meeting-reading .meeting-story-v2` 开头的选择器即可启用游戏式输入栏。这个选择适用于整份作品，包括媒体查询里的规则。注释、属性值和正文字符串不参与判断。移除所有这类选择器可以回到原布局。新旧布局都提供下面的通用类名。

```css
.meeting-reading .meeting-story-v2 .story-speaker { background: #39594f; color: #fffdf6; }
.meeting-reading .meeting-story-v2 .story-send-button { border-radius: 16px; }
```

新版输入栏的 `.story-speaker` 是当前身份名牌，`.story-compose-actions` 是操作行，`.story-note-toggle` 和 `.story-preset` 分别是关系和预设入口。推进键的 `data-action` 按当前操作取 `continue`、`send`、`retry`、`opening` 或 `stop`。请按类名和状态选择按钮，避免依赖顺序。样式随原有作品格式和署名 CSS 分享，切换时保留草稿。

制作器在 `.meeting-reading` 下展示角色摘要 `.meeting-story-summary`、底栏 `.meeting-story-footer`、备注 `.meeting-story-note`、输入框容器 `.meeting-story-composer` 和输入文字 `.meeting-story-input`。统一底色时在根上设置 `--meeting-paper`，卡片和底栏默认跟随纸色。用 `--meeting-story-bar`、`--meeting-story-card`、`--meeting-story-line` 单独调整底色或边线，标签、说明与输入字号分别用 `--meeting-story-label-size`、`--meeting-story-meta-size`、`--meeting-story-input-size`。在单个容器上重设变量即可局部覆盖。校验、预览与安装沿用剧情美化包格式。

## 横屏的左右让位

手机横过来、左右有刘海时，`.sully-chat-root` 的左右内边距由应用接管（`components/chat/chatSideInset.css`，盖过作品里写的左右 `padding`），保证顶栏按钮和输入栏不落进刘海区；背景照旧铺满。没有左右安全区时（竖屏、电脑、没有刘海的机型）不生效，作品写的内边距照常。

默认外观下顶栏和输入栏的底色铺回屏幕边。聊天写过白框时根节点带 `data-sully-own-chrome`，这两条栏留在内移后的范围里，边框、外边距和宽度全按作品来，不叠加铺底。剧情放映厅写过自定义 CSS、系统样式写到群聊列表顶栏（`.sully-group-list-header*`）时同样处理。`data-sully-*` 和 `.sully-side-*` 是应用内部用的，作品里不要依赖。

## 横屏的高度

手机横过来时聊天只有竖屏一半高，`components/chat/chatShort.css` 按下面的规则收紧。规则都带 `html[data-sully-short]`，竖屏和高的窗口不受影响。

| 时候 | 顶栏 | 消息区 | 输入栏与面板 |
|---|---|---|---|
| 平时 | 默认外观收紧；写过白框的聊天保持作品的高度 | 默认上下内边距减半，作品写的照常 | 不变 |
| 展开加号、表情、切换会话面板 | 同上 | 上下内边距归零，至少留一条，点它收起面板 | 面板只占剩下的高度，放不下就在面板里滚动 |
| 弹出键盘 | 整条收起，收起键盘即恢复 | 上下内边距归零 | 输入栏完整可见；引用条和表情联想压成一行 |

- 顶栏的收起写在 `.sully-chat-header` 外面一层，消息区内边距归零带 `!important`，作品的 CSS 盖不过去：主屏幕网页版横屏弹出键盘后只剩约 130px，不这样输入栏会被挤出屏幕。
- 作品把输入栏写成 `position:absolute`、靠消息区的 `padding-bottom` 留位时，横屏展开面板或弹出键盘期间，最后一条消息可能被输入栏挡住，收起后恢复。
- 「弹出键盘」一行在安卓上多半不生效，原因见 [`ui-conventions.md`](./ui-conventions.md) 第五节末尾的已知限制。
- 横屏弹着键盘点加号或表情时先收起键盘再展开面板，键盘上方放不下两者。
