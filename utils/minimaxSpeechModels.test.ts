import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchMiniMaxSpeechModels, MINIMAX_SPEECH_MODEL_IDS, parseMiniMaxSpeechModels,
} from './minimaxSpeechModels';
import { fetchSpeechModelCatalog } from './speechModelCatalog';

const schema = (ids: unknown[], type = 'string') => ({ properties: { model: { type, enum: ids } } });
const spec = (ids: unknown[], type?: string) => ({
  openapi: '3.1.0',
  components: {
    schemas: { T2aV2Req: schema(ids, type), Voice: schema(['speech-999-hd']), T2aV2Resp: schema(['speech-999-turbo']) },
  },
});

afterEach(() => vi.unstubAllGlobals());

describe('MiniMax 合成模型目录', () => {
  it('只识别 T2aV2Req 的模型枚举，保留新版本和带前导零的旧型号', () => {
    const current = [
      'speech-2.8-hd', 'speech-2.8-turbo', 'speech-2.6-hd', 'speech-2.6-turbo',
      'speech-02-hd', 'speech-02-turbo', 'speech-01-hd', 'speech-01-turbo',
    ];
    expect(MINIMAX_SPEECH_MODEL_IDS).toEqual(current);
    expect(parseMiniMaxSpeechModels(spec([
      ...current, 'speech-3.1-hd', 'speech-02-hd', 'speech-3.1-hd', null, 2, '',
      'asr-1.0', 'music-2.8', 'voice-01', 's3-pro', 'speech-01/unsafe', 'speech-2.8-hd?key', 'speech-3\nbad',
    ]))).toEqual([...current, 'speech-3.1-hd']);
  });

  it('音色列表、其它请求和失效目录不能代替可用的模型列表', () => {
    for (const input of [null, { system_voice: [{ voice_id: 'voice-1' }] }, spec([]), spec(['s3-pro']),
      spec(['speech-2.8-hd'], 'number'), spec(Array(129).fill('speech-2.8-hd'))]) {
      expect(() => parseMiniMaxSpeechModels(input)).toThrow('未能识别MiniMax');
    }
  });

  it.each([
    [undefined, 'cn'], ['domestic', 'cn'], ['overseas', 'io'],
  ] as const)('按区域 %s 只访问对应官网一次，不携带密钥或来源页', async (region, suffix) => {
    const request = vi.fn(async (_url: string, _init: RequestInit) => Response.json(spec(['speech-2.8-turbo'])));
    vi.stubGlobal('fetch', request);
    await expect(fetchMiniMaxSpeechModels(region)).resolves.toEqual(['speech-2.8-turbo']);
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]).toEqual([
      'https://platform.minimax.' + suffix + '/docs/api-reference/speech/t2a/api/openapi.json',
      { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
        cache: 'no-store', signal: expect.any(AbortSignal) },
    ]);
  });

  it('失败不跨站重试，开始前取消和自定义地址都不发请求', async () => {
    const request = vi.fn(async () => new Response('private', { status: 503 }));
    vi.stubGlobal('fetch', request);
    await expect(fetchMiniMaxSpeechModels('overseas')).rejects.toThrow('HTTP 503');
    const controller = new AbortController();
    controller.abort();
    await expect(fetchMiniMaxSpeechModels('domestic', controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await expect(fetchSpeechModelCatalog('https://example.com' as never, parseMiniMaxSpeechModels)).rejects.toThrow('地址无效');
    expect(request).toHaveBeenCalledOnce();
  });
});
