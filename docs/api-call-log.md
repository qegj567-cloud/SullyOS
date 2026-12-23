# API 调用记录（`utils/apiCallLog.ts`）

虚构剧场的「归档前确认」使用现有事件盒请求生成可编辑的事件清单，调用用途记为「提取剧情归档草稿」，归属为「见面」与本剧参演角色。确认独立向量条目时再调用已配置的 Embedding，切换分支和修改剧情日期都在本机完成。

「设置 → API 调用记录」（`components/settings/ApiCallLogModal.tsx`）用于记录对话大模型的调用明细、Token 消耗、输入构成拆解与实际响应后端，供用户排查额度去向、模型降级与请求报错。

群聊小游戏的模型请求归属 `groupchat` 与实际参与的成员。文字回合和画手用「群聊小游戏」，看画猜词用「群聊小游戏猜图」。

Live2D 触摸校准的「AI 归纳分组」使用副 API，未配置时使用全局主 API。每次主动归纳最多发一个请求，记入「电话 → 识别 Live2D 触摸部位」，归属正在编辑的角色。先在本机合并重复名称，请求中的模型资料只有候选部件名、父级名和本次清单的序号。勾选、批量改部位和重开已保存的分组均在本机完成。

动作编辑器里的「AI 做动作」也使用副 API，未配置时使用主对话 API。新建和修改都记在正在编辑的角色名下，用途为「电话 → 制作 Live2D 动作」。请求包含本次描述和候选参数的 ID、显示名、范围及已知的自动控制信息。修改时附上上一版的精简时间轴，回答追问时附上相关要求与问题。模型文件、角色设定和私聊记录留在本机。若返回的动作格式或关键帧有误，应用最多再请求修正一次，每次实际调用单独记账。重播、还原和保存均在本机完成。

## 记录边界

### 纳入记录的调用

所有面向对话生成模型（`/chat/completions` 及其 Anthropic Messages 原生转换端点）的调用均写入同一张本地表（`api_call_log`，保留最近 5 天、最多 5000 条），分为两条通道：

1. **浏览器本地直连通道**：由 `context/OSContext.tsx` 的全局 `fetch` 拦截器统一捕获 `/chat/completions` 请求，记录耗时、HTTP 状态、流式或非流式响应中的 `usage`（含缓存读写明细）、服务商自报的 `model`，以及按 `messages` 拆算的输入构成。
2. **主动消息 2.0 云端通道（`route: 'cloud-*'`）**：请求在用户自建的 Cloudflare Worker 上发出，不经过浏览器 `fetch`：
   - `cloud-instant-chat`：即时对话每次模型请求（`utils/amsgInstantChat.ts` + `utils/amsgApiCallLog.ts`），包括聊天回复及查记忆、排程等工具后的续答
   - `cloud-emotion-eval`：随即时对话并发执行的副 API 情绪评估（`utils/amsgInstantChat.ts` + `worker/amsg/src/emotionEval.ts`）
   - `cloud-proactive`：云端定时主动消息，含面板排程、角色自排提醒、离开后消息、见面离开提醒、纯动作回执，以及模型已执行但判定不发送或因对话重叠避让而跳过的轮次（`utils/activeMsgRuntime.ts` + `utils/amsgFireSkipResultApply.ts`）
   - `cloud-plate-consolidate`：记忆宫殿云端后台门牌整理（`utils/memoryPalace/roomPlateCloud.ts` + `worker/amsg/src/plateFire.ts`）
   - `cloud-diagnostic`：主动消息诊断复现测试（`utils/activeMsgRuntime.ts` + `worker/amsg/src/reproduction.ts`）
   - `cloud-generation`：云端生成（本机拼好请求、Worker 代跑），日程 / 人格模拟 / 梦境 / 见面（对话与重掷回复）/ 记忆提取（日常自动触发的）/ 哔哔（刷新动态、刷新评论、评论接话）/ 查手机（刷新 App 数据）（`utils/cloudGen/submit.ts` + `utils/cloudGen/results.ts` + `worker/amsg/src/cloudGenFire.ts`）。用途和归属沿用入口本机请求的 `__sullyMeta`；没能开跑、撤回后在本机生成的那次标「已顶替」，本机那次另记一笔；已经在跑、被停止的也标「已顶替」，不算失败（停止或离开见面、新的一句顶掉上一次留下的见面、手动整理记忆时取消在飞的提取、在原处停止哔哔或查手机的生成、停用哔哔）

