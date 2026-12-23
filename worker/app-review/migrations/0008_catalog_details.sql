-- 目录要给浏览页看的几样，按版本记在登记表上。
-- update_notes：作者送审时写的更新内容。送审记录处理后 90 天清掉，所以通过时抄一份到这里长期留着；没写是 NULL。
-- 加这一列之前的更新内容不抄过来：作者写的时候，说明里写的是只进审核消息和论坛帖子、到期删除。
-- permissions、required_permissions：manifest 里申请的权限和标成必需的几项，JSON 数组文本。加这两列之前过审的版本是 NULL，
-- 由 /admin/backfill 从托管的包里补上。
ALTER TABLE apps ADD COLUMN update_notes TEXT;
ALTER TABLE apps ADD COLUMN permissions TEXT;
ALTER TABLE apps ADD COLUMN required_permissions TEXT;

-- 作者的公开编号：目录里用它认出「同一位作者的其他 App」。是随机数，不从 Discord ID 算出来：
-- 社区成员的 ID 是公开的，对 ID 做哈希的话，逐个算一遍就能对回去。
CREATE TABLE authors (
    author_discord_id TEXT PRIMARY KEY,
    author_key TEXT NOT NULL UNIQUE
);

INSERT INTO authors (author_discord_id, author_key)
SELECT author_discord_id, lower(hex(randomblob(16))) FROM apps WHERE author_discord_id IS NOT NULL GROUP BY author_discord_id;
