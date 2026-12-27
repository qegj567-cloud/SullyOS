// 把拼好的联网请求发出去：安装包走原生网络请求；网页版配了联网代理就经代理，没配就由浏览器直接发。都不经官方后端。
// 请求里带着用户的密钥：失败只回短码给 App，日志只记失败的种类，不记主机、地址和报错原文（连了哪个主机等于装了哪个 App，原生端的报错里还可能带完整地址）。
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { ApiCallMeta } from '../apiCallLog';
import { buildMcpFetchUrl } from '../mcpClient';
import { NETWORK_RESPONSE_MAX_BYTES, NETWORK_TIMEOUT_MS } from './limits';
import type { CustomAppNetworkCall } from './network';
import { activeCustomAppProxy, type CustomAppProxySettings } from './networkProxy';
import { HostApiError } from './protocol';

interface NetworkResult {
  status: number;
  text: string;
}

/** utils/networkRequestSource.ts 按这个 appId 认出是自定义 App 的联网请求。 */
export const CUSTOM_APP_NETWORK_META: ApiCallMeta = { appId: 'custom_app_network', appName: '自定义 App', purpose: '联网' };

const REDIRECTS = [301, 302, 303, 307, 308];
// 自己抛的几种失败，日志里直接写种类；别的只写错误的类型名
const FAILURE_KINDS = ['redirect', 'too large', 'aborted', 'proxy', 'old proxy'];

async function sendNative(call: CustomAppNetworkCall): Promise<NetworkResult> {
  const response = await CapacitorHttp.request({
    url: call.url,
    method: call.method,
    headers: call.headers,
    // 传字符串，原生端照原样写进请求体
    ...(call.body !== undefined ? { data: call.body } : {}),
    responseType: 'text',
    disableRedirects: true,
    connectTimeout: NETWORK_TIMEOUT_MS,
    readTimeout: NETWORK_TIMEOUT_MS,
  });
  if (REDIRECTS.includes(response.status)) throw new Error('redirect');
  // 响应是 JSON 时原生端已经解析成对象，转回文字
  const text = typeof response.data === 'string' ? response.data : JSON.stringify(response.data) ?? '';
  if (new Blob([text]).size > NETWORK_RESPONSE_MAX_BYTES) throw new Error('too large');
  return { status: response.status, text };
}

/** 边读边数字节，超过上限就断开：响应里声明的长度不可信。 */
async function readLimited(response: Response): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks as BlobPart[]).text();
    total += value.byteLength;
    if (total > NETWORK_RESPONSE_MAX_BYTES) {
      void reader.cancel().catch(() => undefined);
      throw new Error('too large');
    }
    chunks.push(value);
  }
}

export type CustomAppProxyState = 'ok' | 'old' | 'bad-key' | 'unreachable';

/**
 * 问一下代理认不认得联网的两个约定（不跟随跳转、自己的报错带标记）。
 * 不认得的旧版会跟随跳转，登记在请求头里的密钥可能跟到别的主机，所以带着密钥的请求发出去之前先问。
 */
export async function probeCustomAppProxy(proxy: CustomAppProxySettings, signal?: AbortSignal): Promise<CustomAppProxyState> {
  try {
    const response = await fetch(proxy.url, {
      headers: { 'X-Proxy-Key': proxy.key },
      credentials: 'omit',
      cache: 'no-store',
      signal,
      __sullyHandlesFailure: true,
      __sullyMeta: CUSTOM_APP_NETWORK_META,
    } as RequestInit);
    if (!response.headers.get('x-proxy-version')) return 'old';
    return response.status === 403 ? 'bad-key' : 'ok';
  } catch {
    // 连不上就是这次探测的答案，调用方照 unreachable 处理
    return 'unreachable';
  }
}

// 问过、认得约定的代理（地址和密钥一起记），这次打开网页期间不再问
const checkedProxies = new Set<string>();

async function sendWeb(call: CustomAppNetworkCall, signal: AbortSignal): Promise<NetworkResult> {
  const proxy = activeCustomAppProxy();
  if (proxy && !checkedProxies.has(`${proxy.url}\n${proxy.key}`)) {
    const state = await probeCustomAppProxy(proxy, signal);
    if (state !== 'ok') throw new Error(state === 'old' ? 'old proxy' : 'proxy');
    checkedProxies.add(`${proxy.url}\n${proxy.key}`);
  }
  const names = Object.keys(call.headers);
  const response = await fetch(proxy ? buildMcpFetchUrl({ url: call.url, proxyUrl: proxy.url }) : call.url, {
    method: call.method,
    headers: proxy
      ? { ...call.headers, 'X-Proxy-Key': proxy.key, 'X-Proxy-Redirect': 'manual', ...(names.length ? { 'X-MCP-Forward-Headers': names.join(',') } : {}) }
      : call.headers,
    ...(call.body !== undefined ? { body: call.body } : {}),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
    signal,
    __sullyHandlesFailure: true,
    __sullyMeta: CUSTOM_APP_NETWORK_META,
  } as RequestInit);
  // 代理自己的报错（密钥不对、转发失败）不是目标服务器的回答；不跟跳转时代理把 3xx 原样交回
  if (proxy && response.headers.get('x-proxy-error')) throw new Error('proxy');
  if (proxy && REDIRECTS.includes(response.status)) throw new Error('redirect');
  return { status: response.status, text: await readLimited(response) };
}

/** 发一次请求。HTTP 非 2xx 照常返回；连不上、超时、跳转、响应太大和 App 关掉都抛 network_failed。 */
export async function sendCustomAppRequest(call: CustomAppNetworkCall, signal: AbortSignal): Promise<NetworkResult> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (signal.aborted) throw new HostApiError('network_failed');
  signal.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, NETWORK_TIMEOUT_MS);
  // 原生请求中止不了，靠这一条放开等结果的 App
  const aborted = new Promise<never>((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  try {
    return await Promise.race([Capacitor.isNativePlatform() ? sendNative(call) : sendWeb(call, controller.signal), aborted]);
  } catch (error) {
    const kind = error instanceof Error && FAILURE_KINDS.includes(error.message) ? error.message : error instanceof Error ? error.name : 'unknown';
    console.warn('[custom-app network] 请求失败', kind);
    throw new HostApiError('network_failed');
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
}
