# Dev Debug 调试子系统

开发分支专用的"工具箱"：一个悬浮按钮 + 面板，放一堆**只在开发分支显示**的调试开关，外加一套可选的「分类捕获」日志——打开**总开关**「记录日志」后会露出并排的类型 checkbox（目前 `api` 普通聊天 / `amsg` 主动消息收发链路 / `lifecycle` 前后台 / `memory-palace` 记忆召回），勾哪类抓哪类。面板走极简：类型并排、无逐条说明（看不懂就别用）。正式分支（main / master）默认整个隐藏，用户看不到也不会误触。

这份文档讲清楚它怎么运作，以及**怎么往里加新开关 / 加一类捕获日志**——照着步骤抄就行。

---

## 一、它什么时候出现？（可用性门禁）

整套能力（面板、开关存储、日志捕获）都挂在一个总开关后面：

```ts
isDevDebugAvailable()  // utils/devDebug.ts
  → !forceClosed && (__BUILD_BADGE_VISIBLE__（vite 构建注入）|| manualUnlock（连点解锁·会话级）)
```

`__BUILD_BADGE_VISIBLE__` 在 `vite.config.ts` 里算出来，规则如下：

| 情况 | 是否显示 |
|------|---------|
| 在 `main` / `master` 构建 | ❌ 隐藏（视为正式发布） |
| 在其他分支构建 | ✅ 显示 |
| 设了 `VITE_HIDE_BUILD_BADGE=1` | ❌ 强制隐藏（覆盖默认） |
| 设了 `VITE_SHOW_BUILD_BADGE=1` | ✅ 强制显示（在 master 本地调试用） |
| canary 通道构建（`RELEASE_CHANNEL=canary`） | ❌ 隐藏，优先级高于上面几条（右下角小黄点标明是 canary），要用时手动解锁 |
| 设置页底部连点版本号 5 下 | ✅ 显示（**手动解锁**，会话级、刷新即关，正式版临时排障用） |
| iOS 安装包：设置「关于 → 调试工具」点「打开」 | ✅ 显示（同样是会话级解锁；iOS 包不认连点手势，原因见 [`ios-package.md`](./ios-package.md#调试工具)） |

> 分支名的来源：CI 优先读 `GITHUB_REF_NAME` / `VERCEL_GIT_COMMIT_REF` / `CF_PAGES_BRANCH` / `BRANCH`，本地退化成 `git rev-parse --abbrev-ref HEAD`，非 git 环境是 `'unknown'`（`'unknown'` 不在发布分支集合里，所以会显示）。

**关键含义**：在 master 上本地想调试，跑 `VITE_SHOW_BUILD_BADGE=1 pnpm dev` 即可，不用改代码。

**正式版排障（手动解锁）**：设置页底部连点版本号（`VersionInfo` 最上面那行 `APP_VERSION`，下面的平台、代码等信息行不可点；两次间隔超过 2 秒重新计数）5 下 → `unlockDevDebug()` **会话级**解锁（**不落 localStorage**），`isDevDebugAvailable()` 放行、`<DevDebugPanel />` 经 `subscribeDevDebugAvailability` 即时弹出。

**怎么关掉**：
- **刷新页面**：`manualUnlock` 清零 → prod 回到隐藏；非 prod 因 `__BUILD_BADGE_VISIBLE__` 默认可见，刷新后照常显示（即「非 prod 一直开」）。
- **面板底部「关闭」按钮**：`closeDevDebug()` 置 `forceClosed`，**任意分支**强制关掉；会话级，**刷新后非 prod 自动恢复**。顺手把浮球位置收回默认、面板收起；**`isCaptureEnabled` 跟 `isDevDebugAvailable` 绑定**——只要面板看不见（关闭 / prod 未解锁 / prod 解锁后刷新 / 非 prod 强制关闭）都返 false，避免业务代码继续往 localStorage 写日志的隐私债。**里面的捕获 / 行为开关存档不动**——刷新恢复后可见性回来，里面勾的还是原样，但只有面板可见时才真正录。

> 可用性 = `!forceClosed && (__BUILD_BADGE_VISIBLE__ || manualUnlock)`，三个量里只有 `__BUILD_BADGE_VISIBLE__` 是构建期常量，另两个是会话级内存标志（刷新归零）。

> **面板自身状态全是纯内存、不落盘**：浮球位置、展开与否每次出现都回默认（位置默认角、收起）；prod 刷新 = 解锁失效 ≈ 手动关闭，所以位置没必要持久化。里面的捕获 / 行为开关是另一套 localStorage，跟这些无关。

---

## 二、相关文件清单

| 文件 | 职责 |
|------|------|
| `utils/devDebug.ts` | 核心：类型、存储读写、事件、分类捕获、便捷 getter。**所有逻辑都在这** |
| `components/DevDebugPanel.tsx` | 悬浮按钮 + 面板 UI（拖拽、开关行、复制 / 下载日志、重置） |
| `components/FakeLlmDebugSection.tsx`、`utils/fakeLlmSwitch.ts` | 「假模型」区：一键把全局 API 换成假模型、再换回来（见下文「假模型」） |
| `components/settings/VersionInfo.tsx` | 设置页底部版本脚注（APP_VERSION + build hash + UTC+8 构建时间 + sw 版本）；连点版本号 5 下手动解锁面板 |
| `utils/swVersion.ts` | `querySwVersion()`：向 SW 查版本号（BuildBadge / VersionInfo 共用） |
| `App.tsx` | 在 `OSProvider` 里挂 `<DevDebugPanel />`（无脑挂，组件内部自己判断要不要渲染）。挂在 Provider 里是为了假模型区能用 `updateApiConfig`；那一层带 transform，所以面板用 portal 渲染到 `body` |
| `vite.config.ts` | 注入 `__BUILD_BADGE_VISIBLE__` |
| `scripts/build-metadata.ts` | 把 `__BUILD_BRANCH__` / `__BUILD_COMMIT__` / `__BUILD_TIME__` 写进每个 HTML 的内联脚本，运行时从 `globalThis` 读。不要改回编译期替换，否则每次构建都会让共享分包的哈希变掉 |
| `vite-env.d.ts` | 上面四个常量的 TS 声明 |

消费现有开关的地方（改开关行为时要一起看）：

| 开关 | 消费点 |
|------|--------|
| `skipPromptBuild` | `utils/chatRequestPayload.ts`（`isPromptBuildSkipped()` 分支） |
| `skipEmotionEval` | `hooks/useChatAI.ts`（`emotionEvalEnabled`）、`utils/awayMessage.ts`（离开后消息）、`utils/homeReplyEmotion.ts`（家园回复） |
| `forceHomeSecretRoll` | `utils/homeSecrets.ts`（`isHomeSecretRollForced()`） |
| `mergeSystemMessages` | `utils/chatRequestPayload.ts`（fullMessages 组装末尾）+ `utils/systemMessageMerge.ts` |
| `yearReviewPreview` | `utils/yearReview/opening.ts`（开放判断、开场期判断）、`utils/yearReview/previewPercentiles.ts`（`activeYearReviewPercentiles`，报告和开场页共用） |
| `sarExpressionReview` | `utils/vrWorld/sarFamiliarity/devPreview.ts`（只在 `pnpm dev` 有效，见文末「SAR 剧情与表情校对」） |
| `amsg2Panel` | `components/Amsg2DebugPanel.tsx`（主动消息观察窗，只控制小窗显示） |
| 捕获类 `api` | `utils/safeApi.ts`（调 `appendDevDebugApiLog`，普通聊天直发 + Character 的记忆精炼/归档/导入/批量总结/印象生成，凡走 `safeFetchJson` 的 chat completions 都算） |
| 捕获类 `amsg` | `utils/activeMsgRuntime.ts`（模块顶 `makeDebugLogger('amsg', …)` + `activeMsgTrace` 镜像） |
| 捕获类 `lifecycle` | `utils/devDebug.ts` 自带的 `installDevDebugLifecycleCapture()`（`App.tsx` 启动时挂一次，监听器常驻、抓不抓走门禁） |
| 捕获类 `memory-palace` | `utils/memoryPalace/trace.ts`（`finishRecallTrace`，每次召回记一条） |
| 总开关 `captureEnabled` | `utils/devDebug.ts` 的 `isCaptureEnabled()` 闸门——关掉时所有捕获类都不抓 |

---

## 三、两类开关的区别

面板里的开关分两种，加法不一样，别搞混：

| 类型 | 例子 | 数据形态 | 加新的成本 |
|------|------|---------|-----------|
| **行为开关（skip 型）** | `skipPromptBuild` / `skipEmotionEval` | `DevDebugFlags` 里一个 `boolean` | 改 flag 结构（见指南 A） |
| **捕获类（checkbox）** | `api` / `amsg`（未来 `mcp`…） | 进 `captureLogs: Category[]` 数组 | 加一行 category + 一个薄封装，flag 结构不动（见指南 B） |

> 还有个**总开关** `captureEnabled`（本质也是个 boolean 行为开关）：勾选只是「选类型」，真正抓不抓 = `captureEnabled && captureLogs.includes(category)`。面板上**总开关用 switch、类型用并排 checkbox**，且**总开关打开后才露出类型 checkbox**（无逐条说明）。

> **面板文案约定（用就默认看得懂）**：标题写清"是什么"；说明（`detail`）只留**非显而易见的坑**，能省则省、不写教程。能从标题猜到的（总开关、类型 checkbox）干脆不写说明。例：「记录完整内容」说明只留一句「仅对新条目生效」——为什么折叠、怎么导出这些写在 doc（第六、第九节），不挤进面板。新增开关 / 类别时照此办，详尽解释放 doc、面板只留必要提示。

捕获类共用同一套底座（存储、脱敏、限容、复制 / 下载），所以加新类很便宜——这也是为什么日志系统设计成"分类"而不是给每种日志单独开一个 boolean。

---

## 四、数据流总览

```
DevDebugPanel (UI)
   │  点开关
   ▼
writeDevDebugFlags(flags)
   │  写 localStorage（按分支隔离的 key）
   │  派发 DEV_DEBUG_EVENT 自定义事件
   │  ⚠️ 取消勾选类型「不」清日志（勾选是纯选择）；关总开关、点「清空」、点「重置」会清
   ▼
业务代码调 isXxxSkipped() / isCaptureEnabled(类别)
   │  闸门 = captureEnabled（总开关）&& 该类已勾
   │  每次都现读 localStorage，拿到最新值
   ▼
按 flag 改变行为（跳过某步 / 抓日志）

跨标签页同步：localStorage 的 'storage' 事件
面板内实时刷新：subscribeDevDebugFlags() / subscribeDevDebugLog()
```

**为什么用事件 + 现读 localStorage，而不是 React state 全局共享？**
因为消费方大多是普通函数（不是组件），拿不到 React context。所以约定成：**写的时候持久化 + 广播事件，读的时候直接读存储**。组件想跟着变就 `subscribe`。

---

## 五、存储 key（都按分支隔离）

每个 key 实际存进 localStorage 时会拼上当前分支后缀，避免不同分支的调试状态互相污染：

```
sullyos.devDebug.flags.v1.<branch>      ← 开关状态（含 captureLogs 数组）
sullyos.devDebug.log.v1.<branch>        ← 分类捕获日志（各类混存，每条带 category 字段）
```

> 浮球位置 / 展开与否**不落 localStorage**（纯内存，刷新即回默认）；可用性（解锁 / 强制关闭）也是会话级内存标志。除了上面这两个 key，只有假模型区的 `sullyos_dev_fake_llm_v1` 会持久化，它故意不按分支隔离（理由见下文「假模型」）。

`<branch>` 由 `__BUILD_BRANCH__` 归一化而来（非字母数字 `._-` 的字符替换成 `_`）。

---

## 六、现有开关

| 开关 | 类型 | 作用 | 副作用 |
|------|------|------|--------|
| `skipPromptBuild` | 行为 | 只发聊天历史，不注入 system prompt | 双语 / MCD / HTML / thinking 等增强全部关掉 |
| `skipEmotionEval` | 行为 | 主回复照常，但不跑情绪副评估（本地和即时对话都算） | 关掉后情绪不更新 |
| `forceHomeSecretRoll` | 行为 | 「秘密必定命中」：跳过本地秘密任务的 20% 抽签；走云端的即时对话不生成秘密，此开关对它无效 | 默认关；仍需情绪评估开启、有 3D 小屋、已完成素材对话及本轮成功回复的明确来源，同一片段不重复；没有宠物仍不生成宠物事件。调试不可用时不生效，测试后关闭恢复 20% |
| `mergeSystemMessages` | 行为 | 把聊天请求的多条 `role:system`（稳定前缀 / 易变尾段 / 双语·MCP 提醒条）合并成开头一条再发送（`utils/systemMessageMerge.ts`）。用途：A/B 对照中转适配层对多 system 请求的计量——同一段聊天开关各发一条，对比中转记的 prompt_tokens；合并后骤降 = 中转把「历史后的 system」重复拼接了 | 易变尾段失去 recency 位置、稳定前缀缓存失效；只作临时排障，测完关掉 |
| `yearReviewPreview`<br>（提前看年度报告） | 行为 | 年度报告按已开放处理：特别时光的卡片、使用情况页的入口和启动时的开场页都会出现（开场页照样只出一次）。正式分位点表还没生成时，全体对比用 `utils/yearReview/previewPercentiles.ts` 的示例表，App 名都带「示例」 | 默认关；调试不可用时不生效。正式表存在时不用示例表。下面的「重置年度报告开场页」按钮清掉这个用户空间的开场页已看标记，下次启动再出一次 |
| `sarExpressionReview`<br>（SAR 剧情与表情校对） | 行为 | 只在 `pnpm dev` 出现，见文末[同名小节](#sar-剧情与表情校对) | 默认关 |
| `amsg2Panel`<br>（主动消息观察窗） | 显示 | 右上角常驻小窗：下一条主动消息的倒计时、通知通道状况、「测试推送」和「导出记录」 | 只观察不改行为，不计入浮球数字 |
| `captureEnabled`<br>（记录日志·总开关） | 行为 | 日志录制总闸：关掉时所有捕获类都不抓 | 默认关；关掉会**立即清空**已抓日志，要留的先复制或下载 |
| 捕获类 `api` | 捕获 | 抓所有走 `safeFetchJson`（`safeApi`）的 chat completions 请求 + 响应：普通聊天直发，外加 Character 里的记忆精炼/强制归档/导入清洗/批量总结/印象生成。每条带 `durationMs`（最后一次 attempt 从发起到成功/报错的耗时）和 `requestChars`（请求体字符数，messages 折叠后靠它看体积） | 取消勾选只停此后抓取，**不清**已有日志 |
| 捕获类 `amsg` | 捕获 | 抓主动消息 2.0 的收发链路：收件箱冲刷、推送落库、即时对话回合的 trace（`[ActiveMsg]` / `[amsg]` 两个 tag） | 同上，取消勾选不清日志 |
| 捕获类 `lifecycle` | 捕获 | 抓页面前后台/焦点/网络状态变化：`visibilitychange`、`focus`/`blur`、`pagehide`/`pageshow`（含 bfcache `persisted` 标记）、`online`/`offline`、`freeze`/`resume`（Chromium 系）。跟 api 类对时间线用——API 报错前后紧挨着 `visibilitychange → hidden`，基本就是切后台/锁屏把 fetch 冻死的 | 同上，取消勾选不清日志 |
| 捕获类 `memory-palace` | 捕获 | 抓记忆召回管线：入口、版本、开关快照、耗时与结果，不记录聊天原文和 API Key | 同上，取消勾选不清日志 |
| `exposeLogDetail`<br>（记录完整内容） | 抓取 | 关（默认）：`messages` 聊天历史数组整组换成一句 `…共 N 项（已折叠）`；开：整段存 | 影响**抓取 / 存储**；要完整须复现前打开，已抓的折叠版不可还原 |

### 假模型

面板里的「假模型」区用来把全局主对话 API 一键换成 `worker/fake-llm` 假模型，测完一键换回。场景清单、各链路读哪个 API 槽位、怎么起假模型，见 [`fake-llm.md`](./fake-llm.md)。

- 填地址 → 「获取场景」（请求 `<地址>/models`）→ 选场景 →「切换为 fake/…」；测完点「恢复为 <原来的域名>」。
- 换过去和换回来都走设置页保存 API 的同一出口：`updateApiConfig` 写本机，再 `syncAmsgLlmCredentials` 强制覆盖云端凭据，云端的 Worker 跟着换。不要在这里直接写 `os_api_config`，那样云端拿到的还是真 API（`utils/fakeLlmSwitch.test.ts` 有一条检查）。
- 换之前把整套连接字段（地址、Key、模型、接口类型、流式、温度、输出上限、预设引用）备份到 `sullyos_dev_fake_llm_v1`。已经在假模型上换场景时不覆盖备份；换回来写完才删。这个键全局共用、不按分支隔离：全局 API 不分分支，备份分了分支的话，构建一换分支就找不回原来的 Key。它不进备份导出。
- 「恢复为」之前绝不能丢真 Key：`utils/fakeLlmSwitch.test.ts` 钉住「换过去再换回来，配置和原来一模一样」「连换几个场景备份不变」「备份写不进去就不换」。
- 设了独立 API 的角色不走全局 API，面板会列出这些角色。
- 不埋点：这是开发调试功能。

### 一次性工具：OPFS 探针

面板里的「OPFS 探针」按钮在真机上核对 OPFS 的建文件、写入、读回校验、配额和删除，结果是一段可复制的 JSON，带 UA、协议和页面是否被 Service Worker 接管。实现在 `utils/opfsProbe.ts`，用途见 [`backup-pipeline.md`](./backup-pipeline.md) 第零期。结果里的 `appendWrites` 是往同一个文件连续追加写 16 次、每次 1MB，记下文件实际大小（`fileSize`）和浏览器报的用量涨了多少（`usageGrowth`）。做两遍：`exact` 每次传一块刚好 1MB 的独立缓冲，`view` 每次传一块 4MB 缓冲上的 1MB 视图。用量涨 16MB 左右是正常记账，远超这个数说明浏览器每写一次都把整个文件重新算了一遍；`view` 的文件大小不是 16MB，说明浏览器把视图背后的整块缓冲都写了进去。

「追加写压力测试」往同一个 OPFS 文件连续追加写 1MB，写满 2048 次（2GB）或写入被拒绝为止，然后删掉，实现是 `runOpfsAppendStress`。它回答的问题是：浏览器报的用量随写入次数成平方增长，账面远超配额、磁盘实际还空着的时候，写入会不会被拒绝。结果里每 128 次有一组用量和配额，被拒绝时带上是第几次和报错原文。

「选择文件测试读取速度」从系统文件选择器选一个文件（选备份包本身最有代表性），读文件末尾、在 8 个位置由前到后再由后到前各读 1MB、再顺序读开头 32MB，记下每次的耗时，实现是 `measureFileReads`。耗时和位置无关，说明文件能直接跳到任意位置读；越靠后越慢，说明每次读都要从文件开头跳过去，这类文件上按需读包会很慢。它不读文件名，也不保留读到的内容。

「写入 100 万条测试关联」往当前用户空间的记忆关联表里追加测试行（再点一次会继续累加），用来在真机上复现「关联表很大时导出备份」。测试行的编号统一以 `ml_seed_` 开头，「清除测试关联」按这个前缀删，不碰真实关联。实现在 `utils/devSeedMemoryLinks.ts`。测试行指向不存在的记忆节点，不会被召回用到，但会计入存储占用和备份体积，测完要清掉。

「上次多用户导出的统计」显示最近一次多空间导出写到了磁盘还是内存（`onDisk`）、文件大小、耗时、压缩包条目数，以及耗时较长的各张表的页数、行数和用时，页面刷新后清空。

「上次多用户恢复的统计」显示最近一次多空间恢复各阶段的耗时（整体检查、图片核对与写入、收尾），耗时较长的各张表在清空、读包、解包、写库上各用了多久，以及挂起后重写的次数。恢复成功后页面会刷新，所以这份统计放在 `sessionStorage` 里，关掉标签页或 App 后清空；失败的恢复也会留下一份，带错误名称和信息。

要顺便核对 WebKit 319985（落盘的文件上传时发出 0 字节），有两种上传方式：

- **「探针 + 上传至已配置的 WebDAV」**：配了 WebDAV 云备份时才出现。走云备份自己的上传通道，把 OPFS 文件按原文件、整段 `slice`、部分 `slice` 三种请求体各传一次，传完删除。上传自带远端大小核对，哪一种发出去是 0 字节，结果里会直接写明云端收到的字节数。
- **填上传地址**：往这个地址 PUT 同样三种请求体，再用 HEAD 读远端大小。地址要允许匿名写入和跨域。

不用 Service Worker 回显：请求体被 SW 接走之后，就不再经过出问题的那条上传路径，测出来全是正常值。


捕获日志：各类**混存在一个数组**里、每条带 `category`，全局最多留 **100 条 / 1 MB**（先到先淘汰）。因为 `messages` 数组在写入时就折叠了（见第九节），实际存的是瘦身版、很省空间，1 MB 基本撑不爆、轻松存满 100 条；导出（复制 / 下载）默认导全部、自动带上当前分支 + commit，并对密钥字段脱敏。

---

## 七、操作指南 A：加一个行为开关（skip 型）

以加 `skipMemoryRecall`（跳过记忆召回）为例，只动 2 个文件。

### 1. `utils/devDebug.ts` —— 加字段 + 默认值 + 归一化 + 便捷 getter

```ts
export interface DevDebugFlags {
    // …现有字段不动
    skipMemoryRecall: boolean;        // ← 新增
}

export const DEFAULT_DEV_DEBUG_FLAGS: DevDebugFlags = {
    // …现有字段不动
    skipMemoryRecall: false,          // ← 新增，行为开关一律默认 false
};

// normalizeFlags 里也要加一行（防止旧 localStorage 缺字段读出 undefined）
function normalizeFlags(value: unknown): DevDebugFlags {
    const source = ...;
    return {
        // …现有字段不动
        skipMemoryRecall: source.skipMemoryRecall === true,   // ← 新增
    };
}

export function isMemoryRecallSkipped(): boolean {
    return readDevDebugFlags().skipMemoryRecall;
}
```

> ⚠️ 三处一定都要改：`DevDebugFlags`、`DEFAULT_DEV_DEBUG_FLAGS`、`normalizeFlags`。漏了 `normalizeFlags`，老用户存档里没这字段，读出来是 `undefined`，行为不可控。

### 2. `components/DevDebugPanel.tsx` —— 在行为开关那一组里照抄一行

```tsx
<ToggleRow
    title="跳过记忆召回"
    detail="不注入历史记忆，用来隔离记忆相关的问题。"
    checked={flags.skipMemoryRecall}
    onChange={(checked) => updateFlag('skipMemoryRecall', checked)}
/>
```

`activeCount`（浮球小红点）把每个开着的行为开关各计 1（只在 `pnpm dev` 出现的 `sarExpressionReview` 不计），录制实际生效时再计 1（不按类型数累加），同时开了「记录完整内容」再计 1。加一个新 skip 字段要顺手把它也加进 `activeCount` 的算式里。

### 3. 在业务代码里消费

```ts
import { isMemoryRecallSkipped } from '../utils/devDebug';

if (isMemoryRecallSkipped()) {
    console.warn('[DevDebug] Memory recall skipped.');
    return [];
}
```

> 习惯：开关命中时打一条 `console.warn('[DevDebug] ...')`，方便在控制台确认开关真生效了（参考 `utils/chatRequestPayload.ts` 里 `isPromptBuildSkipped()` 那一支）。

---

## 八、操作指南 B：加一类捕获日志（checkbox）

捕获类共用底座，加新类**不用碰 `DevDebugFlags` 结构**，面板也会自动多出一个开关。以加一类 `mcp`（抓 MCP 工具调用）为例：

### 1. `utils/devDebug.ts` —— 加 category + 元信息

```ts
export type DevDebugCaptureCategory = 'api' | 'amsg' | 'lifecycle' | 'memory-palace' | 'mcp';   // ← 末尾加一个字面量

export const DEV_DEBUG_CAPTURE_CATEGORIES: DevDebugCaptureCategoryMeta[] = [
    // …现有几类不动
    { key: 'mcp', title: '记录 MCP 调用', detail: '抓 MCP 工具的入参和返回。' },  // ← 加一行
];
```

> 面板靠遍历 `DEV_DEBUG_CAPTURE_CATEGORIES` 渲染并排 checkbox，加了这一行就自动多一个，**不用动 Panel 代码**。注意：面板只用 `title` 当短标签，`detail` 现在不渲染（仅作源码文档）。

### 2.（可选）写一个语义化薄封装

底层 `appendDevDebugLog(category, { label, data })` 已经够用，但给每类包一层薄封装调用更顺手、字段更整齐（参考文件末尾的 `appendDevDebugApiLog`，HTTP 形状的可直接复用 `appendDevDebugHttpLog`）：

```ts
export function appendDevDebugMcpLog(input: { tool: string; args: unknown; result?: unknown }): void {
    appendDevDebugLog('mcp', {
        label: `MCP ${input.tool}`,
        data: { tool: input.tool, args: input.args, result: input.result },
    });
}
```

### 3. 在业务代码里捕获

```ts
import { appendDevDebugMcpLog } from '../utils/devDebug';

const result = await callMcpTool(tool, args);
appendDevDebugMcpLog({ tool, args, result });   // 没勾 mcp 时是空操作，零成本
```

`appendDevDebugLog` 自带的保护，调用方都不用操心：

- **门禁**：对应 category 没勾就直接 return，零成本。
- **脱敏**：`data` 里 key 名命中 `api_key / authorization / bearer / token / secret / endpoint / p256dh / auth / password / cookie / device_key / spt` 等敏感字段时值替换成 `<redacted>`（正则见 `SECRET_KEY_PATTERN`）；HTTP 日志的 `url` 与任意字符串值、`label` 中嵌着的中转路径令牌、敏感查询参数、第三方推送链接与内联凭据也会一并替换为 `<redacted>`。
- **折叠**：默认把 `data` 里键名为 `messages` 的数组整组换成一句计数再落库（省空间 / 隐私），其他字段原样保留——要完整 `messages` 得复现前开「记录完整内容」，详见第九节。
- **容量**：全局最多最近 100 条、超 1 MB 从头丢，不会撑爆 localStorage。
- **永不抛**：内部整个包了 try/catch，日志失败不影响主流程。

> 想自己看一眼，用 `console.log('[模块名] ...')` 就行；只有当你需要把整份请求 / 响应**导出成文件发给别人排查**（或存档、版本间对比）时，才值得加一类捕获。

---

## 九、复制 / 下载日志

面板底部有两个按钮，都调 `formatDevDebugLog()` 拿同一份 JSON（含全部类别）：

- **复制**：写进剪贴板，丢给别人 debug。
- **下载**：存成 `devdebug-log-<分支>-<时间>.json` 文件，适合日志大、或要存档对比的场景。
- **清空**：只清掉已抓的日志，**不动**总开关 / 类型勾选 / 完整内容。跟「关掉总开关」（清完之后类型 UI 也收起）和「重置」（连开关一起回默认）是三件事，挑最小动作做。

导出的 JSON 顶层带 `exportedAt` + `build.{branch,commit}`，方便定位"到底是哪个版本、什么时候抓的"。

### 长文本折叠（`exposeLogDetail`）

LLM 日志里的聊天历史动辄几十条，整段塞进 localStorage 很快就把 1 MB 吃满、存不了几条。所以**默认在写入时只折一处**：递归找对象里 key 名等于 `messages` 且值是数组的字段（任意嵌套深度），整组替换成一句 `…共 N 项（已折叠）`——首条通常是体积最大的 system prompt，留着没省到多少空间，要看就开「记录完整内容」。**其它字段（url / status / error.reason / response.outcome / 任意键值）一律原样保留**——之前的版本会无差别把超过 10 字的字符串截成「前 10 字 + `...`」，结果连 `reason: "flush-not-confirmed"` 这种关键短字段都看不到，现在不折了。容量保护靠下面那条「100 条 / 1 MB 先到先淘汰」兜底。

- 折叠发生在**写入层 `appendDevDebugLog()`**——`localStorage` 里存的就是瘦身版（messages 已折），容量限制作用在瘦身后的数据上。
- **代价**：要看完整 messages 历史得**在复现之前**先开「记录完整内容」（`exposeLogDetail`），之后抓的才整段存；**已抓的折叠版无法事后还原**（原文压根没存过）。
- 折叠只动每条的 `data` 里嵌的 `messages` 数组（整组替换成一句 metadata）；`label`（含完整 url，便于定位）和 `id` / `timestamp` / `category` 保留；其它任何字段（含数组）都原样。每条带 `collapsed` 标记记录抓时折没折（expose 中途切换会让一份日志混着两种）。
- 导出 JSON 只要有折叠条目，顶层就带一句 `note` 提示，拿到日志的人一眼知道 messages 被截过、别当完整看。

> 折叠是**通用**的——对所有捕获类的 `data` 一视同仁，未来加的捕获类自动享受，不用各自处理。当前规则只有一条：递归遇到 key=`messages` 的数组就整组替换成 metadata，其它字段一律原样。

### 主动消息复现诊断（真实 AI + 推送）

入口：调试面板 → 主动消息观察窗 →「测试推送」。打开后默认沿用设置中的最新全局 API，一分钟后触发，直接点「开始测试」即可。需要换便宜模型时展开「更换 API」，可选已有预设或临时自定义，也可恢复跟随当前配置；选择和独立填写只用于本次，编辑预设仍同步所有使用位置。此处复用 `ApiSlotEditor`，临时选中的预设在开始测试时解析最新内容。点「调整」可改成 2／5 分钟或选择锁屏、关闭浏览器等场景。开始后切后台，等执行后先检查系统通知中心，再回来点选看到了什么、点「导出诊断报告」；「查看进度」会把每一步有没有记录画成一条时间线。界面复用设置页的 Modal 和主题色，关闭后回到观察窗。这个入口不轮询云端，也不会为了复现重建推送订阅或保持页面活跃。

需要更新网页（包含推送 SW）和主动消息 Worker。创建前检查 Worker 的 `diagnosticReproduction: 1` 能力；旧 Worker 会提示更新，不发送测试任务。旧 SW 的通知记录可能缺失，不能据此判断没有送达。

- 真实经过云端定时调度、所选 API 生成、正式分段、推送服务、设备收件、系统通知接口和补收。固定短提示词，输出最多 512 tokens；生成失败只做同一次触发里的短重试，不进分钟级重试，已生成内容的投递沿用正式重试。
- 独立诊断身份与 `AmsgReproduction` 本机库，消息只进入诊断区，不写真实聊天、记忆、情绪或角色计数，不执行工具。API 配置不会覆盖全局或角色配置，Key 只随加密任务上云。
- 报告合并复现前后的环境、订阅匹配状态、Worker 执行和推送阶段、SW 收件和 `showNotification` 结果、补收及用户观察。一次探针失败不会丢掉其他证据。通知接口完成不代表用户看到横幅，报告明确保留这一区别。
- 云端阶段记录存于加密的 `amsg:diagnostic` client_state，保留 7 天；开始新一轮时清理本机旧记录，最多保留最近 10 轮。报告不含 API Key、完整推送订阅或普通聊天正文，但包含测试模型、环境和生成的测试消息。
- 创建请求超时或接单后的本机保存失败时保留原编号，先查询或取消，避免重复付费调用。短时间内存在未确认的运行会阻止重复创建。

走 Bark、WxPusher、MeoW 这类第三方推送或 FCM 原生通道时不经过网页的 Service Worker，「手机已收到」「已请求系统显示通知」两步没有记录，以手机上实际看到的为准；页面补收到这条消息后，最后一步「应用已收到消息」会点亮。安卓的 UnifiedPush 由原生壳补记中间这两步。

它用于复现传输和通知环境，不等同于完整角色行为回放：角色上下文、主动频率门禁、MCP、记忆和工具副作用不参与。若日志止于 Worker 开始前、Worker 崩溃或记录写入失败，仍可能需要对应时间段的 Worker logs；这份报告不会声称收齐平台层面的所有信息。

实现入口：`components/AmsgReproductionPanel.tsx`、`utils/amsgReproductionClient.ts`、`worker/amsg/src/reproduction.ts`、`worker/diagnosticNotification.ts`。

### 主动消息的 trace 是另一套（无条件记录）

上面那套要先勾选才录。主动消息这条链路另有一套 **不用勾、正式版照录** 的记录，落在 `localStorage` 的 `instant_push_trace_log_v1`（滚动留 400 条，刷新不丢），实现在 [`utils/instantTraceLog.ts`](../utils/instantTraceLog.ts)。Service Worker 那一侧的记录存在独立的 `ActiveMsgSwTrace` 库里（SW 访问不到 localStorage），导出时两边合成一份、按时间排好。

入口在主动消息观察窗底部的「导出记录」按钮，得到一个 json；最近几条原始记录收在「技术记录」折叠区里。因为不用提前开任何开关，**可以先复现、事后再导**。

排「通知都弹了、聊天界面半天不出字」这类问题时，看这几个字段：

| 字段 | 在哪条记录上 | 说明 |
|---|---|---|
| `trigger` | `runtime-flush-start` | 这趟冲刷是谁发起的。`生成前收件` 是聊天组装上下文前的本机收件（当前角色没有待收消息时不留这条）；`SW通知` 是推送直达的那条；`本地巡查` 是页面自己隔几秒数收件箱数出来的（见下）；`第三方补收` 是第三方推送模式下页面在前台时定期去云端账本拉回来的（见下）；`云端生成补收` 是有云端生成在等结果时页面在前台去云端账本拉回来的，每 60 秒一次，用户在原处等的（见面、哔哔、查手机，和正在等云端结果的手动记忆整理）交出 5 秒后每 3 秒一次，去问任务状态、发现任务不在跑了时也会拉一次（跑了超过 20 分钟的巡查，和重新发起之前先问上一份）；其余（`回到前台` / `启动` / `轮询补收` / `上线补收`…）各自带着更长的固有延迟 |
| `waitedMs` | `runtime-inbox-message` | 这条消息在收件箱里躺了多久才轮到它。跟正文长短无关，纯粹是「没人来捞」的时间。算的是它**第一次**落到这台设备的时刻——补收把同一条重新写一遍时会保住这个值，否则它永远显示「刚到」 |
| `charId` / `waitedMs` | `runtime-before-chat-inbox-timeout` | 生成前收件等待达到 30 秒，本轮先继续，原收件管线仍在工作。这一趟跑完之前，同角色后续的生成不再等、也不再记这条 |
| `charId` / `count` | `runtime-before-chat-inbox-pending` | 生成前收件结束时，当前角色还有 `count` 条留在收件箱（多段没到齐被扣住，或处理失败等重试）；本轮先继续 |
| `messageId` / `charId` / `taskUuid` | `runtime-scheduled-delivery-accepted` | 已发送的定时消息进入接收流程，与用户此后是否发言无关。是否最终落库还需接着看后处理与重试记录 |
| `count` / `posted` / `targets` | `notify-clients`（SW 侧） | SW 喊页面时找到几个页面、各自可见性、发成功几个 |
| `portAck` / `clientsAck` | `runtime-sw-channel-probe` | 启动时的通道体检。两条路分开测：port 通而 clients 不通 = SW 活着但找不到页面 |

观察窗里还有一行现成的结论：**通知通道正常**，或者 **实时提醒未连接，消息会延迟几秒送达，不会丢失**；一条都还没收到过时写「尚未收到过消息，暂时无法判断通道状况」。上次收到 SW 消息的时刻在「技术记录」折叠区里。「实时提醒未连接」意味着消息全靠本地巡查在捞，会慢那么几秒——这种状态下功能表面上是正常的（消息照样会到），所以只能靠主动看，等不到用户来报。

**iOS 上这行几乎必然显示「实时提醒未连接」**，这是平台行为不是故障：App 不在最前台时，Service Worker 拿到的「当前有哪些页面」名单直接是空的，存完消息喊了也没人听见。所以页面不指望被喊——它自己隔几秒数一眼本地收件箱（`sweepLocalInbox`，纯本地读、不走网络），库里有货就冲刷。`pageshow` / `focus` / 切回前台这几个「页面刚活过来」的时刻会额外立刻数一次。数出来是 0 就什么都不做，**空转不写 trace**，否则几秒一条就能把要看的记录顶出缓冲区。

**第三方推送模式**（WxPusher / Bark / MeoW）下，云端只把消息推给第三方 App，浏览器的 SW 一条都收不到：SW 侧记录里只有通道体检，看不到任何收件记录，观察窗显示「实时提醒未连接」，这些都是这个模式的正常现象。页面在前台时会自己去云端账本拉，trace 里记为 `第三方补收`。iOS 安装包的系统推送只带通知栏文字、包里也没有 Service Worker，同样按下面的频率补收，也记为 `第三方补收`。频率分三档：等即时回复时每 3 秒一次；本机任务清单里有定时任务快到点（到点前 1 分钟到到点后 5 分钟）时每 6 秒一次；其余时候每 60 秒一次，兜住本机不知道时间的消息（失败重发、清单还没同步的任务等）。重复任务按每天或每周推算下一次，跨夏令时那两天可能差一小时，那两次落到慢档。切回页面或点通知打开时也会马上拉一次，只有 3 秒防抖。页面在后台时不拉，等回到前台再补上。

别把它跟 `轮询补收` 搞混：那个是即时对话欠着回复时每 60 秒去**云端账本**捞一圈（要分页拉、还要逐条查任务状态，全是网络），只在欠着回复时才存在。

本地聊天（没走即时对话）时角色调主动消息工具，也记在这套 trace 里。排程规矩是在浏览器里判的，被打回的请求根本到不了 worker，拿 CF token 在服务端什么都查不到，只能看这里。排「角色反复调排程、最后空回」这类问题时看这两种记录：

| 记录 | 字段 | 说明 |
|---|---|---|
| `amsg2-local-tool` | `tool` / `round` / `status` / `reason` / `message` | 每调一次记一条。`status`：`done` 办成了，`rejected` 跑了但清单没变，`duplicate` 同名同参第二次没再跑，`error` 抛错。`reason` 是打回原因（`unanswered_limit` 连发额度满、`min_gap` 离排着的太近、`recurring_not_allowed` 不许排重复的，说不清的是 `no_change`）；`message` 只有 `error` 才有，是报错开头一截。不记参数和聊天内容 |
| `amsg2-local-tool-loop` | `toolRounds` / `wrapUp` / `emptyRescued` / `leadIns` / `replyChars` / `protocol` | 一轮工具循环收尾时记一条。模型把工具调用写成正文文字、走正文协议的那条路带 `protocol: 'text'`，没有 `replyChars`。`wrapUp` 是有没有被逼收尾、因为什么（`amsg2-stalled` = 主动消息工具连着两轮没办成事）；`emptyRescued` = 模型最后一个字没说、补了一轮不带工具的请求；`leadIns` 是工具轮里留下了几段话；`replyChars` 是最后拼出来的回复有多长 |

---

## 十、容易踩的坑

- **改了开关行为，记得同步改面板 / category 的 `detail` 文案**，否则别人按文案理解会和实际不符。
- **总开关 `captureEnabled` 是录制总闸**：光勾类型不会录，得把总开关打开；关掉总开关 = 一次「录制周期」结束 —— **立即清空已抓日志**（清空动作落在 `writeDevDebugFlags` 数据层，任何路径改 `captureEnabled` true → false 都触发，不只 UI handler）、把「类型 / 记录完整内容 / 复制 / 下载」整段 UI 收起；勾选的类型 + `exposeLogDetail` 作为下次的**配置**保留。
- **取消勾选某个捕获类 = 只停此后抓取，不清已有日志**（勾选是纯选择）。想清日志走面板「重置」——它会一并把总开关关掉、清空全部勾选和日志，比"全不勾"更彻底。
- **容量是全局共享的**（100 条 / 1 MB，各类混算）：某一类刷得很猛会把别的类挤掉，排查时注意。删了字符串截短之后每条 response 完整保留，单条体积变大（典型 5–10 KB），1 MB 大约 100 条上下——跟 MAX_LOG_ENTRIES 同档，先到先丢的保护仍然成立。
- **`exposeLogDetail`（记录完整内容）必须复现前开**：它管的是"抓取时存不存完整"，不是导出时才展开。中途打开只对**之后**抓的生效，已经抓下来的折叠版还原不了（原文没存过）。这是用空间换的，符合"大多数时候不需要那堆历史"的设计取舍。
- **存储按分支隔离**：切到别的分支构建，之前的开关状态 / 日志不会带过来，是预期行为。
- **master 上看不到面板是正常的**，要么切开发分支，要么 `VITE_SHOW_BUILD_BADGE=1`。
- **行为开关默认值一律 `false`、捕获类默认不勾**：dev 开关是"出问题时手动打开来隔离变量"的，默认不能改变正常行为。

---

## 十一、TODO：还没接入 devDebug 的日志支线

`makeDebugLogger` 已经把 P1 等价的错误支线接进来了（safeApi 重试、ActiveMsg post-processing / saveMessage / requeue lost / flushInboxToChat、amsg multipart expired）。下面这些还没接，价值递减或工程量大，**单点踩坑时再换成 `log.warn(...)` 即可**（每条改 1 行）：

### P2 — 价值递减的前端支线

都在 `utils/activeMsgRuntime.ts`，按标签搜：

| 标签 | 干嘛 |
|------|------|
| `[ActiveMsg] restore xhs session notes failed` / `persist xhsSession from push failed` | 小红书笔记恢复、会话保存失败 |
| `[ActiveMsg] adopt self-scheduled tasks failed` / `apply remote task mutations failed` | 认领角色自排任务、同步取消改期失败 |
| `[amsg2] 读不到 os_realtime_config` / `os_realtime_config 存的内容解析不了` | 实时感知配置读取失败，这一轮按没配过处理 |
| `[push:toast]` | 通知文案 |
| `[push:memory-palace]` 几条 | 记忆宫殿 stage / 异常 |
| `[flush:emotion_update] apply failed` | 情绪更新落库失败 |
| `[SAR·cloud] 即时对话 SAR 收尾失败` | SAR 收尾失败，消息已落库 |

> 接的姿势就是：模块顶 `const log = makeDebugLogger('amsg', '<Tag>')`（已有就复用），然后 `console.warn('[Tag] event', ...x)` 换成 `log.warn('event', ...x)`。

### SW 端（Service Worker context）

SW 跑在自己的 context，没法直接访问 page 的 `localStorage` / `appendDevDebugLog`。SW 侧的 trace 由 `worker/sw-keep-alive.ts` 的 `traceSw(...)` 写进独立的 `ActiveMsgSwTrace` 库，页面在「导出记录」时合并进同一份（见上文「主动消息的 trace 是另一套」），不进 devDebug 日志。

只打在 SW 控制台、远端拿不到的还有下面几条，要留痕时在旁边补一句 `traceSw(...)`：

| 位置 | 标签 |
|------|------|
| `worker/sw-keep-alive.ts` | `[amsg] pushsubscriptionchange 重订失败` / `写订阅变化标记失败` |
| `public/sw-keep-alive.js` | `[rei-standard-amsg-sw] ...` 系列（amsg-sw 包内的 dedupe / multipart / 通知报错） |

---

## 十二、系统调试终端里的网络失败诊断（面向普通用户）

> 注意：这一节讲的是**所有用户都看得到**的「系统调试终端」（状态栏下方的红色 `SYSTEM ERROR` 胶囊点开的那个），
> 不是上面十一节那个只在开发分支出现的 devDebug 面板。两者是两套东西，别改串了。

### 背景

浏览器出于安全，把下面这些完全不同的事统统报成同一句 `TypeError: Failed to fetch`，不带任何细节：

- 梯子 / 代理把这个域名的连接掐了
- DNS 解析不到
- 浏览器扩展（广告拦截、隐私盾、脚本管理器）在请求发出前就屏蔽了
- 对方**回了响应，但没有 CORS 头**（Cloudflare 限流页、人机验证页、网关错误页都长这样）

旧版日志只记 `URL: xxx` 一行，用户复制出来发到群里，信息量是零。

### 现在记什么

记忆宫殿的「缓冲区提取失败」由提取调用点标注。自检卡和导出的同一条日志显示批次、失败阶段、API 域名、匹配的预设名及请求模型。收到响应头后保留实际 HTTP 状态，读完正文后才进入解析阶段。诊断信息随单次请求传递，覆盖 OpenAI 兼容、Anthropic 原生与自动流式转换。正文、认证头和 URL 查询参数不进入这张卡。

日常展示的外链表情、图片和字体读取失败时沿用各自的占位图或备用字体。全局 fetch 拦截器对已识别的跨站图片、字体读取跳过系统报错和域名复检，原响应或异常仍交给调用方。表情原图缓存、分享卡预览、装扮封面取图和微博配图下载通过 `__sullyHandlesFailure` 处理无扩展名图床及图片代理。手动排查、导出或分享的结果在各自操作界面显示。自定义 App 的举报发不出去时由举报面板给出后路，请求同样带 `__sullyHandlesFailure`。

自定义 App 的联网请求（`utils/customApps/networkSend.ts`）整个绕过全局 fetch 拦截器：`__sullyMeta.appId` 是 `custom_app_network` 的请求原样交给浏览器，不改写请求体、不升级成流式、不进 API 调用记录和「查看报错」。发出去的必须和用户在确认框里看到的一样，里面还可能带着用户的密钥。安装包走 `CapacitorHttp`，本来就不经过 fetch。失败由发送函数记一条 `console.warn`，只有失败种类（跳转、超过大小、超时或中止、代理报错、错误类型名），不写主机，不写地址、请求头、内容和报错原文；App 那边只拿到短码 `network_failed`。

`utils/networkRequestSource.ts` 负责识别请求所属的具体业务子系统并对 URL 脱敏，`utils/networkFailureDiagnosis.ts` 负责把连接层与流式阶段的旁证补齐，`context/OSContext.tsx` 的全局拦截器统一组装为 `SystemLog`：

- **业务模块来源（`source`、`context.category` 与自检提示）**：按协议头、接口路径和本机已配置的服务端点（仅比对域名/路径前缀，不读密钥）区分对话模型（OpenAI `/chat/completions`、`/responses`、Anthropic `/messages`、`/models`）、记忆宫殿（Embedding / Rerank / Supabase 向量库）、主动消息 2.0（直连 Worker 或经大陆中转 `amsg-relay`）、主代理 Worker 各子路由（网易云 `/netease/*`、微博 `/weibo`、WebDAV `/webdav`、GitHub `/github`、点单 MCP、Notion、飞书、小红书、Replicate、网页抓取等）、决策模型（`/decisions`）、语音 TTS/STT（MiniMax / ElevenLabs / Fish Audio）、通用 MCP（直连或 `?target=` 代理）、自定义 App 的联网请求（只认 `__sullyMeta` 里的归属，来源写「自定义 App · 联网」，不写主机、路径和参数：连了哪个主机等于装了哪个 App）、彼方邮局与合写诗、装扮服务及本机静态资源。旁路服务附带 `影响范围` 提示，标明该报错是否与主对话或主动消息推送无关。
- **非 2xx 记录范围与静默入池边界（`shouldLogHttpStatusError` / `isSilentHttpStatusError`）**：上述各业务路由返回非预期 HTTP 错误时均写入 `systemLogs`，并保留响应头中的 `content-type`、`request-id`、`cf-ray`、`retry-after` 等排障线索；网关返回 HTML 错误页时自动剥离内联样式和脚本，仅提取页面标题与 Cloudflare Ray ID。主对话、语音合成、音乐代理（当时在音乐 App 里）、云备份、MCP、装扮及本机静态资源 5xx 等前台可感知失败点亮顶部状态栏提醒胶囊；主动消息后台同步/轮询、Supabase 后台同步、决策模型、不在音乐 App 时的音乐代理，以及没有显式归属的实时感知、微博、小红书、彼方和网页抓取请求以 `silent: true` 静默记入池中，不主动打扰状态栏，可在报错自检弹窗或「设置」底部的「本次运行错误记录」折叠区统一回看和复制。旧版主动消息 Worker 能力探测（`/capabilities`、`/self-update/check`、`/tick-report` 的 404）、主动消息即时对话的补图握手（`/instant-chat` 的 `409 CHAT_BLOBS_MISSING`，前端补传后自动重发）与任务已发完（`/update-message` 的 `404 TASK_NOT_FOUND`）、WebDAV 空目录与 GitHub 备份的 404、同源语音代理的 404、Supabase 旧表缺列的 400（`42703` / `PGRST204`，调用方自动降级）及 MCP 预期的 404/405 协商状态不计入错误。
- **SSE 流内嵌错误还原**：部分代理在返回 `200 OK` 与 `text/event-stream` 响应头后，在 SSE 数据帧中下发 `event: error` 或 `data: {"error": ...}`。流式解析与透明流式升级层将该帧识别为上游接口失败，还原为非 2xx 错误响应并附带具体错误原因，不计入成功调用缓存，也不归为网络连接中断。
- **归属隔离（`explicit` vs `ambient`）**：调用点通过 `__sullyMeta` 显式传入归属时记为 `调用归属（调用点显式标记）`；未传显式归属的裸 `fetch` 只记 `当时前台状态（未显式传归属，可能是后台自动任务）`，防止后台记忆或同步报错串标到当前打开的聊天角色。打包产物的入口或框架分包文件名（如 `main-<hash>`、`vendor-react-<hash>`）不作为模块名展示，框架内部连续调用栈帧在展示与复制时自动折叠。
- **前后台切换线索（`backgroundedDuringRequest`）**：拦截器记录请求在飞期间页面是否触发过 `visibilityState === 'hidden'`。移动端浏览器（尤其 iOS Safari / PWA）在切后台或锁屏时会挂起、切断进行中的连接，切回前台后才抛出 `Load failed`；日志据此优先提示保持前台重试。
- **响应头到达后的流式中断（`stream-interrupted`）**：无论是透明流式升级拼包，还是私聊/见面的原生 `stream: true` 读取，只要已收到 HTTP 响应头后在正文读取途中非预期断开，均归入 `stream-interrupted`，明确区分于连接建立前/CORS 阶段的 `blocked`，且不再额外发起 `no-cors` 根路径探测。
- **URL 与文本凭据脱敏（`sanitizeUrlForLog` / `redactRelayTokensInText`）**：入库前将主动消息 2.0 大陆中转路径中的个人令牌（`/t/<令牌>/<worker域名>/...` → `/t/<redacted>/<worker域名>/...`）、路径首段含密钥的第三方推送域名（`api.day.app` / `api.chuckfang.com`）、敏感查询参数（`key`/`token`/`secret`/`appid`/`xsec_token`/`lat`/`lon` 等）、`user:pass@` 口令以及 `?url=` / `?target=` 内嵌地址中的敏感参数统一替换为 `<redacted>`，保留目标域名与接口路径；报错原文、HTTP 响应回显与 `console.error` 日志中夹带的敏感 URL 与内联凭据（`Bearer`、`MUSIC_U`、`SPT_`、`bark:/meow:/wxpusher:`）也会同步打码。
- **`console.error` 与未捕获异常转换（`describeConsoleErrorArgs` / `formatUnknownError`）**：除拦截 `console.error` 外，挂载后的全局 `error` 与 `unhandledrejection`、应用级错误弹窗也会同步记入错误池。React `ErrorBoundary` 传入的 `componentStack` 归入堆栈区；DOM `Event`、`MediaError`、Supabase 结构化错误及 `Error.cause` 展开为可读原因；形如 `log.error('…', { messageId, error })` 的包装对象只提取错误字段本身，其余业务字段保持 `[object Object]` 以避免带出聊天正文或配置内容。
- **结构化上下文字段与导出格式（`buildSystemLogsExportPayload`）**：每条日志带本地时区可读时间 `time`、构建版本 `context.build` 及结构化诊断字段。报错自检弹窗的「复制全部」与设置底部的「复制记录」统一输出包含版本元信息与完整 `logs` 数组的结构化 JSON；当剪贴板权限受限时自动回退到手动复制文本框。

两个关键探针：

1. **Resource Timing 的 `responseStatus`**：拿到 `Timing-Allow-Origin` 授权时可读状态码。它 > 0 说明对方已返回响应，问题在响应头/CORS 或限流页，不在网络连通性。
2. **no-cors 连通性复检**：`mode: 'no-cors'` 不做 CORS 校验，只要网络路径通就会拿到 opaque 响应。结论异步回填到同一条日志的 `detail` 与 `context.reachability`。

### 失败分类与复检边界

`AbortSignal.timeout()` 抛出的是 **`TimeoutError` / "signal timed out"**，分类时与主动取消区分：

- `aborted`（AbortError）= 调用方主动取消，不做复检，也不触发终端顶部的网络自查折叠卡；
- `stream-interrupted` = 响应头已到达、正文流中途断开，域名与 CORS 均已验证通过，不做复检；
- `timeout` / `blocked` / `unknown` = 需要继续排查连通性，统一由 `shouldProbeReachability(kind)` 放行复检。

终端顶部的「网络连接失败？请按以下顺序自查」折叠卡片统一走 `shouldShowNetworkSelfCheck(systemLogs)` 判断，不依赖硬编码的 `source` 字符串。

### 「失败得多快」只能当线索

`readStallHint()` 拿耗时缩小排查范围。耗时不能区分 DNS、握手、上游处理和响应的 CORS 检查，提示只列可能，不下定论：

- **5 秒以上才失败** ⇒ 可能是代理或连接等待、上游处理、传输中断，也可能是较晚返回的响应被 CORS 拦截。
- **0.3 秒以内就失败** ⇒ 可能是快速的 CORS 拒绝、DNS 或代理失败、扩展拦截，不能据此认定请求没发出去。

中间地带（0.3–5s）不硬猜，宁可不输出——瞎猜比不说更容易把人带偏。

### 改这块时的坑

- **复检必须用 `originalFetch`**（拦截器闭包里那个未打补丁的），用打过补丁的 `window.fetch` 会让探测自己
  失败时再写一条日志，一条网络错误滚成一屏。
- **复检打的是域名根路径，不是原地址**：原地址可能是有副作用的接口（发帖、下单），复检不该顺手触发它；
  而 DNS / 梯子 / 防火墙 / 扩展拦的都是整个域名，打根路径一样测得出来。
- **同域名 30s 冷却**：一串请求同时炸时不能对同一个域名连打探测；冷却命中返回 `cooldown`，
  日志里明说「看上一条」，不能一声不吭让人以为漏了。
- **哪些类要复检看 `shouldProbeReachability()`**：主动取消 / 混合内容 / 地址非法 / 离线已经有确定结论，再打一次纯属浪费。
- 判定全是纯函数，回归守卫在 `utils/networkFailureDiagnosis.test.ts`——改文案时先看那份测试想守的是什么。
- **输出上限太小的自检**：`textErrorAdvice` 认出「输出上限（max_tokens）太小」（公共层统一文案，见 [`api-call-log.md`](./api-call-log.md)「达到输出上限且没有正文」）或「用完输出额度」时，归成「输出上限太小」，建议调大这项功能用的最大输出（多数在 API 配置「高级」的「最大生成 Token」，剧情见面等有自己的「最大输出」），或调低、关闭思考；上限写死的短版文案（由 `isFixedOutputLimitText` 认出，除固定片段 `OUTPUT_LIMIT_FIXED_MARKER` 外也认旧日志里的说法）只建议调低思考并反馈；排在通用「回复被截断」之前。「被截断」那条也指向调上限：额度不够时原样重新生成大概率还是一样。`errorSelfCheck.ts` 从 `utils/outputLimit.ts` 只引一个字符串常量和这个识别函数；`outputLimit.ts` 里不放顶层拼接出来的常量，免得被一起打进 amsg Worker。
- **安装包文案靠调用方传参**：`networkFailureDiagnosis.ts` 和 `errorSelfCheck.ts` 有一部分会被打进 amsg Worker，所以这两个文件不读平台、不引用 `utils/iosPackage.ts`。客户端调用方（`OSContext.tsx`、`StatusBar.tsx`）把 `IS_PACKAGED_APP` 作为 `isPackagedApp` 传进来（iOS 与安卓安装包都为 true），为 true 时「浏览器」换成「系统」，扩展相关的原因和排查项去掉；不传时与网页版逐字一致。`networkRequestSource.ts` 的来源识别和自检提示沿用同一个参数，影响范围里的「浏览器」换成「应用」。

### 哪些失败进「查看报错」

`console.error` 和没人接住的 Promise 拒绝都会写进错误池、点亮状态栏的报错胶囊，所以一条失败该不该走这两条路，看用户需不需要知道：

- **用户亲手发起、没做成、后果要知道的**（保存没落库、消息没发出、删除没成功、备份没交出）：提示一次。已经弹了提示条或在界面上写了「保存失败」，就只 `console.warn`，不再 `console.error`，免得同一次失败出现两处。
- **例外：本机设置和草稿没写进 `SullyOS_LocalDocuments`**。提示条是全局的，说不出是哪一项、为什么，所以同时 `console.error` 一条，提示条里指向「查看报错」。日志带原始错误、登记过的键名（`localDocumentLabel` 去掉前缀后面的角色名和编号）、字符数，以及当时页面在前台还是后台，不带内容。写入失败会先重新连接再试一次（空间不足除外），两次都失败才提示，日志里两次的原因都有。没读到其他页面的改动不算保存失败，只记 warn。实现在 `utils/userSpaces.ts` 的 `prepareSpaceDocuments`。
- **后台、附带、尽力而为的写入**（识图描述这类缓存、阅读位置、角色在彼方的足迹、调用记录、统计、诊断痕迹）和**会自动重来的后台流程**（事件盒压缩期间原料被改，本轮作废、下轮再压）：调用方接住，只 `console.warn`。这类失败不能拦住用户正在做的事，例如识图描述没写回时本轮照样带上描述，通话里清旧快照失败不挡这一轮。
- **云端代跑**：
  - 记忆提取在云端报错、截断、空正文、解析不出来的，与本机自动提取失败一样 `console.error`，用同一张诊断卡（`utils/memoryPalace/extractionCloud.ts` 的 `reportCloudExtractionFailure`）。
  - 事件压缩在云端报错、截断、解析不出来，与本机一样 `console.error`；等结果期间原料被改而作废只 warn。认知消化与本机自动消化一样只 warn。送达失败、写库失败的分法同下一条。
  - 门牌整理与本机整理失败一样只 warn，门牌保持不动。
  - 任务丢失、结果取不回、输入丢失这类送达失败，过了 30 分钟的失败间隔会重新提取，只 `console.warn`。向量化或写库失败时结果留着下次再处理，也只 warn；连续 5 次入不了库、放弃这份结果时才 `console.error`。
  - 见面的云端回复失败，页面在等时按下面「原处已提示」记（`logShownInPlace`）；页面已经关掉的先只有 warn，重新打开后回到那一场时再按「原处已提示」记。落地时 SAR 外显与事件写不回去、见面回执没能销账、云端快照没能打脏，都只 warn，回复照常保存。
- **取消、`AbortError`、远程图片或图床取不到而界面已有兜底的**：不进错误池。界面自己提示失败的取图请求带 `__sullyHandlesFailure`（例如聊天大图的「保存图片」）；`shareOrDownloadBlob` 同理传 `handlesFailure: true`，分享出错只记 warn、照常抛给调用方。
- **用户没同意向模型服务商发送内容**（iOS 安装包的发送前同意）：请求没有发出去，是用户的选择。`console.error` 的捕获处和未处理拒绝处按报错文字认出这一类，改记 `console.warn`；`showError` 照常弹窗说明原因，不写日志。见 [`in-use-notices.md`](./in-use-notices.md#没同意不算故障)。

#### 原处已提示

小红书 Lite 的连接与笔记测试、私聊短链展开、详情读取和手动补卡，原处显示失败原因，另用 `logShownInPlace` 写一条可在「本次运行错误记录」回看的诊断。代理可能用 HTTP 200 包裹小红书的 HTTP 错误或业务拒绝，按步骤区分服务和上游状态、数字业务码、耗时与固定原因。请求标记 `__sullyHandlesFailure`，避免再写可能夹带分享参数的原始响应。Cookie、账号、分享链接、笔记内容和上游自由文本都不放进这条记录。

发起请求的界面会在原处写明失败原因时，日志照记（带 `silent`，能在「查看报错」里回看和复制），但不亮状态栏的报错胶囊，同一次失败只提示一处。标记在 `utils/requestFailure.ts`：

- 经 `utils/generationRuns.ts`（`useGeneration`）发起的，把 `gen.signal` 传给请求即可，拦截器按 signal 认出来。任务里抛出的非请求错误（格式解析失败等）由它带着原始错误记一条；请求失败拦截器已经记过，不重复。用户点了停止的不记。
- 自己新建 `AbortController` 转发停止的，signal 换了就认不出来，要把标记带过去：`markSignalShownInPlace(controller.signal)`，或在请求上写 `__sullyShownInPlace: isShownInPlace({ signal })`。标记在失败那一刻才读，一轮请求被自动和手动共用时，手动那处接进来再标、离开时撤掉（日程生成就是这样）。
- 没用它的调用点，在请求参数上挂 `__sullyShownInPlace: true`；非请求错误用 `logShownInPlace(说明, error)` 代替 `console.error`。
- 服务商忙、会自动再发的那次失败同样带 `silent`，只有最后一次按上面的规则报，见 [`api-call-log.md`](./api-call-log.md#自动重试)。
- 只有确实在原处显示了失败的才能挂，否则用户什么也看不到。界面不显示、有兜底的，仍用 `__sullyHandlesFailure` 或 `console.warn`。

拦截器按 API 配置归因得到的说明会带给调用方：`safeFetchJson` 抛的错误上有 `advice`（标题和建议），服务商给了状态码的还有 `httpStatus`，界面用 `describeGenerationError` 取。没拿到响应的（断网、超时）直接写在错误对象上；拿到响应之后才失败的，拦截器随响应登记一个归因函数，读正文的一方失败时再取，所以换了响应对象（`clone()`、重新 `new Response`）就取不到。各状态码的建议在 `errorSelfCheck.ts` 的 `httpStatusAction`。

同一类写入按谁发起分开处理：Spark 刷新存帖失败，Spark 里手动刷新的进错误池，桌面组件的刷新（多是后台自动跑）只记 warn；彼方会话引擎、家园引擎按需加载失败，后台调度只记 warn、下次到点再试，用户手动登入、观测、重演的弹一句提示。

删除、清空这类用户亲手的操作要等库里写完再报成功、改界面，失败只弹一条失败提示（Spark 删帖与清空推荐流、捏人器删自定义部件、一起写小说生成或保存创作档案）。

回复、通话、见面流程里附在消息上的元数据（SAR 外显与事件、「被截断」标记、通话重 roll 的表演记录、剧情镜像对照表）写不进去时只记 warn，回复照常保存和显示，做法同云端的 `utils/sarModuleCloudSettle.ts`。回归在 `utils/attachedMetadataWrites.test.ts`。

#### 写库失败只提示一次

角色和用户资料（`updateCharacter`、`updateUserProfile`、分组改名和删除）写库失败时，返回的 promise 带着原错误 reject：

- 调用方接住了，由它给出更具体的提示（比如「美化保存失败，请重试」、彼方称号的行内报错），不再弹通用提示；
- 没人接住，冒成未处理拒绝时，全局处理器认出这是资料写库失败，只弹一句「角色资料保存失败」这类通用提示，不写错误池；同一句 3 秒内只弹一次，配额满时后台接连失败也不会刷屏。实现在 `utils/saveFailureNotice.ts`，回归在 `utils/saveFailureNotice.test.ts`。收藏名单无法读取、删除消息或相册图片前无法读取已收藏的图片，也用同一套登记：名单整份写回，读取失败当成空列表会覆盖原有收藏，所以收藏、取消收藏和删除都中止（`utils/favoritesIndex.ts`）。原图本来就是空的（仅恢复过文字备份）不算失败，照常删除，收藏保留。

所以不要给这几个函数的返回值挂 `.catch(() => {})` 吞掉失败：那样用户什么也看不到。只关心成功时写 `.then(成功提示)` 即可。

用户没有亲手发起的附带写入（离开后消息、见面离开提醒和角色工具的任务清单记账，提示音被拦后自动修设置，清掉过期的上下文起点，回复后推进 SAR 模块，彼方熔断后关掉自主登入，自定义 App 改完记忆后同步进内存，自习室结课日记，日记归档后同步进内存）用 `warnOnSaveFailure(updateCharacter(...), '标签')` 包一层：失败只记 warn，不弹通用提示。内存里已是新值，下次保存这份资料会整份带上。在 `async` 流程里、外层已有 try 记 warn 的（通话结束后的记忆整理），直接 `await` 让外层接住。回归在 `utils/dateLeaveReminder.test.ts`。

### 用户侧自查清单

`networkSelfCheckSteps`（`utils/networkFailureDiagnosis.ts`）给调试终端（`components/os/StatusBar.tsx`，网络类错误时折叠展示）用。
步骤表里只在网页版或只在安装包里做得到的几步用 `only` 登记，不要在界面上按文字过滤。

## SAR 剧情与表情校对

扳手内仅在 `pnpm dev` 显示此开关，默认关闭；开启后临时开放名册全部 84 段原稿及逐句表情编辑、分支返回和 JSON 导出。关闭立即恢复真实收藏锁定，未解锁预览退出；不修改星级、奖励或收藏记录，既有校对草稿保留。正式构建即使手动解锁扳手也不能启用。开关按分支随调试标志保存，细节见 [SAR 个人线](./sar-personal-lines.md)。

## 家园自主行为观察（2026-10-04）
扳手面板顶部的 HomeCompanionDebug 读取 utils/homeCompanionDebug.ts 的会话内快照。useHomeCompanion 在原有三秒决策周期发布当前阻塞条件、坐姿、距离、冷却、判断/尝试/启动/失败次数及最近八次尝试；editor 返回实际寻路失败或降级原因。面板一秒刷新倒计时，不主动调用引擎，不触发 LLM。仅在 isDevDebugAvailable 门禁内可读写，不持久化，不收录聊天/门牌文本；不属于 capture 日志，无须打开记录日志。家园退出/挂起标记已停止，重新挂载重置计数；启动数不是完成数。日程家具动作的并行槽限制另行提示，不能把这份陪伴统计当作全部日程执行记录。

### 私聊与家园请求准备耗时（2026-10-08）

共享 `buildChatRequestPayload` 提供本地 `onPreparationStage`，将识图、记忆召回、提示词组装、协同文件柜、家园任务回执分别计时，保留原顺序和内容。家园进度区分「记忆召回」「组装提示词」，`Home timing` 的 API 日志记录对应毫秒数；ChatApp 原有 `[send→API]` 汇总增加 `payload.memory` / `payload.prompt` 等字段。计时从 `KeepAlive.start()` 前开始，`keepAlive` 单列 SW 准备等待，避免首次请求等待被漏算。`payload` 是总时间，其子阶段不得相加后再与它累加。此处只加阶段名与耗时，不加遥测、不记录正文；真实设备的额外等待需要同角色、同配置的日志对照，不能用隔离测试耗时替代。范围内已存在的家园输入不再额外整份读取角色；新输入仍读持久化记录核对范围，范围外重试继续拒绝。

### 3D 素材的正常取消

`Home3DView` 将实际编辑器初始化推迟到微任务，跳过 StrictMode 已清理的首次 effect，不发出废弃的素材请求。卸载时由 signal 通知编辑器清理，取消原因标记为 `Home3D disposed`。全局 fetch 日志只对 room3d 路径、信号确已取消且原因为该标记的 AbortError 不生成网络故障日志；仍把异常交回调用方。未标记取消、超时、HTTP 失败和真实联网失败保持原有诊断。回归：homeEditorLifecycle / homeAssetCancellation / networkFailureDiagnosis。

### 同行 demo 的本轮调试

同行输入区上方提供默认收起的「本轮调试」，直接查看短回复、召回、上下文准备、长回复和播放的同轴时间线，以及两次实际交给共享传输层的完整请求消息。它是用户主动要求的 demo 内检查入口，不依赖全局扳手解锁或 capture 开关；只在同行页面内存保留最近 5 轮，换角色/离开清空，不写全局日志、持久存储或遥测，不记录请求地址与鉴权头。迟到结果无法更新已打断轮次。实现位于 `utils/companion/debug.ts` 与 `components/companion/CompanionDebugPanel.tsx`，计时口径和读图例子见 [同行 demo](./companion-demo.md#同行内的调试面板)。
