/**
 * 本次会话里回复的成败（docs/analytics.md「本次会话回复结果」）。
 *
 * 逐条报会攒出「谁几点在聊天」的时间线，所以只在内存里计数，页面切到后台时报一次档位，
 * 档位没变不重报，没发生过就不报。属性全是写死的字面量，角色、正文、报错原文一律不进上报。
 */
import { bucketInstantChatFailures, bucketSessionMessages, trackEvent } from './analytics';
import { buildDate } from './buildInfo';
import { failureReason } from './generationAnalytics';
import { describeGenerationError } from './generationRuns';

interface Tally { total: number; failed: number; stopped: number; lastReason: string; lastReport: string | null }

const replies = new Map<ReplyScene, Tally>();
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
    if (outcome === 'failed' && !describeGenerationError(error)) return;
    count(replies, scene, outcome, error);
}
