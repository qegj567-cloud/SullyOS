import { beforeEach, expect, it, vi } from 'vitest';
import { evaluateEmotionBackground } from '../hooks/useChatAI';
import { safeFetchJson } from './safeApi';

vi.mock('./safeApi', async importOriginal => ({ ...await importOriginal<typeof import('./safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('./friendFeedEmotion', async importOriginal => ({ ...await importOriginal<typeof import('./friendFeedEmotion')>(), prepareFriendFeedEmotionTask: vi.fn() }));

const evaluate = () => evaluateEmotionBackground({ id: 'emotion-retry', name: '角色' } as any, { name: '小明' } as any, '设定', [], {
    baseUrl: 'https://test.invalid', apiKey: '', model: 'test', stream: true,
});
beforeEach(() => { vi.mocked(safeFetchJson).mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

it.each([
    'API Error 400: Unknown parameter: stream_options',
    'API Error 422: Unprocessable Entity',
    'stream unsupported',
])('服务商拒绝流式参数（%s）时改非流式重发一次', async message => {
    vi.mocked(safeFetchJson).mockRejectedValueOnce(new Error(message)).mockResolvedValue({ choices: [{ message: { content: '{"changed":false}' } }] });
    await evaluate();
    expect(vi.mocked(safeFetchJson).mock.calls.map(call => JSON.parse(String(call[1]?.body)).stream)).toEqual([true, false]);
});

it.each([
    new TypeError('Load failed'),
    new DOMException('timeout 1000ms', 'AbortError'),
    new Error('API Error 401: invalid key'),
    new Error('API Error 429: rate limited'),
    new Error('API Error 502: upstream error'),
    Object.assign(new Error('API流式响应中断'), { __sullyUpstreamStreamError: true, httpStatus: 500 }),
])('断网、超时、鉴权、限流和服务端故障不重发（%s）', async error => {
    vi.mocked(safeFetchJson).mockRejectedValue(error);
    await evaluate();
    expect(safeFetchJson).toHaveBeenCalledTimes(1);
});
