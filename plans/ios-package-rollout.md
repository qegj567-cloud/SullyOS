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
- 聊天输入框的 AI 标识、自伤求助卡片、连续使用提醒（`docs/in-use-notices.md`）。
- iOS 原生配置：权限用途说明、后台音频、简体中文本地化、隐私清单；通知权限改为用到时申请。
- iOS 安装包里的文案：推送推荐 Bark，去掉其他平台与浏览器专属的说法，外观预设的显示名不用第三方商标，停用功能的残留字样。
- 本地音乐的使用统计、无歌手时的提示词写法、收歌单时的提示。
- Sully-11 手册补本地音乐、关于、使用提醒，以及 iOS 安装包里没有的功能。

## 下一步

### 待确认

- 隐私政策里需要核实的事实：网易云上游接口实例由谁运营。
- 出口合规：`ITSAppUsesNonExemptEncryption` 是否声明（安装包里有 pdf.js、zip.js 自带的标准加密实现）。

### 之后

- 原生推送（APNs），在首个内测版本之前完成，单独实施。完成时把设置页推荐 Bark 的文案、Sully-11 手册的推送说明、隐私政策的推送部分一并改掉。
- 审核演示入口（假模型）。
- 首次用 Xcode 编译并装机，过 `docs/ios-package.md` 的真机验证清单。

### TODO

- `utils/activeMsgClient.ts` 里云端数据解不开时的提示仍指向已移除的「清空云端数据」按钮，定好新的恢复路径后改文案。
- 状态栏报错里少数文案在 iOS 包里仍带浏览器字样（`utils/errorSelfCheck.ts`、`utils/networkFailureDiagnosis.ts` 的中转报错）。这两个文件与 Worker 共用，不能直接按安装包分支。
- 官方中转开放给 iOS 官方包：中转服务端的来源名单加 `capacitor://localhost` 并重新部署，隐私清单与隐私标签补用户标识。
- Sully-11 不知道用户在哪个平台，问到 iOS 包里没有的功能时只能答「iOS 安装包里没有」。把平台写进它的提示词或设置摘要。

## 等外部条件

- 苹果开发者账号可用后：真机读一次原生插件返回的团队编号，与账号一致后登记到 `utils/deploymentSource.ts`；在 Xcode 里签名装机。登记之前 iOS 包按非官方处理，不上报统计，不能用官方中转。
- iOS 包的内置剧情预设：等去掉敏感条目的版本。
