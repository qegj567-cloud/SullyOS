#!/usr/bin/env node
/**
 * 年度报告截止日取数：读统计库导出的 CSV，筛掉可疑数据，算出全体用户的分位点表，
 * 写成前端打进构建的数据文件（正式运行时是 utils/yearReview/percentilesData.ts）。
 *
 * 导出用的查询在 scripts/year-review-export.sql、scripts/year-review-november.duckdb.sql，
 * 完整步骤见 docs/year-review.md「截止日取数」。
 *
 * 终端汇总只给维护者看，可以有计数；写出的数据文件里只有档位边界、百分比和名次，不出现任何人数。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ===== 档位 =====

// 抄自 utils/analytics.ts 的 YEAR_REVIEW_*_EDGES（.mjs 读不了 .ts），有测试盯着两边一致。
export const MESSAGE_EDGES = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000];
export const MEMORY_EDGES = [20, 50, 100, 200, 500, 1000, 2000, 5000];
export const SMALL_EDGES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

/** 十二个细档属性。key 为 null 的只用来对账，不进输出。 */
export const FINE_PROPS = [
  { prop: '总消息条数', key: 'totalMessages', edges: MESSAGE_EDGES },
  { prop: '群聊消息条数', key: 'groupMessages', edges: MESSAGE_EDGES },
  { prop: '见面消息条数', key: 'dateMessages', edges: MESSAGE_EDGES },
  { prop: '记忆条数细档', key: null, edges: MEMORY_EDGES },
  { prop: '记忆宫殿条数', key: 'palaceMemories', edges: MEMORY_EDGES },
  { prop: '角色数细档', key: 'characters', edges: SMALL_EDGES },
  { prop: '通话次数', key: 'calls', edges: SMALL_EDGES },
  { prop: '日记篇数', key: 'diaries', edges: SMALL_EDGES },
  { prop: '相册张数', key: 'galleryImages', edges: SMALL_EDGES },
  { prop: '表情包数', key: 'emojis', edges: SMALL_EDGES },
  { prop: '记账笔数', key: 'bankTransactions', edges: SMALL_EDGES },
  { prop: '写歌数', key: 'songs', edges: SMALL_EDGES },
];

/**
 * 粗档的区间，照 utils/analytics.ts 的 bucketCharacterCount / bucketMemoryCount。
 * 粗档的「N+」各自含义不同（「11+」含 11，「500+」不含 500），所以逐个写死，不从写法推。
 */
export const COARSE_RANGES = {
  角色数: { '0': [0, 0], '1-3': [1, 3], '4-6': [4, 6], '7-10': [7, 10], '11+': [11, Infinity] },
  记忆条数: { '0': [0, 0], '1-100': [1, 100], '101-500': [101, 500], '500+': [501, Infinity] },
};

/** 同一条上报里要对得上的粗档与细档。 */
const RECONCILE_PAIRS = [
  ['角色数', '角色数细档'],
  ['记忆条数', '记忆条数细档'],
];

// ===== 阈值 =====

/**
 * 某天的「数据规模」上报量超过其余各天中位数的几倍算可疑。
 * 正常的起伏（周末、发版、一次宣传）在中位数的两倍以内；三倍以上只会是有人往收数端点灌数据，
 * 或者统计口径出了变化，两种都该先剔掉再人工看。
 */
export const SPIKE_RATIO = 3;

/**
 * 12 月粗档分布和 11 月比，总变差距离（各档占比之差的绝对值之和的一半）超过多少个百分点就停下来。
 * 一个月里大家的数据只会慢慢长，正常只挪几个点；11 月下旬快照补发上线，11 月本身的形状也被带偏几个点。
 * 15 个点相当于有一成半的设备整体换了档，正常增长到不了这个量，而灌进来的假数据到这个量就足以把名次带歪。
 */
export const MAX_SHAPE_DRIFT = 15;

/**
 * 某个属性的有效样本少于这个数就不输出。少于 100 台时一台设备就能把累计占比挪一个点以上，
 * 一位小数的精度没有意义，「超过了百分之多少」会跟着个别设备跳。
 */
export const MIN_SAMPLES = 100;

/** 功能热度榜保留前几名。 */
export const TOP_APPS = 10;

/**
 * 能进功能热度榜的 App：constants.tsx 里 INSTALLED_APPS 的名字，去掉开发用的「捏脸·开发」
 * 和设置、使用帮助、外观这几个系统入口。「打开」开头的其它事件（打开 Sully-11、打开打赏 Sully 之类）不是 App，
 * 收数端点也可能被灌进任意名字，所以按名单留，不按前缀留。有测试盯着这些名字都还在 constants.tsx 里。
 */
