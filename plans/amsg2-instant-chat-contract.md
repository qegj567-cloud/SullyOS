# instant chat 实施契约（给施工 agent）

目标与红线见 [主动消息 2.0 总纲](../docs/amsg2-overview.md)。

设计动机与取舍见 [`amsg2-instant-chat.md`](./amsg2-instant-chat.md)，本文件是拍板后的实现契约：
端点形状、数据格式、必须先验证的上游行为、分工边界。施工前先通读两份。

## 总体架构（定案）

前台恢复：`pageForeground.ts` 合并 visibilitychange／pageshow／focus／resume 信号；每种可见恢复都进入原 `handlePageBecameVisible` 的本地冲刷、云端补收与待收点名，不再只对 focus/pageshow 查本地 inbox。保留原网络节流和消息 ID 去重，不新增轮询。已经挂载的 Chat 同时重读当前角色的本地消息及待收指示灯，历史搜索窗口保留当前位置，不必退出聊天 App 再进入。测试覆盖无 visibilitychange 的恢复、重复事件、后台不触发和真实聊天组件漏事件后的补显示；移动端系统事件差异仍需真机观察。

- 业务实现放在本仓库的 `worker/amsg/src/`（包装层）、`utils/` 和前端。
  2026-10-19 审计修复依赖上游通用能力：任务输入、任务查询、工具执行白名单、不可变附件和条件写结果。
  `package.json` 里锁定的 `@rei-standard/amsg-client` 与 `@rei-standard/amsg-server` 精确版本已包含这些能力，
  不需要本地补丁；不要手改安装目录，升级包时须重跑真实 SDK 集成测试。
- 防双跑复用上游 `claimTask` 的 `lease_until` 条件更新；每分钟 cron 是兜底捡漏者。
- 任务行型：`message_type = 'instant'` + `messageSubtype: 'instant-chat'`
  + `metadata: { amsgMode: 'instant', amsgInstantChat: true, charId }`。
  instant 任务落库即回 202，生成在起跳器里跑，走的是跟定时任务同一条 fire 管线
  （hooks + LLM、租约、重试、收件箱）；push 载荷的 `messageType` 取自
  `metadata.amsgMode`（见 V4），客户端收到的是 `messageType: 'instant'`。`messageSubtype` 上游只当自由文本标签原样透传，
  客户端拿它做面板对账的过滤判据：即时对话的行不补进任务清单（连同
  `status = 'failed'` 的行一起排除），否则用户正等着的这一轮会显示成待触发的
  排程任务、还可能被「取消全部」顺手掐掉。
- **durability 原则**：202 之前任务行必须已落 D1。上游落库后叫醒的起跳器（`InstantTickDO`）
  alarm 负责快，cron 负责稳。alarm 没跑成或中途被回收 → lease 过期 → cron 重跑，消息不丢。
  生成不挂在 `ctx.waitUntil` 上（它只有 30 秒，从响应发出或客户端断开时算起）。

## 新端点 `POST /instant-chat`（包装层路由）

- 路由位置：`worker/amsg/src/index.ts` 的 default export，和 `/config-check`、
  `/debug` 同级（后缀匹配、OPTIONS 204、CORS 头同现有约定，注意 `index.ts:1361`
  和上游 chunk `:3297` 的 CORS 允许头两处同步问题）。
- 鉴权：与上游一致——设了 `AMSG_SERVER_TOKEN` 就要求 `X-Client-Token` 常时比较；
  `X-User-Id` 必须 UUID v4。内部转发的子请求带全套头，上游会再验一次（上游是权威）。
- Body（明文 JSON 外壳，内含两个客户端预加密的信封）：

  ```jsonc
  {
    "statePayload": "<加密信封：即 PUT /client-state 的完整 body>",
    "taskPayload": "<加密信封：即 POST /schedule-message 的完整 body>",
    "credPayload": "<可选，加密信封：即 PUT /llm-credentials 的完整 body>"
  }
  ```

  credPayload 装的是这一轮任务引用的凭据行（`char:<id>/instant`，评估时再加
  `char:<id>/emotion`）。任务走 credRefs 时客户端**每一轮都带**，不看本地指纹底账：
  底账只代表这一个入口传过什么，云端那行可能已被别的入口（iOS 上 Safari 与主屏 App
  各存各的）或别的 Worker 改过。任务走内联凭据时不带。

  taskPayload（信封内）固定是 `messageType: 'instant'`，不带 `immediate`（上游拒收两者同时出现）
  也不带 `firstSendTime`（amsg-server 4.0.0-next.3 起：落库即到期，回 202 并在 `data.dispatch`
  里报起跳器叫没叫醒）；顶替上一条时带 `supersedesUuid`（上游在建新任务的同一事务里取消
  旧的，原子）。外壳不再有明文 supersedesUuid。

