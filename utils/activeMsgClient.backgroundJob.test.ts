// utils/activeMsgClient.backgroundJob.test.ts
//
// 回归守卫（后台任务这条路怎么排上去）。两条都是本地端到端跑出来的坑：
//
//   1. 以 instant 任务交上去（到期时间由服务端盖、落库就叫醒起跳器），客户端绝不能自己算一个 firstSendTime。
//      算了的话，那个时刻在「上传输入 → 传凭据 → 加密 → 发请求」这一路上早就过去了，
//      上游一律打回「时间必须在未来」——云端这条路每次都失败、每次都退回本地跑，
//      而用户那边只看得到门牌照常更新，完全不知道它从来没在云端跑过。
//
//   2. 采样温度与输出上限要原样带上去。上游对缺省的这两个字段是整个省略，
//      落到供应商默认值（温度常为 1.0，输出上限远小于四块门牌全量输出需要的量）——
//      同一批材料在本地和在云端会整理出不一样的门牌，而这种漂移界面上看不出来。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { reiClient } = vi.hoisted(() => ({
  reiClient: {
    init: vi.fn(),
    putClientState: vi.fn(),
    syncClientState(entries: any): any { return this.putClientState(entries); },
    getCapabilities: vi.fn(),
    putLlmCredentials: vi.fn(),
    encryptPayload: vi.fn(),
    getKnownServerFeatures: (): string[] | null => null,
    setServerFeatures: () => {},
    getAttachment: vi.fn(),
  },
}));
vi.mock('@rei-standard/amsg-client', () => ({ ReiClient: vi.fn(() => reiClient) }));
vi.mock('./keepAlive', () => ({
  KeepAlive: { init: vi.fn().mockResolvedValue(undefined), reregister: vi.fn().mockResolvedValue(undefined) },
}));

const TEST_USER_ID = '3f2b1c8a-9d4e-4a1b-8c2d-000000000077';
const globalConfig: Record<string, unknown> = {
  userId: TEST_USER_ID,
  workerUrl: 'https://amsg.example.workers.dev',
  serverToken: '',
  llmCredentialsSupported: true,
};
vi.mock('./activeMsgStore', () => ({
  ActiveMsgStore: {
    ensureUserId: async () => TEST_USER_ID,
    getGlobalConfig: async () => ({ ...globalConfig }),
    saveGlobalConfig: vi.fn().mockResolvedValue(undefined),
  },
}));

import { ActiveMsgClient, forgetBackgroundJobProbe, mayHaveCreatedBackgroundJob } from './activeMsgClient';
import { forgetAllCredIds } from './amsgLlmCredentials';

const capturedPayloads: any[] = [];

