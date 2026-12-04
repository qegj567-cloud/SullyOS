/**
 * 决策模型接入点的效果埋点（docs/analytics.md「canary 功能的效果埋点」）。
 * 属性全是这里写死的字面量：题目、答案、题数、Key、地址、模型名、报错原文一律不进上报。
 */
import { trackEvent } from './analytics';
import { classifyApiTestError, type ApiTestFailureCategory } from './apiSlotAnalytics';
import type { DecisionApiError } from './decisionApi';

export type DecisionFailureReason = ApiTestFailureCategory | '内容被拦';

/** 没传错误 = 请求成功但一道题都没拿到答案。 */
export function decisionFailureReason(error?: DecisionApiError): DecisionFailureReason {
    if (!error) return '返回内容为空';
    if (error.contentBlocked) return '内容被拦';
    // 2xx 却走到报错，只可能是响应里没有答案表。
    const succeeded = error.status !== undefined && error.status >= 200 && error.status < 300;
    return classifyApiTestError(error.status, error.timedOut, succeeded);
}

export function decisionElapsedBucket(ms: number): '不到0.5秒' | '0.5到1秒' | '1到3秒' | '3秒以上' {
    if (ms < 500) return '不到0.5秒';
    if (ms < 1000) return '0.5到1秒';
    if (ms < 3000) return '1到3秒';
    return '3秒以上';
}

export type FillBlankReviewOutcome =
    | { result: '没配' }
    | { result: '有改判' | '无改判'; elapsedMs: number; someUnanswered: boolean }
    | { result: '失败'; elapsedMs: number; error?: DecisionApiError };

/** 自习室交卷时有待复核的填空题才报，一次交卷最多一条。演示模式不发请求，也不报。 */
export function trackFillBlankReview(outcome: FillBlankReviewOutcome): void {
    if (outcome.result === '没配') {
        trackEvent('决策模型复核填空题', { 结果: '没配' });
    } else if (outcome.result === '失败') {
        trackEvent('决策模型复核填空题', {
            结果: '失败', 原因: decisionFailureReason(outcome.error), 用时: decisionElapsedBucket(outcome.elapsedMs),
        });
    } else {
        trackEvent('决策模型复核填空题', {
            结果: outcome.result === '有改判' ? '有改判' : '无改判',
            用时: decisionElapsedBucket(outcome.elapsedMs),
            有题没答: outcome.someUnanswered ? '是' : '否',
        });
    }
}
