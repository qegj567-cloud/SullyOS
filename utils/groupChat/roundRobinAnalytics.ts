/**
 * 轮询模式整轮编排的效果埋点（docs/analytics.md「canary 功能的效果埋点」）。
 * 每轮群聊都会经过，逐条报会攒出聊天时间线，所以照「本次会话群聊心象」只在内存里计数，
 * 页面切到后台时报一次档位，档位没变不重报；本次会话没跑过轮询模式就不产生事件。
 * 属性全是这里写死的字面量：成员、群、草稿、编排内容、报错原文一律不进上报。
 */
import { bucketSessionMessages, trackEvent } from '../analytics';
import type { ApiTestFailureCategory } from '../apiSlotAnalytics';
import { decisionShareBucket } from '../decisionAnalytics';
import { isOutputLimitError } from '../outputLimit';
import { groupPsycheFailureReason } from './psycheAnalytics';

export type RoundOrchestration = '成功' | '失败' | '未运行';

export interface RoundRobinRoundOutcome {
    stopped: boolean;
    /** 最终时间线有没有发出东西。 */
    posted: boolean;
    /** 有成员写了 [[WAIT]]。 */
    waited: boolean;
    drafts: number;
    draftFailures: number;
    orchestration: RoundOrchestration;
    callbacks: number;
    /** 点名后真的改动了时间线的次数。 */
    callbacksChanged: number;
    /** 编排写了群友的话。 */
    npcSpoke: boolean;
    lastError?: unknown;
}

type FailureReason = ApiTestFailureCategory | '输出上限' | '无';

let rounds = 0, stopped = 0, silent = 0, waited = 0, orchestrationFallback = 0, withCallbacks = 0, npcRounds = 0;
let drafts = 0, draftFailures = 0, callbacks = 0, callbacksChanged = 0;
let lastFailure: FailureReason = '无';
let lastReport: string | null = null;
let reporterInstalled = false;

function report(): void {
    if (!rounds) return;
    const props = {
        轮数: bucketSessionMessages(rounds),
        停止占比: decisionShareBucket(stopped, rounds),
        全员沉默占比: decisionShareBucket(silent, rounds),
        有人等待占比: decisionShareBucket(waited, rounds),
        编排退回占比: decisionShareBucket(orchestrationFallback, rounds),
        有点名占比: decisionShareBucket(withCallbacks, rounds),
        点名后改动占比: decisionShareBucket(callbacksChanged, callbacks),
        群友发言占比: decisionShareBucket(npcRounds, rounds),
        草稿失败占比: decisionShareBucket(draftFailures, drafts),
        最近失败原因: lastFailure,
    };
    const signature = JSON.stringify(props);
    if (signature === lastReport) return;
    lastReport = signature;
    trackEvent('本次会话轮询群聊', props);
}

function installReporter(): void {
    if (reporterInstalled || typeof document === 'undefined') return;
    reporterInstalled = true;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') report();
    });
}

/** 记一轮轮询群聊的结局。只加内存计数。 */
export function noteRoundRobinRound(outcome: RoundRobinRoundOutcome): void {
    rounds += 1;
    if (outcome.stopped) stopped += 1;
    else if (!outcome.posted) silent += 1;
    if (outcome.waited) waited += 1;
    if (outcome.orchestration === '失败') orchestrationFallback += 1;
    if (outcome.callbacks > 0) withCallbacks += 1;
    if (outcome.npcSpoke) npcRounds += 1;
    drafts += outcome.drafts;
    draftFailures += outcome.draftFailures;
    callbacks += outcome.callbacks;
    callbacksChanged += outcome.callbacksChanged;
    if (outcome.lastError !== undefined) lastFailure = isOutputLimitError(outcome.lastError) ? '输出上限' : groupPsycheFailureReason(outcome.lastError);
    installReporter();
}

/** 测试用：立刻按当前计数报一次（等同页面切到后台）。 */
export function flushRoundRobinReportForTest(): void {
    report();
}

/** 测试用：清空内存计数。 */
export function resetRoundRobinAnalyticsForTest(): void {
    rounds = stopped = silent = waited = orchestrationFallback = withCallbacks = npcRounds = 0;
    drafts = draftFailures = callbacks = callbacksChanged = 0;
    lastFailure = '无';
    lastReport = null;
}
