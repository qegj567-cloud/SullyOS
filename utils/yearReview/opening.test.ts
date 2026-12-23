import { beforeEach, describe, expect, it } from 'vitest';
import {
    isYearReviewIntroPeriod, isYearReviewOpen, markYearReviewIntroSeen, shouldShowYearReviewIntro, YEAR_REVIEW_GUIDE_SEEN_KEY, YEAR_REVIEW_INTRO_SEEN_KEY,
} from './opening';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';

const local = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) => new Date(y, m - 1, d, h, min, s, ms);

describe('开放时间', () => {
    it('本机时间 12-28 0 点整开放，前一毫秒不开', () => {
        expect(isYearReviewOpen(local(2026, 12, 27, 23, 59, 59, 999))).toBe(false);
        expect(isYearReviewOpen(local(2026, 12, 28))).toBe(true);
        expect(isYearReviewOpen(local(2027, 6, 1))).toBe(true);
    });

    it('开场期到 2027-01-31 当天结束', () => {
        expect(isYearReviewIntroPeriod(local(2026, 12, 27, 23))).toBe(false);
        expect(isYearReviewIntroPeriod(local(2026, 12, 28))).toBe(true);
        expect(isYearReviewIntroPeriod(local(2027, 1, 31, 23, 59, 59, 999))).toBe(true);
        expect(isYearReviewIntroPeriod(local(2027, 2, 1))).toBe(false);
    });
});

describe('开场页只出一次', () => {
    beforeEach(() => localStorage.removeItem(YEAR_REVIEW_INTRO_SEEN_KEY));

    it('标记过就不再出', () => {
        const now = local(2026, 12, 29);
        expect(shouldShowYearReviewIntro(now)).toBe(true);
        markYearReviewIntroSeen();
        expect(shouldShowYearReviewIntro(now)).toBe(false);
    });

    it('开场期外不出', () => {
        expect(shouldShowYearReviewIntro(local(2026, 12, 1))).toBe(false);
        expect(shouldShowYearReviewIntro(local(2027, 2, 2))).toBe(false);
    });

    it('标记按用户空间隔离，属于设备状态、不进备份', () => {
        for (const key of [YEAR_REVIEW_INTRO_SEEN_KEY, YEAR_REVIEW_GUIDE_SEEN_KEY]) {
            expect(isSharedSpaceKey(key)).toBe(false);
            expect(privateLocalExcluded(key)).toBe(true);
        }
    });
});
