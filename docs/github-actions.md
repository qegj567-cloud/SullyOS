# GitHub Actions 与 PR 自动打标签

仓库自动化工作流位于 [`.github/workflows/`](../.github/workflows/)，PR 模块标签规则位于 [`.github/labeler.yml`](../.github/labeler.yml)，PR 规模统计脚本位于 [`scripts/pr-size-labeler.mjs`](../scripts/pr-size-labeler.mjs)。

## 工作流一览

| 文件 | 触发时机 | 作用 |
|------|----------|------|
| `pr-labeler.yml` | `pull_request`（打开、更新、重开） | 按改动路径贴模块与平台标签，按有效改动行数贴五档规模标签 |
| `on-close-cleanup.yml` | `issues` / `pull_request`（关闭） | 摘除 `needs triage`、`needs info`、`needs design` 流程标签 |
| `pr-lockfile-guard.yml` | `pull_request`（动到 `pnpm-lock.yaml`） | 拦截指向仓库外部目录的本地 `link:` 依赖 |
| `typecheck.yml` | `pull_request`（动到 TS 源码、`tsconfig*.json`、`package.json` 或锁文件） | 对产品代码跑 `pnpm typecheck`，有类型错误即失败 |
| `test-backup.yml` | `pull_request`（不按路径过滤） | 跑备份、恢复与用户空间相关测试（`pnpm test:backup`） |
| `test-amsg-relay.yml` | `push` / `pull_request`（动到 `infra/amsg-relay/**`） | 在 Python 3.12 + aiohttp 3.9.1 下跑主动消息中转单测 |
| `deploy-cloudflare-worker.yml` | `master` 推送 / 手动触发 | 构建正式版静态站并部署到 Cloudflare Workers（`sully-os-site`） |
| `deploy-pages.yml` | 默认分支推送 / 手动触发 | 构建相对路径版静态站并部署到 GitHub Pages |
| `deploy-canary.yml` | `canary` 推送 / 手动触发 | 先把 Worker 包同步到部署仓库 `canary` 分支，再把豆包语音的 WebSocket 转发部署到主代理域名（正式版也在用）并检查握手，最后部署 `friedsully.com/canary*`，见 [`canary-channel.md`](./canary-channel.md) |
| `deploy-companion-test.yml` | `codex/companion-api-guide` 推送 / 手动触发 | 构建并部署同行测试站，见 [`companion-demo.md`](./companion-demo.md) |
| `sync-workers-repo.yml` | `master` 推送（命中 Worker 相关路径）/ `canary` 调用 / 手动触发 | 从源码重打 `amsg`，连同手写的 `mcp-proxy` 一起同步到 `Tosd0/sullyos-workers` |
| `deploy-proxy-worker.yml` | `master` 推送（动到 `worker/index.js` 或部署脚本）/ 手动触发 | 更新主代理 Worker 正文并保留线上已有绑定；支持手动只读 `list` 盘点 |
| `deploy-apns-relay.yml` | `master` 或 `dev` 推送（动到 `worker/apns-relay/**`）/ 手动触发 | 部署 iOS 原生推送转发点；`dev` 同步触发供 TestFlight 内测联调 |
| `build-ios.yml` | 手动触发 | 在云端 Mac 上编译未签名的 iOS 归档，下载回本机签名上传，见 [`ios-package.md`](./ios-package.md#在云端编译) |
| `privacy-audit.yml` | 每日定时 / `master` 动到审计配置与脚本 / 手动触发 | 公网外部核对与 SSH 受限通道内部核对 Umami 实例隐私约束 |

## PR 触发器与外部 Fork 边界

GitHub 在公开仓库默认拦截未配置放行策略的 `pull_request_target` 事件。`pr-labeler.yml` 与 `on-close-cleanup.yml` 统一使用 `pull_request`：

- **同仓分支 PR**：`GITHUB_TOKEN` 具备 `issues: write` 与 `pull-requests: write`，正常增删标签。
- **外部 fork PR**：GitHub 强制下发只读令牌，工作流通过 `github.event.pull_request.head.repo.full_name == github.repository` 自动跳过写标签步骤，保持状态绿灯而不触发 `403`。

`pr-labeler.yml` 通过稀疏检出（只拉取 `.github/` 与 `scripts/`）在同一个 Job 内串行执行模块贴标与规模贴标，避免拉取大型静态资源，也防止两个并发任务同时写标签互相覆盖。

## 类型检查（`typecheck.yml`）

构建只经 Vite 转译、不做类型检查，类型错误不会让构建失败，所以在 PR 上单独跑一道闸。本地运行 `pnpm typecheck`，它按 [`tsconfig.typecheck.json`](../tsconfig.typecheck.json) 检查：

- **查的范围**：应用、Worker、服务端中间件、构建脚本等产品代码里的 `.ts` / `.tsx`，要求 0 错误。`experiments/chibi` 是衣橱页与 3D 小屋在用的正式代码，也在范围内。
- **不查的范围**：`*.test.ts(x)` 与 `test/` 夹具（大量引用 room3d 的无类型 JS，逐个补类型成本高），以及 `art/`、`prototypes/`、`output/`、`references/`、`dist/` 这些素材脚本、原型与产物。被产品代码导入的文件不受排除影响，照样检查。JS 文件也不在内，包括主代理 `worker/index.js` 和 `scripts/` 下的 `.mjs`，只改它们的 PR 不会触发这道闸。
- **无类型 JS**：产品代码导入的 `.js` / `.mjs` 模块在旁边放同名 `.d.ts` / `.d.mts` 写明导出，`server/` 的中间件导入 `worker/index.js` 是例外，用 `@ts-expect-error` 跳过。第三方包深路径导入在 `apps/room3d/animalIslandDeepImports.d.ts` 里指回包入口的类型。
- **外部 fork**：只读检出、不写仓库，fork 来的 PR 同样会跑。

全量 `tsc -p .`（含测试）目前仍有数百条测试侧错误，不作为闸。

## 备份与恢复测试（`test-backup.yml`）

备份漏带数据不会报错，要等换设备恢复时才看得出来，所以 PR 上都跑一遍相关测试。本地运行 `pnpm test:backup`，与工作流是同一条命令。

- **跑哪些**：文件名含 `backup`、`userSpace` 或 `independentUser`（不分大小写）的测试，规则写在 `package.json` 的 `test:backup` 里。新加的备份测试按这个命名、以 `.test.ts` 结尾放在 `utils/` 下就会自动进来；放到 `vitest.config.ts` 的 `include` 收集不到的地方不会跑，也不报错。其中 `utils/backupMediaComplete.test.ts` 遍历库里实际的每一张表，核对「文字备份 + 媒体备份」恢复后的图片与原记录相同。
- **不按路径过滤**：漏带多半由 `types.ts` 或某个 App 的改动引起，按路径挑会正好跳过它们；被路径跳过的检查如果设成合并必过项，PR 会一直停在等待状态。
- **哪些情况不会跑**：PR 与目标分支有冲突时 GitHub 不触发 `pull_request` 工作流，解决冲突后的提交才会跑；首次贡献者从 fork 提的 PR 可能要等维护者在 Actions 里批准。看到没有这项检查时，先确认是不是这两种情况。
- **不拦合并**：目前没有设成必过项，失败时在 PR 上显示红叉。
- **外部 fork**：只读检出、不用任何密钥，fork 来的 PR 同样能跑。同一个 PR 有新提交时，还在跑的旧一轮自动取消。

## 模块与平台标签（`.github/labeler.yml`）

- **先建标签再配规则**：新增规则前先在 GitHub 仓库 Labels 中创建带颜色和中文说明的同名标签，避免被自动创建成无描述灰标。
- **匹配语义**：
  - 模块与平台标签使用 `any-glob-to-any-file`（任意改动文件命中即贴标），保证每条 glob 在当前仓库都有实际跟踪文件对应，避免残留空模式或跨模块误匹配（例如 `utils/amsgWorkerVersion.ts` 归属 `scope: amsg`，不进 `scope: sw`）。
  - 纯文档标签 `documentation` 使用 `any-glob-to-all-files`（所有改动文件都满足文档后缀列表中的某一条才贴标），后续扩展其他文档后缀时仍保持「或」关系。

## 规模标签统计口径（`scripts/pr-size-labeler.mjs`）

规模标签衡量需要人工审阅的实现改动量，按有效 `additions + deletions` 闭区间分五档（`≤ 50`、`51 ~ 500`、`501 ~ 1000`、`1001 ~ 2500`、`> 2500`）：

1. **排除锁文件与生成产物**：`pnpm-lock.yaml`、`ios/App/Podfile.lock`、`dist/**`、`public/sw-keep-alive.js`、`*.bundle.{js,css}`（如 `worker/amsg/worker.bundle.js`）以及 `*.generated.{css,ts,js}` 不计入行数。
2. **排除测试与 QA 文件**：`*.{test,spec}.*`、`scripts/test-*`、`art/**/*-qa.ts`、Python `test_*.py` 与 `*_test.py`、测试配置 `test-setup.ts` 与 `vitest.config.ts`，以及大小写不敏感的 `test/`、`tests/`、`__tests__/` 目录（含 `ios/App/Tests/`）不计入行数。
3. **翻页与容错**：GitHub `/pulls/:number/files` 接口最多返回 3000 个文件；累计有效改动超过 `2500` 行即提前停止翻页，触及 3000 文件分页上限时回退读取 PR 总增删行数。移除旧规模标签时对 `HTTP 404` 按已移除处理。

## 静态站部署为什么不按 `docs/` 或 `legal/` 跳过

`deploy-cloudflare-worker.yml`、`deploy-pages.yml` 与 `deploy-canary.yml` 不对 `docs/**` 或 `legal/**` 设置全局 `paths-ignore`：前端通过 `?raw` 直接将 `legal/` 下的文稿和 `docs/` 下的一部分文稿（如 `docs/sully-11-handbook.md`，完整范围在代码里搜 `?raw`）打包进应用产物，单独修改这些文稿同样需要重新构建并发布静态站。
