# 界面约定 · 全站通用的 UI 规矩

这份文档收集跨 App 通用的界面规矩：文案、颜色、控件、弹窗、顶栏、空状态。新写界面或改现有界面时照着做；某个 App 有意破例的，在代码旁边写一句理由。

专题规矩另有文档，这里只给入口：删除和危险操作的确认见 [`destructive-confirmations.md`](./destructive-confirmations.md)，聊天装扮和深浅色边界见 [`chat-decoration.md`](./chat-decoration.md)，悬浮球和返回见 [`navigation.md`](./navigation.md)，iOS 顶部取色见 [`ios-status-bar-edge.md`](./ios-status-bar-edge.md)。

## 一、界面文字

1. **不写人人都想得到的操作说明。** 「长按可删除」「点击编辑」「左滑查看更多」这类说明不出现在界面上，交互本身就该让人摸得到。确实摸不到的，先改交互，而不是补一行说明。
2. **不写说明性的冗余文字。** 标题已经说清楚的，不再加副标题复述；按钮旁边不加「点这里可以……」。只有缺了就会让人误解后果的设置项（会删数据、会花钱、会发给模型）才补一句说明。
3. **面向用户的文字不出现开发用语。** 不显示开发代号（单字母代号、`DEMO`）、内部 key（分类英文名、字段名）、调试腔状态（「权限：未授权 / 订阅：未创建」）、开发备注。需要给排障用的信息放进开发调试面板，见 [`dev-debug.md`](./dev-debug.md)。
4. **默认值和占位不用英文。** `Unknown`、`User`、`New Character`、`No description yet.` 这类英文占位，在中文界面里很突兀；更要紧的是，写进数据的默认值会被当成真实人设发给模型。没有内容就留空，界面上按空状态显示，提示词里按「没有」处理。
5. **同一个概念全站一个叫法。** 第三人称统一写「TA」。数量单位跟着数据走：token 数写成「1200 tok」，不写斜杠拼接或 `∑` 这类调试格式。中英括注（「Credits 转账」「我 (User)」）去掉英文那半。
6. **长文本要截断。** 列表行里的备注、名字这类用户内容，给文字那一块 `min-w-0` 加单行截断，不能顶到右侧的金额或按钮。
7. **系统文字用书面说法。** 设置、弹窗、权限说明、报错、提示、机器人回复，写成手机系统设置那种正常书面语，正式而清楚：
   - 不用口语的动词和补语：「读不到、连不上、找不回来、还差、不对」写成「无法读取、无法连接、无法恢复、请填写、有误」；「再试一次」写成「重试」，「还没有 X」写成「暂无 X」。
   - 不用「这个、这把、这枚」：写「此应用、该 Token」，能省就省。不加「哦、啦、吧」这类语气词。
   - 不写当面叮嘱的句子，写陈述句或「请…」。称呼用「你」，不用「您」。
   - 报错写清原因和下一步，不露接口字段和开发用语；原始错误进日志。
   - 不要为了正式把句子写拗口，原本就正常的书面语不用动。
8. **有主题的应用保留自己的口吻。** 彼方、家园这类陪伴游戏，以及节日活动、桌宠、咖啡店、手账等，专门为主题写的文字（动作按钮、互动提示、游戏内反馈、空状态和加载短句、角色口吻的说明）按各自的氛围写，不套第 7 条：它们更像游戏，写成系统腔就没了味道。这些应用里与主题无关的纯系统文字（API、网络、存储、导入导出、删除数据的后果）仍按第 7 条。氛围短句盖住了「失败」这种状态时，前面补一句直说，例如「加载失败：记忆像卡在薄雾里了。」
9. **改界面文字前先搜旧文字。** 有代码靠报错里的字判断类型（`utils/errorSelfCheck.ts` 等），还有文字会随聊天记录或工具结果发给模型。改名时，手册（[`sully-11-handbook.md`](./sully-11-handbook.md)）里用「」引用的按钮名要一起改。用户的旧 Worker 和旧聊天记录里仍是旧说法，判断要两种都认得。
10. **界面文字默认不用破折号。** 用「——」把两个分句连起来的写法，换成逗号、句号，或拆成两句。有主题的应用同样适用。

## 二、颜色

1. **通用界面跟随主题色。** 设置、外观、聊天弹窗、档案、神经链接这些系统级界面，主按钮、开关打开态、选中态一律用主题色 token，不写死 violet、indigo、emerald、sky 之类的色板。用户换了主题色，系统界面就该跟着变。主题色有几档，按用途取：
   - `primary`：用户选的本色。开关打开态、选中描边、提示圆点，不放文字。
   - `primary-fill` + `on-primary`：主按钮和实底选中块（`bg-primary-fill text-on-primary`，按下或悬停 `bg-primary-fill-focus`）。按钮字色由主题色算出来，浅色主题是深字，不写死 `text-white`。
   - `primary-text`：强调色文字（选中页签、数值、链接），在白底和页面灰底上都看得清。
   - `primary-light`：选中选项块、提示图标的浅底，上面的字用 `primary-text`。
   这几档由 [`utils/accentTokens.ts`](../utils/accentTokens.ts) 按用户的色相、饱和度、亮度在运行时推导：本色配白字够清楚就用本色；把本色压深 15 个亮度以内能配白字，就压深后配白字；否则保留本色、换深字。樱花、日落两个预设是例外，保留本色底白字、本色文字的原样（名单在 `KEPT_PRESETS`），这是按喜好保留的取舍。新加的组件用这几档，不再新写「主题色底 + 白字」。
