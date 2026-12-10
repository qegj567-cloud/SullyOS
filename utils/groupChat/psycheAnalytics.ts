/**
 * 群聊心象的效果埋点（docs/analytics.md「canary 功能的效果埋点」）。
 * 每轮群聊都会经过这里，逐条报会攒出聊天时间线，所以照「本次会话聊了多少」只在内存里计数，
 * 页面切到后台时报一次档位，档位没变不重报；本次会话没有一位心象成员轮到发言就不产生事件。
 * 属性全是这里写死的字面量：成员、群、心象内容、报错原文一律不进上报。
 */
import { bucketSessionMessages, trackEvent } from '../analytics';
import { classifyApiTestError, type ApiTestFailureCategory } from '../apiSlotAnalytics';
import { decisionShareBucket } from '../decisionAnalytics';

export type GroupPsycheTurn =
    /** 有正文，也带回了心象 */
    | 'withPsyche'
    /** 有正文，模型没给心象 */
    | 'withoutPsyche'
    /** 只有心象、正文为空：按规矩整条丢掉（心象不能顶替正文） */
    | 'psycheOnly'
    /** 请求失败 */
    | 'failed';

let mode: '导演' | '轮询' | '都有' | null = null;
let turns = 0;
let withPsyche = 0;
let spoke = 0;
let psycheOnly = 0;
let failed = 0;
let lastFailure: ApiTestFailureCategory | '无' = '无';
let lastReport: string | null = null;
let reporterInstalled = false;

/** 从请求异常里取 HTTP 状态码，只拿来选写死的失败类别。 */
export function groupPsycheFailureReason(error: unknown): ApiTestFailureCategory {
    const status = Number((error as any)?.httpStatus) || Number(String((error as any)?.message ?? '').match(/API Error (\d{3})/)?.[1]) || undefined;
    const timedOut = /timeout/i.test(String((error as any)?.message ?? ''));
    return classifyApiTestError(status, timedOut);
}

function report(): void {
    if (!turns || !mode) return;
    const props = {
        模式: mode,
        发言人次: bucketSessionMessages(turns),
        带心象占比: decisionShareBucket(withPsyche, spoke),
        只有心象占比: decisionShareBucket(psycheOnly, turns),
        失败占比: decisionShareBucket(failed, turns),
        最近失败原因: lastFailure,
    };
    const signature = JSON.stringify(props);
    if (signature === lastReport) return;
    lastReport = signature;
    trackEvent('本次会话群聊心象', props);
}

function installReporter(): void {
    if (reporterInstalled || typeof document === 'undefined') return;
    reporterInstalled = true;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') report();
    });
}

/** 记一位开着心象的成员这一轮的结局。成员没发言（轮询 [[SKIP]]、导演模式没安排）不记。只加内存计数。 */
export function noteGroupPsycheTurn(replyMode: 'director' | 'roundRobin', outcome: GroupPsycheTurn, error?: unknown): void {
    const label = replyMode === 'director' ? '导演' : '轮询';
    mode = mode && mode !== label ? '都有' : label;
    turns += 1;
    if (outcome === 'withPsyche' || outcome === 'withoutPsyche') spoke += 1;
    if (outcome === 'withPsyche') withPsyche += 1;
    if (outcome === 'psycheOnly') psycheOnly += 1;
    if (outcome === 'failed') {
        failed += 1;
        lastFailure = groupPsycheFailureReason(error);
    }
    installReporter();
}

/** 群设置里亲手拨「心象」开关时报一条：快照只看得到此刻开没开，看不出开过又关。 */
export function trackGroupPsycheToggle(enabled: boolean): void {
    trackEvent('切换群聊心象', { 状态: enabled ? '开' : '关' });
}

/** 测试用：立刻按当前计数报一次（等同页面切到后台）。 */
export function flushGroupPsycheReportForTest(): void {
    report();
}

/** 测试用：清空内存计数。 */
export function resetGroupPsycheAnalyticsForTest(): void {
    mode = null;
    turns = withPsyche = spoke = psycheOnly = failed = 0;
    lastFailure = '无';
    lastReport = null;
}
