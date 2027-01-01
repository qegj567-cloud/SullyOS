# 自动备份（iOS 安装包）

iOS 安装包每隔一段时间，把一份整合备份不出声地写进 App 自己的「文稿」文件夹（`Documents/自动备份`），只留最近几份。用户在「文件」App 里能看到这些 ZIP，要恢复时走原来的「导入备份」选它即可。改自动备份的触发、写文件、保留份数、设置界面，或者改 iOS 包的存储相关原生能力前先读这一份。

这一版只做 iOS。页面那头按「换一个原生插件就能用」的方式写，安卓以后补插件即可，见文末「没做的」。

## 为什么要写到原生文件夹

Capacitor 的数据（IndexedDB、localStorage、OPFS）全在 WKWebView 的网站数据里（`Library/WebKit/WebsiteData`），由 WebKit 按网页规则管，不按 App 容器的规则管。

| 存放位置 | 谁会删它 |
|---|---|
| iOS WKWebView 的网站数据 | `navigator.storage.persist()` 在 WKWebView 应用里永远拿不到，只有主屏网页应用、MDM 管理的域名和私有接口能拿到。读 WebKit 源码，iOS 上被清的风险不大：只有整体配额超限时的 LRU 清理，而且跳过正在用的来源；180 天不活跃清理对非浏览器 App 关闭；ITP 不管 `localhost`。但 Capacitor 文档要求把它当成随时可能消失的存储，真机上也没验证过。另外页面来源（协议、主机名）一变，等于整个换了一个网站，数据同样「消失」 |
| 安卓 System WebView 的网站数据 | `persist()` 永远被拒（`aw_permission_manager.cc`）；磁盘可用空间低于 min(2GB, 10%) 时按 LRU 清网站数据，确有用户中招（super-productivity #7901） |
| App 容器里的 `Documents` | 只有卸载 App 时才删 |

所以唯一不会被系统顺手清掉的是原生文件。自动备份就写在那里，默认打开，带全部媒体。

