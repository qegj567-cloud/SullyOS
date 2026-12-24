# TIAO-Capacitor：AMSG2 Android 原生推送

本分支只用于条条自己的 Capacitor Android 构建。`master` 的普通浏览器/PWA 构建默认
没有原生桥：只有 `vite build --mode capacitor` 读取 `.env.capacitor` 后，才动态加载
`utils/nativeAmsgPush.ts`。

实际的原生壳保留在 `D:\CHICK\CHICK2`。不要再把整份 SullyOS 源码复制覆盖过去；这样
容易覆盖 CHICK2 中的图标、原生配置和其他本地改动。专用脚本只替换可再生成的 `dist`，
再同步 Capacitor 插件并构建 APK。

## Firebase

1. 在 Firebase 项目中添加 Android App，包名必须是 `com.aetheros.simulator`。
2. 下载 `google-services.json`，放到
   `D:\CHICK\CHICK2\android\app\google-services.json`。
   该文件已被 Android `.gitignore` 排除，不提交。
3. 在项目设置 → 服务账号创建一个服务账号密钥 JSON。不要提交这份 JSON。

## Cloudflare AMSG Worker

在现有 AMSG Worker 的 Variables and Secrets 增加：

- `FCM_PROJECT_ID`：服务账号 JSON 的 `project_id`。
- `FCM_SERVICE_ACCOUNT_EMAIL`：服务账号 JSON 的 `client_email`。
- `FCM_SERVICE_ACCOUNT_PRIVATE_KEY`：服务账号 JSON 的完整 `private_key`，包含 PEM 头尾。

后三项只有同时存在才启用 FCM。原来的 VAPID 可以继续保留；浏览器订阅仍走 Web Push，
`fcm:<registration-token>` 订阅才走 FCM HTTP v1。

## 构建

```powershell
powershell -ExecutionPolicy Bypass -File scripts\sync-tiao-capacitor.ps1
```

只想同步、不生成 APK 时加 `-SkipAndroidBuild`。生成的 APK 位于：

`D:\CHICK\CHICK2\android\app\build\outputs\apk\debug\app-debug.apk`

私聊录音使用 Capacitor WebView 的麦克风授权。壳的 Manifest 需同时声明 `RECORD_AUDIO` 和 `MODIFY_AUDIO_SETTINGS`，缺少后一项时即使系统显示已允许录音也会被 WebView 拒绝。上述脚本会补齐两项。自定义打包流程在构建 APK 前运行 `scripts/sync-android-microphone.ps1 -WrapperRoot <安卓壳目录>`，并用 `aapt dump permissions` 核对成包。用户需覆盖安装含此修复的 APK。

本分支的 `.env.capacitor` 会为私有 App 预设
`https://amsg.noir2.cc.cd`。首次启动会申请通知权限，随后把 FCM token 登记到该 AMSG
Worker。普通生产构建不会包含这个地址。

## 隔离保证

- `VITE_AMSG_NATIVE_PUSH` 默认不存在时，不加载 `@capacitor/push-notifications` 动态模块。
- Worker 默认地址也只在 `VITE_AMSG_NATIVE_PUSH=true` 的 Capacitor 构建中读取。
- 没有本地 FCM token 时，`ActiveMsgClient` 完整沿用原 Web Push 登记路径。
- Worker 对普通 `https://...` PushSubscription 完整委托原 Web Push 发送器。
- 只有 endpoint 以 `fcm:` 开头才读取 FCM Secrets 并请求 Google FCM。

## 键盘（给打包电脑）

网页从 `@capacitor/keyboard` 的弹出、收起事件得知键盘是否弹着和键盘高度，不需要新的 Java 代码，也不改 Manifest 和权限。壳里要有两样东西：

1. 依赖：在壳目录运行 `pnpm list @capacitor/keyboard`，没有就 `pnpm add @capacitor/keyboard@^6`（与壳的 Capacitor 主版本一致）。
2. 配置：壳的 `capacitor.config.json` 里 `plugins.Keyboard.resizeOnFullScreen` 为 `true`（与源码根目录那份相同），隐藏状态栏的全屏模式下窗口才会随键盘变矮。

有改动时照常 `cap sync android` 再构建 APK；两样都已经有的壳，照常发版即可。没有这个插件的安装包按窗口高度判断键盘，仍可使用。

真机检查：横屏打开私聊点输入框，顶栏收起、输入栏贴着键盘上沿；收起键盘后顶栏回来；开着键盘来回转屏、分屏拖动大小、切到后台再回来，底部都不留空白。

## 桌面图标

外观里切换安卓桌面图标需要壳里的 LauncherIcon 插件和两个 activity-alias，接入步骤见 [`android-launcher-icon.md`](./android-launcher-icon.md)。

## 应用显示名称

应用统一显示为 `SullyOS·糯米机`。根目录 `capacitor.config.json` 的 `appName` 是原生打包名称；同步脚本会调用 `scripts/sync-native-app-name.mjs`，将外部 CHICK2 包装工程的 Capacitor `appName`、Android `app_name` 与 `title_activity_main` 一起更新。包名、appId 和 URL scheme 保持不变。此操作随下次 APK 构建生效，不会靠网页更新改写已安装 APK 的系统标签。

网页标题与 Apple 主屏名称在 `index.html`；两套静态 PWA manifest 的 name / short_name 与 `metadata.json` 一致。自定义图标生成的动态 manifest 从 metadata 读取名称，避免旧清单缓存带回旧名字。start_url、scope 与 manifest 地址保持不变。

## 时光契约系统闹钟（给打包电脑）

拉到本次代码后需要重新编译 APK。现有同步脚本已接入原生闹钟插件；自定义打包流程必须先运行 `node scripts/sync-native-system-alarm.mjs <安卓壳目录>`，只更新网页不能启用。完整接入、接口限制和真机验收见 [Android 系统闹钟](android-system-alarm.md)。
