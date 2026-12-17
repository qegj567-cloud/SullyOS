# 群聊

群聊（[`apps/GroupChat.tsx`](../apps/GroupChat.tsx)）有两种回复方式：导演模式一次请求生成整轮、输出 JSON 数组；轮询模式按成员顺序各请求一次，后面的人能看到本轮前面成员刚说的话。很多请求层的做法和私聊（[`hooks/useChatAI.ts`](../hooks/useChatAI.ts)、[`utils/chatRequestPayload.ts`](../utils/chatRequestPayload.ts)、[`utils/context.ts`](../utils/context.ts)）共用同一套规则。私聊这一层有改动时，对照本文看群聊要不要跟。

## 请求管线

拼装代码在 [`utils/groupChat/requestPipeline.ts`](../utils/groupChat/requestPipeline.ts)，两种模式共用；测试在同目录的 `requestPipeline.test.ts` 和 `groupRecall.test.ts`。

### 生成参数

| 项 | 导演模式 | 轮询模式 |
|---|---|---|
| 用哪套 API | 全局主 API，经 `resolveGlobalMainApi` 解析 | 每个成员经 `resolveDialogueApi` 解析（角色默认 → 全局） |
| 温度 | 设置里的值；没设时 0.85 | 同左 |
| 输出上限 | 设置里的值；没设时 8000 | 设置里的值；没设时与私聊同一默认（`dialogueMaxTokens`，目前 8000） |
| 思考参数 | 不发（心象改走 JSON 字段） | 群开了心象且该成员开着心象时，按私聊规则发；本群带 MCP 工具时让步 |

- 温度、输出上限和私聊用同一个取值函数 `resolveDialogueLlmParams`，用户在设置或预设里调的值对群聊同样生效。
- 导演模式一次回复要装下多名成员的 1–6 条发言，所以它的默认值单独写成 `GROUP_DIRECTOR_DEFAULT_MAX_TOKENS`，不跟着私聊默认走。私聊默认以后调小时，导演模式不会一起变小。
- 思考参数和心象的取舍见下文「心象」。
- 整场统筹不传角色，符合 [`character-api.md`](./character-api.md) 的路由表；但和私聊一样先走全局主 API 的解析函数，主 API 绑定了预设时用的是预设的最新值，不是 `apiConfig` 里存的旧快照。
- 地址或模型没填时提示去设置；Key 可以留空，留空时按 `sk-none` 发出，和轮询模式一致。

### 话题盒总结

公共话题盒的总结是辅助任务，走记忆副 API（`memoryPalaceConfig.lightLLM`），没配时整套回退全局主 API。解析函数是 `resolveAuxiliaryApi`，和私聊的记忆整理一样。温度 0.3、输出上限 4000（`MIN_FIXED_OUTPUT_TOKENS`，见 [`api-call-log.md`](./api-call-log.md)「写死的上限不低于 4000」）是这个任务自己的固定值，不跟对话设置。

### 稳定段与尾段

请求结构和私聊一致：

```
[system 稳定段] + 群历史（每条独立消息） + [system 尾段：本轮实时状态] + [user「继续本轮」(+ 最近 3 张图)] (+ [user 重新生成说明])
```

稳定段只放不随时刻变化的内容：群名、共享舞台（用户档案、共有世界观）、话题盒、每位成员的人设与世界书与印象与记忆库与门牌（`buildCoreContext` 的 `deferVolatile`）、群聊规则、导演或轮询指令。每轮会变的内容合成尾段一条，按成员名字分节：

- 群里上一条消息隔了多久；
- 每位成员此刻的时间、对方那边几点（`buildVolatileCoreState`，与私聊同一个函数）；
- 记忆宫殿召回、当前日程；
- 智能语境提示（见下一节）；
- 私聊空窗期、私聊与群聊合并的近期时间线。

这样做的原因是前缀缓存：Anthropic 原生接口的缓存断点放在历史末尾、尾段之前（[`anthropic-messages.md`](./anthropic-messages.md)），中转的前缀缓存也只认逐字相同的开头。精确到分钟的时间、召回和时间线放在前面，每轮都会让整段缓存失效。`requestPipeline.test.ts` 用同一群、同样的历史在两个不同时刻各组装一次，断言尾段之前逐字相同。

