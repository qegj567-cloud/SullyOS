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
- 联系人姓名、电话、邮箱按实际填写。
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

Apple Health (read-only, optional): the app reads sleep, steps, active energy and workouts for 生活记录 (Life Record). To try it: 生活记录 > 锻炼 (Exercise) or 睡眠 (Sleep) > 连接 (Connect) on the Apple 健康 row. Health data is never written to HealthKit, stored in the app or its backups, sent to us, or used for advertising or analytics. Sharing a short daily text summary with a character is off by default and has its own consent dialog naming the recipient (the user's model provider).

Ordering mini apps (McDonald's, Luckin Coffee) connect to each brand's official open platform with a token the user applies for. Purchases are physical goods. The app is free and has no in-app purchases.

Notifications: scheduled character messages come from the user's own self-hosted backend and are delivered through APNs. This cannot be shown in Demo Mode. Permission is requested only when a feature needs it.

Diagnostics: 设置 > 关于 (About) > 调试工具 (Debug Tools) opens a troubleshooting panel for the current session only.
```

备注里的操作路径随界面改动核对：演示模式的入口、发送后点闪电生成回复、「模型服务商」「心理援助」两个设置项。

## 版本页其余必填项

截图、描述、关键词、技术支持网址、版权、年龄分级问卷、价格与销售范围、构建。年龄分级按 18+ 填，问卷里勾选「恋爱或性向虚拟伴侣」。销售范围含美国时，先完成 [`docs/in-use-notices.md`](../docs/in-use-notices.md#上架美国区之前要做的) 里的待办；含澳大利亚时，先在真机上确认年龄信号，见 [`docs/age-signal.md`](../docs/age-signal.md)；含法国时，先补加密声明，见 [`docs/ios-package.md`](../docs/ios-package.md#提审需要的材料)。
