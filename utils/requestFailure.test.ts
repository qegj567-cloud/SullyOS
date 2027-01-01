// @vitest-environment jsdom
// 请求失败的原因从全局 fetch 拦截器一路带到「生成失败」区块；同一次失败只在一处提示。走真的 OSProvider。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import GenerationStatus from '../components/os/GenerationStatus';
import { OSProvider, useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { useGeneration, type Generation } from '../hooks/useGeneration';
import type { SystemLog } from '../types';
import { DB } from './db';
import { dismissGeneration, getGenerationState, stopGeneration } from './generationRuns';
import { logShownInPlace, markSignalShownInPlace, type RequestFailure } from './requestFailure';
import { safeFetchJson, safeResponseJson } from './safeApi';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const URL = 'https://relay.example.com/v1/chat/completions';
const KEY = 'test:failure';
/** 不在任何已保存的配置里的接口。 */
const UNLISTED = 'https://api.unlisted-host.org/v1';
const network = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const nativeFetch = window.fetch;
let logs: SystemLog[] = [];
let generation: Generation;
let host: HTMLElement;
let unmount: () => void;
let loaded = false;

beforeEach(async () => {
    loaded = false;
    localStorage.setItem('os_api_config', JSON.stringify({ baseUrl: 'https://relay.example.com/v1', apiKey: 'k', model: 'm' }));
    network.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.fetch = vi.fn(async (input: any, init?: any) => String(input?.url ?? input) === URL || String(input?.url ?? input).startsWith(UNLISTED) ? network(String(input?.url ?? input), init) : Response.json({})) as any;
    function Page() {
        loaded = useOS().isDataLoaded;
        logs = useOSStatus(s => s.systemLogs);
        generation = useGeneration(KEY);
        return createElement(GenerationStatus, { generation });
    }
    host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(createElement(OSProvider, { children: createElement(Page) })));
    await vi.waitFor(() => expect(loaded).toBe(true), { timeout: 5000 });
    unmount = () => { act(() => root.unmount()); host.remove(); };
});
afterEach(() => {
    dismissGeneration(KEY);
    unmount();
    window.fetch = nativeFetch;
    vi.restoreAllMocks();
    localStorage.clear();
});

const init = (extra: object = {}): any => ({ method: 'POST', body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: '在吗' }] }), ...extra });
const request = (extra?: object, timeoutMs = 0) => safeFetchJson(URL, init(extra), 0, timeoutMs, { appName: '测试', purpose: '生成便签' });
/** 失败后的错误对象；等日志写完再返回。 */
async function failure(task: () => Promise<unknown>): Promise<Error & RequestFailure> {
    let error: any;
    await act(async () => { error = await task().then(() => { throw new Error('应当失败'); }, e => e); await new Promise(r => setTimeout(r, 0)); });
    return error;
}
const apiLogs = () => logs.filter(log => log.context?.host === 'relay.example.com' || log.context?.failureKind === 'console-error');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

it.each([
    [401, 'bad key', 'Key'],
    [400, "This model's maximum context length is 8192 tokens", '上下文长度'],
    [400, 'Unsupported parameter: top_k', '不支持部分参数'],
    [400, 'This model does not support image input', '不支持图片识别'],
    [400, 'Failed to deserialize: unknown variant `image_url`, expected `text`', '不支持图片识别'],
    [404, 'No endpoints found that support image input', '不支持图片识别'],
    [400, '该模型不支持多模态输入', '不支持图片识别'],
    [400, 'Unsupported image format: image/tiff', '不支持部分参数'],
    [403, 'forbidden', '无权使用此模型'],
    [404, 'not found', '地址和模型名称'],
    [404, 'The model `m` does not exist', '该模型不存在'],
    [413, 'too large', '减少图片'],
])('%i「%s」：错误带状态码和说明，经过 clone 读正文、fetchLlm 透传后不丢', async (status, message, action) => {
    network.mockResolvedValue(json({ error: { message } }, status));
    const error = await failure(() => request());
    expect(error.message).toBe(`API Error ${status}: ${message}`);
    expect(error.httpStatus).toBe(status);
    expect(error.advice?.title).toMatch(/^生成便签：.+请求失败$/);
    expect(error.advice?.action).toContain(action);
    // 没声明原处提示的照旧亮状态栏
    expect(apiLogs()).toHaveLength(1);
    expect(apiLogs()[0].silent).toBeUndefined();
    expect(apiLogs()[0].advice).toEqual(error.advice);
});

