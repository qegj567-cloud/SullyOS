# iOS 安装包 · 实施进度

取舍与原因见 [`docs/ios-package.md`](../docs/ios-package.md)，这里只记做到哪一步、下一步怎么分工。

## 已完成

- `ios/` 原生工程（Capacitor 6，CocoaPods），显示名「糯米机」，包名 `com.friedsully.os`。
- 公式库、截图库随包分发；Live2D 核心库由 `scripts/fetch-live2d-core.mjs` 在构建时下载。
- 原生包参与使用统计（直发），首次告知弹窗。
- 内置剧情预设的成年限定；搜索摘要只保留文字和加粗。
- 内置角色 Sully 的人设；外部充值引导文案。

## 下一步

按「同一轮里每个文件只归一个人改」分轮。`components/PhoneShell.tsx`、`apps/Settings.tsx`、`docs/analytics.md` 是最容易撞的三个文件。

### 第一轮（互不重叠，可并行）

| 任务 | 归它改的文件 |
|---|---|
| 功能开关模块 `utils/iosPackage.ts` 与 `build:ios` 脚本 | 先单独建好，其余任务都依赖它 |
| 关闭：小红书（自由活动、图库、设置段、聊天指令）、打赏五个入口 | `constants.tsx`、`apps/Settings.tsx`、`context/OSContext.tsx` 的 `openApp`、小红书与打赏相关组件 |
| 关闭：邮局与诗集、微博接入、美化投稿（装扮库补举报入口）、主屏图标编辑器 | `apps/VRWorldApp.tsx`、`utils/vrWorld/`、`apps/FriendFeed*`、`components/appearance/`、`components/share/`、`apps/Appearance.tsx` |
| 官方包识别（团队编号 + 包名的原生插件），统计只对官方包生效 | `ios/`、`utils/deploymentSource.ts`、`utils/analytics.ts`、`components/PhoneShell.tsx`、`docs/analytics.md`、`docs/deployment-notice.md` |
| 高德定位改为直接取 JSON | `utils/amapUserLocation.ts`、`docs/user-location.md` |
| 本地音频导入；iOS 包里网易云音源不生效 | `context/MusicContext.tsx`、`apps/music/`、音乐 App 入口 |
| 盘点各官方后端收到、存下、记录了什么（只读，供隐私政策用） | 无 |

关闭类任务的共同要求：从网页版导入的备份里可能带着已开启的配置，iOS 包里也必须不生效，所以开关要落在「这个功能是否启用」的判定处，不能只藏界面。

### 第二轮

- 首次启动确认页（新用户，全平台）、隐私政策与用户协议页面。运营方署名「糯米机开发组」，联系方式 `legal@yukine.cc`。
- 自伤求助卡片、内置主题输入框的 AI 标识、设置里的反馈入口、连续使用 2 小时弹窗提醒（默认开，可关）。
- iOS 上的文案（推送推荐 Bark、去掉安卓与浏览器专属说法、真实商标名）、`Info.plist` 权限说明、`PrivacyInfo.xcprivacy`、通知权限改为用到时申请。
- Sully-11 手册里 iOS 包不带的功能。

### 之后

- 审核演示入口（假模型）。
- 首次用 Xcode 编译并装机，过 `docs/ios-package.md` 的真机验证清单。
- 原生推送（APNs），单独实施。

## 等外部条件

- 苹果开发者账号可用后：登记团队编号（官方包识别用）、在 Xcode 里签名装机。
- iOS 包的内置剧情预设：等去掉敏感条目的版本。
