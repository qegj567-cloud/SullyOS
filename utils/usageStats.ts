/**
 * 本机使用统计：使用情况页和年度报告共用的数据层，设计见 docs/year-review.md「本机统计」。
 *
 * 消息表按主键每 5000 个编号分一段，每段存「指纹（行数 + 最大编号）+ 这段的累加结果」，
 * 整份放在 assets 表的 usage_stats_v1 里。刷新时只走主键核对指纹，变了的段才重读。
 * 累加结果按「本机日期 × 对象」分格，全都能直接相加，聊天天数、连续天数、最忙的一天在合并后再算。
 */

import type { CharacterProfile, Message } from '../types';
import { DB } from './db';
import { addLocalDays, getLocalDateKey } from './localDate';
import { FRIEND_FEED_KEY, parseFriendFeed } from './friendFeed';

// ─── 规模计数（年度报告排名用的数法） ───

/** 年度报告排名要的几个行数。全部是 count() 数出来的，数不出来记 null，那一项不出排名。 */
export interface YearReviewCounts {
    totalMessages: number | null;
    groupMessages: number | null;
    dateMessages: number | null;
    calls: number | null;
    palaceMemories: number | null;
    diaries: number | null;
    galleryImages: number | null;
    emojis: number | null;
    bankTransactions: number | null;
    songs: number | null;
}

/**
 * 整表或索引各数一次 count()，不读任何一行。全体分位点表（yearReview/percentilesData.ts）
 * 就是按这种数法攒出来的，换一种数法，对照出来的名次就不准。
 */
export async function countYearReviewRows(characters: Pick<CharacterProfile, 'id'>[]): Promise<YearReviewCounts> {
    const orNull = (counting: Promise<number>) => counting.catch(() => null);
    // 见面和通话按消息来源数，索引是 [角色, 来源]，所以逐个角色数完再加起来。
    const bySource = (source: string) => orNull(
        Promise.all(characters.map(c => DB.countMessagesByIndex('charId_source', [c.id, source])))
            .then(counts => counts.reduce((sum, n) => sum + n, 0)),
    );
    const [totalMessages, groupMessages, dateMessages, calls, palaceMemories, diaries, galleryImages, emojis, bankTransactions, songs] = await Promise.all([
        orNull(DB.countStoreRows('messages')),
        orNull(DB.countMessagesByIndex('groupId')),
        bySource('date'),
        // 每通打完的电话留一条结束标记，数它就是通话次数。
        bySource('call-end-popup'),
        orNull(DB.countStoreRows('memory_nodes')),
        orNull(DB.countStoreRows('diaries')),
        orNull(DB.countStoreRows('gallery')),
        orNull(DB.countStoreRows('emojis')),
        orNull(DB.countStoreRows('bank_transactions')),
        orNull(DB.countStoreRows('songs')),
    ]);
    return { totalMessages, groupMessages, dateMessages, calls, palaceMemories, diaries, galleryImages, emojis, bankTransactions, songs };
}

// ─── 消息累加 ───

/** 私聊、群聊、见面、通话、彼方、小屋，剧情剧场单列为其他。 */
export type UsageCategory = 'private' | 'group' | 'date' | 'call' | 'vrWorld' | 'home' | 'other';
export const USAGE_CATEGORIES: UsageCategory[] = ['private', 'group', 'date', 'call', 'vrWorld', 'home', 'other'];

type CellField = 'total' | 'user' | 'assistant' | 'userChars' | 'assistantChars'
    | 'image' | 'emoji' | 'voice' | 'calls' | 'callSeconds' | 'openings' | UsageCategory;

/** 一个「日期 × 对象」格子。为 0 的项不写，缓存小一些。 */
type UsageCell = Partial<Record<CellField, number>> & { encounterIds?: string[] };

/**
 * 一段（或合并后整表）的累加结果，每一项都能直接相加合并。
 * 对象键：群聊是 `g:群编号`，其余是 `c:角色编号`。年份键是本机时区的公历年。
 */
