// 回归守卫：
//   1. 只有用户打开的那几类小请求走中转；语音、图片、备份和用户自己的代理地址永远直连。
//   2. 中转断在半路时，下单、发评论、写笔记不能自动重发（会变成两单、两条）；查询类要自动直连。
//   3. 客户端会发往中转的路径，中转服务端的白名单都得认，否则这些功能每次都白绕一圈。
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const store = vi.hoisted(() => ({ config: {} as Record<string, unknown> }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => store.config } }));
vi.mock('./deploymentSource', async (importOriginal) => ({
  ...await importOriginal<typeof import('./deploymentSource')>(),
  detectDeploymentSource: async () => 'official',
}));
const track = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async (importOriginal) => ({ ...await importOriginal<typeof import('./analytics')>(), trackEvent: track }));

import { AMSG_RELAY_BASE, checkRelayDeployment } from './amsgRelay';
import { matchProxyRoute, withProxyRelay } from './proxyRelay';
import { relaySnapshotValue } from './proxyRelayAnalytics';

const PROXY = 'https://proxy.friedsully.com';
let seq = 0;
let token = '';
const viaRelay = (path: string) => `${AMSG_RELAY_BASE}/${token}/_proxy${path}`;
const relayError = (code: string, status = 502) => new Response('{}', { status, headers: { 'X-Amsg-Relay-Error': code } });
const mcp = (method: string, name?: string): RequestInit => ({ method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method, ...(name ? { params: { name } } : {}) }) });
const post = (body: unknown = {}): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

/** relay：中转那一跳怎么回；直连一律回 200 direct。 */
const setup = (relay: () => Response | Promise<Response>) => {
  const urls: string[] = [];
  const transport = vi.fn(async (url: RequestInfo | URL) => {
    urls.push(String(url));
    return String(url).startsWith(AMSG_RELAY_BASE) ? relay() : new Response('direct');
  });
  return { urls, send: withProxyRelay(transport as typeof fetch) };
};

beforeAll(async () => { await checkRelayDeployment(); });
beforeEach(() => {
  token = `fixture-relay-token-${String(++seq).padStart(6, '0')}`; // 每条用例换令牌，上一条的「先直连一阵」不串过来
  store.config = { relayToken: token, relayFeatures: { ordering: true, xhs: true, music: true, search: true } };
  track.mockClear();
});

