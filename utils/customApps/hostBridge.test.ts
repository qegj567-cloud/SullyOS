import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHostBridge, MAX_PENDING_CALLS, startCustomAppSession } from './hostBridge';
import { createCustomAppHost } from './hostApi';
import { answerCustomAppPrompt, createCustomAppPromptUi, getCustomAppPromptsSnapshot } from './prompts';
import type { CustomAppManifest } from './types';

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
    expect(storage.call.mock.calls.map((call: any[]) => call[2].tap)).toEqual([true, false, false]);
  });

  it('写入的点按总数只认渲染器填的整数', async () => {
    const { storage } = setup(async () => 'ok');
    send({ t: 'call', n: 1, method: 'write', args: [], taps: 3 });
    send({ t: 'call', n: 2, method: 'write', args: [], taps: '3' });
    send({ t: 'call', n: 3, method: 'write', args: [], taps: 1.5 });
    await waitFor(4);
    expect(storage.call.mock.calls.map((call: any[]) => call[2].taps)).toEqual([3, undefined, undefined]);
  });

  it('合法的 call 交给存储并回 ret', async () => {
    const { storage } = setup(async () => ({ hello: '小明' }));
    send({ t: 'call', n: 7, method: 'storage.get', args: ['k'], extra: 'ignored' });
    await waitFor(2);
    expect(storage.call).toHaveBeenCalledWith('storage.get', ['k'], { tap: false, part: expect.any(Function) });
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

  it('中间结果只给还在等返回的那次调用转发，返回之后迟到的丢掉', async () => {
    let finish: (value: unknown) => void = () => {};
    let latePart: (value: unknown) => void = () => {};
    channel = new MessageChannel();
    received = [];
    channel.port2.onmessage = (event) => received.push(event.data);
    const call = vi.fn((_method: string, _args: unknown[], context: { part(value: unknown): void }) => new Promise((resolve) => {
      context.part('甲');
      context.part('乙');
      latePart = context.part;
      finish = resolve;
    }));
    bridge = createHostBridge({ port: channel.port1, workerSource: 'SRC', host: { call }, ...callbacks() });
    send({ t: 'call', n: 5, method: 'model.generate', args: [{}, { stream: true }] });
    await waitFor(3);
    expect(received.slice(1)).toEqual([{ t: 'part', n: 5, value: '甲' }, { t: 'part', n: 5, value: '乙' }]);

    finish({ text: '甲乙' });
    await waitFor(4);
    latePart('迟到的');
    await settle();
    expect(received.slice(1)).toEqual([
      { t: 'part', n: 5, value: '甲' },
      { t: 'part', n: 5, value: '乙' },
      { t: 'ret', n: 5, ok: true, value: { text: '甲乙' } },
    ]);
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

  it('菜单入口的两种消息转给回调，present 不是布尔值的丢掉', async () => {
    channel = new MessageChannel();
    const onMenu = vi.fn();
    const onMenuAnchor = vi.fn();
    bridge = createHostBridge({ port: channel.port1, workerSource: 'SRC', host: { call: vi.fn() }, ...callbacks(), onMenu, onMenuAnchor });
    send({ t: 'menu-anchor', present: 'yes' });
    send({ t: 'menu-anchor', present: true });
    send({ t: 'menu' });
    send({ t: 'menu-anchor', present: false });
    await settle();
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(onMenuAnchor.mock.calls).toEqual([[true], [false]]);
  });
});

describe('startCustomAppSession', () => {
  const manifest: CustomAppManifest = {
    id: 'test.app', name: '测试', version: '1', author: '小明', description: '', api: 1,
    permissions: ['user.profile', 'model'],
    modelPurposes: [{ id: 'ask', label: '回答问题', trigger: 'user' }],
  };
  let session: { dispose(): void } | null = null;

  afterEach(() => {
    session?.dispose();
    session = null;
  });

  /** 真的宿主接口和确认界面，模型请求、授权落库和计数是假的。 */
  function start() {
    channel = new MessageChannel();
    received = [];
    channel.port2.onmessage = (event) => received.push(event.data);
    const ui = createCustomAppPromptUi({ id: manifest.id, name: manifest.name, icon: '' }, () => {});
    const data = {
      character: vi.fn(async () => null),
      userProfile: vi.fn(async () => ({ name: '小明', persona: '' })),
      recentChat: vi.fn(async () => []),
      recallMemory: vi.fn(async () => []),
      dailyMemories: vi.fn(async () => []),
      monthlyMemories: vi.fn(async () => []),
      impression: vi.fn(async () => null),
      worldbookEntries: vi.fn(async () => []),
      ownWorldbookEntries: vi.fn(async () => []),
      anniversaries: vi.fn(async () => []),
      hasModelApi: vi.fn(() => true), hasVisionApi: vi.fn(() => true), describeImage: vi.fn(), canSpeak: vi.fn(() => true), synthesizeSpeech: vi.fn(),
      generate: vi.fn(async () => '生成的文字'),
      checkWrite: vi.fn(async () => {}),
      write: vi.fn(async () => 'w1'),
    };
    const saveGrants = vi.fn(async () => {});
    const usage = { get: () => ({ auto: 0, user: 0 }), add: vi.fn() };
    const host = createCustomAppHost({ manifest, source: 'file', grants: {}, saveGrants, storage: { call: vi.fn() }, data, ui, usage });
    const flush = vi.fn();
    const handlers = { onStopped: vi.fn(), onLog: vi.fn(), onRequiredDenied: vi.fn() };
    session = startCustomAppSession({ port: channel.port1, workerSource: 'SRC', host, ui, flush, ...handlers });
    return { data, saveGrants, usage, flush, ...handlers };
  }

  const myPrompts = () => getCustomAppPromptsSnapshot().prompts.filter((item) => item.app.id === manifest.id);

  it('App 被宿主停掉后，留下的确认随之撤掉，点了也不生效，收尾只走一次', async () => {
    const ctx = start();
    await waitFor(1);
    send({ t: 'call', n: 1, method: 'model.generate', args: [{ purpose: 'ask', prompt: 'hi' }], tap: true });
    send({ t: 'call', n: 2, method: 'user.profile', args: [] });
    await vi.waitFor(() => expect(myPrompts()).toHaveLength(2));
    const [model, grant] = myPrompts();

    send({ t: 'stopped', reason: 'unresponsive' });
    await vi.waitFor(() => expect(ctx.onStopped).toHaveBeenCalledWith('unresponsive'));
    expect(myPrompts()).toEqual([]);
    answerCustomAppPrompt(model as typeof model & { prompt: { kind: 'model' } }, 'once');
    answerCustomAppPrompt(grant as typeof grant & { prompt: { kind: 'grant' } }, true);
    await settle();
    expect(ctx.data.generate).not.toHaveBeenCalled();
    expect(ctx.usage.add).not.toHaveBeenCalled();
    expect(ctx.saveGrants).not.toHaveBeenCalled();
    // 停掉之后不再给渲染器回任何结果
    expect(received).toEqual([{ t: 'boot', workerSource: 'SRC' }]);

    // 之后运行页卸载再收一次尾，不重复汇总
    session!.dispose();
    await settle();
    expect(ctx.flush).toHaveBeenCalledTimes(1);
    expect(ctx.onStopped).toHaveBeenCalledTimes(1);
  });

  it('启动前问必需权限出错：按启动失败停下，同样收尾', async () => {
    channel = new MessageChannel();
    received = [];
    channel.port2.onmessage = (event) => received.push(event.data);
    const host = { call: vi.fn(), ensureRequired: vi.fn(async () => { throw new Error('save failed'); }), dispose: vi.fn() };
    const ui = { dispose: vi.fn() };
    const flush = vi.fn();
    const onStopped = vi.fn();
    session = startCustomAppSession({ port: channel.port1, workerSource: 'SRC', host, ui, flush, onStopped, onLog: vi.fn(), onRequiredDenied: vi.fn() });
    await vi.waitFor(() => expect(onStopped).toHaveBeenCalledWith('worker-error'));
    expect(host.dispose).toHaveBeenCalledTimes(1);
    expect(ui.dispose).toHaveBeenCalledTimes(1);
    session.dispose();
    await settle();
    expect(host.dispose).toHaveBeenCalledTimes(1);
    expect(ui.dispose).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledTimes(1);
    expect(received).toEqual([]);
  });
});
