import { afterEach, expect, it, vi } from 'vitest';
import { safeFetchJson } from './safeApi';

const URL = 'https://example.test/v1/chat/completions';
const chunk = (text: string, finish: string | null = null) => new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: finish }] })}\n\n`);
/** 响应头立刻到，正文按给定的秒数逐段到；信号中止时和真的 fetch 一样断掉。 */
const stream = (chunks: [atSeconds: number, text: string, finish?: string][], close = true) =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => new Response(new ReadableStream({
        start(controller) {
            for (const [at, text, finish] of chunks) setTimeout(() => {
                controller.enqueue(chunk(text, finish));
                if (finish && close) controller.close();
            }, at * 1000);
            init?.signal?.addEventListener('abort', () => controller.error(init.signal!.reason), { once: true });
        },
    }), { headers: { 'Content-Type': 'text/event-stream' } }));

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it.each([undefined, {}])('流式正文一直在出字就不按总时长掐断（带回调：%o）', async hooks => {
    vi.useFakeTimers();
    stream([[1, '慢'], [100, '慢'], [250, '写'], [400, '完', 'stop']]);
    const task = safeFetchJson(URL, { method: 'POST', body: '{"stream":true}' }, 0, 30_000, undefined, hooks);
    await vi.advanceTimersByTimeAsync(400_000);
    expect((await task).choices[0].message.content).toBe('慢慢写完');
});

it.each([undefined, {}])('流式正文中途卡死，三分钟没有新数据按超时失败，不重发（带回调：%o）', async hooks => {
    vi.useFakeTimers();
    const transport = stream([[1, '半句']]);
    const task = safeFetchJson(URL, { method: 'POST', body: '{"stream":true}' }, 0, 30_000, undefined, hooks);
    const failed = expect(task).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(181_001);
    await failed;
    expect(transport).toHaveBeenCalledTimes(1);
});