自定义 App 调模型（[`custom-apps.md`](./custom-apps.md)「调用模型」）由宿主在本机代发，走浏览器本地直连通道（`utils/customApps/hostData.ts`）。`appId` 固定为 `custom-app`，`appName` 是这个 App 的名字加后缀「（自定义 App）」；以角色身份生成时带 `charId` / `charName`。`purpose` 由宿主拼成「自定义 App · 用途名」，用途名是包里登记的 `label`：名字和用途名都来自第三方包，只作为本机列表里的展示文字，前缀让它不会被当成内置 App 的同名用途。

自定义 App 识图（[`custom-apps.md`](./custom-apps.md)「识图与语音合成」）走用户的独立识图 API，经 `describeImageWithVisionApi` 发出（`utils/customApps/hostData.ts` 的 `describeImage`），显式传 `meta`：`appId` / `appName` 同上，`purpose` 同样是「自定义 App · 用途名」，不带 `charId` / `charName`。识图的输出上限写死（`MIN_FIXED_OUTPUT_TOKENS`），达到上限没写出正文时由识图入口按写死的上限抛错，App 收到 `output_limit`。自定义 App 的语音合成不进这份记录，和下文「不纳入此面板的接口」里的语音合成同一口径。

自定义 App 写入确认上的「让 AI 判断」（[`custom-apps.md`](./custom-apps.md)「写入」）也走同一条通道（`utils/customApps/hostData.ts` 的 `judgeWrite`，请求由 `utils/customApps/writeJudge.ts` 拼）。这是宿主自己发的检查请求：用用户的全局对话 API，`appId` / `appName` 同上，`purpose` 固定为「自定义 App · 判断写入内容」，不带 `charId` / `charName`，不占这个 App 的调模型次数。

私聊表情通过独立识图 API 获取描述时记为「表情识图」，图库「一键起名」使用全局主 API，每次提交一组图片记一条「表情看图起名」调用。对话模型直接接收表情图片时仍是原来的聊天请求。

### 存储

- 一次调用一行，主键是调用 id。写一次调用只读写这一行：同 id 的后一笔在同一个读写事务里读出这一行、合并、写回。
- 每行带一份摘要 `usageDigest`（时间、已顶替、生成中、失败、总／入／出 Token、模型不符），上面建同名索引。超过 5 天的和超出 5000 条的部分（从最旧删）在每个写入事务末尾按这个索引删掉。
- 调用记录页的条数、Token 合计和模型不符只读索引键；列表每页 5 条，只读这一页的行。桌面「API 用量」按当天的时间范围读索引键现算，不另存按天汇总。
- 没有时间戳的一笔找不到同 id 的行时不落库：第一笔已经过期被删后，迟到的云端结算补丁就此作废。
- 升级到一行一条的存储时，之前的调用记录不保留。
- 同一张表里还有「下一次请求完整抓包」那一行（`one-shot-capture`），它不进索引，清空调用记录时留着。

### 不纳入此面板的接口

向量化与重排（`/embeddings`、`/rerank`）、语音合成与复刻（ElevenLabs / MiniMax / OpenAI TTS）、语音识别、Replicate 音乐合成及外部独立引擎（BrainAgent）使用各自的计费单位（字符数、秒数、生成次数或独立会话），不混入对话 Token 统计面板。固定文案提醒（`messageType: 'fixed'`）在云端直接投递预设文本、不调用大模型，同样不写入调用记录。

---

## 新增调用点的元数据规范（`ApiCallMeta`）

每次本地发起 `/chat/completions` 请求时，调用方都应显式传入 `ApiCallMeta`（`safeFetchJson` 第 5 个参数，或原生 `fetch` / `fetchLlm` 的 `__sullyMeta` 字段）：

```ts
{
  appId: 'study',
  appName: '自习室',
  charId: selectedChar.id,
  charName: selectedChar.name,
  purpose: '生成随堂测验',
}
```

