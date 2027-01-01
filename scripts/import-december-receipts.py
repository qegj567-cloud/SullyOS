"""Validate the two December tables and stream only the necessary fields to Wrangler."""
import argparse
import hashlib
import json
import random
import re
import subprocess
import tempfile
import zipfile
from datetime import datetime
from decimal import Decimal, InvalidOperation
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / 'worker/support-receipts/wrangler.toml'
FIELDS = {
    1: {'B': '收款金额（元）', 'D': '署名', 'E': '打赏附言', 'F': '原始留言', 'G': '收款时间'},
    2: {'B': '付款金额（CNY）', 'E': '署名', 'F': '付款时间（凭证）'},
}


def read_records(path):
    records = []
    with zipfile.ZipFile(path) as book:
        if {p for p in book.namelist() if re.fullmatch(r'xl/tables/table\d+.xml', p)} != {
                'xl/tables/table1.xml', 'xl/tables/table2.xml'}:
            raise ValueError('Expected the two December tables')
        strings = (ET.fromstring(book.read('xl/sharedStrings.xml'))
                   if 'xl/sharedStrings.xml' in book.namelist() else [])
        for sheet, allow in FIELDS.items():
            table = ET.fromstring(book.read(f'xl/tables/table{sheet}.xml'))
            columns = [c.get('name') for c in table.find('{*}tableColumns')]
            if any(columns[ord(col) - 65] != label for col, label in allow.items()):
                raise ValueError(f'Unexpected fields in table {sheet}')
            start, end = map(int, re.findall(r'\d+', table.get('ref')))
            source = ET.fromstring(book.read(f'xl/worksheets/sheet{sheet}.xml'))
            count = 0
            for row in source.iterfind('.//{*}row'):
                n = int(row.get('r'))
                if n < start or n > end:
                    continue
                fields = {}
                for cell in row.iterfind('{*}c'):
                    col = cell.get('r').rstrip('0123456789')
                    if col not in allow:
                        continue
                    if cell.find('{*}f') is not None:
                        raise ValueError(f'Formula in table {sheet}, row {n}')
                    val = cell.findtext('{*}v') or ''
                    if cell.get('t') in ('s', 'inlineStr'):
                        elem = strings[int(val)] if cell.get('t') == 's' else cell
                        val = ''.join(t.text or '' for t in elem.iterfind('.//{*}t'))
                    fields[col] = val
                if n == start:
                    if fields != allow:
                        raise ValueError(f'Header mismatch in table {sheet}')
                    continue
                try:
                    # Both tables are UTC+8 wall clocks, including Excel's trailing Z.
                    raw = fields['G' if sheet == 1 else 'F']
                    if not re.fullmatch(r'2026-12-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z?', raw):
                        raise ValueError()
                    stamp = datetime.fromisoformat(raw.removesuffix('Z')).isoformat(timespec='seconds')
                    cents = Decimal(fields['B']) * 100
                    if not cents.is_finite() or cents <= 0 or cents != cents.to_integral_value():
                        raise ValueError()
                    name = fields.get('D' if sheet == 1 else 'E', '').strip()
                    note, original = (fields.get('E', '').strip(), fields.get('F', '')) if sheet == 1 else ('', '')
                    if re.search(r'\d{14,}', name + ' ' + note):
                        raise ValueError()
                    records.append((stamp, int(cents), name, note, original))
                    count += 1
                except (KeyError, ValueError, InvalidOperation):
                    raise ValueError(f'Check table {sheet}, row {n}') from None
            if count != end - start or not count:
                raise ValueError(f'Incomplete table {sheet}')
    return sorted(records, key=lambda r: r[0])


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(',', ':'))


def prepare(records):
    # Match receiptMemoPrefix (including emoji). Do not retain the full raw message.
    js = """
    const segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'});
    const prefix=s=>Array.from(segmenter.segment(s.trim().normalize('NFC')),t=>t.segment).slice(0,2).join('');
    process.stdout.write(JSON.stringify(JSON.parse(require('node:fs').readFileSync(0,'utf8')).map(prefix)));
    """
    prefixes = json.loads(subprocess.run(['node', '-e', js], input=compact([r[4] for r in records]).encode(),
                                        capture_output=True, check=True).stdout)
    used = {r[2] for r in records}
    aliases = [a + b for a in ('雪夜', '松针', '暖炉', '银铃', '夜班', '奶油', '晚风', '冬青', '焦糖', '薄荷', '雪松', '云朵')
               for b in ('小猫爪', '鱼干干', '小饭团', '猫罐头', '布丁喵', '小铃铛', '小毛球', '小奶盖', '猫耳朵', '小团雀')
               if a + b not in used]
    random.Random('SullyOS / 2026-12').shuffle(aliases)
    chunks, rows, names = [], [], []
    for (stamp, cents, name, note, _), prefix in zip(records, prefixes, strict=True):
        label = name or aliases.pop()
        names.append(label)
        # Preserve the existing order within a minute without publishing or storing seconds.
        row = [stamp[8:16], cents, label, note, prefix, int(not name)]
        if len(compact(rows + [row]).encode()) > 4800:
            chunks.append(rows)
            rows = []
        rows.append(row)
    chunks.append(rows)
    version = '202612-' + hashlib.sha256(compact(names).encode()).hexdigest()[:16]
    secrets = {f'DEC_{i}': compact([version, len(chunks), part]) for i, part in enumerate(chunks)}
    if len(chunks) > 10 or any(len(v.encode()) > 5000 for v in secrets.values()):
        raise ValueError('Worker binding limit exceeded')
    return secrets


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('workbook', type=Path)
    parser.add_argument('--deploy', action='store_true')
    parser.add_argument('--wrangler', type=Path, help='Path to a local wrangler.js')
    args = parser.parse_args()
    records = read_records(args.workbook)
    secrets = prepare(records)
    print('Receipts:', len(records), 'Anonymous:', sum(not r[2] for r in records),
          'Distinct minutes:', len({r[0][:16] for r in records}),
          'Unsigned minutes:', len({r[0][:16] for r in records if not r[2]}),
          'Secret sizes:', [len(v.encode()) for v in secrets.values()])
    if args.deploy:
        if not args.wrangler or not args.wrangler.is_file():
            parser.error('Specify the local Wrangler entry point with --wrangler')
        # Keep the temporary bundle outside Vite and delete it on success or failure.
        with tempfile.TemporaryDirectory(prefix='sully-receipts-') as private:
            target = Path(private) / '.env.december.local.json'
            target.write_text(compact(secrets), encoding='utf-8')
            subprocess.run(['node', str(args.wrangler.resolve()), 'deploy', '--config', str(CONFIG),
                            '--secrets-file', str(target), '--keep-vars'], check=True, cwd=ROOT)


if __name__ == '__main__':
    main()
