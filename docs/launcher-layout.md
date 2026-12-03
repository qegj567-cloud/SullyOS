# 默认桌面布局

默认皮肤和动森皮肤的主屏（`apps/Launcher.tsx`）是一张按页排列的坐标网格。App 图标和桌面组件各占一块格子，用户长按进入整理模式后可以把它们拖到任意页的任意空位。布局模型全部是纯函数，放在 `utils/launcherLayout.ts`，测试在 `utils/launcherLayout.test.ts`。

改桌面的排布逻辑、存储字段、DOM 结构之前，先读这份。组件本身（有哪些、实例和设置怎么存、取数、模板组件、组件样式）见 [`launcher-widgets.md`](./launcher-widgets.md)。

## 数据长什么样

布局存在主题里：`OSTheme.launcherLayouts`，竖屏和横屏各一份，跟着主题一起进备份、外观预设和美化分享。

```json
{
  "launcherLayouts": {
    "portrait": {
      "items": [
        { "id": "widget:clock", "page": 0, "col": 0, "row": 0, "w": 2, "h": 2 },
        { "id": "music", "page": 0, "col": 0, "row": 3 },
        { "id": "widget:chatPreview#k3x9a", "page": 1, "col": 0, "row": 0 },
        { "id": "widget:calendar", "page": 2, "col": 0, "row": 0 }
      ]
    }
  }
}
```

每个条目有页号 `page`、左上角所在的列 `col` 和行 `row`（都从 0 开始），和一个 `id`。`id` 有四种写法：

