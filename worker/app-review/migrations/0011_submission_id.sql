-- 送审记录有自己的编号：先建记录，再往审核频道发消息，发完才把消息 ID 填回来。
-- id：新记录是 32 位随机编号；加这一列之前的记录没有别的编号，就用它的消息 ID。
-- message_id 从此是普通属性，还没发到审核频道的是 NULL（SQLite 的 TEXT PRIMARY KEY 允许多行为 NULL，所以不用重建表）。
-- content_sha256：这次送的内容（App 标识、文件的哈希、更新内容或新简介）一起算的哈希，认得出「同一份内容又交了一次」。
-- 之前的记录没有，留空。
ALTER TABLE submissions ADD COLUMN id TEXT;
ALTER TABLE submissions ADD COLUMN content_sha256 TEXT;
-- 这一句可以重复执行。迁移之后、新 Worker 部署之前，旧 Worker 写进来的记录没有 id，部署完再跑一遍就补齐
UPDATE submissions SET id = message_id WHERE id IS NULL;
CREATE UNIQUE INDEX submissions_id ON submissions (id);
-- 以前改简介、换截图不互相顶掉：同一个 App 更晚交的已经通过、更早的还在等的，标成失效，免得之后通过它又换回旧内容
UPDATE submissions SET decision = 'superseded', decided_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE decision IS NULL AND EXISTS (
    SELECT 1 FROM submissions later WHERE later.author_discord_id = submissions.author_discord_id AND later.app_id = submissions.app_id
      AND later.kind = submissions.kind AND later.decision = 'approved' AND later.created_at > submissions.created_at);

-- 有 deleted_at 之前作者删掉的 App 补上删除时间：从此只看这一列，不再按撤销原因的文字认。
-- 作者删除是整个 App 的事，删除之前登记的各版本都补，包括早已被审核人撤销、原因不同的那些
UPDATE apps SET deleted_at = (
    SELECT MAX(COALESCE(gone.revoked_at, gone.approved_at)) FROM apps gone
    WHERE gone.app_id = apps.app_id AND gone.author_discord_id = apps.author_discord_id AND gone.revoke_reason = '作者已删除此应用')
WHERE deleted_at IS NULL AND status = 'revoked' AND approved_at <= (
    SELECT MAX(COALESCE(gone.revoked_at, gone.approved_at)) FROM apps gone
    WHERE gone.app_id = apps.app_id AND gone.author_discord_id = apps.author_discord_id AND gone.revoke_reason = '作者已删除此应用');
