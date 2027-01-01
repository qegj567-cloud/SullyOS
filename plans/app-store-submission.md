# App Store 提审材料

App Store Connect → Sully · 糯米机 → 配信（Distribution）里要填的内容。TestFlight 的那份见 [`ios-testflight-submission.md`](./ios-testflight-submission.md)，取舍与依据见 [`docs/ios-package.md`](../docs/ios-package.md)。

## 构建

给 App Store 的构建用 `VITE_IOS_STORE=1` 打（`pnpm build:ios:store`），不带自定义 App；装上后设置页底部的平台显示「iOS」，TestFlight 构建显示「iOS TF」，提交前据此核对选对了构建。

## App 隐私

| 数据类型 | 用途 | 关联身份 | 来源 |
|---|---|---|---|
| 用户 ID | App 功能 | 是 | 大陆连接中转的 Discord 账号 |
| 产品交互 | 分析 | 否 | 使用统计的事件与页面访问 |
| 其他使用数据 | 分析 | 否 | 使用统计的设置与规模快照 |
| 粗略位置 | 分析 | 否 | 使用统计按截断后的 IP 推出的国家 |
| 其他诊断数据 | 分析 | 否 | 使用统计里的故障类事件 |

五类都不用于跟踪。与 `ios/App/App/PrivacyInfo.xcprivacy` 是同一份，改一处要改另一处。不申报的几类及理由见 [`docs/ios-package.md`](../docs/ios-package.md#提审需要的材料)。

隐私政策网址填 `https://friedsully.com/?legal=privacy`，页面右上角可切换英文。

## App Review 信息

- 「需要登录」不勾选。
- 联系人姓名、电话、邮箱与 TestFlight「测试信息」页里的一致。
- 备注（英文，上限 4000 字符）：

```
Sully · 糯米机 is a "virtual phone" role-play app for adults. Users chat with AI characters they set up themselves. There is no account. Chat history stays on the device. The app does not provide an AI model: replies come from a model provider the user configures with their own API key. The interface is in Simplified Chinese; labels are quoted below with translations.

Age: 18+. On first launch the user must confirm they are 18 or older and accept the Terms and Privacy Policy before the app opens. In Australia the app also asks iOS for the declared age range (Declared Age Range API) and opens only for confirmed adults.

How to review without an API key (Demo Mode):
1. Complete the first-launch confirmation and close the notices.
2. Open 设置 (Settings) > API 配置 (API Settings) > 对话 (Chat) and tap 开启 (Enable) on the 演示模式 (Demo Mode) row. Chat and most mini apps then show prepared sample content. It is produced on the device with no network request and is labeled as sample content, not AI output.
3. Open Message, choose the built-in character "Sully", type a message and tap Send. Then tap the lightning button at the top right to make the character reply. Sending only posts your message; the lightning button asks for the reply.
4. Demo Mode also covers 电话 (Call), 见面 (Date), 群聊 (Group Chat), 小小窝 (Room) and most other mini apps. Features that need a separate service from the user (text-to-speech, image recognition, vector memory, ordering) have no sample and say so.
5. To leave, tap 退出演示 (Exit Demo) on the same row.

Consent before data is sent to a model provider (5.1.2(i)): the first time content would be sent to a provider, the app shows a sheet naming the provider's domain and what will be sent, and sends nothing unless the user agrees. Consent is per provider and can be withdrawn in 设置 > 模型服务商 (Model Providers). Demo Mode sends nothing, so the sheet does not appear there. To see it: exit Demo Mode, enter any address (for example https://api.example.com/v1), any key and any model name in the Chat API form, then send a message and tap the lightning button.

AI disclosure: the chat input shows 回复由 AI 生成 (Replies are AI-generated).

Crisis support: when a message the user types expresses self-harm intent, the app shows a card with crisis helplines for the user's App Store region. Detection is on-device; the message is not uploaded for this. Details: 设置 > 心理援助 (Crisis Support).

Content: characters and chats are private to the device. The only shared content is a library of visual themes, which we review before publishing and which has a report option. There is no public feed or user-to-user messaging. This build does not install or run third-party mini apps.

Apple Health (read-only, optional): the app reads sleep, steps, active energy and workouts so users can review them in 生活记录 (Life Record) and characters can encourage better rest and exercise. To try it: 生活记录 > 锻炼 (Exercise) or 睡眠 (Sleep) > 连接 (Connect) on the Apple 健康 row. Health data is never written to HealthKit, stored in the app or its backups, sent to us, or used for advertising or analytics. Sharing a short daily text summary with a character is off by default and has its own consent dialog naming the recipient: the user's model provider and, if the optional backend is on, the user's own server.

Ordering mini apps (McDonald's, Luckin Coffee) connect to each brand's official open platform with a token the user applies for. Purchases are physical goods. The app is free and has no in-app purchases.

Notifications: scheduled character messages come from the user's own self-hosted backend and are delivered through APNs. This cannot be shown in Demo Mode. Permission is requested only when a feature needs it.

Diagnostics: 设置 > 关于 (About) > 调试工具 (Debug Tools) opens a troubleshooting panel for the current session only.
```

备注里的操作路径随界面改动核对：演示模式的入口、发送后点闪电生成回复、「模型服务商」「心理援助」两个设置项。

## App 信息

- 副标题：`装在手机里的虚拟手机`
- 类别：主要「娱乐」，次要「生活」
- 内容版权：选「是，应用包含、显示或访问第三方内容，并拥有必要的权利」。指的是随应用分发或展示的他人作品有合法授权：表情符号图与 Live2D 核心库按各自许可分发，装扮库作品由作者在用户协议中授权，点单走品牌的官方开放平台
- 年龄分级问卷，算出来是 18+：

| 题目 | 答案 |
|---|---|
| 家长控制、年龄确认 | 否 |
| 不受限的网页访问、社交媒体、用户间消息、位置共享、广告 | 否 |
| 用户生成内容 | 是（装扮库） |
| 粗俗语言、恐怖主题、烟酒药物 | 偶尔 |
| 约会与恋爱（含与虚拟伴侣的恋爱或性向互动） | 是 |
| 医疗或治疗信息 | 无 |
| 健康或养生话题 | 是（生活记录） |
| 成人或暗示性主题 | 频繁 |
| 性内容或裸露 | 偶尔 |
| 露骨的性内容与裸露 | 无 |
| 卡通或幻想暴力、写实暴力、武器 | 偶尔 |
| 长时间的血腥或施虐暴力 | 无 |
| 模拟赌博、竞赛、赌博、开箱 | 无 / 否 |

## 版本页文案（简体中文）

宣传文本：

```
与自己设定的 AI 角色聊天、通话、见面。数据保存在本机，模型服务自备，未接入时可用演示模式体验。
```

描述：

```
糯米机是一部装在手机里的虚拟手机。你可以创建或导入自己的 AI 角色，与角色私聊、通话、见面、群聊，一起听歌、写日记、布置小屋。

【需自备模型服务】
应用本身不提供 AI 模型。角色的回复由你自行配置的模型服务商生成，接口费用由你与服务商结算。尚未接入时，可在「设置 → API 配置 → 对话」开启演示模式，通过固定的示例内容体验大部分功能。

【数据保存在本机】
无需注册账号。聊天记录、角色设定与记忆保存在设备上，可随时导出备份。首次向某一模型服务商发送内容前，应用会显示接收方并征得你的同意。

【主要功能】
· 私聊与群聊：文字、表情与图片，支持长期记忆与世界书
· 电话与见面：语音通话，以及带立绘的面对面互动
· 小小窝与家园：布置房间，与角色的 Q 版形象相处
· 生活记录：饮食、运动、睡眠与记账，可选读取 Apple 健康数据（只读）
· 时光契约与日程：待办、纪念日与角色的每日日程
· 自习室、跑团、交换日记、写歌等多种玩法
· 外观自定义：壁纸、图标、聊天气泡与主题
· 主动消息：角色在约定的时间发来消息（需自行部署后端）

【使用须知】
仅面向年满 18 周岁的用户。角色的回复由 AI 生成，可能不准确，不构成医疗、法律或财务建议。

应用完全免费，没有内购与订阅。
```

- 关键词：`AI,角色扮演,聊天,虚拟手机,陪伴,虚拟角色,语音通话,日记,记忆,养成,跑团,自习,记账,本地存储,自定义,AI角色`
- 技术支持网址：`https://friedsully.com/?legal=terms`（页面顶部有联系邮箱）
- 版权：`2026 糯米机开发组`
- 截图：后台必填的是「带灵动岛的 iPhone（中型显示屏）」一栏，收 1206×2622 或 1179×2556；这一栏的图会用于所有 iPhone 尺寸。用商店构建在 6.9 英寸模拟器（1320×2868）里开演示模式拍，再等比缩到 1206×2622。六张：桌面、私聊、见面、3D 家园、造型间、生活记录。应用只支持 iPhone，不需要 iPad 截图。
- 发布方式：选「手动发布此版本」，审核通过后不自动上架。

## 价格与销售范围

- 价格：免费。
- 销售范围：日本、香港、澳门、台湾、新加坡、马来西亚、加拿大、新西兰、韩国。
- 「在搭载 Apple 芯片的 Mac 上提供」「在 Apple Vision Pro 上提供」两项不勾选：没有在这两种设备上验证过。
- 加地区之前先看下面几条。

## 加地区之前


销售范围含美国时，先完成 [`docs/in-use-notices.md`](../docs/in-use-notices.md#上架美国区之前要做的) 里的待办；含澳大利亚时，先在真机上确认年龄信号，见 [`docs/age-signal.md`](../docs/age-signal.md)；含法国时，先补加密声明，见 [`docs/ios-package.md`](../docs/ios-package.md#提审需要的材料)。