2. **按钮分三层。** 主操作用 `primary-fill`；次要操作用浅灰底（`bg-slate-100 text-slate-600` 一档）；删除、清空、重置这类毁灭性操作用 `red-600` 白字。同一个区块里不出现第四、第五种颜色的按钮。按钮不带彩色投影。
3. **自带强调色的 App 在内部保持一致。** 有鲜明自身风格的 App（Spark 的红、深色游戏风页面等）可以不跟主题色，但 App 内部只用自己那一套，不混进系统主题色或第三种颜色。
4. **对比度。** 文字和底色至少 4.5:1：浅色底上的白字、深色底上的深字都不行，`red-500`、`orange-500` 配白字也不够，用 `red-600`、`orange-700`；装饰光斑、渐变不能压在文字后面把字吃掉。
5. **字号按用途定下限。** 全站没有字号设置，双指缩放也关着，用户没有办法自己放大，所以默认字号就要看得清：
   - 说明、报错、按钮、表单标签、决定行为的状态：12px 起（`text-xs`）。优先用 `components/os/fieldStyles.ts` 里的 `FIELD_HELP_CLASS`、`ROW_SUB_CLASS`。
   - 时间、计数、次要标签、输入框上方的小标签：11px（`FIELD_LABEL_CLASS`）；角标、底部页签、卡片页脚这类拥挤处 10px。
   - 颜色同样要满足第 4 条。浅底上最浅用 `slate-500`（`slate-400` 只有 2.56），彩色小字用 600、700 档或 `primary-text`；深底上的白字不低于 60% 不透明度。
   - 装饰（删掉也不会让用户少知道一件事的英文眉题、编号、邮戳、仿真界面）和缩略图、分享图不设下限。
   - 登记过的美化元素（[`chat-decoration.md`](./chat-decoration.md)、[`system-beauty-names.md`](./system-beauty-names.md)、桌面组件）不改默认字号：没写字号的作品会跟着变大，卡片可能换行、撑高，压到按原尺寸画的底图和边框。例外是剧情放映厅的标签和说明（`.meeting-story-label` 12px、`.meeting-story-meta` 11px）：它们是要读的说明，装扮作品又很少画固定尺寸的底图，默认值按本条定，统一写在 `utils/meetingAppearance.ts`。
   - `utils/smallText.test.ts` 按文件登记了小于 10px 的处数，只减不增；新增装饰小字时到表里加数。

## 三、控件

全站共用的积木都在 `components/os/` 下，新界面直接用，旧界面改到时顺手换掉手写的版本。

| 需要 | 用这个 | 不要用 |
|---|---|---|
| 开 / 关 | `components/os/Switch.tsx` 滑动开关，打开态是主题色 | 原生 `<input type="checkbox">`、各页手写的 `w-11 h-6` div |
| 两三个短选项里选一个 | `components/os/SegmentedControl.tsx`：灰色轨道铺满整行、选项等分，选中块主题色实底 | 每处手写一排胶囊按钮、只包住文字宽度的分段条 |
| 列表多选 | `components/os/Checkbox.tsx` 自定义勾选框 | 原生 checkbox / radio |
| 返回上一级 | `components/os/BackButton.tsx` | 每个 App 自己画箭头 |
| 删除 / 危险确认 | `useConfirmDialog()`，见 [`destructive-confirmations.md`](./destructive-confirmations.md) | 用 `<Modal>` 手写两颗按钮、原生 `confirm()` |
| 报错 / 提示 | toast 或应用内弹窗 | 原生 `alert()` / `prompt()` |
| 折叠区 | `fieldStyles.ts` 的 `COLLAPSE_ROW_CLASS`：标题在左、箭头在右；上方的细分隔线由外层加 `border-t border-slate-100` | 原生 `<details>` 的默认三角、带边框的折叠框 |
| 几家里选一家（语音引擎、识别平台） | 一行一家、细线隔开，行首 `components/settings/ChoiceMark.tsx` 圆点；有配置项的行右侧「配置」展开，展开内容缩进到名字下方 | 每家一张带边框的卡片 |
| 设置分区卡片与卡片里的行 | `fieldStyles.ts` 的 `CARD_CLASS`（卡片）、`CARD_HEADER_CLASS` + `CARD_TITLE_CLASS`（卡片头，标题在卡片里面）、`ROW_CLASS` + `ROW_TITLE_CLASS` / `ROW_SUB_CLASS`（行）、`INLINE_BUTTON_CLASS`（行内小按钮）、`CALLOUT_*_CLASS`（浅底提示块）；进入下一级的行尾用 `CaretRight` | 裸放在页面底色上的设置行、卡片里再套描边小框、用「→」「>」文字当箭头 |
| 卡片里的小节标题 | `fieldStyles.ts` 的 `SECTION_HEADING_CLASS` | 小号加字距的输入框标签样式 |
| 单行 / 多行输入框、下拉框（系统页） | `components/os/fieldStyles.ts` 的 `FIELD_CLASS`，上方标签用 `FIELD_LABEL_CLASS`，说明文字用 `FIELD_HELP_CLASS` | 每处自己写一套边框、底色和字号 |
| 搜索框 | `components/os/SearchField.tsx`，匹配用 `utils/textSearch.ts` 的 `matchesSearch`，见本节「搜索」 | 手写 `<input>` 加 `toLowerCase().includes()` |
| 数字输入 | `inputMode="decimal"` 的文本框，或隐藏原生上下箭头 | 露出浏览器自带调节箭头的 `type="number"` |
| 选一张图片 | `hooks/useImagePicker.tsx` 的 `useImagePicker`：选完清值、忙碌时不重复打开、失败提示一次并记日志；头像、图标用 `components/os/ImageCropDialog.tsx` 的 `useCropPicker`，见 [`image-picking.md`](./image-picking.md) | 每处手写 `<input type="file">` 加处理函数 |
| 看大图 | `components/os/ImageViewer.tsx` 的 `useImageViewer`；自带操作的页面用同文件的 `ImageStage` | 自己写预览层 |
| 横向可滑的一排（页签栏、筛选条、工具条） | `components/os/OverflowRow.tsx`：放不下时被截的那头渐隐并出箭头 | 隐藏了滚动条的裸 `overflow-x-auto` |