export const DESKTOP_APPS = [
  '神经链接', '记忆宫殿', 'Message', '电话', '同行', '群聊', '小小窝', '查手机', '哔哔', '见面',
  '档案', '生活记录', '存钱罐', '交换日记', 'Spark', '自习室', 'TRPG', '笔友会', '写歌', '彼方',
  '时光契约', '世界书', '热点', '相册', '自由活动', '小红书图库', '攻略本', '都市人生', '特别时光', '音乐',
];

// ===== 读 CSV =====

/** 解析 postgres / duckdb 导出的 CSV（带表头，字段可能加引号、引号内可能有逗号和换行）。空字段读成空字符串。 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (src[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  const [header = [], ...body] = rows.filter(r => !(r.length === 1 && r[0] === ''));
  return body.map(r => Object.fromEntries(header.map((h, j) => [h, r[j] ?? ''])));
}

function readCsv(dir, name, columns) {
  const file = path.join(dir, name);
  if (!existsSync(file)) throw new Error(`找不到 ${file}`);
  const rows = parseCsv(readFileSync(file, 'utf8'));
  const header = rows.length > 0 ? Object.keys(rows[0]) : [];
  const missing = columns.filter(c => !header.includes(c));
  if (rows.length === 0 || missing.length > 0) {
    throw new Error(`${name} 是空的或缺少列（${missing.join('、') || '没有数据行'}），检查导出时开的是不是对应的那一段`);
  }
  return rows;
}

// ===== 档位换算 =====

/** 细档的全部写法，顺序与 bucketFineCount 一致：「0」、每个边界一档、最后一档不封口。 */
export function fineLabels(edges) {
  const labels = ['0'];
  let lower = 1;
  for (const edge of edges) {
    labels.push(lower === edge ? `${edge}` : `${lower}-${edge}`);
    lower = edge + 1;
  }
  labels.push(`${edges[edges.length - 1]}+`);
  return labels;
}

/** 细档写法对应的闭区间，写法不合法时返回 null。 */
export function fineRange(label, edges) {
  const i = fineLabels(edges).indexOf(label);
  if (i < 0) return null;
  if (i === 0) return [0, 0];
  if (i === edges.length + 1) return [edges[edges.length - 1] + 1, Infinity];
  return [i === 1 ? 1 : edges[i - 2] + 1, edges[i - 1]];
}

