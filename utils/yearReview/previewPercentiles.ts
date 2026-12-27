/**
 * 提前预览用的占位分位点表：开发调试面板「提前看年度报告」打开、正式表（percentilesData.ts）还没生成时才用。
 * 数是随手编的，App 名都带「示例」二字，一眼能认出不是真数据。正式表一旦存在就不用它。
 */

import { isYearReviewPreviewForced } from '../devDebug';
import type { YearReviewDistribution, YearReviewPercentiles } from './percentiles';
import { YEAR_REVIEW_PERCENTILES_DATA } from './percentilesData';

const dist = (edges: number[], cumulative: number[]): YearReviewDistribution => ({ edges, cumulative });

export const YEAR_REVIEW_PREVIEW_PERCENTILES: YearReviewPercentiles = {
    cutoff: '2026-12-26',
    counts: {
        totalMessages: dist([100, 1000, 5000, 20000, 50000], [4, 18, 45, 70, 88, 96, 100]),
        groupMessages: dist([50, 500, 3000], [40, 60, 80, 95, 100]),
        dateMessages: dist([20, 200, 1000], [35, 55, 75, 92, 100]),
        calls: dist([2, 10, 50], [50, 68, 84, 95, 100]),
        palaceMemories: dist([20, 100, 500, 2000], [30, 45, 65, 85, 96, 100]),
        diaries: dist([3, 20, 100], [55, 72, 88, 97, 100]),
        galleryImages: dist([5, 30, 200], [45, 62, 82, 95, 100]),
        emojis: dist([10, 50, 300], [30, 50, 75, 93, 100]),
        bankTransactions: dist([10, 50, 300], [60, 75, 90, 98, 100]),
        songs: dist([1, 5, 20], [70, 82, 93, 98, 100]),
        characters: dist([1, 3, 10], [2, 30, 70, 95, 100]),
    },
    features: {
        apps: [
            { name: '示例：聊天', share: 96 },
            { name: '示例：见面', share: 61 },
            { name: '示例：记忆宫殿', share: 48 },
        ],
        // 北京时间 0–23 点各小时的占比，晚上 10 点最高
        peakHours: [5, 3, 2, 1, 1, 1, 1, 2, 3, 3, 4, 4, 5, 5, 4, 4, 4, 5, 5, 6, 7, 8, 9, 8],
    },
};

/** 报告实际用的分位点表：正式表优先；没有正式表、又开着预览时用占位表；都没有为 null。 */
export function activeYearReviewPercentiles(): YearReviewPercentiles | null {
    return YEAR_REVIEW_PERCENTILES_DATA ?? (isYearReviewPreviewForced() ? YEAR_REVIEW_PREVIEW_PERCENTILES : null);
}
