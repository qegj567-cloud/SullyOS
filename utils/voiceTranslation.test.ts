import { afterEach, expect, it, vi } from 'vitest';
import { translateVoiceText } from './voiceTranslation';

const api = { baseUrl: 'https://voice.invalid/v1', apiKey: 'k', model: 'm' };
const translate = () => translateVoiceText(api, '翻译成中文', 'Good night.', { charId: 'c' });
afterEach(() => { vi.unstubAllGlobals(); });

it.each([
    ['断网', async () => { throw new TypeError('Failed to fetch'); }],
    ['限流', async () => new Response('{"error":{"message":"slow down"}}', { status: 429 })],
    ['服务端故障', async () => new Response('{"error":{"message":"boom"}}', { status: 502 })],
])('%s时只请求一次，错误原样抛出', async (_name, respond) => {
    const fetch = vi.fn(respond);
    vi.stubGlobal('fetch', fetch);
    await expect(translate()).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
});

it('成功时返回译文', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"choices":[{"message":{"content":"晚安。"}}]}', { headers: { 'Content-Type': 'application/json' } })));
    expect(await translate()).toBe('晚安。');
});
