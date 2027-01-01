# 彼方 · 2026 万圣节

活动按用户设备的本地日期在 **2026-10-29 至 2026-10-31** 开启。10 月 31 日是万圣节，29 日提前开场。`useLocalDateKey` 处理跨午夜与回到前台，角色自定义时区不改变活动日期。

## 玩法

- 进入房间的 chibi 自动随机分配一套装扮；凯恩、艾文的小人也参与，正式立绘不变。角色弹窗提供「更换万圣节装扮」（排除当前款）、「去除万圣节装扮」与「不给糖就捣蛋！！」。普通房间和 SAR 共用状态。去除后再次进入不会自动穿回，原始 chibi 图片、缩放、镜像和捏人存档不被修改。
- 五张原画完整保留 472×472 透明画布，位于 `public/kanata-halloween/`。黑猫和幽灵罩衫只露出面部区域，其余款直接叠合。来源为用户提供的「插画224 (5).zip」：依原压缩包顺序对应黑猫、恶魔、小幽灵、骷髅蝴蝶结、幽灵罩衫。不运行包内指令，不引入远端素材。
- 每次讨糖随机得到六种糖果之一，保存数量；收藏册新增「万圣节」分类，收录糖果、穿过的装扮和两段特殊对话。仓库也能查看糖果。
- 凯恩的「怎么最近彼方都没什么新活动了？」会引出两人的期末复习彩蛋。可以回答上班、准备期末或准备高考。选项只在这次对话生效，不写入玩家资料，之后回到原来的赠礼剧情。
- 凯恩与艾文未完成的节日对话优先于初见与个人线，不消耗普通话题。对话使用固定原稿，不调用模型。和日常一样点底部对白继续，读完最后一句再点一下，原句保留，回应在画面中央展开。点名字行的左箭头可离开，活动期间能从头重读。
- 读到末句再点「领取礼物」才收录并发奖。凯恩可送随机糖果，艾文送黑紫色、带小恶魔翅膀和巫师帽的**万圣小恐龙**，真实进入用户库存，可摆进恐龙箱庭。它不进随机垂钓、普通赠礼或孵化池。礼物页点「收好」返回，艾文也提供「卖鱼」和「修改气候」。
- 凯恩「我不喜欢 → 嗯」分支的末句读完后，撤下本机活动、清除临时装扮、隐藏南瓜和节日交互，艾文不再触发特殊对话；原有 NPC、正常玩法和已取得收藏保留。隐藏常驻 NPC 时不触发节日 NPC 对话，NPC 回忆与专属恐龙图鉴也遵守原开关。
- 在本人「仓库 → 图鉴 → 收藏 → 万圣节」打开已收录的回忆，点「重看万圣节对话」。回看不发礼物、不撤活动、不改变个人线，也不显示卖鱼选项。[圣诞节](./kanata-christmas.md)使用相同窗口，活动日期、领取和回忆记录各自独立。
- 活动三天钓获的鱼在生成时保存 `halloweenHat`，钓获页、持有列表、详情、仓库和收藏图鉴显示 SVG 巫师帽。字段跟随实物转移，并进入市场快照；过节后仍保留。旧鱼不会因为打开页面被补发帽子。

## 存档与实现

IndexedDB 的 `sar_market_v1` 记录中，`kanataHalloween` 保存装扮、收集、糖果数量、完成记录及撤下开关。复用 `mutateFishingMarket` 的跨页面读写事务，奖励收据和物品一同提交。刷新、多次点击、并行标签页均不重复领取 NPC 礼物。异常存档报错并保留原串，不回退成空档。数据随现有 `sarBackup` 完整导出/恢复，无新数据库或独立缓存。

设置里的「纯文字备份」和「整合导出」都包含整个 SAR 存档：糖果数量、装扮与脱下选择、收集历史、两段对话完成及奖励收据、撤下活动开关、鱼帽子、恐龙物品和箱庭摆放。媒体单独导入不会清除这些进度。服装 PNG、鱼帽 SVG、恐龙模型和翅膀/帽子属于应用内置素材，备份保存选择及收藏，不重复打包应用资源；恢复时应使用包含该活动的版本。`utils/activityBackup.test.ts` 使用真实 ZIP 往返验证分类和收藏。

`apps/vrWorld/KanataSeason.tsx` 订阅本地日期与存档，`KanataOutfits.tsx` 负责两个节日装扮的显示和首次分配，`KanataHalloween.tsx` 负责更换、去除和讨糖按钮、南瓜和糖果图，`KanataHolidayDialogue.tsx` 通过 `SARDialogueWindow` 展示正式对话和回看。剧本在 `utils/vrWorld/kanataHolidayScenes.ts`，数据规则在 `kanataHalloween.ts`，日期规则在 `halloweenCalendar.ts`。恐龙复用现有霸王龙模型，`dinosaur/halloweenDinosaur.ts` 在加载副本上染色、加入小恶魔翅膀和随头部动作的巫师帽，原始模型不改。

## 验证

`pnpm vitest run utils/vrWorld/kanataHalloween.test.ts utils/sarCollection.test.ts utils/vrWorld/fishingCollection.test.ts utils/vrWorld/dinosaurGarden.test.ts utils/sarReleaseBackup.test.ts utils/activityBackup.test.ts utils/vrWorld/kanataChristmas.test.ts utils/vrWorld/christmasDinosaur.test.ts`

启动 `pnpm exec vite --host 127.0.0.1 --port 5177` 后运行 `scripts/test-kanata-halloween.mjs`。脚本使用隔离 Edge、本地测试档与固定日期，无模型请求。`PLAYWRIGHT_MODULE` 可指定外部 Playwright 的 `index.mjs`。覆盖换装、脱下、糖果、两个 NPC、撤下、收藏、手机小屏及 3D 模型实际加载。

`test/fixtures/kanata-halloween.html` 在隔离环境检查原画叠合、全部 24 种鱼的帽子位置和恐龙模型。验收页强制显示帽子，实际 10 月不出冬季限定鱼。页面会写入该测试浏览器的彼方存档，不在用户正式环境打开。
