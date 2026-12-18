# 性能约定：只读用得到的数据

重度用户的单个角色有上万条聊天、几百条记忆，本地存储几百 MB。把一个角色的消息整段读出来，在中端手机上要几百毫秒到一秒；这类开销一旦挂在「每次启动」「每次回复」「每隔几秒」上，就是日常卡顿和发热的来源。这份文档记录各条热路径上现在的读法和它的边界，改到这些地方前先看对应小节。

通用原则：

- 热路径上只读最终会用到的那一段，用按主键范围、按索引倒序的接口，不整表 `getAll()` 再切片。
- 高频变化的状态（播放进度、流式文本）不让大组件订阅；需要时在用的那一刻读快照，或者合并成固定节奏更新。
- 「少读」必须和「读全量」得出同样的结果。做不到等价的地方保留全量，并写明原因。

## 启动

| 做法 | 位置 | 边界 |
|---|---|---|
| 启动只读桌面外观用到的资源：壁纸、锁屏壁纸、自定义字体、图标、小组件、外观预设、桌面装饰 | `DB.getStartupAssets`（`utils/db.ts`），调用点在 `context/OSContext.tsx` 的设置装载段 | assets 表里还有语音、语音合成缓存、歌曲缓存等大块数据。启动逻辑要读新的键时，先在 `getStartupAssets` 的键名或前缀清单里登记，否则读不到。`utils/db.startupAssets.test.ts` 钉住每一类都读得到、语音缓存读不出来 |
| 自定义 App 的安装列表在第一次有人订阅时读一次，之后改动只改内存里的列表 | `utils/customApps/installed.ts`，桌面挂载时订阅 | `custom_apps` 一行带着整份代码（每个包最多 20 MB），IndexedDB 只能整行读，所以这一次读会把所有包的代码读进来，立刻映射成不带代码的摘要后放掉。包是用户一个个手动导入的，条数少。增删改写库后直接换掉列表里那一项，不整表重读；要代码时（运行、查看源码）按标识读一行 |
| 记忆向量的开机扫描在完整扫完一轮后 7 天内不重复 | `MemoryVectorDB.scanAndMigrateLegacyIfNeeded`（`utils/memoryPalace/db.ts`） | 记录按用户空间各一份，存在 localStorage，属于设备状态不进备份。恢复或导入开始写库时调 `invalidateVectorCompactScan()`，所有空间的记录一并作废；扫描中途失败或撞上恢复不留记录。「优化资源存储」的手动扫描不看这条记录。不要把「本轮迁移了 0 条」当成「没有旧格式数据」去跳过更多 |

桌面空闲预热会等到解锁、开机引导和版本公告关闭。Android 安装包及识别为 Android、HarmonyOS 或 OpenHarmony 的浏览器关闭空闲预取，图标收到点击后再加载，避免滑动翻页和长按整理时解析未打开的模块。其他网页继续按下即预取。

解锁时有版本公告待显示，先展示壁纸和公告，关闭后再挂载桌面网格和小组件。直接去体验时照常打开目标 App。公告遮罩使用半透明纯色，桌宠介绍不叠加滤镜与入场动画。显示前将当前公告键写入本机的 `sullyos_notice_update_popup_progress_v1`，正常结束即清除。若下次启动队首仍与中断记录相同，清掉记录并跳过本轮公告，不写已读或点击统计。该记录由各用户空间共用，按 `isTaskTraceKey` 排除在备份和迁移之外。

开机动画退场期间，`PhoneShell` 的完成回调保持稳定，防止加载数据时重设计时器。只有锁屏时才读取陪伴相框设置。独立皮肤不挂载默认网格，静态预览和不提供自定义 App 的安装包也跳过网格的安装列表订阅。

## 桌面交互与 Android 验收

默认与动森桌面由网格统一读取图标外观和减弱模糊设置。每个图标只接收自己的图片、应用信息和共用外观。未读数更新时只需刷新角标。拖动副本用位移跟手，网格的坐标和命中判断保持不变。状态栏常驻时保留告警判断，展开报错窗口才构造日志详情和诊断。

