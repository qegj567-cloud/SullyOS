# 通用 MCP 客户端（用户自配的远程工具服务器）

> 改 MCP 接入路径、排查「工具连不上 / 角色不调工具」前必读。
> 这份文档讲的是**通用** MCP 客户端；小红书/麦当劳/瑞幸那三个写死的客户端不归这里管
> （它们分别在 `utils/xhsMcpClient.ts` / `mcdMcpClient.ts` / `luckinMcpClient.ts`）。

> 面向用户（和用户的 AI 助手）的自包含接入教程在 [`docs/mcp-user-guide.md`](./mcp-user-guide.md)，
> 设置里 MCP 页签的「MCP 是什么？」弹窗一键跳转/复制的就是它——改接入行为时记得同步更新。

## 用户视角

设置 →「扩展连接」→「MCP」页签 →「管理服务器」：

1. 「添加服务器」→ 填「服务器名称」和「Streamable HTTP 端点」（如 `https://mcp.example.com/mcp`）
2. 服务器要鉴权就填 Bearer Token，或按服务商说明添加自定义请求头（如 `XBY-APIKEY`）
3. 点「测试并读取工具」→ 客户端走 MCP 握手 + `tools/list`，工具清单持久化到本机
4. 打开开关 → 私聊、群聊或当前角色的协同工作里就能调这些工具
5. 「适用聊天」默认「全部聊天」（通用，所有私聊和群聊）；可把服务器绑定给指定角色或群聊
   （典型场景：游戏 MCP 只交给主持群，其他聊天看不到这批工具）

用户空间共用服务器连接与工具配置，各自保存「适用聊天」。新增的服务器只给新增它的用户用，其他用户（包括默认用户）先是「暂不分配」；恢复备份带来的新服务器，对包里没有的用户也一样。新空间不会自动获得工具，需选择角色/群聊，或明确点「全部聊天」（当前用户的所有私聊和群聊）。取消最后一个绑定、选择「暂不分配」均表示无人可用，不回退通用。内部使用保留的未分配标识（`utils/userSpaces.ts` 的 `MCP_UNASSIGNED_CHATS`）兼容原有空数组=通用协议，勾选与取消统一经 `withMcpChat`；没写 `charIds` 的服务器在写它的那个空间里按通用保存。

「原生 tools 工具调用」默认开启。若你明确知道当前模型或中转不支持 OpenAI
function calling（例如携带 `tools` 就报 401），关闭它后首轮会直接走文字兼容模式，
不再先发送一次 `tools` 探测请求；即使保持开启，遇到常见 4xx 仍会自动降级一次。

### 连不上？三种网络路径

浏览器直连远程 MCP 服务器经常被 CORS 拦（典型症状：测试连接时报
`Failed to fetch`）。按场景三选一：

| 路径 | 适用 | 操作 |
|------|------|------|
| **直连**（代理 URL 留空） | 服务器 CORS 配置正确 | 什么都不用做 |
| **本地代理** | 本地 MCP（如 xiaohongshu-mcp）、或临时试用 | `node scripts/mcp-proxy.mjs`，代理 URL 填 `http://localhost:18061` |
| **自己的 Cloudflare Worker** | 云端 MCP + 手机/不想在电脑跑东西 | 部署 [`worker/mcp-proxy/`](../worker/mcp-proxy/README.md) 到**自己的** CF 账号，代理 URL 填 Worker 地址，建议设 `PROXY_KEY` 防白嫖 |

代理约定统一为 `<代理URL>?target=<url-encoded 服务器URL>`（可选 `X-Proxy-Key` 头）。
`worker/mcp-proxy` 也给自定义 App 的联网请求用（[`custom-apps.md`](./custom-apps.md)「联网」），可以在应用管理里一键部署，装出来的 Worker 名叫 `sullyos-proxy`；两边的代理设置各存各的，同一个代理的地址和密钥可以两边都填。改 `worker.js` 的约定时两边一起看。
**刻意不走中心 sfworker**：MCP 流量含用户的 Bearer Token / 自定义鉴权头，不应该经过项目方服务器。这条管的是客户端调用 MCP 服务器这一段。开了主动消息 2.0 时，MCP 配置（含 token 和自定义请求头）会同步到用户自己的 Worker，Worker 能解开；开了大陆连接优化时，这次同步经过官方中转（见下文「amsg2 后台路径」）。内置的麦当劳、瑞幸客户端不归这里管，它们经官方主代理 `/mcp/mcd`、`/mcp/luckin` 转发。