- **`purpose` 使用简明中文短语**：直接展现在列表卡片的蓝色角标上，不使用英文内部代号或函数名；连通性检测按钮统一写 `'测试连接'`。
- **显式 `meta` 与前台环境上下文严格隔离**：`resolveApiCallMeta` 在收到显式 `meta` 时，只用内置 `appId -> appName` 映射与 `charNameRegistry`（`charId -> charName`）补全同源展示名，**绝不合并前台 `ambientMeta`**。这样后台记忆管线、群聊导演、无角色工具或子页面调用不会串入当前打开的私聊角色。只有调用点完全未传 `meta` 时，才退回请求发起时刻的前台快照。
- **共享辅助函数支持透传 `meta`**：识图（`describeImageWithVisionApi` / `materializeVisionDescriptions`）、情绪评估（`evaluateEmotionBackground`）、群聊 MCP 工具循环（`completeGroupChatWithMcp`）等共用入口均接受调用方传入归属元数据，按实际触发的 App（如消息、见面、3D 家园、协同工作、彼方）记账。
- **`initiatedBy`（可选）**：这次调用是哪个自定义 App 的哪个写入入口连带引出来的，形如 `{ appName, purposeLabel }`，面板上多一行「来源」，显示「App 名（自定义 App）· 入口名」；`appId` / `appName` / `purpose` 照旧写实际发请求的 App。目前只有对着单条哔哔动态的请求会带：即时接话（`utils/friendFeedReplies.ts`，「评论接话」）和刷新这条动态的评论（`utils/friendFeedRefresh.ts`，「刷新评论」），且这条动态是自定义 App 发的。名字取自写入记录，App 卸载后不带。

---

## 云端调用的记账模式与隐私边界

### 两阶段记账 vs 单阶段成单记账

| 模式 | 适用场景 | 写入函数 | 原因 |
|------|----------|----------|------|
| 两阶段（先挂起后结算） | 即时对话、云端情绪评估、云端门牌整理、云端生成 | `recordCloudApiCall` → `settleCloudApiCall`；新版即时对话用 `settleInstantModelCalls` | 任务提交时先显示「☁️ 云端生成中」。即时对话回程时，第一笔替换挂起记录，续答请求各自成单；其余场景原地结清 |
| 单阶段（回程一次落账） | 定时主动消息、模型执行后跳过的轮次、诊断复现测试 | `recordCompletedCloudApiCall` | 任务由云端 Cron 独立触发，触发时客户端可能离线；客户端上线收到推送或后台结果回执（`emitResult`）时直接写入已完成记录，使用 `taskUuid + occurrenceMs`（诊断测试用 `diagnosticRunId` 取出的运行编号）拼出确定性主键，避免离线补收与推送重放重复记账 |

### 即时对话按实际模型请求分别记账

`worker/amsg/src/index.ts` 每次 `onLLMOutput` 提取本次 API 返回的用量，放入 `metadata.amsgModelCalls`。客户端以 `cloud-<taskUuid>`、`cloud-<taskUuid>:call:2` 等确定性 ID，在同一个 IndexedDB 事务中替换挂起记录并写入续答记录，不额外保留整轮合计行。

- 第一次请求用途为「聊天回复」；查记忆或排程后再次请求模型，用途为「查记忆后回复」「主动消息排程后回复」。若一次续答接收了多个工具结果，用途合并，但仍只记一次模型请求。工具执行本身不伪造模型调用记录。
- 每条记录保留本次响应的输入、输出、总 Token、缓存读写和实际后端模型；没有返回的字段保持未知，不按字符或工具数量估算。只有第一笔有本地捕获的输入构成，不将这份输入构成复用给后续工具轮。
- 失败或空回复通过静默可靠结果 `resultKind:'instant-api-calls'` 补记已发生的请求。失败调用依据 SDK `llmCalls` 确认，不能把工具失败或推送失败算作新的模型请求，也不能拿上一次成功响应的 usage 填给失败请求。取消时尽力回传；若 SDK 已撤销任务租约并禁止写入结果箱，尚未回传的用量无法补齐，不绕过取消门禁。
- 推送与 outbox 重复补收幂等；迟到的挂起登记、旧版整轮用量或失败收尾不得覆盖已拆分请求的用量和成功状态。本地 API 归属信息仍可补齐。
- 旧 Worker 未提供 `amsgModelCalls` 时继续显示原有整轮记录，经过工具的记录明确提示更新 Worker；历史合计不能事后拆成各次真实用量。前端与 Worker 需一并更新。

定时主动消息保留原有整轮累加方式：每轮 `onLLMOutput` 累加输入与输出，`amsgUsageComplete` 表示是否收齐。缺报或旧 Worker 只报末轮时标记 `tokensPartial: true`，界面提示「用量不完整」。即时对话仍回传兼容的 `amsgUsage`，供尚未更新的前端使用。

### 凭据不随推送回传