来源：[WebKit 存储策略更新](https://webkit.org/blog/14403/updates-to-storage-policy/)、[Capacitor 存储指南](https://capacitorjs.com/docs/guides/storage)、[super-productivity #7901](https://github.com/super-productivity/super-productivity/issues/7901)、WebKit `NetworkStorageManager.cpp` / `WebsiteDataStore.cpp`、Chromium `android_webview/browser/aw_permission_manager.cc`。

卸载 App 时 `Documents` 一起删，自动备份防不了这种情况；要换手机或删 App，还是要把 ZIP 另存到别处（「文件」里直接拷走即可）。

## 文件在哪、叫什么

- 路径：`Documents/自动备份/SullyOS-自动备份-20261205-093012.zip`，时间是本地时间，精确到秒，文件名的字典序就是时间顺序。
- 「文件」App 里的位置：我的 iPhone › 糯米机 › 自动备份。`Info.plist` 打开了 `UIFileSharingEnabled` 和 `LSSupportsOpeningDocumentsInPlace`，`Documents` 才会出现在这里。
- 文件夹标了 `isExcludedFromBackup`，不进 iCloud 设备备份：里面是整份数据的副本，网页数据库本身已经在设备备份里，再备一份只是白占用户的 iCloud 空间。
- 写的过程中文件名带 `.partial`，写完核对大小并读回核对内容，通过才改成 `.zip`。
- 内容和手动的「整合导出」一样：`exportSystem('full', { userScope: 'all' })`，全部用户。带不带 API 密钥和后端连接见下面「带不带后端连接和 API 密钥」。

## 什么时候跑

- 数据读好之后（冷启动晚 5 秒，不和启动时的读库抢），以及每次回到前台、改了设置时，看一眼到没到点：开着，并且距上次成功满一个间隔（每天 / 每 3 天 / 每周）。
- 自动触发时，上一次失败、中断或空间不足之后要隔 1 小时才再试，免得每次回到前台都重跑一整份。
- iOS 包的自动备份设置弹窗看过之前不跑，免得用户还没来得及关就开始了。
- 设置里的「立即备份」走同一套流程，不看开关、不看间隔。
- 有别的备份或恢复在进行（`sysOperation` 是 `processing`）时不开始。

跑起来以后：

- 不弹进度、不弹提示、不申请屏幕常亮、不写「上次备份导出未完成」那种中断留痕。结果只记在设置里。
- 开始前清掉上次留下的 `.partial`，再用原生接口查可用空间（`volumeAvailableCapacityForImportantUsage`）。要求的空间是上次成功大小的 1.2 倍，不低于 200 MB；不够就记「空间不足」，不开始。
- 成功后调一次 `markBackupDone()`，「备份提醒」就当这次备份过了。
- 切到后台时，原生插件用 `beginBackgroundTask` 向系统多要一段时间，这次结束就交还。时间用完系统会挂起页面；App 要是在后台被杀，下次启动补记一次「中断」，留下的 `.partial` 下次开始前清掉，之前写好的备份不受影响。

## 保留份数

默认 3 份，可选 1–10。每次成功写完后，按文件名排序，只删超出份数的旧自动备份。只认 `SullyOS-自动备份-YYYYMMDD-HHmmss.zip` 这个命名，文件夹里用户自己放的、改过名的、`.partial` 一概不碰。调小份数不会马上删，下一次成功备份时才删。

## 和别的操作撞上时

- 导出全程持有共享素材锁的共享租约（见 [`backup-pipeline.md`](./backup-pipeline.md)「并发」）。导入、一键优化、删图要独占租约；导入以前的单用户格式备份不取锁，靠下一条中止自动备份。自动备份在 `utils/sharedAssetLock.ts` 登记成「让路」的任务：只要有人申请独占，正在跑的自动备份立刻中止，记「中断」，独占操作不用等一份几分钟的后台备份写完。只管同一页面，iOS 包只有一个页面。
- 用户开始手动导出、导入、云端备份时（`sysOperation` 变成 `processing`），正在跑的自动备份同样中止。
- 同一时间只跑一次，连着触发拿到的是同一次。
- 删一张图（换头像这类）也会申请独占，所以自动备份可能被中断，过了冷却期下次回到前台再跑。

## 为什么不经过 OPFS

手动导出先写 OPFS 临时文件，再交给分享面板。iOS 上每次 `createWritable()` 都会在 `tmp/` 留一份同样大的副本，直到下次冷启动才由 `AppDelegate` 清掉（见 [`ios-package.md`](./ios-package.md)「WebKit 残留的临时文件」）。自动备份每天一份，经 OPFS 就是每天多占一份备份那么大的空间。

所以自动备份直接写原生文件（`utils/backupArchiveWriter.ts` 的 `nativeFile` 选项），全程不碰 OPFS，连 OPFS 的能力探测也不做：

- 用 `@capacitor/filesystem` 写：第一块 `writeFile`（顺带建目录），之后都 `appendFile`，字节转 base64 过桥。
- 模拟器实测 `appendFile` 不会重写整个文件，吞吐超过 500 MB/s；真正的风险是内存，base64 字符串会堆起来（1 GiB 测试里网页进程涨了约 460 MB）。所以每次追加不超过 1 MiB，等这次追加返回才收下一块，桥上最多一块在途，每追加 8 块让出一次主线程；转 base64 优先用 `Uint8Array.prototype.toBase64`，没有就用 `FileReader.readAsDataURL`，不手写 `btoa` 循环。
- 写完用 `stat` 核对磁盘上的大小等于写出的字节数，再把整份文件读回、逐项解开核对（见 [`backup-pipeline.md`](./backup-pipeline.md)「写完读回核对」），都对上了才改名。核对不过记「失败」，旧的自动备份一份不删。任何失败或中止都删掉 `.partial`；中止时先等在途的那次追加落地再删，免得删完又被它建回来。
- 写原生文件的导出返回 `{ path, size }`，不给 Blob。

## 带不带后端连接和 API 密钥

跟手动导出一样，按设置 → 备份与恢复 →「本地文件」里的两个开关：「导出文件包含 API 密钥」（默认开）和「导出文件包含主动消息 2.0 的后端连接」（默认关）。自动备份不传这两项，由 `exportSystem` 读备份偏好（`utils/backupPreferences.ts` 的 `resolveBackupInclude`）。

自动备份不自己定一套，是因为这份 ZIP 就放在「文件」App 里，用户随手就能拷走、转发，和手动导出的文件没有区别；用户关掉开关就是不想让导出的文件里带这些。默认值下自动备份带 API 密钥、不带后端连接，恢复后要连原来的主动消息 2.0 后台，需要在设置里重新连一次，或者把后端连接的开关打开。去掉密钥的规则和恢复时保留本机密钥的做法见 [`backup-pipeline.md`](./backup-pipeline.md)「API 密钥」。

## 设置弹窗和「备份提醒」

- iOS 包在启动弹窗链里「备份提醒」的位置先弹一次自动备份设置（开关、频率、保留份数），点「完成」后不再弹；已经在用的和新装的用户都会看到一次。
- 「备份提醒」照旧当兜底：自动备份每成功一次都会推进它的「上次备份」，所以自动备份正常时它不出声；关掉自动备份或者一直失败，它照原来的规则弹。
- 网页版和安卓包没有变化。

## 界面

- 设置 → 备份与恢复 → 本地文件，最上面一块「自动备份」：开关、频率、保留份数、上次备份的时间和大小、上次没成功时的结果、现有文件列表、位置说明、「立即备份」。
- 设置 → 使用情况 → 存储用量里原来的「持久化许可」一行，iOS 包换成自动备份的状态；桌面「存储空间」组件的那行小字同样换掉。WKWebView 里这个许可永远拿不到，留着只会一直显示「未获得」。
- 恢复不加新入口：用原来的「导入备份」，从「文件」里选这个文件夹里的 ZIP。

## 存了什么

`sullyos_auto_backup_v1` 一个键：开关、频率、保留份数、上次成功的时间和大小、上次结果（成功 / 失败 / 空间不足 / 中断）和尝试时间、正在跑的那次的开始时间、设置弹窗看过没有。

它属于设备状态：各用户空间共用（一份备份打包全部用户），不进备份，恢复到别的设备时不带过去，那边的「上次备份」和文件夹里的文件对不上。登记在 `utils/userSpaces.ts` 的共用键和 `utils/userSpaceBackup.ts` 的 `privateLocalExcluded`，`utils/autoBackupState.test.ts` 钉住。

## 使用统计

- `自动备份`：每跑完一次报一次。`结果`：`成功` / `失败` / `空间不足` / `中断`；`触发`：`自动` / `立即备份` / `上次没跑完`（启动时发现上次跑到一半被关掉）；成功时带 `大小`：`<50MB` / `50-200MB` / `200MB-1GB` / `1GB+`。
- `弹出自动备份设置`、`确认自动备份设置`（`自动备份`：开 / 关；`频率`：每天 / 每3天 / 每周；`保留份数`：1份–10份）。
- 冷启动「当前功能启用」快照里的 `自动备份` 一格：`关`，或频率和份数压成一格，如 `每天 3份`。只有 iOS 安装包报。

## 代码在哪

| 部分 | 文件 |
|---|---|
| 设置、状态、到点判断、文件名、保留挑选 | `utils/autoBackupState.ts` |
| 跑一次、清残留、删旧文件、原生插件的页面接口 | `utils/autoBackup.ts` |
| 触发（PhoneShell 挂一次） | `hooks/useAutoBackup.ts` |
| 写原生文件 | `utils/backupArchiveWriter.ts`（`nativeFile`） |
| 不出声的导出 | `context/OSContext.tsx` 的 `exportSystem`、`utils/userSpaceBackup.ts` 的 `exportUserSpacesToFile` |
| 让路 | `utils/sharedAssetLock.ts` 的 `yieldToExclusiveLease` |
| 原生插件（可用空间、后台续时、建文件夹） | `ios/App/App/AutoBackupPlugin.swift`，在 `MainViewController.swift` 注册 |
| 界面 | `components/settings/AutoBackupSettings.tsx`、`components/settings/AutoBackupOptions.tsx`、`components/AutoBackupSetupDialog.tsx` |
| 测试 | `utils/autoBackupState.test.ts`、`utils/autoBackup.test.ts`、`utils/backupArchiveWriterNative.test.ts` |

## 没做的

- **安卓**：要补一个同名（`AutoBackup`）的原生插件，实现可用空间、建文件夹和后台续时，再放开 `isAutoBackupSupported()`。安卓的 `Documents` 目录和「文件」可见性规则不同，届时要另查。
- **App 内一键恢复**：现在只能走「导入备份」手动选文件。
- **空库时提示恢复**：主库被清空重建时的提示页会指向自动备份文件夹（见 [`backup-pipeline.md`](./backup-pipeline.md) 的「主库被清空重建时的提示」），但不检查文件夹里实际有没有备份，也不能一键导入。
- **多页面让路**：让路只在同一页面里生效。

## 还没在真机上验证的

- 「文件」App 里能看到「糯米机 › 自动备份」，能直接选里面的 ZIP 导入。
- 大备份（1 GB 以上）写原生文件时网页进程的内存峰值、耗时，以及写到一半切后台、锁屏后能不能写完。
- `beginBackgroundTask` 在真机上实际给多少时间，时间用完被挂起后回到前台能不能接着写完。
- 可用空间查询的口径和「设置 › 通用 › iPhone 储存空间」对不对得上。
- iCloud 设备备份确实不带这个文件夹。
