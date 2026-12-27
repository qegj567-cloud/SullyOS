/**
 * 年度报告的数字快照：把本机统计、几张功能表的计数、分位点表组成一份纯数据，
 * 页面文案、给模型的材料、历史记录都从这一份出。能整份 JSON 存进历史，回看时不重算。
 * 设计见 docs/year-review.md「年度报告」。
 */

import type { CharacterProfile, GroupProfile } from '../../types';
import {
    countYearReviewRows, readFeatureCounts, refreshUsageStats, summarizeCharacterYear, summarizeDays, summarizeUsage,
    type FeatureCounts, type UsageStats, type YearReviewCounts,
} from '../usageStats';
import { buildUsageRanking, DELETED_CHARACTER_LABEL, DELETED_GROUP_LABEL } from '../usageRanking';
import { getCalendarDayDifference, getLocalDateKey } from '../localDate';
import { getRoomLabel, ROOM_LABELS, type MemoryRoom } from '../memoryPalace/types';
import { MemoryNodeDB } from '../memoryPalace/db';
import { buildYearReviewAchievements, type YearReviewAchievement } from './achievements';
import type { YearReviewBond } from './bond';
import type { YearReviewChat } from './chat';
import { readYearReviewOnce, type YearReviewOnce } from './once';
import { pickBookComparison, type YearReviewBookComparison } from './books';
import { rankYearReviewValue, type YearReviewPercentiles, type YearReviewRankKey } from './percentiles';
import { activeYearReviewPercentiles } from './previewPercentiles';
import { YEAR_REVIEW_YEAR } from './opening';

/** 生活记录页的几项。前四项是当年的数，相册和表情包分不了年，是总数。 */
export type YearReviewLifeKey = 'diaries' | 'bankTransactions' | 'songs' | 'friendFeedPosts' | 'galleryImages' | 'emojis';

/**
 * 约定：数是 0 就写 0；读不出来（表读失败）写 null。文案层据此分别写「还没有」和不出这一项。
 * 排名字段是当时对照出来的百分位，null 表示不出排名句（没用过、排在后一半、或没有分位点表）。
 */
export interface YearReviewNumbers {
    year: number;
    /** 这份数字算到的时刻 */
    computedAt: number;
    /** 初遇：全部时间里用户最早一次发言 */
    firstDay: { at: number; daysAgo: number } | null;
    total: {
        /** 当年条数（用户 + 角色） */
        messages: number;
        /** 当年字数（用户 + 角色） */
        chars: number;
        userMessages: number;
        /** 当年用户发过言的天数 */
        chatDays: number;
        book: YearReviewBookComparison | null;
        /** 全部时间的总条数 */
        allTimeMessages: number | null;
        allTimeRank: number | null;
    };
    /** 当年条数前三名；id 是角色或群的编号，已删除的合并行为 null，名字是当时的快照 */
    topChars: { id: string | null; kind: 'character' | 'group'; name: string; messages: number; chatDays: number | null }[];
    hours: {
        /** 当年用户发言在 0–23 点的分布 */
        distribution: number[];
        peakHour: number | null;
        /** 凌晨 0 到 5 点之间最晚的一次 */
        latestNight: { at: number; name: string; kind: 'character' | 'group'; id: string } | null;
        busiestDay: { date: string; messages: number } | null;
        longestStreak: number;
    };
    meet: {
        /** 当年见面场次 */
        encounters: number;
        /** 当年通话次数和总秒数 */
        calls: number;
        callSeconds: number;
        /** 按全部时间的见面消息条数排 */
        encounterRank: number | null;
        /** 按全部时间的通话次数排 */
        callRank: number | null;
    };
    memory: {
        /** 当年新增的记忆宫殿条数 */
        newThisYear: number | null;
        /** 按全部时间的记忆条数排 */
        rank: number | null;
        /** 全部时间里放得最多的房间 */
        topRoom: { room: MemoryRoom; name: string; count: number } | null;
    };
    life: {
        /** 只有大于 0 的项，顺序固定 */
        items: { key: YearReviewLifeKey; count: number; allTime: boolean }[];
        /** 名次最靠前的一项，按全部时间的数排 */
        topRank: { key: YearReviewLifeKey; percent: number } | null;
    };
    /** 一年里每天一位：0 没说过话，1 到 3 是说过话的日子按条数分成的三档。一天都没有时为空串；以前存的报告里没有 */
    lights?: string;
    /** 当年够着档位的成就，见 achievements.ts；以前存的报告里没有 */
    achievements?: YearReviewAchievement[];
    /** 大家的这一年；没有分位点表时为 null，整页不出 */
    everyone: { cutoff: string; apps: { name: string; share: number }[]; peakHours: number[] } | null;
    /** 选了点评角色、今年又聊过才有 */
    withChar?: YearReviewWithChar;
    /** 和点评角色的记忆，见 bond.ts；没选点评角色、读失败和以前存的报告里没有 */
    bond?: YearReviewBond;
    /** 从和点评角色的聊天里翻出来的，见 chat.ts；没有的情形同 bond */
    chat?: YearReviewChat;
    /** 今年只做过一次的事，见 once.ts；读失败和以前存的报告里没有 */
    once?: YearReviewOnce[];
}

