/**
 * 桌面组件 extra 分区（笔友会、写歌、彼方三件、问 Sully、存储空间、今天是什么日子、电量）的纯计算和静态预览示例数据。
 * 取数 Hook 在 components/launcher/widgetData/extra.ts；这里不碰数据库、不碰 React，方便单测。
 */
import type { NovelBook, SongSheet, VRGuestbookMessage } from '../../types';
import { SONG_GENRES, SONG_MOODS } from '../songPrompts';
import { checkSpecialDates } from '../realtimeWorldCore';
import { addLocalDays, getCalendarDayDifference, getLocalDateKey, parseLocalDateKey } from '../localDate';
import { formatBytes, type StorageOverview } from '../storageStats';
import { formatHHmm } from '../launcherWidgetData';

// —— 笔友会 / 写歌 ——

/** 最近动过的那一个（lastActiveAt 最大）；空列表返回 null。 */
export function pickLatestByActivity<T extends { lastActiveAt: number }>(list: readonly T[]): T | null {
    let latest: T | null = null;
    for (const item of list) if (!latest || (item.lastActiveAt || 0) > (latest.lastActiveAt || 0)) latest = item;
    return latest;
}

const EXCERPT_MAX = 120;

/** 书里最新一段正文的开头（空白压成一个空格）；还没有正文时用简介。 */
export function novelExcerpt(book: Pick<NovelBook, 'segments' | 'summary'>): string {
    const segments = book.segments || [];
    let text = '';
    for (let i = segments.length - 1; i >= 0; i--) {
        if (segments[i].type === 'story' && segments[i].content?.trim()) { text = segments[i].content; break; }
    }
    return (text || book.summary || '').replace(/\s+/g, ' ').trim().slice(0, EXCERPT_MAX);
}

/** 「流行 · 浪漫」。 */
export function songStyleText(song: Pick<SongSheet, 'genre' | 'mood'>): string {
    const genre = SONG_GENRES.find(entry => entry.id === song.genre)?.label;
    const mood = SONG_MOODS.find(entry => entry.id === song.mood)?.label;
    return [genre, mood].filter(Boolean).join(' · ');
}

// —— 彼方 ——

/** 「下次 21:30」「下次明天 08:00」「下次 12/3 08:00」；已经到点（回前台会立刻补火）显示「马上就来」。按设备时间。 */
export function formatVRNextLogin(nextAt: number, now: Date = new Date()): string {
    if (nextAt <= now.getTime()) return '马上就来';
    const at = new Date(nextAt);
    const days = getCalendarDayDifference(getLocalDateKey(now), getLocalDateKey(at)) ?? 0;
    const day = days === 0 ? '' : days === 1 ? '明天 ' : `${at.getMonth() + 1}/${at.getDate()} `;
    return `下次 ${day}${formatHHmm(at)}`;
}

export interface WidgetGuestbookEntry { id: string; author: string; content: string; replyTo?: string }

/** 留言簿最新的 count 条，新的在前。只留显示要用的字段。 */
export function latestGuestbookEntries(messages: readonly VRGuestbookMessage[] | undefined, count: number): WidgetGuestbookEntry[] {
    return [...(messages || [])]
        .filter(message => message?.content?.trim())
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .slice(0, Math.max(0, count))
        .map(message => ({
            id: message.id,
            author: message.authorName || '匿名',
            content: message.content.trim(),
            ...(message.replyToName ? { replyTo: message.replyToName } : {}),
        }));
}

// —— 存储空间 ——

export interface WidgetStorageView {
    used: string;
    quota: string | null;
    /** 0–1；没有上限时为 null */
    fraction: number | null;
    /** 「37%」「<1%」；没有上限时为 null */
    percentText: string | null;
    persisted: boolean | null;
}