it('200 流里夹带的错误带状态码和说明，非 2xx 的网页也带', async () => {
    network.mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"半"}}]}\n\ndata: {"error":{"message":"slow down","code":429}}\n\n', { headers: { 'Content-Type': 'text/event-stream' } }));
    const inStream = await failure(() => request());
    expect(inStream).toMatchObject({ httpStatus: 429, advice: { action: expect.stringContaining('过于频繁') } });
    network.mockResolvedValueOnce(new Response('<html><title>403</title></html>', { status: 403, headers: { 'Content-Type': 'text/html' } }));
    expect(await failure(() => request())).toMatchObject({ httpStatus: 403, advice: { action: expect.stringContaining('无权使用') } });
});

it('断网、超时、流式读到一半断开都有说明；返回内容不对不算请求失败', async () => {
    network.mockRejectedValueOnce(new TypeError('Load failed'));
    const offline = await failure(() => request());
    expect(offline.advice?.action).toContain('检查网络');
    expect(offline.httpStatus).toBeUndefined();

    network.mockImplementationOnce((_url, options) => new Promise((_, reject) => options!.signal!.addEventListener('abort', () => reject(options!.signal!.reason))));
    const timeout = await failure(() => request({}, 20));
    expect(timeout.advice).toMatchObject({ title: expect.stringContaining('响应超时') });

    network.mockResolvedValueOnce(new Response(new ReadableStream({
        start(c) { c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"半"}}]}\n\n')); setTimeout(() => c.error(new TypeError('network error')), 5); },
    }), { headers: { 'Content-Type': 'text/event-stream' } }));
    expect((await failure(() => request({}))).advice?.title).toContain('传输中途断开');

    network.mockResolvedValueOnce(new Response('<html>', { headers: { 'Content-Type': 'text/html' } }));
    expect((await failure(() => request())).advice).toBeUndefined();
});

it('裸 fetch 加 safeResponseJson 也能拿到原因', async () => {
    network.mockResolvedValueOnce(new Response('data: {"error":{"message":"x","code":401}}\n\n', { headers: { 'Content-Type': 'text/event-stream' } }));
    expect(await failure(async () => safeResponseJson(await window.fetch(URL, init())))).toMatchObject({ httpStatus: 401, advice: { action: expect.stringContaining('Key') } });
});

it('经 runGeneration 发起：原因显示在区块里，日志只有一条且不亮状态栏（带超时的请求也认得出）', async () => {
    for (const timeoutMs of [0, 5000]) {
        network.mockResolvedValueOnce(json({ error: { message: 'bad key' } }, 401));
        const before = apiLogs().length;
        await act(async () => { await generation.run('正在生成便签', gen => request({ signal: gen.signal }, timeoutMs)); });
        expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/生成便签：.+请求失败请检查该 API 的 Key。/);
        expect(apiLogs()).toHaveLength(before + 1);
        expect(apiLogs()[0]).toMatchObject({ silent: true, context: { httpStatus: 401 } });
    }
});

it('标记按失败那一刻算：请求发出后才标上、又撤掉的都有效', async () => {
    for (const [marks, silent] of [[[true], true], [[true, false], undefined]] as const) {
        let fail!: (error: unknown) => void;
        network.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
        const { signal } = new AbortController();
        const failed = failure(() => request({ signal }));
        await vi.waitFor(() => expect(fail).toBeDefined());
        marks.forEach(shown => markSignalShownInPlace(signal, shown));
        fail(new TypeError('Load failed'));
        await failed;
        expect(apiLogs()[0].silent).toBe(silent);
    }
});

it('用户停止不写「查看报错」', async () => {
    network.mockImplementationOnce((_url, options) => new Promise((_, reject) => options!.signal!.addEventListener('abort', () => reject(options!.signal!.reason))));
    let run!: Promise<unknown>;
    await act(async () => { run = generation.run('正在生成便签', gen => request({ signal: gen.signal }, 5000)); });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);
    await act(async () => { expect(stopGeneration(KEY)).toBe(true); await run; await new Promise(r => setTimeout(r, 0)); });
    expect(getGenerationState(KEY).status).toBe('idle');
    expect(apiLogs()).toEqual([]);
});

