# iOS 屏幕使用时间与健康数据

iOS 安装包的两项系统能力：让角色可以锁住用户手机上指定的 App（屏幕使用时间），以及在生活记录里显示用户的睡眠、步数等健康数据、经同意后让角色看到（HealthKit）。这份文档记录方案、申请材料和每处取舍的原因。健康数据已实施；锁定真机由连接 Latch 提供，见下一节，iOS 安装包自己接入屏幕使用时间的方案尚未实施，进度记在 [`plans/ios-package-rollout.md`](../plans/ios-package-rollout.md)。安装包整体的约定见 [`ios-package.md`](./ios-package.md)。

两项的系统接口都只有 iOS 安装包能用，网页版和安卓包没有。配套的「应用内锁」（锁糯米机里的 App 或某个联系人的聊天窗口）不依赖系统接口，所有平台都有，见 [`app-lock.md`](./app-lock.md)。

## 屏幕使用时间

### 现状：由 Latch 提供

锁定真机不需要 iOS 安装包自己申请屏幕使用时间权限：用户安装 [Latch](https://apps.apple.com/app/id6841789282) 并在「设置 › 应用锁」里连接后，角色就能锁定手机，网页版、安卓包和 iOS 安装包都可用。行为、标签和取舍见 [`app-lock.md`](./app-lock.md#锁手机)。锁住的是白名单以外的全部 App 和网站，遮罩页由 Latch 显示。

本节余下部分是安装包自己接入的方案，留作参考。

### 玩法

用户先在系统的 App 选择器里挑好可以被锁的 App 或类别，比如社交、视频。之后角色可以在对话中写标签锁住这些 App（和应用内锁同一套写法），锁定时长由角色决定；角色也可以提前解锁。被锁的 App 打开时显示遮罩页，文案以角色的口吻写。

糯米机本身始终不被锁，用户随时可以回来找角色求情。

角色能不能上锁、能不能主动锁机（用户没开口要求，角色根据对话情况自己决定，比如凌晨两点还在聊），由每个角色各自的「允许 TA 上锁」「允许 TA 主动上锁」开关控制，在角色资料页，和应用内锁共用，默认都关。用户挑完 App 之后，设置流程里提示一次去哪里开，不替任何角色打开。主动上锁关着时，这个角色只在用户要求时上锁。苹果审批和提审时，这两个开关也是「每次上锁都经过用户同意」的依据。

这是用户自愿的自我约束：授权由用户本人开启，用户随时可以在系统设置里撤销授权或删掉 App。苹果对「给自己用」的授权方式就是这样设计的，方案不试图阻止这一点。

### 系统接口的限制

这几条是苹果的设计，绕不过去，玩法按它们来定：

- **拿不到具体 App 和具体时长。** 选择器给出的是不透明的令牌，看不到 App 名字。显示使用时长的报表扩展运行在沙盒里，不能联网，写到共享存储的数据会被系统丢掉，主 App 读不到。角色能知道的只有两类：当前锁没锁、还剩多久；以及「选中的那组 App 今天累计用满某个时长」这种到点信号。
- **监听扩展不能联网。** 到点信号由监听扩展收到，它只能写进 App Group 的共享存储，等主 App 下次打开时读取、再交给角色。
- **解锁靠系统定时。** 上锁的同时向系统登记一段定时区间，区间结束时系统叫醒监听扩展解除遮罩，这样主 App 睡着了也能按时解锁。系统规定区间最短 15 分钟；更短的锁定用「起点设在过去」的一次性区间实现。整个 App（含扩展）同时最多登记 20 个区间。
- **只能在真机上测**，模拟器不支持；系统要求 iOS 16 及以上。
- 选择器、遮罩页和各个扩展都只能用原生 Swift 写，网页层通过自写的 Capacitor 插件调用。

### 角色怎么把锁下发到手机

| 场景 | 执行上锁的代码 | 用户要不要操作 |
|---|---|---|
| 用户正开着 App 聊天（即时对话） | 主 App 直接调用 | 不用 |
| App 在后台，角色从云端发起（主动消息 2.0） | 通知服务扩展收到推送时执行 | 不用 |
| 上一行行不通时的兜底 | 用户点开推送，主 App 打开后执行 | 点一下推送 |

云端发起时用**用户可见的推送**，内容就是「系统提示：某某把你的手机锁了 45 分钟」加上角色的话。不用静默推送：锁机本来就应该让用户知道，可见推送也不受 iOS 静默推送的配额限制。

通知服务扩展是推送显示之前由系统运行的一小段代码，原生推送本来就要用它做端到端解密（见 [`ios-package.md`](./ios-package.md#推送)）。它可以直接调用锁机接口，Latch 就是这样在收到推送时上锁、解锁的。它和其他扩展一样加上屏幕使用时间权限。

### 需要申请的权限与包名

开发版权限随开发者账号开通，只能装到自己登记的设备上。TestFlight 和上架需要分发版权限，在 [Family Controls (Distribution) 申请页](https://developer.apple.com/contact/request/family-controls-distribution) 由账号持有人按整个团队申请：页面只有一个「Get entitlement」按钮，不填表、不逐个填包名，之后等人工审批，开发者反馈的等待时间从几天到一个多月不等。进度在开发者后台 Certificates, Identifiers & Profiles 的 Capability Requests 里看，状态变成 Assigned 即为通过，再点开确认 Provisioning Support 里有 TestFlight 和 App Store。通过后在下面每个包名上打开这项能力，重新生成描述文件：

| 包名 | 作用 |
|---|---|
| `com.friedsully.os` | 主 App：授权、选择器、直接上锁 |
| `com.friedsully.os.DeviceActivityMonitor` | 到点上锁、到点解锁、收到用量到点信号 |
| `com.friedsully.os.ShieldConfiguration` | 遮罩页的文案与样式 |
| `com.friedsully.os.ShieldAction` | 遮罩页按钮的处理（iOS 26.5 起可以直接打开主 App） |
| `com.friedsully.os.NotificationService` | 推送解密；收到锁机推送时上锁 |

共享存储使用 App Group `group.com.friedsully.os`，主 App 和以上扩展都要加入。

显示使用时长报表的扩展（`DeviceActivityReport`）先不做：角色读不到报表里的数据，它只能给用户自己看；审批时可能被要求演示说明里提到的每一项，没做的功能不写进去。

### 用途说明（草稿）

申请页本身不收用途说明。苹果审批中来信询问用途，或提审时要说明屏幕使用时间的用法，用下面这份。说明要把每个接口和扩展对应到具体功能，且与实际行为一致。写法上的几条考虑：

- 先说明这是一个 AI 陪伴应用，屏幕使用时间只是其中一项可选功能。不包装成专门的自律应用，审核对照商店页面时说法要对得上。
- 角色主动上锁、后台用推送下发都如实写明，同时写清楚有开关、每次上锁都会通知用户。少写的部分以后被发现和描述不符，比申请时多问几句更麻烦。
- 写明锁定状态会进入发给用户自配模型服务商的提示词，与审核规则 5.1.2(i) 对第三方 AI 的要求一致。
- 不写「远程控制」这类字眼，也不写系统版本差异之类的实现细节。

> Our app is an AI companion app where users chat with customizable characters using their own configured third-party LLM provider. Screen Time integration is an optional self-control feature using individual authorization (`AuthorizationCenter.shared.requestAuthorization(for: .individual)`) on the user's own device only. There is no parent/child or multi-device management.
>
> - **FamilyControls:** The user opts in and picks which apps/categories may be restricted via `FamilyActivityPicker`. Opaque tokens are stored locally in a shared App Group.
> - **ManagedSettings:** Applies shields (`ManagedSettingsStore.shield`) to the selected tokens when the user asks their companion for a lock in chat, or on the companion's own initiative (e.g. if the user is up late) if the user has enabled the in-app "Allow companion-initiated locks" toggle. Our own app is never shielded, and we never restrict iOS Settings or app removal. The user can ask the companion to lift a lock early or revoke authorization in Settings at any time.
> - **NotificationService Extension:** If a companion-initiated lock occurs while the app is in the background, it is delivered as a visible push notification announcing the lock and its duration, and the Notification Service Extension applies the shield locally using the App Group tokens.
> - **DeviceActivity (`DeviceActivityCenter` & `DeviceActivityMonitor`):** Schedules the end of each lock so `intervalDidEnd` removes shields on time even if the app is not running, and monitors an optional user-set daily usage goal (`eventDidReachThreshold`) on the selected tokens.
> - **ShieldConfiguration & ShieldAction:** Displays the shield in the companion's voice and handles the shield button so the user can return to the app to talk to their companion.
>
> **Privacy:** No app names, usage details, or `FamilyActivitySelection` tokens ever leave the device. Only the lock status (active / remaining time) and whether the daily goal was reached are included in the prompt sent to the user's configured LLM provider.

### 隐私

屏幕使用时间的数据不离开设备。会进入角色提示词的只有锁定状态、剩余时长和用量到点信号，这些都不含 App 名称。落地时在 [`data-flows.md`](./data-flows.md) 和隐私政策里补上这一段。

## 应用内锁

应用内锁锁的是糯米机里的 App（比如彼方、好友圈）或和某个联系人的聊天窗口，不依赖苹果的接口，所有平台都有，也不需要申请权限，单独成文见 [`app-lock.md`](./app-lock.md)。

锁手机和它共用同一套标签，类型是 `phone`；也共用按角色的「允许 TA 上锁」「允许 TA 主动上锁」开关。应用内锁不发通知，上文那条云端发起时的可见推送只属于系统锁机：它是为了告知用户，并避开 iOS 静默推送的配额。

用户在系统设置里撤销屏幕使用时间授权后，App 下次打开时检查授权状态，发现被撤销且还有未到期的系统锁，就给上锁的角色写一条系统消息，写法和应用内锁一键解除时相同：只进聊天记录、不触发回复，只列这个角色设下的那几把，消息里写用户的名字而不是「你」（这条会进角色的上下文，「你」在那里指的是角色自己）。

## 健康数据

用户在生活记录的「锻炼」或「睡眠」分册连接 Apple 健康后，查看某一天时，「今日」「锻炼」「睡眠」各有一张小卡片显示那一天的数据。另行同意后，当天的摘要可以发给角色。网页版和安卓包没有入口。

| 部分 | 位置 |
|---|---|
| 查询 HealthKit | `ios/App/App/AppleHealthPlugin.swift`（页面里叫 `AppleHealth`，在 `MainViewController.swift` 注册） |
| 开关、归日与合并、缓存、提示词摘要 | `utils/appleHealth.ts`，测试在 `utils/appleHealth.test.ts` |
| 卡片、设置弹窗、单独同意 | `components/lifeRecord/AppleHealthSection.tsx` |
| 拼进提示词 | `utils/chatPrompts.ts` 的 `buildSystemPromptParts`，易变段 |

### 审核规则与风险

HealthKit 不需要单独申请，在 App ID 上打开 HealthKit 能力即可。门槛在规则：

- **审核指南 5.1.3**：健康数据不能用于广告或数据挖掘，不能存进 iCloud；只能为改善健康管理而共享给第三方，并且要取得用户同意。
- **审核指南 5.1.2(i)**：个人数据发给第三方 AI 之前，要明确告知发给了谁，并单独取得用户同意。
- **苹果开发文档 [Protecting user privacy](https://developer.apple.com/documentation/healthkit/protecting-user-privacy)**：即使取得用户同意，也只能把健康数据分享给同样向用户提供健康或健身服务的第三方；而且用途要在宣传文字和界面里都写清楚。

最后一条最严：模型服务商不算健康服务，「发给角色」按字面不符合，存在审核风险。退路是只留显示、收回发给角色这半边：把 `utils/appleHealth.ts` 的 `APPLE_HEALTH_SHARING_AVAILABLE` 改成 `false`，两个发送开关不再出现，已经同意过的也不再生效，提示词和新的云端快照都不带。收回时一并改 `Info.plist` 的用途说明、隐私政策（第三、五、八节）、十一号手册、提审备注，以及 [`data-flows.md`](./data-flows.md)、[`amsg2-overview.md`](./amsg2-overview.md)、[`ios-package.md`](./ios-package.md) 里的说法。Worker 上已有的旧快照在下次同步时被覆盖。

提审备注里写明用途：在生活记录里回看睡眠与运动，角色据此提醒作息和锻炼。

### 读取范围

只读四类：睡眠、步数、活动消耗、体能训练，基本替代手环截图识别。`Info.plist` 除读取说明 `NSHealthShareUsageDescription` 外，还要有写入说明 `NSHealthUpdateUsageDescription`：应用不写入，系统也不会显示它，但开了 HealthKit 能力，缺这条苹果会拒收上传的包；entitlements 只有 `com.apple.developer.healthkit`，不要临床记录。`UIRequiredDeviceCapabilities` 不加 `healthkit`，免得不支持的设备装不了整个应用。

系统不告诉 App 读取权限是否被拒，被拒只表现为没有数据。所以界面不写「已授权」，没有数据时给一句中性的说明，指向「健康」App 的「个人资料 › 隐私 › App」。系统设置里也能改，但路径随系统版本变，健康 App 里这条是苹果支持文档一直在用的。用户还可以只允许最近一段时间的数据，App 同样分辨不出来。

### 归日与去重

- 步数和活动消耗用系统的统计查询求和。手机和手表各记一份时系统会合并，自己把样本相加会重复。
- 睡眠归到醒来那天。先把各来源重叠的区间合并，再把间隔不超过 2 小时的连成一觉；最长的一觉给出入睡和醒来时刻，当天其他几段（午睡等）只合计时长。
- 只算睡着的各阶段，不算醒着和卧床。只有卧床记录时照样显示，标明是卧床时间。
- 体能训练按开始时间归日。同名且重叠过半的，看成几个来源记的同一次，留时间最长的那份。
- 任何一项查询出错就整次按失败处理，不把「没读到」当成「没有数据」。

### 不保存

读到的数据只在内存里：不写进生活记录、IndexedDB 和 localStorage，不进备份、日志和使用统计。审核规则不许把健康数据存进 iCloud，而系统随时能重新读取，也没有保存的必要。查看过去的日期时现场再读那一天。

开关存在 `sullyos_apple_health_v1`，只有三个布尔值，每个用户空间各一份。它是设备状态，不进备份：同意按设备记，恢复到新设备要重新连接、重新同意。

### 发给角色

三个开关在卡片的「设置」里：

- **读取并显示**：连接时打开。关掉后不再读取，另外两个一起关，再次开启要重新同意。
- **发给角色**：默认关。每次打开前弹出单独的同意，写明发送的四类数据、接收方是用户配置的模型服务商（带上当前主对话接口的主机名）、开着主动消息 2.0 时会存到用户自己的 Worker。
- **云端生成也带健康数据**：同意时一起打开，可以单独关。

关掉后两项中的任何一项都让云端旧数据作废：有待触发任务的角色重传一份不带健康数据的快照，其余角色清掉云端的上下文，下次用到时重传。这一步要联网，失败时记日志，有待触发任务的角色会退避重传。

按角色的权限沿用生活记录：角色的「生活记录注入」总开关开着才可能看到；步数、消耗和体能训练跟随「锻炼」分项与便签收起，睡眠跟随「睡眠」。不另设按角色的开关。

摘要是一两句话，注明来自 Apple 健康和读取时间，不带原始样本。写法有三点考虑：

- 放在提示词末尾的易变段，不和生活记录摘要放在一起。那一段在稳定前缀里，步数和读取时间每轮都变，混进去会让提示词缓存整个失效。
- 主动消息模板到点才渲染，里面一律写绝对日期，不写「昨晚」「今天」。
- 角色关了时间感知时，读取时间和睡眠起止不写钟点，免得从这里读出现在几点。

发消息时最多等读取 2 秒，读到的在内存里复用 1 分钟。超时或失败时这一段不出现，`console.warn` 记原因、不写数值，消息照常发送。手机锁屏后系统的健康数据库是加密的，切到后台时打包多半读不到，这时用内存里最近一次读到的那份，它带着自己的日期和读取时间。

### 云端生成

云端读不到手机上的健康数据，用的是打包那一刻的摘要：定时主动消息随快照上传，即时对话随这一轮的请求上传，哔哔的云端生成随那次请求上传。几条路都受「云端生成也带健康数据」控制；离开后消息的本地版在本机渲染，只看「发给角色」。哔哔的云端生成要与本机逐字一致，关掉开关时不去掉摘要，而是这次留在本机生成（`utils/friendFeedReplies.ts` 的 `friendPayloadStaysLocal`）。这条差异登记在 [amsg2 总纲](./amsg2-overview.md)。

### 还没在真机上验证的

- 有手表和手机两个来源时，步数、消耗和睡眠与「健康」App 里的数字是否一致
- 锁屏后切后台打包的回退，以及解锁后恢复读取
- 在系统里关掉部分权限后的卡片显示
