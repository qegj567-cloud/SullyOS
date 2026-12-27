import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import proxyWorker from '../../worker/mcp-proxy/worker.js';
import type { ProvisionProgress } from '../cfProvision';
import { NETWORK_PROXY_SCRIPT_NAME, deployNetworkProxy } from './proxyDeploy';

const TOKEN = 'cfut_fixture-token';
const PROXY_URL = 'https://sullyos-proxy.fixture.workers.dev';

type Handler = (method: string, path: string) => { status?: number; payload: unknown } | undefined;
type Probe = (request: Request, key: string) => Promise<Response> | Response;

/** 假的 Cloudflare：/cf-api 按路径给回应，workers.dev 默认跑真的代理代码，密钥用上传时带的那把。 */
const stubCloudflare = ({ cf, probe }: { cf?: Handler; probe?: Probe } = {}) => {
  const calls: string[] = [];
  const probes: Array<{ key: string | null; handlesFailure?: boolean }> = [];
  const upload: { metadata?: any; code?: string } = {};
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit & { __sullyHandlesFailure?: boolean } = {}) => {
    const url = new URL(input);
    if (url.origin === PROXY_URL) {
      const request = new Request(input, { headers: init.headers });
      probes.push({ key: request.headers.get('x-proxy-key'), handlesFailure: init.__sullyHandlesFailure });
      const key = upload.metadata.bindings[0].text;
      return probe ? probe(request, key) : proxyWorker.fetch(request, { PROXY_KEY: key });
    }
    const path = url.searchParams.get('path');
    if (!path) return Response.json({ ok: true, relay: 'cf-api' });

    const method = (init.headers as Record<string, string>)['X-CF-Method'];
    calls.push(`${method} ${path}`);
    if (init.body instanceof FormData) {
      upload.metadata = JSON.parse(await (init.body.get('metadata') as Blob).text());
      upload.code = await (init.body.get(upload.metadata.main_module) as Blob).text();
    }
    const custom = cf?.(method, path);
    if (custom) return Response.json(custom.payload, { status: custom.status ?? 200 });
    const result = path === '/user/tokens/verify' ? { status: 'active' }
      : path.startsWith('/accounts?') ? [{ id: 'acc-1', name: '小明的账号' }]
      : path === '/accounts/acc-1/workers/subdomain' ? { subdomain: 'fixture' }
      : {};
    return Response.json({ success: true, result });
  }));
  return { calls, probes, upload };
};

