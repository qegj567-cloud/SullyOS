/**
 * 年度报告什么时候露面，设计见 docs/year-review.md「入口和开放时间」。
 * 只看本机时间，不联网判断；把设备日期往后调能提前看到，不为此设防。
 * 开发调试面板的「提前看年度报告」打开时一律按已开放处理（调试面板不可用时这个开关不生效）。
 */

import { isYearReviewPreviewForced } from '../devDebug';

/** 回顾的自然年，按本机时区切。 */
export const YEAR_REVIEW_YEAR = 2026;

/** 开场页「出过 / 进去过」的标记。按用户空间隔离的普通键，属于设备状态，不进备份（见 docs/backup-pipeline.md）。 */
export const YEAR_REVIEW_INTRO_SEEN_KEY = 'year_review_intro_2026_v1';

/** 报告里那份指引「看过」的标记，和开场页标记同样按用户空间各记各的、不进备份。 */
export const YEAR_REVIEW_GUIDE_SEEN_KEY = 'year_review_guide_2026_v1';

const toMs = (now: Date | number) => (typeof now === 'number' ? now : now.getTime());

/** 本机时间 2026-12-28 0 点起开放；过了开场期卡片也一直留着。 */
export function isYearReviewOpen(now: Date | number = Date.now()): boolean {
    return isYearReviewPreviewForced() || toMs(now) >= new Date(YEAR_REVIEW_YEAR, 11, 28).getTime();
}

/** 开场页只在开放日到 2027-01-31（含）之间出。 */
export function isYearReviewIntroPeriod(now: Date | number = Date.now()): boolean {
    return isYearReviewPreviewForced() || (isYearReviewOpen(now) && toMs(now) < new Date(YEAR_REVIEW_YEAR + 1, 1, 1).getTime());
}

/** 第一次翻开报告时为 true。读不了本机存储时不出，免得每次都挡一下。 */
export function shouldShowYearReviewGuide(): boolean {
    try {
        return localStorage.getItem(YEAR_REVIEW_GUIDE_SEEN_KEY) !== '1';
    } catch {
        return false;
    }
}

export function markYearReviewGuideSeen(): void {
    try {
        localStorage.setItem(YEAR_REVIEW_GUIDE_SEEN_KEY, '1');
    } catch { /* 写不进只会下次再出一次指引 */ }
}

function introSeen(): boolean {
    try {
        return localStorage.getItem(YEAR_REVIEW_INTRO_SEEN_KEY) === '1';
    } catch {
        return false;
    }
}

/** 开场期内、这个用户空间还没出过开场页时为 true。 */
export function shouldShowYearReviewIntro(now: Date | number = Date.now()): boolean {
    return isYearReviewIntroPeriod(now) && !introSeen();
}

/** 开场页关掉或者进去看过报告时调用，之后不再出。 */
export function markYearReviewIntroSeen(): void {
    try {
        localStorage.setItem(YEAR_REVIEW_INTRO_SEEN_KEY, '1');
    } catch { /* 写不进只会多出一次开场页 */ }
}

/** 调试面板「重置开场页」：清掉开场页和指引的已看标记，下次再出一次。 */
export function resetYearReviewIntroSeen(): void {
    try {
        localStorage.removeItem(YEAR_REVIEW_INTRO_SEEN_KEY);
        localStorage.removeItem(YEAR_REVIEW_GUIDE_SEEN_KEY);
    } catch { /* 清不掉就还是不出 */ }
}