再补几条：

1. **同类设置用同一种控件。** 一个弹窗里，开关就是滑动开关，不和勾选框、胶囊按钮混着用。
2. **删除入口不能只靠鼠标悬停。** 手机上没有悬停，`opacity-0 group-hover:opacity-100` 的删除按钮等于不存在。删除放进长按菜单、编辑模式或常驻的小按钮。给鼠标用的悬停浮现写在 `[@media(hover:hover)]:` 里；不加这层时，iOS 会把可点元素上的第一次点按当成悬停，按钮浮现、点击不派发，卡片要点两次才打开。
3. **一个面板只有一个出口。** 左上返回和右上关闭不并存，底部「取消」和右上「关闭」也不并存。二级面板只保留右上角关闭，或只保留左上返回，二选一。`Modal` 自带右上角关闭键，底部只放一颗主按钮（`MODAL_PRIMARY_BUTTON_CLASS`，删除类用 `MODAL_DANGER_BUTTON_CLASS`），不再放「取消」；确有第二个实际动作时用 `MODAL_SECONDARY_BUTTON_CLASS`。
4. **横向一排要按 375px 宽的手机核对。** 手机上滚动条不常驻，挤出屏幕的项用户既看不到，也不知道能滑，所以一律用 `OverflowRow` 兜底。页签名里不带状态文字（「已接入」之类），状态放进对应面板；设置卡片里的页签栏到五个及以上时间距随屏宽收窄（`components/settings/amsgSettings.css`）。
5. **原生取色器、原生日期控件**只在没有自定义版本时用，用了要配 `color-scheme` 让深色页面下不刺眼，见 [`chat-decoration.md`](./chat-decoration.md)。
6. **卡片里不再套带边框的框。** 一张卡片里的多项设置排成行，行与行之间用细分隔线（`border-t border-slate-100`）。角色记忆页的「月度核心记忆」淡主题色卡片和日度记忆时间线保留原来的样子，它们本身就是这一页的视觉重点。
7. **面板头部的淡主题色底。** 「标题 + 统计数字、下面一大块内容」的面板（MCP 工具服务器、API 调用记录）头部铺一层很淡的主题色底，一眼分清头部和内容；普通设置分区卡片已有标题行隔开，不加。
8. **必填项没填好就标红。** 点保存时把所有没填好的必填项一次标出来：输入框加 `aria-invalid`，`FIELD_CLASS` 会把描边变红；缺什么用红字写在主按钮正上方（表单长了要滚动，写在表单末尾会看不到）。改好一项就撤掉那一项的红框。参考 `components/settings/ApiPresetEditorModal.tsx`。
9. **别的 App 的组件放进设置页，换成系统样式。** 同行的视频理解设置、语音测试在设置页里用系统的输入框、下拉框和按钮，不带同行自己的紫色；`CompanionApiTest` 传 `look="system"`。
10. **点按区域 40px 起。** 图标和文字可以长得小，能点到的范围不能小；关闭、删除类优先保证，密集的一排可以到 36px，相邻两颗的范围不能重叠，也不能盖住旁边的正文、输入框或整行可点的行。
   - 卡片窄、放不下足够大的按钮时，卡片只展示，编辑收进一个入口打开的面板。像素家园的素材卡片只有一百来像素宽，每个标签都带删除键会比预览图还高，所以标签只读、固定一行，放不下的写「+N」。
   - 普通按钮用伪元素向外扩，外观不变：`relative before:absolute before:-inset-1.5 before:content-['']`，每边扩「(40 − 现在的尺寸) ÷ 2」，带边框的多扩 1px。元素本来就是 absolute、fixed、sticky 时不加 `relative`；类名写在单引号字符串里时省掉 `before:content-['']`，免得引号把字符串截断。
   - 伪元素会被外层的 `overflow-hidden`、`overflow-x-auto` 和 `clip-path` 裁掉，也可能让滚动容器多出几像素滚动。遇到这种情况改用内边距加等量负外边距（`p-2 -m-2`），或只往一侧扩。
   - 间距小于两边扩出去的和时，先拉开间距。点了直接生效、没有确认的删除键宁可小一点，也不伸到相邻内容上。
   - 登记过的美化元素不用伪元素，也不加 `relative`、内边距，外面不套层，文字也不包进 `<span>`：作者常拿 `::before`、`::after` 画装饰，还会按「谁直接包着这颗按钮」「按钮里的 span」写样式，结构一变就会错位、变色。用 `components/chat/tapArea.tsx`，它在按钮里放一个空的透明 `<i>`，不占位，按钮的结构、文字和 `onClick` 都不动。弹窗部件 `sully-chat-dialog*` 除外，按普通按钮处理。
   - 公共件 `Modal` 的关闭键、`Switch` 和 `BackButton` 已经够大，直接用。开关上下排列时中心距留到 40px。

