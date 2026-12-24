-- manifest 里写的接口版本（api），按版本记在登记表上。机器人据此在论坛帖子里注明正式版还不能安装的 App。
-- 加这一列之前过审的版本是 NULL，由 /admin/backfill 从托管的包里补上。
ALTER TABLE apps ADD COLUMN api INTEGER;
