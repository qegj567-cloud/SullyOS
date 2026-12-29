/**
 * 本次会话里回复和语音合成的成败（docs/analytics.md「本次会话回复结果」「本次会话语音合成」）。
 *
 * 逐条报会攒出「谁几点在聊天」的时间线，所以只在内存里计数，页面切到后台时报一次档位，
 * 档位没变不重报，没发生过就不报。属性全是写死的字面量，角色、正文、报错原文一律不进上报。
 */
import { bucketInstantChatFailures, bucketSessionMessages, trackEvent } from './analytics';
import { buildDate } from './buildInfo';
import { failureReason } from './generationAnalytics';
import { isProviderConsentDeclined } from './providerConsent';
import type { TtsProvider } from '../types';

interface Tally { total: number; failed: number; stopped: number; lastReason: string; lastReport: string | null }

const replies = new Map<ReplyScene, Tally>();
const speech = new Map<TtsProvider, Tally>();
let reporterInstalled = false;

function emit(tally: Tally, event: string, props: Record<string, string>): void {
    const signature = JSON.stringify(props);
    if (signature === tally.lastReport) return;
    tally.lastReport = signature;
    trackEvent(event, props);
}

function report(): void {
    for (const [scene, tally] of replies) {
        emit(tally, '本次会话回复结果', {
            场景: scene,
            轮数: bucketSessionMessages(tally.total),
            失败轮数: bucketInstantChatFailures(tally.failed),
            停止轮数: bucketInstantChatFailures(tally.stopped),
            最近失败原因: tally.lastReason,
            构建日期: buildDate(),
        });
    }
    for (const [provider, tally] of speech) {
        emit(tally, '本次会话语音合成', {
            服务商: provider,
            次数: bucketSessionMessages(tally.total),
            失败次数: bucketInstantChatFailures(tally.failed),
            最近失败原因: tally.lastReason,
            构建日期: buildDate(),
        });
    }
}

function count<K>(tallies: Map<K, Tally>, key: K, outcome: 'done' | 'failed' | 'stopped', error?: unknown): void {
    const tally = tallies.get(key) ?? { total: 0, failed: 0, stopped: 0, lastReason: '无', lastReport: null };
    tallies.set(key, tally);
    tally.total += 1;
    if (outcome === 'stopped') tally.stopped += 1;
    if (outcome === 'failed') {
        tally.failed += 1;
        tally.lastReason = failureReason(error);
    }
    if (reporterInstalled || typeof document === 'undefined') return;
    reporterInstalled = true;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') report();
    });
}

export type ReplyScene = '私聊' | '群聊' | '通话';

/** 记一轮回复的结局。交给云端的即时对话不走这里，由「本次会话即时对话」统计。 */
export function noteReplyOutcome(scene: ReplyScene, outcome: 'done' | 'failed' | 'stopped', error?: unknown): void {
    // 用户没有同意向服务商发送内容：请求没发出去，也不是故障，不计
    if (outcome === 'failed' && isProviderConsentDeclined(error)) return;
    count(replies, scene, outcome, error);
}

/** 包住一次真正发往语音服务商的合成请求。读到缓存、没配密钥或音色的不要包进来；中途取消的不计。 */
export async function measureSpeech<T>(provider: TtsProvider, request: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    try {
        const result = await request();
        count(speech, provider, 'done');
        return result;
    } catch (error) {
        if (!signal?.aborted && (error as { name?: string } | null)?.name !== 'AbortError') count(speech, provider, 'failed', error);
        throw error;
    }
}