群历史行上标的是绝对时间（`MM-DD HH:mm`），不标「约 N 分钟前」，同一段历史在不同时刻组装出来一样；相邻两条隔了 3 小时以上时插一行「这里隔了多久」。合并时间线在尾段里，仍然带「约 N 分钟前」。

稳定段里仍有会随聊天变化的东西：世界书按最近消息的关键词触发、话题盒成盒后会多一条、历史里有图片时导演指令会多一句附图说明。这些是内容真的变了，和私聊稳定段里的世界书一样，不算时间漂移。红包行的「还剩几份 / 已过期」也按当前时刻判，属于同一类。

### 时间与时区

规矩见 [`character-timezone.md`](./character-timezone.md)。群聊各处这样处理：

- **成员此刻几点**：每位成员的尾段分节里由 `buildVolatileCoreState` 按该成员的时区报时，并带「对方那边几点」。群聊层面不再另报一个「当前系统时间」，免得和成员自己的钟打架。
- **群里隔了多久**：纯时长，用绝对时间戳相减，跟时区无关。不判断「现在是不是深夜」，那是每位成员自己的时间块的事。
- **群历史的时间戳**：轮询模式按当前发言成员的时区标。导演模式下成员时区一致就用他们的钟；不一致时用用户设备的钟，并在稳定段里写明「群聊记录里标的时间是用户那边的钟」。
- **合并时间线**：按该成员的时区标。
- **聊天时间感知**：所有相关成员都关了时，群历史不标时间、不插间隔行，尾段也不说群里隔了多久。只要有一位开着就照常标。私聊空窗期照旧给出。

### 记忆召回

每位成员在发言前单独召回，入口标记是 `group_chat`（`recallForGroupMember`）：

- **交互式分析照私聊做**：实体精确召回、语境承接、交流节奏、谈话参与都会跑；配了[决策模型](./decision-model.md)且「聊天智能语境」开着时同样复核。分析结果经 `renderSmartContextGuidance` 写进该成员的尾段分节。
- **分析看的是带名字的群聊记录**：决策模型的共享输入里，用户标「用户」，这位成员自己标「角色」，其他成员标「群成员 名字」。本地正则分析只分用户和非用户，其他成员的话也算在「角色」一侧。
- **轮询模式按本轮开始时的记录分析**：检索用当前群热区（含本轮先发言成员的话），语境分析用触发这一轮时的群记录，同一轮里每位成员都对着用户那一轮分析。不这样的话，第二位以后的成员最后一条是别人的发言，没有「用户这一轮」可分析。
- **不写私聊的召回回执**：私聊的「修补」读的是该角色最近一次召回回执。群聊召回写进去，修补面板会把群里用过的记忆当成私聊这轮用过的。群聊召回的回执交给空回调丢掉，群聊没有修补入口。
- **不碰私聊的谈话状态**：谈话参与的状态机按角色存在本机（`os_conversation_engagement_v2:<角色>`），是私聊那条线的。群聊用一个不落盘的独立键：不读私聊的上一轮状态，也不把群里的判断写回去。代价是群聊里的谈话状态不跨轮延续，每轮从头判断。
- **召回写在副本上**：和私聊一样在 `{ ...成员, memoryPalaceInjection: '', roomPlatesInjection: '' }` 上召回，不改角色列表里的那份。
- **请求次数**：导演模式下每位成员各召回一次，配了决策模型时一轮会发成员数那么多次判断请求（每次 1.5 秒超时、失败按正则）。

### 重新生成

点重新生成时，删掉的那轮回复作为旧稿交给模型（`buildGroupRerollPrompt`），作为最后一条 user 消息，和私聊的 `buildChatRerollPrompt` 同一套措辞：

- 旧稿每个气泡前带说话人名字，表情包、HTML 卡片按私聊的写法还原，红包等其他类型只写类型名；
- 导演模式要求按 JSON 数组重出整轮，谁发言、发几条可以和旧稿不同；
- 轮询模式每位成员都收到整轮旧稿，但只重写自己的发言，可以 `[[SKIP]]`；本轮前面成员的新发言以聊天记录为准；
- 明确旧稿不是新对话、不要重复执行旧稿里的操作（红包、私聊等）。

私聊重新生成时会清掉上一轮的情绪 buff 再生成（`skipEmotionInjection`）。群聊不注入情绪 buff（`buildEmotionContext` 只在私聊和家园启用），没有对应的东西要清。

