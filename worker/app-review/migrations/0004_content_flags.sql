-- 过审版本的敏感内容标签：JSON 数组文本，代号取自 utils/customApps/review.ts 的 CUSTOM_APP_CONTENT_FLAGS，去重并按固定顺序存。
-- '[]' 是普通全平台过审；带任意一项的进名单的 restricted、目录的 restrictedApps，旧客户端只认 reviewed 和 apps，看不到它们。
-- 已有的过审记录默认 '[]'，行为不变。
ALTER TABLE apps ADD COLUMN content_flags TEXT NOT NULL DEFAULT '[]';
