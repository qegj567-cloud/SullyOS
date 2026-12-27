import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, Message, UserProfile, VisionApiConfig } from '../types';
import { ChatPrompts } from './chatPrompts';
import { DB } from './db';
import { describeImageWithVisionApi, materializeVisionDescriptions, visionApiConfigFromPreset } from './visionApi';

const config: VisionApiConfig = {
  enabled: true,
  baseUrl: 'https://vision.example.com/v1',
  apiKey: 'vision-key',
  model: 'vision-model',
};

const image = 'data:image/jpeg;base64,AAAA';

const message = (id: number): Message => ({
  id,
  charId: 'char-1',
  role: 'user',
  type: 'image',
  content: image,
  timestamp: 1_700_000_000_000 + id,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('independent vision API', () => {
  it('binds a generic model preset into vision by presetId without carrying unrelated main-model temperature', () => {
    const bound = visionApiConfigFromPreset({
      id: 'preset-1',
      name: '视觉模型',
      config: {
        baseUrl: ' https://vision.example.com/v1/// ',
        apiKey: '\u200Bvision-key\u2060',
        model: ' vision-model ',
        stream: true,
        temperature: 1.2,
      },
    });
    expect(bound).toMatchObject({
      ...config,
      presetId: 'preset-1',
    });
    expect(bound.presetFp).toBeTruthy();
    expect(bound.temperature).toBeUndefined();
  });

  it('recognizes identical image data once, writes both message caches, then reuses them', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '一只黑猫坐在窗边，窗外正在下雨。' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const updateSpy = vi.spyOn(DB, 'updateMessageMetadata').mockResolvedValue(undefined);

    const prepared = await materializeVisionDescriptions([message(1), message(2)], config);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(prepared.map(item => item.metadata?.visionDescription)).toEqual([
      '一只黑猫坐在窗边，窗外正在下雨。',
      '一只黑猫坐在窗边，窗外正在下雨。',
    ]);

    await materializeVisionDescriptions(prepared, config);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('识图 API 设了推理强度就带上，没设时请求体没有这个字段', async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '一只黑猫。' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const bodyWith = async (extra: Partial<VisionApiConfig>) => {
      await describeImageWithVisionApi(image, { ...config, ...extra });
      return JSON.parse(fetchMock.mock.lastCall![1].body);
    };
    const plain = await bodyWith({});
    expect(plain).not.toHaveProperty('reasoning_effort');
    expect(await bodyWith({ reasoningEffort: 'medium' })).toEqual({ ...plain, reasoning_effort: 'medium' });
  });

  it('描述写回失败只是缓存没存上：本轮照常带上描述，不报错', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '一只黑猫。' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })));
    vi.spyOn(DB, 'updateMessageMetadata').mockRejectedValue(new Error('QuotaExceededError'));
    const errorLog = vi.spyOn(console, 'error');
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    const prepared = await materializeVisionDescriptions([message(1)], config);

    expect(prepared[0].metadata?.visionDescription).toBe('一只黑猫。');
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('feeds the main model a text placeholder instead of image_url when enabled', () => {
    const described = {
      ...message(3),
      metadata: { visionDescription: '一张写着「周五见」的聊天截图。' },
    };
    const { apiMessages } = ChatPrompts.buildMessageHistory(
      [described],
      10,
      { id: 'char-1', name: 'Sully' } as CharacterProfile,
      { name: 'User' } as UserProfile,
      [],
      undefined,
      { useVisionDescriptions: true },
    );

    expect(typeof apiMessages[0].content).toBe('string');
    expect(apiMessages[0].content).toContain('[图片：一张写着「周五见」的聊天截图。]');
    expect(JSON.stringify(apiMessages)).not.toContain('image_url');
    expect(JSON.stringify(apiMessages)).not.toContain('data:image');
  });

  it('keeps the legacy multimodal payload when vision API is not selected', () => {
    const described = {
      ...message(4),
      metadata: { visionDescription: '旧缓存不应在关闭时改变原逻辑' },
    };
    const { apiMessages } = ChatPrompts.buildMessageHistory(
      [described],
      10,
      { id: 'char-1', name: 'Sully' } as CharacterProfile,
      { name: 'User' } as UserProfile,
      [],
    );

    expect(Array.isArray(apiMessages[0].content)).toBe(true);
    expect(JSON.stringify(apiMessages)).toContain('image_url');
    expect(JSON.stringify(apiMessages)).toContain(image);
  });
});

