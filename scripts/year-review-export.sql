-- 年度报告截止日取数：从 umami 库导出 scripts/year-review-percentiles.mjs 要读的几份 CSV。
-- 步骤与命令见 docs/year-review.md「截止日取数」。
--
-- 只读，不建表、不写库。每次运行只导一份，用 -v 打开下面某一段（值随便填，只看有没有定义）：
--   devices   每台设备最后一次「数据规模」上报的档位 + 这台设备当月的活动情况
--   days      每天的「数据规模」上报总量（筛查「某天突然多出一大截」用）
--   apps      各「打开某个 App」事件有多少台设备触发过，以及总设备数
--   hours     北京时间每小时的事件量
--   november  11 月角色数、记忆条数两个粗档的分布（11 月明细还在库里时用；
--             已经归档的话改用 scripts/year-review-november.duckdb.sql 查归档文件）
--
-- 变量：
--   website  网站 UUID
--   start    起点（含），UTC 日期，例如 2026-12-01
--   end      终点（不含），UTC 日期，即截止日，例如 2026-12-26
--
-- 设备 = umami 的 session。session 编号每月换盐，一个月内同一台设备是同一个编号，
-- 所以起止必须落在同一个自然月里。导出时 session 编号换成行号，CSV 里不出现原编号。
--
-- 写法上的讲究（见 infra/README.md 的性能教训）：
--   * 属性表 event_data 只按 website_event_id 一条一条查（LATERAL），不写
--     「event_data WHERE website_event_id IN (SELECT ...)」，那种写法线上曾全扫属性表。
--   * 每台设备的活动把整段时间的事件顺着扫一遍、按「设备 × 日期」汇总后再接上，不逐台查：
--     逐台查要按索引零散地读几百万行，顺着扫一遍在一万多台设备上约 40 秒。
--   * 语句超时 10 分钟、锁等待 10 秒，查不完就报错退出，不会一直挂着。

SET timezone TO 'UTC';
SET statement_timeout = '10min';
SET lock_timeout = '10s';

\if :{?devices}
COPY (
  WITH last_scale AS (
    -- 每台设备在时间段内最后一条「数据规模」。冷启动时六组快照随机轮到一组，
    -- canary 少一组，只影响上报频率，不影响「取最后一条」。
    SELECT DISTINCT ON (we.session_id) we.session_id, we.event_id, we.created_at
    FROM website_event we
    WHERE we.website_id = :'website'
      AND we.created_at >= :'start'::timestamptz
      AND we.created_at < :'end'::timestamptz
      AND we.event_name = '数据规模'
    ORDER BY we.session_id, we.created_at DESC
  ),
  daily AS (
    -- event_type 1 是页面访问；「打开」开头的事件绝大多数是打开 App，
    -- 另有几条「打开 Sully-11」之类的界面操作，同样是真人在用，一并算活动。
    SELECT we.session_id, (we.created_at AT TIME ZONE 'Asia/Shanghai')::date AS day,
           count(*) FILTER (WHERE we.event_type = 1)          AS page_views,
           count(*) FILTER (WHERE we.event_name LIKE '打开%') AS app_opens
    FROM website_event we
    WHERE we.website_id = :'website'
      AND we.created_at >= :'start'::timestamptz
      AND we.created_at < :'end'::timestamptz
    GROUP BY 1, 2
  ),
  activity AS (
    SELECT session_id, sum(page_views) AS page_views, sum(app_opens) AS app_opens, count(*) AS active_days
    FROM daily
    GROUP BY 1
  )
  SELECT
    row_number() OVER () AS device,
    (ls.created_at AT TIME ZONE 'UTC')::date AS report_date,
    p."角色数", p."记忆条数",
    p."总消息条数", p."群聊消息条数", p."见面消息条数",
    p."记忆条数细档", p."记忆宫殿条数",
    p."角色数细档", p."通话次数", p."日记篇数", p."相册张数", p."表情包数", p."记账笔数", p."写歌数",
    a.page_views, a.app_opens, a.active_days
  FROM last_scale ls
  CROSS JOIN LATERAL (
    -- 属性按字符串存（上报时就是 '0'、'1-100' 这类字符串）
    SELECT
      max(ed.string_value) FILTER (WHERE ed.data_key = '角色数')       AS "角色数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '记忆条数')     AS "记忆条数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '总消息条数')   AS "总消息条数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '群聊消息条数') AS "群聊消息条数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '见面消息条数') AS "见面消息条数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '记忆条数细档') AS "记忆条数细档",
      max(ed.string_value) FILTER (WHERE ed.data_key = '记忆宫殿条数') AS "记忆宫殿条数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '角色数细档')   AS "角色数细档",
      max(ed.string_value) FILTER (WHERE ed.data_key = '通话次数')     AS "通话次数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '日记篇数')     AS "日记篇数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '相册张数')     AS "相册张数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '表情包数')     AS "表情包数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '记账笔数')     AS "记账笔数",
      max(ed.string_value) FILTER (WHERE ed.data_key = '写歌数')       AS "写歌数"
    FROM event_data ed
    WHERE ed.website_event_id = ls.event_id
  ) p
  JOIN activity a USING (session_id)
) TO STDOUT WITH (FORMAT csv, HEADER);
\endif

