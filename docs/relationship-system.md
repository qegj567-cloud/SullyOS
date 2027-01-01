# 查手机 · 人际关系系统

> 给「查手机」(`apps/CheckPhone.tsx`) 的聊天能力做的一次大升级：从一次性瞎编 NPC 对话，变成有**联系人簿、好感度、真假甄别、真角色之间双向同步对话、AI 玩 AI 偷窥**的人际关系系统。
> 改这块逻辑前必读。

## 一句话

查 A 的手机时，TA 通讯录里的人可能是神经链接里**真实存在的角色 B**，也可能是按人设虚构的 **NPC**。真角色之间能背着用户私下对话，且对话会在双方手机里保持一致。
AI 玩 AI 的「智能体」是角色手机里的另一个应用，数据在 `phoneState.aiAgent`，保存规则见下面「生成保存」。

## 虚构应用

角色手机桌面上除了固定的几个 App，还能添加虚构应用：用户填名称、图标、颜色、生成指令和一种布局，内容由模型生成，不运行任何代码，存在 `phoneState.customApps`。界面和文档一律称「虚构应用」。

「自定义 App」只指用户制作、经应用管理或应用市场安装、真正会运行代码的第三方小应用，见 [`custom-apps.md`](./custom-apps.md)。字段名 `customApps`、类型 `PhoneCustomApp` 指虚构应用，涉及旧数据，保持这个名称。

## 生成保存

外卖、购物、虚构应用等单次生成，以及联系人扫描，统一使用 `DB.savePhoneGeneration`。基于数据库中的最新角色合并本次增量，将手机记录和对应私聊卡片放在同一事务中提交；提交成功后通过 `phone-generation-committed` 同步 OS 内存，再提示成功。离开查手机页面不取消保存，结果始终归属于发起生成的角色。角色已删除时拒绝保存；失败全部回滚，避免聊天已有新卡片但手机仍是旧记录。`sendToChat` 以提交时的设置为准；联系人备注、话题盒和生成期间新增的记录不能被旧快照覆盖。回归见 `utils/phoneGeneration.test.ts`。

联系人对话和智能体会话要在已有原文后面续写，规则如下：

- **接在最新原文后面。** 生成只产出新增的几句（`newDetail`），保存时取最新原文再拼上。等待期间编辑、删除的消息以用户改后的为准。
- **联系人或对话在等待期间被删，本次内容不保存**，也不往私聊发卡，提示「对话已被删除，本次内容未保存」（`latestConversationDetail` 返回 null）。智能体会话被删时同样不写、不发卡。
- **先写库，再更新内存。** 对话、会话和归档都经 `commitPhoneStates`：`DB.updatePhoneStates` 在一个事务里写完涉及的角色，写上了才用同样的改法更新内存。真实角色互聊的双方一起成败，写库失败时两边都不变，界面说的「未保存」与实际一致，重试不会叠出第二段。用户手动编辑仍走 `updateCharacter`。
- **先保存对话，再发私聊卡片。** 卡片经 `DB.syncPhoneEvidenceToChat` 写入；卡片失败时对话仍在，可在记录里补同步。智能体会话的卡片用 `DB.saveMessage` 直接写，没有补同步入口。
- **请求失败或没有正文，整段作废。** 引擎直接抛错，双方手机、好感、卡片都不变，界面提示失败。真实角色互聊中任何一方失败都算失败，不保留只有一方说话的半段。
- **智能体会话先保存用户输入的那句再请求。** 存下来之后才清空输入框，没存上时重试仍发送这句（`unsentAiLines`）。请求失败或停止后那句仍在会话末尾，重试和「接着往下走」都只请求回应，不重复写入。
- **前情提要和话题盒总结在后台进行**，不占着会话。失败后隔 10 轮再试（`autoSummaryWait`，仅在内存中计数），期间原文留在上下文里。