### 与私聊仍然不同的地方

| 项 | 群聊 | 原因 |
|---|---|---|
| 导演模式的心象 | 不发思考参数，心象由模型写进 JSON 的 `psyche` 字段 | 一份推理覆盖全体成员，对不上人 |
| 情绪 buff、意识流 | 不注入 | 多成员场景下另有设计，入口约定在 `buildEmotionContext` |
| 导演模式默认输出上限 | 8000，独立于私聊默认 | 一次回复装多名成员 |
| 谈话状态 | 每轮从头判断，不落盘 | 不污染私聊那条线 |
| 召回回执 | 不写 | 群聊没有修补入口，写进私聊会串 |
| 「表达底线」段 | 不加 | 多成员会重复 N 份，见 `renderCoreContext` 的说明 |
| 导演模式的译文与语音格式 | 不复用私聊那两段提示词，按成员点名写一段（`buildDirectorOutputFormatPrompt`） | 私聊那两段是写给「你」一个人的，导演模式一次写全体成员，语种各不相同 |
| 语音合成 | 整段合成，不接流式语音（`useStreamingVoice`、`StreamingVoiceBar`） | 流式语音的播放条和打断逻辑绑在私聊单角色的状态上 |
| 自动播放 | 一轮生成结束后按消息顺序排队，一条播完再播下一条 | 一轮里可能有几位成员各发语音，同时响或互相打断都听不清 |
| 语音转文字的对照 | 只用 `<字幕>` 或标签外的文字，模型漏写字幕时不再调模型翻译 | 私聊那次翻译走私聊的主 API 和兄弟气泡收字幕，群里几位成员混在一起，对不上 |
| 关掉「语音」的成员 | 不注入「严禁语音标签」那句 | 群聊提示词本来就不提语音标签，没有通话、见面历史带出来的惯性 |

## 消息渲染

群消息和私聊共用一个气泡组件 [`components/chat/MessageItem.tsx`](../components/chat/MessageItem.tsx)，私聊以后给气泡加的东西（正文清洗、Markdown、卡片外壳、手势）群聊直接跟上。群聊特有的部分通过几个可选 props 接进去，私聊不传时它们不生效。群红包和小游戏复盘卡的画法在 [`components/chat/GroupMessageBody.tsx`](../components/chat/GroupMessageBody.tsx)，测试在 `utils/groupChat/messageRender.test.ts`。

### 群聊专用的 props

| prop | 群聊传什么 | 作用 |
|---|---|---|
| `themeScopeClass` | `sully-group-user-theme` / `sully-group-member-theme-<序号>` / `sully-group-default-theme` | 挂在消息行上，配合 `scopeBubbleThemeCss` 让每位成员的气泡工坊 CSS 只作用于自己的消息 |
| `senderName` | 成员备注名（`chatCharacterDisplayName`） | 组首成员气泡上方画 `.sully-chat-message-sender` |
| `subtitleScope` | 发言成员 id | 外挂字幕按发言成员取样式，配合 `ChatSubtitleLayer` 的 `scopedSettings` |
| `renderCustomBody` | `renderGroupMessageBody` | 群里的 `transfer` 一律画成群红包卡（含没有 `packet` 字段的旧数据），带 `groupGameRecap` 的 HTML 卡片画成复盘卡；其余返回 `undefined`，交回 MessageItem 自己的分支 |

有 `renderCustomBody` 时，MessageItem 的 memo 按消息对象整体判等：插槽里的红包读的是领取记录和到期时间，这些不在 memo 盯的那几个字段里。

### 共用的部分

气泡主题（`activeTheme`：用户消息传群设置选的主题，成员消息传该成员的私聊主题或群默认主题）、头像与头像框、组首组末类名、三种时间位置与日期分隔、模块居中、多选圈、长按菜单、右滑引用、引用块、表情、图片（`onMediaLoad` 贴底、最新一张立即解码）、HTML 卡片、系统消息版式，都由 MessageItem 画。长按回调把消息交回群聊，菜单仍是群聊自己的那一套。