- 处理步骤（严格顺序，任一步失败即返回明确错误，不落新任务）：
  1. 包装层用租户密钥解开 state/task 信封（压缩过的自动解压，解压后超过上游的请求体上限回
     `413 REQUEST_BODY_TOO_LARGE`；内部转发重新加密时不压），校验本角色 `fire_pack.chat`，将原来的压缩值
     写成独立输入：命名空间 `amsg:instant-input`、服务器生成的 UUID key，值为
     `{v:1,charId,packedFirePack}`。任务只绑定
     `taskInput:{firePackRef:{namespace,key},firePackUpdatedAt}`，不重复塞完整上下文。
     同时从这次共享状态写入中移除原来的 `fire_pack`，两份信封重新加密后才内部转发。
     旧客户端的信封也经过这个转换，因此失败的新请求不会覆盖旧任务要回复的那句话。
  2. 内部转发 `PUT /client-state`。HTTP 失败、`success:false`、本轮输入出现在
     `data.rejected` 或 `data.skippedEntries` 中，均不能继续建任务。其他共享状态仍按自身版本判定。
  3. 带了 credPayload 时，转发 `PUT /llm-credentials`，失败回
     `INSTANT_CHAT_CREDENTIALS_FAILED`。凭据仍在执行时按 credRefs 现取，不冻结在输入里。
  4. 转发 `POST /schedule-message`。上游落库后叫醒起跳器（实例名即任务 uuid，一条任务
     一个实例，alarm 里点名跑这一条），结果写在 `data.dispatch`；顶替旧任务由上游事务完成。
     成功拿到 uuid 才返回 `202 {status:'accepted',uuid}`，凭据成功覆盖时再带
     `credentialsSynced:true`。之前落下但没有任务引用的输入由 TTL 清理。
  5. 看 `dispatch`：`not_configured`（这台 Worker 没有 `INSTANT_TICK` 绑定）回
     `503 INSTANT_CHAT_WORKER_OUTDATED`，带上已落库的 uuid；`kick_failed` 只记一行日志，
     照回 202，由每分钟 cron 兜底。

  独立输入在这一轮结束（送达、跳过、取消，或失败且不再重试）后由 `onFireSettled` 立刻删除；
  命名空间上配的 7 天 TTL 只兜删除失败或这一轮一直没结束的情况。独立输入按角色归属参与云端清理。
  大值继续走 client_state 的 5 MiB 分块能力，
  不受任务行约 996 KB 明文容量限制。`chat.messages` 里的图片按内容哈希外置成令牌，
  状态信封带 `chatBlobKeys` 时包装层最先查缺、缺图回 `409 CHAT_BLOBS_MISSING`；
  只带内容哈希的状态条目接着核对，见[上行去重](#上行去重)。图片的体积上限与补传流程见 [`docs/amsg2-chat-blobs.md`](../docs/amsg2-chat-blobs.md)。
  Worker 使用 `readState(namespace,{key})` 定点读取，不能扫描同命名空间下的全部历史输入。
- `export default` 的 `fetch` 收第三个参数 `ctx`，只给 `/self-update/check` 在 `waitUntil`
  里跑几秒的检查用；`/instant-chat` 不用它，`scheduled` 只收 `(event, env)`。
- 能力判断只在 `/config-check` 一处做（开发期规矩：门槛只留一处，不做逐调用 capability 预检）。
  它回 `instantTick`（运行时有没有 `INSTANT_TICK` 起跳器绑定）、`instantBackground`（这份代码
  把 instant 任务放到后台投递；没有它的旧 bundle 会在请求里当场跑完）和 `workerVersion`（这份
  bundle 的版本，与前端 `utils/amsgBundleVersion.ts` 的 `AMSG_BUNDLE_VERSION` 比较）。连接时探一次
  存进全局配置，发消息时读存量：`instantTick` 和 `instantBackground` 都在，这台 Worker 才跑得动
  即时对话（后台任务同样要 `instantBackground`），bundle 版本决定
  要不要提示更新、以及需要新协议的轮次能不能上云。`instantChat: true` 只说明代码里有这条路由，
  不作门槛：自更新由旧代码执行，代码和版本号新了，绑定可能还没接上。

## 必须先验证的上游行为（读 chunk-RRWCPPOY.mjs，结论写进报告）

| # | 验证什么 | 影响 |
|---|---------|------|
| V1 | `MIN_SCHEDULE_LEAD_MS`（chunk `:805`）是否约束 `/schedule-message` 的 `next_send_at`，即「立刻执行」的行能不能建 | 若约束 → 改为包装层直插 D1（需查 `createTask` 对 `encrypted_payload` 的实际存储格式，转发方案作废） |
| V2 | `message_type='auto'` 的行被 tick 捡起后 hooks（`onBeforeFire`/`runAgenticFire`）是否照常运行（`taskNeedsLlm` chunk `:819`） | 若不走 → 换行型或换触发方式 |
| V3 | `upstream.scheduled(event, env)` 合成 event 需要哪些字段 | waitUntil 里怎么造 event |
| V4 | `buildScheduledPush`（`agentic.ts:381`）的 `messageType` 是否直接取 `metadata.amsgMode`，能否透出 `'instant'` | 客户端按 messageType 分轨 |
| V5 | 前端 `encryptPayload`（`utils/activeMsgClient.ts:890`）产出的信封是否与 SDK 内部一致、可被上游解开 | 不行 → 退化为两请求方案：SDK `putClientState` 先行 + `/instant-chat` 只带 taskPayload（可接受，报告里注明） |
| V6 | fire 链总超时（默认 5 轮/240s，chunk `:1070-1196`）能否经 `buildWorkerConfig` 配置，能否对 instant 任务单独调大 | 目标 ≥600s（cron 墙钟 15 分钟内）；只能全局调就全局调到 600s，并把 lease 变长（totalTimeoutMs + 2min）的影响写进报告 |

## fire_pack v7：`chat` 字段

- `AmsgFirePack`（`utils/amsgFirePack.ts`）增可选字段：

  ```ts
  chat?: {
    // 这一轮的 fullMessages（结构与本地生成走 /chat/completions 那份一致）。
    // chat.messages 不含前端时效段（时钟/节日/天气/热搜/MCP 说明），这些由 worker
    // 在 fire 时刻的时效块独家供给。
    // content 允许结构化片段数组（图片消息的 text + image_url），worker 只搬运不解释；
    // 超出 client_state 单条预算时从最旧的消息开始把 image_url 降回文字段，
    // 最新一条用户消息的图片永不降级，仍超预算则整轮明确报错。
    messages: { role: string; content: string | Array<{ type: string; [key: string]: unknown }> }[];
    builtAt: number;
    // 本地「实时状态」段在 messages 里的下标。worker 时效块插在它前面，
    // 缺省或越界（< 1 / > messages.length）时追加到末尾。
    timelyInsertAt?: number;
  }
  ```

- `FIRE_PACK_VERSION` 6 → 7。开发期规矩：**不做旧格式兼容**，v6 包 parse 直接拒
  （现有定时任务的 fire_pack 会在下一轮 dirty-sync 时以 v7 重传，无需迁移代码）。
- `onBeforeFire`（`index.ts:791`）新增 instant 分支：`metadata.amsgInstantChat`
  为真时——
  - 用 `pack.chat.messages` 组请求消息（不走 `renderFirePack` 模板渲染），
    在 `timelyInsertAt` 处（缺省为末尾）插入 system 块注入时效内容：当前时间（沿用角色时区约定）、
    实时世界块（`buildRealtimeWorldBlock`）。
  - **跳过**：presence gate、expire guard（`shouldExpireFire`）、
    task-instruction 检查——这些是「主动消息到点还该不该发」的语义，对
    「用户刚发消息等回复」不适用。
  - **照常**：工具循环、表情包、后台 MCP、self_log、任务列表块（角色平时聊天
    也能排未来消息，这个能力对话里同样要有）。
  - `pack.chat` 缺失而 metadata 标了 instant → 按失败处理（防止拿主动消息模板
    错答聊天）。

### 上行去重

即时对话的一包里有三处会重复带同样的内容。Worker 的 bundle 达到 `INSTANT_DEDUPE_MIN_BUNDLE`（`utils/activeMsgClient.ts`，读 `/config-check` 记下的版本）时用下面的写法，不够或没探到就整条走老路，别处不再判。

| 重复的内容 | 上行写法 | 谁还原 |
|---|---|---|
| `fire_pack.template` 里和 `chat.messages` 逐字相同的行 | 不带 `template`，改带 `templateParts`：每一段是原文，或 `[第几条消息, 起点, 长度]`。下标和位置按最终上传的那份 `chat.messages`（图片已换成令牌）算，只引用 content 是字符串的消息。编码在 `utils/amsgTemplateParts.ts`，编完当场拼回核对，不逐字相等就发原文 | `parseFirePack` 一处拼回，下游拿到的总是完整 `template`；引用越界或形状不对按坏包打回。救援导出和导入另走同一个 `expandFirePackTemplate` |
| 任务 metadata 里的情绪评估提示词，和 `fire_pack.emotionEval.prompt` 逐字相同时 | `amsgEmotionEval: { prompt: '', promptInFirePack: true }` | `onBeforeFire` 从这一轮绑定的包里取。附加了任务文本、占位包、凭据走内联时照旧自带 |
| `tool_pack` / `tool_config`（4 KB 起），云端已有同样内容时 | 条目不带 `value`，只带 `valueSha256` | 包装层先单独转发一次 `PUT /client-state` 核对 |

没有 `chat` 段的包（定时同步、排程）不拆模板。fire 时发布到共享 `fire_pack` 的、自排子任务绑定的，都是完整 `template`。

哈希对不上时包装层回 `409 STATE_VALUES_REQUIRED`，`details.valueRequired` 逐条点名，这一轮不写输入、不写凭据、不建任务；客户端把点名的换成完整内容重发一次，再缺就报失败。核对排在查图（`CHAT_BLOBS_MISSING`）之后：查图除了给图片续期什么都不写，先查图才能保证缺图补传的那几十秒里云端状态没有动过。两种 409 可能在同一轮先后出现，各自愈一次。核对命中的条目由上游推进时间戳，从后面那次完整状态写入里摘掉。

刚更新完 Worker、表里还没补上 `client_state.value_hash` 列时，哈希对不上，会回 409 再补发一次。列由每跳 cron 的 `ensureSchemaOnce` 补；关掉后台任务、没有 cron 的用户，由回 409 的那一步补。补上列、再完整写一次之后就能命中。

### 模板的可选字段

下面这些都是可选字段，不改 `FIRE_PACK_VERSION`，旧包缺省时 worker 照旧行为走。除 `userBioLength` 外只给定时类
（定时主动消息、离开后消息、见面离开提醒）用。

| 字段 | 内容 | worker 怎么用 | 缺省时 |
|---|---|---|---|
| `awayAnchor` | 离开计时起点是哪种在场互动：`{ source, lastDateAt }`（`source` 为 `date` / `call` / `call-end-popup`，线上发言为 null；`lastDateAt` 是最后一条真实记录为见面正文时的时刻） | 离开后消息到点用 `buildAwayFireInstruction` 现算「本次任务」，和本地同一份说法（见 [`away-message.md`](../docs/away-message.md)） | 用任务 metadata 里排程时写好的通用指令 |
| `emotionEval` | `{ prompt }`，情绪评估提示词模板 | 定时类与主生成并行评估；即时对话的任务标了 `promptInFirePack` 时也从这里取。副 API 走任务的 `credRefs.emotion`；等结论再推送 | 这一轮不评估 |
| `noticeIds` | 模板里带进去的「上次排的没发出去」回执的 id | 发出后记账，随最后一条推送带回 `amsgNoticeIds` | 不记账、不销账 |
| `worldbookRolls` | 模板里按概率触发、打包时没抽签的世界书条目及其概率（模板里用 `{{AMSG_WB_IF:…}}` 标记包着） | 每次到点用 `renderWorldbookRolls` 现抽，和本地私聊每轮都抽一致 | 模板里没有标记，按打包时的结果 |
| `userBioLength` | 「互动对象」段里 bio 的字符数（没填时按「无」算） | 插用户所在地节日时跳过 bio，插到和本地同一个位置；即时对话也用 | 插在段标题下面 |

**情绪评估**：角色开了情绪评估、且这台 Worker 支持凭据存表（capabilities 含 `llm-credentials`）时，打包才带
`emotionEval`，老 Worker 上取不到副 API 凭据。到点取不到副 API 凭据时安静跳过，只留日志，推送上不挂任何评估
标记，客户端不弹失败。主生成结束后等评估的时长取 60 秒和「这次 fire 剩余预算减 10 秒」里小的那个，等满就不带
结论照发并留日志。改角色的情绪开关或情绪 API 时，客户端刷新还会响的任务凭据：开着评估时补上 `credRefs.emotion` 并更新那一行凭据；关掉时引用留着，打包不再带 `emotionEval`，到点就不评估。

**回执**：模板里的回执块和每条回执各自包着编号标记。worker 发出后把这些 id 记进按角色的一行 `sent_notices`
（`AMSG_SENT_NOTICES_KEY`，最多留 100 条），之后到点渲染时把发过的那条去掉，一组都发过时连标题一起去掉。
这样客户端一直不上线时，同一条回执也不会每次到点都重提。客户端收到带 `amsgNoticeIds` 的定时消息落地时，把这些
回执标成已告知，重新打包后就不再带；本地版离开后消息、见面离开提醒发出去后同样销账，口径与本地私聊回复成功后
销账相同。

**到点标记的版本门槛**：`worldbookRolls` 和回执的编号标记只在这台 Worker 的 bundle 版本 ≥ `2026-11-23`、且这次
打包是要上云的时候才出（`buildFirePack` 的 `forCloud`）。版本读的是 `/config-check` 体检时记下的那份，只认记给当前
Worker 地址的；换了地址、还没体检的按不支持处理，模板里不放标记，概率条目照旧在打包时抽签。

### 输入隔离与定时上下文

新即时任务只使用自己的输入引用；引用缺失、损坏或角色不匹配时明确失败，不能偷偷改用共享
`fire_pack.chat`。没有绑定输入的历史任务仍兼容共享 chat；共享快照损坏时，有效的绑定输入仍可执行。

即时 fire 开始后，可以把绑定包里的定时模板发布到共享 `fire_pack`，但保留既有 legacy chat，
并沿用输入原本的 `firePackUpdatedAt` 做条件写。较旧任务后执行，不能盖回较新的模板，也不能靠
旧包重新打开最新 `limits` 已关闭的权限。定时任务优先读共享快照；首次离线自排的子任务另绑
一份去掉 chat 的压缩输入引用。已有共享快照时不再读取这份兜底，输入 TTL 不限制长期循环任务寿命。

### 定时提示词与聊天设置

`buildFirePack` 按最新可见聊天范围运行 `injectMemoryPalace`，同时取得召回正文、房间门牌与
智能语境分析，不沿用角色对象上的旧缓存。即时对话可以通过 `palaceRecall` 提供本轮的两段正文、
Trace 和输入指纹；同输入同配置时直接复用，否则重新构建。Trace 和指纹只在本地请求内使用，
不进角色存储或云端包。门牌与本地语境分析不要求配置 Embedding API。

智能语境开关同时控制普通消息、即时对话和主动消息；两种主动消息模板构建方式都使用
`renderSmartContextGuidance`。主动消息分析最近一轮可见用户发言、保留其后的角色回复，
不推进谈话参与状态；模板说明这份分析属于最近对话，不能把旧发言当成用户现在又说了一遍。
详细边界见 [`memory-system-overview.md`](../docs/memory-system-overview.md#主动消息的智能语境)。

双语、HTML 和内心独白提示词由 `chatOutputStylePrompt` 供聊天和定时模板共用。
`thinkingChainEnabled` 明确标记模板已经包含内心独白协议；旧包缺省时不回传原始推理。

### 上行压缩完整性与前端纯 JS 兜底

`packStateValue`（状态值内层 gzip）与 `maybeGzipRequestBody`（超 16 KB 请求体外层 gzip）共用
`utils/amsgFirePack.ts` 的 `compressGzipBytes`：

- 流写入直接走 `TransformStream.writable` 并传入独立切片，避免移动端读取临时 `Blob.stream()` 报错，
  也防止流实现转移底层缓冲影响后续核对。
- 原生 `CompressionStream('gzip')` 返回后同步核对 RFC 1952 魔数及末尾 8 字节（CRC32 与原始字节长度
  `ISIZE`）。部分移动端内核在压缩较大缓冲或切后台时不会抛异常，直接返回缺尾部的半截流；纯算术头尾核对
  微秒级完成，且不调用同一内核的 `DecompressionStream`。
- 原生构造器缺失、抛错或头尾核对不通过时，当前页面对该构造器熔断，改调前端在 `utils/activeMsgClient.ts`
  注册的按需 `fflate`（独立懒加载分包 `vendor-fflate`，正常浏览器零额外下载；返回共享大缓冲子视图时裁成
  精确 `ArrayBuffer`）。`utils/amsgFirePack.ts` 本体保持零外部依赖，避免把前端兜底库打进 Worker bundle。
- 极端情况下（首次触发兜底时设备离线，懒加载分包拉取失败）返回 `null`，两条路径均退回未压缩明文，不阻断
  状态同步与即时对话发送。

## push metadata 扩展字段

即时对话往返用到的 metadata 键，一并记在这（发侧走加密信封，回程随 push 明文 metadata）：

- 发侧（任务 metadata，走加密信封）：`amsgEmotionEval`（评估模板，或 `promptInFirePack` 标记，外加内联时的副 API 凭据；worker
  在 `onBeforeFire` 捕获后就地删除，喂给 push 构建前再剥一层——凭据绝不进任何 push/outbox）。
- 回程（push metadata）：`amsgEmotionUpdate` / `amsgEmotionDone` / `amsgEmotionError`
  （评估结果 / 熄灯信号 / 脱敏后的失败原因；定时类带了 `fire_pack.emotionEval` 时也回这几个键）、
  `amsgNoticeIds`（定时类模板里带过的回执 id，只挂末条 push，见上文「模板的可选字段」）、`amsgReasoning`（思考链，只挂第一条 push、
  即时对话或开启内心独白的定时轮）、`amsgToolTrace`（`[{name,count}]`，只数真跑过的调用、只挂末条 push、
  只在即时对话轮）、`amsgUsage`（`{promptTokens, completionTokens}`，只挂末条 push，即时对话和定时类都带）。
- `amsgOutputLimitTruncated: true`：这一轮最后那次模型输出达到了输出上限（话说到一半被截断，或前几轮说完、
  收尾那轮只来得及思考），只挂末条 push，即时对话和定时类都带，带 `tool_calls` 的最后一轮不挂。客户端只在
  最后一条 push 上认它，经后处理的 `outputLimitTruncated` 标在这条 push 落库的最后一条正文气泡上
  （`metadata.outputLimitTruncated`，与本地私聊同一个字段），这个键本身不随 push metadata 摊到每条气泡。
  旧客户端不认，气泡照常显示、不标。
- `amsgUsage` 是这一轮所有模型调用累加的用量。即时对话轮跑了多轮工具、且每一轮都报了用量时，
  另挂 `amsgUsageComplete`；定时类轮同时挂 `amsgProactiveKind`（`away` / `dateLeave` / `self` /
  `scheduled`，区分离开后消息、见面离开提醒、角色自排和其余定时消息），有某一轮没报用量时挂
  `amsgTokensPartial`。这三个键都只在拿到用量时才挂。
- `amsgUsage` 的去处：客户端把它补进「设置 → API 调用记录」里那笔云端调用。即时对话发出时先落
  一笔 pending，收到末条推送时回填 Token；跑过工具又没有 `amsgUsageComplete` 时标「用量不完整」。
  定时类在消息落地时记一笔，用途按 `amsgProactiveKind` 分，带 `amsgTokensPartial` 时同样标「用量不完整」。
- 超限旁路：新 Worker 用 `ctx.storeAttachment` 写入 `amsg:attachments`，metadata 携带
  `amsgEmotionAttachment`、`amsgReasoningAttachment`、`xhsSessionAttachment` 等对象引用。
  引用含 `version:1`、随机 key、`taskUuid`、`occurrenceMs`、`expiresAt`，写入时绑定角色 owner。
  客户端用 `getAttachment` 定点读取并校验绑定；读取成功也不删除，重试和另一台设备仍能取到，
  最长 30 天后回收。旧 `*Ref` 字符串仍可读；缺少 SDK 附件能力时，旧键增加
  `@<occurrenceMs>`，避免同一个重复任务的下一次触发覆盖上一次。

### SAR 临时模块（信封）

角色或用户身上有 SAR 临时模块时，模型回复是一个 `<SAR_MODULE_OUTPUT>` 信封：
`<CHAR_TRUE>` 是真意，`<CHAR_SURFACE>` 是角色台词被模块扭曲后的外显，`<USER_SURFACE>`
是用户本轮输入的外显。信封的解析和逐泡对齐用的是前后端共用的
`utils/vrWorld/sarEnvelopeCore.ts`，worker 侧的拆分与对齐在 `worker/amsg/src/sarEnvelope.ts`。

- 发侧 `amsgSar`（任务 metadata，形状 `AmsgSarModuleSnapshot`，`v: 1`）：请求发出那一刻冻结
  的模块快照。只在角色或用户身上有模块（active 或 afterglow）时存在。形状不对（不是对象 /
  `v` 不是 1）时 worker 当它不存在。
- 回程 `amsgSar`：发侧那份原样挂回，**只挂末条 push**，其余各条都不带。只要发侧带了合法快照
  就挂回，不看模型守没守信封、也不看是不是只剩余韵的轮次——客户端靠它写模块事件、推进回合。
- 回程 `amsgSarSurface`（形状 `SARModuleSurfaceMeta`，`surface` 只放这一条对应的那段外显）：
  角色模块 active、模型给了 CHAR_SURFACE 时，按 push 分段逐段对齐，对上的那条挂，对不上的不挂。
  挂了的那条 `notification.body` 用这段外显的横幅文本（界面默认显示外显，锁屏也一样）；
  `message` 仍是真意，落库为 content。
  横幅截到 100 个字符（超出时末尾是「…」）；metadata 里的外显不截。普通回合的横幅不受影响。
- 回程 `amsgSarUserSurface`：用户模块 active、模型给了 USER_SURFACE 时挂在末条 push，
  值是 USER_SURFACE 原文，worker 不做任何解析。

一条 push 装不下时，优先写不可变附件；旧 SDK 仍可走字符串旁路键：

| 字段 | 新附件字段 | 旧引用字段 | 旧 client_state 键 |
|---|---|---|---|
| `amsgSar` | `amsgSarAttachment` | `amsgSarRef` | `sar_snapshot:<clientTaskId>@<occurrenceMs>` |
| `amsgSarUserSurface` | `amsgSarUserSurfaceAttachment` | `amsgSarUserSurfaceRef` | `sar_user_surface:<clientTaskId>@<occurrenceMs>` |
| `amsgSarSurface` | `amsgSarSurfaceAttachment` | `amsgSarSurfaceRef` | `sar_surface:<clientTaskId>@<occurrenceMs>:<段序号>` |

段序号是这条 push 在本轮里的下标（0 起），同一轮几条 push 各存各的。挪的顺序：思考链 →
情绪评估 → `amsgSar` → `amsgSarUserSurface` → 本条 `amsgSarSurface` → XHS 会话数据，
每挪一样就重新量一次，装得下就停。

fire 时的处理规则：

- 需要信封（有模块 active）时，worker 在 finish、分段之前拆信封。分段、
  directives、self_log 只认 CHAR_TRUE（情绪评估与主生成并行、读的是请求消息，不读这一轮的
  回复）；CHAR_SURFACE / USER_SURFACE 不参与标签识别，里面写的标签（工具、排程、副作用）
  一律不执行。
- 逐轮拆：工具循环跑了几轮，就把每一轮的输出（补上没写完的闭合标签后）分别交给
  `parseSARModuleReply`，每一轮自己决定降级：
  - 这一轮守了信封 → 真意取它的 CHAR_TRUE，外显取它的 CHAR_SURFACE，只对齐这一轮的真意段；
  - 这一轮没守（拆不出非空的 CHAR_TRUE）→ 这一轮原文照发、不带外显，只剥掉散落的信封标签；
  - 各轮真意按顺序拼接；USER_SURFACE 取最后一个给了它的那一轮。
  没写外层 `<SAR_MODULE_OUTPUT>`、或 CHAR_SURFACE 写在 CHAR_TRUE 前面，都照样认。
- 只剩余韵（afterglow，不要求信封）时不拆，原文照旧分段。
- 对齐口径与客户端落库一致：只有台词占外显槽位。表情段（`[[SEND_EMOJI:…]]`）、`[html]` 段
  不占；纯括号动作段按共用的 `consumeSARChatSurfaceChunk` 处理；内置翻译 `<翻译>` 块、
  `<语音>` + `<字幕>` 块各占一格。外显那一侧先剔掉 `[[...]]` 指令和 `[html]` 块再分段。

## outbox（push 丢失的拉取兜底）

- 服务端 `message_outbox` 表（按用户存，不分角色也不分消息类型）。每条 push 发出去
  **之前**先落一行，客户端落库之后 `POST /outbox/ack` 销账，所以「哪些还没收下」是
  查得出来的事实，不用拿本地聊天记录去猜。行的保留期跟着 Web Push TTL 上限（四周）走。
- 写入点在库层的 push 发送路径上，定时主动消息和即时对话的产物都记。
- 客户端拉账本分几类时机，别混：
  - **上线补收**（`catchUpMissedPushes`）：冷启动、回到前台各一次，带 60s 节流，
    **不看有没有在等回复**。定时主动消息由云端到点自己发，客户端不产生任何「我在等它」
    的本地状态——只在等回复时才拉的话，这类消息的推送丢了就永远没人去捞。
  - **等回复时的点名**（`runInstantChatStatusCheck`）：每 60s 一跳，下结论前必拉一次
    最新的，不受节流管（拿旧账本去判「回复取不回」会误杀还在路上的回复）。
    冷启动和回到前台时它跟上线补收同时出发，上线补收那一趟只要是本次点名开始之后才发出的，
    点名就等它落库，不另拉一遍；点名开始之前就在路上的不合用。查到任务行已失败或已经没了之后，
    判「取不回」用的那一趟总是另发：账本先于删行落账，行没了之后才发的请求一定看得到那条回复。
  - **末段落库后的补扫**（`sweepSettledInstantRound`）：末段先到、中段丢在路上时把缺段捡回来。
    聊天记录里按 taskUuid 找齐了 1 到 `totalMessages` 段，就改走带 60s 节流的上线补收：这一轮
    没有要找的，但一直停在前台的人没有别的自动时机去捞推送丢了的消息；Worker 不报段数、某段没留下气泡
    （只有动作）、近史读不出来，都照常拉。拉取排在这一批销账之后，免得把刚落库的正文再下载一遍。
- 首次、自动和手动补收使用同一条落库流程；服务端仍保留的正文不按48小时时限丢弃，
  也不根据旧的 localStorage 接管标记整批 ACK。
- 补收前按角色扫描完整私聊历史，只收集本批 `messageId` 的匹配结果（包括已归档消息，
  不限最近200条，也不把整段历史载入内存）。已落库的只补 ACK；未收到的先存入 inbox，
  再经原有冲刷管线落库后 ACK。本地历史核对失败或 inbox 写入失败时保留云端记录。
- `result` 仍由对应处理器决定是否过期，成功处理后才 ACK；其原始 `createdAt` 必须传递。
  旧 `staleDropped` 返回字段保留为0，普通正文不会再因为年龄而被应用主动放弃。

### 已发送消息与生成前收件

- 定时消息发不发只在 Worker 定。到点时有一轮回复正在生成就等它结束：云端生成的即时回复和定时任务同在一个串行分组（`serialize_group = charId`），回复结束前定时任务认领不到；页面本地生成的那种靠在场记录 `chat_presence`（15 秒续一次、45 秒过期），记录新鲜时 `onBeforeFire` 返回 `{ defer }`，下一跳 cron 再来。等完之后角色看着最新对话自己决定说不说。
- 进入客户端 inbox 的消息一律接收，通知中的正文正常进入聊天；去重、分段保序、停止回复 UUID 守卫与失败重试照常生效。
- 没发的那次由 Worker 用 `ctx.emitResult` 回一条 `fire-skipped` 结果（`notification: { show: false }`，只落服务端收件箱），带任务 uuid、名义触发时刻和原因。客户端收到后记进回执台账，排程现状块下一轮告诉角色。客户端不对着聊天记录推断哪次没发。
- 即时回复的正文记在云端 self_log 里（带 `reply` 标记，最长 `SELF_LOG_REPLY_TEXT_MAX`）。紧跟着到点的定时消息在【这之后你回了对方】一段读到它，客户端还没把聊天记录传上来也接得上话。
- 用户发送的文字照常立即显示。`useChatAI` 在读取本轮历史前调用 `prepareInboxBeforeChat(charId)`：通过原有串行管线只认领当前角色的本地 inbox。有生成停在这一步等的期间，整条串行链跳过打字动画（包括别的角色正在慢放的消息），等的人走了就恢复。当前角色没有可收的消息、也没有消息正在处理时直接返回，不认领、不排队、不留 trace——收件箱里别的角色的消息不算。正等重试或等前段的消息留给各自的定时器，这一步不重跑它们。
- 结果：`completed`（已到本机的都落库了）、`pending`（还有消息留在 inbox：多段没到齐被扣住，或处理失败等重试）、`timeout`（等满 30 秒）、`stalled`（同一趟收件已让上一次生成等到超时、至今没跑完，这次不等）。`pending` / `timeout` 提示「消息接收较慢」，`stalled` 不重复提示；三种都用当时已落库的历史继续生成，原收件处理继续。同一角色同时只跑一趟。
- 等待超过 300ms 显示「正在接收刚到的消息…」。停止回复可立即退出等待。
- 这一步不拉云端 outbox，也不等待 1/5/30 秒的完整失败重试周期。附带数据取回、落库等实际处理仍可能需要等待；30 秒是本轮生成的等待上限，不是取消消息的期限。
- 收进来的消息落在用户刚发的那句之后，历史会以角色发言结尾。末尾那几条全是定时主动消息时，请求末尾补的提示是「回应用户刚说的话」（`hasUnansweredUserTurn`），区别于没按发送就让角色继续时的续说提示。

## 失败路径

- 服务商还没接单的失败（429、503、529，以及 10 秒内返回的 500、502）在同一次触发里短重试，
  隔 2～3.2 秒、5～8 秒，最多再发 2 次；规则和本机共用 `utils/llmRetry.ts`，见总纲「失败后的重试」。
  等待期间停止回复或到了总超时就不再发。短重试之后仍失败、或不属于这几种的失败，本轮直接结束，
  **不进分钟级重试**：Worker 通过 `amsg-server 2.6.0-next.31+` 的正式配置 `maxGenerationRetries(task)` 对 instant 返回 `0`，
  其他任务返回 `undefined` 沿用默认值。上游在 `onBeforeFire` 前解析策略，因此
  读取上下文失败也会直接结束本轮。`amsgFireSettled` 只在上游报告 `willRetry: false`
  且内容未入箱时写失败原因、发 error push，状态轮询负责兜底，不再修改错误对象。
  该行为由真实 `amsg-server.runTask` 集成测试约束，升级依赖时必须继续验证。
  整批已入 outbox 的推送失败仍可补推原文，不重新生成；定时消息的重试策略不变。
  此规则针对有明确失败结局的 fire；执行环境中断、没有机会收尾时，租约恢复仍保留。

- 客户端「正在输入」的主判定是**云端任务状态**：还欠着回复时每 60s 查一次
  `GET /message?id=<uuid>`，`pending` 就继续等，行已失败 / 行没了才收尾；
  查询本身失败不立刻下结论，等下一跳。下结论前先拉一次 outbox。
  **只在前台查**：页面不可见时既不查也不排下一跳，回前台立刻点一次名把周期接上。
  **失联判死线**：联网状态（`navigator.onLine !== false`）下同一轮连续 5 次查询
  失败 → worker 多半已不在（被删 / 密钥换了），明确收尾并提示去设置页重新连接
  验证；离线时的失败不计数。「不按时长宣判」只对云端还答得上话的等待成立。
- 重新生成的一轮，待收记录多带 `replacesMessageIds`（要换下来的旧消息）。末段落库、销账之后才删旧回复，
  排在补传 `fire_pack` 之前。停止或判定失败时撤掉这一轮已到的分段，旧回复留着。被新一轮顶替时由新一轮接手换下。
  判定失败之后回复才送达的，照常追加，不再替换。
  末段已写进聊天记录、还没销账时应用被关掉的，两处补收尾：末段重复送达时不重写正文、只补做收尾；
  判定失败前先核对聊天记录，末段已在的按成功收尾，不删回复、不写失败说明（所有即时对话都适用，不限重新生成）。规则见 [`docs/chat-message-visibility.md`](../docs/chat-message-visibility.md#重新生成期间的旧回复)。
- worker 留痕 `chat_fail`（char namespace 的 client_state，认 uuid）：fire 收尾
  失败、过期跳过（reason `stale`）、以及没有可交付正文或动作的 skip-push（如
  `empty-generation`）时写。只有动作的成功结果不写失败留痕。客户端 completed 与 gone 两个分支都点名读回翻成人话，别把
  「没生成出来」说成「回复没能取回」。`empty-generation` 是因为最后一轮达到输出上限时，`chat_fail` 和失败推送的
  metadata 另带 `outputLimit: true`：聊天里那条说明换成 `outputLimitMessage`，推送横幅换成短句
  `outputLimitPushMessage`（横幅文字由 Worker 写，旧客户端也看得到）。旧客户端不认这个字段，照旧说「没有生成内容」。
- worker 侧若现有 hook（如 `onFireSettled`）拿得到失败结局且拿得到 push 发送
  能力 → 尽力补发一条 `messageKind: 'error'`（SW 已有该分轨）。拿不到就算了，
  别为此改上游。
- POST `/instant-chat` 任何一步 await 失败 → 客户端收到明确错误 → 界面报
  发送失败可重试。**绝不静默转回本地生成**。用户自己没开 2.0 时直接走本地；云端跑不了
  这一轮时转本地，界面标明「本机生成」并留 trace。认哪几种情况见[总纲「回退本地」](../docs/amsg2-overview.md#回退本地)。

## 只有动作的回复

转账、戳一戳、日记或小红书操作等没有正文时，Worker 仍通过 `ctx.emitResult` 提交
`resultKind:'assistant-actions'` 的可靠结果，携带 directives、必要的 XHS 会话和排程变更，
`notification.show:false`，不发送空白聊天横幅。写结果失败就报错，不把动作当成已经完成。

客户端 `amsgActionResult` 将结果转入本地收件箱，立即调用同一套后处理并确认落库，之后才 ACK。
只含 result 的 outbox 批次也必须触发这一步；它不会增加普通正文的 `written` 计数。
重复结果按持久化 messageId、独立 IDB 完成回执与收件箱处理记录去重；同一个结果的并发请求
共用一次处理。完成回执在 ACK 之前落盘，无聊天产物的动作也有去重依据。外部动作已经执行、
本地回执尚未写成功时仍存在重试窗口，这套回执不等于外部服务的 exactly-once 保证。成功的纯动作轮不写
`last_skip` 或 `chat_fail`，收尾账目按已交付结果处理。

## API 调用记录

即时对话以实际模型请求为单位记账。Worker 在末段推送或 `assistant-actions` 的 metadata 中
携带 `amsgModelCalls`（类型与校验见 `utils/amsgApiCallRecords.ts`），每条包含序号、完成时刻、
续答原因枚举、成功状态、服务商返回的用量与实际模型。第一条用途为聊天回复，后续条目按前一轮
工具标记为查记忆后回复、主动消息排程后回复等；同次请求中的多个工具不会拆成虚构的模型调用。

没有可交付结果时，`onFireSettled` 将已发生的请求通过 `instant-api-calls` 静默结果写入可靠
outbox；SDK `llmCalls` 可确认尚未收到响应的失败请求。缺少 usage 保持未知，不复制前一轮用量。
客户端用 taskUuid + 调用序号幂等落库，第一条替换 pending，后续各列一条。只有第一条保留本地
输入构成；回执不含请求正文、工具参数、API Key 或渠道地址。保留 `amsgUsage` 兼容旧前端；
新前端收到旧 Worker 的整轮用量时不能伪造拆分，提示更新。详细规范见 `docs/api-call-log.md`。

## 已拍板的行为语义

- 连发两条：第二条 POST 用 `supersedesUuid` 顶掉未认领的上一条（合并成一起回）。
  上一条已认领（正在生成）→ 让它跑完，新任务靠 `serialize_group`（= charId）
  排队，接受小概率两条相近回复。
- push 成功后、行删除前 isolate 死掉 → cron 重跑 → 重复回复。窗口极小，
  与现有定时任务同类，接受。
- 群聊不动（收件箱按 charId 路由，群聊没有 charId）。
- presence / dirty-sync 机制**保留不退役**（开关关闭的用户仍走本地路径需要它们，
  打脏后微任务内立即上传，同一轮的连环打脏合并成一次）；instant 分支天然绕开：
  不起 presence 心跳，POST 即上传所以不 markDirty。

## 分工与边界

**Agent 1（worker 侧）只准动**：`worker/amsg/src/index.ts`、
`worker/amsg/src/` 下新文件（如 `instantChat.ts`）、`utils/amsgFirePack.ts`
（v7 类型与 parse）、对应 `*.test.ts`。

**Agent 2（前端侧）只准动**：`hooks/useChatAI.ts`、`apps/Chat.tsx`（最小接线）、
`utils/activeMsgClient.ts`、`utils/activeMsgRuntime.ts`、`types.ts`
（`ActiveMsg2GlobalConfig` 加字段）、
`components/settings/ActiveMsgGlobalSettingsModal.tsx`、`worker/sw-keep-alive.ts`
（仅 when-hidden 调查结论落地）、对应测试。接缝在 `useChatAI.ts:1076`
现有 instant-push 分支旁，同样排除 mcd/luckin/mcp 本地工具循环场景。

**共同纪律**：
- 禁跑任何改状态的 git 命令；禁碰边界外文件。
- `pnpm vitest run` 全绿；`pnpm build:workers` 通过（叶子模块不得引入浏览器依赖，
  worker 侧新 import 一律过一遍这条）。
- 新行为配回归守卫测试（旧行为下会挂、修好后过）。
- 测试 fixture 里的用户名用「小明」，不写真实姓名。
- UTF-8；注释密度与风格跟随周边代码。

## 停止契约（2026-10-01）

- `/instant-chat` 加密任务体允许传 `uuid`，由客户端在发请求之前生成。202 仍以服务端回传 UUID 为准。
- 使用既有 `DELETE /cancel-message?id=<uuid>`。客户端立即停止接收；云端通过 1 秒租约心跳感知取消，实际耗时还受网络影响。早于建行的 DELETE 不能阻止未来建行，因此 POST 收尾仍需再取消一次。
- `onBeforeFire` / `onLLMOutput` / `executeToolCalls` 的 `ctx.signal` 和 `ctx.throwIfCancelled()` 来自上游。LLM、可取消工具请求共享取消信号；工具 catch 必须先检查取消，禁止误吞。
- `onFireSettled` 的 `cancelled` 是独立结束原因，不触发 instant 失败消息或生成重试。已完成的副作用不回滚。
- `amsg:char:<charId>` 新增独立键 `chat_stop:<uuid>`，值为裸 JSON `{ "text": "已显示的正文" }`，空串表示没有正文上屏。客户端停止记录与回执持久化；下一次状态上传会带上回执。Worker 开始 instant 前遇到对应键直接 skip，读取 self_log 时用回执替换/移除对应 `taskUuid` 条目。
- 聊天气泡 `metadata.activeMsg2.taskUuid` 记录轮次归属，用于停止后的落库清理。停止不新增消息类型，不生成“已停止”气泡。
- 收件箱遇到已停止的 UUID：丢弃并 ACK，禁止原稿降级、重试与副作用重放。若迟到末段带用量，可补记 API 用量，但不会恢复正文或把停止改成成功。