export interface UsageStats {
    cells: Record<string, Record<string, UsageCell>>;
    /** 用户发言落在 0-23 点的分布 */
    hours: Record<string, number[]>;
    /** 凌晨 0 到 5 点之间钟点最晚的一次用户发言 */
    lateNight: Record<string, { timestamp: number; objectKey: string }>;
    /** 这一年用户最早一次发言 */
    firstUserAt: Record<string, number>;
    /** 每个角色第一条私聊（不算系统消息） */
    firstPrivateAt: Record<string, number>;
}

const SEGMENT_SIZE = 5000;
const PAGE_SIZE = 2000;
export const USAGE_STATS_KEY = 'usage_stats_v1';
/** 每条消息的数法变了就加一：指纹只看行数和编号，不换版本旧段会一直沿用旧数法的结果。 */
const CACHE_VERSION = 2;

interface UsageCache {
    version?: number;
    timeZone: string;
    segments: Record<string, { count: number; maxId: number; stats: UsageStats }>;
}

const emptyStats = (): UsageStats => ({ cells: {}, hours: {}, lateNight: {}, firstUserAt: {}, firstPrivateAt: {} });

const add = (cell: UsageCell, field: CellField, n = 1) => {
    if (n) cell[field] = (cell[field] ?? 0) + n;
};

export function categoryOf(m: Message): UsageCategory {
    if (m.groupId) return 'group';
    const source = m.metadata?.source;
    if (source === 'date') return 'date';
    if (source === 'call' || source === 'call-end-popup') return 'call';
    if (m.type === 'vr_card') return 'vrWorld';
    if (source === 'home' || m.type === 'secret_note') return 'home';
    if (source === 'story_theater' || source === 'story_theater_memory') return 'other';
    return 'private';
}

/** 文字消息的原文；图片正文不算，双语消息只取分隔标记前的那半。不是文字消息返回空串。 */
export function originalText(m: Message): string {
    if (m.type !== 'text' || typeof m.content !== 'string') return '';
    if (/^(blobref:|data:|blob:)/i.test(m.content)) return '';
    const marker = m.content.toLowerCase().indexOf('%%bilingual%%');
    return (marker === -1 ? m.content : m.content.slice(0, marker)).trim();
}

const textLength = (m: Message) => Array.from(originalText(m)).length;

const msOfDay = (timestamp: number) => timestamp - new Date(timestamp).setHours(0, 0, 0, 0);

function addMessage(stats: UsageStats, m: Message) {
    // 没有合法时间的记录落不到任何一天，跳过
    if (!Number.isFinite(m.timestamp)) return;
    // 1.0 主动消息发出前写给模型的隐藏提示，记在用户名下但没人说过这句话；算进去会多出聊天天数和假的「最晚一次」
    if (m.metadata?.proactiveHint) return;
    const date = new Date(m.timestamp);
    const dateKey = getLocalDateKey(date);
    const year = String(date.getFullYear());
    const objectKey = m.groupId ? `g:${m.groupId}` : `c:${m.charId}`;
    const cell = ((stats.cells[dateKey] ||= {})[objectKey] ||= {});
    const category = categoryOf(m);
    const chars = textLength(m);
    add(cell, 'total');
    add(cell, category);
    if (m.role === 'user') { add(cell, 'user'); add(cell, 'userChars', chars); }
    if (m.role === 'assistant') { add(cell, 'assistant'); add(cell, 'assistantChars', chars); }
    if (m.type === 'image' || m.type === 'emoji' || m.type === 'voice') add(cell, m.type);
    if (m.metadata?.source === 'call-end-popup') {
        add(cell, 'calls');
        const seconds = Number(m.metadata.durationSec);
        if (Number.isFinite(seconds) && seconds > 0) add(cell, 'callSeconds', seconds);
    }
    // 见面场次与 utils/dateHistory.ts 同口径：有场次编号按编号去重，旧数据数开场标记
    if (category === 'date') {
        const encounterId = m.metadata?.dateEncounterId;
        if (typeof encounterId === 'string' && encounterId) {
            if (!cell.encounterIds?.includes(encounterId)) (cell.encounterIds ||= []).push(encounterId);
        } else if (m.metadata?.isOpening === true) add(cell, 'openings');
    }
    if (category === 'private' && m.role !== 'system') {
        const first = stats.firstPrivateAt[m.charId];
        if (first === undefined || m.timestamp < first) stats.firstPrivateAt[m.charId] = m.timestamp;
    }
    if (m.role === 'user') {
        (stats.hours[year] ||= new Array(24).fill(0))[date.getHours()]++;
        const first = stats.firstUserAt[year];
        if (first === undefined || m.timestamp < first) stats.firstUserAt[year] = m.timestamp;
        if (date.getHours() < 5) offerLateNight(stats, year, { timestamp: m.timestamp, objectKey });
    }
}

