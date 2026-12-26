// utils/cloudGen/submit.test.ts
// 代跑提交口的回归守卫：门的顺序、在飞登记先于网络请求、确定失败要撤回、起跳失败要撤任务
// 转本机、凭据行按用途命名且每次覆盖、请求体按本机出口的规则整理、埋点只报写死的枚举。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ready: true,
  config: {} as Record<string, unknown>,
  support: 'supported' as 'supported' | 'unsupported' | 'unknown',
  /** Worker 认识的功能；null = 都认识。 */
  knownPurposes: null as string[] | null,
  schedule: vi.fn(),
  cancelTask: vi.fn(async () => ({ alreadyGone: false })),
  clearClientStateValue: vi.fn(async () => {}),
  getRemoteTaskStatus: vi.fn(async (): Promise<unknown> => ({ state: 'pending' })),
  drain: vi.fn(async (): Promise<unknown[]> => []),
  maybeCreated: false,
  bySubject: true,
  probeGate: null as Promise<void> | null,
  probeCalls: 0,
  recordCloudApiCall: vi.fn(),
  settleCloudApiCall: vi.fn(),
  trackEvent: vi.fn(),
}));

vi.mock('../amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => h.ready }));
vi.mock('../activeMsgRuntime', () => ({ drainOutboxAndFlush: h.drain }));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://w.test', enabled: h.ready, ...h.config }) } }));
vi.mock('../activeMsgClient', () => ({
  ActiveMsgClient: {
    probeCloudGenSupportDetailed: async (purpose: string) => {
      h.probeCalls++;
      await h.probeGate;
      return h.knownPurposes && !h.knownPurposes.includes(purpose) ? 'unsupported' : h.support;
    },
    runsCloudGenBySubject: () => h.bySubject,
    scheduleBackgroundJob: h.schedule,
    cancelTask: h.cancelTask,
    clearClientStateValue: h.clearClientStateValue,
    getRemoteTaskStatus: h.getRemoteTaskStatus,
  },
  mayHaveCreatedBackgroundJob: () => h.maybeCreated,
  resolveChatMessagesForUpload: async (messages: unknown[]) => messages.map((m) => ({ ...(m as object) })),
}));
vi.mock('../apiCallLog', () => ({
  cloudApiCallLogId: (id: string) => `cloud-${id}`,
  recordCloudApiCall: h.recordCloudApiCall,
  settleCloudApiCall: h.settleCloudApiCall,
}));
vi.mock('../analytics', () => ({ trackEvent: h.trackEvent }));
vi.mock('./landers', () => ({ loadCloudGenLander: async () => ({}) }));

import { trySubmitCloudGeneration } from './submit';
import {
  cancelCloudGenJob, getCloudGenJob, getCloudGenJobById, closeCloudGenJob, CLOUD_GEN_LOST, isCloudGenJobClosed, isCloudGenJobStale, listCloudGenJobs, purgeCloudGenJobsForChar,
  putCloudGenJob, sweepStaleCloudGenJobs, updateCloudGenJob,
} from './registry';
import { bucketCloudGenElapsed, buildCloudGenAnalytics, trackCloudGenSwitch, trackMemoryResultUnused } from './analytics';
import { CLOUD_GEN_NAMESPACE, CLOUD_GEN_PURPOSES, type CloudGenPurpose } from '../amsgCloudGenJob';
import { CLOUD_GEN_SWITCHES } from './types';

const API = { baseUrl: 'https://api.example/v1', apiKey: 'sk-test', model: 'some-model' };
const input = (overrides: Record<string, unknown> = {}) => ({
  purpose: 'schedule' as const,
  char: { id: 'c1', name: '小明' },
  messages: [{ role: 'system', content: '设定' }, { role: 'user', content: '生成日程' }],
  params: { temperature: 0.85, max_tokens: 8000 },
  api: API,
  context: { dateKey: '2026-11-24' },
  apiMeta: { appName: '日程系统', charId: 'c1', charName: '小明', purpose: '生成当日日程' },
  ...overrides,
});

beforeEach(() => {
  localStorage.clear();
  h.ready = true;
  h.config = {};
  h.support = 'supported';
  h.knownPurposes = null;
  h.maybeCreated = false;
  h.bySubject = true;
  h.probeGate = null;
  h.probeCalls = 0;
  h.schedule.mockReset().mockResolvedValue({ uuid: 'ignored', dispatch: 'kicked' });
  h.cancelTask.mockClear();
  h.clearClientStateValue.mockClear();
  h.getRemoteTaskStatus.mockReset().mockResolvedValue({ state: 'pending' });
  h.drain.mockReset().mockResolvedValue([]);
  h.recordCloudApiCall.mockClear();
  h.settleCloudApiCall.mockClear();
  h.trackEvent.mockClear();
});
afterEach(() => vi.restoreAllMocks());

const running = (overrides: Record<string, unknown> = {}) => ({
  jobId: 'old-job', purpose: 'schedule' as const, charId: 'c1', charName: '小明', uuid: 'u-old',
  submittedAt: Date.now(), snapshotAt: Date.now(), status: 'running' as const, notify: false, context: null,
  ...overrides,
});

describe('门的顺序', () => {
  it('这套 API 没配齐 → 本机', async () => {
    expect(await trySubmitCloudGeneration(input({ api: { ...API, apiKey: '' } }))).toEqual({ route: 'local', reason: 'no-credentials' });
  });

  it.each(['http://localhost:11434/v1', 'http://127.0.0.1:1234/v1', 'http://192.168.1.8:8000/v1', 'http://nas.local/v1'])('模型地址 %s 云端连不到 → 本机，不问 Worker、不上传凭据、不进埋点', async (baseUrl) => {
    expect(await trySubmitCloudGeneration(input({ api: { ...API, baseUrl } }))).toEqual({ route: 'local', reason: 'api-unreachable' });
    expect(h.probeCalls).toBe(0);
    expect(h.schedule).not.toHaveBeenCalled();
    expect(h.trackEvent).not.toHaveBeenCalled();
  });

  it('2.0 没开 → 本机；功能的云端生成关着 → 本机', async () => {
    h.ready = false;
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'local', reason: 'amsg2-off' });
    h.ready = true;
    h.config = { cloudGen: { schedule: { enabled: false } } };
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'local', reason: 'feature-off' });
    expect(h.schedule).not.toHaveBeenCalled();
  });

  it('Worker 不认识代跑 → 本机', async () => {
    h.support = 'unsupported';
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'local', reason: 'worker-unsupported' });
  });

  it('旧 Worker 只认识原来几项：见面转本机，日程照常交', async () => {
    h.knownPurposes = ['schedule', 'persona-sim', 'dream'];
    expect(await trySubmitCloudGeneration(input({ purpose: 'date' }))).toEqual({ route: 'local', reason: 'worker-unsupported' });
    expect((await trySubmitCloudGeneration(input())).route).toBe('cloud');
  });

  // 新用途没归进任何一行，用户就没有地方关掉它。
  it('每个用途恰好归设置里的一行管，关掉那一行就在本机跑', async () => {
    expect(CLOUD_GEN_SWITCHES.flatMap((row) => row.purposes).sort()).toEqual([...CLOUD_GEN_PURPOSES].sort());
    for (const { key, purposes } of CLOUD_GEN_SWITCHES) {
      h.config = { cloudGen: { [key]: { enabled: false } } };
      for (const purpose of purposes) {
        expect(await trySubmitCloudGeneration(input({ purpose })), purpose).toEqual({ route: 'local', reason: 'feature-off' });
      }
    }
    expect(h.schedule).not.toHaveBeenCalled();
  });

  it('记忆的几种用途合用「记忆整理」：没存过就是开，只关别的不受影响，永远不通知', async () => {
    h.config = { cloudGen: { schedule: { enabled: false }, memory: { notify: true } } };
    for (const purpose of ['memory-extract', 'memory-compress', 'memory-digest', 'memory-plate']) {
      expect((await trySubmitCloudGeneration(input({ purpose }))).route, purpose).toBe('cloud');
    }
    expect(h.schedule.mock.calls.map(([job]) => job.jobInput.notify)).toEqual([null, null, null, null]);
    expect(h.schedule.mock.calls[0][0].credRow.credId).toBe('char:c1/gen-memory-extract');
  });

  it('上一份还在跑 → busy，不交新的也不撤旧的；关了开关、没配 API、Worker 连不通都一样：那一份已经付过费', async () => {
    putCloudGenJob(running());
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'busy', jobId: 'old-job' });
    h.getRemoteTaskStatus.mockRejectedValue(new Error('offline'));
    h.support = 'unknown';
    h.config = { cloudGen: { schedule: { enabled: false } } };
    expect(await trySubmitCloudGeneration(input({ api: { ...API, apiKey: '' } }))).toEqual({ route: 'busy', jobId: 'old-job' });
    expect(h.schedule).not.toHaveBeenCalled();
    expect(h.cancelTask).not.toHaveBeenCalled();
  });

  it('上一份刚交出去就已经好了 → landed，直接用', async () => {
    putCloudGenJob(running());
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    h.drain.mockImplementation(async () => { updateCloudGenJob('old-job', { status: 'landed', settledAt: Date.now() }); return []; });
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'landed', jobId: 'old-job' });
    expect(h.schedule).not.toHaveBeenCalled();
  });

  it('上一份失败、或云端查不到 → 重新发起', async () => {
    for (const status of [{ state: 'gone' }, { state: 'completed', lastError: { errorCode: 'LLM_CALL_FAILED', reason: '429' } }]) {
      putCloudGenJob(running());
      h.getRemoteTaskStatus.mockResolvedValue(status);
      expect((await trySubmitCloudGeneration(input())).route).toBe('cloud');
      localStorage.clear();
    }
    expect(h.schedule).toHaveBeenCalledTimes(2);
  });

  it('没有没落地的上一份：不多发请求', async () => {
    await trySubmitCloudGeneration(input());
    expect(h.getRemoteTaskStatus).not.toHaveBeenCalled();
    expect(h.drain).not.toHaveBeenCalled();
  });

  it('同一角色同一功能的两件不同的事：都交；同一件事只交一份', async () => {
    const send = (subject: string) => trySubmitCloudGeneration(input({ purpose: 'check-phone', subject }));
    expect((await send('call')).route).toBe('cloud');
    expect((await send('order')).route).toBe('cloud');
    expect((await send('call')).route).toBe('busy');
    expect(h.schedule).toHaveBeenCalledTimes(2);
    expect(h.schedule.mock.calls.map(([job]) => job.metadata.amsgCloudGenSubject)).toEqual(['call', 'order']);
    expect(listCloudGenJobs().map((r) => [r.subject, r.status])).toEqual([['call', 'running'], ['order', 'running']]);
  });

  it('Worker 还不会分开排、或这个功能一次只能做一件：第二件不交', async () => {
    h.bySubject = false;
    await trySubmitCloudGeneration(input({ purpose: 'check-phone', subject: 'call' }));
    expect(await trySubmitCloudGeneration(input({ purpose: 'check-phone', subject: 'order' }))).toEqual({ route: 'local', reason: 'occupied' });
    h.bySubject = true;
    await trySubmitCloudGeneration(input({ purpose: 'memory-compress', subject: 'box-1' }));
    expect(await trySubmitCloudGeneration(input({ purpose: 'memory-compress', subject: 'box-2' }))).toEqual({ route: 'local', reason: 'occupied' });
  });

  it('本机存储写不进去：不交任务，在本机生成', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('QuotaExceeded'); });
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'local', reason: 'submit-failed' });
    expect(h.schedule).not.toHaveBeenCalled();
  });

  it('同一件事两处同时过门：先登记的那份留着，后到的返回 busy', async () => {
    let answer!: () => void;
    h.probeGate = new Promise<void>((resolve) => { answer = resolve; });
    const turns = [];
    for (const from of ['一', '二']) {
      turns.push(trySubmitCloudGeneration(input({ purpose: 'check-phone', subject: 'call', context: { from } })));
      await vi.waitFor(() => expect(h.probeCalls).toBe(turns.length));
    }
    answer();
    const [first, second] = await Promise.all(turns);
    expect(first.route).toBe('cloud');
    expect(second).toEqual({ route: 'busy', jobId: (first as { jobId: string }).jobId });
    expect(getCloudGenJob('c1', 'check-phone')).toMatchObject({ status: 'running', context: { from: '一' } });
    expect(h.schedule).toHaveBeenCalledTimes(1);
  });

  it('判丢过、这次改在本机做：不再等那一份，免得晚到又写一遍', async () => {
    putCloudGenJob(running({ status: 'failed', settledAt: Date.now(), error: CLOUD_GEN_LOST }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    h.support = 'unknown';
    expect((await trySubmitCloudGeneration(input())).route).toBe('local');
    expect(isCloudGenJobClosed('old-job')).toBe(true);
  });

  it('停止后重来：新任务顺带顶替刚停下的那条，不等它撤完', async () => {
    putCloudGenJob(running());
    h.cancelTask.mockReturnValueOnce(new Promise(() => {}) as never);
    void cancelCloudGenJob('old-job');
    expect((await trySubmitCloudGeneration(input())).route).toBe('cloud');
    expect(h.schedule.mock.calls[0][0].supersedesUuid).toBe('u-old');
    // 之后再发起的，前面那条已经正常结束，不再带
    closeCloudGenJob(getCloudGenJob('c1', 'schedule')!.jobId);
    await trySubmitCloudGeneration(input());
    expect(h.schedule.mock.calls[1][0]).not.toHaveProperty('supersedesUuid');
  });

  it('上传途中按停止：登记当场收走，任务建成后补撤', async () => {
    let created!: () => void;
    h.schedule.mockImplementation(() => new Promise((resolve) => { created = () => resolve({ uuid: 'ignored', dispatch: 'kicked' }); }));
    const controller = new AbortController();
    const turn = trySubmitCloudGeneration(input({ signal: controller.signal }));
    await vi.waitFor(() => expect(created).toBeDefined());
    const { uuid } = getCloudGenJob('c1', 'schedule')!;
    controller.abort();
    expect(getCloudGenJob('c1', 'schedule')).toBeNull();
    await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledTimes(1));
    created();
    await turn;
    await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledTimes(2));
    expect(h.cancelTask).toHaveBeenLastCalledWith(uuid, { allowWhenDisabled: true });
  });

  it('问不到 Worker 且没有在飞的 → 本机', async () => {
    h.support = 'unknown';
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'local', reason: 'worker-unreachable' });
  });

  it('另一个功能在飞不挡这个功能', async () => {
    putCloudGenJob(running({ purpose: 'persona-sim' }));
    expect((await trySubmitCloudGeneration(input())).route).toBe('cloud');
  });

  it('纯文本请求在过门期间被停止：不登记、不交任务，抛出中断', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(trySubmitCloudGeneration(input({ signal: controller.signal }))).rejects.toMatchObject({ name: 'AbortError' });
    expect(getCloudGenJob('c1', 'schedule')).toBeNull();
    expect(h.schedule).not.toHaveBeenCalled();
  });

  it('消息里有文本和图片以外的内容 → 本机', async () => {
    const messages = [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: 'AA' } }] }];
    expect(await trySubmitCloudGeneration(input({ messages }))).toEqual({ route: 'local', reason: 'unsupported-content' });
  });
});