- App 直接用 `AppID` 的值，比如 `"music"`、`"gallery"`。
- 用户装的自定义 App 用 `capp:<包标识>`，比如 `"capp:demo.ledger"`，见下文「自定义 App」。
- 组件的默认实例用 `widget:<种类>`，比如 `"widget:clock"`。这样的 id 只有八个，列在 `LAUNCHER_WIDGET` 里。旧数据里的方图 `widget:image` 已并入照片组件，见 [`launcher-widgets.md`](./launcher-widgets.md#方图并入照片组件)。
- 从组件库加出来的组件实例用 `widget:<种类>#<后缀>`，比如 `"widget:chatPreview#k3x9a"`。写法和实例的设置存在哪见 [`launcher-widgets.md`](./launcher-widgets.md)。

组件条目还可以带 `w`、`h`：用户在这个方向上给它选了非默认的尺寸。等于这个方向的默认尺寸时不写，App 条目从来不写。默认尺寸由种类表给出，所以以后调整某种组件的默认大小，不需要迁移已存的数据；变大后越界或和别人重叠的条目，会在读取时被补到空位上。

上面例子里的时钟选了 2 × 2，其余组件都是默认尺寸。例子里没有 `landscape`，表示横屏还没单独整理过，读取时跟着竖屏走（见下文）。

## 网格与占格

| 方向 | 每页列 × 行 |
|---|---|
| 竖屏 | 4 × 6 |
| 横屏 | 8 × 4 |

App 图标占 1 × 1。组件的可选尺寸登记在 `utils/launcherWidgetKinds.ts` 的种类表里，第一个是默认尺寸，完整的清单见 [`launcher-widgets.md`](./launcher-widgets.md) 的「组件清单」。横屏另有一套尺寸的组件（月历竖屏 4 × 6、横屏 4 × 4）在种类表里单独写横屏那套；某个尺寸在这个方向的网格里放不下时，这个方向就不提供它（`widgetSizesFor`）。条目实际占几格由 `itemSize` 按条目自带的 `w`、`h` 给出，没带的按 1 × 1。

列数和行数是固定常量（`LAUNCHER_GRID`）。已存的坐标是按这两个数写下的，改了它们，原来的坐标就对不上了，所以要改必须同时配一次数据迁移。

格子在屏幕上的大小随页面变化。竖屏 6 行平分页面高度，页面本身不做纵向滚动：一旦每页能竖着滚，手指在桌面上一划就容易被纵向滚动吃掉，横划翻页会变涩。横屏每行至少 6rem，屏幕矮放不下时，这一页可以纵向滚动。

哪些组件「当前可用」由 `availableLauncherWidgets` 决定。默认实例：时钟、角色卡、日程、月历默认可用；正在播放看 `launcherMusicVisible`（没设置时算开着）；三张装饰图看 `launcherWidgets` 对应槽位里有没有图；再去掉 `launcherRemovedWidgets` 里列出的。之后按对象键的顺序接上 `launcherWidgetInstances` 里带 `#`、种类认识的实例。种类不认识的实例（比如模板被删了，或者来自别的构建）不算可用。不可用的组件不渲染、不占格。

## 一个方向的布局是怎么得出来的

入口是 `resolveLauncherLayout`，每次渲染都算一遍，不写回存储。

**这个方向存过**（`launcherLayouts.<方向>.items` 是数组）：先定每个组件条目的尺寸，存着的 `w`、`h` 在这个方向的可选尺寸里就沿用，不在（没写、只写了一边、不是正整数、不是可选尺寸）就用这个方向的默认尺寸；结果里每个组件条目都带 `w`、`h`。再按存储顺序逐条检查，id 当前可用、没越界、不和已放下的条目重叠，就保留原位。其余可用的条目（越界的、重叠的、重复的、字段不合法被丢掉的，以及存储里根本没有的，比如新上线的 App）依次放进「从第 0 页起、逐行从左到右找到的第一个放得下的位置」。补位时组件排在 App 前面，让大块先占位、图标再填缝。最后去掉没有条目的页。当前不可用的 id 不出现在结果里，但也不从存储里删（见「保存」一节）。

这套归一化要对任何输入都不出错。外观预设和美化分享带的是整份主题，布局可能来自别的构建、带着这里不认识的 id、坐标越界或互相重叠；测试里有一组脏数据和随机输入的用例钉住这一点。

**竖屏没存过**：从旧字段推出来（`deriveLegacyPortraitLayout`），排出来的样子和桌面改成坐标网格之前一致。用到的旧字段是图标顺序 `launcherAppOrder`、第二页四个大格的顺序 `launcherPinwheelOrder`、音乐的显隐、三张装饰图的槽位。推法：

- 第 0 页：时钟、角色卡、第 1 组 8 个 App。
- 第 1 页：日程卡，下面四个 2 × 2 大格，按风车顺序放音乐、第 2 组前 4 个 App、后 4 个 App、方图格；音乐关掉时不占位，后面的往前补。方图格原来放方图，现在平时不占位；只有方图迁移落盘布局时（`deriveLegacyPortraitLayout` 的 `squareImageId`），这一格放迁出来的照片实例。
- 第 2 页：左上、右上装饰图，下面宽图，再往下第 3 组 App；没有的图不占位，App 往上提。
- 第 3 页起：每页 8 个 App。
- 最后单独一页：月历。

推的时候只摆默认实例，组件用种类表里的默认尺寸。推完再按上面的归一化走一遍，把用户从组件库加的 `#` 实例补到从第 0 页起的第一个空位；只有默认实例时这一步什么都不改。没有条目的页会去掉。没整理过的用户每次打开都是实时推出来的，存储里什么都不落；加组件时布局会当场存下来（见「整理模式」）。例外是方图迁移：方图有图时要原位换成照片，而实时推出来的布局里没有可换的坐标，所以迁移会把推出来的竖屏布局落盘一次（横屏仍从竖屏推）。落盘用的桌面 App 清单要和桌面当时看得见的一致（开发用 App 只在开发模式下算）：差一个 App 的话，桌面会把它补进第 0 页的空格，没存过的横屏跟着竖屏推，整页都会挪位。

**横屏没存过**：取竖屏那份（存过的就用存的，没存过就用推出来的），按阅读顺序（页 → 行 → 列）逐个流式排进横屏网格（`flowLayout`）。组件在竖屏选的尺寸在横屏也可选就沿用，否则用横屏的默认尺寸。用户在横屏下第一次成功拖放之后，横屏才有自己的一份，从此两边互不影响。

横竖屏各存一份，是因为坐标绑定了列数，同一份坐标没法同时适配 4 列和 8 列。各存一份就不需要规定「换方向时怎么重排」，两边都能完全按自己的意思摆。

方向由 `useLauncherOrientation` 用窗口的横竖判断，结果写在根节点的 `data-launcher-orientation` 上，横屏专用的 CSS 都挂在这个属性下，不另写方向媒体查询，保证 JS 选的网格和 CSS 用的是同一个判断。美化分享的静态预览恒为竖屏，因为预览框是竖的手机形状，和窗口方向无关。

## 整理模式

长按任意图标、组件或底栏图标约半秒进入整理模式，同时开始拖这一项；长按翻页区里没有图标和组件的空白处也会进入，只是手里不拖东西（底栏、面板和弹窗里的空白不算）。按下后手指移动超过一点点就算翻页滑动，不会进入。整理期间点图标不会打开 App，点组件打开它的设置面板；右上角的「完成」退出，左上角的加号打开组件库。

整理期间顶部的状态栏隐藏，加号和「完成」占的就是状态栏那一行，网格不往下挪：进出整理时格子大小不变，画面不会抽一下。只有状态栏收进安全区的两档（紧凑、隐藏）里那一行不够高，网格才往下让出按钮的高度。

整理期间照样能左右划着翻页，和 iOS 一样靠「按住多久」区分拖和划：

- 手指按在条目上，按住约 150ms（`EDIT_PICKUP_DELAY_MS`）才拿起；还没拿起就横着划出去，交给浏览器翻页。
- 竖屏页面不纵向滚动，没拿起时往上下划没有歧义，直接拿起。横屏页面能纵向滚动，两个方向都要先按住。
- 为了让浏览器能接走横划，整理中的条目是 `touch-action: pan-x`（横屏 `pan-x pan-y`），翻页容器也不再收紧滑动方向。代价是拿起之后浏览器仍可能把手指的移动当成翻页，所以整理期间在桌面根节点挂一个非被动的 `touchmove` 监听，条目拿起后把滑动拦掉；`touch-action` 在按下那一刻就定了，拿起时再改 CSS 来不及。这个监听只在整理期间挂，平时桌面的滑动不受影响。
- 鼠标按在条目上立即拿起，按在空白处拖着翻页。
- 还没拿起就松手也算轻点（组件照样打开设置）；被浏览器接走翻页的那一下不算。

网格条目松手时，按被拖条目的左上角算出最近的格子（`gridCellFromPoint`），再交给 `moveLayoutItem` 判断：

1. 越界，或者目标页超过「当前最后一页的下一页」：放不下。
2. 目标区域除了自己没有别的条目：直接移过去，和自己原来的位置重叠也可以。
3. 目标区域压到了别的条目，而这些条目全都完整地落在目标区域里，并且目标区域和自己原来的位置不相交（不在同一页也算不相交）：互换。被压到的条目保持彼此的相对位置，整体平移到自己原来的位置。图标换图标、4 × 2 的时钟换一块 8 个图标、2 × 2 的组件换 2 × 2 范围里的几个图标，都走这一条。
4. 其他情况：放不下，条目弹回原位，什么都不改。

拖动时目标格子上显示虚线框，放不下时变红。指针停在屏幕左右边缘约 72px 以内超过半秒会翻页，继续停着会接着翻。整理期间在最后多出一页空页，可以把条目拖过去开新的一页；松手落在分页区以外（比如底栏上）算放不下。

整理期间页号保持不变：某一页被拖空了也留着，点「完成」时才去掉空页、页号前移（`compactLayoutPages`）。这样拖动途中页码不会突然错位。

底栏图标只能在底栏内部排序，拖到另一个底栏图标上就插到那个位置，存在 `launcherDockOrder`。底栏和网格之间不能互拖。

整理期间还能管组件本身，这几个操作都在 [`launcher-widgets.md`](./launcher-widgets.md) 里讲规则，这里只说它们怎么落到布局上：

- **加组件**：左上角的加号打开组件库，点某个组件的某个尺寸就加到桌面。新条目从当前页起找第一个放得下的位置，本页放不下往后找，都没有就开新的一页（`addLayoutItem`），然后翻到那一页。加回一个被移除过的默认组件时，先试它原来的格子，原格子被占了就落在原来那一页第一个放得下的位置。实例表和布局在同一次 `updateTheme` 里写，分两次写会有「实例已经在主题里、布局里还没它」的中间态，归一化会先把它补到别处。
- **换尺寸、改设置**：能换尺寸或有设置项的组件，在整理模式里点一下就打开它的设置面板。整理中按下就已经开始拖，所以「点一下」的判断在松手时做：这次按下是在整理模式里开始的，而且从按下到松手移动不超过 9px（`finishLayoutPointer`）；长按进入整理的那一下松手不算。读屏用户另有一个看不见的「设置」按钮。设置面板不限于整理模式：组件自己也能要求打开（`LauncherWidgetProps.onSettings`，放了图的照片组件平时点一下就是它），这时换尺寸直接落盘，不经过工作布局。换尺寸时左上角不动能放下就原地变，否则在同一页里找第一个放得下的位置（`resizeLayoutItem`）；同一页放不下就提示「这一页放不下这个尺寸」，什么都不改。
- **移除**：能移除的组件右上角有一个带叉的小圆点，单击生效，照片组件里放了图时先确认；设置面板底部也有「删除」。圆点看得见的部分是 22px，按钮本身留了 40px 的点击范围，从这个范围按下不会开始拖动。移除后组件当场从工作布局里消失。

没有角色时日程卡不显示内容但照样占格，整理模式下显示一个虚线占位方便拖动。没在注册表里登记组件的种类也一样：平时不画，整理模式下画一个带名字的虚线占位。

整理中转了屏幕方向，会换成另一个方向的布局接着整理；之前那个方向放下过的改动已经存过了。

组件库面板和组件设置面板打开时，Android 返回键和悬浮球「上一级」先关面板（层级 30），不直接退出整理模式。点「完成」时两个面板一起关。

使用统计：长按进入时报「进入桌面整理模式」，点「完成」时报「完成桌面整理」，带挪了什么、哪个方向、有没有弹回，以及有没有加过、移除过组件、换过尺寸、改过设置这几个固定取值的属性。打开组件库、添加组件另有事件。拖动本身不发事件。口径见 [`analytics.md`](./analytics.md) 的「桌面」一组。

## 保存时写哪些字段

每次成功放下一个网格条目、加一个组件或换一次尺寸，都会立刻保存当前方向；点「完成」时，如果这次整理里有过这几种改动，再存一次去掉空页之后的结果。一样都没做过就什么都不写，用户继续用实时推出来的布局。移除组件只写主题里的开关和实例表，布局里的坐标留着（`#` 实例连同两个方向的坐标一起删，见 `launcher-widgets.md`）。

保存时写的内容：

- **`launcherLayouts.<当前方向>`**：经过 `mergeLayoutForSave` 合并的布局。看得见的组件条目尺寸等于这个方向的默认尺寸时去掉 `w`、`h`。存储里那些这个环境看不见的条目（iOS 包没有的小红书两个 App、非开发模式下看不到的开发用 App、被移除的默认组件、种类不认识的组件实例、别的构建带来的不认识的 id）原样带着原来的坐标和存着的 `w`、`h` 写回，排在前面；回到能看见它们的环境时，它们优先回到原来的格子，原来格子上后来放的东西被挪到第一个空位。另一个方向那份原样保留。对应的 iOS 往返用例在 `utils/iosPackageRoundTrip.test.ts`，规则见 [`ios-package.md`](./ios-package.md) 的「数据往返无损」。
- **`launcherAppOrder`（只在竖屏保存时）**：竖屏布局里的 App 按阅读顺序排成一列写进去（`layoutAppOrder`，再经 `launcherOrderForSave` 在 iOS 包里把小红书两个 App 放回原位）。同一网址下的不同版本通道共用一份数据，还没有坐标布局的旧版本代码只认这个字段，写上它，用户切回旧版本时图标顺序大体一致。反方向不成立：一旦有了 `launcherLayouts`，旧版本里再调的图标顺序，新版本不会采用。

`updateTheme`（`context/OSContext.tsx`）里有一道闸 `resetLayoutsForLegacyOrder`：传进来的更新带 `launcherAppOrder` 却不带 `launcherLayouts` 时，把 `launcherLayouts` 整个清掉（两个方向都清）。恢复备份走的是 `updateTheme(备份里的主题)`，不含坐标布局的旧备份只带图标顺序；没有这道闸，本机已有的坐标布局会盖住备份里的顺序，恢复看起来没生效。桌面自己保存竖屏布局时两个键总是一起传，不受影响；备份里两个键都没有时，本机布局保持不变。

用户保存的外观预设和美化分享带的是整份主题，应用时整份替换，所以布局跟着预设走：应用别人的预设，会连桌面布局一起换成预设里的；预设里没有布局，就按预设里的旧字段推出来。自定义 App 的条目是例外，见下一节。内置预设（`utils/builtinAppearance.ts`）是叠加在当前主题上的，本身不带布局，应用后本机布局保留。

## 自定义 App

用户从应用管理装的自定义 App（[`custom-apps.md`](./custom-apps.md)），没停用的在网格里各占一格，条目 id 是 `capp:` 加包标识（`CUSTOM_APP_ENTRY_PREFIX`）。它们和内置 App 一样是 1 × 1 的图标，走同一套归一化、拖动和保存，不进底栏。`apps/Launcher.tsx` 把它们接在 `gridAppIds` 末尾，新装的按安装先后补到第一个空位。

- **看不见的时候坐标原样留着。** 安装列表是异步读出来的（`utils/customApps/installed.ts`），桌面首帧还没有它们；停用的 App 不显示；卸载后再装回来要回到原来的格子。这三种情况下 `capp:` 条目都不在当前可用的 id 里，靠 `mergeLayoutForSave` 把看不见的条目原样写回。这一条对自定义 App 是硬依赖，`utils/launcherLayout.test.ts` 的「自定义 App 的条目」钉着。卸载不清布局里的条目。
- **外观预设和美化分享不带 `capp:` 条目。** 布局存在主题里，原样分享出去等于告诉别人自己装了哪些 App。往外走的预设都经过 `exportAppearancePreset` 或 `selectBeautyShareContents`，两处都用 `withoutCustomAppEntries` 去掉两个方向布局和 `launcherAppOrder`、`launcherDockOrder` 里的 `capp:` 条目。本机保存的预设、各种备份照常带。
- **应用别人的预设不丢自己的位置。** 预设里夹带的 `capp:` 条目不认（同样经过 `selectBeautyShareContents`）。换桌面布局时 `mergeAppliedTheme` 用 `carryCustomAppEntries` 把本机布局里的 `capp:` 条目接在预设布局后面：预设的条目先占位，自定义 App 原来的格子空着就回去，被占了补到第一个空位。预设在某个方向没存布局时，那个方向照旧从旧字段推，自定义 App 按顺序补在末尾，原来的坐标不留。
- 图标用包里的图（只认 `data:image/` 开头的内嵌位图），没有就用名字首字，外形和内置 App 一样，由 `components/os/AppIcon.tsx` 的 `customAppIcon` 画。用户给内置 App 换图标的 `customIcons` 不管它们；自定义 App 的图标在应用管理里换，换完存在 App 自己那一行的 `icon` 里。
- 手游、电子宠物、陪伴、家常这几套皮肤读的是内置 App 清单，没有自定义 App 的图标。美化分享的静态预览也不画本机装的 App。

## 不在这个模型里的东西

- **底栏**：仍是 `launcherDockOrder`，只能在底栏内排序。
- **自由贴纸**（`desktopDecorations`）：一层叠在网格上的装饰，按百分比定位在第 3 页（页号 2）的网格上；页数不足 3 页时叠在最后一页。
- **其他四套皮肤的主屏**：手游、电子宠物、家常、陪伴各自渲染自己的主屏，不读这份布局。动森皮肤和默认皮肤共用这套网格。

## 改桌面 DOM 前要核对的外部依赖

| 依赖方 | 依赖的东西 |
|---|---|
| 美化分享的桌面预览 `components/share/DesktopDecorationSample.tsx` | `<Launcher staticPreview />` 静态渲染；按 `.launcher-pages > div` 一页一个子元素分页；页码圆点是 `.launcher-desktop > div[aria-hidden="true"]` 下的结构 |
| `components/share/BeautyPresetPreview.tsx` | 用 `.launcher-pages` 的子元素个数算预览页数 |
| 新手引导 `components/FirstUseGuide.tsx` | `[data-launcher-item="chat"]`（聊天在底栏） |
| `index.html` 的减弱模糊规则 | `.launcher-desktop [class*="drop-shadow"]` |
| 日程皮肤 CSS（`utils/scheduleAppearance.ts`） | 日程卡上的 `sully-schedule-root sully-schedule-widget` |
| `scripts/test-desktop-preview.cjs` | 预览页数至少 4 页、每次只显示一个 `.launcher-pages > div` |
| `scripts/test-time-contract.mjs` | 把 `.launcher-pages` 滚到最右，默认布局下月历在最后一页 |
| `utils/launcherChatScrollPerf.test.ts` | 读源码断言：竖屏页面不纵向滚动、网格高度等于页面且各行平分；横屏页面可纵向滚动、行有最小高度；横屏样式挂在 `data-launcher-orientation` 下、不用方向媒体查询 |
| 用户的组件样式 CSS、「桌面组件样式」制作器的示例预览（`features/collaboration/makers.ts`） | 格子上的 `sully-widget`、`data-widget-kind`、`data-widget-size`，卡片和部件的 `sully-widget-*` 类名、`data-widget-look`；示例预览照着真实 DOM 手写了一份 |
| `utils/launcherWidgetsBlobRef.test.ts` | 读 `Launcher.tsx` 和 `components/launcher/` 下全部源码：装饰图用 `TokenImg` 渲染、桌面上不再读方图的 `dsq` 槽位、桌面上唯一的裸 `<img>` 是自由贴纸 |
| `utils/launcherLayout.test.ts` | 读 `Launcher.tsx` 和 `components/launcher/` 下全部源码：每一处 `trackEvent` 逐字列在白名单里，「完成桌面整理」只在 `finishLayoutEditing` 里报 |
| `utils/launcherWidgetData.test.ts` | 读 `WidgetCard.tsx` 和 `widgets/` 下的组件：没有裸 `<img>` |
| `utils/launcherWidgetCss.test.ts` | 读 `components/launcher/` 下全部 `.tsx`：用到的 `sully-widget-*` 类名都在可用选择器清单里，`WidgetLook` 的取值和清单一致 |
| `utils/launcherWidgetTemplate.test.ts` | 读 `TemplateWidgetFrame.tsx`：`sandbox` 只有同源一项，文件里不出现其他沙盒权限名 |
| `utils/collaborationMakers.test.ts` | 读 `CollaborationWindow.tsx` 和 `CustomWidgetManager.tsx`：模板只经 `TemplateWidgetFrame` 预览 |
| `utils/launcherPhotoWidget.test.ts` | 读 `widgets/PhotoWidget.tsx`：选图压缩后存成令牌 |

预览走 `renderToStaticMarkup`，不跑副作用，所以桌面上新加的逻辑不能依赖 effect 才能把内容排出来。

## 加一个新组件要动哪几处

加一种新的内置组件，按 [`launcher-widgets.md`](./launcher-widgets.md) 的「加一个新的内置组件要动哪几处」做。新组件只以 `#` 实例存在，用户从组件库加，布局这边不用改。

只有要让一个组件开箱就出现在每个人的桌面上（成为默认实例）时，才要动布局：

1. `utils/launcherLayout.ts`：在 `LAUNCHER_WIDGET` 里加 id；在 `availableLauncherWidgets` 里决定它什么时候可用，排在列表里的位置决定一次补进多个条目时谁先占位；在 `removeWidgetPatch` 和 `addWidgetPatch` 里确认它的移除和加回走哪条路。
2. 同一文件的 `deriveLegacyPortraitLayout`：决定没整理过的用户看到它在哪。没存过布局的竖屏只放这里显式列出的默认实例，不在这里加，没整理过的用户在竖屏和横屏都看不到它。存过布局的用户由归一化自动补到第一个空位。
3. 需要显隐开关的：在 `OSTheme`（`types.ts`）加字段，在外观设置里加开关，`availableLauncherWidgets` 读它，`Launcher.tsx` 里 `availableIds` 和 `resolvedLayout` 的依赖列表补上这个字段。
4. 测试：`utils/launcherLayout.test.ts` 的「组件可用性」用例按完整列表断言，要跟着改；加它的推出位置用例。
5. 文档：更新 `launcher-widgets.md` 的组件清单和实例模型，以及 [`sully-11-handbook.md`](./sully-11-handbook.md) 的「桌面」一区。

每个格子由 `React.memo` 的 `LauncherGridCell` 渲染，传给它的东西都是稳定引用或原始值。往格子上加新的 props 时保持这一点，否则翻页和拖动时整页条目都会跟着重渲染。

新加的 App 不用改这里：它出现在 `INSTALLED_APPS` 里就会进网格。没整理过的用户按图标顺序排在末尾；整理过的用户，它会出现在从第 0 页起第一个空位上。

## 已知限制

- **看不见的 App 第一次保存时没有坐标可留。** 没整理过的用户换到看不见某些 App 的环境（比如 iOS 包）里第一次整理，存进去的布局里没有这些 App；回到能看见的环境，它们补到从第 0 页起的第一个空位。两边图标数不同，推出来的坐标本来就对不齐，硬把它们按原环境的坐标存进去只会换成挤走别的图标。存过一次之后的往返按 `mergeLayoutForSave` 保留。
- **横屏矮屏幕上整理时页面不会跟着拖动自动滚。** 手机横屏一屏只放得下两行左右，要把条目放到下面的行，得先把页面滚下去再拖。
- **边缘翻页动画没走完就松手，落点可能算到相邻的列或上一页。** 落点虚线框显示的就是实际会落的位置。
- **竖屏很矮时格子会被压小。** 6 行平分页面高度，可视高度低于约 600px 时一行不到图标加文字的高度，文字会贴到下一行。
- **2 × 2 组件的正方形靠容器查询单位取。** iOS Safari 16 以下不支持，会退化成拉满整块格子的长方形。

## 还没做的

以下功能目前不支持，不是遗漏：

- 文件夹。
- 底栏和桌面之间互相拖动。
- 拖拽边角调整组件大小。换尺寸在组件的设置面板里点选。
- 其他四套皮肤接入这份布局。