文字气泡走 MessageItem 的 `stripJunk` 和 `renderContent`：`**粗体**`、引用标记残留、漏出来的动作标签都会处理。群聊自己的标记在落库前已经剥掉（`[[SKIP]]` 在 `stripSkipMarker`，`[[PRIVATE:]]`、`[[SEND_EMOJI:]]`、`[[QUOTE:]]` 在 `dispatchMemberActions`），白框提示音指令只存在于 CSS 里，跟消息正文无关。导演模式 JSON 解析失败时的兜底在 `parseDirectorActions`，显示层不再另做处理。

### 私聊专属、群聊不启用的部分

| 项 | 群聊为什么不启用 | 不传时的表现 |
|---|---|---|
| 心象的设置、翻译入口与思维链多选 | 设置弹窗和翻译依赖私聊的状态；群聊只传外观 | 卡片菜单只有复制 |
| 私聊转账、生活记录、日程 / 麦当劳 / 瑞幸 / 协同文件等卡片回调 | 群消息没有这些类型；`transfer` 被插槽接走 | 不会走到 |
| 发送进度、工具记录、定位标记（`sendPhase`、`toolTrace`、`locationPinCharId`） | 群聊没有云端即时对话和定位 | 不画 |
| 装扮预览（`previewExpanded`、`previewTransferOpen`） | 只给静态预览用 | 不生效 |

译文、语音条和心象怎么接见下面同名几节。

## 流式预览

和私聊一样跟主 API 的流式开关走（轮询模式按成员解析出的 API，导演模式按全局主 API），没有单独的开关。开着时边收边显示临时气泡，收完后仍由原来的解析和分发一次性落库，再把预览换成正式消息。预览不落库。

- **轮询模式**：当前成员的纯文本回复照私聊的 `computeStreamPreviewBubbles` 过滤；预览气泡带成员的头像、名字和气泡主题。成员心象生效时，reasoning 增量和正文里的思考标签实时显示成一张心象卡（同私聊的流式心象）。
- **导演模式**：请求里显式写 `stream: true`（不写的话透明流式升级层会把整包拼回去，拿不到增量）。`extractStreamingDirectorActions`（`utils/groupChat/parse.ts`）每次对累计全文全量重扫，顶层数组里凑齐一个元素才显示它的文字；字符串里的括号、转义引号不算结构，没写完的元素不显示。整包收完时它的结果与 `parseDirectorActions` 的严格层一致，逐对象抢救、按名字恢复只在落库时做。
- **只显示说出口的文字**：JSON 语法、`psyche` 字段、思考内容都不显示。`[[...]]` 标记（悄悄话、表情、引用、红包）已闭合的整段拿掉，没闭合的从标记处截断，红包、表情等动作不在预览阶段执行。悄悄话可以跨行，只靠私聊按行过滤的话第二行起会漏成群发言，所以群聊多一道这样的处理（`utils/groupChat/streamPreview.ts`）。
- **工具**：本群配了 MCP 工具时照私聊的工具模式整包处理，不预览。
- **交接**：预览上过屏时，落库跳过打字延迟（`dispatchMemberActions` 的 `instant`，同私聊 `instantRender`）；落库期间本轮新落的成员消息先不画，整轮落完连同预览一起换掉，同一段话不会出现两遍。
- **失败与停止**：流中途失败或点停止，预览直接丢弃、不落库，和私聊一样（私聊在 `finally` 里清掉预览，流里已显示的内容不保存）。停止时立刻撤掉定时器并清屏。
- **性能**：网络增量只记下最新全文，每 60ms 至多重算一次（`createCoalescedRunner`，见 [`performance.md`](./performance.md)）；预览气泡不改消息列表，已有消息的 `MessageItem` 靠 memo 不重画。

测试在 `utils/groupChat/streamPsyche.test.ts`（分片边界、转义、预览过滤）和 `streamFakeLlm.test.ts`（经 `safeFetchJson` 打到假模型 Worker 的流式回复）。

## 心象

「群设置 → 回复生成模式 → 心象」，存在群资料 `GroupProfile.psycheEnabled`，随群一起进备份，默认关，老群不受影响。打开后，私聊里开着心象（`showThinkingChain`）的成员在群里也生成心象，没开的成员不生成、不显示（`isGroupPsycheActive`）。提示词按成员自己的设置（`getThinkingChainSettings`：共用或角色专属、追加或替换）。心象存在该成员本轮第一条群气泡的 `metadata.thinkingChain` 上，和私聊同一字段；成员第一个动作只有悄悄话或红包时，挂到后面第一条文字、表情或卡片上。

