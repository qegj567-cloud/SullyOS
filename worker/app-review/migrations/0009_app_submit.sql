-- 应用内送审：上传凭单、Discord 登录、送审凭证，和送审记录上给作者看的结果。
-- 登录编号和送审凭证只存 SHA-256：库被读到也拿不出能用的凭证。

-- 应用里直接上传的一组文件（包、截图），先存在 R2 的 uploads/<编号>/。编号随机，知道编号就能往里传，只给作者本人；
-- view_key 是给审核人看文件用的另一个随机编号，不给作者：免得作者拿没审过的包的下载地址去外面发。
CREATE TABLE uploads (
    id TEXT PRIMARY KEY,
    view_key TEXT NOT NULL UNIQUE,
    author_discord_id TEXT NOT NULL,
    -- package 是包加截图，screenshots 是单独换截图
    kind TEXT NOT NULL CHECK (kind IN ('package', 'screenshots')),
    -- 申请时说好的截图张数
    screenshots INTEGER NOT NULL CHECK (screenshots BETWEEN 0 AND 4),
    -- 提交时锁定：各个文件的 SHA-256，JSON 数组。有值就不能再传，通过时按它核对审的和放出去的是同一份
    files TEXT,
    -- 毫秒时间戳
    created_at INTEGER NOT NULL
);
CREATE INDEX uploads_author ON uploads (author_discord_id, created_at);

ALTER TABLE submissions ADD COLUMN upload_id TEXT;
-- 退回原因，或者通过时审核人的附言
ALTER TABLE submissions ADD COLUMN review_note TEXT;
-- 毫秒时间戳
ALTER TABLE submissions ADD COLUMN decided_at INTEGER;
-- 同一张凭单只能有一条送审：提交超时后重试不会变成两条
CREATE UNIQUE INDEX submissions_upload ON submissions (upload_id) WHERE upload_id IS NOT NULL;

-- 从 Discord 登录页回来的登录，等本人在页面上确认、再等应用来取。取走后只留一行 used、不带账号，
-- 免得同一个登录地址在有效期内再用一遍；过期的由定时任务清掉
CREATE TABLE logins (
    login_hash TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('waiting', 'confirmed', 'denied', 'used')),
    -- 确认页上那个按钮带的一次性编号
    confirm_hash TEXT,
    discord_id TEXT,
    name TEXT,
    created_at INTEGER NOT NULL
);

-- 送审凭证：只能用来送审和管理自己的 App
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    discord_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);
