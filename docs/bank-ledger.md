# 记账收支与导出

银行 App 和生活记录共用 `bank_transactions`。`BankTransaction.type` 为 `expense` 或 `income`；旧记录没有这个字段时按支出读取，不迁移或猜测旧账性质。金额始终为正数，最多两位小数；`utils/bankLedger.ts` 统一金额校验、收支汇总与 CSV 格式。

- 手动记账两个入口均可选择收入／支出。银行的今日预算、昨日结余奖励和支出分类只统计支出，删除收入也不得减少今日支出。
- 角色代记使用 `[[LIFE:EXPENSE|金额|用途]]` 与 `[[LIFE:INCOME|金额|来源]]`。收入沿用既有 `expense` 模块的授权与可见范围，生活记录 `kind` 区分 `income`；拒绝代记沿原有 transactionId 回滚。去重比较收支类型、日期、金额、备注及时间窗口，不能把同额收入误判为支出重复。
- 提示词区分已到账收入和预期收入、余额、本人账户之间转账。角色读取的摘要分别列收入与支出。
- 统计提供今天、本周、指定月份、全部；收支和结余分别展示。日期按用户设备本地时间，不按角色时区；原始流水时间戳不变。
- 「导出当前范围 CSV」与当前筛选一致；「导出全部 CSV」重新读取数据库全部流水，包含跨月、跨年记录。列为日期、时间、类型、金额、备注、分类；UTF-8 BOM，备注正确处理逗号、引号、换行和表格公式前缀。

咖啡厅按设备日读取同一份流水。首笔的定额奖励、昨日备料额度、店员演出（含店长拍板分支）与门廊留言簿都保存在当前用户的店铺存档。备料额度只用于咖啡厅剧情与自动存罐，汇总和 CSV 使用实际收支。角色手记走现有私聊 HTML 卡片，留言簿走角色对话 API 与系统提示联动，两者都只带参演团子、招牌菜单和虚构剧情，绝不携带真实金额或账目备注。玩法规则见[存钱罐手册](sully-11-handbook.md#团子值班手记门廊留言簿与公开招募)。

回归：`lifeRecords.test.ts`、`communityExports.test.ts`、`communityFixesUI.test.ts`、`utils/bank/bankRenovation.test.ts`。本机交互样例：`test/fixtures/community-fixes.html`。

茶席与料理台布局可用 `test/fixtures/bank-layout.html` 复查，店铺数据只在当前页面内存中读写。启动 Vite 后，在可用 Playwright 的环境执行 `pnpm exec node scripts/test-bank-layout.mjs http://127.0.0.1:5173`，地址按实际端口调整。脚本检查长搭档名、顶栏安全区、切页、食材横滑与小屏上架。模拟安全区只能验证布局，摄像头遮挡仍需用真机核对。