在 Edge 158 的生产模式 React 测试页中，挂载实际 Launcher、布局和 36 个图标，固定组件内容、壁纸判断和图片解析，预热 30 次，再用未读数变化连续触发 3 组各 200 次同步更新。与金丝雀 `8c59e22d` 对照，每组图标渲染次数从 7200 降到 0，减弱模糊设置读取次数从 7200 降到 0。平均每次同步更新时间从约 0.26 ms 降到 0.06 ms，各组 P95 从 0.4 ms 降到 0.1–0.2 ms。这项测量只覆盖该测试页的 React 更新，不含真实组件取数、浏览器绘制或手机合成。回归用例见 `utils/launcherIconPerf.test.ts`。

同一测试页在独立的 Android 16 模拟器里用系统 WebView 134 复测（x86_64、2 核、2304 MB、SwiftShader）。测试 APK 只加载本地测试页，两个版本各加载三次、每次三组。在没有并行回归测试的对照中，平均每次同步更新从 1.38 ms 降到 0.49 ms，九组 P95 范围分别为 3.6–8.2 ms 和 0.5–4.0 ms。每组 200 次更新触发的图标重渲染同样从 7200 次降到 0 次。这些数据不涵盖完整 Capacitor 壳、真实用户数据与实体 GPU 的开销。

Android 的 `vite build --mode capacitor` 让 Rollup 按依赖拆分 `@phosphor-icons/react`，避免组件库名中的 react 把所有图标归进首屏。金丝雀同版对照中，入口静态依赖的 10 个 JS 文件合计从约 5.12 MB 降到 4.52 MB（未压缩，不含单独的 Tailwind 运行库）。部分 App 首次打开时会多读本地小文件。此处衡量的是启动加载量，安装包体积与真机耗时要分开测。网页和 iOS 继续沿用原有分包，测试见 `utils/androidIconChunks.test.ts`。

真机验收时，在同版壳中分别装入基线和候选版前端资源，保持测试数据、机器、WebView 版本、刷新率和温度一致。使用隔离的测试数据和接近发布配置的构建，保留用户正式包及数据。分别测默认桌面、照片和模板组件较多的桌面，另做一次桌宠开关对照。

