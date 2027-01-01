# 网易云音乐代理与播放直链

入口：音乐 App（`apps/MusicApp.tsx`）、全局播放上下文（`context/MusicContext.tsx`）、中心代理 Worker `/netease/*`（`worker/index.js`）。多上游扩容步骤见 [`notes/music-scaling.md`](../notes/music-scaling.md)。

iOS 安装包不启用网易云音源，只有[本地音乐](./local-music.md)，拦截位置见文末「iOS 安装包」。

## 链路分工

- 浏览器将请求发往当前生效的代理 Worker（`POST /netease/<action>`，登录凭据放请求头 `X-Netease-Cookie`）；打开了「大陆连接优化」里的「网易云音乐」、且用的是官方代理地址时，先经官方中转再到 Worker，见 [`amsg2-relay.md`](./amsg2-relay.md#其他联网功能)。Worker 再以 POST 表单转发给部署在 Vercel / Deno Deploy 等平台上的 `api-enhanced` 实例。当前上游写死在 `worker/index.js` 的 `NETEASE_UPSTREAMS`，是项目维护者部署在自己 Vercel 账号上的实例 `api-enhanced-ochre-kappa.vercel.app`。登录 Cookie（`cookie=`）、请求体里的其他字段（搜索词、歌曲 id，验证码登录时的手机号和验证码）和一个写死的国内 IP `realIP`（用来拿内地版权数据）都放在表单正文里，请求地址只带一个 `timestamp`。`api-enhanced` 会把每个成功请求的地址打进 Vercel 运行日志，正文不进日志，所以日志里没有凭据和个人信息，说明见 [`data-flows.md`](./data-flows.md#网易云上游)。
- 转发时带 `x-apicache-bypass: 1` 请求头，让 `api-enhanced` 自带的 apicache 跳过缓存。apicache 对 POST 也缓存 2 分钟，缓存键是「主机名 + 请求地址 + Cookie 请求头」，不看正文；凭据在正文里时，两个用户同一毫秒发出的请求地址可能完全一样，不跳过就会拿到对方的结果。Worker 自己的边缘缓存已按账号分桶，上游不需要再缓存。
- 音频流本身不经过 Worker：拿到 `*.music.126.net` 签名直链后，全局 `<audio>` 元素（不设 `crossOrigin`，避免缺 CORS 头静默失败）由用户浏览器直连网易云 CDN 播放。

## 播放直链通道选择与风控兜底

`api-enhanced` 的 `/song/url/v1` 默认走网易云客户端加密通道（`eapi` / `xeapi`）。在海外 Serverless 机房（如 Vercel 美东节点）上，冷启动实例缺少持久化设备 Cookie `NMTID`，叠加机房共享出口 IP 时，客户端通道极易触发网易云 `-460`（`"检测到您的网络环境存在风险，请稍后再试"`，HTTP 400 或 200）；同一实例上的网页端加密通道（`crypto=weapi`）会自动补齐临时设备标识，风控阈值显著宽松。

因此 Worker 按请求的音质档位分两路处理 `song/url`：

| 档位 | 首轮通道 | 失败兜底 | 取舍说明 |
| --- | --- | --- | --- |
| `standard` / `higher` / `exhigh`（默认 320 kbps） | 直接附带 `crypto=weapi` | 多上游轮询 | 320 kbps 及以下网页端通道与客户端通道音质一致，一次请求即可避开 `-460` |
| `lossless` / `hires` | 先走 `api-enhanced` 默认通道 | 全部上游失败时自动改挂 `crypto=weapi` 重试一轮 | 正常情况下保留无损与 24bit Hi-Res；遇到风控时自动退回网页端通道保住可播放性（部分 Hi-Res 曲目兜底时会降为无损或 320 kbps） |

风控判定规则：

- 无论 `NETEASE_UPSTREAMS` 配置了 1 个还是多个上游，也无论上游 HTTP 状态码是 200 还是 400，只要响应 JSON 的 `code` 为 `-460` 或 `-7`，`fetchFromAnyUpstream` 一律按风控失败处理，继续尝试下一个上游或触发 `weapi` 兜底；全部失败时返回 502 与可读提示，防止风控报文被当作成功结果透传或写入缓存。
- 客户端 `playSong` 用 `Promise.allSettled` 独立结算播放直链与歌词请求：即便某首歌因版权或风控拿不到播放直链，已拉回的歌词仍正常显示，不会连带落成 `no lyrics`。

## 缓存隔离与防污染

音乐请求经过 Cloudflare Worker 边缘缓存（`NETEASE_CACHE_TTL`）与当前页面的内存缓存（`utils/musicCache.ts`）。角色背景音乐和播放器共用歌词缓存。客户端按有效期和最近使用顺序淘汰，最多 200 条，按序列化长度估算单项上限 512 × 1024 字符、总计 2 × 1024 × 1024 字符。刷新后重新获取，缓存不进备份。

- **账号级边缘分桶**：`song/url` 的返回内容取决于具体账号是否开通黑胶 VIP。无 Cookie 请求归入 `anon` 桶；带 Cookie 请求对去空白后的凭据做 SHA-256 摘要，取前 16 位十六进制（`u_<hash>`）作为缓存桶标识。这样既不在缓存键里出现明文 `MUSIC_U`，也不会让普通登录账号拿到的试听版污染同边缘节点下的会员账号。歌单曲目（`playlist/track/all`）用同样的方式分桶：带登录凭据时能读到账号自己的私密歌单，不能和别人共用缓存。其余可缓存的接口（歌词、搜索）去掉 Cookie 后不分用户，同一边缘节点上所有人共用一个桶（去掉 Cookie 的只是缓存键，未命中时回源仍带请求者的 Cookie）；登录、验证码和 `user/*` 等用户专属接口不缓存。
- **有效结果才入缓存**：
  - 客户端的 `/lyric` 请求从发起到读完响应最多等 5 秒。超时中止后释放同一首歌的共享请求，后续可以重试。听歌房和角色上下文继续使用歌名与歌手，播放器仍可使用已取到的直链。
  - 边缘缓存仅在 JSON `code === 200` 时写入；对 `song/url` 额外要求每首都有非空 `url` 且 `freeTrialInfo` 为空（排除空直链与 30～45 秒试听片段）。用户刚登录或刚续费会员后再次点播，Worker 会回源拿到完整版；客户端内存缓存登录后随即清空，续费时凭据不变，之前取到的试听直链最多再用 90 秒。
  - 客户端 `musicCache` 同样拒绝缓存 `code !== 200` 的响应以及 `url` 为空的 `/song/url` 结果，避免单次异常把歌词（24 小时 TTL）或直链（90 秒 TTL）锁死在失败状态。

## Cookie 规范化与诊断

- `normalizeCookie`：裸填令牌值时自动补 `MUSIC_U=` 前缀；若用户从浏览器开发者工具整段复制了含多字段的 Cookie 串（如 `NMTID=...; MUSIC_U=...; __csrf=...`），识别到 `MUSIC_U=` 键值对后原样保留整串，不重复叠加前缀，同时让上游能一并利用其中的 `NMTID` 与 `__csrf`。
- 音乐 App「设置 → 诊断（搜索晴天）」同时探测 `/netease/search` 与 `/netease/song/url`，防止出现「搜歌通但拿播放直链被风控」时诊断面板误报一切正常。

## iOS 安装包

iOS 包不带网易云音源（审核指南 5.2.3，见 [`ios-package.md`](./ios-package.md)），判断统一用 `packageHas('neteaseMusic')`，主要落在这几处：

| 位置 | iOS 包里的行为 |
| --- | --- |
| `musicApi.call` / `musicApi._raw` | 直接报错，不发请求，也不取本地缓存里的旧结果；除音乐设置页的诊断按钮外，所有网易云接口都从这里出去 |
| `MusicProvider` 的账号判定 | 按未登录处理，不查登录态和喜欢列表；`cfg.cookie` 原样留着 |
| `MusicProvider` 读播放队列 | 内存里跳过网易云歌，存着的那份不改 |
| `getCharLyricSnippet`（`utils/charLyricCache.ts`） | 返回空，角色背景音不带歌词 |
| `canAddSongToCharPlaylist` | 提示词里不给「收进歌单」，只留「一起听」 |
| `apps/MusicApp.tsx` | 只有本地音乐页和播放页，搜索、设置（含诊断按钮）、「我的」、角色音乐角落都不渲染 |
| 音乐的快捷入口（`utils/navigationShortcuts.ts`） | 只留「我的音乐」和「正在播放」 |
| 大陆连接优化的「网易云音乐」开关（`utils/relayFeatures.ts`） | 不显示，提醒文字也不提 |
| 桌面组件「TA 在听」（`utils/launcherWidgetKinds.ts`） | 不提供 |

其余用到这个判断的地方只影响界面文案。

从网页版备份带来的凭据、歌单、播放队列原样保留，导回网页版照常可用。回归测试：`utils/musicIosPackage.test.ts`。
