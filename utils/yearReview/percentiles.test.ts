import { describe, expect, it } from 'vitest';
import { rankAgainst, rankYearReviewValue, yearReviewCutoffText, type YearReviewDistribution, type YearReviewPercentiles } from './percentiles';
import { YEAR_REVIEW_PERCENTILES_DATA } from './percentilesData';

// 档：0 | (0,10] | (10,100] | (100,1000] | (1000,∞)
const dist: YearReviewDistribution = { edges: [10, 100, 1000], cumulative: [5, 20, 60, 90, 100] };

describe('rankAgainst', () => {
    it('0、空值、没有分布都返回 null', () => {
        expect(rankAgainst(0, dist)).toBeNull();
        expect(rankAgainst(null, dist)).toBeNull();
        expect(rankAgainst(50, null)).toBeNull();
    });

    it('档的上界正好落在本档末的累计百分比', () => {
        expect(rankAgainst(100, dist)).toBe(60);
        expect(rankAgainst(1000, dist)).toBe(90);
    });

    it('档内按对数插值', () => {
        // ln(1+x) 刻度上 (100,1000] 的中点约是 316
        const mid = Math.round(Math.expm1((Math.log1p(100) + Math.log1p(1000)) / 2));
        expect(rankAgainst(mid, dist)).toBe(75);
        expect(rankAgainst(300, dist)).toBeGreaterThan(70);
        expect(rankAgainst(300, dist)).toBeLessThan(76);
    });

    it('低于 50 返回 null', () => {
        expect(rankAgainst(5, dist)).toBeNull();
        expect(rankAgainst(50, dist)).toBeNull(); // 约 52 以下的那段
        expect(rankAgainst(60, dist)).not.toBeNull();
    });

    it('最后一档按上一档的宽度外推一档，封顶 99', () => {
        // 外推的上界约是 10000；1000 到它中点约 3160，对应 95
        expect(rankAgainst(3170, dist)).toBe(95);
        expect(rankAgainst(9000, dist)).toBe(99);
        expect(rankAgainst(10_000_000, dist)).toBe(99);
    });

    it('只有一条边界时也能外推', () => {
        expect(rankAgainst(5, { edges: [1], cumulative: [10, 40, 100] })).toBe(99);
    });

    it('长度对不上的分布不用', () => {
        expect(rankAgainst(50, { edges: [10, 100], cumulative: [5, 100] })).toBeNull();
    });
});

it('按键名查表，没有表时为 null', () => {
    const table: YearReviewPercentiles = { cutoff: '2026-12-26', counts: { totalMessages: dist }, features: null };
    expect(rankYearReviewValue(table, 'totalMessages', 1000)).toBe(90);
    expect(rankYearReviewValue(table, 'calls', 1000)).toBeNull();
    expect(rankYearReviewValue(null, 'totalMessages', 1000)).toBeNull();
});

it('正式表：每项分布长度对得上、只增不减、以 100 收尾，热度按占比排好', () => {
    const table = YEAR_REVIEW_PERCENTILES_DATA!;
    for (const { edges, cumulative } of Object.values(table.counts)) {
        expect(cumulative).toHaveLength(edges.length + 2);
        expect(cumulative).toEqual([...cumulative].sort((a, b) => a - b));
        expect(cumulative[cumulative.length - 1]).toBe(100);
    }
    const shares = table.features!.apps.map(app => app.share);
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
    expect(table.features!.peakHours).toHaveLength(24);
});

describe('yearReviewCutoffText', () => {
    it('截止日是不含的终点，显示前一天', () => {
        expect(yearReviewCutoffText('2026-12-26')).toBe('2026 年 12 月 25 日');
    });

    it('跨月、跨年往前退一天', () => {
        expect(yearReviewCutoffText('2027-01-01')).toBe('2026 年 12 月 31 日');
        expect(yearReviewCutoffText('2026-03-01')).toBe('2026 年 2 月 28 日');
    });
});