用量回执只挑选数值用量、请求序号、完成时刻、状态、固定枚举用途和响应自报模型；**绝不携带 `apiKey`、原始 `baseUrl`、请求正文、工具参数或供应商私有字段**。本地已登记的 API 配置信息用于即时对话归属；定时主动消息等单阶段回程落账时，客户端读取当前角色的对话 API 配置（`resolveDialogueApi`）补齐渠道域名与模型名。

## 展示约定

入口位于「设置 → API 配置 → API 调用记录」页签。每页最多 5 条，汇总针对全部记录。列表随内容增高，超过 560px 时内部滚动，隐藏滚动条。记录较少时，分页和清空按钮紧跟列表。输入构成以独立对话框展示，沿用原统计事件，返回恢复触发焦点。后端自报显示已有 backendModel，缺失显示未返回；这是供应商自报，不是独立验证。

随行桌宠选择角色时，按选中的角色分别登记「生成桌宠语料包」「改写桌宠语料」「旅行来信」与「桌宠界面吐槽」，前台 App 不改变调用归属。扫描和改写复用私聊上下文，手写、试读、保存、日常互动不请求模型。归来写信和旅行册手动补写、重写共用「旅行来信」，按领队的可见私聊范围组装角色上下文。同一次生成两项也只记一次。借眼短评需要手动触发或预先明确授权，自动模式仅使用可见文字。

选择「自己」生成语料、改写语料或由自己带队写信时，沿用以上用途，显式登记「随行桌宠」并省略 `charId` 和 `charName`。不会借用前台私聊的角色，也不会记录桌宠内部编号。自己没有借眼请求，加入个人表情分组也不调用模型。

## 超时

`safeFetchJson` 的第 4 个参数是超时，等到响应头为止；非流式请求的响应头随正文一起到，等于管住整次请求。调用方自己开了流式（`stream: true`）的请求，响应头几乎立刻就到，读正文期间改按「多久没有新数据」计时：连续三分钟（或调用方给的更长时间）一个字节都没有才断开，还在出字的长回复不受影响。三分钟的下限留给思考时不发任何数据的模型。`__sullyTimeoutIncludesBody` 是另一种口径：从发起到读完正文的总时长，剧情归档用。没传超时的请求不限时。

超时抛出的错误 `name` 是 `TimeoutError`，与用户停止的 `AbortError` 分得开。

## 自动重试

服务商忙、还没接单时，对话请求会自动再发。判断只有一份：`utils/llmRetry.ts`，本机（`safeFetchJson`）和主动消息 Worker 共用。对所有对话模型请求生效，`safeFetchJson` 的 `maxRetries` 参数对它们无效，只管其他端点。

次数按请求算：**每次模型请求最多发 3 次**。一次操作可能包含多次模型请求（工具多轮、群聊每位成员一次、识图逐张、按天总结逐天、格式不对再要一次），调用记录里的条数会比 3 多。

| 失败 | 处理 |
|------|------|
| 429、503、529 | 隔 2～3.2 秒、再隔 5～8 秒各再发一次，连同第一次最多 3 次；时间随机错开，免得同时被限流的几个请求又一起重发 |
| 500、502，发出后 10 秒内返回 | 同上 |
| 500、502，拖过 10 秒才返回 | 直接报错 |
| 余额或额度用完（从正文认） | 直接报错 |
| 服务商要求等 10 秒以上（`Retry-After` 的秒数，或正文里的「retry in 37s」「retryDelay」） | 直接报错；不超过 10 秒的照它给的时间等 |
| 200 的流里夹带错误，一个字都没输出、且带明确状态码；200 的整包 JSON 里装着报错、没有正文、又写明 4xx / 5xx 状态码 | 按写明的状态码走上面的规则，报错也带这个状态码；没写状态码的整包照旧返回给调用方 |
| 密钥、模型、内容过长、504、断网、超时、切后台中断、已经输出过内容（思考也算）后断开 | 直接报错，由用户点重试 |

**为什么这样分。** 对话请求按次计费，能自动再发的只有「服务商明确没有开始生成」的失败。断网、超时、504、读到一半断开都说明不了上游有没有生成，再发可能扣两次费。500、502 两种情况都有：很快退回的多半没有开始，拖久了才报的可能已经计费，所以按时间分。

**两处取舍。** `Retry-After` 只认秒数，日期写法按没给处理，用默认的等待时间；浏览器跨域时常常读不到这个头，同样用默认时间。余额用完只认说得明确的写法（`insufficient_quota`、「余额不足」等），`exceeded your current quota` 不算，因为 Gemini 的每分钟限流也这么写。漏认只是多试两次；误认会让云端把定时消息当场判成永久失败，更糟。