生成状态用 `useGeneration`（[`ui-conventions.md`](./ui-conventions.md) 第六节），按角色和内容分开记：每个页签、每个智能体分类、每张角色卡、每段会话、每段联系人对话各一个 key，可以同时各自生成。真实角色互聊的 key 由双方 id 组成，从哪一方的手机进去都是同一段，不能同时生成两份。通讯录和会话列表上会标出「生成中」「生成失败」。

单次生成没有解析出任何条目时按失败提示，不显示「已刷新 0 条」。回归见 `utils/checkPhoneGenerationSafety.test.ts`。

### 云端生成

主动消息 2.0 开着时，各 App 的「刷新数据」和「扫描通讯录」交给用户自己的 Worker 代跑，结果回到本机写库，机制见[云端生成](../plans/amsg2-expansion.md#代跑基建)。解析、甄别联系人和写库在 `utils/phoneAppGeneration.ts`，本机与落地函数（`utils/cloudGen/landers/checkPhone.ts`）共用。智能体、联系人对话、角色卡和后台总结仍在本机生成。

- 记录编号由任务编号加序号组成，同一份结果落地两次也只有一份记录和卡片。
- 结果晚到时，角色已删除、虚构应用已卸载、或这个 App 在等待期间另外刷新过的，丢弃。扫描通讯录不留记录，等待期间另扫过也不丢弃，按下面的合并规则处理。被判成没等到之后才到的也照样写入，失败提示随之撤掉。
- 再点刷新时，这个 App 的上一份还没有结论就先问一次云端，排在记忆召回前面：好了直接用，还在跑或问不到就接着等，确定没有了才重新生成。
- 扫描通讯录随任务记下发请求那一刻的联系人（不含头像、备注和话题盒），落地时照本机的规则合并：期间删掉的不加回来，改过的不盖掉。
- 同一位角色的几个 App 可以同时在云端生成，各自落地；Worker 还不会分开排时，第二个 App 在本机生成。在跑的就是这个 App（另一个标签页刚交的），接着等那一份，不重复付费；在哪一页停止，两页都停。
- 页面关掉再打开，进查手机后各 App 里仍能看到生成中、可停止，失败的写明原因。
- 点完成通知或顶部的「已完成 · 进入」，直接打开这位角色手机里刷新的那个 App；虚构应用已卸载时停在手机桌面。去处的写法见[见面挂起与离开提醒](./date-leave-reminder.md#完成通知的去处)。

回归见 `utils/checkPhoneCloudGen.test.ts`。

## 删除私聊卡片后的补同步

记录详情和长按菜单均可「检查并补同步到私聊」，不因旧 `systemMessageId` 永久禁用。私聊卡片仍在时提示已存在；卡片已删时允许再次补发，没有终身次数限制。手动补发是显式操作，不受自动 `sendToChat` 开关限制。

`DB.syncPhoneEvidenceToChat` 在同一 IndexedDB 事务中读取最新角色/记录、核对关联卡片、补卡并更新关联编号。新卡使用角色范围内的 `deliveryId = phone-evidence:<recordId>` 查重，兼容旧卡仅有 `systemMessageId` 的情况；连续点击、跨标签页并发及丢失关联后的重试不会重复写卡，失败全部回滚。角色或原记录被删后不能补发，也不能误认其他角色的同编号卡片。提交后 `phone-evidence-synced` 只刷新内存关联与消息列表，不用旧页面快照覆盖记录。

补发使用原记录内容和发生时间，不调用生成 API，不直接创建长期记忆；已经从旧卡片整理出的记忆不会自动删除或重写。后续常规聊天/记忆整理仍按现有规则处理恢复的消息。测试见 `utils/phoneEvidenceSync.test.ts` 与 `utils/checkPhoneSyncUI.test.ts`。

## 数据模型（`types.ts`）

虚构应用内页顶部提供「编辑」入口，回填名称、图标、颜色、生成指令和布局。保存时保留原 App ID 与已生成记录，更新配置只影响后续生成，不自动重新生成旧记录。

通讯录、完整聊天原文和话题盒都存在角色的 `phoneState` 中，随完整备份 / 文字备份的 `characters` 分片一起导出与恢复，与 `sendToChat` 开关无关。仅媒体备份不包含聊天文字。真实对话异步完成时，`applyRealConversationToPhoneState` 必须在 `commitPhoneStates` 的 `change` 回调里基于库里的最新状态合并，避免覆盖生成期间新增的其他联系人和记录。回归见 `utils/phoneConversationBackup.test.ts`。

- `PhoneContact`：联系人。`kind: 'real' | 'npc'`；`linkedCharId`（real 时绑定真实角色）；`affinity`（机主对 TA 的好感，**-100..100**，负=反感）；`status: 'friend'|'blocked'|'deleted'`。
  - `note`：**机主/用户手写的备注**——当「已确立的事实」用，prompt 里要求严格遵守，**不被自动生成覆盖**（见下）。备注为空时，扫描通讯录会填进一句模型生成的机主视角备注，之后按已有备注对待。
  - `learned`：**机主相处中「逐渐了解到」的认识**——由对话里 `[[了解:…]]` 累积而来。**和 note 分开**：这是「印象/判断」，来源是对方在聊天里自己说的，**未必属实**（对方可能在编）。
  - `topicBox?: ConvTopic[]`：**聊天话题盒**——这一侧第一人称、带主观色彩的「聊天记忆」，每聊满 100 条浓缩出一条；用作上下文（替代被归档的原文）。可长按改/删。
  - `archivedThru?: number`：**已归档原文条数水位线**——`record.detail` 里这之前的内容不再进上下文（只由话题盒代表），但原文仍保留供用户查看。
- `ConvTopic`：话题盒一条记忆（`text` 第一人称总结 / `createdAt` / `span` 浓缩了多少条原文）。
- `PhoneEvidence.contactId?`：聊天记录归属的联系人。
- `CharacterProfile.phoneState.contacts?: PhoneContact[]`：机主通讯录。
- `CharacterProfile.phoneState.allowFictionalContacts?: boolean`：是否允许虚构 NPC（默认 true）。**关掉 = TA 只与神经链接里的真实角色来往**，扫描通讯录时丢弃所有非真实联系人。通讯录里已有的虚构联系人、手动添加的虚构联系人不受影响，仍可与之生成对话。

## 输入契约（用户指定，统一用于所有生成）

每次为「指定关系人 X」生成内容时：

1. `ContextBuilder.buildCharacterRequest`，声明世界书场景：联系人对话是 `group.charPrivate`，刷新 App 和智能体是 `apps.checkPhone`
2. 记忆宫殿（若 `memoryPalaceEnabled`）：`injectMemoryPalace(char, recent, /*queryHint*/ X.name, user.name)` —— **query 用对方的人名**。
3. 最近上下文：`loadCharacterContextMessages(char)`，与聊天共用「自适应 / 手动」和用户起点。自适应读取水位线后原文；手动可读取已归档的最近 N 条。

## 能力

| 能力 | 说明 | 入口 / 代码 |
|---|---|---|
| **联系人骨架** | 联系人模型 + 生成时注入真实角色名单做 **real/npc 甄别** + 通讯录 UI（好感条 / 备注 / 手动加删拉黑 / 虚构约束开关）+ 扫描通讯录 | `CheckPhone.handleGenerate('contacts')`、`renderContactsList` / `renderContactDetail` |
| **虚构约束** | `allowFictionalContacts` 关掉后，扫描通讯录只取真实角色、丢弃所有 NPC，已有的和手动添加的虚构联系人保留 | `CheckPhone.toggleAllowFictional`、`handleGenerate` 的 `fictionRule` |
| **真角色双向对话** | **双 LLM**：A 用 A 的 context 发、B 用 **B 自己的 context + 记忆宫殿(query=A 名) + B 自己的有效原文范围** 回。默认 **1 个往返 = A 发 1 次 + B 回 1 次 = 正好 2 次 LLM 调用**（`rounds` 可调）。好感变化折进各自回复末尾的 `[[Δ:+N]]`，解析后剥掉，**不再额外调用**。镜像进 B 的 `records`；**B 私聊仅当 B 自己 `sendToChat !== false`** 才写。好感 -100..100，跌破 -60 角色自动删友、升过 +60 自动加回（已拉黑的不加回），变动播报进各自的私聊，同样只在那一侧 `sendToChat !== false` 时写 | `utils/relationshipChat.ts:runRealConversation`、`CheckPhone.handleRealConversation` / `conversationStep` |
| **虚构 NPC 对话** | 机主按人设脑补出不存在的人，单 LLM 分饰两角生成聊天脚本（不镜像、不涉及真实角色） | `utils/relationshipChat.ts:runNpcConversation`、`CheckPhone.handleNpcConversation` |
| **用户删好友 → char 知情** | 用户在查手机里手动删好友/拉黑时，往机主私聊落一张 **`phone_card` 关系变动卡片**（`kind:'relationship'`，💔/🚫）：聊天里渲染成卡片、`content` 又带进角色上下文，让角色察觉「是用户干的」。角色自身的好感驱动增删则照常自发发生 | `CheckPhone.handleSetContactStatus`、`MessageItem.tsx` phone_card `relationship` 分支 |
| **真实时间感知** | 当前真实日期/星期/时段/时间统一在 `ContextBuilder.buildCoreContext` 注入，受 `char.timeAwarenessEnabled` 控制（**默认开**）。所有走 buildCoreContext 的路径（私聊/查手机/人际关系/通话/约会…）都有时间观念；关掉则全部不注入。私聊、群聊、见面、通话这类有人正在和角色说话的场合（`timeOptions.conversational`），同一段里还跟着一句分寸框定：时间是背景，话题聊到哪儿由对话本身决定；查手机和角色互聊不带（这句话在 `utils/timeFramingNote.ts`，即时对话在云端补时间时引的是同一份）。跟着一起收的还有另外两块会报钟点的注入：天气块的 `includeTime`、日程块的 `includeClock`，免得关掉之后钟从旁边漏出去。主动消息的排程清单不收——那是角色自己排的待办，看不见就会重复排同一件事 | `utils/context.ts` buildCoreContext「当前时间」块 |

真人互聊支持在正文后单独输出 `[[备注名:新称呼]]`。双方只更新自己对对方的 `identity`，手动锁定或生成期间已改动的称呼优先。指令从正文和镜像记录中剥离，手写事实 `note` 继续保留。

## 备注 vs 了解（两份不同性质的「认识」）

| | `note` 备注 | `learned` 了解 |
|---|---|---|
| 谁写的 | 用户/机主**手写**（`handleSaveNote`）；空着时扫描通讯录会填一句 | 角色对话里**自动产出**（`[[了解:…]]`） |
| 性质 | **已确立的事实**，必须遵守 | **印象/判断**，来源是对方自己说的，**未必属实** |
| prompt 注入措辞 | 「必须当作真实情况严格遵守，不得与之矛盾」 | 真人互聊：「凭相处得来的印象，未必属实，可作参考别当铁证」；NPC 对话：「之前相处积累的印象，保持前后一致」 |
| 会被自动改吗 | 不会（`upsertContact` 保留已有非空 note） | 会累积（`appendLearned`，去重 + 留最近 8 条） |
| UI | 「备注」卡（可编辑） | 「了解」卡（虚线、只读、可一键清空） |

> 想让角色「认得」某人、按某关系演，写 **备注**；想看角色在交往里**自己摸索出的（可能被骗的）认识**，看 **了解**。

## 对话里的内联指令（写在回复末尾，引擎解析后剥掉，不再额外调 LLM）

- `[[Δ:+N]]` —— 这段说完后说话人对对方的**好感变化**，N 为 -20~20 整数；没变写 `[[Δ:0]]`。`parseRealConversationReply` 累加并钳制。
- `[[了解:一句话]]` —— 说话人这次**新认识到**的关于对方的事（身份、在意什么、透露的关键信息…）。`parseRealConversationReply`（真人）/ `runNpcConversation`（NPC，从整段输出里抠出）解析出来，经 `appendLearned` 写进**说话人对对方**那条联系人的 `learned`。没有新认识就不写这行。
  - 真人双向：A 学到的进「A→B」的 learned，B 学到的进「B→A」的 learned，各记各的。
  - NPC：脑补出的设定也回写 learned，**让同一个虚构的人下次保持一致**。

## 动机（让「主动发消息」事出有因）

A 发起 / NPC 推进的 prompt 里给了一份**具体动机清单**（好奇这人怎么会在通讯录里、寒暄水聊、求助、打听/试探身份、报备近况、不满对峙…），可任选一种或几种，并要求：**贯彻动机、前后一致**，别「明明自己找上门却突然卑微讨好或反过来阴阳怪气」。角色被强调为**完整独立人格**，回应方也基于自身立场（不一味迎合、不无故敌对）。

## 话题盒 · 100 条总结归档（上下文压缩）

真人 A↔B 私聊会越聊越长，原文整段重喂会撑爆上下文。机制：

- **触发**：每聊满 `ARCHIVE_EVERY = 100` 条（气泡/行，非轮），`maybeArchiveConversation` 把待归档的那 100 条原文，**A、B 各自第一人称**浓缩成一条 `ConvTopic`（`summarizeConversation`，各一次 LLM），分别进各自 `topicBox`，`archivedThru += 100`。两边的总结都拿到才写入并推进；任何一边失败就都不写，这 100 条留在上下文里，隔几轮再归档。总结期间这段原文被删改过，本次归档也作废。
- **上下文**：之后喂给 `runRealConversation` 的不再是整段原文，而是 `existingDetail = 近段未归档原文`（`record.detail` 在 `archivedThru` 之后的部分）+ `aSummary/bSummary = topicText(该侧 topicBox)`。即 **A 拿到「a 的话题盒 + 近段」，B 拿到「b 的话题盒 + 近段」**。
- **原文不丢**：完整脚本仍整段存 `record.detail`（落库时把 `result.newDetail` 接在最新的完整原文后面），聊天界面照常翻看；归档只影响**进上下文**的部分。
- **镜像一致**：B 那份由 A 落库后的完整原文经 `flipTranscript` 翻转而来，两边原文一致；`archivedThru` 双方同步推进。
- **用户可改**：话题盒在资料抽屉「备注」下面，**长按某条记忆 → 改写 / 删除**（`topicEdit` + `Modal`）。删一条 = 角色忘掉那段总结（原文仍在，但不再进上下文）。`topicText` 进上下文时默认只取最近 10 条防膨胀。
- **优雅降级**：不满 100 条时 `archivedThru=0`、`topicBox` 空 → `existingDetail=整段`、无总结块，行为与历史完全一致。
- **NPC 暂未接**：`runNpcConversation` 仍喂整段（单视角），后续可同法接入。

## 真假甄别怎么做的

扫描通讯录（`contacts`）时，把**神经链接里其他真实角色名单**注进 prompt，要求 LLM 对每个联系人输出 `kind`（real/npc）+ `linkedName`。落库时再用 `matchRealChar()` 对名字做精确/包含兜底匹配，命中即绑定 `linkedCharId` 并置 `kind:'real'`，防 LLM 漏标。

## 关键文件

| 文件 | 职责 |
|---|---|
| `utils/relationshipChat.ts` | 纯函数（`normName`/`matchRealChar`/`upsertContact`/`clampAffinity`/`parseTranscript`/`serializeTurns`/`flipTranscript`/`appendLearned`/`topicText`/`parseRealConversationReply`/`latestConversationDetail`/`dropSummarizedTurns`/`applyRealConversationToPhoneState`）+ 对话引擎（`runRealConversation` 双 LLM / `runNpcConversation` 单 LLM / `summarizeConversation` 总结归档） |
| `utils/relationshipChat.test.ts` | 纯函数与 `runRealConversation` 的单测 |
| `apps/CheckPhone.tsx` | 通讯录 UI + 全部 handler + 落库/镜像 |
| `utils/phoneAppGeneration.ts` | 刷新 App 数据、扫描通讯录：模型回复怎么变成记录和联系人，本机与云端共用 |
| `utils/cloudGen/landers/checkPhone.ts` | 云端刷新结果的落地与丢弃判断 |
| `utils/phoneGeneration.ts` | 单次生成的增量合并、`commitPhoneStates` 的步骤类型 |
| `utils/phoneEvidence.ts` / `utils/phoneTranscript.ts` | 私聊卡片的载荷与关联 / 对话脚本的格式归一 |
| `types.ts` | `PhoneContact`（含 `note` / `learned` / `topicBox` / `archivedThru`）/ `ConvTopic` / `PhoneEvidence.contactId` / `phoneState.contacts` |

## UI 命名

- 该系统在「查手机」首页的入口卡叫 **「联系人」**（占据原 Message 主卡位）；旧的 Message 一对一聊天已废弃，收进「联系人」页里做一个不起眼的「旧版聊天归档」入口。内部代码/上下文里仍可能出现「人际关系」字样（语义等价）。

## 对话脚本格式（重要 · 多行不丢/不错位）

- 脚本统一是「我:/对方:」逐行格式。一条消息可能跨多行（模型连发几条），**存库时每一行都补回说话人前缀**（`runRealConversation` 的 `lineify` / `runNpcConversation` 走 `serializeTurns(parseTranscript())`）。
- 解析一律走 `parseTranscript()`：无前缀的续行**继承上一条说话人**，不会被误判给对方（修复「A 发的消息 UI 分给 B」）。渲染（`renderChatDetail`/`renderContactDetail`）、翻转（`flipTranscript`）、续写回解析都用它，保证无损。
- 模型或旧备份的脚本可能是数组/对象，不能直接 `.split()`。`phoneTranscriptToText` 保留字符串、兼容逐行数组和带 `role/content`、`speaker/text`、`isMe/text` 的消息；未知对象保留可读字段。智能体（含深度对话）的生成落库、历史会话读取和编辑回写统一经过 `normalizePhoneAiSession`，`parseTranscript` 也有兜底，避免一条异常记录拖垮列表；不要求用户删除原记录。
- `upsertContact` 合并时**只覆盖有值的字段**，且不动已有非空 `note`——扫描通讯录/对话回填不会把用户手填的备注抹掉（修复「角色不看备注」）。备注在 prompt 里以「必须遵守的已确立事实」注入。

## 注意

- `runRealConversation` 续写**只喂近段未归档原文**（`existingDetail=recentDetail`）+ 话题盒总结；落库时把新增的几句接在最新的 `record.detail` 后面（**存的是完整原文**，进上下文的才是压缩版）。
- `runRealConversation` 同时把好感 `[[Δ]]` / 了解 `[[了解:]]` 折进各自回复解析；总结归档是**另一步**（`maybeArchiveConversation` 在落库后按 100 条触发，单独 LLM）。
- 镜像写入对方 B 与机主一侧在同一次 `commitPhoneStates` 里完成，基于库里最新状态合并，不会覆盖 B 的 simLogs。
- 好感变化由 A/B 各自在回复末尾用 `[[Δ:+N]]`（-20~20）带出，`parseRealConversationReply` 解析并剥掉标记 —— 不另开 LLM 调用；模型没给则 delta=0。`[[了解:…]]` 同理（同一次解析里一起抠出）。
- `learned` 在真人互聊里始终以「未必属实」的措辞注入，在 NPC 对话里当作保持前后一致的印象，**别在别处把它当事实用**；要表达确定事实请走 `note`。
- 角色**自发**的关系变动（好感阈值触发自动加删友）会播报「我把 XX 删了」进机主私聊；**用户手动**删/拉黑则落 `phone_card` 关系变动卡片让角色知道是用户干的 —— 两者区分开。
