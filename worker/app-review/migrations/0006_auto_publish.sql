-- 作者开启了「过审后自动发布到论坛」的 App：一行就是开启，关掉或作者删除 App 时删掉这一行。
-- 和 app_consents 一样按「App 标识 + 作者 Discord ID」记，之后的新版本跟着算，别人用同一个标识送审的不沾。
CREATE TABLE app_auto_publish (
    app_id TEXT NOT NULL,
    author_discord_id TEXT NOT NULL,
    PRIMARY KEY (app_id, author_discord_id)
);