\if :{?days}
COPY (
  -- 所有「数据规模」上报（不只是每台设备的最后一条）按 UTC 日期计数。
  -- 每台设备的最后一条天然挤在截止前几天，拿它看「哪天突然变多」会误报，所以单独数全部上报。
  SELECT (we.created_at AT TIME ZONE 'UTC')::date AS day, count(*) AS reports
  FROM website_event we
  WHERE we.website_id = :'website'
    AND we.created_at >= :'start'::timestamptz
    AND we.created_at < :'end'::timestamptz
    AND we.event_name = '数据规模'
  GROUP BY 1
  ORDER BY 1
) TO STDOUT WITH (FORMAT csv, HEADER);
\endif

\if :{?apps}
COPY (
  -- 只数当月有过页面访问的设备：光往收数端点打自定义事件、从没打开过页面的不算。
  -- 所有「打开」开头的事件都导出来，哪些算桌面 App 由脚本里的名单决定。
  WITH active AS (
    SELECT DISTINCT we.session_id
    FROM website_event we
    WHERE we.website_id = :'website'
      AND we.created_at >= :'start'::timestamptz
      AND we.created_at < :'end'::timestamptz
      AND we.event_type = 1
  )
  SELECT we.event_name,
         count(DISTINCT we.session_id) AS devices,
         (SELECT count(*) FROM active) AS total_devices
  FROM website_event we
  JOIN active USING (session_id)
  WHERE we.website_id = :'website'
    AND we.created_at >= :'start'::timestamptz
    AND we.created_at < :'end'::timestamptz
    AND we.event_name LIKE '打开%'
  GROUP BY we.event_name
  ORDER BY devices DESC
) TO STDOUT WITH (FORMAT csv, HEADER);
\endif

\if :{?hours}
COPY (
  -- 同样只算有页面访问的设备，所有事件按北京时间（UTC+8）的小时计数。
  WITH active AS (
    SELECT DISTINCT we.session_id
    FROM website_event we
    WHERE we.website_id = :'website'
      AND we.created_at >= :'start'::timestamptz
      AND we.created_at < :'end'::timestamptz
      AND we.event_type = 1
  )
  SELECT extract(hour FROM we.created_at AT TIME ZONE 'Asia/Shanghai')::int AS hour,
         count(*) AS events
  FROM website_event we
  JOIN active USING (session_id)
  WHERE we.website_id = :'website'
    AND we.created_at >= :'start'::timestamptz
    AND we.created_at < :'end'::timestamptz
  GROUP BY 1
  ORDER BY 1
) TO STDOUT WITH (FORMAT csv, HEADER);
\endif

\if :{?november}
COPY (
  -- 和 devices 同一个口径：每台设备取最后一条「数据规模」，只看两个粗档。
  -- start / end 这次传 11 月的起止（2026-11-01、2026-12-01）。
  WITH last_scale AS (
    SELECT DISTINCT ON (we.session_id) we.session_id, we.event_id
    FROM website_event we
    WHERE we.website_id = :'website'
      AND we.created_at >= :'start'::timestamptz
      AND we.created_at < :'end'::timestamptz
      AND we.event_name = '数据规模'
    ORDER BY we.session_id, we.created_at DESC
  ),
  coarse AS (
    SELECT p.prop, p.bucket
    FROM last_scale ls
    CROSS JOIN LATERAL (
      SELECT ed.data_key AS prop, ed.string_value AS bucket
      FROM event_data ed
      WHERE ed.website_event_id = ls.event_id
        AND ed.data_key IN ('角色数', '记忆条数')
    ) p
  )
  SELECT prop, bucket, count(*) AS devices
  FROM coarse
  GROUP BY 1, 2
  ORDER BY 1, 2
) TO STDOUT WITH (FORMAT csv, HEADER);
\endif
