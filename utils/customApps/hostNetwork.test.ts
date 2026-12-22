// 联网在宿主里的流程：检查的先后、三种弹窗什么时候出、拒绝之后这次运行不再弹、次数上限、密钥不外漏。
import { describe, expect, it, vi } from 'vitest';
import { createCustomAppHost, type CustomAppHostUi, type CustomAppUsageCounts } from './hostApi';
import { NETWORK_PER_DAY, NETWORK_PER_MINUTE } from './limits';
import { HostApiError } from './protocol';
import type { CustomAppNetworkCall } from './network';
import type { CustomAppGrants, CustomAppManifest, CustomAppNetworkSecret } from './types';

const SECRET = 'SECRETMARK-123';
const HOST = 'api.example.com';

function setup(overrides: {
  permissions?: CustomAppManifest['permissions'];
  source?: 'file' | 'reviewed';
  grants?: CustomAppGrants;
  secrets?: Record<string, string>;
  usage?: number;
  ui?: Partial<CustomAppHostUi>;
} = {}) {
  const manifest: CustomAppManifest = {
    id: 'test.net', name: '测试', version: '1', author: '小明', description: '', api: 3, permissions: overrides.permissions ?? ['network'], modelPurposes: [],
    requests: [
      { id: 'ping', label: '看看在不在', method: 'GET', url: `https://${HOST}/ping` },
      { id: 'fixed', label: '拉一份', method: 'GET', url: `https://${HOST}/fixed?k={secret:key}` },
      { id: 'send', label: '发一条', method: 'POST', url: `https://${HOST}/send/{to}`, headers: { Authorization: 'Bearer {secret:key}' }, body: { text: '{text}' } },
      { id: 'echo', label: '回声', method: 'GET', url: `https://${HOST}/echo?q={q}` },
      { id: 'other', label: '别处', method: 'GET', url: 'https://other.example.com/' },
    ],
    secrets: [{ id: 'key', label: '服务的 Key', host: HOST }],
  };
  const order: string[] = [];
  let grants: CustomAppGrants = overrides.grants ?? {};
  let time = 1_000_000;
  const counts: CustomAppUsageCounts = { auto: 0, user: 0, ...(overrides.usage ? { network: overrides.usage } : {}) };
  const ui = {
    askNetworkSecret: vi.fn(async (_secret: CustomAppNetworkSecret): Promise<string | null> => { order.push('secret'); return ` ${SECRET} `; }),
    confirmNetworkHost: vi.fn(async (_host: string): Promise<'allow' | 'deny' | 'dismissed'> => { order.push('host'); return 'allow'; }),
    confirmNetworkRequest: vi.fn(async (_request: unknown): Promise<'once' | 'session' | 'deny' | 'dismissed'> => { order.push('request'); return 'once'; }),
    ...overrides.ui,
  };
  const network = {
    send: vi.fn(async (_call: CustomAppNetworkCall, _signal: AbortSignal) => { order.push('send'); return { status: 200, text: 'ok' }; }),
    loadSecrets: vi.fn(async () => ({ ...overrides.secrets })),
    saveSecret: vi.fn(async (_id: string, _value: string) => undefined),
  };
  const track = vi.fn();
  const host = createCustomAppHost({
    manifest, source: overrides.source ?? 'reviewed', grants, saveGrants: async (next) => { grants = next; },
    storage: { call: async () => null }, data: {} as never, ui: ui as unknown as CustomAppHostUi, network,
    usage: { get: () => ({ ...counts }), add: (kind) => { counts[kind] = (counts[kind] ?? 0) + 1; } }, track, now: () => time,
  });
  const request = (...args: unknown[]) => host.call('network.request', args, { tap: false });
  const blocked = () => track.mock.calls.map(([event]) => event).filter((event) => event.type === 'network-blocked');
  return { host, request, ui, network, track, blocked, order, counts, grants: () => grants, advance: (ms: number) => { time += ms; } };
}

const quiet = (ctx: ReturnType<typeof setup>) => {
  expect(ctx.ui.askNetworkSecret).not.toHaveBeenCalled();
  expect(ctx.ui.confirmNetworkHost).not.toHaveBeenCalled();
  expect(ctx.ui.confirmNetworkRequest).not.toHaveBeenCalled();
  expect(ctx.network.send).not.toHaveBeenCalled();
};

