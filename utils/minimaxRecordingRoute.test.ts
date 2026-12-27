import { afterEach, expect, it, vi } from 'vitest';
import { minimaxFetch, setMinimaxRegion } from './minimaxEndpoint';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
const path = '/api/minimax/music';
const init = { method: 'POST', body: '{}', headers: { 'X-MiniMax-API-Key': 'test', Authorization: 'Bearer test' } };
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  setMinimaxRegion('domestic');
});

it.each([404, 405, 502, 504])('开发代理返回 HTML %d 时只发一次录制请求', async status => {
  vi.stubEnv('DEV', true);
  const fetcher = vi.fn(async (_url: string) => new Response('<html>error</html>', { status, headers: { 'Content-Type': 'text/html' } }));
  vi.stubGlobal('fetch', fetcher);
  expect((await minimaxFetch(path, init)).status).toBe(status);
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0][0]).toBe(path);
});

it('网络失败不重发，非录制接口仍可按旧规则回退', async () => {
  vi.stubEnv('DEV', true);
  const fetcher = vi.fn().mockRejectedValue(new TypeError('network'));
  vi.stubGlobal('fetch', fetcher);
  await expect(minimaxFetch(path, init)).rejects.toThrow('network');
  expect(fetcher).toHaveBeenCalledOnce();
  await expect(minimaxFetch('/api/minimax/t2a', init)).rejects.toThrow('network');
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('生产构建按所选地区直连，保留中断信号并移除代理专用头', async () => {
  vi.stubEnv('DEV', false);
  setMinimaxRegion('overseas');
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ base_resp: { status_code: 2153 } }));
  vi.stubGlobal('fetch', fetcher);
  const { signal } = new AbortController();
  await minimaxFetch(path, { ...init, signal });
  expect(fetcher).toHaveBeenCalledOnce();
  const [url, request] = fetcher.mock.calls[0];
  expect(url).toBe('https://api.minimax.io/v1/music_generation');
  expect(request.signal).toBe(signal);
  expect(request.headers).toEqual({ authorization: 'Bearer test' });
});
