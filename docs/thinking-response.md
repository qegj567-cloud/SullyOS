# 心象与聊天正文的分离

`utils/assistantThinking.ts` 是前台 API、聊天后处理、通知清洗及主动消息 Worker 共用的纯解析器。判断依据是接口字段或明确的内联标签，不根据模型别名、语言或分析语气猜测。

## 支持的响应

- OpenAI 兼容的 `choices[].message` / SSE `choices[].delta`：`reasoning_content`、`reasoning`、`thinking`。空占位字段不能遮住后面的有效字段；同时出现的别名视为镜像，避免重复。
- `reasoning_details` 中的 `reasoning.text.text` 和 `reasoning.summary.summary`。可见别名优先，别名为空时才读 details；不显示加密数据、签名或 redacted thinking。
- `content` 数组中 `thought: true`，以及 `thinking` / `thought` / `reasoning` 类型块。只有正文进入气泡、通知和正文预览。这里仅兼容被渠道放进 Chat Completions 的内容块，未新增 Gemini 原生 generateContent / Interactions 传输接口。
- 正文内明确的 `<think>` / `<thinking>` / `<thought>` 块，允许标签属性和闭合空格。全部完整块及末尾未闭合块均提取；未闭合部分不进入正文。

非流式响应统一成字符串正文及 `reasoning_content`，保留独立的 `anthropic_content`、`anthropic_thinking` 和 `reasoning_details` 字段；Anthropic 原生工具续答仍使用原转换器保存的签名块。SSE 可见摘要按增量拼接，不把加密签名解释为文字。

### 在哪一层去掉

公共请求层（`safeResponseJson`、`safeFetchJson`，以及云端代跑结果拼回响应时）用 `normalizeAssistantCompletion` 把正文**开头**的 `<think>` 块挪到 `message.inline_thinking`，读正文的地方不用各自处理。

- 只认开头：这一层不知道正文是散文、JSON 还是代码，正文中间的 `<think>` 可能就是用户要的内容（例如让模型写提示词）。直接把正文给用户看的调用点用 `extractContent`，它会去掉全部思考块。
- 单独放一个字段，不并进 `reasoning_content`：工具轮会把 `reasoning_content` 原样发回给模型；电话和协同工作在正文为空时会把它当作放错字段的回答，正文里明确标成思考的内容不能走这条兼容。
- 心象用 `readAssistantThinking` 读，三处来源（独立字段、`inline_thinking`、正文里剩下的块）合在一起。

讲义、网页、小说这类长文可能本来就在介绍这些标签，用 `extractContent` 会把没闭合的 `<think>` 之后全部截掉，改用 `readAssistantMessage(message).content`：开头的思考已由公共层去掉，其余原样保留。

其他新增调用点取正文用 `extractContent`，需要对字符串处理时用 `splitInlineThinking`，不另写正则。自己发请求的地方用 `safeResponseJson` 读响应。电话、协同工作和情绪评估之外，不拿 `reasoning_content` 补空正文。情绪评估（`utils/emotionApply.ts`、`utils/emotionEvalCore.ts`）的结果是内部用的 JSON，不直接给用户看，有的中转会把整段输出放进思考字段；回复里已经有明确标出的思考时，不用该字段补；漏写闭合标签、JSON 整段落在 `<think>` 里的，仍交给评估结果的解析器尝试。`utils/thinkingStripUnified.test.ts` 扫描源码，拦下另写的剥思考正则和同一行里拿 `reasoning_content` 补正文的写法，换一种写法拦不住。

`extractContent` 不再用思考代替空正文。Worker 也不使用 SDK 的思考回退值覆盖明确为空的回答。云端心象仍只回传最终回复轮，且只挂第一条推送，长内容沿用旁路存储。

## 用户侧边界

想调模型思考多少，用 API 高级选项里的推理强度，见 [`reasoning-effort.md`](./reasoning-effort.md)。关闭心象控制新卡片的显示及相关请求提示，不保证关闭模型推理、减少用量或让回复完全不变。Gemini 官方说明有些模型不能关闭推理，返回的可见内容可能只是摘要；摘要短或缺失不等于客户端漏捕获。

如果渠道把分析文字作为没有标记的普通正文返回，客户端无法可靠判断哪些应隐藏。截图只能证明显示异常，不能据此判定「假思考」、模型故障或渠道修改提示词。排查时核对同一轮响应字段和流式状态，不要求用户清空历史，也不收集 Key 或私人聊天内容。

这套解析由前端和 `worker/amsg` 共用。改动后要同时重打 Worker bundle 并更新 `utils/amsgBundleVersion.ts` 的版本号，云端路径在用户的 Worker 更新后生效。

## 手动翻译与设置