describe('检查的先后', () => {
  it.each([
    ['没申请权限', { permissions: [] as never[], source: 'file' as const }, ['send', {}], 'permission_not_declared'],
    ['没过审，请求不存在也是先报没过审', { source: 'file' as const }, ['nope'], 'not_reviewed'],
    ['请求没登记', {}, ['nope'], 'unknown_purpose'],
    ['填值不对', {}, ['send', { to: 'a' }], 'invalid_argument'],
    ['请求头注入', {}, ['send', { to: 'a', text: 'x', Authorization: 'y' }], 'invalid_argument'],
  ])('%s：直接拒，什么都不弹', async (_name, overrides, args, code) => {
    const ctx = setup(overrides);
    await expect(ctx.request(...args)).rejects.toThrow(code);
    quiet(ctx);
    expect(ctx.blocked()).toEqual([{ type: 'network-blocked', code }]);
    expect(ctx.counts.network).toBeUndefined();
  });

  it('缺密钥 → 目标提示 → 带填值确认 → 发送', async () => {
    const ctx = setup();
    await expect(ctx.request('send', { to: '小明', text: '你好' })).resolves.toEqual({ status: 200, text: 'ok' });
    expect(ctx.order).toEqual(['secret', 'host', 'request', 'send']);
    expect(ctx.network.saveSecret).toHaveBeenCalledWith('key', SECRET);
    expect(ctx.grants().networkHosts).toEqual([HOST]);
    expect(ctx.network.send.mock.calls[0][0]).toEqual({
      method: 'POST', url: `https://${HOST}/send/${encodeURIComponent('小明')}`, headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: '{"text":"你好"}',
    });
    expect(ctx.counts.network).toBe(1);
    // 第二次：密钥有了、主机同意过了，带填值的照样每次问
    await ctx.request('send', { to: 'b', text: 'c' });
    expect(ctx.order.slice(4)).toEqual(['request', 'send']);
  });

  it('不带填值的请求同意主机后不再弹；换一个主机重新问', async () => {
    const ctx = setup({ secrets: { [`key|${HOST}`]: SECRET } });
    await ctx.request('fixed');
    await ctx.request('fixed', {});
    await ctx.request('ping');
    expect(ctx.order).toEqual(['host', 'send', 'send', 'send']);
    await ctx.request('other');
    expect(ctx.ui.confirmNetworkHost.mock.calls).toEqual([[HOST], ['other.example.com']]);
    expect(ctx.ui.confirmNetworkRequest).not.toHaveBeenCalled();
  });

  it('不用密钥的请求不去读密钥；绑在别的主机上的旧值不算填过', async () => {
    const ctx = setup({ secrets: { 'key|old.example.com': 'old' } });
    await ctx.request('ping');
    expect(ctx.network.loadSecrets).not.toHaveBeenCalled();
    await ctx.request('fixed');
    expect(ctx.ui.askNetworkSecret).toHaveBeenCalledTimes(1);
  });
});

describe('拒绝之后', () => {
  const again = async (ctx: ReturnType<typeof setup>, ...args: unknown[]) => {
    await expect(ctx.request(...args)).rejects.toThrow('denied');
    await expect(ctx.request(...args)).rejects.toThrow('denied');
    expect(ctx.network.send).not.toHaveBeenCalled();
  };

  it.each([null, '   '])('不给密钥（%j）：这次运行里不再弹，用不到它的请求照常', async (answer) => {
    const ctx = setup({ ui: { askNetworkSecret: vi.fn(async () => answer) } });
    await again(ctx, 'fixed');
    expect(ctx.ui.askNetworkSecret).toHaveBeenCalledTimes(1);
    expect(ctx.ui.confirmNetworkHost).not.toHaveBeenCalled();
    expect(ctx.network.saveSecret).not.toHaveBeenCalled();
    expect(ctx.blocked()).toEqual([{ type: 'network-blocked', code: 'denied', missingSecret: true }, { type: 'network-blocked', code: 'denied' }]);
    await expect(ctx.request('ping')).resolves.toMatchObject({ status: 200 });
  });

  it('拒绝主机：同一个主机的别的请求也不再弹，别的主机照常问', async () => {
    const ctx = setup({ ui: { confirmNetworkHost: vi.fn(async (host: string) => (host === HOST ? 'deny' as const : 'allow' as const)) } });
    await again(ctx, 'ping');
    await expect(ctx.request('echo', { q: 1 })).rejects.toThrow('denied');
    expect(ctx.ui.confirmNetworkHost).toHaveBeenCalledTimes(1);
    expect(ctx.grants().networkHosts).toBeUndefined();
    await expect(ctx.request('other')).resolves.toMatchObject({ status: 200 });
  });

  it('拒绝带填值的请求：换了填值也不再弹，别的请求照常', async () => {
    const ctx = setup({ grants: { networkHosts: [HOST] }, ui: { confirmNetworkRequest: vi.fn(async () => 'deny' as const) } });
    await expect(ctx.request('echo', { q: 1 })).rejects.toThrow('denied');
    await expect(ctx.request('echo', { q: 2 })).rejects.toThrow('denied');
    expect(ctx.ui.confirmNetworkRequest).toHaveBeenCalledTimes(1);
    await expect(ctx.request('ping')).resolves.toMatchObject({ status: 200 });
    expect(ctx.track).toHaveBeenCalledWith({ type: 'network-confirm', answer: 'deny' });
  });
});

