import { describe, expect, it } from 'vitest';
import type { UsageSummary } from '../usageStats';
import { buildYearReviewAchievements, YEAR_REVIEW_ACHIEVEMENT_LEVELS, YEAR_REVIEW_ACHIEVEMENTS } from './achievements';
import type { YearReviewPercentiles } from './percentiles';

const usage = (extra: Partial<Record<'messages' | 'userChars' | 'assistantChars' | 'chatDays' | 'date' | 'group' | 'calls', number>> = {}) => ({
    messages: 0, userChars: 0, assistantChars: 0, chatDays: 0, ...extra,
    categories: { date: extra.date ?? 0, group: extra.group ?? 0 },
    objects: [{ calls: extra.calls ?? 0 }],
}) as unknown as UsageSummary;
const percentiles: YearReviewPercentiles = {
    cutoff: '2026-12-26', features: null,
    counts: { totalMessages: { edges: [1000, 20000], cumulative: [10, 45, 80, 100] }, calls: { edges: [1, 5], cumulative: [70, 80, 95, 100] } },
};

describe('年度成就', () => {
    it('每类只留最高的一档，刚好够着也算，差一点不算', () => {
        const got = buildYearReviewAchievements(usage({ messages: 10000, chatDays: 29, date: 99 }), { memories: null, diaries: 1 }, null);
        expect(got).toEqual([
            { key: 'messages', count: 10000, tier: 10000, level: 3, percent: null },
            { key: 'chatDays', count: 29, tier: 7, level: 1, percent: null },
            { key: 'diaries', count: 1, tier: 1, level: 1, percent: null },
        ]);
    });
    it('字数是两个人合计，等级高的排前面，同级名次靠前的排前面', () => {
        const got = buildYearReviewAchievements(usage({ messages: 19000, userChars: 300000, assistantChars: 200000, calls: 12, chatDays: 8 }), { memories: 0, diaries: 0 }, percentiles);
        expect(got.map(a => [a.key, a.level])).toEqual([['calls', 3], ['messages', 3], ['chars', 3], ['chatDays', 1]]);
        expect(got[0].percent).toBeGreaterThan(95);
        expect(got[2].percent).toBeNull();
    });
    it('什么都没够着就是空的', () => {
        expect(buildYearReviewAchievements(usage(), { memories: null, diaries: null }, percentiles)).toEqual([]);
    });
    it('每类的档数一样多，从低到高', () => {
        for (const { tiers } of Object.values(YEAR_REVIEW_ACHIEVEMENTS)) {
            expect(tiers).toHaveLength(YEAR_REVIEW_ACHIEVEMENT_LEVELS);
            expect([...tiers].sort((a, b) => a - b)).toEqual(tiers);
        }
    });
});