/** 只算和点评角色的部分：和 TA 的三页用。 */
export interface YearReviewWithChar {
    /** 生成时的角色名 */
    name: string;
    messages: number;
    userChars: number;
    charChars: number;
    chatDays: number;
    /** 第一条私聊；没有私聊过为 null */
    first: { at: number; daysAgo: number } | null;
    /** 12 个月各月条数 */
    months: number[];
    streak: { days: number; from: string; to: string } | null;
}

/** 说过话的日子按条数从少到多排，前三分之一算 1，中间算 2，最多的算 3。 */
function dayLights(days: number[]): string {
    const spoken = days.filter(n => n > 0).sort((a, b) => a - b);
    if (!spoken.length) return '';
    const [low, high] = [spoken[Math.floor(spoken.length / 3)], spoken[Math.floor(spoken.length * 2 / 3)]];
    return days.map(n => (!n ? 0 : n >= high ? 3 : n >= low ? 2 : 1)).join('');
}

type Named = { id: string; name: string };

/** 组快照要的全部原料，都是已经读好的数。 */
export interface YearReviewSources {
    year: number;
    now: number;
    stats: UsageStats;
    /** 几张功能表读失败时为 null */
    features: FeatureCounts | null;
    counts: YearReviewCounts;
    /** 各房间的记忆条数；读失败时为 null */
    roomCounts: Partial<Record<MemoryRoom, number>> | null;
    characters: Named[];
    groups: Named[];
    /** 记忆宫殿「用户房间」显示成「某某的房间」要用 */
    userName: string;
    percentiles: YearReviewPercentiles | null;
    /** 选书用的随机源 */
    random?: () => number;
}

const LIFE_RANK_KEYS: Partial<Record<YearReviewLifeKey, YearReviewRankKey>> = {
    diaries: 'diaries', bankTransactions: 'bankTransactions', songs: 'songs', galleryImages: 'galleryImages', emojis: 'emojis',
};

const daysBetween = (at: number, now: number) =>
    Math.max(0, getCalendarDayDifference(getLocalDateKey(new Date(at)), getLocalDateKey(new Date(now))) ?? 0);

/** 把和这个角色的部分补进快照；今年没聊过就不补，报告里也就没有和 TA 的那几页。 */
export function addCharacterNumbers(numbers: YearReviewNumbers, stats: UsageStats, char: Named): YearReviewNumbers {
    const { messages, userChars, assistantChars, chatDays, months, streak, firstPrivateAt } = summarizeCharacterYear(stats, char.id, numbers.year);
    if (!messages) return numbers;
    return {
        ...numbers,
        withChar: {
            name: char.name, messages, userChars, charChars: assistantChars, chatDays, months, streak,
            first: firstPrivateAt === null ? null : { at: firstPrivateAt, daysAgo: daysBetween(firstPrivateAt, numbers.computedAt) },
        },
    };
}

