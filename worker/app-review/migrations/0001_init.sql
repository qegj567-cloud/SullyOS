-- 过审包登记：一行一个过审过的包，主键是包的指纹（utils/customApps/review.ts 的 customAppFingerprint）。
-- 名字、版本、作者、简介取自校验过的 manifest，是作者写的文字，读出来只当文本用。
-- 图标不单独存：图标最大 1 MB，转成 data URL 后可能超过 D1 单行 2 MB 的上限，要用时从 R2 里的原包取。
CREATE TABLE apps (
    fingerprint TEXT PRIMARY KEY,
    app_id TEXT NOT NULL,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    author TEXT NOT NULL,
    description TEXT NOT NULL,
    -- app.js 原文 UTF-8 字节的 SHA-256：举报里带的是这个，用来对上是哪个过审版本
    code_sha256 TEXT NOT NULL,
    zip_bytes INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('reviewed', 'revoked')),
    revoke_reason TEXT,
    author_discord_id TEXT,
    reviewer_discord_id TEXT NOT NULL,
    revoker_discord_id TEXT,
    -- 下面两列留给之后的浏览页（Discord 论坛帖子地址、作者是否同意公开展示），这一期没有写入方
    post_url TEXT,
    public_listing INTEGER NOT NULL DEFAULT 0,
    -- 毫秒时间戳
    approved_at INTEGER NOT NULL,
    revoked_at INTEGER
);

CREATE INDEX apps_code_sha256 ON apps (code_sha256);
CREATE INDEX apps_app_id ON apps (app_id);

-- 预先拼好的公开名单（CustomAppReviewList 的 JSON），只有一行。
-- 名单每次打开自定义 App 都会拉，GET /list 只读这一行，不扫登记表；每次登记变动在同一个 batch 里重拼。
-- version 每重拼一次加一，当 ETag 用。
CREATE TABLE review_list (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    body TEXT NOT NULL,
    version INTEGER NOT NULL
);
