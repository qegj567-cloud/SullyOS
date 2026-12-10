/**
 * 决策模型接入点的效果埋点（docs/analytics.md「canary 功能的效果埋点」）。
 * 属性全是这里写死的字面量：题目、答案、题数、Key、地址、模型名、报错原文一律不进上报。
 */
import { bucketSessionMessages, trackEvent } from './analytics';
import { classifyApiTestError, type ApiTestFailureCategory } from './apiSlotAnalytics';
import type { DecisionApiError } from './decisionApi';
import type { DecisionUse } from '../types';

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

export type MemoryLinkDecisionOutcome =
    | { result: '有新增关联' | '无新增'; elapsedMs: number; someUnanswered: boolean }
    | { result: '失败'; elapsedMs: number; error?: DecisionApiError };

/** 日常记忆整理判深层关联，每次整理最多一条。没配、演示模式、没有候选旧记忆时不发请求，也不报。 */
export function trackMemoryLinkDecision(outcome: MemoryLinkDecisionOutcome): void {
    if (outcome.result === '失败') {
        trackEvent('决策模型判断记忆关联', {
            结果: '失败', 原因: decisionFailureReason(outcome.error), 用时: decisionElapsedBucket(outcome.elapsedMs),
        });
    } else {
        trackEvent('决策模型判断记忆关联', {
            结果: outcome.result === '有新增关联' ? '有新增关联' : '无新增',
            用时: decisionElapsedBucket(outcome.elapsedMs),
            有题没答: outcome.someUnanswered ? '是' : '否',
        });
    }
}

// ===== 聊天前置判断：会话档位 =====
// 每条消息都会问一次，逐条报会攒出聊天时间线，所以照「本次会话聊了多少」只在内存里计数，
// 页面切到后台时报一次档位，档位没变不重报；一次都没问过的会话不产生事件。

let chatAsked = 0;
let chatFailed = 0;
let chatBlocked = 0;
let chatRevised = false;
const chatElapsedMs: number[] = [];
let lastChatReport: string | null = null;
let chatReporterInstalled = false;

export function decisionShareBucket(part: number, total: number): '0' | '不到一成' | '一成到一半' | '过半' | '全部' {
    if (total <= 0 || part <= 0) return '0';
    if (part >= total) return '全部';
    const share = part / total;
    if (share < 0.1) return '不到一成';
    if (share <= 0.5) return '一成到一半';
    return '过半';
}

function reportSmartContextDecisions(): void {
    if (!chatAsked) return;
    const sorted = [...chatElapsedMs].sort((a, b) => a - b);
    const props = {
        次数: bucketSessionMessages(chatAsked),
        失败占比: decisionShareBucket(chatFailed, chatAsked),
        内容被拦占失败: decisionShareBucket(chatBlocked, chatFailed),
        典型用时: decisionElapsedBucket(sorted[Math.floor(sorted.length / 2)]),
        有改判: chatRevised ? '是' : '否',
    };
    const signature = JSON.stringify(props);
    if (signature === lastChatReport) return;
    lastChatReport = signature;
    trackEvent('本次会话决策模型判断语境', props);
}

function installSmartContextReporter(): void {
    if (chatReporterInstalled || typeof document === 'undefined') return;
    chatReporterInstalled = true;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') reportSmartContextDecisions();
    });
}

/** 记一次真的发出去的聊天前置判断请求。只加内存计数，不发任何上报。 */
export function noteSmartContextDecision(outcome: { elapsedMs: number; failed: boolean; error?: DecisionApiError }): void {
    chatAsked += 1;
    chatElapsedMs.push(outcome.elapsedMs);
    if (outcome.failed) {
        chatFailed += 1;
        if (outcome.error?.contentBlocked) chatBlocked += 1;
    }
    installSmartContextReporter();
}

/** 这次会话里有信号被模型改判过（和原规则结论不同）。 */
export function noteSmartContextDecisionRevised(): void {
    chatRevised = true;
}

const DECISION_USE_LABELS: Record<DecisionUse, '自习室填空题' | '聊天智能语境' | '记忆关联'> = {
    study: '自习室填空题',
    smartContext: '聊天智能语境',
    memoryLinks: '记忆关联',
};

/** 用户在决策模型设置里亲手点了某个用途的开关。快照只看得到此刻开没开，看不出开过又关。 */
export function trackDecisionUseToggle(use: DecisionUse, enabled: boolean): void {
    const label = DECISION_USE_LABELS[use];
    if (!label) return;
    trackEvent('切换决策模型用途', { 用途: label, 状态: enabled ? '开' : '关' });
}
