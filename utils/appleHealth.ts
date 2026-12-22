import { registerPlugin } from '@capacitor/core';
import type { CharacterProfile, LifeRecordSettings } from '../types';
import { DB } from './db';
import { IS_IOS_PACKAGE } from './iosPackage';
import { getHiddenLifeModules, isLifeModuleOn } from './lifeRecords';
import { addLocalDays, getLocalDateKey } from './localDate';

/**
 * 读取 Apple 健康（只有 iOS 安装包有，原生部分在 ios/App/App/AppleHealthPlugin.swift）。
 *
 * 读到的数据只留在内存里：不写进生活记录、IndexedDB 和 localStorage，不进备份、日志和使用统计。
 * 系统随时能重新读取，没有保存的必要；审核规则也不许把健康数据存进 iCloud。
 * 取舍见 docs/ios-screen-time-health.md。
 */

/**
 * 「发给角色」这半边的总闸。苹果的开发文档写明，健康数据即使经用户同意，也只能分享给同样提供健康或健身服务的
 * 第三方，发给模型服务商存在审核风险。改成 false 就只剩在生活记录里显示：开关不出现，已开启的也不再生效。
 */
export const APPLE_HEALTH_SHARING_AVAILABLE: boolean = true;

// ─── 开关 ───

/** 设备状态：不进备份（userSpaceBackup.ts 的 privateLocalExcluded），恢复到别的设备要重新同意；每个用户空间各存一份。 */
export const APPLE_HEALTH_KEY = 'sullyos_apple_health_v1';

export interface AppleHealthSettings {
    /** 在生活记录里读取并显示 */
    connected: boolean;
    /** 发给角色。只能在用户看过说明、单独同意之后打开 */
    shareWithCharacters: boolean;
    /** 交给用户自己的 Worker 生成时（即时对话、主动消息）也带 */
    shareInCloud: boolean;
}

const SETTINGS_OFF: AppleHealthSettings = { connected: false, shareWithCharacters: false, shareInCloud: false };

/** 当前生效的开关：不是 iOS 安装包、没连接、没同意时，下游读到的一律是关。 */
export function readAppleHealthSettings(): AppleHealthSettings {
    if (!IS_IOS_PACKAGE) return SETTINGS_OFF;
    try {
        const raw = JSON.parse(localStorage.getItem(APPLE_HEALTH_KEY) || 'null');
        const connected = raw?.connected === true;
        const shareWithCharacters = APPLE_HEALTH_SHARING_AVAILABLE && connected && raw.shareWithCharacters === true;
        return { connected, shareWithCharacters, shareInCloud: shareWithCharacters && raw.shareInCloud === true };
    } catch (error) {
        console.warn('[AppleHealth] 开关读取失败，按关闭处理', error);
        return SETTINGS_OFF;
    }
}

/** 写不进去就抛错：关闭没存上却显示已关，数据会接着往外发。 */
export function writeAppleHealthSettings(next: AppleHealthSettings): void {
    localStorage.setItem(APPLE_HEALTH_KEY, JSON.stringify(next));
    if (!next.connected) latest = null;
}

/** 使用统计用的四态，见 docs/analytics.md。 */
export function appleHealthUsage(): '健康未连接' | '健康仅显示' | '健康发给角色' | '健康发给角色含云端' {
    const settings = readAppleHealthSettings();
    if (!settings.connected) return '健康未连接';
    if (!settings.shareWithCharacters) return '健康仅显示';
    return settings.shareInCloud ? '健康发给角色含云端' : '健康发给角色';
}

// ─── 整理一天的数据 ───

interface Interval { start: number; end: number }

export interface AppleHealthRawDay {
    /** 没有样本时缺这一项 */
    steps?: number;
    activeKcal?: number;
    workouts?: Array<Interval & { name: string; minutes: number; kcal?: number }>;
    sleep?: Array<Interval & { kind: 'asleep' | 'inBed' }>;
}