### 搜索

- **匹配**：忽略大小写和全半角、去首尾空格，空格隔开的多个词都要命中，每个词按连续子串。默认不用按字符顺序的模糊匹配，隔得很远的几个字凑巧都在也会命中，短词的结果会乱；查找聊天记录提供「模糊匹配」开关，默认关。例外：CSS 代码（空格有意义）、3D 家具（短名字缩写）、记忆校准（带打分的缺字匹配）。
- **输入框**：一律用 `SearchField`，例外登记在 `utils/searchFieldUsage.test.ts`（网址栏、按回车才请求的外部搜索、CSS 代码）；3D 家具架不是 React 界面，用原生搜索框。它负责放大镜、清空键、回车只收键盘；输入法组字期间不通知外面，列表不会按半截拼音跳动。主题应用用 `inputClassName` 传自己的样式。
- **点结果、滑列表时收键盘**：给 `SearchField` 加 `dismissOutside`，可滚的列表带 `overflow-y-auto` 类名（弹着键盘时只放行带它的滚动区）。不要在 `pointerdown` 里失焦：键盘一收页面就重排，手指底下换成别的选项，抬手会选错。其他输入框、以及会改变页面高度的面板用 `utils/outsideGesture.ts` 的 `onOutsideGesture`。
- **占位文字**写「搜索 + 对象」，不写匹配原理；主题应用保留自己的口吻。
- **什么时候出现**：列表超过 10 项才显示搜索框。
- **没搜到**写「未找到匹配的 X」，和「暂无 X」分开；同时选着分类时给「显示全部」，点了回到全部分类、保留关键词。
- **只显示前 N 条时写明总数**，照 `apps/Character.tsx` 挂载世界书的写法。
- **改词回到第一页并滚回顶部**；打开结果再返回时，词、页码和滚动位置还在。
- **搜内容的结果**显示日期和命中处附近的片段并高亮，点一下跳到原处，能返回结果列表。
- **取数**：要读库的搜索延迟 200～300 毫秒、可取消、丢弃过期结果；内存里的列表直接过滤，很长时配 `useDeferredValue`。

## 四、弹窗

1. **遮罩统一。** 通用弹窗的遮罩是 `bg-black/40` 压暗，不另做毛玻璃。同一个 App 里不出现一会儿模糊一会儿不模糊。
2. **弹窗打开时，悬浮球不能点。** 快捷导航悬浮球和音乐悬浮球挂在 App 容器外面，层级天然比 App 里的弹窗高。所以通用弹窗（`Modal`、`ConfirmDialog`、`BeautyConfirmDialog`）打开时会在根节点上挂 `data-sully-modal-open`，悬浮球据此压暗并关掉点击。自己手写的全屏弹窗，用 `utils/modalOpenMarker.ts` 的 `useModalOpenMarker(open)` 挂同一个标记。
   悬浮球默认位置压住页面内容不算问题：用户可以把它拖走。
