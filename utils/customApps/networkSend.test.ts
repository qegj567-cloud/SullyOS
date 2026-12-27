// 三条发送通路的请求形状，以及超时、跳转、响应过大、App 关掉都只回 network_failed。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localSecretRule } from '../backupSecrets';
import { isLocalDocumentKey } from '../localDocumentKeys';
import { identifyNetworkRequestSource } from '../networkRequestSource';
import { privateLocalExcluded } from '../userSpaceBackup';
import { isSharedSpaceKey } from '../userSpaces';
import { NETWORK_RESPONSE_MAX_BYTES, NETWORK_TIMEOUT_MS } from './limits';
import { CUSTOM_APP_PROXY_KEY, activeCustomAppProxy, readCustomAppProxySettings, saveCustomAppProxySettings } from './networkProxy';
import { CUSTOM_APP_NETWORK_META, probeCustomAppProxy, sendCustomAppRequest } from './networkSend';

const native = vi.hoisted(() => ({ on: false, request: vi.fn() }));
vi.mock('@capacitor/core', async (original) => ({
  ...await original<typeof import('@capacitor/core')>(),
  Capacitor: { isNativePlatform: () => native.on, getPlatform: () => (native.on ? 'ios' : 'web') },
  CapacitorHttp: { request: native.request },
}));

const call = { method: 'POST' as const, url: 'https://api.example.com/n?k=SECRETMARK', headers: { Authorization: 'Bearer SECRETMARK', 'Content-Type': 'application/json' }, body: '{"a":1}' };
const send = (signal = new AbortController().signal) => sendCustomAppRequest(call, signal);
/** 认得联网约定的代理对「不带 target」的回答。 */
const probeOk = () => new Response('{}', { status: 400, headers: { 'X-Proxy-Version': '2', 'X-Proxy-Error': '1' } });
const fakeFetch = (impl: (url: string, init: RequestInit) => Promise<Response>) => {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
/** 一直不回，直到被中止。 */
const hang = (_url: string, init: RequestInit) => new Promise<Response>((_, reject) => { init.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))); });