describe('哪些请求走中转', () => {
  it('打开的功能走中转，地址、查询串和请求体原样带过去', async () => {
    const { urls, send } = setup(() => new Response('relay'));
    expect(await (await send(`${PROXY}/search?q=a%2Fb&count=5`, { method: 'GET' })).text()).toBe('relay');
    await send(`${PROXY}/mcp/luckin`, mcp('tools/call'));
    expect(urls).toEqual([viaRelay('/search?q=a%2Fb&count=5'), viaRelay('/mcp/luckin')]);
  });

  it('没打开、没令牌时直连；2.0 的开关不带动这几项', async () => {
    const { urls, send } = setup(() => new Response('relay'));
    store.config = { useRelay: true, relayToken: token };
    await send(`${PROXY}/netease/search`, post());
    store.config = { relayToken: '', relayFeatures: { music: true } };
    await send(`${PROXY}/netease/search`, post());
    store.config = { relayToken: token, relayFeatures: { xhs: true } };
    await send(`${PROXY}/netease/search`, post());
    expect(urls).toEqual(Array(3).fill(`${PROXY}/netease/search`));
  });

  it.each(['/webdav?url=x', '/github?url=x', '/elevenlabs/tts', '/fishaudio/tts', '/minimax/stt', '/replicate/predictions', '/weibo', '/weibo-image?url=x', '/cf-api', '/amsg-bundle', '/doubao/asr'])(
    '%s 不走中转', path => { expect(matchProxyRoute(PROXY + path, { method: 'POST', body: '{}' })).toBeNull(); });

  it('用户自己的代理地址、二进制和很大的请求体不走中转', () => {
    expect(matchProxyRoute('https://my-proxy.example.com/search?q=1')).toBeNull();
    expect(matchProxyRoute('https://proxy.friedsully.com.evil.example/search?q=1')).toBeNull();
    expect(matchProxyRoute(`${PROXY}/notion/pages`, { method: 'POST', body: new Blob(['x']) })).toBeNull();
    expect(matchProxyRoute(`${PROXY}/notion/pages`, { method: 'POST', body: 'x'.repeat(600_000) })).toBeNull();
  });

  it('客户端会发的路径，中转服务端的白名单都认', () => {
    const source = readFileSync('infra/amsg-relay/relay.py', 'utf8').match(/^PROXY_PATH_ALLOWLIST = re\.compile\(r"(.+)"\)\s*$/m)?.[1];
    const allowed = new RegExp(source || '(?!)');
    const music = readFileSync('context/MusicContext.tsx', 'utf8') + readFileSync('apps/MusicApp.tsx', 'utf8');
    const netease = [...music.matchAll(/musicApi\.(?:call|_raw)\([\w.]+, *'(\/[a-z_/]+)'/g)].map(m => `/netease${m[1]}`);
    expect(netease.length).toBeGreaterThan(10);
    const paths = [
      ...netease, '/mcp/mcd', '/mcp/luckin', '/search', '/news', '/expand-url', '/fetch-webpage',
      '/notion/database/abc-123', '/notion/pages', '/notion/query', '/notion/blocks/abc-123',
      '/feishu/token', '/feishu/bitable/app/tables', '/feishu/bitable/app/tbl/records', '/feishu/bitable/app/tbl/records/search',
      ...['health', 'check-login', 'search', 'list-feeds', 'get-feed-detail', 'publish', 'post-comment', 'reply-comment',
        'like-feed', 'favorite-feed', 'user-profile', 'xhs-experimental-comments'].map(name => `/api/${name}`),
    ];
    for (const path of paths) {
      expect(matchProxyRoute(PROXY + path, post()), path).not.toBeNull();
      expect(allowed.test(path), path).toBe(true);
    }
    for (const path of ['/webdav', '/github', '/elevenlabs/tts', '/weibo-image', '/cf-api']) expect(allowed.test(path), path).toBe(false);
  });
});

const WRITES: [string, RequestInit][] = [
  ['/mcp/luckin', mcp('tools/call', 'createOrder')], ['/mcp/mcd', mcp('tools/call', 'create-order')],
  ['/mcp/mcd', mcp('tools/call', 'auto-bind-coupons')], ['/mcp/mcd', mcp('tools/call', 'some-new-tool')], ['/mcp/luckin', mcp('tools/call')],
  ['/api/post-comment', post()], ['/api/publish', post()], ['/api/like-feed', post()],
  ['/netease/captcha/sent', post()], ['/netease/login/cellphone', post()], ['/netease/like', post()],
  ['/notion/pages', post()], ['/feishu/bitable/app/tbl/records', post()],
];
const READS: [string, RequestInit][] = [
  ['/mcp/luckin', mcp('tools/list')], ['/mcp/luckin', mcp('tools/call', 'queryShopList')], ['/mcp/luckin', mcp('tools/call', 'previewOrder')],
  ['/mcp/mcd', mcp('tools/call', 'calculate-price')], ['/mcp/mcd', mcp('tools/call', 'delivery-query-stores')],
  ['/api/search', post()], ['/netease/song/url', post()],
  ['/notion/query', post()], ['/feishu/bitable/app/tbl/records/search', post()], ['/search?q=1', {}],
];

describe('中转走不通时', () => {
  it.each(WRITES)('%s 断在半路不重发', async (path, init) => {
    const thrown = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    await expect(thrown.send(PROXY + path, init)).rejects.toThrow('可能已经提交');
    expect(thrown.urls).toEqual([viaRelay(path)]);
    // 失败过一次后先直连一阵，用户自己再点一次就能走通
    expect(await (await thrown.send(PROXY + path, init)).text()).toBe('direct');

    token = `${token}x`; store.config = { ...store.config, relayToken: token };
    const interrupted = setup(() => relayError('upstream_interrupted'));
    await expect(interrupted.send(PROXY + path, init)).rejects.toThrow('可能已经提交');
    expect(interrupted.urls).toEqual([viaRelay(path)]);
  });

  it.each(WRITES)('%s 还没送出去就被退回时改走直连', async (path, init) => {
    for (const code of ['invalid_token', 'quota_exceeded', 'rate_limited', 'not_relayable', 'upstream_unreachable']) {
      token = `${token}x`; store.config = { ...store.config, relayToken: token };
      const { urls, send } = setup(() => relayError(code, 429));
      expect(await (await send(PROXY + path, init)).text()).toBe('direct');
      expect(urls, code).toEqual([viaRelay(path), PROXY + path]);
    }
  });

  it.each(READS)('%s 自动改走直连', async (path, init) => {
    const { urls, send } = setup(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(await (await send(PROXY + path, init)).text()).toBe('direct');
    expect(urls).toEqual([viaRelay(path), PROXY + path]);
  });

  /** 中转那一跳一直不回，只有被掐断才报错。 */
  const hang = () => {
    const urls: string[] = [];
    const send = withProxyRelay((async (url: string, init: RequestInit) => {
      urls.push(url);
      if (!url.startsWith(AMSG_RELAY_BASE)) return new Response('direct');
      return new Promise<Response>((_ok, fail) => init.signal!.addEventListener('abort', () => fail(init.signal!.reason)));
    }) as typeof fetch);
    return { urls, send };
  };

  it('中转一直不回时查询类到点改直连，慢网页多等一会儿，下单类不设这个时限', async () => {
    vi.useFakeTimers();
    try {
      const { send } = hang();
      const state: Record<string, string> = {};
      const watch = (name: string, request: Promise<Response>) => void request.then(async r => { state[name] = await r.text(); }, () => { state[name] = 'error'; });
      watch('order', send(`${PROXY}/mcp/mcd`, mcp('tools/call', 'create-order')));
      watch('expand', send(`${PROXY}/expand-url`, post()));
      watch('music', send(`${PROXY}/netease/search`, post()));
      watch('page', send(`${PROXY}/fetch-webpage`, post()));
      await vi.advanceTimersByTimeAsync(9_000); // 展开短链的调用方自己只等 12 秒
      expect(state).toEqual({ expand: 'direct' });
      await vi.advanceTimersByTimeAsync(20_000); // 主代理抓一个网页最长 28 秒，别当成中转坏了
      expect(state).toEqual({ expand: 'direct', music: 'direct' });
      await vi.advanceTimersByTimeAsync(15_000);
      expect(state).toEqual({ expand: 'direct', music: 'direct', page: 'direct' });
    } finally { vi.useRealTimers(); }
  });

  it('一个功能走不通只停它自己；调用方自带的时限到了也算走不通', async () => {
    const { urls, send } = hang();
    const controller = new AbortController();
    const request = send(`${PROXY}/api/search`, { ...post(), signal: controller.signal });
    await vi.waitFor(() => expect(urls).toHaveLength(1));
    controller.abort(new DOMException('signal timed out', 'TimeoutError'));
    await expect(request).rejects.toMatchObject({ name: 'TimeoutError' });
    await send(`${PROXY}/api/search`, post());
    expect(urls[1]).toBe(`${PROXY}/api/search`);
    const other = setup(() => new Response('relay'));
    expect(await (await other.send(`${PROXY}/netease/search`, post())).text()).toBe('relay');
  });

  it('查询类的正文断在半截也改直连，不交出残缺结果', async () => {
    const { urls, send } = setup(() => new Response(new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode('{"lrc":')); c.error(new TypeError('network error')); },
    })));
    expect(await (await send(`${PROXY}/netease/lyric`, post())).text()).toBe('direct');
    expect(urls).toHaveLength(2);
  });

  it('经中转回来的状态码和响应头原样保留', async () => {
    const { send } = setup(() => new Response('{"error":"x"}', { status: 401, headers: { 'Mcp-Session-Id': 's1' } }));
    const response = await send(`${PROXY}/mcp/luckin`, mcp('initialize'));
    expect([response.status, response.headers.get('Mcp-Session-Id'), await response.text()]).toEqual([401, 's1', '{"error":"x"}']);
  });

  it('本机配置一直读不出来时直连，不拖住请求', async () => {
    vi.useFakeTimers();
    try {
      store.config = new Promise(() => {}) as never;
      const { send } = setup(() => new Response('relay'));
      const request = send(`${PROXY}/search?q=1`);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await (await request).text()).toBe('direct');
    } finally { vi.useRealTimers(); }
  });

  it('调用方自己取消时照样报取消，不改直连也不当成中转故障', async () => {
    const controller = new AbortController();
    const { urls, send } = setup(() => { controller.abort(); return Promise.reject(controller.signal.reason); });
    await expect(send(`${PROXY}/search?q=1`, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(urls).toEqual([viaRelay('/search?q=1')]);
    const next = setup(() => new Response('relay'));
    expect(await (await next.send(`${PROXY}/search?q=1`)).text()).toBe('relay');
  });
});

