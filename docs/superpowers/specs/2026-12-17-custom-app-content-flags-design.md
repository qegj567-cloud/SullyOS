# 自定义 App 审核敏感内容标记与非 iOS 分流

## 这是什么

审核人在 Discord 审核自定义 App 时，可以给包含成人暴露、血腥猎奇或其他敏感内容的作品打上一到三个敏感标签并放行过审。

打了敏感标签的过审包：

- **网页版与安卓包**：与普通无标过审包一样享受过审待遇（不标「未经审核」、支持安装链接分享、支持写入「不再询问」）。应用市场默认折叠这类应用，用户手动点开「显示敏感内容」后才列出，并在应用市场、详情页、安装确认页和已装详情页醒目标出具体标签。
- **iOS 安装包（TestFlight）**：全链路屏蔽。应用市场看不到；安装链接与通用链接直接拒装；从网页版备份迁入的带标包留在库里保证往返无损，桌面不画图标、应用管理列表变淡不可打开；已发出的旧版 TestFlight 不认识新的名单字段和目录字段，同样看不到、装不上、跑不起来。
- **Discord 社区论坛**：与普通论坛频道分流，带标应用发布到单独配置的年龄限制论坛频道，首楼注明所带标签及平台适用范围。进年龄限制频道需要 Discord 判定或认证为成年。

包本身的格式（`manifest.json`、`app.js`、图标）和指纹算法不变，标签完全由审核后端登记并随名单与目录分发。

## 标签定义

客户端、审核后端与中转机器人共用同一组固定枚举，保存时去重并固定按表中顺序排列：

| 代号 | 展示文案 | 适用范围 |
|------|----------|----------|
| `adult` | 成人 / 暴露 | 情趣、露骨性描写、暴露擦边内容 |
| `gore` | 血腥 / 猎奇 | 肢解、食人、重度血腥残害内容 |
| `sensitive` | 其他敏感内容 | 不适合进 iOS 包或需要提前避雷的其他敏感题材 |

只要带了其中任意一项，该版本即归入限制级过审（仅非 iOS 可用、应用市场默认折叠、发往年龄限制论坛）。三项全空即为普通全平台过审。

## 审核后端与公开协议

### 数据库（D1）

新增迁移 `worker/app-review/migrations/0004_content_flags.sql`：

```sql
ALTER TABLE apps ADD COLUMN content_flags TEXT NOT NULL DEFAULT '[]';
```

已有过审记录默认 `'[]'`，保持无标全平台过审不变。

### 公开接口

| 接口 | 改动 |
|------|------|
| `GET /list` | `reviewed` 只包含 `status = 'reviewed' AND content_flags = '[]'` 的指纹；新增 `restricted` 对象（键为指纹，值为标签代号数组），包含 `status = 'reviewed' AND content_flags != '[]'` 的版本；`revoked` 不变 |
| `GET /catalog` | `apps` 只放最新过审版本无标的条目；最新过审版本带标的条目放进新增的 `restrictedApps` 数组，每条比 `apps` 的条目多一个 `contentFlags` 字段（如 `["adult", "gore"]`） |
| `GET /packages/<指纹>.zip`、`/icons/<指纹>`、`/screenshots/<哈希>` | 不变，只要 `status = 'reviewed'` 即正常返回，供网页版和安卓包下载 |

`GET /list` 示例：

```json
{
  "v": 1,
  "reviewed": ["aaa..."],
  "restricted": {
    "bbb...": ["adult", "gore"]
  },
  "revoked": {}
}
```

把带标指纹从 `reviewed` 移入 `restricted`、把带标条目从 `apps` 移入 `restrictedApps`，是同一个思路：旧客户端只认原来的两个键，新键里的东西对它们不存在。已经发出的旧版 iOS 安装包因此在不升级客户端的情况下也看不到带标 App 的名字、图标和截图，装不上也跑不起来，不留旧客户端后门。

目录仍是「每个 App 只列最新通过的那个版本」：最新版本带标，这个 App 整个进 `restrictedApps`，不退回去在 `apps` 里列更早的无标版本。和「最新版本被撤销不退回」是同一条规矩，iOS 和旧客户端上这个 App 就是看不到。

### 上线顺序