function offerLateNight(stats: UsageStats, year: string, candidate: { timestamp: number; objectKey: string }) {
    const current = stats.lateNight[year];
    if (!current || msOfDay(candidate.timestamp) > msOfDay(current.timestamp)) stats.lateNight[year] = candidate;
}

function mergeInto(target: UsageStats, source: UsageStats) {
    for (const [dateKey, objects] of Object.entries(source.cells)) {
        const day = (target.cells[dateKey] ||= {});
        for (const [objectKey, cell] of Object.entries(objects)) {
            const into = (day[objectKey] ||= {});
            for (const [field, value] of Object.entries(cell)) {
                if (field === 'encounterIds') {
                    for (const id of value as string[]) if (!into.encounterIds?.includes(id)) (into.encounterIds ||= []).push(id);
                } else add(into, field as CellField, value as number);
            }
        }
    }
    for (const [year, hours] of Object.entries(source.hours)) {
        const into = (target.hours[year] ||= new Array(24).fill(0));
        hours.forEach((n, hour) => { into[hour] += n; });
    }
    for (const [year, candidate] of Object.entries(source.lateNight)) offerLateNight(target, year, candidate);
    for (const [year, at] of Object.entries(source.firstUserAt)) {
        if (target.firstUserAt[year] === undefined || at < target.firstUserAt[year]) target.firstUserAt[year] = at;
    }
    for (const [charId, at] of Object.entries(source.firstPrivateAt)) {
        if (target.firstPrivateAt[charId] === undefined || at < target.firstPrivateAt[charId]) target.firstPrivateAt[charId] = at;
    }
}

const currentTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || '';

async function readCache(): Promise<UsageCache | null> {
    try {
        const raw = await DB.getAsset(USAGE_STATS_KEY);
        const cache = raw ? JSON.parse(raw) as UsageCache : null;
        return cache && typeof cache.segments === 'object' ? cache : null;
    } catch {
        return null;
    }
}

function mergeSegments(cache: UsageCache): UsageStats {
    const merged = emptyStats();
    for (const segment of Object.values(cache.segments)) mergeInto(merged, segment.stats);
    return merged;
}

/** 读上次存下的结果，立即可用；没有缓存返回 null。不核对是否过期，核对交给 refreshUsageStats。 */
export async function readCachedUsageStats(): Promise<UsageStats | null> {
    const cache = await readCache();
    return cache ? mergeSegments(cache) : null;
}

/**
 * 核对各段指纹，只重读变了的段，存回缓存并返回整份结果。
 * force、时区变了或数法换了版本就丢掉缓存整表重扫。rowsRead 是这次实际读出来的消息行数。
 * 原地修改的旧消息不改变指纹，发现不了，要靠 force 重算。
 */
