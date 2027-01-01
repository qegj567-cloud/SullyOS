# iOS 原生推送

iOS 安装包的主动消息通知走苹果的推送服务（APNs）。这份文档记录链路、每一环为什么这样定，以及转发点的部署与运维。安装包整体的约定见 [`ios-package.md`](./ios-package.md)，主动消息 2.0 见 [`amsg2-overview.md`](./amsg2-overview.md)。

## 链路

```
用户自己的 Worker ──（Web Push 加密）──▶ 转发点 apns-relay.friedsully.com ──▶ APNs
        ──▶ 手机上的通知服务扩展（解密、改写通知）──▶ 通知栏
```

| 环节 | 经手的内容 |
|---|---|
| 用户自己的 Worker | 消息明文（它本来就持有全部数据），用设备公钥加密 |
| 转发点 | 设备令牌、密文、发送时间 |
| APNs | 设备令牌、密文 |
| 通知服务扩展 | 用钥匙串里的私钥解密，显示角色名和消息；头像从本机共享文件夹取 |

转发点与苹果都只经手密文。

## 为什么这样定

**集中转发点**：推送签名密钥（`.p8`）绑定开发者账号，不能下发到各用户的 Worker，只能由持有密钥的一处代发。

**转发点按 Web Push 协议收件**（RFC 8030 的投递方式 + RFC 8291 的 `aes128gcm` 加密）。对 Worker 来说，iOS 设备的订阅和浏览器订阅长得一样（`endpoint` + `p256dh` + `auth`），现有的加密发送、订阅登记、410 不再重试和投递诊断都直接沿用，Worker 只多一个分支（见下文「Worker 侧」）。

**密钥对在手机上生成**，私钥只存在钥匙串里，由主 App 与通知服务扩展共享的访问组读取，属性是「首次解锁后可读、仅本机」，不随备份迁到别的设备。开了「大陆连接优化」时，订阅登记会经过官方中转，中转能看到公钥和 `auth`，但没有私钥，解不开推送内容。

**推送只带显示用的精简内容**：角色名、正文（截到 2000 字节）、角色 ID、点开后的去处（只有云端生成的完成通知有）、是否静音。完整消息照旧在打开 App 时从 Worker 的收件箱补收，和第三方推送走同一条路。原因有两条：APNs 单条负载上限 4KB，Web Push 的密文最大 4KB，转成 base64 后放大三分之一，装不下；经手方能拿到的密文也越少越好。角色头像不发，扩展从主 App 存在本机的小图里取（见「角色头像」）。

**静默类推送在 Worker 那侧就不发**：`notification.show` 为 `false` / `'never'`、思考过程、工具请求这几类。带 `mutable-content` 的可见推送一定会显示出来，扩展藏不掉它（藏通知要苹果单独审批的权限）。

**生产与沙盒环境由转发点自己试**：TestFlight 包拿到的令牌属于生产环境，Xcode 直接装到手机上的属于沙盒环境。转发点先发生产环境，返回 `BadDeviceToken` 再用沙盒的密钥试沙盒，App 不用区分。

**推送密钥只限糯米机**：苹果后台建的是 Topic Specific 密钥，只勾 `com.friedsully.os`，签出来的推送发不到同一开发者账号下的其他 App。这种密钥一把只管一个环境，所以生产、沙盒各一把（沙盒那把是生产那把的「配套密钥」，有自己的 Key ID 和 `.p8`）。密钥万一泄漏，对方还得拿到某个用户的设备令牌才推得到人，令牌只在用户自己的 Worker 和手机里。

**转发点放在 Cloudflare Worker 上，不放中转机**：这条链路上 Worker、转发点、APNs 都在境外，大陆那一段由苹果送到手机，用不上中转机的大陆线路；中转机是单台小机器，挂了 iOS 通知会全停，放进去还要给中转服务加 HTTP/2 依赖、和中转共用进程。APNs 只接受 HTTP/2，Cloudflare 线上的出站请求经它的代理升级为 HTTP/2 后能连上（2026-12-01 实测，方法见「部署转发点」）；本地 `wrangler dev` 连不上（workerd 不支持 HTTP/2，见 cloudflare/workerd#4841）。万一以后 Cloudflare 这条走不通，转发点只依赖 `fetch` 和 WebCrypto，可以原样搬到中转机上用 Deno 跑。

**App 在前台时**：收到的推送照样显示横幅，但不响铃（对应网页版的 `silent: 'when-visible'`），同时触发一次补收。

