# 系统界面的美化名称

桌面、底栏、状态栏、悬浮球、迷你播放器、锁屏、确认弹窗和群聊列表里的元素带稳定类名，供自定义 CSS 和「选择元素」定位。清单、中文说明和作用域在 `utils/systemBeautyNames.ts`，测试在 `utils/systemBeautyNames.test.ts`。

用这些名称编写的「系统样式」见 [`system-style.md`](./system-style.md)，聊天里的名称见 [`chat-decoration.md`](./chat-decoration.md)，组件样式见 [`launcher-widgets.md`](./launcher-widgets.md)，选择元素见 [`beauty-element-picker.md`](./beauty-element-picker.md)。

## 规则

- 类名是给用户美化用的对外约定，发布后不得改名、删除或换到别的元素上，只能新增。登记过的名称在 `utils/beautyNamesSnapshot.ts` 里有一份快照，测试核对它们仍在清单和源码里，新登记的一起写进去。
- 类名本身不带样式，应用自己的 CSS 和 JS 不依赖下面标「新」的名称。例外是系统样式的守护样式、桌面与锁屏自检（见 [`system-style.md`](./system-style.md#防止无法使用)），以及群聊列表判断系统样式有没有写到顶栏（`apps/GroupChat.tsx` 的 `ownListHeader`）；改这些名称所在的 DOM 时一起核对。
- 界面原本就有的语义类名直接登记，不再起第二个名字。需要新名称时用 `sully-<界面>-<部件>`，部件词沿用聊天卡片的含义：`-title` 主文字、`-subtitle` 标题下的一行、`-desc` 正文、`-note` 补充说明与「共几条」、`-label` 名称、`-value` 数字、`-badge` 状态标记、`-item` 列表里的一条、`-cover` 封面、`-action` 按钮。
- 登记新名称时，在分组清单和说明里各补一条。说明面向用户，写短名词，与其他系统名称，以及聊天、角色名片、日程卡、交换日记的名称都不重复。
- 没有样式意义的纯布局容器不起名。
- 根节点上的 `data-sully-orientation`、`data-sully-short`、`data-sully-side-notch`（横屏标记，见 [`ui-conventions.md`](./ui-conventions.md) 第五节），以及 `data-sully-side-inset`、`data-sully-own-chrome` 和 `.sully-side-inset`、`.sully-side-bleed` 是应用内部用的，不属于美化名称，不登记，作品里不要依赖它们。

## 接口

| 导出 | 用途 |
|---|---|
| `SYSTEM_SELECTOR_GROUPS` | 分组清单，每条是单个类名。桌面组件的 `.sully-widget*` 取自 `utils/launcherWidgetCss.ts` |
| `describeSystemClass(className)` | 查中文说明，带不带点都可以，没登记的返回 `undefined` |
| `SYSTEM_SCOPE_REGEX` | 选择器必须以清单里的完整类名开头，后面可以接属性、伪类和后代；接反斜杠或非 ASCII 字符不算。它只管开头，校验系统样式用 `utils/systemCustomCss.ts` 的 `compileSystemCss` |

作用域按完整名字匹配，不按前缀。`sully-statusbar-hidden` 和 `sully-statusbar-compact` 是挂在 `<html>` 上的状态类，按前缀放行的话，以它们开头的选择器会选中整个页面。`.sully-phone-shell` 和 `.sully-shell-content` 包着所有应用，出于同样的原因不登记。

## 按应用区分图标

桌面格子和底栏图标位都带 `data-launcher-item="<应用标识>"`，图标在它里面：

```css
/* 桌面和底栏里的聊天图标 */
.launcher-desktop [data-launcher-item="chat"] .sully-app-icon-tile { background: #ffd9e6 !important; }
/* 只改底栏里的。除动森皮肤外，底板不裁切里面的图片，换过图标时图片要一起设 */
.sully-dock-item[data-launcher-item="chat"] .sully-app-icon-tile,
.sully-dock-item[data-launcher-item="chat"] .sully-app-icon-image { border-radius: 50% !important; }
/* 只改桌面上的 */
.launcher-cell[data-launcher-item="chat"] .sully-app-icon-label { color: #d6457a !important; }
```

换过图标时图片铺满底板，底板的底色只在图片透明处可见。开启「保留透明图标原轮廓」后图片按比例完整显示，底板默认没有底色、边框和圆角，自己设的底色会露在图片四周。

- 应用标识是 `types.ts` 里 `AppID` 的值，自定义 App 是 `capp:<包标识>`，组件是 `widget:<种类>`，写法见 [`launcher-layout.md`](./launcher-layout.md)。
- 从组件库添加的组件，标识带 `#` 后缀，如 `widget:chatPreview#k3x9a`。按种类定位用 `.sully-widget[data-widget-kind="chatPreview"]`，或前缀匹配 `.launcher-widget-slot[data-launcher-item^="widget:chatPreview#"]`。
- 未读角标 `.sully-app-icon-badge` 与 `.sully-app-icon` 相邻，不在它里面。按应用限定时写 `[data-launcher-item="chat"] .sully-app-icon-badge`，前面加 `.launcher-desktop` 或 `.sully-dock` 才能通过校验。
- `data-launcher-kind` 区分条目所在位置和类型：`app` 桌面图标、`widget` 组件、`dock` 底栏图标。
- `.launcher-desktop` 的 `data-launcher-orientation` 为 `portrait` 或 `landscape`。
- `.sully-app-icon` 也出现在其他复用同一图标组件的地方，那里没有 `data-launcher-item`。

## 清单

标「新」的是为美化补的名称，其余是界面原有的类名。

### 桌面

| 类名 | 说明 |
|---|---|
| `.launcher-desktop` | 桌面 |
| `.launcher-pages` / `.launcher-page` / `.launcher-grid` | 翻页区、单页、网格 |
| `.launcher-cell` / `.launcher-cell-app` | 每个条目占的格子；`-app` 只在图标格子上 |
| `.sully-launcher-glow` 新 | 背景光斑，动森皮肤和组件页没有 |
| `.sully-launcher-sticker` 新 | 自由贴纸 |
| `.sully-launcher-dots` / `.sully-launcher-dot` 新 | 页码栏、圆点。当前页的圆点带 `data-active="true"` |

### 应用图标与底栏

| 类名 | 说明 |
|---|---|
| `.sully-app-icon` 新 | 图标与名称整体，是按钮 |
| `.sully-app-icon-tile` 新 | 图标底板 |
| `.sully-app-icon-image` 新 | 图标图片，用户换过图标或自定义 App 带图标时才有；动森皮肤不显示用户换的图标，只有自定义 App 带的图标才有 |
| `.sully-app-icon-glyph` 新 | 没有图片时的内置图案或首字 |
| `.sully-app-icon-label` 新 | 应用名称。自定义 App 组件下方的名称也用它 |
| `.sully-app-icon-badge` 新 | 未读角标，目前只在底栏的聊天图标上 |
| `.sully-dock-area` 新 | 底栏所在区域，调整底栏离屏幕底边的距离用它 |
| `.sully-dock` 新 | 底栏，底色和边框画在这里，另带 `data-launcher-dock` |
| `.sully-dock-item` 新 | 底栏里每个图标的位置 |

### 桌面组件

`.launcher-widget-slot` 是组件占的格子，`.launcher-widget-face` 是定比的外框，`.launcher-widget-placeholder` 是整理模式下组件无法显示时的提示。组件本体 `.sully-widget`、卡片和部件的清单见 [`launcher-widgets.md`](./launcher-widgets.md)。

### 整理模式

| 类名 | 说明 |
|---|---|
| `.launcher-editing` | 整理中的桌面，和 `.launcher-desktop` 在同一个元素上 |
| `.launcher-edit-bar` / `.launcher-edit-button` | 顶部一行、加号与「完成」 |
| `.launcher-edit-item` | 整理中可拖动的图标与组件 |
| `.launcher-widget-remove` | 组件右上角的删除键 |
| `.launcher-drag-ghost` | 拖动中跟手的副本，挂在 `body` 下，见下 |
| `.launcher-drop-slot` / `.launcher-drop-preview` | 落点所在格子、落点提示框（不能放时带 `is-blocked`） |
| `.launcher-dock-drop` | 图标拖到底栏上方时的底栏 |

拖动按 `data-launcher-*` 属性和元素的实际尺寸计算，改格子和网格的尺寸、位置会影响拖动落点。

跟手的副本挂在页面最外层，且不带 `data-launcher-item`（`components/launcher/dragGhost.ts`）。以 `.launcher-desktop`、`.sully-dock` 开头或按应用限定的样式从拖起到落稳期间对它不生效。

### 其他桌面形态

| 类名 | 说明 |
|---|---|
| `.special-home-pages` | 特殊桌面整体，`data-special-home` 为 `homely`、`companion`、`mobilegame`、`tamagotchi` |
| `.special-home-front` | 特殊桌面首页 |
| `.homely-desktop` | 居家桌面 |
| `.sully-launcher-companion` / `-mobilegame` / `-tamagotchi` 新 | 陪伴、手游、电子宠物桌面 |
| `.special-widget-board` / `.widget-horizon` / `.special-board-tools` | 组件页、组件页背景、组件页工具栏 |

组件页里的网格和组件与普通桌面相同，名称通用。

### 壁纸

`.sully-shell-wallpaper` 是壁纸层，`.sully-shell-wash` 是进入应用后盖在壁纸上的遮罩。

### 状态栏

| 类名 | 说明 |
|---|---|
| `.sully-statusbar` | 状态栏 |
| `.sully-statusbar-time` 新 | 时间 |
| `.sully-statusbar-icons` 新 | 右侧图标区 |
| `.sully-statusbar-model` 新 | 自定义 App 调用模型期间显示的图标 |
| `.sully-statusbar-signal` 新 | 信号图标 |
| `.sully-statusbar-battery` 新 | 电量整体，内含 `-battery-value` 数字、`-battery-icon` 电池图标、`-battery-level` 电量填充 |
| `.sully-statusbar-charging` 新 | 充电标记 |
| `.sully-statusbar-model-badge` 新 | 同上，状态栏隐藏时单独显示 |
| `.sully-statusbar-error` 新 | 「查看报错」按钮，不受状态栏开关影响 |

### 悬浮球

| 类名 | 说明 |
|---|---|
| `.navigation-ball` | 悬浮球与面板整体，位置写在内联样式里 |
| `.navigation-ball-toggle` / `.navigation-ball-face` | 悬浮球、球面图案。设置里的预览也用 `-face` |
| `.navigation-ball-panel` | 快捷导航面板 |
| `.sully-nav-ball-item` 新 / `.navigation-ball-action-icon` / `.sully-nav-ball-label` 新 | 面板里的按钮、图标、名称 |
| `.navigation-ball-target-kind` | 槽位指定了角色或世界时的小字 |

### 迷你播放器

`.sully-floating-ball` 是整体。收起时里面是 `.sully-mini-player-ball`，展开时是 `.sully-mini-player-panel`，以下部件全部为新增：

| 类名 | 说明 |
|---|---|
| `.sully-mini-player-cover` | 封面 |
| `.sully-mini-player-state` | 收起时封面上的播放状态图标 |
| `.sully-mini-player-progress` | 播放进度条 |
| `.sully-mini-player-handle` | 展开时左侧的拖动条 |
| `.sully-mini-player-title` / `-subtitle` | 歌名、歌手 |
| `.sully-mini-player-action` | 控制按钮，`data-mini-player-action` 为 `prev`、`play`、`next`、`collapse`、`hide` |

### 锁屏

| 类名 | 说明 |
|---|---|
| `.sully-lockscreen` 新 | 锁屏，壁纸画在这里 |
| `.sully-lockscreen-overlay` 新 | 壁纸上的遮罩 |
| `.sully-lockscreen-time` / `-subtitle` 新 | 时间、时间下方文字 |
| `.sully-lockscreen-notice` 新 | 消息提醒，内含 `-notice-icon`、`-notice-title`、`-notice-time`、`-notice-desc` |
| `.sully-lockscreen-hint` 新 | 底部解锁提示 |
| `.companion-themed-lock` | 陪伴桌面的主题锁屏整体，出现时没有上面的时间、提醒和提示 |

### 确认弹窗

`ConfirmDialog` 和 `BeautyConfirmDialog` 共用一张卡片：`.sully-confirm` 整体、`-title` 标题、`-desc` 正文、`-actions` 按钮区、`-action` 确认键、`-cancel` 取消键，全部为新增。「AI 服务同意」和「App 停用提醒」复用同一张卡片，名称相同。

### 群聊列表

全部为新增：`.sully-group-list` 列表页、`-header` 顶栏（底色分别画在上方留白 `-header-top` 和内容行 `-header-row`）、`-back` 返回键、`-title` 页标题、`-create` 创建按钮、`-item` 条目、`-avatar` 头像、`-name` 名称、`-note` 成员数、`-empty` 空列表提示。

群聊列表归在系统清单，不用 `sully-chat-` 开头：白框 CSS 只在会话页里加载，对列表页不生效。

## 只有整体名称或没有名称的界面

- 居家、陪伴、手游、电子宠物桌面和陪伴主题锁屏：只有整体名称，内部未命名。
- 组件库面板、组件设置面板、报错自检弹窗、`ErrorDialog`：未命名。
- 普通弹窗 `Modal`：只有聊天里打开的带名称，归白框，见 [`chat-decoration.md`](./chat-decoration.md#弹窗与提示条)。
- 顶部浮动提示 `.sully-toast*` 与进度胶囊 `.sully-pill*`：归白框，不在系统样式的范围内，只在聊天时可以改。
- 通话中与见面中横条、同行中返回胶囊、特别时光顶部横条、好友圈提醒：未命名。
- 应用内锁遮罩、应用停用提示页、开机动画：未命名。

## 选择元素

以下名称平时设了 `pointer-events:none`，已加进 `TAP_THROUGH_NAMES`，从系统样式出发选择时放行：`sully-statusbar`（时间一侧除外）、`sully-statusbar-model-badge`、`sully-launcher-dots`、`sully-launcher-dot`、`sully-launcher-sticker`、`sully-app-icon-image`、`sully-app-icon-badge`、`sully-mini-player-state`、`sully-mini-player-cover`。`sully-launcher-glow` 铺满整个桌面，不放行，只能手写。

状态栏右侧的子元素从 `.sully-statusbar` 继承 `pointer-events:none`。锁屏是 `PhoneShell` 里单独的一套渲染，拾取器的挂点不在其中，锁屏里的名称只能手写。