**为什么曾经完全不重试。** 早期按「状态码是 5xx 或请求抛错就重发」处理，全局 fetch 拦截器和各调用点又各重发一遍，一次点击可能变成好几次付费生成，而调用记录里只看得到一条。之后改为对话请求一律不自动重发。现在的规则只放开没有开始生成的那几种，每次请求都进调用记录，重试也只在 `safeFetchJson` 一处发生。

**例外。**

- 设置里的测试连接：要看这一次的真实结果，忙也不再发（裸 `fetchLlm`，或 `__sullyAutoRetries: 0`）。
- 决策模型：不走 `safeFetchJson`，失败立即落回原规则，见 [`decision-model.md`](./decision-model.md)。
- 高质量视频通话的表演人格和动作编排（`apps/CallApp.tsx`）：台词已经写好、正等着说出来，失败立即改用本机动作。通话的回复本身照常重试。

**自己会改请求体再发的调用点**先改再发，不原样白等：把那几个状态码的次数设成 0（`__sullyAutoRetries` 可以传函数）。私聊的「Claude 中转不兼容 thinking 加 tools」就是这样：很快退回、没出过内容的 502 立即换兼容请求体（拖久了的、出过内容的可能已经计费，不换）。换请求体、去掉 tools 的那几发都算在首发的 3 次里（错误上的 `sends`、`notStarted`）；已经用满 3 次、又明确被 4xx 拒绝 tools 时，仍会去掉 tools 发最后一次。去掉 tools、改非流式这类降级只在 4xx 时触发。「模型回了内容但格式不能用，再要一次」的纠正请求照旧，但请求本身报错时不在外层再循环一遍。

**批量任务**有一项重试用尽、服务商仍然忙（`isStillBusy`，`utils/requestFailure.ts`）时停下，其余的记为未完成，走各自「只补没完成的」：批量总结、旧记忆迁移、从聊天提取、事件盒压缩、历史记忆整理到门牌、家园演绎。逐张识图同样停下，没识别的表情留到下一轮。否则每一项都要再白试几次。其他错误照旧只影响那一项。从聊天自动提取还多一条：有一批失败就整次作废，所以不管什么原因都不再跑后面的批次。

**等待期间。** 能停：点停止就不再发，也不算失败。界面在「生成中」那句后面加上「服务繁忙，正在重试（1/2）」，原来的进度（如「正在总结 2 / 6」）不被顶掉，再发出去就收起。撞上调用方自己的总时限（中止原因是 `TimeoutError`）时不再发，报服务商给的真实原因，不报超时：

- 用 `useGeneration` 的不用管，`GenerationStatus` 自动显示；自己写那行文字的用 `generationText(generation)`。
- 自己管等待界面的，发起时 `bindLlmRetryNotice(signal, key)`，显示处 `useLlmRetryNotice(key)`，key 带上角色或群的 id（`utils/llmRetryNotice.ts`）。私聊、群聊、见面、剧情见面、通话和 3D 家园聊天是这样接的。
- 请求用的 signal 不是发起处手里那个（几处合用一轮，如日程），用 `relayLlmRetryNotice` 转过去；和正文共用 signal 的后台请求（情绪评估）挂 `__sullyQuietRetry`，不显示。

**记录与日志。** 每次请求在调用记录里各一条。会自动再发的那次失败只静默记进日志，不亮「查看报错」，也不弹提示；最后一次才按原来的方式报。拦截器不自己判断要不要重试，而是等 `safeFetchJson` 随请求带去的结果（`__sullyRetryTicket`），两边不会说法不一。即时对话的云端调用记录包含中途失败的每一次；情绪评估、云端代跑、门牌整理和定时类消息在云端仍是一次任务一条，中途失败只在 Worker 日志里。

**自定义 App** 调模型和识图走同一条规则。一次调用里的自动重试只算一次，不多占次数上限，也不重复弹确认。