**第三方推送 App**（Bark 等）在 iOS 包里仍可选，原生推送是默认。

## 转发点接口

`POST /apns/v1/<设备令牌，小写 hex>`

| 请求头 | 用法 |
|---|---|
| `Content-Encoding: aes128gcm` | 必须有，其他编码一律拒收 |
| `TTL` | 换算成 APNs 的过期时间，最多 28 天 |
| `Authorization`（VAPID） | 不校验：能投递的凭据就是地址里的设备令牌本身，和浏览器推送服务一样 |

| 返回 | 含义 |
|---|---|
| 201 | 已交给 APNs |
| 404 / 405 / 415 | 路径或令牌格式有误 / 不是 POST / 编码不是 `aes128gcm` |
| 410 | 令牌已作废（App 删了、换了设备、或不属于这个应用）。Worker 按永久失败处理、不再重试；登记的订阅留着，App 下次启动拿到新令牌时覆盖，也可以在设置里重置订阅 |
| 413 | 请求体为空、密文超过 2900 字节，或 APNs 认为负载过大 |
| 429 | 这个设备令牌一分钟内超过 30 条（每个 Cloudflare 机房各自计数），用来兜住失控的循环；APNs 限流时也返回它 |
| 502 | APNs 拒收、连不上，或推送密钥无法解析，和设备无关 |
| 503 | 转发点的密钥或主题没配齐 |

发给 APNs 的负载：

```json
{"aps":{"alert":{"title":"糯米机","body":"收到一条新消息"},"sound":"default","mutable-content":1},"amsg":"<密文 base64>"}
```

扩展解密失败或超时（比如重装后密钥换了、订阅还没重新登记），一律显示这条兜底文字，推送里原本带的文字和附加字段都不用：拿到推送密钥、自己构造推送的人，也没法往通知栏里写任意内容，点开也只回到 App。

转发点不写日志，不存任何数据。

## Worker 侧

订阅地址匹配 `/apns/v1/<令牌>` 时，Worker 不发原始负载，而是先整理出精简内容（`title`、`body`、`charId`、`target`、`silent`）再按 Web Push 加密发出，静默类直接跳过。地址格式和精简内容的构造在 [`utils/amsgApnsPush.ts`](../utils/amsgApnsPush.ts)，Worker 和 App 共用。

## 通知服务扩展

- target `NotificationService`，包名 `com.friedsully.os.NotificationService`。
- 解密后写标题、正文，按角色分组（`threadIdentifier` = `amsg-<角色 ID>`），把点按跳转要用的那一格留在通知数据的 `charId` 里（有 `target` 就放它，没有就放角色 ID），静音的去掉声音。头像和分组始终按角色 ID。
- 还没更新的 Worker 会发来完整负载，扩展按 `contactName` / `message` / `metadata.charId` 也能读出来；超过 2900 字节的会被转发点拒收，这类消息打开 App 时从收件箱补收。Worker 会按 bundle 自动更新，这个窗口很短。
- 代码：`ios/App/NotificationService/`（扩展本体与「解密 → 取显示字段」），`ios/App/Shared/`（解密算法、钥匙串里的密钥，后者主 App 和扩展共用），主 App 取公钥的插件是 `ios/App/App/NativePushPlugin.swift`。
- 钥匙串共享靠两个 target 的 entitlements 都只列一个访问组 `<团队前缀>.com.friedsully.os.push`：列表第一项就是默认访问组，代码里不写访问组。
- 版本号（`MARKETING_VERSION`、`CURRENT_PROJECT_VERSION`）放在工程级设置里，主 App 和各扩展共用：扩展的版本号必须和主 App 一致，不然上传会被拒。签名时每个 target 都要选团队，或者在工程级设一次。
- 解密的回归检查不在 vitest 里，要在 Mac 上单独跑。它会解 RFC 8291 附录 A 的测试向量和一份由 Worker 实际发送代码生成的密文，也会检查旧负载的读法：
  ```bash
  swiftc ios/App/Shared/WebPushCrypto.swift ios/App/NotificationService/PushDisplay.swift ios/App/Tests/WebPushCryptoCheck.swift -o /tmp/webpush-check && /tmp/webpush-check
  ```

## 角色头像

iOS 15 及以上，通知按「角色发来的消息」显示（苹果的通讯通知）：左边的 App 图标换成角色头像，标题是角色名，同一角色的通知归在一起。

