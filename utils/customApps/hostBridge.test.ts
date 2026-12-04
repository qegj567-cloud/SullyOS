import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHostBridge, MAX_PENDING_CALLS } from './hostBridge';

// 用 Node 自带的 MessageChannel：port1 交给桥，port2 扮演隔离框里的渲染器。
let channel: MessageChannel;
let received: any[];
let bridge: { dispose(): void } | null = null;

const callbacks = () => ({ onStopped: vi.fn(), onLog: vi.fn() });

function setup(storageCall: (method: string, args: unknown[]) => Promise<unknown>) {
  channel = new MessageChannel();
  received = [];
  channel.port2.onmessage = (event) => received.push(event.data);
  const storage = { call: vi.fn(storageCall) };
  const handlers = callbacks();
  bridge = createHostBridge({ port: channel.port1, workerSource: 'SRC', host: storage, ...handlers });
  return { storage, ...handlers };
}

const send = (message: unknown) => channel.port2.postMessage(message);

/** 等到收到 count 条消息（含 boot），超时就让断言自己报。 */
async function waitFor(count: number) {
  for (let i = 0; i < 100 && received.length < count; i++) await new Promise((r) => setTimeout(r, 5));
}
/** 给异步投递留足时间，用来断言「什么都没发生」。 */
const settle = () => new Promise((r) => setTimeout(r, 40));

afterEach(() => {
  bridge?.dispose();
  bridge = null;
  channel.port2.close();
});