export interface AppleHealthSleep extends Interval {
    /** start～end 这一段里睡着的分钟数，中途醒来的不算 */
    minutes: number;
    /** 当天醒来的其他几段（午睡等）合计 */
    otherMinutes: number;
    /** 没有任何睡着的记录，只有卧床时间 */
    inBedOnly: boolean;
}

export interface AppleHealthDay {
    date: string;
    readAt: number;
    steps: number | null;
    activeKcal: number | null;
    workouts: Array<{ name: string; minutes: number; kcal: number | null }>;
    sleep: AppleHealthSleep | null;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** 两段睡眠隔得比这短，算同一觉中间醒了一会儿。 */
const SLEEP_GAP_MS = 2 * HOUR;

/** 当地这一天的零点。按日历算，不拿 24 小时去加，夏令时切换那天也对。 */
const dayStartOf = (date: string): number => new Date(`${date}T00:00:00`).getTime();

const mergeIntervals = (items: Interval[]): Interval[] => {
    const merged: Interval[] = [];
    for (const { start, end } of items.filter(i => i.end > i.start).sort((a, b) => a.start - b.start)) {
        const last = merged[merged.length - 1];
        if (last && start <= last.end) last.end = Math.max(last.end, end);
        else merged.push({ start, end });
    }
    return merged;
};

/**
 * 归到醒来那天：先把各来源重叠的区间合并，再把隔得近的连成一觉，取当天结束的那些。
 * 最长的一觉给出入睡和醒来时刻，其余只合计时长。
 */
export function summarizeSleep(segments: NonNullable<AppleHealthRawDay['sleep']>, date: string): AppleHealthSleep | null {
    const from = dayStartOf(date);
    const to = dayStartOf(addLocalDays(date, 1));
    for (const kind of ['asleep', 'inBed'] as const) {
        const sessions: Array<Interval & { asleep: number }> = [];
        for (const { start, end } of mergeIntervals(segments.filter(s => s.kind === kind))) {
            const last = sessions[sessions.length - 1];
            if (last && start - last.end <= SLEEP_GAP_MS) {
                last.end = end;
                last.asleep += end - start;
            } else sessions.push({ start, end, asleep: end - start });
        }
        const today = sessions.filter(s => s.end > from && s.end <= to).sort((a, b) => b.asleep - a.asleep);
        if (today.length) {
            const [main, ...others] = today;
            return {
                start: main.start, end: main.end, minutes: Math.round(main.asleep / MINUTE),
                otherMinutes: Math.round(others.reduce((sum, s) => sum + s.asleep, 0) / MINUTE),
                inBedOnly: kind === 'inBed',
            };
        }
    }
    return null;
}

/** 手表和其他 App 会各记一份同一次锻炼：同名且重叠过半的只留时间最长的那份。 */
function dedupeWorkouts(items: NonNullable<AppleHealthRawDay['workouts']>): AppleHealthDay['workouts'] {
    const kept: typeof items = [];
    for (const item of [...items].sort((a, b) => (b.end - b.start) - (a.end - a.start))) {
        const duplicated = kept.some(k => k.name === item.name
            && Math.min(k.end, item.end) - Math.max(k.start, item.start) > (item.end - item.start) / 2);
        if (!duplicated) kept.push(item);
    }
    return kept.sort((a, b) => a.start - b.start)
        .map(({ name, minutes, kcal }) => ({ name, minutes: Math.round(minutes), kcal: kcal ? Math.round(kcal) : null }));
}

export const toAppleHealthDay = (raw: AppleHealthRawDay, date: string, readAt: number): AppleHealthDay => ({
    date, readAt,
    steps: raw.steps === undefined ? null : Math.round(raw.steps),
    activeKcal: raw.activeKcal === undefined ? null : Math.round(raw.activeKcal),
    workouts: dedupeWorkouts(raw.workouts ?? []),
    sleep: summarizeSleep(raw.sleep ?? [], date),
});

// ─── 读取 ───

const AppleHealth = registerPlugin<{
    requestAccess(): Promise<void>;
    readDay(range: { dayStart: number; dayEnd: number; sleepStart: number; sleepEnd: number }): Promise<AppleHealthRawDay>;
}>('AppleHealth');

/** 弹系统的授权页。正常返回只说明用户处理完了请求，系统不告知允许了哪几项。 */
export const requestAppleHealthAccess = (): Promise<void> => AppleHealth.requestAccess();

/** 最近一次读到的今天，只在内存里。 */
let latest: AppleHealthDay | null = null;

export async function readAppleHealthDay(date: string): Promise<AppleHealthDay> {
    const dayStart = dayStartOf(date);
    const dayEnd = dayStartOf(addLocalDays(date, 1));
    const readAt = Date.now();
    const day = toAppleHealthDay(await AppleHealth.readDay({
        dayStart, dayEnd,
        // 前一晚入睡的要取到开头；当晚跨过零点的要看到它没在当天结束，免得把前半段算成当天的一觉。
        sleepStart: dayStartOf(addLocalDays(date, -1)), sleepEnd: dayEnd + 12 * HOUR,
    }), date, readAt);
    if (date === getLocalDateKey() && readAppleHealthSettings().connected) latest = day;
    return day;
}

/** 拼提示词时最多等这么久，读得慢就不带，不能拖住发消息。 */
export const PROMPT_READ_TIMEOUT_MS = 2_000;
const PROMPT_CACHE_MS = 60_000;
const READ_ABANDON_MS = 30_000;
let inflight: { date: string; startedAt: number; promise: Promise<AppleHealthDay> } | null = null;

/** 给提示词用的今天：一分钟内读过就复用，同时只发一次读取，超时或失败抛错。 */
async function readTodayForPrompt(): Promise<AppleHealthDay> {
    const date = getLocalDateKey();
    if (latest?.date === date && Date.now() - latest.readAt < PROMPT_CACHE_MS) return latest;
    // 读到一半 App 被挂起时回调可能丢失，隔久了就重新发一次。
    if (inflight?.date !== date || Date.now() - inflight.startedAt > READ_ABANDON_MS) {
        const current = { date, startedAt: Date.now(), promise: readAppleHealthDay(date) };
        inflight = current;
        const clear = () => { if (inflight === current) inflight = null; };
        current.promise.then(clear, clear); // 失败由下面的等待方抛出并记录
    }
    // 从这次读取开始时算起：一直卡着不回时，后面几轮不用每轮都再等满两秒。
    const wait = Math.max(0, inflight!.startedAt + PROMPT_READ_TIMEOUT_MS - Date.now());
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([inflight!.promise, new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('读取超时')), wait);
        })]);
    } finally {
        clearTimeout(timer);
    }
}

