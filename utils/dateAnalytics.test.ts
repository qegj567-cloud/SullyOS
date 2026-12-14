import { expect, it, vi } from 'vitest';
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
import { trackEvent } from './analytics';
import { trackDateGeneration } from './dateAnalytics';

it('reports only fixed generation stages and results; unknown purposes never leave the device', () => {
    for (const purpose of ['见面开场', '重随见面开场', '见面对话', '重随见面回复']) {
        trackDateGeneration(purpose, true); trackDateGeneration(purpose, false);
    }
    trackDateGeneration('PRIVATE-URL-user-input', false);
    trackDateGeneration('见面对话', 'PRIVATE-URL-user-input' as any);
    expect(trackEvent).toHaveBeenCalledTimes(8);
    expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain('PRIVATE');
    for (const [name, props] of vi.mocked(trackEvent).mock.calls) {
        expect(name).toBe('见面生成结果');
        expect(['开场', '重生成开场', '回复', '重生成回复']).toContain(props?.阶段);
        expect(['成功', '失败']).toContain(props?.结果);
    }
});

it('区分主动停止、离开和失败，剧情也只使用固定阶段', () => {
    vi.mocked(trackEvent).mockClear();
    trackDateGeneration('剧情见面生成', '停止');
    trackDateGeneration('重随剧情见面', '退出');
    trackDateGeneration('见面对话', '停止');
    trackDateGeneration('PRIVATE', '停止');
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['见面生成结果', { 阶段: '剧情推进', 结果: '停止' }],
        ['见面生成结果', { 阶段: '剧情重写', 结果: '退出' }],
        ['见面生成结果', { 阶段: '回复', 结果: '停止' }],
    ]);
});
