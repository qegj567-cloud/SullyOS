# TIAO-Capacitor：安卓安装包的打包与原生推送

安卓安装包由 `vite build --mode capacitor` 构建，读取 `.env.capacitor`；普通浏览器/PWA 构建不读这份文件。
iOS 包也读它，改动其中的变量会同时影响两边，iOS 单独覆盖的几项见 `package.json` 的 `build:ios`。

实际的原生壳保留在 `D:\CHICK\CHICK2`。不要再把整份 SullyOS 源码复制覆盖过去；这样
容易覆盖 CHICK2 中的图标、原生配置和其他本地改动。专用脚本替换可再生成的 `dist`，按下文「构建」的清单
更新壳里的几处原生文件，再同步 Capacitor 插件并构建 APK。

## 系统推送

安卓包经 UnifiedPush（如 ntfy）接收标准加密的 Web Push，不使用 Firebase。启动时加载
`utils/unifiedPushRuntime.ts`，挂监听、取积压消息，订阅地址变过就补登记，不申请通知权限；用户开启推送时才申请，
取得订阅后登记到用户自己的 Worker，没有安装 ntfy 时会提示安装。收件桥的原生源码和接入要求见
[`native/android/amsg-push/README.md`](../native/android/amsg-push/README.md)，没有同步脚本，打包前要在壳里手动核对。

安装包不预设 Worker 地址（`.env.capacitor` 的 `VITE_AMSG_DEFAULT_WORKER_URL` 为空），由用户自行填写或一键部署。

## FCM（现有安装包不使用）

仓库里保留了 FCM 的客户端（`utils/nativeAmsgPush.ts`）和 Worker 发送代码。现有的安卓包和 iOS 包都不走这条：
安卓固定走 UnifiedPush，iOS 走 [APNs 转发点](./ios-native-push.md)。要启用 FCM，除了下面两组配置，
还要改 `appEntry.tsx` 与 `utils/activeMsgClient.ts` 里的平台判断。

### Firebase

1. 在 Firebase 项目中添加 Android App，包名必须是 `com.aetheros.simulator`。
2. 下载 `google-services.json`，放到
   `D:\CHICK\CHICK2\android\app\google-services.json`。
   该文件已被 Android `.gitignore` 排除，不提交。
3. 在项目设置 → 服务账号创建一个服务账号密钥 JSON。不要提交这份 JSON。

### Cloudflare AMSG Worker

在现有 AMSG Worker 的 Variables and Secrets 增加：

- `FCM_PROJECT_ID`：服务账号 JSON 的 `project_id`。
- `FCM_SERVICE_ACCOUNT_EMAIL`：服务账号 JSON 的 `client_email`。
- `FCM_SERVICE_ACCOUNT_PRIVATE_KEY`：服务账号 JSON 的完整 `private_key`，包含 PEM 头尾。

三项只有同时存在才启用 FCM。原来的 VAPID 可以继续保留；浏览器订阅仍走 Web Push，
`fcm:<registration-token>` 订阅才走 FCM HTTP v1。

## 构建

```powershell
powershell -ExecutionPolicy Bypass -File scripts\sync-tiao-capacitor.ps1
```

只想同步、不生成 APK 时加 `-SkipAndroidBuild`。生成的 APK 位于：

`D:\CHICK\CHICK2\android\app\build\outputs\apk\debug\app-debug.apk`

私聊录音使用 Capacitor WebView 的麦克风授权。壳的 Manifest 需同时声明 `RECORD_AUDIO` 和 `MODIFY_AUDIO_SETTINGS`，缺少后一项时即使系统显示已允许录音也会被 WebView 拒绝。上述脚本会补齐两项。自定义打包流程在构建 APK 前运行 `scripts/sync-android-microphone.ps1 -WrapperRoot <安卓壳目录>`，并用 `aapt dump permissions` 核对成包。用户需覆盖安装含此修复的 APK。

脚本会改动壳里的下列原生文件，在壳里对它们有本地改动时先提交。自定义打包流程要在构建 APK 前逐个运行，少一步就缺对应的功能：

