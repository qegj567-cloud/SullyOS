import { afterEach, expect, it, vi } from 'vitest';
import { safeFetchJson } from './safeApi';
afterEach(() => vi.restoreAllMocks());
it('归档收到响应头后正文卡住也会超时，同次生成只请求一次', async () => {
  vi.useFakeTimers();
  try {
    const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) =>
      new Response(new ReadableStream({ start(controller) {
        init!.signal!.addEventListener('abort', () => controller.error(init!.signal!.reason), { once: true });
      } })));
    const task = safeFetchJson('https://example.test/v1/chat/completions', { __sullyTimeoutIncludesBody: true }, 0, 30_000);
    const assertion = expect(task).rejects.toThrow('归档提取请求超时');
    await vi.advanceTimersByTimeAsync(30_001);
    await assertion;
    expect(transport).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});
it('detaches each completed request from a long-running session after success or failure', async () => {
  const { signal } = new AbortController();
  const add = vi.spyOn(signal, 'addEventListener');
  const remove = vi.spyOn(signal, 'removeEventListener');
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response('{"ok":true}'))
    .mockRejectedValueOnce(new TypeError('offline'));
  const request = () => safeFetchJson('https://example.test/video', { signal }, 0, 30_000);
  await expect(request()).resolves.toMatchObject({ok: true});
  await expect(request()).rejects.toThrow('offline');
  expect(add).toHaveBeenCalledTimes(2);
  expect(remove.mock.calls).toEqual(add.mock.calls.map(([event, listener]) => [event, listener]));
});
it.each([false, true])('keeps the caller cancellation reason with timeout wrapping (already stopped: %s)', async alreadyStopped => {
  const controller = new AbortController();
  const reason = new DOMException('同行已停止：识别到新的语音输入', 'AbortError');
  let started!: () => void;
  const ready = new Promise<void>(resolve => { started = resolve; });
  const transport = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    started();
    return new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true }));
  });
  if (alreadyStopped) controller.abort(reason);
  const task = safeFetchJson('https://example.test/v1/chat/completions', { method: 'POST', signal: controller.signal, body: '{}' }, 0, 30_000);
  const cancelled = expect(task).rejects.toBe(reason);
  if (!alreadyStopped) { await ready; controller.abort(reason); }
  await cancelled;
  expect(transport).toHaveBeenCalledTimes(alreadyStopped ? 0 : 1);
});
