import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const record = vi.hoisted(() => vi.fn());
vi.mock('./apiCallLog', () => ({ recordApiCall: record, getApiCallAmbientContext: () => ({}) }));

import { getLlmRetryNotice, bindLlmRetryNotice, relayLlmRetryNotice } from './llmRetryNotice';
import { getGenerationState, runGeneration, stopGeneration } from './generationRuns';
import { claudeProxyCompatibilityRetries } from './claudeProxyCompat';
import { safeFetchJson, type SafeFetchInit, type StreamHooks } from './safeApi';
import { assembleUpgradedResponse } from './streamUpgrade';

const URL = 'https://relay.test/v1/chat/completions';
const NATIVE = 'https://relay.test/v1/messages';
const OK = { choices: [{ message: { content: '好' }, finish_reason: 'stop' }] };
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const busy = (status = 503, message = 'overloaded', headers = {}) => json({ error: { message } }, status, headers);
const sse = (...events: unknown[]) => new Response(events.map(e => `data: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const text = (content: string) => ({ choices: [{ delta: { content } }] });

let network: ReturnType<typeof vi.fn>;
beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0); // 等待时间取下限，正好 2 秒、5 秒
    vi.spyOn(console, 'log').mockImplementation(() => {});
    network = vi.fn();
    vi.stubGlobal('fetch', network);
    record.mockClear();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const send = (init: SafeFetchInit = {}, hooks?: StreamHooks, url = URL) =>
    safeFetchJson(url, { method: 'POST', body: '{"model":"m","messages":[{"role":"user","content":"x"}],"stream":true}', ...init }, 0, 0, undefined, hooks);
/** 跑到底，不真等。成功返回结果，失败返回错误。 */
const settle = async (task: Promise<unknown>): Promise<any> => {
    const done = task.catch(error => error);
    await vi.runAllTimersAsync();
    return done;
};
const statuses = () => record.mock.calls.map(([call]) => call.status);

describe('对话请求自动重试', () => {
    it('忙两次、第三次成功：隔约 2 秒、5 秒再发，调用记录三条各有编号', async () => {
        network.mockResolvedValueOnce(busy(429)).mockResolvedValueOnce(busy(529)).mockResolvedValueOnce(json(OK));
        const task = send();
        await vi.advanceTimersByTimeAsync(1_999);
        expect(network).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1);
        expect(network).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(4_999);
        expect(network).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(1);
        expect((await task).choices[0].message.content).toBe('好');
        expect(statuses()).toEqual([429, 529, 200]);
        expect(new Set(record.mock.calls.map(([call]) => call.requestId)).size).toBe(3);
    });

    it('一直忙：正好 3 次请求，抛出最后一次的原因', async () => {
        network.mockImplementation(async () => busy());
        expect(await settle(send())).toMatchObject({ message: 'API Error 503: overloaded', httpStatus: 503 });
        expect(network).toHaveBeenCalledTimes(3);
        expect(statuses()).toEqual([503, 503, 503]);
    });

    it('500、502 很快返回才再发，网页形式的错误页也算；拖过 10 秒的不发', async () => {
        network.mockResolvedValueOnce(new Response('<html><title>502</title></html>', { status: 502 })).mockResolvedValueOnce(json(OK));
        await settle(send());
        expect(network).toHaveBeenCalledTimes(2);
        network.mockReset().mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(busy(502)), 10_001)));
        expect(await settle(send())).toMatchObject({ httpStatus: 502 });
        expect(network).toHaveBeenCalledTimes(1);
    });

    it.each<[string, () => Promise<Response>]>([
        ['密钥有误', async () => busy(401)],
        ['余额不足', async () => busy(429, '用户余额不足')],
        ['网关超时', async () => busy(504)],
        ['要求等很久', async () => busy(429, 'slow down', { 'Retry-After': '60' })],
        ['断网', async () => { throw new TypeError('Failed to fetch'); }],
        ['正文读到一半断开', async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('data: ')); c.error(new TypeError('network error')); } }), { headers: { 'Content-Type': 'text/event-stream' } })],
    ])('%s只发一次', async (_name, respond) => {
        network.mockImplementation(respond);
        expect(await settle(send())).toBeInstanceOf(Error);
        expect(network).toHaveBeenCalledTimes(1);
    });

    it('超时只发一次', async () => {
        network.mockImplementation((_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
        expect(await settle(safeFetchJson(URL, { method: 'POST', body: '{}' }, 2, 1_000))).toMatchObject({ name: 'TimeoutError' });
        expect(network).toHaveBeenCalledTimes(1);
    });

    it('调用方关掉时不再发；可以只关某个状态码', async () => {
        network.mockImplementation(async () => busy(502));
        await settle(send({ __sullyAutoRetries: 0 }));
        expect(network).toHaveBeenCalledTimes(1);
        await settle(send({ __sullyAutoRetries: status => status === 502 ? 0 : 2 }));
        expect(network).toHaveBeenCalledTimes(2);
        network.mockReset().mockImplementation(async () => busy(503));
        await settle(send({ __sullyAutoRetries: 1 }));
        expect(network).toHaveBeenCalledTimes(2);
    });

    it('非对话端点照旧按 maxRetries', async () => {
        network.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(json({ ok: true }));
        expect(await settle(safeFetchJson('https://relay.test/v1/models', {}, 1))).toMatchObject({ ok: true });
    });
});

describe('200 流里夹带的错误', () => {
    const error = { error: { message: 'overloaded', code: 503 } };
    it.each([['整包读', undefined], ['边到边显示', {}]] as [string, StreamHooks | undefined][])('%s：还没出内容、带状态码的再发，界面只收到一条流', async (_name, hooks) => {
        const seen: string[] = [];
        const wrapped = hooks && { onDelta: (_: string, full: string) => { seen.push(full); } };
        network.mockResolvedValueOnce(sse({ choices: [{ delta: { role: 'assistant' } }] }, error)).mockResolvedValueOnce(sse(text('你'), text('好'), { choices: [{ delta: {}, finish_reason: 'stop' }] }));
        expect((await settle(send({}, wrapped))).choices[0].message.content).toBe('你好');
        expect(network).toHaveBeenCalledTimes(2);
        if (hooks) expect(seen).toEqual(['你', '你好']);
    });
    it.each<[string, unknown[]]>([
        ['出过正文', [text('你'), error]],
        ['出过思考', [{ choices: [{ delta: { reasoning_content: '想' } }] }, error]],
        ['没有状态码', [{ error: { message: 'something wrong' } }]],
    ])('%s：不再发', async (_name, events) => {
        network.mockImplementation(async () => sse(...events));
        expect(await settle(send({}, {}))).toBeInstanceOf(Error);
        expect(network).toHaveBeenCalledTimes(1);
    });

    const start = { type: 'message_start', message: { id: 'm', model: 'c', usage: {} } };
    const overloaded = { type: 'error', error: { type: 'overloaded_error', message: 'overloaded' } };
    const thinking = { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '想' } };
    it.each([['没出内容', [start, overloaded], 3], ['出过思考', [start, thinking, overloaded], 1]] as const)('Anthropic 原生流%s', async (_name, events, times) => {
        network.mockImplementation(async () => sse(...events));
        expect(await settle(send({}, undefined, NATIVE))).toMatchObject({ httpStatus: 529 });
        expect(network).toHaveBeenCalledTimes(times);
    });

    it.each([['overloaded_error', 529, 3], ['authentication_error', 401, 1], ['never_seen', 502, 1]] as const)('Anthropic 200 里装着整包错误 %s：换回 %i', async (type, httpStatus, times) => {
        network.mockImplementation(async () => json({ type: 'error', error: { type, message: 'x' } }));
        expect(await settle(send({}, undefined, NATIVE))).toMatchObject({ httpStatus });
        expect(network).toHaveBeenCalledTimes(times);
    });
    it.each<[string, unknown[], number]>([['没出内容', [error], 3], ['出过正文', [text('你'), error], 1], ['没有状态码', [{ error: { message: 'x' } }], 1]])('流式升级后合成的失败响应：%s', async (_name, events, times) => {
        network.mockImplementation(async () => assembleUpgradedResponse(sse(...events)));
        expect(await settle(send())).toBeInstanceOf(Error);
        expect(network).toHaveBeenCalledTimes(times);
    });
});

describe('200 的整包 JSON 里装着报错', () => {
    it.each([
        ['限流', { error: { code: 429, message: 'slow down' } }, 429, 3],
        ['密钥有误', { error: { code: '401', message: 'bad key' } }, 401, 1],
        ['状态码写在外层', { code: 503, msg: 'busy' }, 503, 3],
    ] as const)('%s：按写明的状态码抛错，记成失败', async (_name, body, httpStatus, times) => {
        network.mockImplementation(async () => json(body));
        const error = await settle(send());
        expect(error).toMatchObject({ httpStatus });
        expect(error.message).toMatch(new RegExp(`^API Error ${httpStatus}: (slow down|bad key|busy)`));
        expect(network).toHaveBeenCalledTimes(times);
        expect(record.mock.calls.map(([call]) => [call.status, call.ok])).toEqual(Array(times).fill([httpStatus, false]));
    });
    it('没写状态码的、有正文的照旧返回', async () => {
        network.mockResolvedValueOnce(json({ error: { message: 'x' } })).mockResolvedValueOnce(json({ ...OK, code: 500 }));
        expect(await settle(send())).toMatchObject({ error: { message: 'x' } });
        expect((await settle(send())).choices[0].message.content).toBe('好');
        expect(network).toHaveBeenCalledTimes(2);
    });
});

describe('Claude 中转兼容：先换请求体，首发总共不超过 3 次', () => {
    const body = { model: 'claude-x', tools: [{}], thinking: {} };
    /** 和 useChatAI 首发一样：502 不原样重试，失败后算兼容请求还能试几次。 */
    const first = async (hooks?: StreamHooks) => {
        network.mockClear();
        const error = await settle(send({ __sullyAutoRetries: status => status === 502 ? 0 : 2 }, hooks));
        return { sent: network.mock.calls.length, retries: claudeProxyCompatibilityRetries(error, body) };
    };
    it.each([
        ['502', [502], 1, 1], ['503、502', [503, 502], 2, 0], ['503、503、502', [503, 503, 502], 3, null], ['一直 503', [503, 503, 503], 3, null],
    ] as const)('%s', async (_name, codes, sent, retries) => {
        for (const code of codes) network.mockResolvedValueOnce(busy(code));
        expect(await first()).toEqual({ sent, retries });
    });
    it('拖很久才回的 502、出过内容之后的 502 都不换请求体再发：可能已经计费', async () => {
        network.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(busy(502)), 10_001)));
        expect(await first()).toEqual({ sent: 1, retries: null });
        network.mockResolvedValueOnce(sse(text('你'), { error: { message: 'bad gateway', code: 502 } }));
        expect(await first({})).toEqual({ sent: 1, retries: null });
    });
});

describe('等待重试时的提示与停止', () => {
    it('等待期间撞上调用方自己的总时限：报服务商的真实原因，不报超时', async () => {
        network.mockImplementation(async () => busy(429, 'slow down'));
        const total = new AbortController();
        setTimeout(() => total.abort(new DOMException('总时限', 'TimeoutError')), 1_000);
        expect(await settle(send({ signal: total.signal }))).toMatchObject({ httpStatus: 429, message: 'API Error 429: slow down' });
        expect(network).toHaveBeenCalledTimes(1);
    });
    const KEY = 'test:auto-retry';
    const label = () => (getGenerationState(KEY) as { label?: string; notice?: string });
    it('runGeneration：等待时顶替那句话，再发出去就换回来', async () => {
        network.mockResolvedValueOnce(busy()).mockResolvedValueOnce(busy()).mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(json(OK)), 1_000)));
        const run = runGeneration(KEY, '正在生成', gen => send({ signal: gen.signal }));
        await vi.advanceTimersByTimeAsync(0);
        expect(label().notice).toBe('服务繁忙，正在重试（1/2）');
        await vi.advanceTimersByTimeAsync(2_000);
        expect(label().notice).toBe('服务繁忙，正在重试（2/2）');
        await vi.advanceTimersByTimeAsync(5_000);
        expect(label()).toMatchObject({ label: '正在生成', notice: '' });
        await vi.runAllTimersAsync();
        await run;
        expect(getGenerationState(KEY).status).toBe('idle');
    });
    it('等待中点停止：不再发、不算失败', async () => {
        network.mockImplementation(async () => busy());
        const run = runGeneration(KEY, '正在生成', gen => send({ signal: gen.signal }));
        await vi.advanceTimersByTimeAsync(1_000);
        expect(stopGeneration(KEY)).toBe(true);
        await vi.runAllTimersAsync();
        await run;
        expect(getGenerationState(KEY).status).toBe('idle');
        expect(network).toHaveBeenCalledTimes(1);
    });
    it('按 key 显示：两个角色各显示各的，合用一轮的转给发起处，后台请求不显示', async () => {
        const [a, b, shared, waiting] = Array.from({ length: 4 }, () => new AbortController().signal);
        bindLlmRetryNotice(a, 'chat:a');
        bindLlmRetryNotice(b, 'chat:b');
        bindLlmRetryNotice(waiting, 'chat:c');
        relayLlmRetryNotice(shared, waiting);
        network.mockImplementation(async () => busy());
        const tasks = Promise.allSettled([send({ signal: a }), send({ signal: b, __sullyQuietRetry: true }), send({ signal: shared })]);
        await vi.advanceTimersByTimeAsync(0);
        expect(['chat:a', 'chat:b', 'chat:c'].map(getLlmRetryNotice)).toEqual(['服务繁忙，正在重试（1/2）', '', '服务繁忙，正在重试（1/2）']);
        await vi.runAllTimersAsync();
        await tasks;
        expect(['chat:a', 'chat:c'].map(getLlmRetryNotice)).toEqual(['', '']);
    });
});