新前端全量上线之后，才开始给包打标。旧网页客户端会把带标版本当成没过审：已装的降成未审，「不再询问」的授权被清掉，换上新前端后能恢复过审，但这项授权不会回来。上线时还没有任何带标的包，按这个顺序就碰不到这种情况。审核后端和中转机器人可以先部署，没打标之前 `restricted` 与 `restrictedApps` 都是空的。

### 管理接口

| 接口 | 改动 |
|------|------|
| `POST /admin/approve` | 请求体新增可选 `contentFlags: string[]`（缺省按 `[]` 处理，含未知代号回 `400`），写入 `apps.content_flags`，同批次执行 `rebuildList` 与 `rebuildCatalog`，响应带回规范化后的 `contentFlags` |
| `POST /admin/set-flags` | 新增。请求体 `{ fingerprint, contentFlags, reviewerId }`，仅允许修改仍在 `status = 'reviewed'` 的版本（未登记回 `404`，已撤销回 `409`）。整组替换 `content_flags`；若在「无标 ↔ 带标」之间跨越且原行已有 `post_url`，一并清空 `post_url` 并在响应中带回 `clearedPostUrl` 供机器人提示审核人处理旧帖；同批次执行 `rebuildList` 与 `rebuildCatalog` |
| `POST /admin/inspect`、`GET /admin/lookup`、`POST /admin/screenshots` | 返回的版本信息均带上 `contentFlags`，保证送审比对、查询以及作者单独更新截图重拼论坛首楼时不丢失敏感标签提示 |

## Discord 审核与双论坛频道分流

### 审核操作

1. **送审消息按钮**：zip 送审消息的操作行改为三个按钮——`通过`、`标记通过`、`退回`（截图更新审核消息保持 `通过`、`退回` 两个按钮不变）。
2. **`标记通过` 弹窗**：点击后弹出 Discord Modal（`type: 18` Label 内嵌 `type: 3` String Select，`min_values: 1, max_values: 3`），审核人勾选一到三项标签提交后调用 `/admin/approve`。
3. **回执与作者通知**：带标通过时，审核频道消息与发给作者的私信均写明所打标签及「仅网页版与安卓版可用，iOS 测试版不可安装」。
4. **`/应用标记` 命令**：仅认「应用审核」身份组。参数为必填 `指纹` 加三个可选布尔开关（`成人暴露`、`血腥猎奇`、`其他敏感`），至少要给一个开关，一个都没给就回复用法、不改任何东西。给了的开关按值加上或去掉对应标签，没给的保持原样；机器人先经 `/admin/lookup` 读出当前标签，算出整组后调用 `/admin/set-flags`。要清空标签恢复全平台过审，就把已有的标签逐个设为否。
   - 修改后若该版本已有论坛帖子且未跨越「无标 ↔ 带标」频道边界（例如从单标改为双标），机器人自动编辑该帖首楼更新标签提示；
   - 若跨越了频道边界且原行有旧帖，后端已清空 `post_url`，机器人在命令回复中附上旧帖链接，提醒审核人手动删除旧频道里的帖子，并私聊作者可在新频道重新点击发布或重发。

### 双论坛频道分流

- 中转服务新增可选环境变量 `APP_MARKET_MATURE_FORUM_ID`，对应 Discord 中开启了「年龄限制（Age-Restricted）」的专属论坛频道；原有的 `APP_MARKET_FORUM_ID` 只用于无标应用。
- 通过私信里的「发布到论坛」按钮仅在当前版本对应的目标论坛已配置时才显示；点击发布时按该版本当前登记的 `contentFlags` 决定目标频道，未配置 `APP_MARKET_MATURE_FORUM_ID` 时直接提示「敏感内容论坛频道还没配置，暂时不能发布」，不回退到普通论坛。
- 带标版本的论坛首楼正文增加一行：`内容提示：<标签中文顿号拼接>（仅网页版与安卓版可用）`。
- **续旧帖的同频道校验**：查找同一作者、同一 `appId` 的历史帖子时，先请求 `GET /channels/{thread_id}` 检查其 `parent_id` 是否等于本次目标论坛频道 ID。只有父频道一致时才在旧帖里跟帖并更新首楼；不一致（例如旧版无标在普通区、新版带标要去年龄限制区）时直接在目标频道另开新帖。