- 长按心象或点击卡片上的「···」打开操作菜单，可选择复制全文、翻译成中文或心象设置。不会在打开卡片、收到回复或翻页时自动请求翻译；正在流式生成的临时卡片只支持复制与设置。
- 「心象设置」先显示开关，然后是翻译 API 和角色的心象提示词，长说明移至最后。说明首次打开时展开，之后默认折叠；已读状态由 `os_thinking_help_seen_v1` 本机保存，跨用户空间共用并参与镜像恢复。
- 提示词默认跟随当前用户空间的共用设置，初始模式为「追加」。旧角色已写的提示词自动保留为「仅当前角色」。首次切到「仅当前角色」时复制共用设置供编辑；之后切回共用仍保留专属草稿。「替换默认提示词」只使用自定义内容，空白时省略整个心象提示词块。两种模式都沿用「显示心象」开关及相同的响应解析。个人文字和完整备份保留共用设置及角色覆盖，分享角色卡时移除模式和自定义提示词。
- 翻译配置是全局 `APIConfig.thinkingTranslationApi`，用公共的 `ApiSlotEditor` 编辑：可以引用预设、复制主 API 参数后单独改，或手填，自动保存的规则见 [`api-slots.md`](./api-slots.md)。留空时整套跟随当前角色实际使用的对话 API（角色没有独立 API 时即全局主对话 API），翻译消耗该 API 的额度；两边都没有可用配置时才打开心象设置引导填写。
- 翻译通过既有 `safeFetchJson` / Anthropic 转换出口发送，仅包含这一条已显示的思考文字及翻译要求，不附角色人设、记忆、聊天上下文或工具。显式记录角色及用途「心象翻译」，断网、超时不自动重发，不切换模型。
- 原文仍保留在 `metadata.thinkingChain`；译文与对应原文存在 `metadata.thinkingChainTranslation`。原文未变时复用已保存译文，支持「译文／原文／中英对照」三选一及复制当前显示文本；切换不调用 API，不改聊天正文或下一轮模型上下文。翻译期间修改／删除原消息时拒绝写入旧结果，写入使用事务并保留并发新增的其他 metadata。
- 新翻译在本机按段落和句子编号，一次请求返回每个编号的中文，校验完整且不重复后保存为 `segments`。对照展示原文在上、中文在下；原文始终取自本机，不让模型重写。旧译文或纯文本响应保留整篇原文／译文对照，不猜测句子对应关系，也不为了切换显示重新请求。
- 同一条心象的同时点击合并为一次请求；本机保存失败时保留最近 32 条已完成结果，重试保存不重复调用。翻译 API 与译文随个人文字／完整备份保留，不进入角色卡或美化分享。

验证：`utils/thinkingTranslation.test.ts` 检查专用凭据、单条输入、重复调用、编号对应、旧数据兼容、过期原文、并发 metadata、失败重试与真实备份恢复；`utils/chatRequestPayload.test.ts` 对实际本机／云端请求组装及主动消息历史验证：加入原文、译文和对照 metadata 前后，聊天上下文一致。`scripts/test-thinking-translation.mjs` 检查长按、复制、预设、首次说明、三种显示切换、对照复制、刷新及窄屏安全区。网络使用测试响应，没有调用用户的模型或测试真实计费。该脚本和夹具按使用 `ApiSlotEditor` 之前的翻译 API 面板编写，预设与保存步骤需先改写才能运行。

## 协议验证

- [Gemini OpenAI 兼容接口](https://aistudio.google.com/docs/openai)：thinking 参数及 include_thoughts。
- [Gemini thinking](https://aistudio.google.com/docs/thinking)：可见摘要与不可读签名的区别。
- [OpenRouter reasoning](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens)：结构化摘要与流式增量。

回归覆盖普通 JSON、带回调和不带回调的 SSE、镜像去重、空白增量、结构化 thought 块、闭合后仍有未闭合块、关闭显示、普通英文保留、云端推送及空正文。均为协议样本和模拟请求，未使用用户渠道 Key 实测。

## 群聊

群聊轮询模式按同一套规则分流（`readRoundRobinReply`），心象挂在该成员本轮第一条群气泡上，空正文不拿思考补齐。导演模式不读模型的原始推理，心象来自 JSON 的 `psyche` 字段。详见 [`group-chat.md`](./group-chat.md#心象)。

## 对话校准重新生成

校准候选的思考字段按当前心象开关决定是否保存；关闭（含旧角色缺省）时即使模型返回 reasoning_content 也只保留正文。采用新版时在同一写入事务内再次读取角色开关，防止预览后关闭心象仍写入候选心象。开关本身不被校准修改，格式校对保留原记录已有心象，不追溯删除旧卡片。回归：`utils/chatTurnRevision.test.ts`。