3. **两种弹窗分工，尺寸跟内容走。** 要用户挑选或填写的用 `Modal`（标题靠左、右上关闭、底部一颗主按钮）；只问「要不要做」的用 `ConfirmDialog`：300px 宽的居中小卡，图标、标题、后果说明居中，底部「取消」和确认两颗等宽按钮；确有第二种做法时用 `requestChoice`，三颗按钮竖屏上下叠放、横屏一排。不要用 `Modal` 加两颗按钮去做确认。设置类弹窗里的卡片 padding、按钮高度也和里面的字号匹配。横过来的手机上两种都会加宽，把高度让给正文；`Modal` 再弹出键盘时整张卡片一起滚，保证输入框滚得出来。竖屏横屏都一样，键盘弹出、弹窗变矮之后，正在输入的框会滚回可见范围（公共层负责，见第五节）。深色主题的应用传 `darkSheet`：深色底，从屏幕底部弹出，其余行为不变，不必另写一套底部面板（像素家园的「编辑素材」）。`ConfirmDialog` 和报错框没有输入框，弹出键盘时去掉图标、收紧留白，标题和按钮都留在键盘上方。
4. **能滚动要看得出来。** 内容区限高时，最后一项不能被切掉半截贴着底部按钮；要么让内容区留出底部空间，要么显示滚动提示。
5. **层级要压得住 App 自己的浮动栏。** App 里有 `z-index` 很高的底栏、工具条时，弹窗要么挂到 `document.body`，要么把那条栏在弹窗打开时收起来，不能让弹窗下半截被盖住。
6. **原生 `<dialog>` 的直接子元素不写百分比高度。** `<dialog>` 默认高度随内容（`fit-content`），iOS 的 WebKit 会把它直接子元素的百分比 `height` / `max-height`（含 `h-full`、`max-h-full`、带 % 的 `calc()`）算成 0，整块内容塌没、只剩灰色背景；Chrome 不会这样，电脑上看不出来。要限高就写在 `<dialog>` 自己身上，子元素用 `max-height:inherit` 或 dvh / px；或者先给 `<dialog>` 定一个确定的 `height`，子元素再用百分比。参考 `components/share/BeautyConfirmDialog.css` 末尾那条。

## 五、顶栏与状态栏

1. **自己管顶部安全区的 App 用 `--chrome-top` 让位。** 在 [`utils/safeAreaApps.ts`](../utils/safeAreaApps.ts) 名单里的 App，顶栏外层写 `paddingTop: 'var(--chrome-top)'`，或 `max(最小值, var(--chrome-top))`。
   - `--chrome-top` 同时让出系统安全区和 SullyOS 自己画的状态栏，状态栏隐藏时自动收回成安全区高度。只写 `--safe-top` 时，电脑和手机网页里安全区是 0，顶栏会压到 SullyOS 状态栏上。
   - 不要手写 `calc(var(--safe-top) + 1.5rem)`：状态栏隐藏时它收不回去，iOS 上会多出一截空白。
   - 外层和内层只加一次；固定高度的顶栏拆成外层（让位、背景）加内层（栏高）。
   - 名单外的 App 由外壳统一让位，自己不要再加。
   - 通话中／见面中横条会算进 `--chrome-top`，按约定让位的顶栏自动避开，不会被横条盖住。
   - 首次启动确认页这类在外壳挂载之前显示的页面例外：那时还没有状态栏，继续用 `--safe-top`。
   - 外观页的「浏览器全屏」只隐藏浏览器工具栏，不清零这些安全区变量，见 [`browser-fullscreen.md`](./browser-fullscreen.md)。
2. **深色顶栏要声明。** SullyOS 状态栏在桌面上用桌面字色；进了 App 默认是深字。桌面字色是为壁纸挑的，深色外观常配白字，放到 App 的浅色顶栏上就看不清，所以 App 里不再沿用它。深色顶栏的元素加 `data-statusbar-tone="light"`（状态栏换白字），浅色顶栏什么都不用加。同一页里同时显示着带 light 的节点、又要换回深字时，用 `data-statusbar-tone="dark"`，它优先。属性只能放在当前真正显示的节点上，条件隐藏的节点不要带。iOS 主屏幕版和安装包默认隐藏 SullyOS 状态栏，这个属性在那里不起作用，也没有副作用。
   - 颜色由用户决定的页面（聊天装扮和白框、小窝上传的墙纸）代码里没有条件可挂，改用 [`utils/statusBarToneProbe.ts`](../utils/statusBarToneProbe.ts) 在运行时实测：顶栏量渲染后的实际底色，墙纸取图片顶上一条的平均色，按白字和深字谁对比度高来定声明。只在装扮、墙纸这类输入变化时量一次；内置墙纸在同一文件里按地址登记好深浅，直接查表、不发请求；用户填的第三方墙纸地址带 `crossOrigin` 试取一次。量不出来（图片底、对方不给跨域、认不得的颜色写法）就退回原来的静态声明。测出浅底时不写 `dark`，免得压过同屏弹窗自己的 light。
