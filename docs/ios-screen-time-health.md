# iOS 屏幕使用时间与健康数据

iOS 安装包计划接入的两项系统能力：让角色可以锁住用户手机上指定的 App（屏幕使用时间），以及让角色能看到用户的睡眠、步数等健康数据（HealthKit）。这份文档记录方案、申请材料和每处取舍的原因。尚未实施，进度记在 [`plans/ios-package-rollout.md`](../plans/ios-package-rollout.md)。安装包整体的约定见 [`ios-package.md`](./ios-package.md)。

两项都只在 iOS 安装包里有，网页版和安卓包没有对应的系统接口。配套的「应用内锁」（锁糯米机里的 App 或某个联系人的聊天窗口）不依赖系统接口，所有平台都有，见 [`app-lock.md`](./app-lock.md)。

## 屏幕使用时间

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
| App 在后台，角色从云端发起（主动消息 2.0） | 通知服务扩展收到推送时执行 | 不用（待真机验证） |
| 上一行行不通时的兜底 | 用户点开推送，主 App 打开后执行 | 点一下推送 |

云端发起时用**用户可见的推送**，内容就是「系统提示：某某把你的手机锁了 45 分钟」加上角色的话。不用静默推送：锁机本来就应该让用户知道，可见推送也不受 iOS 静默推送的配额限制。

通知服务扩展是推送显示之前由系统运行的一小段代码，原生推送本来就要用它做端到端解密（见 [`ios-package.md`](./ios-package.md#推送)）。它能不能直接调用锁机接口，目前没找到可靠资料，要等拿到开发版权限后在真机上试。它和其他扩展一样加上屏幕使用时间权限。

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

通知服务扩展能不能上锁要等真机验证。开发版权限和分发版权限下的表现相同，拿到账号后就能在真机上试；试下来不行，就把它的 entitlements 文件里的这项权限去掉，改走点开推送的兜底路径。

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

它和系统锁机共用同一套标签，系统 App 以后作为第三种类型接进来；也共用按角色的「允许 TA 上锁」「允许 TA 主动上锁」开关。应用内锁不发通知，上文那条云端发起时的可见推送只属于系统锁机：它是为了告知用户，并避开 iOS 静默推送的配额。

用户在系统设置里撤销屏幕使用时间授权后，App 下次打开时检查授权状态，发现被撤销且还有未到期的系统锁，就给上锁的角色写一条系统消息，写法和应用内锁一键解除时相同：只进聊天记录、不触发回复，只列这个角色设下的那几把，消息里写用户的名字而不是「你」（这条会进角色的上下文，「你」在那里指的是角色自己）。

## 健康数据

### 申请与提审

HealthKit 不需要单独申请，开发者账号开通后在 Xcode 里打开这项能力即可。门槛在审核规则：

- **5.1.3**：健康数据不能用于广告或数据挖掘，不能存进 iCloud；只能为改善健康管理而共享给第三方，并且要取得用户同意。
- **5.1.2(i)**：个人数据发给第三方 AI 之前，要明确告知发给了谁，并单独取得用户同意。

把健康数据放进提示词、发给用户自己配置的模型服务商，两条都会涉及，所以这一项要单独开关，开启前说明数据会发给用户在 API 设置里配置的服务商。「角色根据睡眠情况关心用户」是否算改善健康管理，由审核判断，提审备注里写明用途。

### 读取范围

只读、不写。默认只申请睡眠和步数两项，用到再加，不一次全要：申请的项越多，授权弹窗越长，审核越容易追问用途。`Info.plist` 只加 `NSHealthShareUsageDescription`，不加写入用的用途说明。

### 数据怎么用

- 每次发起请求时从 HealthKit 读取，整理成一两句摘要拼进这次请求的副本，例如「昨晚睡了 5 小时 20 分，今天走了 3000 步」。原始样本不进提示词。
- 健康数据不存进本机数据库、不进备份、不上传云端备份：审核规则不许存 iCloud，而且每次都能从系统重新读取，没有保存的必要。
- 手机锁屏时系统的健康数据库是加密的，后台读不到，只能在 App 打开时读取。

### 云端生成

主动消息 2.0 的云端生成也带健康摘要，保持云端与本地一致。云端读不到手机上的健康数据，所以在 App 打开时读好，随快照传给用户自己的 Worker，Worker 会保存最近一份。摘要里写明数据读取的时间，避免离开几天后角色仍把旧数据当成「昨晚」。

### 开关

两个开关可以分别关闭：

- **健康数据发给模型**：总开关，关掉后本地和云端都不带。开启时说明数据会发给 API 设置里配置的服务商，这是审核规则 5.1.2(i) 要求的单独同意。
- **云端生成也带健康数据**：关掉后，快照不再携带健康摘要，Worker 上已保存的那份同时删掉；本地请求照常带。这时云端生成和本地的差别由用户自己选择，落地时在 amsg2 总纲的差异登记里写上这一条。