const median = values => {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// ===== 四条筛查 =====

/**
 * a. 按天看上报量：某天的上报量超过其余各天中位数的 SPIKE_RATIO 倍，那一天整体可疑。
 * dayRows 是 days.csv（所有上报按天计数），返回可疑的日期和各自的倍数。
 */
export function findSpikeDays(dayRows) {
  const days = dayRows.map(r => ({ day: r.day, reports: Number(r.reports) }));
  const flagged = [];
  for (const d of days) {
    const others = days.filter(o => o.day !== d.day).map(o => o.reports);
    if (others.length === 0) continue;
    const base = median(others);
    if (base > 0 && d.reports > SPIKE_RATIO * base) flagged.push({ day: d.day, ratio: d.reports / base });
  }
  return flagged;
}

/** 剔掉最后一条上报落在可疑日期的设备。 */
export function dropSpikeDays(devices, spikeDays) {
  const bad = new Set(spikeDays.map(d => d.day));
  const kept = devices.filter(d => !bad.has(d.report_date));
  return { kept, dropped: devices.length - kept.length };
}

/**
 * b. 粗细档对账：角色数与角色数细档、记忆条数与记忆条数细档的区间必须有交集。
 * 缺了其中一项（旧版本上报没有细档）没法对账，任何一个属性的写法不在档位表里（只可能是伪造的），都整条剔除。
 */
export function reconcileCoarseFine(devices) {
  const fineEdges = Object.fromEntries(FINE_PROPS.map(f => [f.prop, f.edges]));
  const kept = devices.filter(d => {
    for (const f of FINE_PROPS) {
      if (d[f.prop] && !fineRange(d[f.prop], f.edges)) return false;
    }
    return RECONCILE_PAIRS.every(([coarse, fine]) => {
      const c = COARSE_RANGES[coarse][d[coarse]];
      const r = d[fine] ? fineRange(d[fine], fineEdges[fine]) : null;
      return Boolean(c && r) && c[0] <= r[1] && r[0] <= c[1];
    });
  });
  return { kept, dropped: devices.length - kept.length };
}

/** c. 只认当月有页面访问、也打开过 App 的设备；只发过快照、没有别的动静的剔除。 */
export function requireActivity(devices) {
  const kept = devices.filter(d => Number(d.page_views) > 0 && Number(d.app_opens) > 0);
  return { kept, dropped: devices.length - kept.length };
}

/**
 * d. 和 11 月的粗档分布比形状。12 月这边用同一条上报里的粗档：经过 b，它和细档一定相容；
 * 记忆条数的细档边界正好落在粗档边界上，粗档就是细档折回去的结果；角色数的细档「3-5」「6-10」跨着粗档边界，
 * 折不回唯一一档，粗档才是更准的那个数。返回每个粗档的总变差距离（百分点）。
 */
export function compareWithNovember(devices, novemberRows) {
  return Object.keys(COARSE_RANGES).map(prop => {
    const nov = new Map();
    for (const r of novemberRows) {
      if (r.prop === prop && r.bucket in COARSE_RANGES[prop]) nov.set(r.bucket, (nov.get(r.bucket) ?? 0) + Number(r.devices));
    }
    const dec = new Map();
    for (const d of devices) dec.set(d[prop], (dec.get(d[prop]) ?? 0) + 1);
    const novTotal = [...nov.values()].reduce((a, b) => a + b, 0);
    const decTotal = devices.length;
    if (novTotal === 0 || decTotal === 0) return { prop, drift: 100 };
    let sum = 0;
    for (const bucket of Object.keys(COARSE_RANGES[prop])) {
      sum += Math.abs((dec.get(bucket) ?? 0) / decTotal - (nov.get(bucket) ?? 0) / novTotal);
    }
    return { prop, drift: Math.round(sum * 50 * 10) / 10 };
  });
}

// ===== 分位点表 =====

/**
 * 一个细档属性的累计分布：cumulative[i] = 落在第 i 档及以下的设备占比（百分数，一位小数），末项恒为 100。
 * 缺这个属性的设备（本机数不出来）不计入。
 */
export function buildDistribution(devices, prop, edges) {
  const labels = fineLabels(edges);
  const hist = new Array(labels.length).fill(0);
  let samples = 0;
  for (const d of devices) {
    const i = labels.indexOf(d[prop]);
    if (i < 0) continue;
    hist[i]++;
    samples++;
  }
  let running = 0;
  const cumulative = hist.map(c => {
    running += c;
    return samples === 0 ? 0 : Math.round((running / samples) * 1000) / 10;
  });
  return { samples, distribution: { edges: [...edges], cumulative } };
}

/** 功能热度：桌面 App 的打开设备占比（取整百分数，从高到低前 TOP_APPS 名）和北京时间各小时的事件占比。 */
export function buildFeatures(appRows, hourRows) {
  const total = Number(appRows[0]?.total_devices ?? 0);
  const hourly = new Array(24).fill(0);
  for (const r of hourRows) {
    const h = Number(r.hour);
    if (Number.isInteger(h) && h >= 0 && h < 24) hourly[h] += Number(r.events);
  }
  const hourTotal = hourly.reduce((a, b) => a + b, 0);
  if (total === 0 || hourTotal === 0) return null;
  const apps = appRows
    .map(r => ({ name: r.event_name.replace(/^打开/, ''), devices: Number(r.devices) }))
    .filter(a => DESKTOP_APPS.includes(a.name))
    .sort((a, b) => b.devices - a.devices || a.name.localeCompare(b.name))
    .slice(0, TOP_APPS)
    .map(a => ({ name: a.name, share: Math.round((a.devices / total) * 100) }));
  const peakHours = hourly.map(v => Math.round((v / hourTotal) * 1000) / 10);
  return { apps, peakHours };
}

/** 写成前端读的 TS 数据文件。数字数组压成一行，方便看 diff。 */
export function renderDataFile(data) {
  const body = JSON.stringify(data, null, 2).replace(/\[\s+([-\d.,\s]+?)\s+\]/g, (_, nums) => `[${nums.split(/,\s*/).join(', ')}]`);
  return [
    '// 由 scripts/year-review-percentiles.mjs 生成，不要手改',
    "import type { YearReviewPercentiles } from './percentiles';",
    `export const YEAR_REVIEW_PERCENTILES_DATA: YearReviewPercentiles | null = ${body};`,
    '',
  ].join('\n');
}

// ===== 命令行 =====

const USAGE = `用法：node scripts/year-review-percentiles.mjs --in <导出目录> --cutoff <YYYY-MM-DD> --out <输出文件> [--accept-shape-drift]

  --in <目录>            放导出 CSV 的目录（放在仓库外），里面要有：
                           devices.csv   每台设备最后一次「数据规模」上报和当月活动
                           days.csv      每天的「数据规模」上报量
                           apps.csv      各「打开某个 App」事件的设备数
                           hours.csv     北京时间每小时的事件量
                           november.csv  11 月角色数、记忆条数的粗档分布
  --cutoff <日期>        截止日（不含），与导出时的 end 相同，例如 2026-12-26
  --out <文件>           写出的数据文件，正式运行时是 utils/yearReview/percentilesData.ts
  --accept-shape-drift   人工看过后，允许 12 月粗档分布与 11 月差得超过阈值时照样写出
  --help                 显示这段说明

导出步骤见 docs/year-review.md「截止日取数」。`;

function parseArgs(argv) {
  const args = { accept: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--accept-shape-drift') args.accept = true;
    else if (a === '--in' || a === '--cutoff' || a === '--out') args[a.slice(2)] = argv[++i];
    else throw new Error(`不认识的参数：${a}`);
  }
  return args;
}

/** 返回退出码：0 写出成功，1 参数或输入有问题，2 和 11 月差得太多、停下来等人工确认。 */
export function run(argv, io = console) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    io.error(`${e.message}\n\n${USAGE}`);
    return 1;
  }
  if (args.help) { io.log(USAGE); return 0; }
  if (!args.in || !args.out || !/^\d{4}-\d{2}-\d{2}$/.test(args.cutoff ?? '')) {
    io.error(USAGE);
    return 1;
  }

  let devices, days, appRows, hourRows, novemberRows;
  try {
    devices = readCsv(args.in, 'devices.csv', ['report_date', 'page_views', 'app_opens', 'active_days', '角色数', '记忆条数', ...FINE_PROPS.map(f => f.prop)]);
    days = readCsv(args.in, 'days.csv', ['day', 'reports']);
    appRows = readCsv(args.in, 'apps.csv', ['event_name', 'devices', 'total_devices']);
    hourRows = readCsv(args.in, 'hours.csv', ['hour', 'events']);
    novemberRows = readCsv(args.in, 'november.csv', ['prop', 'bucket', 'devices']);
  } catch (e) {
    io.error(e.message);
    return 1;
  }

  const late = devices.filter(d => d.report_date >= args.cutoff || !d.report_date.startsWith(args.cutoff.slice(0, 8)));
  if (late.length > 0) {
    io.error(`devices.csv 里有 ${late.length} 条上报不在截止日所在月份、截止日之前，导出时的 start / end 和 --cutoff 对不上。`);
    return 1;
  }

  io.log(`读入 ${devices.length} 台设备。`);

  const spikeDays = findSpikeDays(days);
  const a = dropSpikeDays(devices, spikeDays);
  io.log(`a. 按天看上报量（超过其余天中位数 ${SPIKE_RATIO} 倍算可疑）：` +
    (spikeDays.length === 0 ? '没有可疑的日期。' : `可疑 ${spikeDays.map(d => `${d.day}（${d.ratio.toFixed(1)} 倍）`).join('、')}，剔除 ${a.dropped} 台。`));

  const b = reconcileCoarseFine(a.kept);
  io.log(`b. 粗细档对账：剔除 ${b.dropped} 台（对不上、缺细档或写法不在档位表里）。`);

  const c = requireActivity(b.kept);
  const oneDay = c.kept.filter(d => Number(d.active_days) <= 1).length;
  io.log(`c. 当月活动：剔除 ${c.dropped} 台（没有页面访问或没打开过 App）。留下的里面只活跃过一天的 ${oneDay} 台。`);

  const kept = c.kept;
  const drifts = compareWithNovember(kept, novemberRows);
  const tooFar = drifts.filter(d => d.drift > MAX_SHAPE_DRIFT);
  io.log(`d. 与 11 月粗档比（超过 ${MAX_SHAPE_DRIFT} 个百分点停下）：${drifts.map(d => `${d.prop} ${d.drift}`).join('，')}。`);
  if (tooFar.length > 0) {
    if (!args.accept) {
      io.error(`\n${tooFar.map(d => d.prop).join('、')} 和 11 月的分布差得太多，没有写出数据文件。` +
        '\n先对着 devices.csv、november.csv 看是哪一档多出来了、是哪几天进来的；确认是真实变化后加 --accept-shape-drift 重跑。');
      return 2;
    }
    io.log('   已加 --accept-shape-drift，照样写出。');
  }

  const counts = {};
  for (const f of FINE_PROPS) {
    if (!f.key) continue;
    const { samples, distribution } = buildDistribution(kept, f.prop, f.edges);
    if (samples < MIN_SAMPLES) {
      io.log(`   ${f.prop}：有效样本 ${samples} 台，少于 ${MIN_SAMPLES}，不输出。`);
      continue;
    }
    counts[f.key] = distribution;
    io.log(`   ${f.prop}：有效样本 ${samples} 台。`);
  }

  const features = buildFeatures(appRows, hourRows);
  io.log(features
    ? `功能热度：${features.apps.map(x => `${x.name} ${x.share}%`).join('、')}；最热的小时 ${features.peakHours.indexOf(Math.max(...features.peakHours))} 点。`
    : '功能热度：apps.csv 或 hours.csv 里没有数，不输出。');

  const data = { cutoff: args.cutoff, counts, features };
  mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
  writeFileSync(args.out, renderDataFile(data));
  io.log(`\n已写出 ${args.out}。`);
  return 0;
}

// 直接执行时才跑，被 import 时只导出函数
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(run(process.argv.slice(2)));
}