it('任务里抛出的非网络错误留进日志、保留原始错误，也不亮状态栏', async () => {
    const cause = new SyntaxError('Unexpected token x');
    await act(async () => { await generation.run('正在生成便签', async () => { throw new Error('模型返回的内容格式有误。请重试。', { cause }); }); });
    expect(apiLogs()).toHaveLength(1);
    expect(apiLogs()[0]).toMatchObject({ silent: true, detail: expect.stringContaining('Unexpected token x') });
    // cause 写成字符串的（结束原因、正文字数这类线索）也要进日志；令牌照旧脱敏
    act(() => logShownInPlace('[剧情] 生成失败', new Error('模型未返回正文，请重新生成。', { cause: 'finish_reason=content_filter, output_chars=0, https://amsg-relay.friedsully.com/t/abcdefghijklmnopqrstuvwxyz/host/x' })));
    expect(apiLogs()[0].detail).toContain('finish_reason=content_filter, output_chars=0');
    expect(apiLogs()[0].detail).not.toContain('abcdefghijklmnopqrstuvwxyz');
    await act(async () => { await generation.run('正在生成便签', async () => { throw new Error('内容为空。请重试。', { cause: '正文 0 字' }); }); });
    expect(apiLogs()[0]).toMatchObject({ silent: true, detail: expect.stringContaining('正文 0 字') });
    act(() => logShownInPlace('[测试] 保存失败', new Error('disk')));
    expect(apiLogs()[0]).toMatchObject({ silent: true, message: expect.stringContaining('disk') });
    act(() => console.error('[测试] 普通报错', new Error('其他问题')));
    expect(apiLogs()[0].silent).toBeUndefined();
});

it('会自动再发的失败只静默记日志，最后一次才亮状态栏；调用记录每次一条', async () => {
    // 自动重试要等约 2 秒、5 秒，测试里不真等
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => real(fn, ms! >= 2000 && ms! <= 8000 ? 0 : ms)) as any);
    const records = async () => (await DB.getApiCallLog()).filter(log => log.baseUrl === 'https://relay.example.com/v1').length;
    const recordsBefore = await records();
    // 直接回 503、200 流里夹带的 503、200 整包里装着的 503，几条日志路径都要认
    for (const respond of [
        () => json({ error: { message: 'overloaded' } }, 503),
        () => new Response('data: {"error":{"message":"overloaded","code":503}}\n\n', { headers: { 'Content-Type': 'text/event-stream' } }),
        () => json({ error: { message: 'overloaded', code: 503 } }),
    ]) {
        network.mockReset().mockImplementation(async () => respond());
        const before = apiLogs().length;
        const error = await failure(() => request());
        expect(network).toHaveBeenCalledTimes(3);
        expect(error).toMatchObject({ httpStatus: 503, advice: { action: '服务商繁忙，请稍后重试。' } });
        await act(async () => { await vi.waitFor(() => expect(apiLogs()).toHaveLength(before + 3)); });
        expect(apiLogs().slice(0, 3).map(log => !!log.silent)).toEqual([false, true, true]); // 新的在前
    }
    await vi.waitFor(async () => expect(await records()).toBe(recordsBefore + 9));
});

it('等重试时撞上调用方的总时限：那次失败就是最后一次，照常亮状态栏', async () => {
    network.mockImplementation(async () => json({ error: { message: 'slow down' } }, 429));
    const total = new AbortController();
    setTimeout(() => total.abort(new DOMException('总时限', 'TimeoutError')), 30);
    expect(await failure(() => request({ signal: total.signal }))).toMatchObject({ httpStatus: 429 });
    expect(network).toHaveBeenCalledTimes(1);
    expect(apiLogs()).toHaveLength(1);
    expect(apiLogs()[0].silent).toBeUndefined();
});

it.each([503, 529])('%i 最终失败：原处的说明写明服务商繁忙', async status => {
    network.mockImplementation(async () => json({ error: { message: 'overloaded' } }, status));
    await act(async () => { await generation.run('正在生成便签', gen => safeFetchJson(URL, init({ signal: gen.signal, __sullyAutoRetries: 0 }), 0, 0, { purpose: '生成便签' })); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('服务商繁忙，请稍后重试。');
});

it('接口不在任何已知配置里：嫌输出上限太大时，仍按请求写的归属和接口类型说去处', async () => {
    const body = { error: { type: 'invalid_request_error', message: 'max_tokens: 64000 > 32000, which is the maximum allowed number of output tokens' } };
    const action = async (path: string, meta: object) => {
        network.mockResolvedValue(json(body, 400));
        return (await failure(() => safeFetchJson(`${UNLISTED}${path}/chat/completions`, init(), 0, 0, { appName: '协同工作', purpose: '协同角色发言', ...meta }))).advice!.action;
    };
    const openai = await action('', { outputLimitOwner: 'collaboration' });
    expect(openai).toContain('「单次最大输出」改为 8000');
    expect(openai).toContain('清空此项');
    const native = await action('/messages', { outputLimitOwner: 'collaboration' });
    expect(native).toContain('「单次最大输出」改为 8000');
    expect(native).not.toContain('清空');
    expect(await action('', {})).toContain('最大生成 Token');
});
