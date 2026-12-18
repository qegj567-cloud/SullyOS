import { afterEach, describe, expect, it } from 'vitest';
import { STOP_TAP_GRACE_MS, beginGroupRound, endGroupRound, notifyGroupMessagesSaved, stopGroupRound, subscribeGroupMessages } from './roundRegistry';

describe('群聊一轮的停止', () => {
    let abort: AbortController | undefined;
    afterEach(() => { if (abort) endGroupRound('g1', abort); abort = undefined; });

    it('真实双击的第二下落在刚开始的一瞬间，不当成停止', () => {
        abort = beginGroupRound('g1', 1000);
        expect(stopGroupRound('g1', 1000 + 120)).toBe(false);
        expect(abort.signal.aborted).toBe(false);
    });

    it('过了这一瞬间再点就停', () => {
        abort = beginGroupRound('g1', 1000);
        expect(stopGroupRound('g1', 1000 + STOP_TAP_GRACE_MS)).toBe(true);
        expect(abort.signal.aborted).toBe(true);
    });

    it('只停这个群的那一轮；结束后旧句柄不会被后来的停止碰到', () => {
        abort = beginGroupRound('g1', 0);
        const other = beginGroupRound('g2', 0);
        stopGroupRound('g2', 10_000);
        expect(abort.signal.aborted).toBe(false);
        expect(other.signal.aborted).toBe(true);
        endGroupRound('g2', other);
        endGroupRound('g1', abort);
        expect(stopGroupRound('g1', 10_000)).toBe(false);
        expect(abort.signal.aborted).toBe(false);
    });
});

describe('一轮落库后刷新当前挂着的群聊页', () => {
    it('发起那一轮的页面卸载、新页面挂上之后落的消息，通知到新页面', async () => {
        const seen: string[] = [];
        // 发起这一轮的旧页面
        const unsubscribeOld = subscribeGroupMessages(groupId => { seen.push(`old:${groupId}`); });
        // 关掉群聊再打开：旧页面卸载，新页面挂上
        unsubscribeOld();
        const unsubscribeNew = subscribeGroupMessages(async groupId => { seen.push(`new:${groupId}`); });
        // 这一轮的刷新回调不认页面，只按群发通知
        await notifyGroupMessagesSaved('g1');
        unsubscribeNew();
        expect(seen).toEqual(['new:g1']);
    });

    it('等新页面读完库才返回，派发下一条前界面已经更新', async () => {
        let refreshed = false;
        const unsubscribe = subscribeGroupMessages(async () => { await Promise.resolve(); refreshed = true; });
        await notifyGroupMessagesSaved('g1');
        unsubscribe();
        expect(refreshed).toBe(true);
    });
});