export async function refreshUsageStats(options: {
    force?: boolean;
    onProgress?: (progress: { read: number; total: number }) => void;
} = {}): Promise<{ stats: UsageStats; rowsRead: number }> {
    const timeZone = currentTimeZone();
    const cached = options.force ? null : await readCache();
    const reusable = cached && cached.version === CACHE_VERSION && cached.timeZone === timeZone ? cached.segments : {};
    const fingerprints = await DB.getMessageSegmentFingerprints(SEGMENT_SIZE);
    const next: UsageCache = { version: CACHE_VERSION, timeZone, segments: {} };
    const stale = fingerprints.filter(f => {
        const old = reusable[f.segment];
        if (old && old.count === f.count && old.maxId === f.maxId) {
            next.segments[f.segment] = old;
            return false;
        }
        return true;
    });
    const total = stale.reduce((sum, f) => sum + f.count, 0);
    let read = 0;
    for (const { segment } of stale) {
        const stats = emptyStats();
        const end = (segment + 1) * SEGMENT_SIZE;
        let after = segment * SEGMENT_SIZE - 1;
        let count = 0;
        for (;;) {
            const page = await DB.getMessagesInIdRange(after, end, PAGE_SIZE);
            for (const message of page) addMessage(stats, message);
            count += page.length;
            read += page.length;
            if (page.length) after = page[page.length - 1].id;
            options.onProgress?.({ read, total: Math.max(total, read) });
            if (page.length < PAGE_SIZE) break;
            // 页间让出主线程，界面能刷进度
            await new Promise(resolve => setTimeout(resolve, 0));
        }
        // 指纹取自实际读到的行：核对之后又有新消息写进来，下次会再对不上、再读一遍
        if (count) next.segments[segment] = { count, maxId: after, stats };
    }
    await DB.saveAsset(USAGE_STATS_KEY, JSON.stringify(next));
    return { stats: mergeSegments(next), rowsRead: read };
}

// ─── 汇总视图 ───

export interface UsageObjectSummary {
    /** 群聊是 group，其余是 character；已删除的角色照常出现，由界面决定怎么显示 */
    kind: 'character' | 'group';
    id: string;
    messages: number;
    userMessages: number;
    /** 用户与角色的字数合计 */
    chars: number;
    /** 用户对这个对象发过言的日期数 */
    chatDays: number;
    encounters: number;
    calls: number;
    callSeconds: number;
    /** 第一条私聊的时间，不受时间范围影响；群聊为 null */
    firstPrivateAt: number | null;
}

export interface UsageSummary {
    /** 有消息的年份，升序 */
    years: number[];
    messages: number;
    userMessages: number;
    assistantMessages: number;
    userChars: number;
    assistantChars: number;
    categories: Record<UsageCategory, number>;
    images: number;
    emojis: number;
    voices: number;
    /** 用户发过言的日期数 */
    chatDays: number;
    longestStreak: number;
    busiestDay: { date: string; messages: number } | null;
    /** 按年时为 12 个月各月条数，全部时间为 null */
    months: number[] | null;
    /** 用户发言在 0-23 点的分布 */
    hours: number[];
    latestNight: { timestamp: number; kind: 'character' | 'group'; id: string } | null;
    firstUserMessageAt: number | null;
    /** 按条数从多到少 */
    objects: UsageObjectSummary[];
}

const splitObjectKey = (key: string) => ({ kind: key.startsWith('g:') ? 'group' as const : 'character' as const, id: key.slice(2) });