// ─── 拼进提示词 ───

const two = (n: number) => String(n).padStart(2, '0');
const clock = (ts: number) => { const d = new Date(ts); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const cnDate = (date: string) => { const [, m, d] = date.split('-'); return `${Number(m)}月${Number(d)}日`; };
export const formatHealthMinutes = (minutes: number): string => {
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return h ? `${h}小时${m ? `${m}分` : ''}` : `${m}分钟`;
};

export function formatAppleHealthSection(day: AppleHealthDay, userName: string, opts: {
    sleep: boolean;
    activity: boolean;
    /** 主动消息模板：到点才渲染，一律写绝对日期 */
    absolute: boolean;
    /** 角色关了时间感知时不写钟点，不能从这里读出「现在几点」 */
    withClock: boolean;
}): string {
    const parts: string[] = [];
    if (opts.sleep && day.sleep) {
        const { minutes, start, end, otherMinutes, inBedOnly } = day.sleep;
        parts.push(`${opts.absolute ? `${cnDate(day.date)}醒来的这一觉` : '昨晚到今天'}${inBedOnly ? '卧床' : '睡了'}${formatHealthMinutes(minutes)}`
            + (opts.withClock ? `（${clock(start)}～${clock(end)}）` : '')
            + (inBedOnly ? '，没有实际入睡时长' : '')
            + (otherMinutes ? `，另有几段共${formatHealthMinutes(otherMinutes)}` : ''));
    }
    if (opts.activity) {
        const items = [
            day.steps !== null ? `走了${day.steps}步` : '',
            day.activeKcal !== null ? `活动消耗${day.activeKcal}千卡` : '',
            day.workouts.length ? `体能训练有${day.workouts.map(w => `${w.name}${w.minutes}分钟${w.kcal ? `（${w.kcal}千卡）` : ''}`).join('、')}` : '',
        ].filter(Boolean);
        if (items.length) parts.push(`${opts.absolute ? `${cnDate(day.date)}截至读取时` : '今天到目前为止'}${items.join('，')}`);
    }
    if (!parts.length) return '';
    const readAt = `${cnDate(getLocalDateKey(new Date(day.readAt)))}${opts.withClock ? ` ${clock(day.readAt)}` : ''}`;
    return `\n### ${userName} 的 Apple 健康数据\n`
        + `${parts.join('；')}。\n`
        + `（来源是 ${userName} 手机上的 Apple 健康，读取于 ${readAt}，按 ${userName} 当地时间。`
        + (opts.absolute ? '请对照当前时间判断这些事离现在有多久，不要默认就发生在今天。' : '')
        + `这是设备记录，和生活记录里手动记的不一致时以这里为准。只当作了解 TA 身体状态的背景，不要逐条复述。）\n`;
}

/**
 * 角色能看到的 Apple 健康摘要，没有可写的就返回空串，不抛错。
 *
 * 不拼进 buildLifeRecordInjection 的那一段：那段在提示词的稳定前缀里，步数和读取时间每轮都变，
 * 混进去会让整个前缀缓存失效。能不能看仍跟着生活记录的总开关、「锻炼」「睡眠」分项和全局隐藏走。
 */
export async function buildAppleHealthInjection(char: CharacterProfile, userName: string, opts: {
    forFirePack: boolean;
    /** 这份提示词会交给用户自己的 Worker（即时对话、主动消息模板） */
    toCloud: boolean;
}): Promise<string> {
    const settings = readAppleHealthSettings();
    if (!(opts.toCloud ? settings.shareInCloud : settings.shareWithCharacters)) return '';
    const mayUse = { sleep: isLifeModuleOn(char, 'sleep'), activity: isLifeModuleOn(char, 'exercise') };
    if (!mayUse.sleep && !mayUse.activity) return '';
    let life: LifeRecordSettings | null;
    try {
        life = await DB.getLifeRecordSettings();
    } catch (error) {
        console.warn('[AppleHealth] 生活记录设置读取失败，不知道哪些分项被隐藏，这次不带健康数据', error);
        return '';
    }
    const hidden = getHiddenLifeModules(life);
    const sleep = mayUse.sleep && !hidden.has('sleep');
    const activity = mayUse.activity && !hidden.has('exercise');
    if (!sleep && !activity) return '';
    let day: AppleHealthDay;
    try {
        day = await readTodayForPrompt();
    } catch (error) {
        // 切后台打包时手机多半已经锁屏，健康数据库读不了：用内存里最近一份，它带着自己的日期和读取时间。
        const fallback = opts.forFirePack ? latest : null;
        console.warn(`[AppleHealth] 读取失败，${fallback ? '用最近一次读到的' : '这次不带健康数据'}`, error);
        if (!fallback) return '';
        day = fallback;
    }
    // 等读取的这段时间里开关可能已经关掉。
    const now = readAppleHealthSettings();
    if (!(opts.toCloud ? now.shareInCloud : now.shareWithCharacters)) return '';
    return formatAppleHealthSection(day, userName, {
        sleep, activity, absolute: opts.forFirePack, withClock: char.timeAwarenessEnabled !== false,
    });
}