## 代码地图

| 职责 | 文件 |
|------|------|
| 协议客户端（握手/session/tools·list/call）+ 配置存储 | `utils/mcpClient.ts` |
| OpenAI 工具格式转换、跨服务器重名、系统提示块 | `utils/mcpToolBridge.ts` |
| 设置板块入口与帮助弹窗 | `apps/Settings.tsx` 的 `MCP_USER_GUIDE_URL` |
| MCP 管理面板 | `components/settings/McpConnectionConsole.tsx` |
| systemPrompt 注入（9d 段）+ `mcpChatActive` flag + 尾部 reminder | `utils/chatRequestPayload.ts` |
| tools 注入 + 客户端工具循环（与瑞幸共用骨架） | `hooks/useChatAI.ts` |
| 群聊 tools 注入 + 客户端工具循环 | `utils/groupChat/mcp.ts`、`apps/GroupChat.tsx` |
| 协同工作 tools 注入、结果回传与停止 | `features/collaboration/engine.ts`、`features/collaboration/mcp.ts` |
| 备份导出/导入 | 随本地设置进出（`utils/userSpaceBackup.ts`）；旧的单用户备份在 `utils/db.ts` 的 `mcpLocal` 段恢复 |
| 本地 CORS 代理（支持 `?target=` 通用模式） | `scripts/mcp-proxy.mjs` |
| 用户自部署 Worker 代理 | `worker/mcp-proxy/` |

## 设计要点（改之前必看）

- **两层容错（对标见面观测协议）**。第一层走 function-calling：工具以 OpenAI
  `tools` 参数注入，复用瑞幸聊天点单的客户端工具循环（`useChatAI.ts` 3.6 段），
  工具名命中 `mcpToolResolve` 映射 → 分发给对应服务器；没命中且瑞幸模式开着 →
  走瑞幸原逻辑，两类工具可同场。第二层兜"掉格式"（3.6b 段）：不支持 FC 的模型
  会把调用写成正文文字（`ask_question("SullyOS")` / `ask_question: SullyOS`），
  `extractTextFakedMcpCalls` 只认已启用服务器的真实工具名（暴露名/原名都认，
  括号/JSON/kwargs/冒号行四种形态），系统代为执行后把结果喂回去让角色重说，
  `lastExecutedSig` 防复读重执行。正文模式（主动消息 2.0 排程可用，且「原生 tools 工具调用」关着
  或中转拒 `tools` 降级之后）下 3.6b 不跑，改由 3.6c 段把 MCP 和排程的正文调用放在同一个
  循环里处理，防复读变量是 `lastMcpSig`。**所以不要求模型支持 function calling**，支持的
  走第一层（更稳），不支持的落第二层。
- **流式 tool_calls 必须重组**。`sseCompletion.ts` 的 `parseSseToCompletion` 会把
  `delta.tool_calls` 分片按 index 分组、arguments 逐片拼接——改这里时别弄丢，
  否则开 stream 的用户工具调用会被静默吞掉（症状就是"角色说要查但没动静"）。
- **工具清单读持久化结果，不在聊天路径发网络请求**。`tools/list` 只在设置里
  点「测试并读取工具」或「重新测试连接」时跑；服务器更新了工具需要用户重新点一次。
- **暴露名 ≠ 真实工具名**。OpenAI 工具名只许 `[A-Za-z0-9_-]{1,64}`，MCP 工具
  名可能带点号；跨服务器还会重名。`buildMcpOpenAITools()` 返回
  `resolve: Map<暴露名, {server, toolName}>`，执行时必须经它换回真实名。