describe('埋点只报固定字面量', () => {
  it('切到后台时按功能和线路各报一次档位，搜索词、令牌和地址不进上报', async () => {
    vi.resetModules();
    const listeners: (() => void)[] = [];
    vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener: (_type: string, fn: () => void) => listeners.push(fn) });
    try {
      const relay = await import('./amsgRelay');
      await relay.checkRelayDeployment();
      const { withProxyRelay: fresh } = await import('./proxyRelay');
      const send = fresh((async (url: string) => url.startsWith(AMSG_RELAY_BASE) ? relayError('quota_exceeded', 429) : new Response('ok')) as typeof fetch);
      await send(`${PROXY}/search?q=SECRET-WORD`);
      listeners.forEach(fn => fn());
      listeners.forEach(fn => fn()); // 档位没变不重报
      expect(track.mock.calls).toEqual([['本次会话代理线路', {
        功能: '搜索与笔记', 线路: '中转', 次数: '1-10', 失败占比: '全部', 最近失败原因: '限额', 典型用时: '1秒内',
      }]]);
    } finally { vi.unstubAllGlobals(); }
  });

  it('快照只分五档，不带令牌', () => {
    expect(relaySnapshotValue({})).toBe('没开');
    expect(relaySnapshotValue({ useRelay: true })).toBe('开了没令牌');
    expect(relaySnapshotValue({ useRelay: true, relayToken: 'SECRET' })).toBe('仅2.0');
    expect(relaySnapshotValue({ relayToken: 'SECRET', relayFeatures: { music: true, xhs: false } })).toBe('仅其他功能');
    expect(relaySnapshotValue({ useRelay: true, relayToken: 'SECRET', relayFeatures: { music: true } })).toBe('都有');
  });
});
