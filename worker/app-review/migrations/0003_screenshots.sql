-- 过审 App 的截图：浏览页和论坛帖子首楼展示用。图片本身存在 R2 的 screenshots/<图片字节的 SHA-256>，这里只记哪张属于谁、排第几。
--
-- 按「App 标识 + 作者 Discord ID」记，和 app_consents 同一口径：新版本沿用旧截图，送审时附了图才整组替换。
-- 不记在 apps 的每一行上，理由同 app_consents。一组最多 4 张，position 从 0 起。
-- 待审的截图不进这里：它们只是审核频道那条消息上的附件，审核人点通过后才下载、存 R2、写这张表。
CREATE TABLE app_screenshots (
    app_id TEXT NOT NULL,
    author_discord_id TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 3),
    sha256 TEXT NOT NULL,
    -- 按文件头认出来的格式，只会是 image/png、image/jpeg、image/webp 之一
    content_type TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    -- 毫秒时间戳
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (app_id, author_discord_id, position)
);

-- 同一张图可能被几组引用：GET /screenshots 按哈希查归属，换下来的图按哈希确认没人用了才从 R2 删
CREATE INDEX app_screenshots_sha256 ON app_screenshots (sha256);