| 脚本 | 功能 | 改动的文件 |
|---|---|---|
| `sync-android-microphone.ps1` | 录音权限 | `AndroidManifest.xml` |
| `sync-native-app-name.mjs` | 应用显示名称 | `capacitor.config.json`、`strings.xml` |
| `sync-native-immersive.mjs` | 隐藏状态栏的全屏模式 | `MainActivity.java`、一份 Java 源码 |
| `sync-native-system-alarm.mjs` | 时光契约的系统闹钟 | `AndroidManifest.xml`、`MainActivity.java`、一份 Java 源码 |
| `sync-native-companion-video.mjs` | 同行的本机视频转换 | `MainActivity.java`、`build.gradle`、一份 Java 源码 |
| `sync-native-desktop-pet.mjs` | 放到手机桌面的桌宠 | `AndroidManifest.xml`、`MainActivity.java`、`build.gradle`、数份 Java 源码 |

都在 `scripts/` 下；`.mjs` 用 `node scripts/<脚本> <安卓壳目录>` 运行。同一个 APK 里同时装正式版和 canary 时，另见 [`native/android/channel-assets/README.md`](../native/android/channel-assets/README.md)。

## 隔离保证

- `VITE_AMSG_NATIVE_PUSH` 不为 `true` 时，启动不加载 `utils/unifiedPushRuntime.ts` 和 `utils/nativeAmsgPush.ts`，也不读本地 FCM token。
- Worker 默认地址也只在 `VITE_AMSG_NATIVE_PUSH=true` 的 Capacitor 构建中读取。
- `ActiveMsgClient` 登记推送时，用户选了第三方推送（WxPusher / Bark / MeoW）就用第三方；没选时，有 FCM token 用 FCM，iOS 包用 APNs 转发点，安卓包用 UnifiedPush，其余是浏览器 Web Push。
- Worker 对普通 `https://...` PushSubscription 完整委托原 Web Push 发送器；格式符合 APNs 转发点的地址只发显示用的精简内容，静默类不发，见 [`ios-native-push.md`](./ios-native-push.md)。`wxpusher:`、`bark:`、`meow:` 开头的走第三方推送。
- 只有 endpoint 以 `fcm:` 开头才用 FCM Secrets 请求 Google FCM。Worker 的配置自检也会检查三项是否齐全。

## 键盘（给打包电脑）

网页从 `@capacitor/keyboard` 的弹出、收起事件得知键盘是否弹着和键盘高度，不需要新的 Java 代码，也不改 Manifest 和权限。壳里要有两样东西：

1. 依赖：在壳目录运行 `pnpm list @capacitor/keyboard`，没有就 `pnpm add @capacitor/keyboard@^6`（与壳的 Capacitor 主版本一致）。
2. 配置：壳的 `capacitor.config.json` 里 `plugins.Keyboard.resizeOnFullScreen` 为 `true`（与源码根目录那份相同），隐藏状态栏的全屏模式下窗口才会随键盘变矮。

有改动时照常 `cap sync android` 再构建 APK；两样都已经有的壳，照常发版即可。没有这个插件的安装包按窗口高度判断键盘，仍可使用。

真机检查：横屏打开私聊点输入框，顶栏收起、输入栏贴着键盘上沿；收起键盘后顶栏回来；开着键盘来回转屏、分屏拖动大小、切到后台再回来，底部都不留空白。

## 桌面图标

外观里切换安卓桌面图标需要壳里的 LauncherIcon 插件和两个 activity-alias，接入步骤见 [`android-launcher-icon.md`](./android-launcher-icon.md)。

## 应用显示名称

安卓安装包与网页统一显示为 `SullyOS·糯米机`；iOS 安装包的名称在 `ios/App/App/Info.plist` 单独设置。根目录 `capacitor.config.json` 的 `appName` 是原生打包名称；同步脚本会调用 `scripts/sync-native-app-name.mjs`，将外部 CHICK2 包装工程的 Capacitor `appName`、Android `app_name` 与 `title_activity_main` 一起更新。包名、appId 和 URL scheme 保持不变。此操作随下次 APK 构建生效，不会靠网页更新改写已安装 APK 的系统标签。

网页标题与 Apple 主屏名称在 `index.html`；两套静态 PWA manifest 的 name / short_name 与 `metadata.json` 一致。自定义图标生成的动态 manifest 从 metadata 读取名称，避免旧清单缓存带回旧名字。start_url、scope 与 manifest 地址保持不变。

## 时光契约系统闹钟（给打包电脑）

拉到本次代码后需要重新编译 APK。现有同步脚本已接入原生闹钟插件；自定义打包流程必须先运行 `node scripts/sync-native-system-alarm.mjs <安卓壳目录>`，只更新网页不能启用。完整接入、接口限制和真机验收见 [Android 系统闹钟](android-system-alarm.md)。