/** 全部时间传 'all'，某一年传年份数字。 */
export function summarizeUsage(stats: UsageStats, range: 'all' | number): UsageSummary {
    const inRange = (year: string | number) => range === 'all' || Number(year) === range;
    const categories = Object.fromEntries(USAGE_CATEGORIES.map(c => [c, 0])) as Record<UsageCategory, number>;
    const summary: UsageSummary = {
        years: [], messages: 0, userMessages: 0, assistantMessages: 0, userChars: 0, assistantChars: 0,
        categories, images: 0, emojis: 0, voices: 0, chatDays: 0, longestStreak: 0, busiestDay: null,
        months: range === 'all' ? null : new Array(12).fill(0), hours: new Array(24).fill(0),
        latestNight: null, firstUserMessageAt: null, objects: [],
    };
    const years = new Set<number>();
    const userDays: string[] = [];
    const objects = new Map<string, UsageObjectSummary & { encounterIds: Set<string>; openings: number }>();
    for (const [dateKey, cells] of Object.entries(stats.cells)) {
        const year = Number(dateKey.slice(0, 4));
        years.add(year);
        if (!inRange(year)) continue;
        let dayTotal = 0;
        let userSpoke = false;
        for (const [objectKey, cell] of Object.entries(cells)) {
            const total = cell.total ?? 0;
            dayTotal += total;
            summary.userMessages += cell.user ?? 0;
            summary.assistantMessages += cell.assistant ?? 0;
            summary.userChars += cell.userChars ?? 0;
            summary.assistantChars += cell.assistantChars ?? 0;
            for (const c of USAGE_CATEGORIES) categories[c] += cell[c] ?? 0;
            summary.images += cell.image ?? 0;
            summary.emojis += cell.emoji ?? 0;
            summary.voices += cell.voice ?? 0;
            if (cell.user) userSpoke = true;
            let object = objects.get(objectKey);
            if (!object) {
                const { kind, id } = splitObjectKey(objectKey);
                object = {
                    kind, id, messages: 0, userMessages: 0, chars: 0, chatDays: 0, encounters: 0, calls: 0, callSeconds: 0,
                    firstPrivateAt: kind === 'character' ? stats.firstPrivateAt[id] ?? null : null,
                    encounterIds: new Set(), openings: 0,
                };
                objects.set(objectKey, object);
            }
            object.messages += total;
            object.userMessages += cell.user ?? 0;
            object.chars += (cell.userChars ?? 0) + (cell.assistantChars ?? 0);
            if (cell.user) object.chatDays++;
            object.calls += cell.calls ?? 0;
            object.callSeconds += cell.callSeconds ?? 0;
            object.openings += cell.openings ?? 0;
            cell.encounterIds?.forEach(id => object!.encounterIds.add(id));
        }
        summary.messages += dayTotal;
        if (summary.months) summary.months[Number(dateKey.slice(5, 7)) - 1] += dayTotal;
        if (userSpoke) userDays.push(dateKey);
        const best = summary.busiestDay;
        // 条数相同取较早的一天，结果不随遍历顺序变
        if (!best || dayTotal > best.messages || (dayTotal === best.messages && dateKey < best.date)) {
            summary.busiestDay = { date: dateKey, messages: dayTotal };
        }
    }
    summary.years = [...years].sort((a, b) => a - b);
    summary.chatDays = userDays.length;
    userDays.sort();
    let streak = 0;
    userDays.forEach((day, i) => {
        streak = i > 0 && addLocalDays(userDays[i - 1], 1) === day ? streak + 1 : 1;
        summary.longestStreak = Math.max(summary.longestStreak, streak);
    });
    for (const [year, hours] of Object.entries(stats.hours)) {
        if (inRange(year)) hours.forEach((n, hour) => { summary.hours[hour] += n; });
    }
    let night: { timestamp: number; objectKey: string } | null = null;
    for (const [year, candidate] of Object.entries(stats.lateNight)) {
        if (inRange(year) && (!night || msOfDay(candidate.timestamp) > msOfDay(night.timestamp))) night = candidate;
    }
    summary.latestNight = night ? { timestamp: night.timestamp, ...splitObjectKey(night.objectKey) } : null;
    for (const [year, at] of Object.entries(stats.firstUserAt)) {
        if (inRange(year) && (summary.firstUserMessageAt === null || at < summary.firstUserMessageAt)) summary.firstUserMessageAt = at;
    }
    summary.objects = [...objects.values()]
        .map(({ encounterIds, openings, ...object }) => ({ ...object, encounters: encounterIds.size + openings }))
        .sort((a, b) => b.messages - a.messages);
    return summary;
}

export interface CharacterYearSummary {
    messages: number;
    userChars: number;
    assistantChars: number;
    /** 用户对 TA 发过言的日期数 */
    chatDays: number;
    /** 12 个月各月条数 */
    months: number[];
    /** 用户连着发言最长的一段，日期是「YYYY-MM-DD」；一样长取较早的 */
    streak: { days: number; from: string; to: string } | null;
    /** 第一条私聊的时间，不受年份影响 */
    firstPrivateAt: number | null;
}

