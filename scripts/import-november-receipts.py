"""Prepare the November Worker Secrets without creating any frontend data files."""
import hashlib
import json
import random
import re
import sys
import zipfile
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
# Ignored by git and denied by Vite's default .env.* file-serving policy.
PRIVATE = ROOT / "worker/support-receipts/.env.november.local.json"


def read_records(path):
    records = []
    with zipfile.ZipFile(path) as book:
        strings = ["".join(t.text or "" for t in s.iterfind(".//{*}t"))
                   for s in ET.fromstring(book.read("xl/sharedStrings.xml"))]
        for sheet in (1, 2):
            table = ET.fromstring(book.read(f"xl/tables/table{sheet}.xml"))
            start, end = map(int, re.findall(r"\d+", table.attrib["ref"]))
            columns = [c.attrib["name"] for c in table.find("{*}tableColumns")]
            assert [columns[i] for i in (1, 3, 5, 6)] == ["收款金额（元）", "备注名（留言署名）", "原始留言", "收款时间"]
            rows = ET.fromstring(book.read(f"xl/worksheets/sheet{sheet}.xml"))
            for row in rows.iterfind(".//{*}row"):
                if not start < int(row.attrib["r"]) <= end:
                    continue
                values = {}
                for cell in row:
                    col = cell.attrib["r"].rstrip("0123456789")
                    if col in ("B", "D", "F", "G"):
                        value = cell.findtext("{*}v") or ""
                        values[col] = strings[int(value)] if cell.get("t") == "s" else value
                # These Excel date cells represent Beijing wall time, despite their XML Z suffix.
                stamp = datetime.fromisoformat(values["G"].removesuffix("Z"))
                cents = Decimal(values["B"]) * 100
                if (stamp.year, stamp.month) != (2026, 11) or cents <= 0 or cents != cents.to_integral_value():
                    raise ValueError(f"Invalid lookup fields in sheet {sheet}, row {row.attrib['r']}")
                records.append((stamp, int(cents), values.get("D", "").strip(), values.get("F", "")))
    return sorted(records, key=lambda record: record[0])


def main(path):
    records = read_records(path)
    names = [a + b for a in ("星屑", "八号", "糯米", "云端", "像素", "月光", "奶油", "银河", "焦糖", "薄荷", "工位", "夜班")
             for b in ("小猫爪", "鱼干干", "小饭团", "猫罐头", "布丁喵", "小铃铛", "小毛球", "小奶盖", "猫耳朵", "小团雀")]
    signed = {name for _, _, name, _ in records}
    names = [name for name in names if name not in signed]
    random.Random("SullyOS / 2026-11").shuffle(names)
    directory, buckets = [], [[] for _ in range(10)]
    for index, (stamp, cents, name, memo) in enumerate(records):
        directory.append(name or names.pop())
        buckets[index % len(buckets)].append([index, cents, stamp.strftime("%Y-%m-%dT%H:%M"), name, memo, "" if name else directory[-1]])
    version = hashlib.sha256(json.dumps(directory, ensure_ascii=False).encode()).hexdigest()[:16]
    secrets = {"DIRECTORY_VERSION": version}
    for digit, bucket in enumerate(buckets):
        payload = json.dumps(bucket, ensure_ascii=False, separators=(",", ":"))
        if len(payload.encode()) > 5000:
            raise ValueError("Secret exceeds the Worker binding size limit.")
        secrets[f"NOV_{digit}"] = payload
    PRIVATE.parent.mkdir(parents=True, exist_ok=True)
    PRIVATE.write_text(json.dumps(secrets, ensure_ascii=False), encoding="utf-8")
    print(f"{len(records)} receipts, {sum(not name for _, _, name, _ in records)} assigned names.")


if __name__ == "__main__":
    main(sys.argv[1])
