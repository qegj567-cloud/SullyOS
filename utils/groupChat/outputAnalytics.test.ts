import { beforeEach, expect, it, vi } from 'vitest';
import { trackEvent } from '../analytics';
import {
    flushGroupOutputReportForTest,
    noteGroupTranslationTurn,
    noteGroupVoiceSynthesis,
    noteGroupVoiceTurn,
    resetGroupOutputAnalyticsForTest,
    trackGroupTranslationToggle,
    trackGroupVoiceToggle,
} from './outputAnalytics';

vi.mock('../analytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../analytics')>()), trackEvent: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); resetGroupOutputAnalyticsForTest(); });

it('会话档位只含写死的枚举，报错原文不进上报；档位没变不重报', () => {
    flushGroupOutputReportForTest();
    expect(trackEvent).not.toHaveBeenCalled();
    noteGroupTranslationTurn('director', true);
    noteGroupTranslationTurn('roundRobin', false);
    noteGroupVoiceTurn('roundRobin', true);
    noteGroupVoiceSynthesis(true);
    noteGroupVoiceSynthesis(false, new Error('TTS 失败 (HTTP 401) 私密内容-key-123'));
    flushGroupOutputReportForTest();
    flushGroupOutputReportForTest();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['本次会话群聊译文', { 模式: '都有', 发言人次: '1-10', 带译文占比: '一成到一半' }],
        ['本次会话群聊语音', { 模式: '轮询', 发言人次: '1-10', 发语音占比: '全部', 合成次数: '1-10', 合成失败占比: '一成到一半', 最近合成失败原因: '鉴权失败' }],
    ]);
    expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain('私密内容');
});

it('只手点合成过、本次会话没有成员发言时，语音照样报，译文不报', () => {
    noteGroupVoiceSynthesis(false, new Error('network down'));
    flushGroupOutputReportForTest();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['本次会话群聊语音', { 模式: '无发言', 发言人次: '0', 发语音占比: '0', 合成次数: '1-10', 合成失败占比: '全部', 最近合成失败原因: '网络或跨域' }],
    ]);
});

it('开关切换只报开关状态', () => {
    trackGroupTranslationToggle(true);
    trackGroupVoiceToggle(false);
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['切换群聊译文', { 状态: '开' }], ['切换群聊语音', { 状态: '关' }]]);
});