beforeEach(() => { localStorage.clear(); native.on = false; native.request.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('网页版直连', () => {
  it('浏览器直接发，不带 cookie 和来源页，不跟跳转，失败不进报错池', async () => {
    const fetchMock = fakeFetch(async () => new Response('坏了', { status: 500 }));
    await expect(send()).resolves.toEqual({ status: 500, text: '坏了' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(call.url);
    expect(init).toMatchObject({
      method: 'POST', headers: call.headers, body: call.body, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', __sullyHandlesFailure: true, __sullyMeta: CUSTOM_APP_NETWORK_META,
    });
  });

  it('没有正文也照常返回', async () => {
    fakeFetch(async () => new Response(null, { status: 204 }));
    await expect(send()).resolves.toEqual({ status: 204, text: '' });
  });

  it('连不上：只回短码', async () => {
    fakeFetch(async () => { throw new TypeError(`Failed to fetch ${call.url}`); });
    await expect(send()).rejects.toThrow(/^network_failed$/);
  });

  it('正文刚好 1 MB 能收，多一个字节就断开', async () => {
    fakeFetch(async () => new Response('x'.repeat(NETWORK_RESPONSE_MAX_BYTES)));
    expect((await send()).text).toHaveLength(NETWORK_RESPONSE_MAX_BYTES);
    const cancel = vi.fn();
    fakeFetch(async () => new Response(new ReadableStream({ pull: (controller) => { controller.enqueue(new Uint8Array(300_000)); }, cancel })));
    await expect(send()).rejects.toThrow('network_failed');
    expect(cancel).toHaveBeenCalled();
  });

  it('超时算上读正文：响应头来了、正文一直不完也中止', async () => {
    vi.useFakeTimers();
    for (const impl of [hang, async () => new Response(new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array(1)) }))]) {
      fakeFetch(impl);
      const failed = expect(send()).rejects.toThrow('network_failed');
      await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS);
      await failed;
    }
  });

  it('App 关掉时中止；已经关掉的不发', async () => {
    const fetchMock = fakeFetch(hang);
    const controller = new AbortController();
    const failed = expect(send(controller.signal)).rejects.toThrow('network_failed');
    controller.abort();
    await failed;
    await expect(send(controller.signal)).rejects.toThrow('network_failed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('网页版经代理', () => {
  it('地址放进 target，带代理密钥，请求头的名字列给代理', async () => {
    saveCustomAppProxySettings({ url: ' https://sullyos-proxy.example.workers.dev/ ', key: ' pk ' });
    const fetchMock = fakeFetch(async (url) => (String(url).includes('?target=') ? new Response('ok') : probeOk()));
    await expect(send()).resolves.toEqual({ status: 200, text: 'ok' });
    // 第一次用这个代理先问一下它认不认得约定，之后不再问
    expect(fetchMock.mock.calls[0][0]).toBe('https://sullyos-proxy.example.workers.dev');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'X-Proxy-Key': 'pk' });
    await send();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [url, init] = fetchMock.mock.calls[1];
    expect(url).toBe(`https://sullyos-proxy.example.workers.dev?target=${encodeURIComponent(call.url)}`);
    expect(init.headers).toEqual({ ...call.headers, 'X-Proxy-Key': 'pk', 'X-Proxy-Redirect': 'manual', 'X-MCP-Forward-Headers': 'Authorization,Content-Type' });
    expect(init).toMatchObject({ method: 'POST', body: call.body, credentials: 'omit', __sullyHandlesFailure: true });
  });

  it('代理自己的报错和代理交回的跳转都是 network_failed，不当成对方的回答', async () => {
    saveCustomAppProxySettings({ url: 'https://p.example', key: 'pk' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fakeFetch(async (url) => (String(url).includes('?target=') ? new Response('{"error":"转发失败"}', { status: 502, headers: { 'X-Proxy-Error': '1' } }) : probeOk()));
    await expect(send()).rejects.toThrow('network_failed');
    fakeFetch(async () => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.example/' } }));
    await expect(send()).rejects.toThrow('network_failed');
    // 失败留下原因：只有种类，不带主机、地址和密钥
    expect(warn.mock.calls.map((args) => args.slice(1))).toEqual([['proxy'], ['redirect']]);
    warn.mockRestore();
  });

  it('不认得约定的旧版代理、密钥不对的代理：带着密钥的请求不发出去', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    for (const [key, probe, kind] of [
      ['old', () => new Response('{}', { status: 400 }), 'old proxy'],
      ['bad', () => new Response('{}', { status: 403, headers: { 'X-Proxy-Version': '2', 'X-Proxy-Error': '1' } }), 'proxy'],
    ] as const) {
      saveCustomAppProxySettings({ url: 'https://q.example', key });
      const fetchMock = fakeFetch(async () => probe());
      await expect(send()).rejects.toThrow('network_failed');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe('https://q.example');
      expect(warn.mock.calls.at(-1)!.slice(1)).toEqual([kind]);
    }
    expect(await probeCustomAppProxy({ url: 'https://q.example', key: 'k' })).toBe('bad-key');
    fakeFetch(async () => { throw new TypeError('Failed to fetch'); });
    expect(await probeCustomAppProxy({ url: 'https://q.example', key: 'k' })).toBe('unreachable');
    warn.mockRestore();
  });

  it('地址和密钥都填了才算配置；存的东西读不出来当没配', () => {
    expect(activeCustomAppProxy()).toBeNull();
    for (const settings of [{ url: 'https://p.example', key: '' }, { url: '', key: 'k' }, { url: 'p.example', key: 'k' }]) {
      saveCustomAppProxySettings(settings);
      expect(readCustomAppProxySettings()).toEqual(settings);
      expect(activeCustomAppProxy()).toBeNull();
    }
    saveCustomAppProxySettings({ url: '', key: '' });
    expect(localStorage.getItem(CUSTOM_APP_PROXY_KEY)).toBeNull();
    localStorage.setItem(CUSTOM_APP_PROXY_KEY, 'null');
    expect(readCustomAppProxySettings()).toEqual({ url: '', key: '' });
  });

  it('设置键各用户空间共用、随备份走、代理密钥登记过', () => {
    expect(isSharedSpaceKey(CUSTOM_APP_PROXY_KEY)).toBe(true);
    expect(isLocalDocumentKey(CUSTOM_APP_PROXY_KEY)).toBe(true);
    expect(privateLocalExcluded(CUSTOM_APP_PROXY_KEY)).toBe(false);
    expect(localSecretRule(CUSTOM_APP_PROXY_KEY)).toEqual(/^key$/);
  });
});

describe('安装包', () => {
  beforeEach(() => {
    native.on = true;
    // 配了代理也不用
    saveCustomAppProxySettings({ url: 'https://p.example', key: 'k' });
  });

  it('走原生请求，不跟跳转；JSON 响应转回文字', async () => {
    const fetchMock = fakeFetch(async () => new Response(''));
    native.request.mockResolvedValue({ status: 200, data: { a: [1] }, headers: {}, url: '' });
    await expect(send()).resolves.toEqual({ status: 200, text: '{"a":[1]}' });
    expect(native.request).toHaveBeenCalledWith(expect.objectContaining({ url: call.url, method: 'POST', headers: call.headers, data: call.body, responseType: 'text', disableRedirects: true }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('对方要跳转、响应过大、连不上、超时都是 network_failed', async () => {
    native.request.mockResolvedValueOnce({ status: 302, data: '', headers: {}, url: '' });
    await expect(send()).rejects.toThrow('network_failed');
    native.request.mockResolvedValueOnce({ status: 200, data: '字'.repeat(NETWORK_RESPONSE_MAX_BYTES / 2), headers: {}, url: '' });
    await expect(send()).rejects.toThrow('network_failed');
    native.request.mockRejectedValueOnce(new Error('offline'));
    await expect(send()).rejects.toThrow(/^network_failed$/);
    vi.useFakeTimers();
    native.request.mockReturnValueOnce(new Promise(() => undefined));
    const failed = expect(send()).rejects.toThrow('network_failed');
    await vi.advanceTimersByTimeAsync(NETWORK_TIMEOUT_MS);
    await failed;
  });
});

it('诊断里认得出是自定义 App 的联网，不写主机、路径和参数', () => {
  for (const [url, via] of [[call.url, 'direct'], [`https://p.example?target=${encodeURIComponent(call.url)}`, 'mcp-proxy']]) {
    const identity = identifyNetworkRequestSource({ url, method: 'POST', headers: call.headers, body: call.body, explicitMeta: CUSTOM_APP_NETWORK_META, endpoints: {} });
    expect(identity).toMatchObject({ source: '自定义 App · 联网', via });
    expect(JSON.stringify(identity)).not.toMatch(/example|SECRETMARK/);
  }
});