- 头像不经过推送。主 App 把每个角色的头像渲染成 256 像素的 PNG，存进主 App 和扩展共用的 App Group 文件夹 `group.com.friedsully.os`（灵动岛的 `Widgets` 扩展也从这里读头像，见 [`ios-live-activity.md`](./ios-live-activity.md)；屏幕使用时间的扩展以后也用这个组），扩展按推送里的角色 ID 读取。这样本机上传的头像也能显示，转发点和苹果拿不到头像，推送负载也不用变大。
- 头像要先存过才显示。主 App 在角色列表加载或变化 3 秒后同步一次，只渲染换过头像的角色，每个角色的头像指纹记在 `amsg2_native_apns_avatars_v1`。这次启动里渲染失败的（远程图没给跨域头、图已经丢了）不反复重试，下次启动再试。
- 没存到头像的角色照普通通知显示，比如别的用户空间里、还没在这台手机上加载过的角色。
- 主 App 和通知服务扩展的 entitlements 都开了 Communication Notifications（`com.apple.developer.usernotifications.communication`）和这个 App Group；主 App 的 `Info.plist` 声明了 `NSUserActivityTypes` = `INSendMessageIntent`，上传 App Store 时会检查。Bark 只在主 App 开了这项权限；也有反馈说扩展没开时头像悄无声息地不显示（home-assistant/iOS#5570），两边都开没有坏处。命令行的自动签名补不全这两项：App Group 要先在开发者后台建好 `group.com.friedsully.os`，再在 Identifiers 里给 `com.friedsully.os` 和 `com.friedsully.os.NotificationService` 都勾上 App Groups（选这个组）和 Communication Notifications（`com.friedsully.os.Widgets` 只要 App Groups），否则构建报描述文件与 entitlements 不符。2026-12-01 已在后台开好。
- 换样式前要先向系统登记这次「收到消息」（`INInteraction.donate`，Siri 拿这些记录做建议）。登记失败也照样试着换，换不了就按普通通知显示。头像这条路是异步的，和超时兜底谁先到交谁，只交一次。
- 这类通知默认不进「定时推送摘要」，专注模式里可以按 App 或按角色放行。云端生成完成的提醒同样用这个样式，标题由各功能自己给（例如「哔哔」「某某的手机」），头像和分组仍按角色 ID。
- 删掉的角色留下的头像小图不清理，每张几十 KB。
- 代码：扩展里的样式在 `ios/App/NotificationService/NotificationService.swift`，文件夹读写在 `ios/App/Shared/NotificationAvatarStore.swift`（主 App、通知服务扩展和 `Widgets` 共用），页面这边的同步在 `utils/iosNativePush.ts` 的 `syncIosNotificationAvatars`，由 `context/OSContext.tsx` 在角色列表变化时调用。

## App 侧