describe('这次打开期间都同意', () => {
  it('只对那一条请求生效，不写进授权', async () => {
    const ctx = setup({ grants: { networkHosts: [HOST] }, secrets: { [`key|${HOST}`]: SECRET }, ui: { confirmNetworkRequest: vi.fn(async () => 'session' as const) } });
    await ctx.request('echo', { q: 1 });
    await ctx.request('echo', { q: 2 });
    expect(ctx.ui.confirmNetworkRequest).toHaveBeenCalledTimes(1);
    await ctx.request('send', { to: 'a', text: 'b' });
    expect(ctx.ui.confirmNetworkRequest).toHaveBeenCalledTimes(2);
    expect(ctx.grants()).toEqual({ networkHosts: [HOST] });
  });
});

describe('并发', () => {
  it('同一时刻只挂一个弹窗，同一个主机、同一把密钥只问一次', async () => {
    let open = 0;
    let most = 0;
    const slow = async <T>(answer: T) => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 2));
      open -= 1;
      return answer;
    };
    const ctx = setup({ ui: {
      askNetworkSecret: vi.fn(() => slow(SECRET)), confirmNetworkHost: vi.fn(() => slow('allow' as const)), confirmNetworkRequest: vi.fn(() => slow('once' as const)),
    } });
    await Promise.all([ctx.request('fixed'), ctx.request('fixed'), ctx.request('ping'), ctx.request('other'), ctx.request('echo', { q: 1 }), ctx.request('echo', { q: 2 }), ctx.request('send', { to: 1, text: 2 })]);
    expect(most).toBe(1);
    expect(ctx.ui.askNetworkSecret).toHaveBeenCalledTimes(1);
    expect(ctx.ui.confirmNetworkHost).toHaveBeenCalledTimes(2);
    expect(ctx.ui.confirmNetworkRequest).toHaveBeenCalledTimes(3);
    expect(ctx.network.send).toHaveBeenCalledTimes(7);
  });

  it('排队的那几个等到前面被拒绝，跟着拒，不再弹', async () => {
    const ctx = setup({ ui: { confirmNetworkHost: vi.fn(async () => 'deny' as const) } });
    const results = await Promise.allSettled([ctx.request('ping'), ctx.request('ping'), ctx.request('echo', { q: 1 })]);
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect(ctx.ui.confirmNetworkHost).toHaveBeenCalledTimes(1);
  });

  it('一个弹窗挂着时，不用问的请求不受影响', async () => {
    let answer!: (value: 'once') => void;
    const ctx = setup({ grants: { networkHosts: [HOST] }, ui: { confirmNetworkRequest: vi.fn(() => new Promise<'once'>((resolve) => { answer = resolve; })) } });
    const waiting = ctx.request('echo', { q: 1 });
    await expect(ctx.request('ping')).resolves.toMatchObject({ status: 200 });
    answer('once');
    await waiting;
  });
});

describe('次数上限', () => {
  it('每分钟：到了拒，过一分钟恢复；两种请求合计，失败的也算', async () => {
    const ctx = setup({ grants: { networkHosts: [HOST] } });
    ctx.network.send.mockRejectedValueOnce(new HostApiError('network_failed'));
    await expect(ctx.request('ping')).rejects.toThrow('network_failed');
    await ctx.request('echo', { q: 1 });
    for (let i = 2; i < NETWORK_PER_MINUTE; i++) await ctx.request('ping');
    await expect(ctx.request('ping')).rejects.toThrow('limit_reached');
    expect(ctx.network.send).toHaveBeenCalledTimes(NETWORK_PER_MINUTE);
    ctx.advance(60_001);
    await expect(ctx.request('ping')).resolves.toMatchObject({ status: 200 });
  });

  it('每天：按存着的计数，到了拒', async () => {
    const ctx = setup({ grants: { networkHosts: [HOST] }, usage: NETWORK_PER_DAY - 1 });
    await ctx.request('ping');
    await expect(ctx.request('ping')).rejects.toThrow('limit_reached');
    expect(ctx.blocked()).toEqual([{ type: 'network-blocked', code: 'limit_reached' }]);
  });
});