describe('交出去', () => {
  it('登记在发请求之前就写好，uuid 与任务一致；凭据行按用途命名、强制覆盖', async () => {
    let seenAtSubmit: ReturnType<typeof getCloudGenJob> = null;
    h.schedule.mockImplementation(async () => {
      seenAtSubmit = getCloudGenJob('c1', 'schedule');
      return { uuid: 'ignored', dispatch: 'kicked' };
    });
    const outcome = await trySubmitCloudGeneration(input());

    expect(outcome.route).toBe('cloud');
    expect(seenAtSubmit).toMatchObject({ status: 'running', notify: false, context: { dateKey: '2026-11-24' } });
    // 「可以切出去」只认 Worker 确认之后：上传那一刻还没有 acceptedAt，起跳成功后才有。
    expect(seenAtSubmit!.acceptedAt).toBeUndefined();
    expect(getCloudGenJob('c1', 'schedule')?.acceptedAt).toEqual(expect.any(Number));
    const args = h.schedule.mock.calls[0][0];
    expect(args).toMatchObject({
      kind: 'cloud-gen',
      namespace: CLOUD_GEN_NAMESPACE,
      uuid: seenAtSubmit!.uuid,
      jobId: (outcome as { jobId: string }).jobId,
      forceCredUpload: true,
      metadata: { amsgCloudGenPurpose: 'schedule' },
      credRow: { credId: 'char:c1/gen-schedule', value: { apiUrl: 'https://api.example/v1/chat/completions', apiKey: 'sk-test', primaryModel: 'some-model' } },
      temperature: 0.85,
      maxTokens: 8000,
    });
    expect(args.jobInput).toMatchObject({ purpose: 'schedule', charId: 'c1', notify: null, messages: input().messages });
    expect(h.recordCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ route: 'cloud-generation' }));
  });

  it('完成通知开着时把文案和点开后的去处交给 Worker', async () => {
    await trySubmitCloudGeneration(input({ purpose: 'dream', notifyCopy: { title: '小明', body: '梦做好了', target: 'app:date:c1' } }));
    expect(h.schedule.mock.calls[0][0].jobInput.notify).toEqual({ title: '小明', body: '梦做好了', target: 'app:date:c1' });
    expect(h.schedule.mock.calls[0][0].credRow.credId).toBe('char:c1/gen-dream');
  });

  it('见面重掷换掉的旧正文只进任务输入；没给时输入里没有这个字段', async () => {
    await trySubmitCloudGeneration(input({ purpose: 'date', dateRerollReplaces: '旧回复' }));
    expect(h.schedule.mock.calls[0][0].jobInput.dateRerollReplaces).toBe('旧回复');
    expect(JSON.stringify(getCloudGenJob('c1', 'date'))).not.toContain('旧回复');
    await trySubmitCloudGeneration(input());
    expect(h.schedule.mock.calls[1][0].jobInput).not.toHaveProperty('dateRerollReplaces');
  });

  it('服务端明确拒了 → 撤掉登记、调用记录标已顶替、转本机', async () => {
    h.schedule.mockRejectedValue(new Error('400'));
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'local', reason: 'submit-failed' });
    expect(getCloudGenJob('c1', 'schedule')).toBeNull();
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ ok: false, superseded: true }));
  });

  it('请求发出去没等到答复 → 登记留着、按已交出处理，不在本机重复生成', async () => {
    h.schedule.mockRejectedValue(new Error('timeout'));
    h.maybeCreated = true;
    const outcome = await trySubmitCloudGeneration(input());
    expect(outcome.route).toBe('cloud');
    expect(getCloudGenJobById((outcome as { jobId: string }).jobId)?.status).toBe('running');
  });

  it('交任务的请求走了半分钟以上还没回来：不去点名；返回之后照常', async () => {
    vi.stubGlobal('navigator', {}); // 不支持浏览器锁时，本页的也认得出来
    vi.useFakeTimers();
    try {
      let reply!: () => void;
      h.schedule.mockImplementation(() => new Promise((resolve) => { reply = () => resolve({ uuid: 'ignored', dispatch: 'kicked' }); }));
      h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
      const turn = trySubmitCloudGeneration(input({ purpose: 'check-phone' }));
      await vi.waitFor(() => expect(h.schedule).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(40_000);
      await sweepStaleCloudGenJobs();
      expect(h.getRemoteTaskStatus).not.toHaveBeenCalled();
      expect(getCloudGenJob('c1', 'check-phone')?.status).toBe('running');
      reply();
      expect((await turn).route).toBe('cloud');
      expect(getCloudGenJob('c1', 'check-phone')).toMatchObject({ status: 'running', acceptedAt: expect.any(Number) });
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('另一个标签页正在交任务：靠它持有的锁认出来，同样不点名；那一页没了就照常点名', async () => {
    const held: Array<{ name: string }> = [];
    vi.stubGlobal('navigator', { locks: {
      request: async (name: string, run: () => unknown) => { held.push({ name }); await run(); held.pop(); },
      query: async () => ({ held }),
    } });
    vi.resetModules();
    const otherTab = await import('./registry'); // 另一份模块实例：内存不共用，只共用 localStorage 和浏览器锁
    let sent!: () => void;
    const submitting = otherTab.whileSubmittingCloudGen('theirs', () => new Promise<void>((resolve) => { sent = resolve; }));
    putCloudGenJob(running({ jobId: 'theirs', purpose: 'check-phone', submittedAt: Date.now() - 31_000 }));
    await sweepStaleCloudGenJobs();
    expect(h.getRemoteTaskStatus).not.toHaveBeenCalled();
    sent();
    await submitting;
    await sweepStaleCloudGenJobs();
    expect(h.getRemoteTaskStatus).toHaveBeenCalledWith('u-old');
    vi.unstubAllGlobals();
  });

  it('传了很久才断、没等到答复：从断开那一刻起再等半分钟才去问', async () => {
    vi.useFakeTimers();
    try {
      h.maybeCreated = true;
      h.schedule.mockImplementation(() => new Promise((_, reject) => { setTimeout(() => reject(new Error('断网')), 40_000); }));
      const turn = trySubmitCloudGeneration(input({ purpose: 'check-phone' }));
      await vi.waitFor(() => expect(h.schedule).toHaveBeenCalled());
      await vi.advanceTimersByTimeAsync(40_000);
      expect((await turn).route).toBe('cloud');
      const record = () => getCloudGenJob('c1', 'check-phone')!;
      expect(isCloudGenJobStale(record())).toBe(false);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(isCloudGenJobStale(record())).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('起跳器没叫醒 → 撤任务、撤输入、转本机，漏网结果也不再落地', async () => {
    h.schedule.mockResolvedValue({ uuid: 'ignored', dispatch: 'kick_failed' });
    let uuid = '';
    let jobId = '';
    h.schedule.mockImplementation(async (args: any) => { uuid = args.uuid; jobId = args.jobId; return { uuid, dispatch: 'kick_failed' }; });
    expect(await trySubmitCloudGeneration(input())).toEqual({ route: 'local', reason: 'kick-failed' });
    await vi.waitFor(() => expect(h.clearClientStateValue).toHaveBeenCalledWith(CLOUD_GEN_NAMESPACE, `gen:${jobId}`, { allowWhenDisabled: true }));
    expect(h.cancelTask).toHaveBeenCalledWith(uuid, { allowWhenDisabled: true });
    expect(getCloudGenJob('c1', 'schedule')).toBeNull();
    expect(isCloudGenJobClosed(jobId)).toBe(true);
  });
});

describe('上传途中被别处撤回', () => {
  /** 交任务，停在上传那一步；finish 决定上传怎么收场。order 记下任务建成和取消的先后。 */
  const upload = async (purpose: CloudGenPurpose = 'schedule') => {
    const order: string[] = [];
    let finish!: (end: { dispatch: string } | Error) => void;
    h.schedule.mockImplementation(() => new Promise((resolve, reject) => {
      finish = (end) => {
        order.push('上传返回');
        if (end instanceof Error) reject(end); else resolve({ uuid: 'ignored', ...end });
      };
    }));
    h.cancelTask.mockImplementation(async () => { order.push('取消'); return { alreadyGone: false }; });
    const calls = h.schedule.mock.calls.length;
    const turn = trySubmitCloudGeneration(input({ purpose }));
    await vi.waitFor(() => expect(h.schedule.mock.calls.length).toBe(calls + 1));
    return { turn, order, finish, record: getCloudGenJob('c1', purpose)! };
  };

  it.each(CLOUD_GEN_PURPOSES)('%s：任务建成后再取消一次，不转本机、不算交出过', async (purpose) => {
    const { turn, order, finish, record } = await upload(purpose);
    await cancelCloudGenJob(record.jobId);
    finish({ dispatch: 'kicked' });
    expect(await turn).toEqual({ route: 'cloud', jobId: record.jobId });
    await vi.waitFor(() => expect(order).toEqual(['取消', '上传返回', '取消']));
    expect(h.cancelTask).toHaveBeenLastCalledWith(record.uuid, { allowWhenDisabled: true });
    await vi.waitFor(() => expect(h.clearClientStateValue).toHaveBeenLastCalledWith(
      CLOUD_GEN_NAMESPACE, purpose === 'date' ? 'date-reply:c1' : `gen:${record.jobId}`, { allowWhenDisabled: true }));
    expect(getCloudGenJob('c1', purpose)).toBeNull();
    expect(h.trackEvent).not.toHaveBeenCalled();
  });

  it('删角色撤的也补', async () => {
    const { turn, order, finish } = await upload();
    await purgeCloudGenJobsForChar('c1');
    finish({ dispatch: 'kicked' });
    await turn;
    await vi.waitFor(() => expect(order).toEqual(['取消', '上传返回', '取消']));
  });

  it('删角色时有两份在传：前一份的取消还没返回，后一份没交成也不转本机', async () => {
    const first = await upload('dream');
    const second = await upload('schedule');
    h.cancelTask.mockReturnValue(new Promise(() => {})); // 取消请求挂着
    void purgeCloudGenJobsForChar('c1');
    await vi.waitFor(() => expect(getCloudGenJob('c1', 'schedule')).toBeNull());
    second.finish(new Error('400'));
    expect(await second.turn).toEqual({ route: 'cloud', jobId: second.record.jobId });
    first.finish({ dispatch: 'kicked' });
    await first.turn;
  });

  it('见面补撤时已经交了下一轮：不清按角色共用的那条回复', async () => {
    const { turn, finish, record } = await upload('date');
    await cancelCloudGenJob(record.jobId);
    h.clearClientStateValue.mockClear();
    putCloudGenJob({ ...record, jobId: 'next', uuid: 'next-uuid' });
    finish({ dispatch: 'kicked' });
    await turn;
    await vi.waitFor(() => expect(h.clearClientStateValue).toHaveBeenCalledWith(CLOUD_GEN_NAMESPACE, `gen:${record.jobId}`, { allowWhenDisabled: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.clearClientStateValue).not.toHaveBeenCalledWith(CLOUD_GEN_NAMESPACE, 'date-reply:c1', expect.anything());
  });

  it.each([
    ['服务端明确拒了', new Error('400'), false],
    ['没等到答复', new Error('timeout'), true],
    ['没能立刻开跑', { dispatch: 'kick_failed' }, false],
  ])('%s：同样撤云端，不在本机生成已经撤回的事', async (_name, end, maybeCreated) => {
    h.maybeCreated = maybeCreated;
    const { turn, order, finish, record } = await upload();
    await cancelCloudGenJob(record.jobId);
    finish(end);
    expect(await turn).toEqual({ route: 'cloud', jobId: record.jobId });
    await vi.waitFor(() => expect(order).toEqual(['取消', '上传返回', '取消']));
    expect(getCloudGenJob('c1', 'schedule')).toBeNull();
  });

  it('补撤失败留下日志', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { turn, finish, record } = await upload();
    await cancelCloudGenJob(record.jobId);
    warn.mockClear();
    const offline = new Error('断网');
    h.cancelTask.mockRejectedValue(offline);
    finish({ dispatch: 'kicked' });
    await turn;
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('取消云端任务失败'), expect.objectContaining({ jobId: record.jobId }), offline));
  });

  it('上传返回之前结果就已正常落地的不是撤回：不去取消', async () => {
    const { turn, order, finish, record } = await upload('memory-extract');
    closeCloudGenJob(record.jobId); // 后台用途处理完就收走
    finish({ dispatch: 'kicked' });
    expect(await turn).toEqual({ route: 'cloud', jobId: record.jobId });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order).toEqual(['上传返回']);
  });
});

describe('与本机请求一致', () => {
  it('Claude 温度按本机出口规则封顶到 1；其余字段原样进 extraBody', async () => {
    await trySubmitCloudGeneration(input({
      api: { ...API, model: 'claude-sonnet-4-5' },
      params: { temperature: 1.1, max_tokens: 8192, reasoning_effort: 'high' },
    }));
    expect(h.schedule.mock.calls[0][0]).toMatchObject({ temperature: 1, maxTokens: 8192, extraBody: { reasoning_effort: 'high' } });
  });

  it('弃用采样参数的模型不带温度（本机出口也会摘掉）', async () => {
    await trySubmitCloudGeneration(input({ api: { ...API, model: 'gpt-5-mini' }, params: { temperature: 0.98, max_tokens: 24000, top_p: 0.9 } }));
    const args = h.schedule.mock.calls[0][0];
    expect(args).not.toHaveProperty('temperature');
    expect(args.extraBody).toBeUndefined();
    expect(args.maxTokens).toBe(24000);
  });
});

describe('埋点只报写死的枚举', () => {
  it('配置状态类的原因不报，Worker 类的报', () => {
    expect(buildCloudGenAnalytics('schedule', 'local', 'amsg2-off')).toBeNull();
    expect(buildCloudGenAnalytics('schedule', 'local', 'feature-off')).toBeNull();
    expect(buildCloudGenAnalytics('schedule', 'local', 'no-credentials')).toBeNull();
    expect(buildCloudGenAnalytics('dream', 'local', 'kick-failed')).toEqual({ 功能: '梦境', 结果: '转本机', 原因: '没能开跑' });
    expect(buildCloudGenAnalytics('persona-sim', 'landed')).toEqual({ 功能: '人格模拟', 结果: '已落地', 云端用时: '未知' });
  });

  it('沿用上一份报原因；判丢后晚到的另带一项', () => {
    expect(buildCloudGenAnalytics('check-phone', 'reused', 'landed')).toEqual({ 功能: '查手机', 结果: '沿用上一份', 原因: '已经落地' });
    expect(buildCloudGenAnalytics('memory-plate', 'reused', 'waiting')).toEqual({ 功能: '门牌整理', 结果: '沿用上一份', 原因: '接着等' });
    expect(buildCloudGenAnalytics('schedule', 'reused', 'POISON' as any)).toBeNull();
    expect(buildCloudGenAnalytics('date', 'landed', { late: true })).toMatchObject({ 结果: '已落地', 晚到: '是' });
    expect(buildCloudGenAnalytics('date', 'landed', { late: false })).not.toHaveProperty('晚到');
  });

  it('用时分档的边界', () => {
    expect([0, 59_999, 60_000, 179_999, 180_000, 299_999, 300_000, 3_600_000].map(bucketCloudGenElapsed))
      .toEqual(['1分钟内', '1分钟内', '1-3分钟', '1-3分钟', '3-5分钟', '3-5分钟', '5分钟以上', '5分钟以上']);
    // 没有、算不出来、钟没对齐成负数，都是未知。
    expect([undefined, NaN, Infinity, -1].map(bucketCloudGenElapsed)).toEqual(['未知', '未知', '未知', '未知']);
  });

  it('收尾带用时和期间离开过；查不到登记时不报离开过', () => {
    expect(buildCloudGenAnalytics('schedule', 'landed', { elapsedMs: 90_000, leftPage: false }))
      .toEqual({ 功能: '日程', 结果: '已落地', 云端用时: '1-3分钟', 期间离开过: '否' });
    expect(buildCloudGenAnalytics('dream', 'discarded', { leftPage: true, discardReason: 'stale' }))
      .toEqual({ 功能: '梦境', 结果: '已丢弃', 云端用时: '未知', 期间离开过: '是', 原因: '现场变了' });
    expect(buildCloudGenAnalytics('dream', 'discarded', { discardReason: 'unregistered' }))
      .toEqual({ 功能: '梦境', 结果: '已丢弃', 云端用时: '未知', 原因: '查不到登记' });
  });

  it('失败原因按白名单从错误码映射；单次调用撞 10 分钟上限靠超时字样认出来', () => {
    const reasonOf = (code: string, message = '') => buildCloudGenAnalytics('schedule', 'failed', { error: { code, message } })?.原因;
    expect(reasonOf('AGENTIC_TOTAL_TIMEOUT')).toBe('超时');
    expect(reasonOf('llm-timeout')).toBe('超时');
    expect(reasonOf('generation-failed', 'The operation was aborted due to timeout')).toBe('超时');
    expect(reasonOf('generation-failed', 'runtime output broken')).toBe('其他');
    expect(reasonOf('LLM_CALL_FAILED', 'AI API error: 504 Gateway Timeout')).toBe('模型报错');
    expect(reasonOf('invalid-output')).toBe('结果不合格');
    expect(reasonOf('attachment-missing')).toBe('结果取不回');
    expect(reasonOf('lost')).toBe('任务丢失');
    expect(reasonOf('input-missing')).toBe('输入丢失');
    expect(buildCloudGenAnalytics('schedule', 'failed')?.原因).toBe('其他');
  });

  it('记忆整理落地之后没用上的：三种固定原因，与收尾时的原因不同名；认不出的不报', () => {
    for (const reason of ['voided', 'unusable', 'write-failed'] as const) trackMemoryResultUnused('memory-compress', reason);
    expect(h.trackEvent.mock.calls).toEqual([
      ['云端生成', { 功能: '记忆压缩', 结果: '已丢弃', 原因: '整理作废' }],
      ['云端生成', { 功能: '记忆压缩', 结果: '失败', 原因: '内容不可用' }],
      ['云端生成', { 功能: '记忆压缩', 结果: '失败', 原因: '写入失败' }],
    ]);
    for (const poison of ['POISON-小明-sk-test', 'constructor']) {
      trackMemoryResultUnused('memory-compress', poison as any);
      trackMemoryResultUnused(poison as any, 'voided');
    }
    expect(h.trackEvent).toHaveBeenCalledTimes(3);
  });

  it('运行时字符串混进来也不会出现在上报里', () => {
    const poison = 'POISON-小明-sk-test';
    expect(buildCloudGenAnalytics(poison as any, 'submitted')).toBeNull();
    expect(buildCloudGenAnalytics('schedule', poison as any)).toBeNull();
    expect(buildCloudGenAnalytics('schedule', 'local', poison as any)).toBeNull();
    // 原型链上的名字也不算命中。
    expect(buildCloudGenAnalytics('schedule', 'constructor' as any)).toBeNull();
    expect(buildCloudGenAnalytics('schedule', 'local', 'constructor' as any)).toBeNull();
  });

  it('错误码和报错原文塞毒药串，失败原因只会是「其他」，原文不进上报', () => {
    const poison = 'sk-POISON https://x';
    for (const error of [
      { code: poison, message: poison },
      { code: poison, message: `${poison} timed out` },
      { code: 'constructor', message: poison },
      { code: 'generation-failed', message: poison },
    ]) {
      const data = buildCloudGenAnalytics('persona-sim', 'failed', { error, discardReason: poison as any, leftPage: false });
      expect(data).toEqual({ 功能: '人格模拟', 结果: '失败', 云端用时: '未知', 期间离开过: '否', 原因: '其他' });
    }
    expect(buildCloudGenAnalytics('dream', 'discarded', { discardReason: poison as any })).toEqual({ 功能: '梦境', 结果: '已丢弃', 云端用时: '未知' });
  });

  it('切换云端生成：改了哪个开关报哪个，认不出的功能不报', () => {
    trackCloudGenSwitch('dream', { enabled: false });
    trackCloudGenSwitch('schedule', { notify: true });
    trackCloudGenSwitch('memory', { enabled: false });
    trackCloudGenSwitch('POISON' as any, { enabled: true });
    expect(h.trackEvent.mock.calls).toEqual([
      ['切换云端生成', { 功能: '梦境', 开关: '云端生成', 动作: '关' }],
      ['切换云端生成', { 功能: '日程', 开关: '完成时通知', 动作: '开' }],
      ['切换云端生成', { 功能: '记忆整理', 开关: '云端生成', 动作: '关' }],
    ]);
  });

  it('一次成功提交只发一条，属性里没有角色、模型或地址', async () => {
    await trySubmitCloudGeneration(input());
    expect(h.trackEvent).toHaveBeenCalledTimes(1);
    expect(h.trackEvent).toHaveBeenCalledWith('云端生成', { 功能: '日程', 结果: '已交云端' });
    expect(JSON.stringify(h.trackEvent.mock.calls)).not.toMatch(/小明|sk-test|api\.example|some-model/);
  });
});