## 客户端行为

### 平台门禁与名单解析

- `utils/iosPackage.ts` 的 `IosOmittedFeature` 新增 `'restrictedCustomApps'`（网页版与安卓包为 `true`，iOS 安装包为 `false`）。
- `utils/customApps/review.ts`：
  - `CustomAppReviewList` 增加 `restricted: Record<string, CustomAppContentFlag[]>`（解析旧缓存缺省时视为空对象 `{}`；条目值为空数组或全是不认识代号的丢弃；同一指纹同时出现在 `revoked` 时按 `'revoked'` 算）。
  - `customAppReviewStatus(fingerprint, list)` 返回 `'reviewed' | 'restricted' | 'revoked' | 'none'`，并提供 `customAppContentFlags(fingerprint, list): CustomAppContentFlag[]`。
- `utils/customApps/catalog.ts`：`CustomAppCatalogEntry` 增加 `contentFlags: CustomAppContentFlag[]`，`apps` 里的条目为 `[]`，`restrictedApps` 里的条目取自字段（空数组或全是不认识代号的丢弃）。本机存的旧目录没有 `restrictedApps` 时视为空数组。两个数组合并后再按 App 标识去重、按通过时间排序。
- 本机已安装记录不存标签，`source` 按平台决定：
  - **网页版与安卓包**：`status` 为 `'reviewed'` 或 `'restricted'` 时，`source` 均记为 `'reviewed'`。
  - **iOS 安装包**：只有 `status === 'reviewed'` 时 `source` 才记为 `'reviewed'`；`status === 'restricted'` 在本机记为 `source: 'file'`（不写入 `writeNoAsk`），保证桌面隐藏、应用管理置灰及备份往返无损。
- 界面要显示某个已装 App 的标签时，拿它的指纹对本机存的审核名单（`readStoredCustomAppReviewList()`）现查。标签不进已装记录，是因为网页端带标和无标的版本 `source` 都是 `'reviewed'`，核对名单时按 `source` 没变就跳过这一行，存在行上的标签在事后改标时会同步不上；现查也省掉了恢复备份时清洗标签这一步，备份里本来就没有标签可伪造。

### 网页版与安卓包界面

1. **应用市场默认折叠**（`apps/AppMarketApp.tsx`、`components/customApps/AppMarketHome.tsx`）：
   - 组件内用本地瞬态 `showSensitive`（默认 `false`，离开应用市场即重置，不存 `localStorage`）。
   - 未展开时只渲染 `contentFlags.length === 0` 的条目（即来自 `apps` 的条目）；若目录中存在带标条目，列表下方显示展开行「显示敏感内容（N 个）」（当目录里全是带标条目时居中展示提示与展开按钮），点开后列出带标条目并可收起。
2. **标签胶囊展示**：
   - 抽一个轻量公共组件 `CustomAppFlagBadges`，在应用市场列表项、应用市场详情页、安装确认页（按当前包指纹查本机名单得出标签，覆盖应用市场、链接安装和文件导入三条路径）以及已装应用详情页头部统一展示标签胶囊。

### iOS 安装包拦截提示

| 入口 | 行为 |
|------|------|
| 应用市场（`AppMarketApp.tsx`） | 过滤掉所有 `entry.contentFlags.length > 0` 的条目，不展示折叠开关；已发出的旧包本来就只读 `apps`，同样看不到 |
| 链接安装与通用链接（`installLink.ts`） | `status === 'restricted'` 且 `!packageHas('restrictedCustomApps')` 时不下载包，直接抛 `CustomAppLinkError('platform-restricted', '此应用包含敏感内容，仅支持网页版与安卓版')` |
| 安装写库守卫（`installed.ts`） | `installCustomApp` 在 iOS 端遇到 `status === 'restricted'` 时抛 `CustomAppInstallRefusedError('此应用包含敏感内容，仅支持网页版与安卓版')` |
| 应用管理（`AppManagerApp.tsx`） | 带标应用 `source === 'file'`，沿用现有的未审包处理：列表里变淡、点不开；行上显示标签胶囊，看得出为什么打不开 |
| 启动运行页守卫（`reviewSync.ts`、`CustomAppRunner.tsx`） | 兜底：名单在打开 App 的那一刻才变成带标时，应用管理还没来得及置灰。`CustomAppLaunchCheck` 在 `blocked: true` 时附带 `blockedReason?: 'unreviewed' | 'restricted'`；命中 `'restricted'` 时运行页显示「此应用包含敏感内容，仅支持网页版与安卓版」，普通未审包保持「此版本仅支持运行通过审核的应用」 |
| 桌面图标与备份往返 | 带标应用在 iOS 端 `source === 'file'`，桌面不画图标，原格子坐标经 `mergeLayoutForSave` / `launcherOrderForSave` 原位保留；导回网页版拉到名单后恢复过审态与桌面位置，标签照常从名单现查 |

