/**
 * 群聊译文与语音条的效果埋点（docs/analytics.md「canary 功能的效果埋点」），做法照群聊心象（psycheAnalytics.ts）：
 * 每轮都会经过，逐条报会攒出聊天时间线，所以只在内存里计数，页面切到后台时报一次档位，档位没变不重报；
 * 本次会话没有一位开着这项的成员发过言就不产生事件。属性全是写死的字面量：成员、群、正文、报错原文一律不进上报。
 */
import { bucketSessionMessages, trackEvent } from '../analytics';
import { classifyApiTestError, type ApiTestFailureCategory } from '../apiSlotAnalytics';
import { decisionShareBucket } from '../decisionAnalytics';

type ModeLabel = '导演' | '轮询' | '都有';
// 模式未记到时报「无发言」（只有手点合成）。
interface TurnCounter { mode: ModeLabel | null; turns: number; hits: number; lastReport: string | null }

const newCounter = (): TurnCounter => ({ mode: null, turns: 0, hits: 0, lastReport: null });
let translation = newCounter();
let voice = newCounter();
let syntheses = 0;
let synthesisFailures = 0;
let lastSynthesisFailure: ApiTestFailureCategory | '无' = '无';
let reporterInstalled = false;

/** 从 TTS 报错里取 HTTP 状态码，只拿来选写死的失败类别。 */
export function groupVoiceFailureReason(error: unknown): ApiTestFailureCategory {
    const message = String((error as any)?.message ?? '');
    const status = Number((error as any)?.status) || Number((error as any)?.httpStatus)
        || Number(message.match(/(?:HTTP|API Error) (\d{3})/)?.[1]) || undefined;
    return classifyApiTestError(status, /timeout|超时/i.test(message));
}

function emit(event: string, active: boolean, counter: TurnCounter, props: Record<string, string>): void {
    if (!active) return;
    const signature = JSON.stringify(props);
    if (signature === counter.lastReport) return;
    counter.lastReport = signature;
    trackEvent(event, props);
}

function report(): void {
    emit('本次会话群聊译文', translation.turns > 0, translation, {
        模式: translation.mode || '无发言',
        发言人次: bucketSessionMessages(translation.turns),
        带译文占比: decisionShareBucket(translation.hits, translation.turns),
    });
    // 只手点合成旧语音、本次会话没有成员发言时也报，合成失败才有分母。
    emit('本次会话群聊语音', voice.turns > 0 || syntheses > 0, voice, {
        模式: voice.mode || '无发言',
        发言人次: bucketSessionMessages(voice.turns),
        发语音占比: decisionShareBucket(voice.hits, voice.turns),
        合成次数: bucketSessionMessages(syntheses),
        合成失败占比: decisionShareBucket(synthesisFailures, syntheses),
        最近合成失败原因: lastSynthesisFailure,
    });
}

function installReporter(): void {
    if (reporterInstalled || typeof document === 'undefined') return;
    reporterInstalled = true;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') report();
    });
}

function note(counter: TurnCounter, replyMode: 'director' | 'roundRobin', hit: boolean): void {
    const label = replyMode === 'director' ? '导演' : '轮询';
    counter.mode = counter.mode && counter.mode !== label ? '都有' : label;
    counter.turns += 1;
    if (hit) counter.hits += 1;
    installReporter();
}

/** 一位开着「译文」的成员这一轮有发言：hit = 发言里带回了双语。没发言、请求失败的不记。 */
export function noteGroupTranslationTurn(replyMode: 'director' | 'roundRobin', hit: boolean): void {
    note(translation, replyMode, hit);
}

/** 一位可以发语音的成员这一轮有发言：hit = 发了至少一条语音。 */
export function noteGroupVoiceTurn(replyMode: 'director' | 'roundRobin', hit: boolean): void {
    note(voice, replyMode, hit);
}

/** 群聊里一次语音合成的结局（自动与手点都算）。 */
export function noteGroupVoiceSynthesis(ok: boolean, error?: unknown): void {
    syntheses += 1;
    if (!ok) {
        synthesisFailures += 1;
        lastSynthesisFailure = groupVoiceFailureReason(error);
    }
    installReporter();
}

/** 群设置里亲手拨「译文」「语音」开关时报一条：快照只看得到此刻开没开，看不出开过又关。 */
export function trackGroupTranslationToggle(enabled: boolean): void {
    trackEvent('切换群聊译文', { 状态: enabled ? '开' : '关' });
}

export function trackGroupVoiceToggle(enabled: boolean): void {
    trackEvent('切换群聊语音', { 状态: enabled ? '开' : '关' });
}

/** 测试用：立刻按当前计数报一次（等同页面切到后台）。 */
export function flushGroupOutputReportForTest(): void {
    report();
}

/** 测试用：清空内存计数。 */
export function resetGroupOutputAnalyticsForTest(): void {
    translation = newCounter();
    voice = newCounter();
    syntheses = synthesisFailures = 0;
    lastSynthesisFailure = '无';
}