// 识图上限写死、设置里调不了：达到上限没写出描述时报短版文案，不指向设置
describe('vision output limit', () => {
  it('达到输出上限没有描述时，报上限太小并请用户反馈', async () => {
    const { describeImageWithVisionApi } = await import('./visionApi');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ choices: [{ message: { content: '', reasoning_content: '在看图' }, finish_reason: 'length' }] }),
      { headers: { 'content-type': 'application/json' } },
    )));
    const error = await describeImageWithVisionApi('data:image/jpeg;base64,BBBB', config).catch(e => e);
    expect(error.message).toContain('输出上限（max_tokens）太小（本次为 4000）');
    expect(error.message).toContain('请向我们反馈');
  });
});

// 识图和对话同一条规则：断网、网关超时说明不了上游有没有生成，只发一次；测试连接要看这一次的真实结果，忙也不重发
describe('vision request retries', () => {
  const failing = (make: () => Response | Promise<Response>) => vi.fn(async () => make());

  it.each([
    ['自定义 App 遇到 504', undefined, () => new Response('timeout', { status: 504 })],
    ['自定义 App 断网', undefined, () => Promise.reject(new TypeError('Failed to fetch'))],
    ['测试连接遇到 503', { purpose: '测试连接' }, () => new Response('busy', { status: 503 })],
  ])('%s只发一次', async (_name, meta, make) => {
    const { describeImageWithVisionApi } = await import('./visionApi');
    const fetch = failing(make);
    vi.stubGlobal('fetch', fetch);
    await expect(describeImageWithVisionApi('data:image/jpeg;base64,CCCC', config, meta, meta ? undefined : { prompt: '这是什么' })).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('逐张识图遇到服务商一直忙', () => {
  const sticker = (id: number): Message => ({ ...message(id), type: 'emoji', content: `data:image/png;base64,STICKER${id}` });
  // 自动重试要等约 2 秒、5 秒，测试里不真等
  const skipWaits = () => {
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => real(fn, ms! >= 2000 && ms! <= 8000 ? 0 : ms)) as any);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  };

  it('一张表情重试用尽仍是忙，剩下的留到下一轮，本轮按名称发送', async () => {
    skipWaits();
    const fetch = vi.fn(async () => new Response('busy', { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const rows = [1, 2, 3].map(sticker);
    expect(await materializeVisionDescriptions(rows, config, undefined, true)).toEqual(rows);
    expect(fetch).toHaveBeenCalledTimes(3);
    // 按名称发送就是兜底，不亮「查看报错」
    expect((fetch.mock.calls as unknown[][]).every(([, init]) => (init as { __sullyShownInPlace?: boolean }).__sullyShownInPlace)).toBe(true);
    // 后面还有普通图片：照旧让这一轮报错，但不再发请求
    fetch.mockClear();
    await expect(materializeVisionDescriptions([sticker(1), message(2)], config, undefined, true)).rejects.toMatchObject({ httpStatus: 503 });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('表情自己的问题只影响那一张，后面的照常识别', async () => {
    skipWaits();
    const fetch = vi.fn().mockResolvedValueOnce(new Response('bad image', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: '一只猫' } }] })));
    vi.stubGlobal('fetch', fetch);
    vi.spyOn(DB, 'updateMessageMetadata').mockResolvedValue(undefined as any);
    const result = await materializeVisionDescriptions([1, 2].map(sticker), config, undefined, true);
    expect(result.map(row => row.metadata?.visionDescription)).toEqual([undefined, '一只猫']);
  });

  it('停止后不再识别剩下的', async () => {
    const stop = new AbortController();
    const fetch = vi.fn(async () => { stop.abort(); throw stop.signal.reason; });
    vi.stubGlobal('fetch', fetch);
    await expect(materializeVisionDescriptions([1, 2, 3].map(sticker), config, undefined, true, stop.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