describe('发送之后', () => {
  it('非 2xx 原样返回，返回给 App 的只有状态和正文', async () => {
    const ctx = setup({ grants: { networkHosts: [HOST] } });
    ctx.network.send.mockResolvedValueOnce({ status: 404, text: '没有', url: 'https://x', headers: {} } as never);
    await expect(ctx.request('ping')).resolves.toEqual({ status: 404, text: '没有' });
    expect(ctx.track).toHaveBeenCalledWith({ type: 'network-done', ok: true });
  });

  it('App 关掉时中止', () => {
    const ctx = setup({ grants: { networkHosts: [HOST] } });
    let signal: AbortSignal | undefined;
    ctx.network.send.mockImplementation((_call, given) => { signal = given; return new Promise(() => undefined); });
    void ctx.request('ping');
    return Promise.resolve().then(() => new Promise((resolve) => setTimeout(resolve, 0))).then(() => {
      expect(signal!.aborted).toBe(false);
      ctx.host.dispose();
      expect(signal!.aborted).toBe(true);
    });
  });

  it('密钥、主机、地址和请求 id 都不进事件；密钥不进确认框和返回值', async () => {
    const ctx = setup();
    const result = await ctx.request('send', { to: 'a', text: 'b' });
    const events = JSON.stringify(ctx.track.mock.calls);
    for (const leak of [SECRET, HOST, 'send', '发一条']) expect(events).not.toContain(leak);
    expect(JSON.stringify([ctx.ui.confirmNetworkRequest.mock.calls, ctx.ui.confirmNetworkHost.mock.calls, ctx.ui.askNetworkSecret.mock.calls, result, ctx.grants()])).not.toContain(SECRET);
    expect(ctx.ui.confirmNetworkRequest).toHaveBeenCalledWith({ label: '发一条', preview: expect.objectContaining({ headers: [['Authorization', 'Bearer ••••'], ['Content-Type', 'application/json']] }) });
  });
});

describe('审查后补的几条', () => {
  it('到了上限的不弹窗：用户不用点完允许才看到失败', async () => {
    const ctx = setup({ usage: NETWORK_PER_DAY });
    await expect(ctx.request('send', { to: 'a', text: 'x' })).rejects.toThrow('limit_reached');
    quiet(ctx);
  });

  it('拒绝过的带填值请求，后面的调用不再核对填值：深嵌套、超长的填值占不了主线程', async () => {
    const ctx = setup({ grants: { networkHosts: [HOST] }, ui: { confirmNetworkRequest: vi.fn(async () => 'deny' as const) } });
    await expect(ctx.request('echo', { q: 'a' })).rejects.toThrow('denied');
    // 不合规的填值本来是 invalid_argument，这里先报 denied，说明没走到核对那一步
    await expect(ctx.request('echo', { nope: 1 })).rejects.toThrow('denied');
  });

  it('对方把密钥原样、编码后或转义后写回响应：交给 App 之前盖掉', async () => {
    const secret = 'SECRET"mark/1+2';
    const ctx = setup({ grants: { networkHosts: [HOST] }, secrets: { [`key|${HOST}`]: secret } });
    ctx.network.send.mockResolvedValue({ status: 200, text: `{"url":"https://${HOST}/fixed?k=${encodeURIComponent(secret)}","raw":${JSON.stringify(secret)},"plain":"${secret}"}` });
    const result = await ctx.request('fixed') as { text: string };
    expect(result.text).toBe(`{"url":"https://${HOST}/fixed?k=••••","raw":"••••","plain":"••••"}`);
  });

  it('存密钥失败：原因进日志，App 拿不到密钥也发不出请求', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ctx = setup({ grants: { networkHosts: [HOST] } });
    const cause = new Error('QuotaExceededError');
    ctx.network.saveSecret.mockRejectedValue(cause);
    await expect(ctx.request('fixed')).rejects.toBe(cause);
    expect(error).toHaveBeenCalledWith('[custom-app network] 保存密钥失败', cause);
    expect(JSON.stringify(error.mock.calls)).not.toContain(SECRET);
    expect(ctx.network.send).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