- **轮询模式**：一人一次请求，照私聊做：注入该成员的心象提示词，按私聊同一套规则发思考参数（本群有 MCP 工具时让步），思考内容取 reasoning 字段和正文里的思考标签（`readRoundRobinReply`，用 `utils/assistantThinking.ts`）。只有思考没有正文时，这位成员本轮按潜水处理，不拿思考补正文。流式时心象卡实时显示。
- **导演模式**：一份推理覆盖全体成员，对不上人，所以不显示模型的原始推理、不发思考参数。提示词（`buildDirectorPsychePrompt`）点名开了心象的成员，让模型在他们本轮第一个发言对象里多写一个 `psyche` 字段，写法从私聊心象提示词压缩改写；成员自定义的要求按追加或替换接上。模型没写这个字段就照常发言，不报错；没开心象的成员写了也丢掉。正文为空的元素整条丢弃，`psyche` 不顶替正文。流式预览不显示这个字段。
- **显示**：消息气泡传该成员的心象外观（`resolvePsycheAppearance`）。心象设置和翻译依赖私聊的弹窗与状态，群聊不传这两个回调，卡片菜单就不出现这两项，只有复制。
- **不进上下文**：群历史、成员私聊里的【群聊背景】、主动消息快照、重新生成的旧稿都只取正文，心象只在 `metadata` 里，和私聊一样不进下一轮请求。`streamPsyche.test.ts` 和 `chatPrompts.groupContext.test.ts` 钉着。
- 关掉开关只影响之后的回复，已有的心象卡照常显示，和私聊一样。

## 译文

「群设置 → 回复生成模式 → 译文」，存在群资料 `GroupProfile.translationEnabled`，随群一起进备份，默认关，老群不受影响。打开后，私聊里开着「消息翻译」的成员在群里也双语输出，语种按 TA 私聊里选的（`groupTranslationConfig`，读的是私聊的 `chat_translate_*` 键，同一份设置）；没开的成员照常说话。

- **轮询模式**：照私聊。该成员的提示词接上私聊的双语段（`buildChatOutputStylePrompt`），请求最后补一条私聊同款的 `BILINGUAL_TAIL_REMINDER`（`assembleGroupRequestMessages` 的 `finalReminders`），格式说明压在长提示词中间时模型容易漏标签。
- **导演模式**：`buildDirectorOutputFormatPrompt` 点名双语成员和各自的语种，让模型把 `<翻译><原文>…</原文><译文>…</译文></翻译>` 写进这些成员 JSON 元素的 `content` 里，一句一个；表情、引用、红包和悄悄话写在标签外，悄悄话不用双语。请求最后补一条点名的提醒。
- **落库**：`splitGroupTextChunks`（`utils/groupChat/dispatch.ts`）照私聊的拆法：先修写歪的标签（`normalizeTranslationTags`），每组 `<翻译>` 存成一条 `原文\n%%BILINGUAL%%\n译文`，两侧各自清洗，和私聊同一形态，`MessageItem` 的切换、展开、外挂字幕直接可用。模型漏了标签就是一条普通气泡；只剩半边标签的剥掉标签留正文，和私聊的容错一样。测试拿私聊的 `splitSARChatSurfaceBubbles` 当对照。
- **显示**：每条消息按发言成员私聊里的显示方式（点击切换、同时展开、外挂字幕）画。外挂字幕层在群聊滚动区里只挂一个，`scopedSettings` 按成员各给一套字号、颜色、字体，`MessageItem` 经 `subtitleScope` 认领；有成员用外挂字幕时才挂这一层。群关掉「译文」或成员私聊关掉翻译后，已有的双语消息只显示原文，和私聊关掉翻译一样；模型给没开双语的成员写了标签时也照常落成双语消息，同样只显示原文。
- **流式预览**：和私聊一样，含双语标签的行不预览，落库后整条出现（私聊预览过滤 `computeStreamPreviewBubbles` 本来就挡这些块）。
- **进模型的历史**：和私聊一样只给原文。群历史、引用头、成员时间线、话题盒素材，以及成员私聊里的【群聊背景】，都在 `%%BILINGUAL%%` 处截断（私聊历史走 `cleanApiMessages`，同一口径）。重新生成的旧稿照私聊还原成 `<翻译>` 写法。

## 语音条

