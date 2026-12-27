"""把中转旧库里的送审记录导成审核 Worker 的 D1 能直接执行的 SQL，搬家时跑一次。只读，不改旧库。

    python3 export_submissions.py <中转的数据库文件> > submissions.sql
"""
import sqlite3
import sys

# 旧表只记到日期，按北京时间当天零点算。带 app_id 的是截图更新、简介更新（简介更新的新简介在 notes 里），其余是送审包
QUERY = """
SELECT 'INSERT OR IGNORE INTO submissions (message_id, kind, author_discord_id, app_id, name, version, fingerprint, notes, decision, created_at) VALUES ('
    || quote(message_id) || ', '
    || CASE WHEN app_id IS NULL THEN '''package''' WHEN notes IS NULL THEN '''screenshots''' ELSE '''description''' END || ', '
    || quote(author_id) || ', ' || quote(COALESCE(app_id, package_app_id)) || ', ' || quote(name) || ', ' || quote(version) || ', '
    || quote(fingerprint) || ', ' || quote(notes) || ', ' || quote(decision) || ', '
    || (strftime('%s', day) * 1000 - 8 * 3600000) || ');'
FROM app_submissions WHERE day IS NOT NULL ORDER BY rowid
"""

if __name__ == "__main__":
    db = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
    for (line,) in db.execute(QUERY):
        print(line)
