-- 应用管理浏览页用的公开目录：作者同意展示的记录，和预先拼好的目录快照。
-- 浏览页要的图标存在 R2 的 icons/<指纹>（通过时从包里取出），不进 D1：图标最大 1 MB，单行放不下。
--
-- 同意按「App 标识 + 作者 Discord ID」记，一行就是同意，撤回就删掉这一行。
-- 不记在 apps 的每一行上：同意要被之后的新版本继承，按版本记的话每次通过都得把旧版本的值抄过来；
-- 带上作者，是因为别人用同一个标识送审过的版本不能沾这份同意。
-- apps.public_listing 一列由这张表取代，不再写入；SQLite 删列要重建表，所以留着不动。
CREATE TABLE app_consents (
    app_id TEXT NOT NULL,
    author_discord_id TEXT NOT NULL,
    -- 毫秒时间戳
    consented_at INTEGER NOT NULL,
    PRIMARY KEY (app_id, author_discord_id)
);

-- 封禁作者时按作者撤销名下所有过审版本
CREATE INDEX apps_author ON apps (author_discord_id);

-- 预先拼好的目录（GET /catalog 的 JSON），只有一行，和 review_list 一样：
-- 通过、撤销、按作者撤销、改同意时在同一个 batch 里重拼，version 每重拼一次加一，当 ETag 用。
CREATE TABLE catalog (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    body TEXT NOT NULL,
    version INTEGER NOT NULL
);