「群设置 → 回复生成模式 → 语音」，存在群资料 `GroupProfile.voiceEnabled`，随群一起进备份，默认关。打开后，私聊里开着语音消息（`chatVoiceEnabled`）的成员在群里也可以自己决定某句发语音；语种、音色和 TTS 服务商都用 TA 自己的设置（`isGroupVoiceActive`）。

- **轮询模式**：该成员的提示词接上私聊的「🎤 语音消息功能」段（`buildChatVoicePrompt`，从私聊提示词里抽出来的同一段），输出 `<语音>…</语音><字幕>…</字幕>`。
- **导演模式**：`buildDirectorOutputFormatPrompt` 点名能发语音的成员、各自的语种和要不要配字幕，标签写进该成员 `content` 里单独一行，一条语音一个气泡；`emotion` 属性用单引号，免得破坏外层 JSON（`parseVoiceOutput` 单双引号都认）。有人能发语音时附一次私聊那段随服务商的表演指南（`voiceActingGuide`）。不另加 JSON 字段：标签放在正文里，落库就能和轮询模式、私聊走同一套拆泡。
- **落库**：`splitGroupTextChunks` 先修写歪的语音标签（`normalizeVoiceTags`），`<语音>`（连同紧跟的 `<字幕>`）整块是一个气泡（`chunkText` 的原子块保护），并照私聊清洗。消息存成和私聊一样的 `type: 'text'` 带语音标签；音频存在 `assets` 表的 `voice_msg_<消息 id>`（`DB.saveMessageVoiceIfCurrent`），和私聊同一条路。
- **合成**：在 [`hooks/useGroupVoice.ts`](../hooks/useGroupVoice.ts)。走私聊同一个 `synthesizeSpeechDetailed`（`utils/ttsRouter.ts`）和该成员自己的音色、语种、情绪，转文字面板的对照优先用 `<字幕>`。整段合成，不接私聊的流式语音（见上面差异表）。合成失败弹「语音生成失败」，留一条空语音条，点了重试；自动那条路不再重试同一条，同私聊。TTS 没配齐的成员不给播放回调，空语音条点了展开文字。模型给没开语音的成员写了语音标签时照常落成语音条，该成员 TTS 配齐时点了能合成，不自动合成。
- **回填**：进群、翻页时，带语音标签、还没有音频的消息每条每次停留最多查一次库（`pickVoiceHydrationTargets`，再筛带语音标签的，其余不查）；新合成的语音写库成功后从「查过没有」的记账里拿掉，并直接更新界面，见 [`performance.md`](./performance.md) 的语音回填一行。
- **自动播放**：跟每位成员自己的「收到就自动播放」。开着的，一轮生成结束（含中途停止，同私聊打字结束时补扫）后，这一轮新落的语音按消息顺序合成并排队（`GroupVoiceQueue`、`pickGroupAutoVoices`，`utils/groupChat/voice.ts`），合成可以同时开始，播放一条完了再下一条；没开的不提前合成，点了才合成并直接播（`shouldAutoGenerateVoice`）。用户手点任一条、切群或离开页面时，排队作废。
- **重新生成与删除**：`DB.deleteMessages` 连音频一起删，界面上的播放地址同时释放（`discardVoice`），正在播的停掉，同私聊。
- **不接的入口**：长按「转换语音」、语音收藏和下载要用私聊的弹窗与状态（`ChatModals`），群聊长按菜单是自己的一套，没有这几项，不留点了没反应的按钮。群聊原有的「选择消息配音」（`DialogueVoicePanel`）照旧。
- **流式预览**：和私聊一样，语音块不预览，落库后整条出现。
- **进模型的历史**：照私聊。群历史、【群聊背景】、成员时间线里，语音消息按规范写法原样带 `<语音>…</语音><字幕>…</字幕>`，行首带说话人；重新生成的旧稿原样带标签。

### 和其他功能并存

| 功能 | 双语、语音消息经过时 |
|---|---|
| 心象 | 心象挂在成员本轮第一条群气泡上，双语或语音气泡也算 |
| 收藏 | 按原正文收，和私聊收藏双语、语音消息一样；语音收藏不接 |
| 转发 | 转发卡里的文字正文先经 `plainChatText` 换成纯文本：语音块写成「[语音] 台词」，双语标记换成换行 |
| 聊天记录导出 | 和私聊一样导出原正文 |
| 重新生成 | 旧稿里双语还原成 `<翻译>`，语音原样；删掉的语音连音频一起删 |
| 红包、小游戏复盘 | 不是文字消息，不受影响；红包命令在拆泡前就取走了 |
| 范围清理 | 清理按 `voice_msg_` 键连音频一起删（`chatHistoryCleanup`） |