describe('createHostBridge', () => {
  it('建好后先发 boot', async () => {
    setup(async () => null);
    await waitFor(1);
    expect(received[0]).toEqual({ t: 'boot', workerSource: 'SRC' });
  });

  it('tap 只认渲染器填的 true', async () => {
    const { storage } = setup(async () => 'ok');
    send({ t: 'call', n: 1, method: 'model.generate', args: [], tap: true });
    send({ t: 'call', n: 2, method: 'model.generate', args: [], tap: 'true' });
    send({ t: 'call', n: 3, method: 'model.generate', args: [], tap: 1 });
    await waitFor(4);
    expect(storage.call.mock.calls.map((call: unknown[]) => call[2])).toEqual([{ tap: true }, { tap: false }, { tap: false }]);
  });

  it('合法的 call 交给存储并回 ret', async () => {
    const { storage } = setup(async () => ({ hello: '小明' }));
    send({ t: 'call', n: 7, method: 'storage.get', args: ['k'], extra: 'ignored' });
    await waitFor(2);
    expect(storage.call).toHaveBeenCalledWith('storage.get', ['k'], { tap: false });
    expect(received[1]).toEqual({ t: 'ret', n: 7, ok: true, value: { hello: '小明' } });
  });

  it('形状不对的 call 一律忽略', async () => {
    const { storage } = setup(async () => 'ok');
    send(null);
    send('call');
    send({ t: 'call', n: '1', method: 'storage.get', args: [] });
    send({ t: 'call', n: Number.NaN, method: 'storage.get', args: [] });
    send({ t: 'call', n: Infinity, method: 'storage.get', args: [] });
    send({ t: 'call', n: 1, method: 42, args: [] });
    send({ t: 'call', n: 1, method: 'storage.get', args: 'k' });
    send({ t: 'call', n: 1, method: 'storage.get' });
    send({ t: 'call', n: 99, method: 'storage.keys', args: [] });
    await waitFor(2);
    await settle();
    expect(storage.call).toHaveBeenCalledTimes(1);
    expect(received.slice(1)).toEqual([{ t: 'ret', n: 99, ok: true, value: 'ok' }]);
  });

  it('存储的稳定错误码原样回，别的异常统一成 internal_error', async () => {
    const errors: Record<string, () => Promise<unknown>> = {
      'storage.set': () => Promise.reject(new Error('quota_exceeded')),
      'storage.get': () => Promise.reject(new Error('IDBDatabase: secret internal detail')),
      'storage.keys': () => { throw new Error('rate_limited'); },
      'storage.clear': () => { throw new TypeError('boom'); },
      'storage.usage': () => Promise.reject('quota_exceeded'),
    };
    setup((method) => errors[method]());
    send({ t: 'call', n: 1, method: 'storage.set', args: [] });
    send({ t: 'call', n: 2, method: 'storage.get', args: [] });
    send({ t: 'call', n: 3, method: 'storage.keys', args: [] });
    send({ t: 'call', n: 4, method: 'storage.clear', args: [] });
    send({ t: 'call', n: 5, method: 'storage.usage', args: [] });
    await waitFor(6);
    const byN = Object.fromEntries(received.slice(1).map((m) => [m.n, m]));
    expect(byN[1]).toEqual({ t: 'ret', n: 1, ok: false, error: 'quota_exceeded' });
    expect(byN[2]).toEqual({ t: 'ret', n: 2, ok: false, error: 'internal_error' });
    expect(byN[3]).toEqual({ t: 'ret', n: 3, ok: false, error: 'rate_limited' });
    expect(byN[4]).toEqual({ t: 'ret', n: 4, ok: false, error: 'internal_error' });
    expect(byN[5]).toEqual({ t: 'ret', n: 5, ok: false, error: 'internal_error' });
  });

  it('同时在处理的调用超过上限时，多出来的直接回 too_many_calls', async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    const { storage } = setup(() => new Promise((resolve) => resolvers.push(resolve)));
    for (let n = 1; n <= MAX_PENDING_CALLS + 1; n++) send({ t: 'call', n, method: 'storage.get', args: ['k'] });
    await waitFor(2);
    await settle();
    expect(storage.call).toHaveBeenCalledTimes(MAX_PENDING_CALLS);
    expect(received.slice(1)).toEqual([{ t: 'ret', n: MAX_PENDING_CALLS + 1, ok: false, error: 'too_many_calls' }]);

    // 腾出一个位置后又能接新的调用。
    resolvers[0]('first');
    await waitFor(3);
    send({ t: 'call', n: 100, method: 'storage.get', args: ['k'] });
    await settle();
    expect(storage.call).toHaveBeenCalledTimes(MAX_PENDING_CALLS + 1);
    expect(received[2]).toEqual({ t: 'ret', n: 1, ok: true, value: 'first' });
  });

  it('dispose 之后不再处理和发送任何消息', async () => {
    let release: (value: unknown) => void = () => {};
    const handlers = setup(() => new Promise((resolve) => { release = resolve; }));
    send({ t: 'call', n: 1, method: 'storage.get', args: ['k'] });
    await settle();
    expect(handlers.storage.call).toHaveBeenCalledTimes(1);

    bridge!.dispose();
    release('late');
    send({ t: 'call', n: 2, method: 'storage.get', args: ['k'] });
    send({ t: 'stopped', reason: 'unresponsive' });
    await settle();
    expect(handlers.storage.call).toHaveBeenCalledTimes(1);
    expect(handlers.onStopped).not.toHaveBeenCalled();
    expect(received).toEqual([{ t: 'boot', workerSource: 'SRC' }]);
  });

  it('stopped / log 形状对了才转给回调', async () => {
    const { onStopped, onLog } = setup(async () => null);
    send({ t: 'responsive', ok: false });
    send({ t: 'stopped', reason: 'out-of-memory' });
    send({ t: 'stopped', reason: 'node-limit' });
    send({ t: 'stopped', reason: 'unresponsive' });
    send({ t: 'log', level: 'debug', text: 'x' });
    send({ t: 'log', level: 'error', text: 42 });
    send({ t: 'log', level: 'warn', text: '小明的 App 报错了' });
    await settle();
    expect(onStopped.mock.calls).toEqual([['node-limit'], ['unresponsive']]);
    expect(onLog.mock.calls).toEqual([[{ level: 'warn', text: '小明的 App 报错了' }]]);
  });
});