beforeEach(() => {
  capturedPayloads.length = 0;
  globalConfig.llmCredentialsSupported = true;
  forgetAllCredIds();
  forgetBackgroundJobProbe();
  reiClient.init.mockReset().mockResolvedValue(undefined);
  reiClient.putClientState.mockReset().mockResolvedValue({ success: true });
  reiClient.putLlmCredentials.mockReset().mockResolvedValue({ success: true, data: { upserted: 1 } });
  reiClient.getCapabilities.mockReset().mockResolvedValue({ serverVersion: '2.6.0-next.22', features: [] });
  reiClient.encryptPayload.mockReset().mockImplementation(async (payload: unknown) => {
    capturedPayloads.push(JSON.parse(JSON.stringify(payload)));
    return { iv: 'iv', authTag: 'tag', encryptedData: 'enc' };
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({
    status: 201,
    text: async () => JSON.stringify({ success: true, data: { uuid: 'job-remote-uuid' } }),
    headers: new Headers({ 'content-type': 'application/json' }),
  })));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const CRED_ROW = {
  credId: 'char:c-bg/memory',
  value: { apiUrl: 'https://light.example.dev/v1/chat/completions', apiKey: 'sk-light', primaryModel: 'cheap' },
};

const schedule = (extra: Record<string, unknown> = {}) => ActiveMsgClient.scheduleBackgroundJob({
  kind: 'plate-consolidate',
  charId: 'c-bg',
  charName: '小满',
  namespace: 'amsg:job',
  uuid: 'job-client-uuid',
  jobKey: 'plate:job-1',
  jobId: 'job-1',
  jobInput: { v: 1, hello: 'world' },
  credRow: CRED_ROW,
  ...extra,
} as any);

/** POST 出去的那份任务载荷（云端状态那份没有 messageType，据此认出来）。 */
const scheduledTask = () => capturedPayloads.filter((p) => p && 'messageType' in p).at(-1);

describe('后台任务的到期时间', () => {
  // instant 落库就叫醒起跳器，不用等最长一分钟的 cron；上游拒收 instant 再带 immediate。
  it('用 messageType: instant，不带 immediate，也不自己算 firstSendTime', async () => {
    await schedule();

    const task = scheduledTask();
    expect(task.messageType).toBe('instant');
    expect(task).not.toHaveProperty('immediate');
    expect(task, '客户端算出来的时刻发到服务端已是过去时，上游会打回「时间必须在未来」')
      .not.toHaveProperty('firstSendTime');
  });

  it('一次性任务、带得上 kind 与 job 编号，且用 job 这个 subtype（不进用户的任务清单）', async () => {
    await schedule();

    const task = scheduledTask();
    expect(task.recurrenceType).toBe('none');
    expect(task.messageSubtype).toBe('job');
    expect(task.metadata.amsgKind).toBe('plate-consolidate');
    expect(task.metadata.amsgJobId).toBe('job-1');
    expect(task.credRefs).toEqual({ chat: CRED_ROW.credId });
  });
});

// 回归守卫：「问不到」不能按 workerUrl 缓存一整个会话。一次代理切换、一次 CF 边缘抖动、一次 D1 冷启动
// 超时，就会把整个会话钉死在本机生成，只有刷新页面才翻得回来。
describe('发往 Worker 的小请求', () => {
  it('查状态、取消这类没有请求体的带默认超时；建任务不带', async () => {
    const seen: Array<[string | undefined, boolean]> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      seen.push([init.method, !!init.signal]);
      return { status: 404, text: async () => JSON.stringify({ success: false, error: { code: 'TASK_NOT_FOUND' } }), headers: new Headers({ 'content-type': 'application/json' }) };
    }));
    await ActiveMsgClient.getRemoteTaskStatus('u');
    await ActiveMsgClient.cancelTask('u');
    await schedule().catch(() => {});
    expect(seen).toEqual([['GET', true], ['DELETE', true], ['POST', false]]);
  });
});

