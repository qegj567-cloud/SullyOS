import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FISH_AUDIO_MODEL_IDS, fetchFishAudioModels, getRefreshedFishAudioModels, isFishAudioCatalogModel,
  normalizeFishAudioModelId, parseFishAudioModels,
} from './fishAudioModels';

const modelHeader = (ids: unknown[]) => ({ in: 'header', name: 'model', schema: { type: 'string', enum: ids } });
const spec = (...parameters: unknown[]) => ({
  openapi: '3.1.0',
  paths: {
    '/model': { get: { parameters: [modelHeader(['voice-1'])] } },
    '/v1/asr': { post: { parameters: [modelHeader(['transcribe-1-pro'])] } },
    '/v1/tts': { post: { parameters } },
  },
});
const voices = { items: [{ _id: 'abcdef1234567890abcdef1234567890', title: '声音' }] };

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('鱼声合成模型目录', () => {
  it('只读取 /v1/tts 的 model 请求头，保留官方新增 ID，忽略旧别名、无效值和重复项', () => {
    const ids = parseFishAudioModels(spec(
      { ...modelHeader(['fake-1']), in: 'query' },
      { ...modelHeader(['fake-2']), name: 'reference_id' },
      modelHeader(['s1', 's2-pro', 's2.1-pro', 's2.1-pro-free', 'drama-3', 's3-pro', 's3-pro-free',
        's3-pro-free', 's4.1-pro', null, 1, {}, '', 's4/override', 'S4-PRO', 's4\nx', voices.items[0]._id]),
    ));
    expect(ids).toEqual(['s1', 's2-pro', 's2.1-pro', 'drama-3', 's3-pro', 's3-pro-free', 's4.1-pro']);
    expect(ids.slice(0, -1).sort()).toEqual([...FISH_AUDIO_MODEL_IDS].sort());
    expect(isFishAudioCatalogModel('s4.1-pro')).toBe(false);
    expect(isFishAudioCatalogModel('s4.1-pro', ids)).toBe(true);
  });

  it('旧免费设置仅在新免费型号可用时匹配，不会误选付费模型', () => {
    expect(normalizeFishAudioModelId(' \u200BS2.1-PRO-FREE ')).toBe('s3-pro-free');
    expect(isFishAudioCatalogModel('s2.1-pro-free')).toBe(true);
    const paidOnly = parseFishAudioModels(spec(modelHeader(['s2.1-pro-free', 's3-pro'])));
    expect(paidOnly).toEqual(['s3-pro']);
    expect(isFishAudioCatalogModel('s2.1-pro-free', paidOnly)).toBe(false);
    expect(isFishAudioCatalogModel('s3-pro-fre')).toBe(false);
    expect(isFishAudioCatalogModel('s3-pro', [])).toBe(false);
    for (const value of [voices.items[0]._id, 'https://fish.audio/?modelId=123', '', 's3-pro?key=123', 's3\nfree', 's'.repeat(65)]) {
      expect(normalizeFishAudioModelId(value)).toBe('');
    }
  });

  it('拒绝音色列表、重复头、失效或结构异常的目录', () => {
    const valid = modelHeader(['s3-pro']);
    for (const value of [null, voices, spec(), spec(valid, valid), spec({ ...valid, deprecated: true }),
      spec({ ...valid, schema: { type: 'number', enum: ['s3-pro'] } }),
      spec(modelHeader([])), spec(modelHeader(Array(129).fill('s3-pro')))]) {
      expect(() => parseFishAudioModels(value)).toThrow('未能识别');
    }
  });

  it('只向固定公开网址发一次匿名 GET，不传来源页、密钥或合成请求', async () => {
    const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json(spec(modelHeader(['s3-pro']))));
    vi.stubGlobal('fetch', request);
    await expect(fetchFishAudioModels()).resolves.toEqual(['s3-pro']);
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]).toEqual(['https://docs.fish.audio/api-reference/openapi.json', {
      method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      cache: 'no-store', signal: expect.any(AbortSignal),
    }]);
  });

  it('目录失败时报告原因，不用语音合成试探，也不把失败伪装成已刷新', async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(new Response('private', { status: 503 }))
      .mockResolvedValueOnce(new Response('<html>login</html>', { headers: { 'Content-Type': 'text/html' } }))
      .mockResolvedValueOnce(new Response('no-json', { headers: { 'Content-Type': 'application/json' } }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', request);
    await expect(fetchFishAudioModels()).rejects.toThrow('HTTP 503');
    await expect(fetchFishAudioModels()).rejects.toThrow('未能识别');
    await expect(fetchFishAudioModels()).rejects.toThrow('未能识别');
    await expect(fetchFishAudioModels()).rejects.toThrow('检查网络');
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('只在当前页面保存最近成功刷新的独立副本，解析、失败和取消不影响它', async () => {
    vi.resetModules();
    const catalog = await import('./fishAudioModels');
    catalog.parseFishAudioModels(spec(modelHeader(['s1'])));
    expect(catalog.getRefreshedFishAudioModels()).toBeUndefined();
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json(spec(modelHeader(['s3-pro']))))
      .mockResolvedValueOnce(Response.json(voices))
      .mockResolvedValueOnce(Response.json(spec(modelHeader(['s1']))));
    vi.stubGlobal('fetch', request);
    const result = await catalog.fetchFishAudioModels();
    result.push('s1');
    const snapshot = catalog.getRefreshedFishAudioModels();
    expect(snapshot).toEqual(['s3-pro']);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(catalog.isFishAudioCatalogModel('s3-pro-free', snapshot)).toBe(false);
    await expect(catalog.fetchFishAudioModels()).rejects.toThrow('未能识别');
    const controller = new AbortController();
    const pending = catalog.fetchFishAudioModels(controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(catalog.getRefreshedFishAudioModels()).toBe(snapshot);
  });

  it('慢请求不能把刚刚确认下线的模型加回目录', async () => {
    let finish!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn()
      .mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(Response.json(spec(modelHeader(['s3-pro'])))));
    const first = fetchFishAudioModels();
    await fetchFishAudioModels();
    finish(Response.json(spec(modelHeader(['s3-pro', 's3-pro-free']))));
    await first;
    expect(getRefreshedFishAudioModels()).toEqual(['s3-pro']);
  });

  it('刷新前可取消，刷新中可中止，超时会取消网络请求且不遗留定时器', async () => {
    vi.useFakeTimers();
    const request = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')));
    }));
    vi.stubGlobal('fetch', request);
    const controller = new AbortController();
    const pending = fetchFishAudioModels(controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(fetchFishAudioModels(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(request).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    const timedOut = expect(fetchFishAudioModels()).rejects.toThrow('超时');
    await vi.advanceTimersByTimeAsync(15_000);
    await timedOut;
    expect(request.mock.calls[1][1].signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});
