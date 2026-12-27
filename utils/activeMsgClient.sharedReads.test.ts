// utils/activeMsgClient.sharedReads.test.ts
//
// 冷启动和打开设置页时，好几处会在同一小会儿里各问一遍 /config-check、/cron-trigger。
// 钉住：打开合用的几处只发一次请求；一方等不及不连累别人；没问到答案不留着；
// 连接、更新后核对版本、用户点刷新、发消息路上的重探（都不打开合用）每次真去问。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { reiClient } = vi.hoisted(() => ({
  reiClient: { init: vi.fn(), getCapabilities: vi.fn(), setServerFeatures: vi.fn() },
}));
vi.mock('@rei-standard/amsg-client', () => ({ ReiClient: vi.fn(() => reiClient) }));
vi.mock('./keepAlive', () => ({
  KeepAlive: { init: vi.fn().mockResolvedValue(undefined), reregister: vi.fn().mockResolvedValue(undefined) },
}));

const config = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock('./activeMsgStore', () => ({
  ActiveMsgStore: {
    ensureUserId: async () => '3f2b1c8a-9d4e-4a1b-8c2d-000000000077',
    getGlobalConfig: async () => ({
      userId: '3f2b1c8a-9d4e-4a1b-8c2d-000000000077', workerUrl: 'https://amsg.example.workers.dev', serverToken: 'shared', ...config.value,
    }),
    saveGlobalConfig: vi.fn().mockResolvedValue(undefined),
  },
}));

import { ActiveMsgClient, forgetBackgroundJobProbe } from './activeMsgClient';
import { handleRescuePush, probeRescueOnStartup, resetRescueProbeForTest } from './amsgRescueProbe';

const DATA = { instantTick: true, instantBackground: true, backgroundJobs: true, cloudGen: true, supported: true, enabled: true, workerVersion: '2026-01-01' };
const reply = (status = 200, body: unknown = { success: true, data: DATA }) => ({
  status, text: async () => JSON.stringify(body), headers: new Headers({ 'content-type': 'application/json' }),
});
let fetchMock: ReturnType<typeof vi.fn>;
const hits = (path: string) => fetchMock.mock.calls.filter(([url]) => String(url).endsWith(`/${path}`)).length;

beforeEach(() => {
  config.value = {};
  forgetBackgroundJobProbe(); // 顺带清掉合用的那几份，用例之间不串
  fetchMock = vi.fn(async () => reply());
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('/config-check 合用', () => {
  it('同一小会儿里的三处探测只发一次请求，各自拿到自己的结论', async () => {
    const [instant, version] = await Promise.all([
      ActiveMsgClient.probeInstantChatSupport({ share: true }),
      ActiveMsgClient.probeWorkerVersion({ share: true, timeoutMs: 1000 }),
    ]);
    expect(instant).toBe(true);
    expect(version.deployed).toBe('2026-01-01');
    await expect(ActiveMsgClient.probeCloudGenSupportDetailed('schedule')).resolves.toBe('supported');
    expect(hits('config-check')).toBe(1);
  });

  it('过了几秒、换了 Worker 或换了密钥，都重新问', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await ActiveMsgClient.probeWorkerVersion({ share: true });
    vi.setSystemTime(Date.now() + 5_000);
    await ActiveMsgClient.probeWorkerVersion({ share: true });
    expect(hits('config-check')).toBe(2);
    config.value = { serverToken: 'changed' };
    await ActiveMsgClient.probeWorkerVersion({ share: true });
    config.value = { serverToken: 'changed', workerUrl: 'https://other.example.workers.dev' };
    await ActiveMsgClient.probeWorkerVersion({ share: true });
    expect(hits('config-check')).toBe(4);
  });

  it('不打开合用的每次真去问，并让之后合用的拿不到更旧的答案', async () => {
    await ActiveMsgClient.probeWorkerVersion({ share: true });
    await ActiveMsgClient.probeWorkerVersion();
    await ActiveMsgClient.probeInstantChatSupportDetailed({ timeoutMs: 3000 });
    expect(hits('config-check')).toBe(3);
    await ActiveMsgClient.probeWorkerVersion({ share: true });
    expect(hits('config-check')).toBe(4);
  });

  it.each([
    ['5xx', () => reply(503, { success: false })],
    ['200 但自称没成功', () => reply(200, { success: false })],
    ['断网', () => { throw new TypeError('Failed to fetch'); }],
  ])('没问到答案（%s）不留着，下一次重新问', async (_name, fail) => {
    fetchMock.mockImplementationOnce(async () => fail());
    await expect(ActiveMsgClient.probeWorkerVersion({ share: true })).resolves.toMatchObject({ state: 'unknown' });
    await expect(ActiveMsgClient.probeWorkerVersion({ share: true })).resolves.toMatchObject({ deployed: '2026-01-01' });
    expect(hits('config-check')).toBe(2);
  });

  it('一方超时只是自己先走，不掐断别人在等的那一份', async () => {
    let answer!: (value: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const impatient = ActiveMsgClient.probeWorkerVersion({ share: true, timeoutMs: 20 });
    const patient = ActiveMsgClient.probeInstantChatSupport({ share: true });
    await expect(impatient).resolves.toMatchObject({ state: 'unknown' });
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(false);
    answer(reply());
    await expect(patient).resolves.toBe(true);
    expect(hits('config-check')).toBe(1);
  });

  // 推送说的是「刚刚开启」，拿几秒前的答案会以为还关着。
  it('救援探测：冷启动那次可以合用，收到「已开启」推送那次真去问', async () => {
    config.value = { initializedAt: 1 };
    resetRescueProbeForTest();
    await ActiveMsgClient.probeWorkerVersion({ share: true });
    await probeRescueOnStartup();
    expect(hits('config-check')).toBe(1);
    await handleRescuePush(Date.now());
    expect(hits('config-check')).toBe(2);
  });

  it('Worker 更新成功后，更新前问到的（包括还在路上的）都不再合用', async () => {
    let answerOld!: (value: unknown) => void;
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => { answerOld = resolve; }));
    const before = ActiveMsgClient.probeWorkerVersion({ share: true });
    await vi.waitFor(() => expect(hits('config-check')).toBe(1));
    await ActiveMsgClient.selfUpdateWorker();
    answerOld(reply(200, { success: true, data: { ...DATA, workerVersion: '2020-01-01' } }));
    await before;
    await expect(ActiveMsgClient.probeWorkerVersion({ share: true })).resolves.toMatchObject({ deployed: '2026-01-01' });
  });
});

describe('/cron-trigger 合用', () => {
  it('同时问的几处只发一次；开关动过之后重新问；不打开合用的每次真去问', async () => {
    await Promise.all([
      ActiveMsgClient.getCronTriggerState({ share: true }),
      ActiveMsgClient.getCronTriggerState({ share: true }),
    ]);
    expect(hits('cron-trigger')).toBe(1);
    await ActiveMsgClient.setCronTriggerEnabled(false); // POST 同一个端点
    await ActiveMsgClient.getCronTriggerState({ share: true });
    expect(hits('cron-trigger')).toBe(3);
    await ActiveMsgClient.getCronTriggerState();
    expect(hits('cron-trigger')).toBe(4);
  });
});
