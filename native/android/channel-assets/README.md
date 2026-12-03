# 安卓双通道资源去重

双通道 APK 的两个 Vite 产物分别放在壳工程的 `app/src/main/assets/public/` 和 `public/canary/`。每次发布都从干净的两份构建产物准备输入。

两通道共用一个原生清单。自定义打包流程在 Gradle 构建前运行 `scripts/sync-android-microphone.ps1 -WrapperRoot <安卓壳目录>`，为 WebView 录音声明 `RECORD_AUDIO` 和 `MODIFY_AUDIO_SETTINGS`。

双通道共用原生沉浸模式。自定义打包在编译前执行 `node scripts/sync-native-immersive.mjs <安卓壳目录>`。安装后检查启动、返回相机或文件选择器、边缘滑动临时唤出系统栏，以及输入法弹出和收起。

同行的 MiniMax 本机视频转换由两通道共用一份原生插件。标准打包脚本会复制并注册 CompanionVideo，加入 Media3 Transformer 依赖。自定义打包流程请在 Gradle 构建前执行 `node scripts/sync-native-companion-video.mjs <安卓壳目录>` 并重新编译 APK。可用只有 WebM 录制能力的 WebView 验证：在同行选 MiniMax、打开镜头、等待首段摘要，再关闭镜头检查录制与转换停止。

将本目录的 `channel-assets.gradle` 复制到壳工程的 `android/app/`，在应用模块的 `build.gradle` 末尾加入 `apply from: 'channel-assets.gradle'`。这个脚本接管默认的 `src/main/assets` 输入。Gradle 为每个变体单独生成打包目录，保留原始输入供校验。

将 `main/java` 下的 `ChannelAssetRoutes.java` 复制到壳工程对应包，在 `MainActivity.onCreate` 调用 `super.onCreate(savedInstanceState)` 之前注册：

```java
bridgeBuilder.setRouteProcessor(new ChannelAssetRoutes(getAssets()));
```

构建需要 JDK 17。Gradle 对同相对路径的文件逐字节比较，把完全相同的 canary 文件登记在 APK 的 `assets/channel-assets.json`，仅打入正式版那一份。其余文件各走原路径。Capacitor 继续按请求 URL 处理 MIME、Range、HTML 注入与本地文件桥。

发版时按清单还原两份逻辑文件树，与各自 dist 逐文件校验。再在断网模拟器上从上一版覆盖安装，验证正式版和 canary 能往返、读取已有聊天与设置，并从两个通道各自的原地址加载模型。