## 统计、文档与测试联动

1. **Umami 使用统计**（`utils/customAppAnalytics.ts`、`docs/analytics.md`）：
   - `LINK_RESULT` 增加固定白名单值 `'platform-restricted': '此平台不可用'`，不采集任何具体标签代号或应用指纹；补齐分析测试与隐私回归断言。
2. **文档同步**：
   - 更新 `docs/custom-apps.md`（含「上线顺序」）、`docs/ios-package.md`、`docs/amsg2-relay.md`、`docs/analytics.md`、`docs/sully-11-handbook.md`。
3. **测试覆盖**：
   - `worker/app-review/src/index.test.ts`：无标/带标通过、`/list` 分桶、`/catalog` 的 `apps` 里不出现带标条目且带标条目只在 `restrictedApps`、最新版本带标时不退回列旧的无标版本、`/admin/set-flags` 改标与跨频道清 `postUrl`、撤销后从 `restricted` 撤下、截图更新保留 `contentFlags`。
   - `infra/amsg-relay/test_relay.py`：`标记通过` 按钮与多选弹窗、`/应用标记` 一个开关都没给时不改、只改给了的开关、双论坛频道分流、跨频道更新不串旧帖、未配年龄限制频道时不回退普通区。
   - 前端单元测试（`review.test.ts`、`catalog.test.ts`、`installLink.test.ts`、`installed.test.ts`、`reviewSync.test.ts`、`customAppsPackageGate.test.ts`）：名单与目录兼容解析（旧缓存缺新键）、用现在的解析器读新格式目录时 `apps` 里没有带标条目（钉住旧客户端看不到）、网页端带标按过审算与折叠过滤、iOS 全链路拦截文案与数据往返无损。

## 涉及的文件

| 文件 | 改动 |
|------|------|
| `worker/app-review/migrations/0004_content_flags.sql` | 新增 `apps.content_flags` 列 |
| `worker/app-review/src/index.ts`、`index.test.ts` | `/list` 分桶、`/catalog` 分出 `restrictedApps`、`/admin/approve` 与 `/admin/set-flags` 及查询返回 |
| `infra/amsg-relay/relay.py`、`test_relay.py` | `标记通过` 交互、`/应用标记` 命令、`APP_MARKET_MATURE_FORUM_ID` 分流与父频道核对 |
| `utils/iosPackage.ts` | 新增 `'restrictedCustomApps'` 门禁项 |
| `utils/customApps/types.ts`、`review.ts`、`catalog.ts` | 标签类型与文案、名单 `restricted` 解析、目录 `restrictedApps` 解析与合并 |
| `utils/customApps/installLink.ts`、`installed.ts`、`reviewSync.ts` | 按平台定来源、iOS 拒装拒跑原因 |
| `apps/AppMarketApp.tsx`、`components/customApps/AppMarketHome.tsx`、`apps/AppManagerApp.tsx`、`apps/CustomAppRunner.tsx` | 应用市场默认折叠、全入口标签胶囊、iOS 敏感限制提示 |
| `utils/customAppAnalytics.ts`、`utils/customAppAnalytics.test.ts` | 链接安装新增 `'platform-restricted'` 固定枚举 |
| `utils/customApps/*.test.ts`、`utils/customAppsPackageGate.test.ts` | 上述全部客户端与 iOS 门禁回归测试 |
| `docs/custom-apps.md`、`docs/ios-package.md`、`docs/amsg2-relay.md`、`docs/analytics.md`、`docs/sully-11-handbook.md` | 文档与手册同步 |