3. **不要自己画假状态栏。** App 需要在顶部留白时，用一块 `var(--chrome-top)` 高的空白，不要再画一份时间和电量：iOS 上系统状态栏一直都在，会叠成两条，时间还可能对不上。
4. **返回键统一。** 用 `BackButton`，放在左上角；全屏沉浸页（3D、地图）可以用带底色的圆形版本保证看得见，但位置不变。
5. **横屏让开左右刘海。** 手机横过来时刘海、圆角在左右两侧，用 `--safe-left` / `--safe-right` 让位（竖屏是 0，和 `--safe-top` 一样以 `index.html` 为唯一来源，不直接写 `env(safe-area-inset-left)`）。原则是内容内移、背景铺满，所以边距不加在外壳上，否则壁纸和舞台两侧会露出边条。
   - App 的根节点由外壳统一处理：带 `data-sully-side-inset` 的容器会给里面的根节点加左右内边距，新 App 什么都不用写。根节点自己写了左右内边距的以它为准，要写成 `max(原值, var(--safe-left, 0px))`。
   - App 里另开的整屏页（`absolute` / `fixed` 铺满、自带底色）加 `.sully-side-inset`。`<dialog>` 不适用（重置样式会盖掉它），直接在里面的顶栏和内容上写。
   - 已经内移的容器里，通栏的顶栏、底栏加 `.sully-side-bleed`，底色铺回屏幕边、内容不动。只用在文档流里的通栏条。用户写过美化 CSS 的聊天、协同窗口、剧情放映厅，换了主题的日记，以及系统样式写到顶栏的群聊列表（根节点带 `data-sully-own-chrome`）不铺，见 [`chat-decoration.md`](./chat-decoration.md)。
   - 绝对定位、贴着左右边的控件不受上面几条影响，自己写 `max(原值, var(--safe-left, 0px))`。
   - 壁纸、舞台要自己铺满并处理左右的 App 登记进 `utils/safeAreaApps.ts` 的 `SELF_SIDE_SAFE_AREA_APPS`。
   - 嵌在界面里的小手机、悬浮设置面板这类小容器把这两个变量清零，里面的页面不用再让一次。
