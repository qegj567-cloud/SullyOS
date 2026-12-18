// 流式调模型的宿主一侧：用假的 fetch 走真的 safeFetchJson，看 App 拿到的片段和最终正文。
// 规矩见 docs/custom-apps.md「调模型」：只给正文、思考不给；片段拼起来等于最终的 text，和非流式拿到的是同一份；
// 输出上限、空正文的错误码和非流式一致；用户的接口没开流式时照常整段要、结束前一次给完。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCustomAppHostData, visibleStreamText, type CustomAppHostState } from './hostData';
import type { CustomAppModelRequest } from './hostApi';

const sseResponse = (events: string[]) => new Response(new ReadableStream<Uint8Array>({
  start(controller) {
    const encoder = new TextEncoder();
    for (const event of events) controller.enqueue(encoder.encode(event));
    controller.close();
  },
}), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

const chunk = (delta: Record<string, unknown>, finishReason: string | null = null) =>
  `data: ${JSON.stringify({ choices: [{ delta, finish_reason: finishReason }] })}\n\n`;

let state: CustomAppHostState;
const host = () => createCustomAppHostData({ id: 'demo', name: '小测验', source: 'file' }, () => state);
const request = (onText?: (delta: string) => void): CustomAppModelRequest => ({
  purpose: { id: 'ask', label: '出题', trigger: 'user' },
  system: '',
  messages: [{ role: 'user', content: '你好' }],
  maxTokens: 300,
  includeUserProfile: false,
  includeMemory: false,
  signal: new AbortController().signal,
  ...(onText ? { onText } : {}),
});
const sentBody = (fetch: ReturnType<typeof vi.fn>) => JSON.parse(fetch.mock.calls.at(-1)![1].body);

// 正文里带一段跨片段的思考标签，另有接口字段里的思考；正文结尾有一个不是标签的「<」
const STREAM_EVENTS = [
  chunk({ role: 'assistant', reasoning_content: '先想想' }),
  chunk({ content: '<thi' }),
  chunk({ content: 'nk>想一想</th' }),
  chunk({ content: 'ink>\n' }),
  chunk({ content: '你好，' }),
  chunk({ reasoning_content: '再想想' }),
  chunk({ content: '小明 <' }),
  chunk({ content: '3 个' }, 'stop'),
  'data: [DONE]\n\n',
];
const FINAL_TEXT = '你好，小明 <3 个';

beforeEach(() => {
  state = {
    characters: [],
    userProfile: { name: '小明', avatar: '', bio: '' },
    apiConfig: { baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'model-x', stream: true } as CustomAppHostState['apiConfig'],
    apiPresets: [],
  };
});
afterEach(() => vi.unstubAllGlobals());

describe('流式调模型', () => {
  it('接口开了流式：发 stream: true，只转正文，片段拼起来等于最终正文，和非流式拿到的是同一份', async () => {
    const fetch = vi.fn(async () => sseResponse(STREAM_EVENTS));
    vi.stubGlobal('fetch', fetch);
    const parts: string[] = [];
    await expect(host().generate(request((delta) => parts.push(delta)))).resolves.toBe(FINAL_TEXT);
    expect(sentBody(fetch)).toMatchObject({ stream: true, stream_options: { include_usage: true }, max_tokens: 300 });
    expect(parts.join('')).toBe(FINAL_TEXT);
    for (const part of parts) expect(part).not.toMatch(/想|think/);
    expect(parts.length).toBeGreaterThan(1);

    // 同样的回复按非流式整包回来，最终 text 一样
    const message = { role: 'assistant', content: '<think>想一想</think>\n你好，小明 <3 个', reasoning_content: '先想想再想想' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message, finish_reason: 'stop' }] }), { headers: { 'Content-Type': 'application/json' } })));
    await expect(host().generate(request())).resolves.toBe(FINAL_TEXT);
  });

  it('不带 onText 时请求和以前一样是 stream: false', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '好' }, finish_reason: 'stop' }] }), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    await host().generate(request());
    expect(sentBody(fetch).stream).toBe(false);
    expect(sentBody(fetch).stream_options).toBeUndefined();
  });

  it('用户的接口没开流式：照常整段要，结束前一次给完', async () => {
    state.apiConfig = { ...state.apiConfig, stream: false };
    const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: ' 整段回复 ' }, finish_reason: 'stop' }] }), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    const onText = vi.fn();
    await expect(host().generate(request(onText))).resolves.toBe('整段回复');
    expect(sentBody(fetch).stream).toBe(false);
    expect(onText.mock.calls).toEqual([['整段回复']]);
  });

  it('流式里达到输出上限、没写出正文：报 output_limit，一段也不给', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      chunk({ role: 'assistant', reasoning_content: '一直在想' }),
      chunk({ content: '' }, 'length'),
      'data: [DONE]\n\n',
    ])));
    const onText = vi.fn();
    await expect(host().generate(request(onText))).rejects.toMatchObject({ code: 'output_limit' });
    expect(onText).not.toHaveBeenCalled();
  });

  it('流式里只有思考、正常结束：和非流式一样是 model_failed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([chunk({ reasoning_content: '只想不说' }, 'stop'), 'data: [DONE]\n\n'])));
    const onText = vi.fn();
    await expect(host().generate(request(onText))).rejects.toMatchObject({ code: 'model_failed' });
    expect(onText).not.toHaveBeenCalled();
  });

  it('流里中途报错：model_failed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([chunk({ content: '半句' }), 'event: error\ndata: {"error":{"message":"upstream down"}}\n\n'])));
    await expect(host().generate(request(() => {}))).rejects.toMatchObject({ code: 'model_failed' });
  });
});

describe('visibleStreamText', () => {
  it('末尾可能是思考标签开头的那一截先扣着，不是的照常给', () => {
    expect(visibleStreamText('你好 <')).toBe('你好');
    expect(visibleStreamText('你好 <thi')).toBe('你好');
    expect(visibleStreamText('你好 <thinking a="1"')).toBe('你好');
    expect(visibleStreamText('你好 <think>想')).toBe('你好');
    expect(visibleStreamText('你好 <think>想</think>呀')).toBe('你好 呀');
    expect(visibleStreamText('a < b')).toBe('a < b');
    expect(visibleStreamText('你好 <b')).toBe('你好 <b');
    expect(visibleStreamText('  你好\n')).toBe('你好');
  });
});
