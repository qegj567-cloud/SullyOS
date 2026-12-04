import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  MESSAGE_EDGES,
  MEMORY_EDGES,
  SMALL_EDGES,
  FINE_PROPS,
  DESKTOP_APPS,
  MIN_SAMPLES,
  MAX_SHAPE_DRIFT,
  parseCsv,
  fineLabels,
  fineRange,
  findSpikeDays,
  dropSpikeDays,
  reconcileCoarseFine,
  requireActivity,
  compareWithNovember,
  buildDistribution,
  buildFeatures,
  run,
  // @ts-expect-error JavaScript helper has no type declarations.
} from './year-review-percentiles.mjs';

const repoRoot = path.resolve(__dirname, '..');

type Row = Record<string, string>;

const FINE_COLUMNS: string[] = FINE_PROPS.map((f: { prop: string }) => f.prop);
const DEVICE_COLUMNS = ['device', 'report_date', '角色数', '记忆条数', ...FINE_COLUMNS, 'page_views', 'app_opens', 'active_days'];

/** 一台正常设备：角色 2 个、记忆 30 条、总消息 150 条，其余细档缺席。 */
function device(overrides: Row = {}): Row {
  return {
    device: '1',
    report_date: '2026-12-20',
    角色数: '1-3',
    记忆条数: '1-100',
    角色数细档: '2',
    记忆条数细档: '21-50',
    总消息条数: '101-200',
    page_views: '5',
    app_opens: '3',
    active_days: '4',
    ...overrides,
  };
}

function toCsv(columns: string[], rows: Row[]): string {
  const cell = (v: string | undefined) => (v === undefined ? '' : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [columns.join(','), ...rows.map(r => columns.map(c => cell(r[c])).join(','))].join('\n') + '\n';
}

/** 写一套导出文件到临时目录，返回目录。 */
function writeExport(opts: { devices: Row[]; days?: Row[]; november?: Row[]; apps?: Row[]; hours?: Row[] }): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'year-review-'));
  writeFileSync(path.join(dir, 'devices.csv'), toCsv(DEVICE_COLUMNS, opts.devices));
  const days = opts.days ?? Array.from({ length: 10 }, (_, i) => ({ day: `2026-12-${String(i + 10).padStart(2, '0')}`, reports: '100' }));
  writeFileSync(path.join(dir, 'days.csv'), toCsv(['day', 'reports'], days));
  const november = opts.november ?? [
    { prop: '角色数', bucket: '1-3', devices: '500' },
    { prop: '记忆条数', bucket: '1-100', devices: '500' },
  ];
  writeFileSync(path.join(dir, 'november.csv'), toCsv(['prop', 'bucket', 'devices'], november));
  const apps = opts.apps ?? [
    { event_name: '打开Message', devices: '90', total_devices: '100' },
    { event_name: '打开见面', devices: '40', total_devices: '100' },
    { event_name: '打开设置', devices: '95', total_devices: '100' },
    { event_name: '打开 Sully-11', devices: '60', total_devices: '100' },
  ];
  writeFileSync(path.join(dir, 'apps.csv'), toCsv(['event_name', 'devices', 'total_devices'], apps));
  const hours = opts.hours ?? Array.from({ length: 24 }, (_, h) => ({ hour: String(h), events: h === 22 ? '300' : '100' }));
  writeFileSync(path.join(dir, 'hours.csv'), toCsv(['hour', 'events'], hours));
  return dir;
}

function quietIo() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { log: (s: string) => out.push(s), error: (s: string) => err.push(s) }, out, err };
}

function readOutput(file: string) {
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  expect(lines[0]).toBe('// 由 scripts/year-review-percentiles.mjs 生成，不要手改');
  expect(lines[1]).toBe("import type { YearReviewPercentiles } from './percentiles';");
  const prefix = 'export const YEAR_REVIEW_PERCENTILES_DATA: YearReviewPercentiles | null = ';
  const body = lines.slice(2).join('\n').trim();
  expect(body.startsWith(prefix)).toBe(true);
  expect(body.endsWith(';')).toBe(true);
  return { text, data: JSON.parse(body.slice(prefix.length, -1)) };
}