describe('顶替与中断', () => {
  it('带上要顶替的那条任务', async () => {
    await schedule({ supersedesUuid: 'u-old' });
    expect(scheduledTask().supersedesUuid).toBe('u-old');
    await schedule();
    expect(scheduledTask()).not.toHaveProperty('supersedesUuid');
  });

  it('上传输入期间停止：不再建任务，也不算可能已建成', async () => {
    const controller = new AbortController();
    reiClient.putClientState.mockImplementation(async () => { controller.abort(); return { success: true }; });
    const error = await schedule({ signal: controller.signal }).catch((e: unknown) => e);
    expect((error as Error).name).toBe('AbortError');
    expect(mayHaveCreatedBackgroundJob(error)).toBe(false);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

describe('后台任务能力探测的缓存', () => {
  const configCheck = (body: unknown, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => ({
    status,
    text: async () => JSON.stringify(body),
    headers: new Headers({ 'content-type': 'application/json' }),
  })));
  const fetchCalls = () => (globalThis.fetch as any).mock.calls.length;

  it('拿到明确答复才记缓存（支持 → 第二次不再发请求）', async () => {
    configCheck({ success: true, data: { backgroundJobs: true, instantBackground: true } });

    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('supported');
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('supported');
    expect(fetchCalls()).toBe(1);
  });

  it('明确说了不支持也记缓存（老 bundle 不会自己变新）', async () => {
    configCheck({ success: true, data: {} });

    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).not.toBe('supported');
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).not.toBe('supported');
    expect(fetchCalls()).toBe(1);
  });

  // 回归守卫：forgetBackgroundJobProbe 只盖得住「在设置页点按钮更新 Worker」这一条路，
  // 而换 bundle 不止这一条——文档里那条 GitHub「Sync fork」→ Cloudflare Workers Builds
  // 更新完，地址没变、整个过程也不经过前端。把「不支持」钉死一整个会话的话，这段时间
  // 每一轮消化都在前台跑那一两分钟的整理，页面一关就死，只有刷新页面才翻得回来。
  it('存量是「不支持」时隔一阵会再问一遍', async () => {
    configCheck({ success: true, data: {} });
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).not.toBe('supported');
    expect(fetchCalls(), '同一轮里连着提交几个 job 不该重复问').toBe(1);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000);
    configCheck({ success: true, data: { backgroundJobs: true, instantBackground: true } });

    expect(
      await ActiveMsgClient.probeBackgroundJobSupportDetailed(),
      'worker 已经换成新 bundle 了，前端还认着换之前那句「不支持」',
    ).toBe('supported');
  });

  it.each([
    ['5xx', () => configCheck({ success: false }, 503)],
    ['网络挂了', () => vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Failed to fetch'); }))],
  ])('问不到（%s）：一分钟内不再问，之后重新问，不钉死整个会话', async (_name, broken) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    broken();
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('unknown');
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('unknown');
    expect(fetchCalls()).toBe(1);

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61_000);
    configCheck({ success: true, data: { backgroundJobs: true, instantBackground: true } });
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('supported');
  });

  it('Worker 连不通、请求一直挂着：等 5 秒就当问不到', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(new DOMException('timeout', 'TimeoutError')));
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('unknown');
    expect(timeout).toHaveBeenCalledWith(5_000);
  });

  it('有过明确答复的，之后一次问不到就沿用它：只缺一个功能的 Worker，不会让其余功能都转本机', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    configCheck({ success: true, data: { backgroundJobs: true, instantBackground: true, cloudGen: true, cloudGenPurposes: ['dream'] } });
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('dream')).toBe('supported');

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000); // 该再问一遍了
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Failed to fetch'); }));
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('dream')).toBe('supported');
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('date')).toBe('unsupported');
    expect(fetchCalls(), '一分钟内不再问').toBe(1);
  });

  it('等不及先走了、答复晚到：照样记下，之后马上能用；期间换过 bundle 的不算', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let answer!: (response: unknown) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { answer = resolve; })));
    const { timeout } = AbortSignal;
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => ms === 5_000 ? AbortSignal.abort(new DOMException('timeout', 'TimeoutError')) : timeout.call(AbortSignal, ms));
    const reply = () => answer({
      status: 200, text: async () => JSON.stringify({ success: true, data: { backgroundJobs: true, instantBackground: true } }),
      headers: new Headers({ 'content-type': 'application/json' }),
    });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('unknown');
    forgetBackgroundJobProbe();
    reply();
    await settle();
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('unknown');
    reply();
    await settle();
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('supported');
    expect(fetchCalls()).toBe(2);
  });

  it('能不能同时跑同一功能的两件事，看 Worker 报没报', async () => {
    configCheck({ success: true, data: { backgroundJobs: true, instantBackground: true, cloudGen: true } });
    await ActiveMsgClient.probeBackgroundJobSupportDetailed();
    expect(ActiveMsgClient.runsCloudGenBySubject()).toBe(false);
    forgetBackgroundJobProbe();
    configCheck({ success: true, data: { backgroundJobs: true, instantBackground: true, cloudGen: true, cloudGenBySubject: true } });
    await ActiveMsgClient.probeBackgroundJobSupportDetailed();
    expect(ActiveMsgClient.runsCloudGenBySubject()).toBe(true);
  });

  // 「问不到」和「问到了、答案是不行」是两种结论：转本机的原因要分开记。
  it.each([
    ['问到了、认识后台任务', { success: true, data: { backgroundJobs: true, instantBackground: true } }, 200, 'supported'],
    ['问到了、是老 bundle', { success: true, data: {} }, 200, 'unsupported'],
    // 回归守卫：认识后台任务、却还会在请求里当场跑完 instant 任务的老 bundle，不能交。
    ['认识后台任务、但 instant 还在请求里跑', { success: true, data: { backgroundJobs: true } }, 200, 'unsupported'],
    ['问不到（5xx）', { success: false }, 503, 'unknown'],
  ])('%s → %s', async (_name, body, status, expected) => {
    configCheck(body, status as number);

    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe(expected);
  });

  it('请求没发出去也是「问不到」，不是「不支持」', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('Failed to fetch'); }));

    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('unknown');
  });

  // 回归守卫：作废那个函数的说明写着「部署/更新 worker 的路径上调一次」，实际只有设置页的
  // 「重新连接并验证」调了它。用户点完「更新 Worker」（同一个地址换了 bundle），前端还认着
  // 升级前那句「不支持」——接下来这几分钟每一轮消化都在前台跑那一两分钟的整理，页面一关就死。
  it('点过「更新 Worker」之后探测结论当场作废', async () => {
    let upgraded = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const isSelfUpdate = String(url).includes('self-update');
      if (isSelfUpdate) upgraded = true;
      const body = isSelfUpdate
        ? { success: true, data: { message: '已经更新到最新版本。' } }
        : { success: true, data: upgraded ? { backgroundJobs: true, instantBackground: true } : {} };
      return {
        status: 200,
        text: async () => JSON.stringify(body),
        headers: new Headers({ 'content-type': 'application/json' }),
      };
    }));

    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed(), '升级前是老 bundle').not.toBe('supported');
    await ActiveMsgClient.selfUpdateWorker();

    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed(), '不作废就得等用户刷新页面').toBe('supported');
  });
});