/** 纯函数：原料 → 快照。 */
export function buildYearReviewNumbers(src: YearReviewSources): YearReviewNumbers {
    const { year, now, stats, features, counts, percentiles } = src;
    const rank = (key: YearReviewRankKey, value: number | null) => rankYearReviewValue(percentiles, key, value);
    const thisYear = summarizeUsage(stats, year);
    const allTime = summarizeUsage(stats, 'all');

    const names = { character: new Map(src.characters.map(c => [c.id, c.name])), group: new Map(src.groups.map(g => [g.id, g.name])) };
    const nameOf = (kind: 'character' | 'group', id: string) =>
        names[kind].get(id) ?? (kind === 'group' ? DELETED_GROUP_LABEL : DELETED_CHARACTER_LABEL);

    const firstAt = allTime.firstUserMessageAt;
    const firstDay = firstAt === null ? null : { at: firstAt, daysAgo: daysBetween(firstAt, now) };

    const chars = thisYear.userChars + thisYear.assistantChars;
    const allTimeMessages = counts.totalMessages ?? allTime.messages;

    const topChars = buildUsageRanking(thisYear.objects, src.characters, src.groups).slice(0, 3).map(row => {
        const id = row.deleted ? null : row.key.slice(row.kind.length + 1);
        // 已删除的那行是好几个对象合起来的，各自的天数会重叠，不给天数
        const chatDays = id === null ? null : thisYear.objects.find(o => o.kind === row.kind && o.id === id)?.chatDays ?? null;
        return { id, kind: row.kind, name: row.name, messages: row.messages, chatDays };
    });

    const peak = Math.max(...thisYear.hours);
    const night = thisYear.latestNight;

    const sumObjects = (field: 'encounters' | 'calls' | 'callSeconds') => thisYear.objects.reduce((sum, o) => sum + o[field], 0);

    let topRoom: YearReviewNumbers['memory']['topRoom'] = null;
    for (const [room, count] of Object.entries(src.roomCounts ?? {}) as [MemoryRoom, number][]) {
        if (count > 0 && (!topRoom || count > topRoom.count)) topRoom = { room, name: getRoomLabel(room, src.userName || undefined), count };
    }

    const inYear = (count: { byYear: Record<number, number> | null } | undefined) => count?.byYear?.[year] ?? 0;
    const lifeCandidates: { key: YearReviewLifeKey; count: number | null; allTime: boolean }[] = [
        { key: 'diaries', count: features ? inYear(features.diaries) : null, allTime: false },
        { key: 'bankTransactions', count: features ? inYear(features.bankTransactions) : null, allTime: false },
        { key: 'songs', count: features ? inYear(features.songs) : null, allTime: false },
        { key: 'friendFeedPosts', count: features ? inYear(features.friendFeedPosts) : null, allTime: false },
        { key: 'galleryImages', count: counts.galleryImages, allTime: true },
        { key: 'emojis', count: counts.emojis, allTime: true },
    ];
    const lifeItems = lifeCandidates.filter((item): item is YearReviewNumbers['life']['items'][number] => !!item.count && item.count > 0);
    let topRank: YearReviewNumbers['life']['topRank'] = null;
    for (const item of lifeItems) {
        const rankKey = LIFE_RANK_KEYS[item.key];
        const percent = rankKey ? rank(rankKey, counts[rankKey as keyof YearReviewCounts]) : null;
        if (percent !== null && (!topRank || percent > topRank.percent)) topRank = { key: item.key, percent };
    }

    const features_ = percentiles?.features;
    return {
        year,
        computedAt: now,
        firstDay,
        total: {
            messages: thisYear.messages,
            chars,
            userMessages: thisYear.userMessages,
            chatDays: thisYear.chatDays,
            book: pickBookComparison(chars, src.random),
            allTimeMessages,
            allTimeRank: rank('totalMessages', counts.totalMessages),
        },
        topChars,
        hours: {
            distribution: thisYear.hours,
            peakHour: peak > 0 ? thisYear.hours.indexOf(peak) : null,
            latestNight: night ? { at: night.timestamp, name: nameOf(night.kind, night.id), kind: night.kind, id: night.id } : null,
            busiestDay: thisYear.busiestDay,
            longestStreak: thisYear.longestStreak,
        },
        meet: {
            encounters: sumObjects('encounters'),
            calls: sumObjects('calls'),
            callSeconds: sumObjects('callSeconds'),
            encounterRank: rank('dateMessages', counts.dateMessages),
            callRank: rank('calls', counts.calls),
        },
        memory: {
            newThisYear: features ? inYear(features.palaceMemories) : null,
            rank: rank('palaceMemories', counts.palaceMemories),
            topRoom,
        },
        life: { items: lifeItems, topRank },
        lights: dayLights(summarizeDays(stats, year)),
        achievements: buildYearReviewAchievements(thisYear, {
            memories: features ? inYear(features.palaceMemories) : null, diaries: features ? inYear(features.diaries) : null,
        }, percentiles),
        everyone: features_ && percentiles ? { cutoff: percentiles.cutoff, apps: features_.apps, peakHours: features_.peakHours } : null,
    };
}