const manyDevices = (n: number, overrides: Row = {}) => Array.from({ length: n }, (_, i) => device({ device: String(i + 1), ...overrides }));

describe('档位边界与 utils/analytics.ts 一致', () => {
  const source = readFileSync(path.join(repoRoot, 'utils/analytics.ts'), 'utf8');
  const edgesOf = (name: string) => {
    const m = source.match(new RegExp(`export const ${name} = \\[([^\\]]*)\\]`));
    expect(m, `${name} 在 utils/analytics.ts 里找不到`).not.toBeNull();
    return m![1].split(',').map(s => Number(s.trim()));
  };

  it('三张边界表逐项相同', () => {
    expect(MESSAGE_EDGES).toEqual(edgesOf('YEAR_REVIEW_MESSAGE_EDGES'));
    expect(MEMORY_EDGES).toEqual(edgesOf('YEAR_REVIEW_MEMORY_EDGES'));
    expect(SMALL_EDGES).toEqual(edgesOf('YEAR_REVIEW_SMALL_EDGES'));
  });

  it('十二个属性名和用的边界表与 yearReviewProps 一致', () => {
    const rows = [...source.matchAll(/\['([^']+)', (?:y\.\w+|params\.\w+), (YEAR_REVIEW_\w+_EDGES)\]/g)].map(m => [m[1], m[2]]);
    const byName: Record<string, unknown> = { YEAR_REVIEW_MESSAGE_EDGES: MESSAGE_EDGES, YEAR_REVIEW_MEMORY_EDGES: MEMORY_EDGES, YEAR_REVIEW_SMALL_EDGES: SMALL_EDGES };
    expect(rows).toHaveLength(12);
    expect(FINE_PROPS.map((f: { prop: string; edges: number[] }) => [f.prop, f.edges])).toEqual(rows.map(([prop, edges]) => [prop, byName[edges]]));
  });

  it('档位写法和 bucketFineCount 一致：0、单值档、区间档、不封口档', () => {
    expect(fineLabels(SMALL_EDGES).slice(0, 4)).toEqual(['0', '1', '2', '3-5']);
    expect(fineLabels(MESSAGE_EDGES).slice(0, 3)).toEqual(['0', '1-100', '101-200']);
    expect(fineLabels(MESSAGE_EDGES).at(-1)).toBe('500000+');
    expect(fineRange('3-5', SMALL_EDGES)).toEqual([3, 5]);
    expect(fineRange('5000+', SMALL_EDGES)).toEqual([5001, Infinity]);
    expect(fineRange('2-3', SMALL_EDGES)).toBeNull();
  });

  it('功能热度名单里的 App 都还在 constants.tsx 里', () => {
    const constants = readFileSync(path.join(repoRoot, 'constants.tsx'), 'utf8');
    for (const name of DESKTOP_APPS) expect(constants, name).toContain(`name: '${name}'`);
  });
});

describe('读 CSV', () => {
  it('引号里的逗号、引号、换行和空字段', () => {
    const rows = parseCsv('a,b,c\r\n"x,1","say ""hi""",\n"line\nbreak",2,3\n');
    expect(rows).toEqual([
      { a: 'x,1', b: 'say "hi"', c: '' },
      { a: 'line\nbreak', b: '2', c: '3' },
    ]);
  });
});

describe('累计分布', () => {
  it('含 0 档和不封口档，长度 = 边界数 + 2，末项为 100', () => {
    const devices = [
      { 通话次数: '0' }, { 通话次数: '0' }, { 通话次数: '1' }, { 通话次数: '3-5' },
      { 通话次数: '5000+' }, { 通话次数: '' }, {},
    ];
    const { samples, distribution } = buildDistribution(devices, '通话次数', SMALL_EDGES);
    expect(samples).toBe(5);
    expect(distribution.edges).toEqual(SMALL_EDGES);
    expect(distribution.cumulative).toHaveLength(SMALL_EDGES.length + 2);
    expect(distribution.cumulative.slice(0, 4)).toEqual([40, 60, 60, 80]);
    expect(distribution.cumulative.at(-2)).toBe(80);
    expect(distribution.cumulative.at(-1)).toBe(100);
  });

  it('百分比保留一位小数', () => {
    const devices = [{ 写歌数: '0' }, { 写歌数: '1' }, { 写歌数: '1' }];
    expect(buildDistribution(devices, '写歌数', SMALL_EDGES).distribution.cumulative.slice(0, 2)).toEqual([33.3, 100]);
  });
});

describe('a. 按天看上报量', () => {
  it('超过其余天中位数 3 倍的那天被标出，那天的上报被剔除', () => {
    const days = [
      { day: '2026-12-01', reports: '100' },
      { day: '2026-12-02', reports: '120' },
      { day: '2026-12-03', reports: '90' },
      { day: '2026-12-04', reports: '500' },
    ];
    const spikes = findSpikeDays(days);
    expect(spikes.map((s: { day: string }) => s.day)).toEqual(['2026-12-04']);
    const { kept, dropped } = dropSpikeDays([device({ report_date: '2026-12-04' }), device({ report_date: '2026-12-03' })], spikes);
    expect(dropped).toBe(1);
    expect(kept[0].report_date).toBe('2026-12-03');
  });

  it('正常起伏（两倍多一点）不标', () => {
    expect(findSpikeDays([{ day: '1', reports: '100' }, { day: '2', reports: '100' }, { day: '3', reports: '250' }])).toEqual([]);
  });
});

describe('b. 粗细档对账', () => {
  it('区间相容的留下，对不上的、缺细档的、写法不合法的整条剔除', () => {
    const rows = [
      device(), // 1-3 与 2：相容
      device({ 角色数: '4-6', 角色数细档: '3-5' }), // 区间有交集
      device({ 角色数: '11+', 角色数细档: '2' }), // 对不上
      device({ 记忆条数: '500+', 记忆条数细档: '21-50' }), // 记忆对不上
      device({ 角色数细档: '' }), // 旧版本没有细档
      device({ 通话次数: '2-3' }), // 不在档位表里
    ];
    const { kept, dropped } = reconcileCoarseFine(rows);
    expect(kept).toHaveLength(2);
    expect(dropped).toBe(4);
  });

  it('粗档「500+」不含 500：细档 201-500 与它对不上', () => {
    expect(reconcileCoarseFine([device({ 记忆条数: '500+', 记忆条数细档: '201-500' })]).kept).toHaveLength(0);
    expect(reconcileCoarseFine([device({ 记忆条数: '500+', 记忆条数细档: '501-1000' })]).kept).toHaveLength(1);
  });
});

describe('c. 当月活动', () => {
  it('没有页面访问或没打开过 App 的剔除', () => {
    const { kept, dropped } = requireActivity([device(), device({ page_views: '0' }), device({ app_opens: '0' })]);
    expect(kept).toHaveLength(1);
    expect(dropped).toBe(2);
  });
});

describe('d. 与 11 月粗档比', () => {
  it('形状一样时距离为 0，整体换档时为 100', () => {
    const nov = [{ prop: '角色数', bucket: '1-3', devices: '10' }, { prop: '记忆条数', bucket: '1-100', devices: '10' }];
    expect(compareWithNovember([device(), device()], nov)).toEqual([{ prop: '角色数', drift: 0 }, { prop: '记忆条数', drift: 0 }]);
    const shifted = compareWithNovember([device({ 角色数: '11+' })], nov);
    expect(shifted[0]).toEqual({ prop: '角色数', drift: 100 });
  });

  it('差得太多时停下、不写文件，加开关后照样写出', () => {
    const devices = manyDevices(MIN_SAMPLES, { 角色数: '4-6', 角色数细档: '6-10' });
    const dir = writeExport({ devices });
    const out = path.join(dir, 'out', 'percentilesData.ts');
    try {
      const first = quietIo();
      expect(run(['--in', dir, '--cutoff', '2026-12-26', '--out', out], first.io)).toBe(2);
      expect(existsSync(out)).toBe(false);
      expect(first.err.join('\n')).toContain('--accept-shape-drift');

      const second = quietIo();
      expect(run(['--in', dir, '--cutoff', '2026-12-26', '--out', out, '--accept-shape-drift'], second.io)).toBe(0);
      expect(existsSync(out)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(MAX_SHAPE_DRIFT).toBeLessThan(100);
  });
});

describe('整条流程', () => {
  it('样本太少的属性不输出，输出里只有边界、百分比和名次', () => {
    const devices = [
      ...manyDevices(MIN_SAMPLES - 1, { 通话次数: '1' }),
      device({ device: 'x', 通话次数: '' }),
      // 只发过快照、没别的动静：剔除后总消息条数只剩 MIN_SAMPLES 台
      device({ device: 'y', page_views: '0' }),
    ];
    const dir = writeExport({ devices });
    const out = path.join(dir, 'percentilesData.ts');
    try {
      const { io, out: log } = quietIo();
      expect(run(['--in', dir, '--cutoff', '2026-12-26', '--out', out], io)).toBe(0);
      expect(log.join('\n')).toContain(`通话次数：有效样本 ${MIN_SAMPLES - 1} 台，少于 ${MIN_SAMPLES}，不输出。`);

      const { text, data } = readOutput(out);
      expect(Object.keys(data).sort()).toEqual(['counts', 'cutoff', 'features']);
      expect(data.cutoff).toBe('2026-12-26');
      expect(Object.keys(data.counts).sort()).toEqual(['characters', 'totalMessages']);
      expect(data.counts.totalMessages.cumulative).toEqual([0, 0, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100]);
      expect(data.counts.characters.cumulative.slice(0, 3)).toEqual([0, 0, 100]);

      // 功能热度：系统入口和非 App 事件不进榜，占比是取整的百分数
      expect(data.features.apps).toEqual([{ name: 'Message', share: 90 }, { name: '见面', share: 40 }]);
      expect(data.features.peakHours).toHaveLength(24);
      expect(data.features.peakHours[22]).toBe(11.5);

      // 没有任何人数、设备数：每个对象只有约定的键
      for (const dist of Object.values(data.counts) as { edges: number[]; cumulative: number[] }[]) {
        expect(Object.keys(dist).sort()).toEqual(['cumulative', 'edges']);
        expect(dist.cumulative.every(v => v >= 0 && v <= 100)).toBe(true);
      }
      for (const app of data.features.apps) expect(Object.keys(app).sort()).toEqual(['name', 'share']);
      expect(Object.keys(data.features).sort()).toEqual(['apps', 'peakHours']);
      expect(text).not.toMatch(/samples|devices|total_|reports|session/i);
      // 导出里的设备数（100、95、90 台等）不该以任何形式出现
      expect(text).not.toContain(String(MIN_SAMPLES - 1));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('上报日期落在截止日及以后时报错退出', () => {
    const dir = writeExport({ devices: [device({ report_date: '2026-12-26' })] });
    try {
      const { io, err } = quietIo();
      expect(run(['--in', dir, '--cutoff', '2026-12-26', '--out', path.join(dir, 'x.ts')], io)).toBe(1);
      expect(err.join('\n')).toContain('截止日');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('缺参数时打印用法', () => {
    const { io, err } = quietIo();
    expect(run([], io)).toBe(1);
    expect(err.join('\n')).toContain('用法');
  });

  it('features 在没有热度数据时为 null', () => {
    expect(buildFeatures([], [])).toBeNull();
  });
});