it('读结果附件的请求一直挂着：30 秒按失败算，早于结果分发队列放行的 60 秒', async () => {
  reiClient.getAttachment.mockReturnValue(new Promise(() => {}));
  const { timeout } = AbortSignal;
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => ms === 30_000 ? AbortSignal.abort(new DOMException('timeout', 'TimeoutError')) : timeout.call(AbortSignal, ms));
  await expect(ActiveMsgClient.readAttachment({ version: 1, namespace: 'n', key: 'k', taskUuid: 't', occurrenceMs: 1, expiresAt: 2 })).rejects.toThrow('timeout');
});

describe('后台任务的采样参数', () => {
  it('传了就原样带上去', async () => {
    await schedule({ temperature: 0.3, maxTokens: 8000 });

    const task = scheduledTask();
    expect(task.temperature).toBe(0.3);
    expect(task.maxTokens).toBe(8000);
  });

  it('没传就一个字段都不写（让上游按它自己的规矩来，别凭空塞默认值）', async () => {
    await schedule();

    const task = scheduledTask();
    expect(task).not.toHaveProperty('temperature');
    expect(task).not.toHaveProperty('maxTokens');
  });
});

// 云端生成（代跑）走同一个入口，多带几样：思考参数、独立命名空间、客户端先定好的 uuid、
// 用途标记，以及「每次都覆盖凭据行」——本机指纹底账记着传过，不代表云端那行还是这一份。
describe('代跑任务的额外字段', () => {
  const genRow = { credId: 'char:c-bg/gen-dream', value: { apiUrl: 'https://api.example/v1/chat/completions', apiKey: 'sk', primaryModel: 'm' } };
  const scheduleGen = () => schedule({
    kind: 'cloud-gen', credRow: genRow, namespace: 'amsg:cloud-gen', jobKey: 'gen:job-1',
    uuid: '6f1c2e8a-3b4d-4c5e-9f60-718293a4b5c6', metadata: { amsgCloudGenPurpose: 'dream' },
    extraBody: { reasoning_effort: 'high' },
  });

  it('思考参数进 llmExtraBody，uuid 与用途标记写上任务，输入放进代跑自己的命名空间', async () => {
    await scheduleGen();
    const task = scheduledTask();
    expect(task.llmExtraBody).toEqual({ reasoning_effort: 'high' });
    expect(task.uuid).toBe('6f1c2e8a-3b4d-4c5e-9f60-718293a4b5c6');
    expect(task.metadata).toMatchObject({ amsgKind: 'cloud-gen', amsgCloudGenPurpose: 'dream', amsgJobId: 'job-1' });
    expect(task.credRefs).toEqual({ chat: genRow.credId });
    const statePayload = capturedPayloads.find((p) => Array.isArray(p?.entries)) ?? null;
    const putArgs = reiClient.putClientState.mock.calls.flat();
    expect(JSON.stringify(putArgs) + JSON.stringify(statePayload)).toContain('amsg:cloud-gen');
  });

  it('凭据行每次都传，不看指纹底账', async () => {
    await scheduleGen();
    await scheduleGen();
    expect(reiClient.putLlmCredentials).toHaveBeenCalledTimes(2);
  });
});

