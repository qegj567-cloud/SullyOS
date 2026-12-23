/**
 * 年度成就的档位。每一类只取够得着的最高一档，第几档就是第几级。
 * 档位取整数，按 2026 年 12 月的全体分布定，各档大约占多少人见 docs/year-review.md「成就的档位」。
 */

import type { UsageSummary } from '../usageStats';
import { rankYearReviewValue, type YearReviewPercentiles, type YearReviewRankKey } from './percentiles';

export type YearReviewAchievementKey = 'messages' | 'chars' | 'chatDays' | 'memories' | 'date' | 'calls' | 'group' | 'diaries';

export interface YearReviewAchievement {
    key: YearReviewAchievementKey;
    /** 当年的数 */
    count: number;
    /** 够着的那一档 */
    tier: number;
    /** 从 1 起 */
    level: number;
    /** 超过了百分之多少的人；没有全体分布或排在后一半时为 null */
    percent: number | null;
}

/** 档位从低到高都是 5 个。没有 rank 的，埋点没有收过全体分布。 */
export const YEAR_REVIEW_ACHIEVEMENTS: Record<YearReviewAchievementKey, { name: string; unit: string; tiers: readonly number[]; rank?: YearReviewRankKey }> = {
    messages: { name: '聊天', unit: '条', tiers: [1000, 5000, 10000, 50000, 100000], rank: 'totalMessages' },
    chars: { name: '聊天字数', unit: '字', tiers: [50000, 200000, 500000, 1000000, 5000000] },
    chatDays: { name: '聊天天数', unit: '天', tiers: [7, 30, 100, 200, 300] },
    memories: { name: '记忆', unit: '件', tiers: [100, 500, 1000, 2000, 5000], rank: 'palaceMemories' },
    date: { name: '见面说的话', unit: '条', tiers: [100, 500, 1000, 5000, 10000], rank: 'dateMessages' },
    calls: { name: '通话', unit: '通', tiers: [1, 5, 10, 20, 50], rank: 'calls' },
    group: { name: '群聊', unit: '条', tiers: [100, 500, 1000, 5000, 10000], rank: 'groupMessages' },
    diaries: { name: '日记', unit: '篇', tiers: [1, 5, 10, 20, 50], rank: 'diaries' },
};
export const YEAR_REVIEW_ACHIEVEMENT_LEVELS = 5;

/**
 * 拿到的成就，等级高的、名次靠前的排前面。
 * 名次用当年的数去比全体「从第一天算起」的分布（埋点只收累计数），只会少算、不会多算。
 */
export function buildYearReviewAchievements(
    year: UsageSummary,
    features: { memories: number | null; diaries: number | null },
    percentiles: YearReviewPercentiles | null,
): YearReviewAchievement[] {
    const counts: Record<YearReviewAchievementKey, number> = {
        messages: year.messages,
        chars: year.userChars + year.assistantChars,
        chatDays: year.chatDays,
        memories: features.memories ?? 0,
        date: year.categories.date,
        calls: year.objects.reduce((sum, o) => sum + o.calls, 0),
        group: year.categories.group,
        diaries: features.diaries ?? 0,
    };
    return (Object.keys(YEAR_REVIEW_ACHIEVEMENTS) as YearReviewAchievementKey[]).flatMap(key => {
        const { tiers, rank } = YEAR_REVIEW_ACHIEVEMENTS[key];
        const level = tiers.filter(tier => counts[key] >= tier).length;
        return level ? [{ key, count: counts[key], tier: tiers[level - 1], level, percent: rank ? rankYearReviewValue(percentiles, rank, counts[key]) : null }] : [];
    }).sort((a, b) => b.level - a.level || (b.percent ?? 0) - (a.percent ?? 0));
}