## 入口与操作

群聊的转发、收藏、表情库、名片、按范围清理、装扮布局和求助卡片都用私聊那一套组件和工具函数。共享组件为群聊加的参数都是可选的，私聊不传时行为不变。

### 多选转发与收藏

长按消息 → 多选后，底部和私聊一样有「合并收藏」「转发」「删除」。长按菜单里有「收藏聊天消息 / 收藏图片」。

- **收藏**：存在同一份收藏索引里（`assets` 表的 `content_favorites_index_v1`，[`utils/contentFavorites.ts`](../utils/contentFavorites.ts)）。群聊收藏多两个可选字段：`groupId`（来自哪个群）和 `senderName`（单条收藏的发言人）；`charName` 存群名，`charId` 是原消息的发言人编号。群里的图片收藏在 `source: 'chat'` 引用上带 `groupId`。合并收藏用 `saveGroupConversationContentFavorite`，只收这个群的消息，每条记发言人名。旧收藏没有这些字段，读法不变。
- **收藏页**：收藏页仍然从私聊打开。群聊收藏标题显示「群名 · 发言人」，合并收藏标「群聊 · N 条」。点「跳回原聊天」时打开群聊 App 并进入那个群，消息窗口一直取到这条消息，滚到它并高亮约 2 秒。私聊里群消息被 `isVisibleChatMessage` 过滤，所以不能跳到私聊。家园小手机里的聊天不跳转，只提示去正式聊天查看。
- **备份**：收藏索引整份随备份走。纯文字备份的 `contentFavoritesIndex`、整合备份的 `assets` 表、单用户与全部用户导出、迁入为独立用户都原样带上新字段。迁入时 `groupId` 不改编号，因为群编号本来就不重映射；`charId` 照旧按角色映射。
- **转发**：去处和私聊一样，是某个角色的私聊；候选是全部角色，选角色的弹窗是共用的 [`ForwardTargetModal`](../components/chat/ForwardTargetModal.tsx)。转发卡数据多两项：`fromGroupName`（群名）和每条消息的 `senderName`（发言人）。`fromCharName` 也填群名，没认这两项的旧读法仍能读出来源。转发卡（`MessageItem` 的 `ForwardCard`）有 `fromGroupName` 时标题写「群聊「群名」的聊天记录」，展开后按每条的发言人显示；进模型上下文的文本由 `formatChatForwardForContext`（[`utils/chatPrompts.ts`](../utils/chatPrompts.ts)）生成，同样按发言人逐行写。私聊转发没有这两项，显示和上下文文本都和以前一样。
- 转发卡不经过气泡渲染，正文里的语音标签、停顿标记和双语标记会原样露出来，所以群聊在转发时就把文字正文换成纯文本（[`utils/chatPlainText.ts`](../utils/chatPlainText.ts)），卡片预览、展开页和进模型上下文的文本都读这一份。收藏页显示正文时用同一个函数，收藏里存的仍是原正文。
- 私聊转发后会在当前聊天写一行「转发了 N 条聊天记录给 X」的系统消息。群聊不写：群历史按发言人编号标说话人，没有系统行的口径，写进去会被当成某位成员的发言送给模型。转发后只弹提示，并给收到转发的角色打脏云端快照。

### 表情库

表情面板的铅笔、「＋」导入、长按单个表情或分类、「＋」新建分类，都打开私聊同一个表情库（[`StickerLibrary`](../components/chat/StickerLibrary.tsx)）。私聊长按弹出的那几个小菜单在 `ChatModals` 里，群聊不挂这一整套，直接进表情库做同样的操作。

- 群聊传 `groupMemberIds`：「角色分配」页只列群成员。群聊按成员的分配决定模型能看到哪些表情（`buildEmojiContextStr`），按成员分配在群里有意义。
- 「私聊看图」不显示：群聊不把表情图片交给模型，这个开关只影响私聊。
- 改完表情库给全部角色打脏云端快照，和私聊一样。