describe('代跑能力探测', () => {
  const configCheck = (data: unknown) => vi.stubGlobal('fetch', vi.fn(async () => ({
    status: 200,
    text: async () => JSON.stringify({ success: true, data }),
    headers: new Headers({ 'content-type': 'application/json' }),
  })));

  it('报了 cloudGen 才算支持；跟后台任务共用一次探测', async () => {
    configCheck({ backgroundJobs: true, instantBackground: true, cloudGen: true, cloudGenPurposes: ['schedule', 'date'] });
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('schedule')).toBe('supported');
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('supported');
    expect((globalThis.fetch as any).mock.calls.length).toBe(1);
  });

  it('认识后台任务、但还不认识代跑的老 bundle → 不支持（门牌整理照常）', async () => {
    configCheck({ backgroundJobs: true, instantBackground: true });
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('schedule')).toBe('unsupported');
    expect(await ActiveMsgClient.probeBackgroundJobSupportDetailed()).toBe('supported');
  });

  // 旧 Worker 收到不认识的功能会判成坏输入、又送不回失败结果，客户端只能干等 20 分钟。
  it('按功能问：清单里有才算支持；没报清单的旧 bundle 只认日程、人格模拟、梦境', async () => {
    configCheck({ backgroundJobs: true, instantBackground: true, cloudGen: true });
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('schedule')).toBe('supported');
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('dream')).toBe('supported');
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('date')).toBe('unsupported');
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('memory-extract')).toBe('unsupported');

    forgetBackgroundJobProbe();
    configCheck({ backgroundJobs: true, instantBackground: true, cloudGen: true, cloudGenPurposes: ['schedule', 'date'] });
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('date')).toBe('supported');
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('dream')).toBe('unsupported');
  });

  it('还有功能不认识的答案只当阶段性结论，隔几分钟重问：Worker 可能在这期间更新过', async () => {
    configCheck({ backgroundJobs: true, instantBackground: true, cloudGen: true });
    const t0 = Date.now();
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('date')).toBe('unsupported');
    configCheck({ backgroundJobs: true, instantBackground: true, cloudGen: true, cloudGenPurposes: ['schedule', 'persona-sim', 'dream', 'date', 'memory-extract'] });
    vi.spyOn(Date, 'now').mockReturnValue(t0 + 6 * 60_000);
    expect(await ActiveMsgClient.probeCloudGenSupportDetailed('date')).toBe('supported');
  });
});
