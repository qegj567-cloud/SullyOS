import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async importOriginal => ({ ...await importOriginal<typeof import('./analytics')>(), trackEvent }));

const SECRET = 'PRIVATE_小明';
const load = async () => { vi.resetModules(); return import('./sessionOutcomeAnalytics'); };
let hide: () => void;

beforeEach(() => {
    trackEvent.mockClear();
    let onChange = () => {};
    vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener: (_: string, fn: () => void) => { onChange = fn; } });
    hide = () => onChange();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('本次会话回复结果', () => {
    it('平时一条都不发，切到后台才按场景报一次档位；没变化不重报', async () => {
        const { noteReplyOutcome } = await load();
        noteReplyOutcome('私聊', 'done');
        noteReplyOutcome('私聊', 'stopped');
        noteReplyOutcome('私聊', 'failed', Object.assign(new Error(`API Error 429: ${SECRET}`), { httpStatus: 429 }));
        noteReplyOutcome('群聊', 'done');
        expect(trackEvent).not.toHaveBeenCalled();
        hide();
        hide();
        expect(trackEvent.mock.calls).toEqual([
            ['本次会话回复结果', { 场景: '私聊', 轮数: '1-10', 失败轮数: '1', 停止轮数: '1', 最近失败原因: '限流', 构建日期: '1970-01-01' }],
            ['本次会话回复结果', { 场景: '群聊', 轮数: '1-10', 失败轮数: '0', 停止轮数: '0', 最近失败原因: '无', 构建日期: '1970-01-01' }],
        ]);
        expect(JSON.stringify(trackEvent.mock.calls)).not.toContain('PRIVATE');
    });

    it('旧内核缺少方法时归为「程序错误」，不混进网络或内容', async () => {
        const { noteReplyOutcome } = await load();
        noteReplyOutcome('私聊', 'failed', new TypeError('e.signal.throwIfAborted is not a function'));
        hide();
        expect(trackEvent.mock.calls[0][1]).toMatchObject({ 失败轮数: '1', 最近失败原因: '程序错误' });
    });

    it.each([
        [new TypeError('Failed to fetch'), '网络'],
        [new TypeError('Load failed'), '网络'],
        [new Error('API Error 401: no key'), '密钥或权限'],
        [new DOMException('x', 'QuotaExceededError'), '本机存储'],
        [new Error('外层说明', { cause: new DOMException('x', 'TransactionInactiveError') }), '本机存储'],
        [new SyntaxError('Unexpected token'), '内容或其他'],
        [new Error('模型返回的内容格式有误。'), '内容或其他'],
    ])('%s 归为 %s', async (error, reason) => {
        const { noteReplyOutcome } = await load();
        noteReplyOutcome('通话', 'failed', error);
        hide();
        expect(trackEvent.mock.calls[0][1].最近失败原因).toBe(reason);
    });
});