### 成员名片

点成员消息旁的头像，打开这位成员的角色名片（[`ChatCharacterProfile`](../components/chat/ChatCharacterProfile.tsx)）。每位成员有一个固定的回调，`MessageItem` 按引用判等不会白白重画。

- 显示：当前、设定、日程三栏都在。日程按该成员自己的时区读本机当天那份（`getDailyScheduleForChar`），不生成。
- 不显示：「日程与情绪设置」、日程里的小剧场按钮、「对话校准」。三者都挂在私聊里（日程弹窗在 `ChatModals`，小剧场和对话校准要私聊的请求管线），群聊不传 `onSchedule` / `onPlayTheater` / `onMemory`，名片就不画这些按钮。
- 不做：私聊从消息区底部上拉打开名片的手势。群里有多位成员，这个手势不知道该开谁。

### 按范围清理聊天记录

「群设置 → 危险区域 → 清理指定范围 / 保留最近 N 条」打开私聊同一个清理弹窗（[`ChatHistoryCleanupModal`](../components/chat/ChatHistoryCleanupModal.tsx)），两次确认、输入确认文字都一样。原来的「清空聊天」和「保留最后 10 条」开关不变。

- [`utils/chatHistoryCleanup.ts`](../utils/chatHistoryCleanup.ts) 的第一个参数可传 `{ groupId }`，清理计划带 `groupId`：按 `groupId` 索引取记录，只认这个群的消息，同一成员的私聊和别的群都不碰。确认前被改到别的群的消息会让整次删除回滚。选择列表用 `loadRangeMessagePage` 的 `groupId` 选项按群翻页，每条显示各自的发言人。
- 不参与：记忆宫殿水位线（按角色记，群聊没有这条线，所以不提示「尚未整理」）、悄悄话（挂在私聊消息上）、剧情陪伴副本（只在私聊）。公共话题盒的整理进度不作提醒，已整理的话题盒和收藏都保留。
- 清理后照「清空聊天」的做法，用 `invalidate` 给全体成员打脏（成员的云端快照里带着群聊原文），并按库里重新读消息窗口和总数。

### 群聊装扮：布局与看效果

「＋ → 聊天装扮」面板有布局、声音、白框三页。布局页直接用 [`ChatLayoutSettings`](../components/chat/ChatLayoutSettings.tsx)，读写全局主题；群没有自己的布局字段，所以面板在这一页写明改的是全局默认。白框和声音仍写到本群、叠加在全局之上。顶栏有「看效果」，收起面板看群聊本身，类名和私聊装扮面板一样（`.chat-decoration.is-collapsed`、`.chat-decoration-return`）。

不搬：气泡、背景、心象、预设、试穿和衣橱。它们按角色存（`bubbleStyle`、`chatBackground`、心象字段、搭配记录），群里没有对应的「这个群」的字段；群聊气泡在「群设置 → 气泡外观」另有选择。

### 聊天背景图

群聊根节点用全局聊天背景图（`theme.chatBackground`），和私聊没单独换背景的角色看到的一样。叠放顺序照私聊：有背景图时只铺图片，没有图（或图还在读取）时才用底纹（网格、纸张、柔光）。动森彩蛋开着时两边都盖成奶油色。

### 求助卡片

iOS 安装包里，群聊输入框发出的文字和私聊一样做本机窄匹配，命中时在聊天装扮根节点外弹出求助卡片。规矩见 [`in-use-notices.md`](./in-use-notices.md#求助卡片)。

### 统计

心象、译文与语音的效果埋点和开关见 [`analytics.md`](./analytics.md) 的「群聊心象」「群聊译文与语音」。流式预览没有单独的埋点，私聊的流式预览也没有。

和私聊同一个动作的按同一个事件计：收藏单条计「收藏聊天消息 / 收藏聊天图片」，多选转发计「转发选中的消息」（输入栏按钮自带），打开表情库计「打开表情管理」（表情库自带），点头像计「打开聊天角色名片」。按范围清理成功后计「清空群聊记录」，属性 `mode: range`，和原来的「清空聊天」区分。群聊加号里的「聊天装扮」计「打开群聊装扮」，跟「打开群设置面板」「打开发红包面板」一样，群聊加号的入口各有自己的事件。装扮面板里切到布局页不单独计，私聊切页也不计。
