-- 年度报告截止日取数：从 11 月的归档文件里算角色数、记忆条数两个粗档的分布，
-- 产出和 year-review-export.sql 里 november 一段同样的 CSV（prop, bucket, devices）。
-- 步骤与命令见 docs/year-review.md「截止日取数」。
--
-- 在放着 website_event.csv.gz、event_data.csv.gz 的归档目录里运行（infra/prune.sh 归档的格式），
-- 网站 UUID 用 -cmd "SET VARIABLE website = '...'" 传进来。
--
-- 全部按字符串读：时间是 postgres 导出的统一格式（UTC），字符串比大小和时间先后一致，
-- 免得自动识别类型时把大文件里的某一列猜错。

COPY (
  WITH last_scale AS (
    -- 每台设备在 11 月最后一条「数据规模」
    SELECT session_id, arg_max(event_id, created_at) AS event_id
    FROM read_csv('website_event.csv.gz', header = true, all_varchar = true)
    WHERE website_id = getvariable('website')
      AND event_name = '数据规模'
    GROUP BY session_id
  )
  SELECT ed.data_key AS prop, ed.string_value AS bucket, count(*) AS devices
  FROM read_csv('event_data.csv.gz', header = true, all_varchar = true) ed
  JOIN last_scale ls ON ls.event_id = ed.website_event_id
  WHERE ed.data_key IN ('角色数', '记忆条数')
  GROUP BY ALL
  ORDER BY ALL
) TO '/dev/stdout' (FORMAT csv, HEADER);
