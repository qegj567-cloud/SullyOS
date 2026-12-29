# 浏览器支持范围与旧内核的补齐

安卓安装包和网页都跑在设备自带的浏览器内核里，内核版本由用户的系统决定。Vite 构建只转换语法，不会补上旧内核缺少的方法，所以缺的能力要另外补。

## 最低支持版本

| 平台 | 版本 |
|---|---|
| 安卓 WebView / Chrome | 92 |
| iOS / Safari | 15.4 |

低于这条线的内核缺少 `Array.prototype.at`、`crypto.randomUUID` 等能力，不做补齐。安卓用户可以在应用商店更新「Android System WebView」。

这条线只管功能能不能用。`color-mix()`（111）、`dvh`（108）、`:has()`（105）等样式写法在旧内核上不生效，外观会有差别。

## 补了哪些

| 能力 | 自带的起始版本（Chrome / Safari） | 来源 |
|---|---|---|
| `structuredClone` | 98 / 15.4 | core-js |
| `Object.hasOwn` | 93 / 15.4 | core-js |
| 画布的 `roundRect()` | 99 / 16 | canvas-roundrect-polyfill |
| `AbortSignal` 的 `reason`、`AbortSignal.abort(原因)` | 98 / 15.4 | 自己写 |
| `AbortSignal` 的 `throwIfAborted()` | 100 / 15.4 | 自己写 |
| `AbortSignal.timeout()` | 103 / 16 | 自己写 |

停止信号的几项分三个版本加进内核。现成的 `abortcontroller-polyfill` 只看缺不缺 `reason`，会整个跳过 98 到 102，还会换掉 `AbortController` 和 `AbortSignal` 两个全局类，因此没有采用。core-js 没有收录停止信号。

## 怎么加载

1. `utils/browserCompat/loader.js` 内联在每个页面的 `<head>` 里，只检查上表的能力在不在。齐全就结束，不下载任何东西。
2. 缺任意一项时，加载 `utils/browserCompat/polyfills.ts` 打成的单独文件（约 40 KB），逐项判断，只补缺的，自带的不动。
3. 应用的模块脚本等页面解析完才执行，兼容脚本用 `document.write` 插入、会挡住解析，所以总在应用代码之前完成。把入口改成「先检测再动态导入应用」也能保证先后，但会让所有用户的首屏多一次往返，离线启动清单和预加载也要跟着改，影响面大得多。

打包和插入由 `scripts/browser-compat-plugin.ts` 完成。这个文件不进离线启动清单：平时靠浏览器的长期缓存，Service Worker 接管页面后再按需缓存，所以旧内核更新后第一次打开要联网。加载失败时主页面会由启动恢复（`public/startup-recovery.js`）提示并留下记录，衣橱页在控制台记一条错误；应用仍会启动，缺能力的功能会报错。

旧内核还有一处差别没有补：请求被停止或超时后，`fetch` 一律抛 `AbortError`，不带停止时给的原因，所以超时会显示成「请求被中断」。需要区分时看 `signal.reason`。

后台线程（`stickerWorker`、`vectorSearchWorker`）和自定义 App 的隔离框目前没有执行到上表的能力，没有接入。在后台线程里要用时，得先在那里补齐。

## 写代码时

- 表里的能力直接按标准写法用，不写 `typeof xxx === 'function'` 这类判断，也不另写替代函数。
- 要用比最低版本更新的接口时，先查 MDN 的兼容表。有标准补法的加进上表：`loader.js` 的检测条件、`polyfills.ts`、`polyfills.test.ts` 和本文一起改。属于锦上添花的能力，在使用处判断有没有，没有就不提供。
- `crypto.randomUUID` 的判断要保留：它在非 HTTPS 页面上不存在，与内核版本无关。
- 提高最低版本后，删掉已经普及的项；全部普及后，删除 `utils/browserCompat/`、构建插件，以及 `core-js` 和 `canvas-roundrect-polyfill` 两个依赖。

## 验收

`utils/browserCompat/polyfills.test.ts` 按 92、97、99、102 四个版本缺的能力分别拿掉再补，跑发布用的打包结果，并组装一次私聊请求。

改动补齐，或正式发版前，再用真的旧版 Chromium 走一遍：

```bash
pnpm build
node scripts/old-browser/run.mjs <Chromium 可执行文件>
```

它用应用内演示模型发一条私聊、停止一次回复，再逐个打开桌面上的应用，遇到缺能力的报错就失败。加 `--without-compat` 会拦掉兼容脚本，用来确认检查有效，应当失败。

旧版 Chromium 从 `commondatastorage.googleapis.com/chromium-browser-snapshots/` 下载，苹果芯片的 Mac 用 `Mac_Arm/885299`（92）和 `Mac_Arm/961656`（99）。iOS 的最低版本按兼容表核对，没有在 15.4 的设备上跑过。