/** 浏览器给的估算 → 组件上显示的几样。读不到用量时返回 null。 */
export function storageView(overview: StorageOverview): WidgetStorageView | null {
    const { supported, usageBytes, quotaBytes, persisted } = overview;
    if (!supported || usageBytes == null) return null;
    const fraction = quotaBytes && quotaBytes > 0 ? Math.min(1, Math.max(0, usageBytes / quotaBytes)) : null;
    const percent = fraction == null ? null : fraction * 100;
    return {
        used: formatBytes(usageBytes),
        quota: quotaBytes && quotaBytes > 0 ? formatBytes(quotaBytes) : null,
        fraction,
        percentText: percent == null ? null : percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`,
        persisted,
    };
}

// —— 电量 ——

export interface WidgetBatteryReading {
    /** 0–100 的整数 */
    percent: number;
    charging: boolean;
}

/** 原生插件和浏览器给的都是 0–1 的小数；不是这个范围（iOS 关了电池监控时会给 -1）一律当读不到。 */
export function normalizeBattery(level: unknown, charging: unknown): WidgetBatteryReading | null {
    if (typeof level !== 'number' || !Number.isFinite(level) || level < 0 || level > 1) return null;
    return { percent: Math.round(level * 100), charging: charging === true };
}

export const formatBatteryPercent = (reading: WidgetBatteryReading): string => `${reading.percent}%`;

/** 和 iOS 一样，不在充电且不超过 20% 算电量低。 */
export const isBatteryLow = (reading: WidgetBatteryReading): boolean => !reading.charging && reading.percent <= 20;

// —— 今天是什么日子 ——

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 「12月1日 周二」 */
export function formatSpecialDayHeading(todayKey: string): string {
    const date = parseLocalDateKey(todayKey);
    return date ? `${date.getMonth() + 1}月${date.getDate()}日 ${WEEKDAYS[date.getDay()]}` : '';
}

/** 某天（设备日历）的节日，公历和农历撞在同一天时用顿号连起来。 */
function festivalsOn(dateKey: string): string[] {
    const date = parseLocalDateKey(dateKey);
    if (!date) return [];
    // 取当天中午，避开夏令时切换那一小时
    date.setHours(12);
    return checkSpecialDates(undefined, date.getTime());
}

export interface SpecialDayInfo {
    today: string[];
    /** 下一个节日；一年内都找不到（农历表过期且公历表被清空）时为 null */
    next: { name: string; days: number; dateKey: string } | null;
}

/** 今天的节日和下一个节日（往后最多找一年）。节日表就是角色提示词里用的那一份（realtimeWorldCore）。 */
export function specialDayInfo(todayKey: string): SpecialDayInfo {
    const today = festivalsOn(todayKey);
    for (let offset = 1; offset <= 366; offset++) {
        const dateKey = addLocalDays(todayKey, offset);
        const names = festivalsOn(dateKey);
        if (names.length) return { today, next: { name: names.join('、'), days: offset, dateKey } };
    }
    return { today, next: null };
}

// —— 静态预览示例 ——

export const PREVIEW_NOVEL = {
    title: '雨停之前',
    excerpt: '她把伞往他那边偏了一点，说反正自己的肩膀已经湿了。路灯一盏一盏亮起来。',
    collaborators: [{ name: '小明', avatar: '' }],
};

export const PREVIEW_SONG = {
    title: '晚风的地址',
    style: '民谣 · 怀旧',
    status: 'draft' as SongSheet['status'],
    collaborator: { name: '小明', avatar: '' },
};

export const PREVIEW_VR_RECENT = {
    room: '图书馆',
    activity: '读完了《雨停之前》第三章，在页边写了两条批注',
    at: 0,
};

export const PREVIEW_MUSIC_ROOM = { title: '晴天', artists: '周杰伦', by: '小明', vibe: '想起夏天的操场' };

export const PREVIEW_GUESTBOOK: WidgetGuestbookEntry[] = [
    { id: 'p1', author: '小明', content: '今天的听歌房太好蹦了，谁点的歌？' },
    { id: 'p2', author: '小红', content: '是我是我，下次还点', replyTo: '小明' },
    { id: 'p3', author: '小刚', content: '图书馆三楼的书谁在批注，好有意思' },
];

export const PREVIEW_STORAGE: WidgetStorageView = { used: '1.2 GB', quota: '3.40 GB', fraction: 0.35, percentText: '35%', persisted: true };

export const PREVIEW_BATTERY: WidgetBatteryReading = { percent: 76, charging: true };