- **本地聊天路径的 MCP 模式本轮禁 thinking**
  （`toolModeActive`，有的 Gemini 接口对 "thinking + tools" 同发回 400）——与
  瑞幸/麦当劳既有约束一致。用户指定了推理强度的 Gemini 照发，
  见 [`reasoning-effort.md`](./reasoning-effort.md#带工具的请求)。
- **即时对话路径下 MCP 由 amsg worker 云端执行**：主动消息 2.0 的即时对话（见
  `plans/amsg2-instant-chat-contract.md`）刻意不把 MCP 排除在外——worker fire 时自己解析 `tool_config`、直连用户配置的 MCP 服务器，
  工具说明块与凭据都由 worker 侧统一供给（客户端这次 POST 顺手把 `tool_config` 传上去）。
  对当前角色可见的服务器里有 worker 连不到的地址（localhost、私网、`*.local` 等，判断见
  `hasWorkerUnreachableMcpServer`）时，这一轮改在本机生成，工具由前台执行，界面上提示原因。
- **session 失效自动重连一次**：`tools/call` 遇 HTTP 400/404 会重握手重试
  （服务器重启后 `Mcp-Session-Id` 作废是常态）。
- **协议版本必须真实协商**：initialize 以 `2025-11-25` 发起，接受服务端回落到
  `2025-06-18` / `2025-03-26`；协商结果写进会话，之后通知、`tools/list`、
  `tools/call` 全部携带 `MCP-Protocol-Version`。`2024-11-05` 是旧 HTTP+SSE
  双端点，不能再用单端点客户端冒充支持；`2026-07-28` 是新的无握手生命周期，
  也不能只换版本号冒充支持。
- **配置改动要 `resetMcpSession`**：URL/token/代理任一变了旧 session 就不能用，
  管理面板的 `update()` 已处理。
- **聊天绑定在 `getEnabledMcpServers(charId)` 一处收口**。历史字段名仍叫 `charIds`，
  但其中可以存角色 ID 或群聊 ID；空/缺省 = 通用，非空只对绑定聊天可见；暂不分配存的是保留标识，按非空处理，Worker 不用另外判断。
  私聊传 `char.id`，群聊传 `group.id`；**ID 缺省时绑定服务器一律不可见**
  （防止无聊天上下文的调用点泄漏专属工具）。

## 排查「角色把工具调用输出成文字」

1. 先确认是不是流式吞掉了 tool_calls（上面第二条）——开 DevTools 看响应里
   有没有 `delta.tool_calls`，有但界面没反应就是重组层出问题。
2. 模型不支持 FC / 中转剥了 `tools` 参数 → 属第二层容错的正常工作范围，
   假调用会被代执行 + 二次生成，用户最终看不到乱码。若还是漏，通常是模型
   编了不存在的工具名（只认已启用服务器的真实工具名，不认幻觉名）。

## 协同工作

沉浸式与中度协同均按当前角色 ID 读取最新启用服务器，复用已有绑定、代理、鉴权、工具名映射和危险操作确认。窗口显示真实调用阶段；工具草稿不流入交付正文，只有工具处理完成后的最终回答参与文件解析与保存。无可用工具时保留普通流式与思考设置，有工具时不附加 thinking 参数，推理强度按模型决定发不发，见 [`reasoning-effort.md`](./reasoning-effort.md#带工具的请求)。

原生 tool_calls（包含 SSE 分片）与文字兼容调用共用有界循环；找文字调用之前先去掉作品块（没收尾的也去掉），作品源码里和工具同名的函数调用不会执行；API 拒绝 tools 时降级，JSON 参数损坏、未知工具不执行，工具失败回填真实错误。相邻轮次相同调用不重复执行，连续两轮无推进或累计 12 次调用后收束；仍返回工具调用则明确报错，不冒充完成。停止信号传到模型请求和 MCP 握手/调用，取消后不再请求下一轮。原有上下文范围和两种协同模式不变。

验证：`utils/collaborationMcp.test.ts` 覆盖真实 SSE 解析与本地模拟 MCP 握手、工具结果回传、绑定隔离、降级、失败、取消和上限；未连接真实第三方账号。

## 已知边界

- 只支持 Streamable HTTP（含 SSE 响应体解析）；不支持旧版 HTTP+SSE 双端点
  传输，也不支持本地 stdio 服务器（那种请套 mcp-proxy 或自行起 HTTP 端）。
- 只用了 MCP 的 tools 能力；resources / prompts / OAuth 授权流未实现
  （静态 Bearer Token 与自定义 Header 均支持；OAuth 登录流仍未实现）。
- 当前完整支持的是 MCP handshake era 的 Streamable HTTP（2025-03-26 至
  2025-11-25）。2026-07-28 modern era 的 `server/discover` / 每请求 `_meta`
  尚未实现，遇到 modern-only 服务器会给出明确版本错误，不会静默错连。
- 工具结果回填上限 20000 字符（`formatMcpToolResult`，正常使用等于不截断，
  只防病态超长结果炸上下文；被截断时会标注全文长度）。瑞幸自己的工具仍是 1500。

## amsg2 后台路径

主动消息 2.0 的 worker 到点调 MCP，走与前台不同的一条链：

- **配置**：`mcpClient.collectMcpFireServers()` 把 enabled + 已发现工具 + 公网
  地址的服务器（含 token/customHeaders，剥代理字段）与「原生 tools 工具调用」
  开关一起，作为 `tool_config.mcpServers` / `mcpUseNativeTools` 随 client_state
  加密通道上云（`activeMsgClient.buildToolConfigEntry` 是所有上传 `tool_config` 的路径的唯一入口）。
  被服务端标成 destructive 的工具默认从后台清单剔除：前台调用这类工具前会弹窗确认，
  Worker 上执行没有这一步。用户在 MCP 设置里打开「允许云端执行破坏性工具」
  （`aetheros.mcp.allowCloudDestructive`，默认关，随 MCP 备份走）后，这类工具带着
  annotations 照常上云，即时对话和定时 / 后台任务都能调，且不经确认。改开关会重传
  tool_config。前台路径不受这个开关影响，照旧弹确认。
- **提示词与 tools**：worker 在 onBeforeFire 用 `mcpFireCore.buildMcpFireBlock` /
  `buildMcpFireTools` 从 tool_config 现场生成——与凭据同源，不经过 fire_pack，
  没有陈旧窗口。amsg-server 带 `agentic-fire-tools` feature 的版本起，fire 循环
  透传 tools 请求参数。
- **传输方式与执行许可分开**：`mcpUseNativeTools:false` 即使没有可用 MCP 服务器也保留，
  Worker 不发送原生 `tools`。文字兼容模式仍可执行已获授权的能力；`allowedToolNames`
  单独控制执行白名单，不依赖原生工具声明是否存在。排程能力另受用户的 2.0 开关约束。
- **调用识别（与前台同构的两层）**：native tool_calls 优先；没有 native 时用
  前台「兼容模式」同一个解析器（`extractTextFakedMcpCalls`，`alsoMatchPrefix`
  选项认带前缀写法）从正文抠 `tool_name({...})`。统一 `mcp__` 前缀路由
  （`MCP_FIRE_NAME_PREFIX`，名映射预算 `MCP_FIRE_NAME_BUDGET` 由它算出）。
- **执行**：`executeToolCalls` 按前缀分流到 `runMcpFireTool`，worker 直连
  `server.url`（服务端 fetch 无 CORS）；单次调用 25s、单次 fire 内共享 120s
  总预算，预算尽了早退回喂而不是拖到轮次上限整条重跑。
- 纯逻辑都在 `utils/mcpFireCore.ts`（环境无关叶子，进 worker bundle，禁加
  浏览器依赖——有守卫测试扫 import）；浏览器侧 mcpClient/mcpToolBridge 委托
  同一份实现。
- **版本歪斜可见**：capabilities 的 `agentic-fire-tools` + 设置页版本门槛，
  老 worker 不会静默吞掉 MCP 配置。

回归守卫：`scripts/amsg2-e2e-harness.mjs` S8/S8b（mock MCP 服务器端到端）+
`worker/amsg/src/agentic.test.ts`、`index.test.ts`、`utils/mcpFireCore.test.ts`。

### 聊天中停止工具调用

聊天生成入口在执行工具时也可以停止。前台和主动消息 2.0 的 instant 路径都把本轮 `AbortSignal` 传入 MCP 的握手与 `tools/call` 请求；停止后取消网络等待，不再把取消当作工具失败送回模型继续生成。后台执行链通过任务租约心跳收到取消，本应用的检测间隔为 1 秒。

停止不能撤回工具服务端已经完成的操作；远端服务是否能停止自身执行取决于其实现。本应用会中断连接并阻止这一轮的后续调用。已经显示的聊天内容保留，尚未显示的结果不再写入聊天。

MCP 管理列表按本机独立键 `sully-mcp-expanded-server` 记住展开项；主动收起会保存空值，关闭后重新打开仍保持收起。删除展开项不会自动展开其他服务器；新增服务器仍直接展开便于填写。此偏好不包含凭据，也不改变服务器启用和绑定状态。