- 设置里开启通知：申请通知权限 → 向 APNs 注册拿设备令牌 → 原生插件取公钥 → 订阅登记到 Worker。代码在 [`utils/iosNativePush.ts`](../utils/iosNativePush.ts)，`ActiveMsgClient` 的推送状态与订阅在 iOS 包里走它（选了第三方推送时照旧走第三方）。
- 通知权限只在用户点开启、排任务，或角色约好稍后发消息要排本机通知（`utils/chatParser.ts`）时申请，启动时不弹。
- 已授权时每次启动重新向 APNs 注册一次，「订阅地址 + 公钥」和上次登记的不一样才重新登记；登记失败不记，下次启动再试。平时（比如排任务前）直接用存下的令牌，不每次等 APNs；重置订阅时重新要一次令牌。
- 收到推送（App 在前台）就去收件箱补收；点通知先补收，再打开对应角色的聊天；完成通知打开它的[去处](./date-leave-reminder.md#完成通知的去处)。冷启动时界面还没挂上，这次点按由 `utils/nativeNotificationNavigation.ts` 暂存，界面挂上后再交出去。
- 补收进来的消息不再排本机通知：这条已经由推送弹过一次，再排就是两条一样的；App 退到后台后网页代码不跑，本机通知也补不上推送漏掉的。前台时照常有应用内提示和未读数。
- 推送不带正文，所以补收按第三方推送的节奏：回前台、收到推送和点通知只防抖 3 秒（距上次拉取不到 3 秒的跳过，由定时拉取接上），不套 60 秒节流，前台也定时拉收件箱（`activeMsgRuntime.ts` 的 `deliversOnlyViaOutbox`）。
- 本机存三个键：设备令牌 `amsg2_native_apns_token_v1`、上次登记的记录 `amsg2_native_apns_synced_v1`、通知头像指纹 `amsg2_native_apns_avatars_v1`。`amsg2_native` 前缀让各用户空间共用，`amsg2_native_apns_` 前缀让备份排除，改名要保住这两个前缀。
- Worker 发送时仍要用 VAPID 签名（转发点不校验，但发送代码要求有），一键部署会自动生成。

## 部署转发点

平时由 [`deploy-apns-relay.yml`](../.github/workflows/deploy-apns-relay.yml) 部署：`worker/apns-relay/` 的改动推到 master 或 dev 就会上线，也可以手动触发。GitHub Secrets 里有 `APNS_PRIVATE_KEY` 等密钥时顺带写进 Worker，没有就保留 Worker 里已有的。首次建密钥、换密钥或需要在本机部署时照下面做：

1. 苹果开发者后台 → Certificates, Identifiers & Profiles → Keys，新建密钥：勾选 Apple Push Notifications service，点旁边的 Configure，Environment 选 Production、Key Restriction 选 Topic Specific、Topics 只勾 `com.friedsully.os`。建好后在这把密钥的 Edit → Configure 里点 Create Related Key，建一把 Sandbox 的配套密钥。两把各下载一次 `.p8`（只能下载一次），记下各自的 Key ID 和 Team ID。
2. 在仓库根目录（`--config` 写死，免得 wrangler 读到根目录的主站配置或缓存的别的账号）：
   ```bash
   C=worker/apns-relay/wrangler.toml
   npx wrangler secret put APNS_TEAM_ID --config $C
   npx wrangler secret put APNS_KEY_ID --config $C                    # 生产那把的 Key ID
   cat AuthKey_<生产>.p8 | npx wrangler secret put APNS_PRIVATE_KEY --config $C   # 用管道传整份文件，交互粘贴多行可能只收到第一行
   npx wrangler secret put APNS_SANDBOX_KEY_ID --config $C            # 沙盒那把，只在用 Xcode 直装调试时需要
   cat AuthKey_<沙盒>.p8 | npx wrangler secret put APNS_SANDBOX_PRIVATE_KEY --config $C
   npx wrangler deploy --config $C
   ```
   沙盒那两项不配时，沙盒重试沿用生产那把，适用于两个环境都能用的团队密钥。
3. `wrangler.toml` 里的自定义域名 `apns-relay.friedsully.com` 首次部署时由 Cloudflare 自动建 DNS 记录和证书。
4. 用一个随便生成的设备令牌投递一次，看转发点连不连得上苹果、密钥对不对：
   ```bash
   head -c 200 /dev/urandom > probe.bin
   curl -X POST -H 'Content-Encoding: aes128gcm' --data-binary @probe.bin \
     "https://apns-relay.friedsully.com/apns/v1/$(openssl rand -hex 32)"
   ```
   苹果先核对推送密钥签的凭证、再看设备令牌（不带或乱填凭证时，不管令牌是什么都回 403 `MissingProviderToken` / `InvalidProviderToken`）。所以回 `410 apns: BadDeviceToken` 就说明连上了、凭证也对。`502 apns: InvalidProviderToken` 是 Key ID、Team ID 或私钥填错；`502 apns: Unreachable` 是连不上苹果；`503` 是密钥没配齐。自定义域名只能绑在同一个 Cloudflare 账号里的 Worker 上，所以必须部署到 `friedsully.com` 所在的账号；跨账号加 CNAME 会被 Cloudflare 拦成 1014，把子域名划给别的账号要企业版。

## 还没验证的

2026-12-01 用 Xcode 直接装到手机上的包（沙盒环境）收到了设置页的测试推送，通知上是测试正文而不是兜底文字：推送主题、沙盒密钥、扩展解密和钥匙串共享都没问题。这次没有覆盖生产环境（TestFlight 包）。测试推送不带角色，下面几项要等角色的真实消息：

- 真机上：点通知跳转（含完成通知进哔哔、查手机、见面、梦境剧场、演出页和日程面板）、前台横幅、通知上的角色头像（含锁屏时到达的通知）。
- 模拟器的 `xcrun simctl push` 不会运行通知服务扩展（社区反馈），解密只能在真机上看。
