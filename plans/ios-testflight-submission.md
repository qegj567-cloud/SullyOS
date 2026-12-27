# iOS TestFlight 提审材料

App Store Connect → 糯米机 → TestFlight 里要填的内容，照抄即可。取舍与依据见 [`docs/ios-package.md`](../docs/ios-package.md)。

App Store Connect 里的 App 名称是「Sully · 糯米机」（商店名称全局唯一），手机主屏显示的仍是「糯米机」。

## 提交前

1. 先建一个内部测试组，把构建发给内部组，真机装上后确认：
   - 进聊天时顶栏没有红色「查看报错」按钮（模拟器里未签名包会亮，正式签名包预期不亮）；
   - 主动消息通知走生产环境能收到（TestFlight 包的推送令牌属于生产环境）。
2. 再建外部测试组，加入构建，填下面的内容后点「提交审核」。同一版本第一个构建要完整审核，之后的构建可能免审。

## Test Information

- **Beta App Description**：见下
- **Feedback Email**：`legal@yukine.cc`
- **Privacy Policy URL**：`https://friedsully.com/?legal=privacy`
- **Marketing URL**：留空
- **Beta App Review Information**：联系人姓名、电话（带 + 号的国际格式）、邮箱按实际填写；Sign-in required 不勾选

### Beta App Description

```
糯米机是一个装在手机里的虚拟手机：和你自己设定的 AI 角色私聊、打电话、见面、群聊，一起听歌、写日记、布置小屋。角色的回复由你自己配置的 AI 模型服务生成，聊天内容保存在本机。

本测试版仅面向成年用户，首次启动时需确认已满 18 周岁。
```

### What to Test（加构建时填）

```
首个内测版。请重点试：私聊与电话、见面、群聊、小小窝；主动消息的系统通知；本地音乐导入与后台播放；备份导出与导入。遇到问题在 TestFlight 里截图反馈即可。
```

### Review Notes（审核备注，英文）

```
Nuomiji is a "virtual phone" role-play app. Users chat with AI characters they configure themselves. The app does not require an account, and chats are not stored on our servers: chat history stays on the device, and AI replies come from a model provider that the user configures with their own API key.

Age: the app is for adults (18+). On first launch, users must confirm they are 18 or older and accept the Terms and Privacy Policy before the app opens.

How to review without an API key (Demo Mode):
1. Complete the first-launch confirmation and close the notices.
2. Open Settings > API 配置 (API Settings) > 对话 (Chat) and tap 开启 (Enable) on the 演示模式 (Demo Mode) row. A built-in demo model then answers on the device, with no network request.
3. Open the Message app, choose the built-in character "Sully", type a message and tap Send. Then tap the lightning button at the top right of the chat to generate the character's reply. Sending only posts your message; the lightning button asks the character to reply.
4. Demo Mode also works in 电话 (Call), 见面 (Date), 群聊 (Group Chat) and 小小窝 (Room). Demo replies are fixed sentences that explain how to connect a real model. Some other mini apps need a real model and will say so.
5. To leave Demo Mode, tap 退出演示 (Exit Demo) on the same row.

Distribution: this beta is shared through a public TestFlight link posted in our Discord community. Age is confirmed by the user on first launch (see "Age" above). The in-app "Usage & License" notice refers to that community.

Diagnostics: Settings > 关于 (About) > 调试工具 (Debug Tools) opens a diagnostics panel for troubleshooting (logs and connection switches). It stays open only for the current session.

Apple Health (HealthKit, read-only, optional): the app reads sleep, steps, active energy and workouts so users can review them in 生活记录 (Life Record), and so their companion character can encourage better rest and exercise. To try it: open 生活记录 > 锻炼 (Exercise) or 睡眠 (Sleep) and tap 连接 (Connect) on the Apple 健康 (Apple Health) row. Health data is read on demand and is never written to HealthKit, saved in the app's local storage or backups, stored in iCloud, sent to us, or used for advertising or analytics.
Sharing with a character is off by default. If the user turns on 发给角色 (Share with characters) in the card's 设置 (Settings), a separate consent dialog states which data is sent and names the recipient: the AI model provider the user configured. Only a short text summary for the day is sent, never raw samples. If the user also runs their own backend for scheduled messages, the summary is stored there too, with its own switch. Users can turn sharing off at any time.

Ordering mini apps (McDonald's, Luckin Coffee): these connect to each brand's official open platform with a token the user applies for. Purchases are physical goods.

Notifications: scheduled character messages are sent through the user's own self-hosted backend and delivered with Apple Push Notification service. This needs the user's own backend and cannot be shown in Demo Mode. Notification permission is requested only when the user turns on or uses a feature that needs it.
```

审核备注上限 4000 字节，上面这段约 3.3 KB。
