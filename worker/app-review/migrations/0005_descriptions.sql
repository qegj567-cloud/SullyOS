-- 作者在论坛帖子里改的简介，按「App 标识 + 作者」存一条，审核人点通过后才写进来。
-- 浏览页目录和论坛帖子首楼优先显示它，没有时用 manifest 里的简介。
-- 这个作者再有新版本通过时删掉这一行：新版本是作者更晚的意思，简介回到新 manifest 写的那段。
CREATE TABLE app_descriptions (
    app_id TEXT NOT NULL,
    author_discord_id TEXT NOT NULL,
    description TEXT NOT NULL,
    -- 毫秒时间戳
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (app_id, author_discord_id)
);