效果看 `原处生成` 事件的 `自动重试` 属性，见 [`analytics.md`](./analytics.md#原处生成)。回归测试在 `utils/llmRetry.test.ts`、`utils/llmAutoRetry.test.ts` 和 `utils/requestFailure.test.ts`。

## 达到输出上限且没有正文

带思考的模型会把思考也算进 `max_tokens`。上限小了，思考把额度用光，正文一个字没写，接口照样回 HTTP 200。这种回复在界面上要明说是输出上限太小，不能显示成「回复为空」，也不能当成角色选择不说话悄悄吞掉。

**怎么认**：`utils/outputLimit.ts` 统一判断。结束原因认 `length`、`max_tokens`、`max_output_tokens`（大小写不敏感），先读 `choices[0].finish_reason`，没有时读 `native_finish_reason`。「没有正文」和 `extractContent` 同一个口径：只有思考、没有正文也算空；带 `tool_calls` 的不算。新调用点用 `isOutputLimitReason` / `isEmptyCompletionAtOutputLimit`，不要自己比 `finish_reason === 'length'`。

**公共层**：`safeFetchJson` 和 `safeResponseJson` 拿到完整响应后，遇到「正文为空、没有 `tool_calls`、结束原因是上限」就抛带 `__sullyOutputLimit` 标记的错误（用 `isOutputLimitError` 判断）。`safeFetchJson` 的三条读法（整包 JSON、整包 SSE、真流式）都在同一处收口判断；错误上带结束原因，拿得到时也带请求体里的 `max_tokens`（只放在字段上，不写进文案：别处会按报错文字里的 400、429、5xx 判断重试或降级，用户填的数值可能撞上）。错误消息默认是 `outputLimitMessage` 的通用文案：调低或关闭思考，或调大「私聊最大生成 Token」，调过仍然出现就请用户反馈。正文有内容、只是话说到一半的不在这里处理，内容照常返回。

**声明上限写死**：上限写死在代码里、用户在设置里调不了的请求，`safeFetchJson` 在请求参数上挂 `__sullyFixedOutputLimit: true`，`safeResponseJson` 传第三个参数 `{ fixedOutputLimit: true }`。公共层抛错时改用短版文案 `outputLimitMessageFixed`（说明这项功能的上限是固定的，建议调低思考并反馈，带上这次的数值），错误上带 `fixedLimit: true`；不声明的报通用文案，用户照着去调那项设置却没用。自己认上限、自己抛错的调用点用 `createOutputLimitError({ maxTokens, fixed: true })`，效果相同。上限是「用户设了就跟随用户、没设才用写死的默认值」的（如使用帮助答疑），按这次实际用的是哪一种来声明。会被打进 Worker bundle 的文件（`worker/amsg/worker.bundle.js` 文件头的源文件清单）不在这里改，它们在 Worker 里另有说明。

**短提示**：提示条（toast）只停三秒左右，放不下整段说明。`outputLimitShortMessage()` 是一句话的版本（原因加去处，与推送横幅同一句），`outputLimitShortMessage(true)` 是上限写死时的版本，不提调不到的设置。`OSContext` 的 `addToast` 统一用 `shortenOutputLimitText` 过一遍，文字里出现整段说明（通用版或短版）就换成对应的短提示，所以「X 失败：${e.message}」这类提示条不用逐个改；需要不带前缀的，调用点直接用 `outputLimitShortMessage(e.fixedLimit)`。完整说明靠调用点把原错误 `console.error` 出去，进「查看报错」的自检。

**私聊里的那条系统消息**：私聊没写出正文时会同时弹出报错自检（完整说明），聊天里只落一句短的 `outputLimitChatNote()`：「[没有生成回复：输出上限（max_tokens）太小。怎么调见顶部「查看报错」]」，同一段话不出现两遍。没有报错弹窗可用的入口照旧落「[回复处理失败: …]」，其它错误也照旧。

**写死的上限不低于 4000**：代码里写死的输出上限不低于 `MIN_FIXED_OUTPUT_TOKENS`（4000），各调用点引用这个常量。上限只管「最多能写多少」，调大不会让不思考的模型多写，只是给思考留出余地；回答多长继续靠各自的提示词约束。用户在设置里填的上限不受这条约束，填多少就是多少。接口本身对这个参数有更小的限制、或请求里已经关掉思考的专用接口（如豆包视频理解）可以例外，例外登记在 `utils/outputLimit.test.ts` 的源码守卫里，守卫扫源码中写死的数，低于常量又没登记的会挂。

**声明空正文可接受**：空正文是正常结果的调用点，`safeFetchJson` 在请求参数上挂 `__sullyAllowEmptyOutput: true`，`safeResponseJson` 传第三个参数 `{ allowEmptyAtOutputLimit: true }`，公共层就照旧返回。目前用在这几类地方：

- 自己认上限、提示更贴切的：剧情见面（指向剧情自己的「最大输出」）、事件盒总结、梦境和人格模拟（本机和云端代跑报同一句）、用户印象、记忆提取、外部记忆清洗、事件压缩、本轮重新生成、哔哔、布告板路人、SAR 推演、识图（上限写死，用短版文案）。
- 空正文有后续处理、报错反而打断流程的：私聊工具循环里后面跟着空回补救的续写轮（补救那一跳不放行，补救后还空就报上限）、MCP 续写和收尾轮（前面的开场白就是这次的输出）、回连轮（空着时有兜底）、彼方自由活动（报错会算进调度熔断）、单日记忆归档（报错会丢掉已经总结好的那些天，见下面「记忆归档」）、自由活动的单步互动。
- 没有地方能显示原因的：离开后消息、见面离开提醒的本机生成。这两类是用户不在时自己冒出来的消息，没写出来就当这次没发、下次再试；往聊天里插一条失败说明，用户回来看到的是一条没头没尾的报错。回复写出来但被截断的照常标在气泡下（见下一节）。

**记忆归档**：消息 App 的单日记忆归档、神经链接的单日强制归档和批量总结、交换日记的归档总结，上限都写死。按天循环的两处一天失败不连累别的天：撞上限的那天（没写出正文，或写了半句被截断）不存，算作失败，结束时的提示在原来那句后面接上 `outputLimitShortMessage(true)`。半句摘要不存，是因为存成记忆之后不会再补，比没存更糟；没存的那天下次归档会再总结。单日强制归档和交换日记归档被截断时直接报 `outputLimitIncompleteMessage(true)`，原来那条记忆保持不动。

**调用记录**：`recordApiCall` 从响应里认出这类请求（整包 JSON 读 `response`，流式读原文），记成失败并带 `outputLimit: true`；列表上显示「失败」和一行「达到输出上限（max_tokens），未生成正文」，每日失败次数也算它。`safeFetchJson` 和全局 fetch 拦截器各记一笔、按 id 合并，两笔从同一份响应得出同样结论；合并后 `ok` 若被另一笔写回 `true`，界面和每日统计以 `outputLimit` 为准。

**云端生成**：主动消息 2.0 的 Worker 走同一套判断（`utils/outputLimit.ts` 是纯函数文件，打进 Worker bundle）。

- 定时主动消息、离开后消息、见面离开提醒、即时对话：生成完没有能发的正文时 reason 记 `empty-generation`，最后一轮的结束原因是上限就另带 `outputLimit: true`（`last_skip`、即时对话的 `chat_fail` 和失败推送的 metadata）。reason 不另起新值，旧客户端照旧显示原来那句。新客户端把面板那句（`describeLastSkip`）换成 `outputLimitMessage`；即时对话聊天里那条说明（`describeInstantChatFailure`）用短提示去掉开头的「模型未生成回复：」，落成「[即时对话未完成：输出上限（max_tokens）太小，可以调低思考或调大「私聊最大生成 Token」。可以重新发一次。]」；失败推送的横幅由 Worker 写，用短句 `outputLimitPushMessage`。模型选择不说（`declined`）、正常结束的空回复不带这个字段，文案不变。给角色看的「当时没写出要说的话」回执不变：那句进提示词，原因是用户这边的设置。
- 新旧版本两两搭配都能用：旧 Worker 不带字段，新客户端照旧显示原来那句；旧客户端忽略字段，只有失败推送的横幅是新 Worker 写的那句。上线顺序照总纲，Worker 先于前端（用户的 Worker 跟着 master 自动更新，bundle 版本 `2026-12-16` 起带这些字段）。
- 云端代跑（日程、人格模拟、梦境、见面、记忆提取、哔哔、查手机）把结束原因原样带回，本机按同一个函数判断，两条路报同一句。
- 情绪评估（`utils/emotionEvalCore.ts`，本机路径另有 `useChatAI` 那份）：上限写死 8000，达到上限且没有正文时不拿 `reasoning_content` 兜底（那是一段没写完的思考），按失败报短版 `outputLimitMessageFixed`。其余情况的兜底照旧。

**查看报错的自检**：消息里带「输出上限（max_tokens）太小」或「用完输出额度」的，自检归成「输出上限太小」，建议调低、关闭思考或调大这项功能用的最大输出（多数是「私聊最大生成 Token」），调过仍然出现请反馈；短版文案（按「此功能的上限是固定的」认出）只建议调低思考并反馈。通用的「回复被截断」也指向调上限，不再只说重新生成。

## 达到输出上限、回复被截断

正文写了一部分、话说到一半就达到 `max_tokens` 的回复不算失败：内容照常显示、照常保存，只在界面上标一句「达到输出上限（max_tokens），回复被截断」（`outputLimitTruncatedNote`，各处共用这一句；含「回复被截断」，查看报错的自检据此归类）。能点开的地方再配一句去处提示 `outputLimitTruncatedHint`（调大「私聊最大生成 Token」或调低、关闭思考），上限写死在功能里的地方不配。

**怎么认**：`isTruncatedCompletionAtOutputLimit(data)`：结束原因是上限、有正文、没有 `tool_calls`。只有思考被截断、正文完整的，结束原因不是上限，不算。

**消息标记**：消息 `metadata.outputLimitTruncated: true` 表示「这一轮最后那次模型输出被截断，这条是这一轮落库的最后一条正文气泡」。只描述事实，不改变流程，「重新生成」「接着说」照常可用；它不是正文，复制、发给模型的上下文、记忆提取、语音与字幕、导出的聊天文本都只读 `content`，带不进去。云端生成的消息用同一个字段、同一个含义。

- 私聊：`useChatAI` 给后处理传 `markOutputLimitTruncation: true`。后处理看最后展示的那一轮来自哪次输出（首轮，或最后一轮回连），被截断就在那一轮最后一条正文气泡上记标记；中间的工具轮、回连请求失败后收尾的不标。
- 调用方手上没有原始响应时传 `outputLimitTruncated: true`（已知这段正文来自一次被截断的输出），后处理同样标在这一轮最后一条正文上；这一轮有回连换掉了输出就改看回连那次。
- 离开后消息、见面离开提醒的本机生成：按段多次调用后处理，截断点只在最后一段，所以只在最后一段传上面两个开关；前几段不传。
- 云端生成的消息（即时对话、定时主动消息、离开后消息、见面离开提醒）：Worker 判最后一轮的结束原因，撞上限就在末条推送的 metadata 上挂 `amsgOutputLimitTruncated`（带 `tool_calls` 的轮不挂），客户端只在末条推送上认它，落库时传 `outputLimitTruncated`，标在这条推送落库的最后一条正文气泡上。这个键不随推送 metadata 摊到每条气泡。旧 Worker 不挂，旧客户端不认，两种情况都是照常显示、不标。
- 「接着说」之后原消息上的标记保留：续写写出的是新气泡，原来那条的文字仍是截断的；按「最后说话的是角色」去找原消息，会和刚送达的主动消息混在一起，删错的代价比多留一行小字大。
- 群聊：导演模式一次请求生成多位的发言，标在整轮最后一条正文上；轮流模式每位成员各自一次请求，标在被截断那位的最后一条上。群聊发言的上限跟随对话 API 的「私聊最大生成 Token」（见 [角色默认对话 API](./character-api.md)），小字配去处提示。
- 见面、通话、同行：这几处的台词不在私聊气泡里显示，用各自现有的提示通道（见面和通话弹提示、同行写在提示条上）说同一句话，内容照常用、照常朗读。

**要求返回 JSON 的任务**：会把报错给用户看的，确认是被截断（`isTruncatedCompletionAtOutputLimit(data)`）导致解析失败时，整句换成 `outputLimitIncompleteMessage()`：「达到输出上限（max_tokens），回复被截断，内容不完整。」加去处，不说「请重试」（原样重试没用）；不是截断导致的，原报错一字不变。目前是群聊导演模式的「AI 输出格式无法解析，请重试」和群话题盒的「总结格式无法解析」（话题盒的上限写死，用 `(true)` 版）。只进日志的，报错后面接 `describeOutputLimit(data)`：结束原因是上限就补「（达到输出上限（max_tokens），回复被截断）」，否则是空串。接了记忆宫殿的人格审视、群记忆提取、记忆迁移，以及云端门牌整理（Worker 日志）。记忆提取、事件压缩、外部记忆清洗在解析之前就先认了上限、给了专门的报错；记忆消化解析失败时按「没有变化」静默收场，本机门牌整理的报错处拿不到响应，这几处没接。

**调用记录**：被截断但有正文的请求仍记成功，带 `outputTruncated: true`，列表上多一行「达到输出上限（max_tokens），回复被截断」。整包和流式两条读法都认，两笔记录合并时结论一致。