/** 某一年里只算和一个角色的部分，口径与 summarizeUsage 的 objects 相同，不含群聊。 */
export function summarizeCharacterYear(stats: UsageStats, charId: string, year: number): CharacterYearSummary {
    const summary: CharacterYearSummary = {
        messages: 0, userChars: 0, assistantChars: 0, chatDays: 0, months: new Array(12).fill(0), streak: null,
        firstPrivateAt: stats.firstPrivateAt[charId] ?? null,
    };
    let run: NonNullable<CharacterYearSummary['streak']> | null = null;
    for (const dateKey of Object.keys(stats.cells).filter(key => Number(key.slice(0, 4)) === year).sort()) {
        const cell = stats.cells[dateKey][`c:${charId}`];
        if (!cell) continue;
        summary.messages += cell.total ?? 0;
        summary.userChars += cell.userChars ?? 0;
        summary.assistantChars += cell.assistantChars ?? 0;
        summary.months[Number(dateKey.slice(5, 7)) - 1] += cell.total ?? 0;
        if (!cell.user) continue;
        summary.chatDays++;
        run = run && addLocalDays(run.to, 1) === dateKey ? { days: run.days + 1, from: run.from, to: dateKey } : { days: 1, from: dateKey, to: dateKey };
        if (!summary.streak || run.days > summary.streak.days) summary.streak = run;
    }
    return summary;
}

/** 某一年每天的总条数，从 1 月 1 日排到最后一天；用户没说过话的日子记 0，和聊天天数同口径。 */
export function summarizeDays(stats: UsageStats, year: number): number[] {
    const days: number[] = [];
    for (let key = `${year}-01-01`; key.startsWith(`${year}-`); key = addLocalDays(key, 1)) {
        const cells = Object.values(stats.cells[key] ?? {});
        days.push(cells.some(cell => cell.user) ? cells.reduce((sum, cell) => sum + (cell.total ?? 0), 0) : 0);
    }
    return days;
}

// ─── 其余几张表 ───

export interface FeatureCount {
    total: number;
    /** 按年份的条数；表里没有可用的时间字段、或读行代价太大时为 null，只给总数 */
    byYear: Record<number, number> | null;
}

export interface FeatureCounts {
    palaceMemories: FeatureCount;
    diaries: FeatureCount;
    gallery: FeatureCount;
    bankTransactions: FeatureCount;
    songs: FeatureCount;
    friendFeedPosts: FeatureCount;
    anniversaries: FeatureCount;
}

const countByYear = (times: unknown[]) => {
    const byYear: Record<number, number> = {};
    for (const t of times) {
        if (typeof t !== 'number' || !Number.isFinite(t)) continue;
        const year = new Date(t).getFullYear();
        byYear[year] = (byYear[year] ?? 0) + 1;
    }
    return byYear;
};

/** 分页读一张表，只取一个时间字段按年计数。这几张表的行里没有图片和向量，行都不大。 */
async function tableByYear(storeName: string, field: string): Promise<FeatureCount> {
    const times: unknown[] = [];
    let after: IDBValidKey | null = null;
    for (;;) {
        const page = await DB.getStoreRowsPage(storeName, after, 500);
        for (const row of page.rows) times.push((row as Record<string, unknown>)[field]);
        if (page.lastKey === null || page.rows.length < 500) break;
        after = page.lastKey;
    }
    return { total: times.length, byYear: countByYear(times) };
}

/**
 * 记忆宫殿、日记、相册、记账、写歌、好友圈动态、纪念日各有多少。
 * 记忆宫殿的向量在 memory_vectors 另一张表，memory_nodes 的行只有文字，可以按页读出提取时间。
 * 相册的行可能直接带着图片数据、又没有时间索引，纪念日只有纪念的日子没有创建时间，这两张只给总数。
 */
export async function readFeatureCounts(): Promise<FeatureCounts> {
    const [palaceMemories, diaries, bankTransactions, songs, galleryTotal, anniversaryTotal, feedRaw] = await Promise.all([
        tableByYear('memory_nodes', 'createdAt'),
        tableByYear('diaries', 'timestamp'),
        tableByYear('bank_transactions', 'timestamp'),
        tableByYear('songs', 'createdAt'),
        DB.countStoreRows('gallery'),
        DB.countStoreRows('anniversaries'),
        DB.getAsset(FRIEND_FEED_KEY),
    ]);
    const posts = parseFriendFeed(feedRaw).posts;
    return {
        palaceMemories, diaries, bankTransactions, songs,
        gallery: { total: galleryTotal, byYear: null },
        anniversaries: { total: anniversaryTotal, byYear: null },
        friendFeedPosts: { total: posts.length, byYear: countByYear(posts.map(p => p.createdAt)) },
    };
}