/**
 * 从本机读出全部原料再组快照。stats 不传就核对刷新一次本机统计（缓存新鲜时很快）。
 * 角色和群聊列表由调用方给（界面手里本来就有）；排名用的角色数取这份列表的长度。
 */
export async function collectYearReviewNumbers(input: {
    characters: Pick<CharacterProfile, 'id' | 'name' | 'specialMomentRecords'>[];
    groups: Pick<GroupProfile, 'id' | 'name'>[];
    userName: string;
    now?: number;
    stats?: UsageStats;
    onProgress?: (progress: { read: number; total: number }) => void;
    random?: () => number;
}): Promise<YearReviewNumbers> {
    const stats = input.stats ?? (await refreshUsageStats({ onProgress: input.onProgress })).stats;
    const rooms = Object.keys(ROOM_LABELS) as MemoryRoom[];
    const [features, counts, roomCounts, once] = await Promise.all([
        readFeatureCounts().catch(() => null),
        countYearReviewRows(input.characters),
        Promise.all(rooms.map(room => MemoryNodeDB.countByRoom(room)))
            .then(list => Object.fromEntries(rooms.map((room, i) => [room, list[i]])) as Record<MemoryRoom, number>)
            .catch(() => null),
        readYearReviewOnce(input.characters, YEAR_REVIEW_YEAR).catch(error => {
            console.warn('[YearReview] 只有过一次的事没能读出来，这份报告不带那一页', error);
            return undefined;
        }),
    ]);
    const numbers = buildYearReviewNumbers({
        year: YEAR_REVIEW_YEAR,
        now: input.now ?? Date.now(),
        stats, features, counts, roomCounts,
        characters: input.characters, groups: input.groups, userName: input.userName,
        percentiles: activeYearReviewPercentiles(),
        random: input.random,
    });
    return { ...numbers, once };
}

/** 选点评角色用：按当年和这个角色的消息条数从多到少排，没聊过的排在后面、保持原顺序。 */
export function sortCharactersByYearMessages<T extends { id: string }>(stats: UsageStats, characters: T[], year = YEAR_REVIEW_YEAR): T[] {
    const messages = new Map(summarizeUsage(stats, year).objects.filter(o => o.kind === 'character').map(o => [o.id, o.messages]));
    return [...characters].sort((a, b) => (messages.get(b.id) ?? 0) - (messages.get(a.id) ?? 0));
}
