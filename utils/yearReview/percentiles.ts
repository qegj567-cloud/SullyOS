/**
 * 全体对比：本机的数拿去对照打进构建的分位点表，得到「超过了百分之多少」。
 * 表由截止日取数脚本生成（percentilesData.ts），本机的数不出设备。设计见 docs/year-review.md「全体对比」。
 */

export type YearReviewRankKey = 'totalMessages' | 'groupMessages' | 'dateMessages' | 'calls' | 'palaceMemories' | 'diaries' | 'galleryImages' | 'emojis' | 'bankTransactions' | 'songs' | 'characters';

export interface YearReviewDistribution { edges: number[]; cumulative: number[] }
// cumulative[i] = 落在第 i 档及以下的设备占比，百分数 0–100。档的顺序：第 0 档是「0」，随后每个 edges 上界一档，最后一档不封口；所以长度 = edges.length + 2，末项恒为 100。

export interface YearReviewPercentiles {
    cutoff: string; // 'YYYY-MM-DD'，全体数据截止日
    counts: Partial<Record<YearReviewRankKey, YearReviewDistribution>>;
    features: { apps: { name: string; share: number }[]; peakHours: number[] } | null; // apps 按 share（打开过的设备占比，百分数）从高到低；peakHours 是北京时间 0–23 点各小时的占比
}

// 档内插值用 ln(1 + x)：第 1 档的下界是 0，直接取对数没有定义。
const scale = (x: number) => Math.log1p(x);

/**
 * 本机数值超过了全体的百分之多少。值为 0、没有分布、或排在后一半时返回 null（不出排名句），最高 99。
 * 档内按对数插值；最后一档不封口，按上一档在对数刻度上的宽度外推一档作为上界，超出就当在顶上。
 */
export function rankAgainst(value: number | null | undefined, distribution: YearReviewDistribution | null | undefined): number | null {
    if (!value || value <= 0 || !distribution) return null;
    const { edges, cumulative } = distribution;
    if (!edges.length || cumulative.length !== edges.length + 2) return null;
    // 第 k 档（k ≥ 1）是 (lower, upper]，lower 是上一条边界（第 1 档为 0）
    let bin = edges.findIndex(edge => value <= edge) + 1;
    let lower: number;
    let upper: number;
    if (bin === 0) {
        bin = edges.length + 1;
        lower = edges[edges.length - 1];
        const previous = edges.length > 1 ? edges[edges.length - 2] : 0;
        upper = Math.expm1(2 * scale(lower) - scale(previous));
    } else {
        lower = bin === 1 ? 0 : edges[bin - 2];
        upper = edges[bin - 1];
    }
    const span = scale(upper) - scale(lower);
    const fraction = span > 0 ? Math.min(1, (scale(value) - scale(lower)) / span) : 1;
    const percent = Math.round(cumulative[bin - 1] + fraction * (cumulative[bin] - cumulative[bin - 1]));
    if (percent < 50) return null;
    return Math.min(99, percent);
}

/** 按键名查表；表还没生成时一律 null。 */
export function rankYearReviewValue(
    table: YearReviewPercentiles | null,
    key: YearReviewRankKey,
    value: number | null | undefined,
): number | null {
    return rankAgainst(value, table?.counts[key]);
}

/**
 * 开场页「截至某日的数据」那句里的日期。cutoff 是不含的终点（2026-12-26 表示数据到 12-25 为止），
 * 所以显示前一天：「2026 年 12 月 25 日」。
 */
export function yearReviewCutoffText(cutoff: string): string {
    const [year, month, day] = cutoff.split('-').map(Number);
    const last = new Date(year, month - 1, day - 1);
    return `${last.getFullYear()} 年 ${last.getMonth() + 1} 月 ${last.getDate()} 日`;
}
