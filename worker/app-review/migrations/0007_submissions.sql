-- 送审记录：审核频道里的每条送审消息一行，由机器人写入和认领。用来算每人每天的送审次数、认出处理过的消息、
-- 找出同一个作者还没审完的旧版本，以及取回作者写的更新内容、新简介。处理过的保留 90 天，由定时任务清理；没处理的一直留着。
CREATE TABLE submissions (
    -- 审核频道里那条消息的 ID
    message_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL DEFAULT 'package' CHECK (kind IN ('package', 'screenshots', 'description')),
    -- 记录丢了、只按消息 ID 认领的那种，下面几列是空的
    author_discord_id TEXT,
    app_id TEXT,
    name TEXT,
    version TEXT,
    fingerprint TEXT,
    -- package 是这一版的更新内容，description 是待审的新简介
    notes TEXT,
    decision TEXT CHECK (decision IN ('approved', 'rejected', 'superseded')),
    -- 毫秒时间戳
    created_at INTEGER NOT NULL
);

CREATE INDEX submissions_author ON submissions (author_discord_id, created_at);
CREATE INDEX submissions_fingerprint ON submissions (fingerprint);