1. 冷启动区分进入首帧、开机动画结束和桌面能响应操作，另测从重 App 返回桌面。启动动画开关两组一致。
2. 从图标上和空白处分别连续横滑，再测长按、跨页拖动和首次打开同一个 App。确认误触没有加载模块，同时比较真点击到首个可操作画面的延迟，避免把横滑开销挪成首开卡顿。
3. 用 [Macrobenchmark 的启动与帧指标](https://developer.android.com/topic/performance/benchmarking/macrobenchmark-metrics) 记录分位数，Android 12 及以上重点看 `frameOverrunMs` 的 P95、P99 和超时帧比例，用 Perfetto 对照 WebView 渲染、UI 线程与合成。60 Hz 一帧约 16.7 ms，120 Hz 约 8.3 ms。调试版仅用于定位脚本、布局和资源加载，发布包保持调试关闭。
4. 若瓶颈在创建 WebView，再评估 [异步启动 WebView](https://developer.android.com/develop/ui/views/layout/webapps/optimize-webview-startup) 与壳的依赖及启动顺序。若瓶颈在 JS 解析，先量首屏依赖和运行时样式编译，分包要核对实际首屏加载量和离线可用性。

## 常驻开销

角色日程读取通过 `tasks` 与 `anniversaries` 上的 `appointmentCharId` 索引取本角色已确认的约定。普通私人事项与待确认提议没有索引项。保存约定在这两张表的同一读写事务中复核时间冲突。

| 做法 | 位置 | 边界 |
|---|---|---|
| 定时消息轮询每 5 秒先用一次查询找出有到期消息的角色，没有就结束 | `DB.getCharIdsWithDueScheduledMessages`，轮询在 `context/OSContext.tsx` | 定时器只依赖「有没有角色」，角色列表每轮从 ref 现取；让 effect 依赖整个角色数组的话，任何角色字段更新都会重建定时器并立刻全查一遍。到期判断、压着不投的条件和投递顺序在逐角色那段里，没有变 |
| 改桌面装饰时只读 `deco_` 前缀的键，图片没变的不重写 | `DB.getAssetsByPrefix`（`utils/db.ts`），调用点在 `context/OSContext.tsx` 的 `updateTheme` | 拖装饰滑杆时每帧都保存一次主题，assets 表里有语音、歌曲缓存等大块数据，整表读一次能到几百 MB。恢复备份时清理和重读图标、外观预设也按前缀读。`utils/osContextPersistence.test.ts` 钉住不整表读、不重写没变的图 |
| 只需要一个角色的最新数据时用 `DB.getCharacter(id)` | `context/OSContext.tsx` 的三处事件回灌；主动消息运行时收云端消息、落情绪、记调用记录；记忆宫殿读水位档位、提取上下文和自动归档 | 角色对象内嵌全部记忆、手机状态等，整表读出再 `find` 的代价随角色数增长。主动消息补收积压时是每条消息各读一次。判断「一个角色都没有＝存储出问题」只数行数（`DB.countStoreRows`） |
| 后台只改角色的一个字段时，读改写放在同一个事务里 | `DB.patchCharacterActiveMsgTasks`（认领、消账角色自排任务）、`DB.saveCharacterEmotion` | 先读再整份 `saveCharacter` 时，两步之间用户存下的记忆、设置会被旧快照盖掉。这条路不走家园记录投影，只能用于不涉及 `home3D` 的字段 |
| 提示条、报错弹窗、系统操作进度和错误日志不放在 `useOS()` 里 | `context/osStatus.ts`，由 `OSProvider` 写，读的地方用 `useOSStatus(s => …)` 只挑用得到的一小块 | 每条 console.error、恢复备份的每步进度、每个提示条出现和消失都会改它们，放在主 context 里会让订阅 `useOS()` 的整棵树跟着重渲染。外壳的提示条单独成一个小组件订阅。`addToast`、`showError`、`dismissError`、`clearLogs` 引用不变。`utils/osStatusSplit.test.ts` 钉住弹提示、写日志时主 context 的订阅者不重渲染 |
| 聊天页不订阅音乐上下文 | `hooks/useChatAI.ts` 在 `triggerAI` 入口读 `loadMusicPlaybackSnapshot()` | 播放进度每秒更新约 4 次，订阅整个上下文会让聊天页跟着重渲染。快照在发送那一刻读，读取时机不要前移：模型看到的歌要和那一刻展示的一致。音乐动作走 `loadMusicHooks()`，不依赖订阅 |
| 播放进度单独订阅 | `context/MusicContext.tsx` 的 `useMusicProgress()` | 进度和当前歌词行不在 `useMusic()` 的值里，只关心「播的是哪首」的组件（彼方房间、写歌 App 等）不随进度重渲染。要显示进度条或高亮歌词的组件用 `useMusicProgress()`；`loadMusicPlaybackSnapshot()` 取快照那一刻按实时进度算出 `activeLyricIdx` 并定住，之后再读不会随进度变化 |
| 通话每轮淘汰旧快照只取通话消息 | `utils/callSnapshotRetention.ts` 的 `loadCallMessages`，走 `[charId, metadata.source]` 索引 | 结果与读全部私聊（含已归档）再筛 `source === 'call'` 一致，有对照测试；老库缺索引时退回按角色扫描 |

## 聊天回复

三个纯函数在 `utils/chatPerfHelpers.ts`，测试在同名 `.test.ts`。

| 做法 | 边界 |
|---|---|
| 生成途中每落一条气泡，刷新界面只读界面画得出来的那一截（可见条数 + 16） | `readChatRefreshTail`。可见消息不够画满，或流式预览交接时读回来的那一截够不到本轮开头，就退回读 200 条。旧消息定位模式照旧读 200 条。要把读到的列表交给 `triggerAI` 的两处（`apps/Chat.tsx`）和记忆宫殿、主动消息运行时的读取没有改 |
| 流式预览每 60ms 至多更新一次 | `createCoalescedRunner`。网络包到达时只记下最新全文；进入落库后处理前同步补算最后一次，尾巴不依赖定时器。用 `setTimeout` 而不是 `requestAnimationFrame`，页面在后台时后者不触发。用户点停止时保存的是已经上屏的内容。思考与正文的分流规则见 [`thinking-response.md`](./thinking-response.md)，合并只改节奏不改分流 |
| 私聊消息列表不跟着流式预览重算 | 消息列表只依赖「有没有预览」和待交接的 id，不依赖预览气泡本身；预览每长一次，列表和按它算的日期分段不重算。交接时正式消息和待交接 id 同批更新，仍在同一帧换上。预览按角色各存一份，切到别的角色不显示后台那一轮的预览 |
| 群聊流式预览同样每 60ms 至多更新一次 | 同上一行的 `createCoalescedRunner`。预览状态在群聊页上，已有消息的 `MessageItem` 靠 memo 不重画；导演模式每次对累计全文全量重扫 JSON（几十 KB 以内，线性），见 [`group-chat.md`](./group-chat.md#流式预览) |
| 语音回填对每条消息在一次停留期间最多查一次库 | `pickVoiceHydrationTargets`。查过没有语音的消息记账，换角色清空。新语音和旧收藏迁移共用写接口 `saveMessageVoiceIfCurrent`，成功后均把那条消息从记账里拿掉；新语音同时直接更新界面；以后新增别的语音写入路径时要做同样的事，否则语音合成完了语音条不出现。群聊语音条（`hooks/useGroupVoice.ts`）用同一个筛选再只留带语音标签的消息，写入成功后同样从记账里拿掉，换群清空 |

## 提示词与记忆整理

| 做法 | 位置 | 边界 |
|---|---|---|
| 私聊提示词里的群聊背景，每个群只读最后 `cap` 条 | `utils/chatPrompts.ts` | 群消息按 id 排列，归档线也是 id 门槛，所以「取尾部再过滤归档线」和「过滤再取尾部」是同一批消息。`cap` 不是正整数时照旧读整群 |
| 记忆整理的日常路径只读水位线及之后的私聊消息，不够「热区 + 1」条时往前补 | `loadSemanticMessageTail`（`utils/memoryPalace/pipeline.ts`） | 缓冲区只取水位线之后、热区之前的消息，热区起点是倒数第 N 条，两者都落在这段尾部里，结论与读全量相同。`force` 和一键存入的边界按全部原文计算，保持全量读取。水位线为 0 或长期不前进时，尾段就是全量。`pipelineDailyRead.test.ts` 用全量读法现算对照值 |

## 请求里的图片

聊天记录里的图片存的是本机令牌，发请求时在网络出口（`utils/apiBlobRefs.ts`）整张转成 base64。凡是把一段聊天记录带进模型请求的入口，都先过 `fitChatImagesToBudget`（`utils/chatImageBudget.ts`）：图片合计超过 12 MB 时从最早的开始换成文字占位，最后一轮不动。不收的话，图多的角色会把请求体撑到几十上百 MB，iOS 直接杀掉网页进程，用户看到的是闪退回启动画面。

| 入口 | 处理 |
|---|---|
| 私聊、即时对话 | `buildChatRequestPayload` 内部收口 |
| 通话、触碰反应、同行开场、见面正式对话 | 拿到 `buildMessageHistory` 的结果后直接过预算 |
| 见面开场、日程、主动消息模板、彼方、小屋、统计等 | 历史只留文字，图片换成占位 |
| 表情包看图起名 | 每批 40 张分开请求（单张预览约 256 KB 以内） |
| 群聊 | 只附最近 3 张没有文字描述的图；选了「原图」时单张不缩，3 张合计仍可能有一二十 MB，暂未收 |

不在网络出口统一截：`image_url` 字段只能换成另一张图或删掉，换成文字会让服务商报格式错误；删图又得知道哪张是这一轮要发的，出口那层看不出来。新加带聊天记录的入口照上表挑一种做法，`utils/historyImageBudget.wiring.test.ts` 钉着已登记的几处。

## 桌面组件

取数 Hook 在 `components/launcher/widgetData.ts` 和 `components/launcher/widgetData/` 下，完整规则见 [`launcher-widgets.md`](./launcher-widgets.md) 的「取数规则」。

| 做法 | 边界 |
|---|---|
| 末条消息每个组件只读一条，按 `lastMsgTimestamp` 重读 | effect 只依赖角色 id 这类原始值，不依赖整个角色数组。1x1 的聊天快捷入口不读消息 |
| 模板组件只读模板里用到的那几类占位符的数据 | `widgetTemplateNeeds` 按 html 里的占位符前缀判断，没用 `bank.*` 就不读流水 |
| 本月收支整表读流水，挂载和窗口回到前台时各读一次 | 流水表没有按日期的索引，做不到只读本月。同一种读库的组件放多个时各读一次 |
| 月历和三张装饰图只在用到的值变了时重画 | OSContext 每分钟、每条新消息都会变；月历本体（每次排 42 个日期格）和装饰图用 `useMemo` 隔开，只依赖纪念日、待办、外观和槽位里的图。`utils/launcherWidgetComponents.test.ts` 钉着 |
| 档案类组件（学习进度、冒险进度、攻略进度、记忆便利贴、哔哔、API 用量）读覆盖索引键或同行摘要，不整表读、不读大记录本身 | 哔哔的整行仍要读出来，省掉的是解析和读角色；缺摘要的旧数据第一次读时补一次 |
| 「一行就够」的组件用索引游标只取一行（第一条私聊、最近通话、上次见面、相册挑中的那张） | 相册先只取主键再读挑中的一条，整本相册不进内存 |
| 组件库预览只挂当前页和相邻页 | 推荐区的 4 个预览在子页打开时也挂着 |
| 模板组件的文档内容没变时不换地址 | 真实桌面上模板文档放在 blob: 临时地址里，按文档字符串换地址；数据对象换了但渲染结果一样（模板没用时间、只是到了下一分钟）时 iframe 不重载 |

## 其它相关文档

- 私聊流式预览与正式消息的交接（预览留到整轮后处理完成）：[`chat-stream-preview.md`](./chat-stream-preview.md)。
- 3D 小屋退出时释放显卡上下文、省电档与「减少动态效果」下的静止停绘和唤醒点：[`room3d.md`](./room3d.md)。
- 「减弱模糊」开关和全站毛玻璃的收敛方式：[`chat-decoration.md`](./chat-decoration.md)。
- 孤儿图片回收接在「优化资源存储」里：一轮只复查一遍全库、只在没有别的标签页开着时进行、不清本轮合并出来的那批：[`user-spaces.md`](./user-spaces.md)。

## 怎么量

用假模型（[`fake-llm.md`](./fake-llm.md)）加灌进 IndexedDB 的几千条消息，在页面里给 `IDBIndex.prototype.openCursor`、`getAll` 和 `IDBObjectStore.prototype.get` 套一层计数，再发一条消息、触发一次回复，比较改动前后各张表被读了多少行。2026-11-27 的一次对照（3000 条历史、5 条气泡的流式回复、点击回复后 8.4 秒内）：读出的消息行数 2053 降到 1283，查语音的次数 537 降到 25，流式期间聊天区的 DOM 更新批次 141 降到 37。这组数字来自桌面浏览器和很短的测试消息，只用来确认方向，不代表手机上的绝对耗时。