/** 等待地址生效那段靠定时器，推着假时钟走完。 */
const deploy = async (input: Partial<Parameters<typeof deployNetworkProxy>[0]> = {}) => {
  const pending = deployNetworkProxy({ token: TOKEN, ...input });
  pending.catch(() => {});
  await vi.advanceTimersByTimeAsync(120_000);
  return pending;
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('deployNetworkProxy', () => {
  it('装好后返回地址和密钥，密钥随脚本同一次上传，不带数据库、定时和 Durable Object', async () => {
    const { calls, probes, upload } = stubCloudflare();
    const progress: ProvisionProgress[] = [];

    const result = await deploy({ onProgress: (p) => progress.push(p) });

    expect(result).toEqual({ ok: true, url: PROXY_URL, key: expect.stringMatching(/^[0-9a-f]{64}$/) });
    if (!result.ok) return;
    expect(upload.metadata.bindings).toEqual([{ type: 'secret_text', name: 'PROXY_KEY', text: result.key }]);
    expect(upload.metadata).not.toHaveProperty('migrations');
    expect(upload.code).toContain('env.PROXY_KEY');
    // 完整清单：没有建库、没有 schedules、没有单独写 secrets
    expect(calls).toEqual([
      'GET /user/tokens/verify',
      'GET /accounts?per_page=50',
      'GET /accounts/acc-1/workers/scripts',
      'GET /accounts/acc-1/workers/subdomain',
      `PUT /accounts/acc-1/workers/scripts/${NETWORK_PROXY_SCRIPT_NAME}`,
      `POST /accounts/acc-1/workers/scripts/${NETWORK_PROXY_SCRIPT_NAME}/subdomain`,
    ]);
    // 两轮都对才算，每轮先不带密钥再带密钥；期望中的 403 / 400 不弹全局报错
    expect(probes.map((p) => p.key)).toEqual([null, result.key, null, result.key]);
    expect(probes.every((p) => p.handlesFailure)).toBe(true);
    expect(progress.map((p) => p.step)).toEqual([
      'relay', 'token', 'account', 'subdomain', 'upload', 'expose', 'expose', 'done',
    ]);
  });

  it('令牌无效时停在校验，什么都不上传', async () => {
    const { calls } = stubCloudflare({
      cf: () => ({ status: 401, payload: { success: false, errors: [{ code: 1000, message: 'Invalid API Token' }] } }),
    });

    const result = await deploy();

    expect(result).toMatchObject({ ok: false, code: 'TOKEN_INVALID' });
    expect(calls).toEqual(['GET /user/tokens/verify']);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it('混进请求头装不下的字符时不发请求，也不把令牌写进报错', async () => {
    const { calls } = stubCloudflare();

    const result = await deploy({ token: `${TOKEN} 令牌` });

    expect(result).toMatchObject({ ok: false, code: 'TOKEN_INVALID' });
    expect(calls).toEqual([]);
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it('多个账号能用时交给界面选，选定后只动那一个', async () => {
    const accounts = [{ id: 'acc-1', name: '甲' }, { id: 'acc-2', name: '乙' }];
    const { calls } = stubCloudflare({
      cf: (_method, path) => (path.startsWith('/accounts?') ? { payload: { success: true, result: accounts } } : undefined),
    });

    expect(await deploy()).toMatchObject({ ok: false, code: 'ACCOUNT_AMBIGUOUS', accounts });
    calls.length = 0;
    expect(await deploy({ accountId: 'acc-1' })).toMatchObject({ ok: true });
    expect(calls.some((c) => c.includes('acc-2'))).toBe(false);
  });

  it('上传失败时报错里没有令牌和密钥', async () => {
    const { upload } = stubCloudflare({
      cf: (method) => (method === 'PUT'
        ? { status: 400, payload: { success: false, errors: [{ code: 10037, message: 'workers limit reached' }] } }
        : undefined),
    });

    const result = await deploy();

    expect(result).toMatchObject({ ok: false, code: 'UPLOAD_FAILED' });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(JSON.stringify(result)).not.toContain(upload.metadata.bindings[0].text);
  });

  it.each<[string, Probe]>([
    ['没密钥也放行（密钥没写进去）', (request) => proxyWorker.fetch(request, {})],
    ['带了密钥仍是 403（还是旧版本在回应）', (request) => proxyWorker.fetch(request, { PROXY_KEY: 'old' })],
    ['Cloudflare 的 404 占位页', () => new Response('<html></html>', { status: 404 })],
    ['连不上', () => { throw new TypeError('Failed to fetch'); }],
  ])('探测不算成功：%s', async (_name, probe) => {
    const { upload } = stubCloudflare({ probe });
    const onUploaded = vi.fn();

    const result = await deploy({ onUploaded });

    expect(result).toMatchObject({ ok: false, code: 'NETWORK' });
    // 线上已经换成新密钥，探测没成功也要把它交出去
    expect(onUploaded).toHaveBeenCalledWith({ url: expect.stringContaining(NETWORK_PROXY_SCRIPT_NAME), key: upload.metadata.bindings[0].text });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
    expect(JSON.stringify(result)).not.toContain(upload.metadata.bindings[0].text);
  });

  it('地址断续生效时，中间断一次要重新数两轮', async () => {
    let round = 0;
    const { probes } = stubCloudflare({
      probe: (request, key) => {
        if (!request.headers.get('x-proxy-key')) round += 1;
        return round === 2 ? new Response('', { status: 404 }) : proxyWorker.fetch(request, { PROXY_KEY: key });
      },
    });

    expect(await deploy()).toMatchObject({ ok: true });
    // 第 1 轮对、第 2 轮断、第 3 和第 4 轮对
    expect(round).toBe(4);
    expect(probes).toHaveLength(7);
  });

  it('等待期间取消就抛 AbortError，不再往下走', async () => {
    const controller = new AbortController();
    stubCloudflare({ probe: () => { controller.abort(); throw new TypeError('Failed to fetch'); } });

    await expect(deploy({ signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('代理 Worker 给联网请求的两个约定', () => {
  const env = { PROXY_KEY: 'k' };
  const ask = (headers: Record<string, string>, query = '?target=https%3A%2F%2Fapi.example.com%2Fa') =>
    (proxyWorker as { fetch: (request: Request, env: unknown) => Promise<Response> }).fetch(new Request(`https://p.example/${query}`, { headers }), env);

  it('带 X-Proxy-Redirect: manual 时不跟随跳转，这个头不转给目标', async () => {
    const upstream = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(null, { status: 302, headers: { Location: 'https://elsewhere.example/' } }));
    vi.stubGlobal('fetch', upstream);
    const response = await ask({ 'X-Proxy-Key': 'k', 'X-Proxy-Redirect': 'manual', 'X-MCP-Forward-Headers': 'X-Proxy-Redirect' });
    expect(response.status).toBe(302);
    expect(response.headers.get('x-proxy-error')).toBeNull();
    const init = upstream.mock.calls[0][1]!;
    expect(init.redirect).toBe('manual');
    expect(new Headers(init.headers).has('x-proxy-redirect')).toBe(false);
    await ask({ 'X-Proxy-Key': 'k' });
    expect(upstream.mock.calls[1][1]!.redirect).toBe('follow');
    vi.unstubAllGlobals();
  });

  it('代理自己的报错带 X-Proxy-Error', async () => {
    expect((await ask({})).headers.get('x-proxy-error')).toBe('1');
    expect((await ask({ 'X-Proxy-Key': 'k' }, '')).headers.get('x-proxy-error')).toBe('1');
  });
});
