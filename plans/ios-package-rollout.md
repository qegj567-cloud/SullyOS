# iOS 安装包 · 实施进度

取舍与原因见 [`docs/ios-package.md`](../docs/ios-package.md)，这里只记做到哪一步、下一步怎么分工。

## 已完成

- `ios/` 原生工程（Capacitor 6，CocoaPods），显示名「糯米机」，包名 `com.friedsully.os`。
- 公式库、截图库随包分发；Live2D 核心库由 `scripts/fetch-live2d-core.mjs` 在构建时下载。
- 原生包参与使用统计（直发），首次告知弹窗。
- 内置剧情预设的成年限定；搜索摘要只保留文字和加粗。
- 内置角色 Sully 的人设；外部充值引导文案。
- 功能开关 `utils/iosPackage.ts` 与打包命令 `pnpm build:ios`；iOS 工程可编译（模拟器目标、不签名）。
- iOS 包不带的功能已逐项停用：小红书、打赏入口、邮局与诗集、微博接入、美化投稿、主屏图标编辑器、网易云音源。闸的位置见 `docs/ios-package.md`。
- 公开装扮库的举报入口；本地音频导入（`docs/local-music.md`）。
- iOS 官方包识别的原生插件；使用统计只对官方原生包上报。
- 高德地点查询直接取 JSON。
- 出站数据流盘点 `docs/data-flows.md`；数据去向相关的文档与设置页说明已对齐代码。
- 隐私政策与用户协议（`legal/`）、首次启动确认页、设置里的「关于」与网址直达（`docs/legal-consent.md`）。
- 聊天输入框的 AI 标识、自伤求助卡片、连续使用提醒，只在 iOS 安装包里生效（`docs/in-use-notices.md`）。
- iOS 原生配置：权限用途说明、后台音频、简体中文本地化、隐私清单；通知权限改为用到时申请。
- iOS 安装包里的文案：推送推荐 Bark，去掉其他平台与浏览器专属的说法，外观预设的显示名不用第三方商标，停用功能的残留字样。
- 本地音乐的使用统计、无歌手时的提示词写法、收歌单时的提示。
- Sully-11 手册补本地音乐、关于、使用提醒，以及 iOS 安装包里没有的功能。
- 审核演示入口：设置里的「演示模式」，随包的假模型在本机回复（`docs/fake-llm.md`「应用内演示模式」）。
- Sully-11 的设置摘要写明用户当前所在平台。
- iOS 包的内置剧情预设：镜头轴默认停在含蓄档，条目与换档保留（`docs/ios-package.md`「内置剧情预设」）。
- 状态栏报错的诊断文案在 iOS 安装包里不带浏览器字样和浏览器专属建议。
- 原生推送（APNs）的代码：转发点 `worker/apns-relay/`、通知服务扩展、Worker 分支、App 收件与设置页，连同设置页文案、隐私政策的推送部分（`docs/ios-native-push.md`）；通知按通讯通知样式显示角色头像。2026-12-01 Xcode 直装的真机收到推送。
- 官方中转（「大陆连接优化」）开放给官方 iOS 包：中转来源名单加上 iOS 安装包，隐私清单申报「用户 ID」（`docs/ios-package.md`「官方包识别」）。

## 下一步

### 之后

- 首个内测版之后的原生能力（小组件、闹钟、灵动岛等）和更多设备（iPad、Mac、Apple Watch）记在 [`apple-platforms-roadmap.md`](./apple-platforms-roadmap.md)。
- 过 `docs/ios-package.md` 的真机验证清单（2026-12-01 已签名装机，团队编号已在真机读出并登记）。

### TODO

- `utils/activeMsgClient.ts` 里云端数据解不开时的提示仍指向已移除的「清空云端数据」按钮，定好新的恢复路径后改文案。

## 等外部条件

- 2027 年 4 月起上传要求：最低系统版本至少 iOS 15（现在是 13），并用 iOS 27 SDK（Xcode 27）构建。2026-12-01 上传 1.0 (1) 时 App Store Connect 已给出这两条警告。

- 若日后在 App Store 上架（中国大陆以外的地区）：上架地区包含法国时要补法国的加密声明，见 `docs/ios-package.md`「提审需要的材料」的出口合规一条。

- 原生推送真机逐项看完（2026-12-01 真机已收到推送），清单见 `docs/ios-native-push.md`「还没验证的」。
- 屏幕使用时间的分发版权限：2026-12-01 已按团队申请，等审批（Capability Requests 里变成 Assigned）。通过后在各包名上打开这项能力，见 `docs/ios-screen-time-health.md`。审批期间用开发版权限在真机上开发，先验证通知服务扩展能否直接上锁。
