import { beforeEach, expect, it, vi } from 'vitest';
import { trackEvent } from '../analytics';
import { flushGroupPsycheReportForTest, noteGroupPsycheTurn, resetGroupPsycheAnalyticsForTest, trackGroupPsycheToggle } from './psycheAnalytics';

vi.mock('../analytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../analytics')>()), trackEvent: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); resetGroupPsycheAnalyticsForTest(); });

it('会话档位只含写死的枚举，报错原文不进上报；档位没变不重报', () => {
    flushGroupPsycheReportForTest();
    expect(trackEvent).not.toHaveBeenCalled();
    noteGroupPsycheTurn('roundRobin', 'withPsyche');
    noteGroupPsycheTurn('roundRobin', 'withoutPsyche');
    noteGroupPsycheTurn('director', 'psycheOnly');
    noteGroupPsycheTurn('roundRobin', 'failed', Object.assign(new Error('API Error 401: 私密内容-key-123'), { name: 'Error' }));
    flushGroupPsycheReportForTest();
    flushGroupPsycheReportForTest();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['本次会话群聊心象', {
        模式: '都有', 发言人次: '1-10', 带心象占比: '一成到一半', 只有心象占比: '一成到一半', 失败占比: '一成到一半', 最近失败原因: '鉴权失败',
    }]]);
    expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain('私密内容');
});

it('开关切换只报开关状态', () => {
    trackGroupPsycheToggle(true);
    trackGroupPsycheToggle(false);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['切换群聊心象', { 状态: '开' }], ['切换群聊心象', { 状态: '关' }]]);
});
