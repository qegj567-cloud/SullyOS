import { beforeEach, describe, expect, it, vi } from 'vitest';

let previewForced = false;
vi.mock('../devDebug', () => ({ isYearReviewPreviewForced: () => previewForced }));

let officialTable: unknown = null;
vi.mock('./percentilesData', () => ({ get YEAR_REVIEW_PERCENTILES_DATA() { return officialTable; } }));

const { YEAR_REVIEW_PREVIEW_PERCENTILES, activeYearReviewPercentiles } = await import('./previewPercentiles');
const { isYearReviewIntroPeriod, isYearReviewOpen, markYearReviewIntroSeen, resetYearReviewIntroSeen, shouldShowYearReviewIntro } = await import('./opening');
const { rankYearReviewValue } = await import('./percentiles');

const before = new Date(2026, 11, 1);

describe('提前看年度报告', () => {
    beforeEach(() => { previewForced = false; officialTable = null; resetYearReviewIntroSeen(); });

    it('开关关着时照常按日期，没有正式表就没有分位点表', () => {
        expect(isYearReviewOpen(before)).toBe(false);
        expect(shouldShowYearReviewIntro(before)).toBe(false);
        expect(activeYearReviewPercentiles()).toBeNull();
    });

    it('开关打开后按已开放处理，开场期外也出开场页，并用占位表', () => {
        previewForced = true;
        expect(isYearReviewOpen(before)).toBe(true);
        expect(isYearReviewIntroPeriod(new Date(2027, 5, 1))).toBe(true);
        expect(shouldShowYearReviewIntro(before)).toBe(true);
        expect(activeYearReviewPercentiles()).toBe(YEAR_REVIEW_PREVIEW_PERCENTILES);
    });

    it('有正式表时一律用正式表，开关打开也不用占位表', () => {
        previewForced = true;
        officialTable = { cutoff: '2026-12-26', counts: {}, features: null };
        expect(activeYearReviewPercentiles()).toBe(officialTable);
    });

    it('重置开场页后会再出一次', () => {
        previewForced = true;
        markYearReviewIntroSeen();
        expect(shouldShowYearReviewIntro(before)).toBe(false);
        resetYearReviewIntroSeen();
        expect(shouldShowYearReviewIntro(before)).toBe(true);
    });
});

describe('占位分位点表', () => {
    it('每个分布的格式都对得上 percentiles.ts 的约定', () => {
        for (const [key, d] of Object.entries(YEAR_REVIEW_PREVIEW_PERCENTILES.counts)) {
            expect(d!.cumulative.length, key).toBe(d!.edges.length + 2);
            expect(d!.cumulative.at(-1), key).toBe(100);
            expect([...d!.cumulative].sort((a, b) => a - b), key).toEqual(d!.cumulative);
        }
        expect(YEAR_REVIEW_PREVIEW_PERCENTILES.features!.peakHours).toHaveLength(24);
        expect(rankYearReviewValue(YEAR_REVIEW_PREVIEW_PERCENTILES, 'totalMessages', 30000)).not.toBeNull();
    });

    it('一眼能认出是示例', () => {
        for (const app of YEAR_REVIEW_PREVIEW_PERCENTILES.features!.apps) expect(app.name).toContain('示例');
    });
});
