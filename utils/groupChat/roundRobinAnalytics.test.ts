import { beforeEach, expect, it, vi } from 'vitest';
import { trackEvent } from '../analytics';
import { createOutputLimitError, outputLimitIncompleteMessage } from '../outputLimit';
import { flushRoundRobinReportForTest, noteRoundRobinRound, resetRoundRobinAnalyticsForTest } from './roundRobinAnalytics';

vi.mock('../analytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../analytics')>()), trackEvent: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); resetRoundRobinAnalyticsForTest(); });

const round = { stopped: false, posted: true, waited: false, drafts: 3, draftFailures: 0, orchestration: '成功' as const, callbacks: 0, callbacksChanged: 0, npcSpoke: false };

it('会话档位只含写死的枚举，报错原文不进上报；档位没变不重报', () => {
    flushRoundRobinReportForTest();
    expect(trackEvent).not.toHaveBeenCalled();
    noteRoundRobinRound({ ...round, waited: true, callbacks: 1, callbacksChanged: 1, npcSpoke: true });
    noteRoundRobinRound({ ...round, posted: false, draftFailures: 1, orchestration: '失败', lastError: new Error('API Error 401: 私密内容-key-123') });
    noteRoundRobinRound({ ...round, stopped: true, posted: false });
    flushRoundRobinReportForTest();
    flushRoundRobinReportForTest();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['本次会话轮询群聊', {
        轮数: '1-10', 停止占比: '一成到一半', 全员沉默占比: '一成到一半', 有人等待占比: '一成到一半', 编排退回占比: '一成到一半',
        有点名占比: '一成到一半', 点名后改动占比: '全部', 群友发言占比: '一成到一半', 草稿失败占比: '一成到一半', 最近失败原因: '鉴权失败',
    }]]);
    expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toContain('私密内容');
});

it('编排因输出上限截断解析失败时，失败原因报「输出上限」', () => {
    noteRoundRobinRound({ ...round, orchestration: '失败', lastError: createOutputLimitError({ message: outputLimitIncompleteMessage() }) });
    flushRoundRobinReportForTest();
    expect(vi.mocked(trackEvent).mock.calls[0][1]).toMatchObject({ 最近失败原因: '输出上限' });
});