6. **判断横竖用根节点上的标记。** `utils/iosStandalone.ts` 在 `<html>` 上写 `data-sully-orientation`（`landscape` / `portrait`）、`data-sully-short`（横过来的手机：手机和平板按屏幕短边不超过 500px 分，电脑按窗口高度）和 `data-sully-side-notch`（横屏且左右真有安全区，上一条的内边距规则只认它）。
   - 不用 `@media (orientation)` 或自己比宽高：小屏手机竖屏弹出键盘后，剩下的窗口宽大于高，会被当成横屏。JS 里用 `isLandscapeViewport()`。
   - 样式里写 Tailwind 的 `short:` 前缀（横过来的手机）和 `short-kb:`（再加上弹出键盘，iPhone 这时可见高度只有一百多像素），或在 CSS 里写 `html[data-sully-short] …`。`short:` 不抬高优先级，但排在普通类之后，`short-kb:` 又在 `short:` 之后，所以直接写就能盖过同一元素上的普通类，叠在聊天上的界面也一样（样式的先后见 [`chat-decoration.md`](./chat-decoration.md#样式的先后)）；用户美化里的同名规则照常盖过它。
   - 只有这几种情况要写成 `short:!…`：同一元素用行内 `style` 设了这个属性；同一元素的 `sm:` 等断点设了它（断点排在 `short:` 之后，横过来的手机宽度也够得上）；组件 CSS 或内置主题 CSS 给这个元素设了它；父级的 `space-x-*` / `space-y-*` 管着这个外边距。后两种在旁边注明在压谁。美化 CSS 能写到的界面里，弹出键盘后靠它才能滚到输入框和按钮的那几条（公共弹窗 `Modal` 的 overflow）也带 `!`，不让作品盖掉。
   - 组件只关心自己那一块有多大时继续用容器查询。桌面网格沿用自己的 `data-launcher-orientation`；动作微调和合影里要求转屏的界面用途不同，也不并进来。
7. **横过来的手机高度只有竖屏的一半，按钮优先看得见。** 按 375px 高算，弹出键盘后主屏幕网页版只剩约 130px、安装包约 190px。排布沿用竖屏，靠缩小、限高和滚动解决，所有改动都写在 `short:` / `short-kb:` / `html[data-sully-short]` 里，竖屏不动。
   - 弹窗：外层留边距，卡片 `max-h-full` 加纵向 flex，正文 `min-h-0 overflow-y-auto`，按钮行 `shrink-0`。
   - 整页：装饰、头像、说明先缩小或隐藏，顶栏里的几行并成一行；主要按钮固定在底部，中间一段滚动。通话的挂断、播放页的播放键属于必须一直看得见的。
   - 弹出键盘：顶栏整条收起，输入栏和正文留下，收起键盘即恢复。隐藏的元素不能是正在输入的那个输入框的上层。
   - 图片：按高度设上限（`max-h-[60dvh]` 一类），写了 `aspect-ratio` 的改成按高度算宽度，保持比例。
   - 键盘有没有弹出只有 `utils/iosStandalone.ts` 一处判断：样式用 `short-kb:` 或 `body.ios-keyboard-open`，脚本用 `isSoftKeyboardOpen()` 和 `onSoftKeyboardChange()`，不自己比较窗口高度。安卓安装包听键盘插件（`@capacitor/keyboard`）的事件；其余环境（iPhone、iPad、安卓浏览器、不带插件的旧安装包）按「比没弹键盘时矮了一截」算。没在输入时窗口变矮不算键盘，分屏和收起地址栏不会误判。
   - **键盘弹出时，整个页面就是键盘上方那一块，界面不用自己避让。** `index.html` 里三条规则负责，都挂在 `body.ios-keyboard-open` 上：
     - `body` 的高度跟着 `--app-height` 收到键盘上沿，并带上 `transform`，成为所有 `fixed` 后代的定位范围。外壳、挂在 `body` 上的遮罩和底部面板照常写 `fixed inset-0`、`bottom: 0`，会一起收短。只在键盘弹出时才这样，平时 `fixed` 仍按窗口定位。
     - 因此遮罩和整屏页不为键盘单独限高，也不改 `top` / `bottom` / `margin`；`short-kb:` 里只写收起顶栏、收紧留白这类排版。`Modal` 等少数遮罩仍写着 `max-height: var(--visual-viewport-height)`，管的是没弹键盘的时候：iPhone 主屏幕版的外壳比屏幕多出底部安全区一截，挂在外壳里的遮罩要减掉它，挂在 `body` 上的不用。
     - 原生 `<dialog>` 在浏览器顶层，不受 `body` 影响，单独把底边抬到键盘上沿并限高。写 `inset: 0; margin: auto`（居中）或 `margin: auto 0 0`（贴底）都能用。顶上默认让出状态栏，铺满整屏、自己让位的弹窗写 `--dialog-top-gap: 0px`。
     - `fixed inset-0` 加 `items-center` 或 `items-end` 的遮罩，直接放在里面的卡片不超过遮罩，放不下时卡片自己滚。
   - 例外只有一种：遮罩写在 CSS 或行内样式里，或者面板直接 `fixed` 贴底时，面板高度不能用 `vh` / `dvh`。这两个单位仍按整个屏幕算，面板会比遮罩高，标题和输入框被推到屏幕上方外面。写成 `calc(var(--visual-viewport-height, 100dvh) * .82)`，或 `max-height: 100%`。
   - 正在输入的框由 `utils/iosStandalone.ts` 在变矮后滚回可见范围，弹窗不用各写一份。Safari 标签页弹键盘时会把整页往上推，同一个文件负责拉回顶部；小幅度的推动拉不回来，差的那截写进 `--visible-page-top`，由上面的规则补上。脚本里不要再用 `visualViewport.offsetTop` 给元素补位置，会补两次。跟着按钮弹出的 `fixed` 菜单不能假定从窗口左上角算起：外壳、弹着键盘的 `body`、原生弹窗都可能是它的定位范围，先放到左上角量出起点再换算（`components/settings/SettingsSelect.tsx`）。
   - 要按可见高度算尺寸时用 `--visual-viewport-height`。iOS 弹键盘时窗口高度可能不变，`@media (max-height)` 也仍按整个屏幕算。
   - 改这几条规则、键盘判断、弹窗外层，或发版前，在模拟器里跑 `node scripts/ios-keyboard/run.mjs`：它用 Safari 打开完整应用，真实点按输入框，看有没有露在键盘上方。单元测试只能模拟高度数字，看不出输入框被盖住。新的弹层写法加一条到 `scripts/ios-keyboard/scenarios.mjs`。
   - 滚动位置要跨转屏保留的容器用 `components/call/keepScrollThroughRotation.ts` 的写法。
   - 内嵌页（iframe）里没有根节点标记，用 `(min-width: 560px) and (max-height: 430px)` 判断，竖屏弹出键盘不会命中。

横屏的目标是放得下、点得到，不重新排版。

已知限制：

- 安卓浏览器里焦点留在输入框时，有两种情况判断不准，点一下别处再点回来即恢复，安装包不受影响：第一次转到某个方向，这个方向还没量过没弹键盘的高度，弹着键盘也按没弹处理；进入分屏后窗口变矮，按弹出键盘处理。
- 往期七夕活动的「音乐」「退出」按钮落在左右刘海区，会盖住进度圆点和角色头像；圣诞旧版守夜页蜡烛下的名字与按钮文字重叠。

尚未验证：

- 安卓的键盘判断（安装包的插件事件、浏览器的窗口变矮）只有测试覆盖，未在真机验证，键盘弹出后实际剩多高也没有量过。
- iPhone 的真实键盘在 iOS 26.4 模拟器里看过 `scripts/ios-keyboard/scenarios.mjs` 列出的几处，Safari 标签页和主屏幕版都看过；iOS 27、真机和安卓浏览器没有看过。通话、哔哔写评论、送审表单等只用缩小可视高度的方式模拟；屏幕高 375px 的机型横屏弹出键盘约剩 100px，这个数是推算的。
- 各应用以 844×390、左右各 59px 刘海为准逐页看过。667×375 只看过横屏改动涉及的页面，浏览器上下栏都在、高度更矮的窗口没有逐页看。
- 应用锁遮罩页附言有好几行时（内容居中、不能滚动），以及转账详情等少数弹窗。
- 真机刘海在左、在右两个方向的观感，视频通话横屏时的双指手势，通话或放歌途中来回旋转时声音是否连续。

留给大屏排版一起做的：聊天、设置等两栏；电子宠物桌面角色头顶的气泡被横幅挡住；同行「上下分屏」裁掉角色头顶；彼方 SAR 对话的房间背景偏小；装扮预览、聊天装扮预览左右分栏；存钱罐收尾页的蛋糕预览偏小。

## 六、空状态、加载与失败

1. **没配置也要看得出它是什么。** 桌面组件、卡片在没数据、没配置时，照样画出完整样式（用示例数据、调淡），再叠一行提示去哪里配置；不能只剩一个标题和一个横杠。
2. **图片加载失败用自己的兜底。** 头像、封面、表情、图床图片加载失败或地址为空时，显示项目自己画的占位（首字母头像、纯色封面、灰色贴纸），不能露出浏览器的裂图图标，也不能把 `alt` 文字露出来。`src` 为空时干脆不渲染 `<img>`。用 `TokenImg` 显示、没有合适占位的图（如立绘）加 `hideOnError`。
3. **生成有失败态。** 依赖模型生成的区块要区分「还没生成」「生成中」「失败了」三种状态，失败时给重试入口。不能所有非成功情况都显示「生成中…」。用户点了生成要等模型的地方，统一用 [`hooks/useGeneration.ts`](../hooks/useGeneration.ts) 管状态、[`components/os/GenerationStatus.tsx`](../components/os/GenerationStatus.tsx) 显示：

   ```tsx
   useGenerationsSettled('checkphone:', reload); // 写在持有列表的那一层，任何一项写完都重新读库
   const generation = useGeneration(`checkphone:${char.id}:order`);
   const generate = () => generation.run('正在生成购物订单', async gen => {
       const data = await safeFetchJson(url, { method: 'POST', headers, body, signal: gen.signal }, 0, 0, meta);
       const orders = parseOrders(extractContent(data));
       if (!orders) throw new Error('模型返回的内容格式有误。请重新生成。');
       gen.commit(); // 之后开始写库，不能再停
       await saveOrders(orders);
   });
   <GenerationStatus generation={generation} onRetry={generate} />
   ```

   - **能停。** 停止后请求中断，不算失败、不提示、不写入结果，原有内容保留。写库之前调 `gen.commit()`，已经停止时它会抛出，后面的写入不执行。刚发起 0.5 秒内的停止不算，防双击误触。
   - **离开页面照常跑。** 状态按 key 存在模块里，离开再回来仍显示生成中、仍能停，失败原因也还在。结果由生成任务写库，不靠发起时那份页面的闭包。列表和存档用 `useGenerationsSettled(前缀, 重新读库)` 刷新，由持有它们的那一层订阅整类 key：生成途中可以退回列表、关掉弹窗、翻到别的条目，那时没有人订阅单个 key，列表停在旧内容上，再点开会重复请求或把新结果盖掉。`useGeneration` 的 `onSettled` 只放和当前这一项有关的动作，如弹出结果、把没发出的话放回输入框；离开后也必须做的（删草稿、清进度）写在生成任务里。等确认、选图期间后台可能刚写完，确认后的修改按库里最新的内容改，不把界面手里的整份写回。同一个 key 同时只跑一轮，连点不重发。切换用户空间会重新加载页面，状态随之清空。
   - **多步任务写出进度。** 每一步调一次 `gen.progress('正在总结第 2 / 7 天')`，离开再回来看到的也是当前这一步。读屏会念出每次更新，所以按步更新一句短话，不按字数或百分比刷新。
   - **失败写在原处，只写一处。** 写明原因和下一步，配重试；不再弹提示条，也不 `console.error`。原始错误照样进日志，见 [`dev-debug.md`](./dev-debug.md#原处已提示)。原因由 `describeGenerationError` 统一给出：任务里抛的中文说明原样显示（第一句是标题），英文原始报错不显示。
   - **重试用原来的输入。** 失败后用户的输入仍在，重试不重复写入用户消息。
   - **服务商忙时的自动重试由公共层处理。** 等待期间「生成中」那句后面会加上「服务繁忙，正在重试（1/2）」，不用另写；没用 `GenerationStatus`、自己写那行文字的用 `generationText`。其余失败不要自己再发一次：服务商可能已经计费。规则见 [`api-call-log.md`](./api-call-log.md#自动重试)。
   - 外观：默认单独占一块，`layout="inline"` 是一行；深色背景用 `tone="dark"`；有主题的 App 用 `text`、`className` 和 `run` 的第一个参数换成自己的口吻和样式，行为不另写。自己管状态的页面照 `GenerationView` 的形状传一份，也能用这个区块。
4. **空状态在同一个 App 里长一个样。** 同一 App 的几个页签，空状态的图标、字号、配色一致；文字要看得清，不能用接近底色的浅色。
