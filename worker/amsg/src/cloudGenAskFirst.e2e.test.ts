/**
 * 「重新发起前先问云端」的端到端回归：真提交口、真账本补收、真上游、真 SQLite，只有模型是假的。
 *
 * 钉的是要不要再付一次钱：上一份好了直接用、在跑就等、确定没了才重来；停止后重来不被旧的挡住；
 * 同一角色同一功能的两件不同的事各跑各的。
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  config: {
    userId: '3f2b1c8a-9d4e-4a1b-8c2d-000000000044', workerUrl: 'https://amsg-ask-first.test',
    serverToken: 'ask-token', llmCredentialsSupported: true,
  },
  landed: [] as string[],
}));
vi.mock('../../../utils/keepAlive', () => ({ KeepAlive: { init: vi.fn(async () => {}), reregister: vi.fn(async () => {}) } }));
vi.mock('../../../utils/activeMsgStore', () => ({
  ActiveMsgStore: {
    ensureUserId: async () => h.config.userId, getGlobalConfig: async () => ({ ...h.config }), saveGlobalConfig: vi.fn(async () => {}),
    countInboxMessages: async () => 0, listInboxMessages: async () => [],
  },
}));
vi.mock('../../../utils/amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));
vi.mock('../../../utils/analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../../../utils/cloudGen/landers', () => ({
  loadCloudGenLander: async () => ({ land: async (response: any) => { h.landed.push(response.choices[0].message.content); return 'landed'; } }),
}));

import { startAmsgWorker, type AmsgWorkerE2e } from '../../../test/helpers/amsgWorkerE2e';
import { trySubmitCloudGeneration } from '../../../utils/cloudGen/submit';
import { cancelCloudGenJob, CLOUD_GEN_LOST, CLOUD_GEN_STUCK_MS, getCloudGenJobById, markCloudGenJobFailed } from '../../../utils/cloudGen/registry';
import { ActiveMsgClient, forgetBackgroundJobProbe } from '../../../utils/activeMsgClient';

let server: AmsgWorkerE2e;
/** 模型收到的每一次请求；release 让它答复。 */
let calls: Array<{ text: string; release: () => void }>;
const callsOf = (text: string) => calls.filter((call) => call.text === text);

beforeEach(async () => {
  localStorage.clear();
  h.landed.length = 0;
  calls = [];
  forgetBackgroundJobProbe();
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  server = await startAmsgWorker(h.config, (body) => new Promise((resolve) => {
    const text = JSON.parse(body).messages[0].content;
    calls.push({ text, release: () => resolve(`${text}的结果`) });
  }));
});
afterEach(() => { vi.useRealTimers(); server.db.close(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const submit = (subject: string) => trySubmitCloudGeneration({
  purpose: 'check-phone', subject, char: { id: 'c1', name: '角色' }, messages: [{ role: 'user', content: subject }], params: {},
  api: { baseUrl: 'https://llm.test/v1', apiKey: 'sk-gen', model: 'gen-model' }, context: {}, apiMeta: { appName: '查手机', purpose: '测试' },
});
/** 交出去并让起跳器开跑，停在模型还没答复的时候。 */
const start = async (subject: string) => {
  const { route, jobId } = await submit(subject) as { route: string; jobId: string };
  expect(route).toBe('cloud');
  const before = calls.length;
  const running = server.fire(getCloudGenJobById(jobId)!.uuid);
  await vi.waitFor(() => expect(calls.length).toBe(before + 1));
  return { jobId, running, reply: async () => { calls[before].release(); await running; } };
};

it('判丢之后再发起：结果其实在账本上，直接用，没有第二次模型请求', async () => {
  const { jobId, reply } = await start('通话记录');
  await reply();
  markCloudGenJobFailed(jobId, CLOUD_GEN_LOST);
  expect(await submit('通话记录')).toEqual({ route: 'landed', jobId });
  expect(h.landed).toEqual(['通话记录的结果']);
  expect(calls).toHaveLength(1);
});

it('还在跑时再发起：接着等那一份，不交新的也不撤旧的', async () => {
  const { jobId, reply } = await start('通话记录');
  expect(await submit('通话记录')).toEqual({ route: 'busy', jobId });
  expect(server.requests.filter((r) => r === 'POST /schedule-message')).toHaveLength(1);
  await reply();
  expect(await submit('通话记录')).toEqual({ route: 'landed', jobId });
  expect(calls).toHaveLength(1);
});

it('云端已经查不到：重新发起', async () => {
  const { route, jobId } = await submit('通话记录') as { route: string; jobId: string };
  expect(route).toBe('cloud');
  server.db.exec('DELETE FROM scheduled_messages');
  expect((await submit('通话记录')).route).toBe('cloud');
  expect(getCloudGenJobById(jobId)).toBeNull();
});

it('一直没开始跑：满了时限撤掉那条任务行，重新发起；在那之前接着等', async () => {
  const stuck = await submit('通话记录') as { jobId: string };
  const { uuid } = getCloudGenJobById(stuck.jobId)!;
  const at = Date.now();
  vi.useFakeTimers({ toFake: ['Date'], now: at + CLOUD_GEN_STUCK_MS - 60_000 });
  expect((await submit('通话记录')).route).toBe('busy');
  vi.setSystemTime(at + CLOUD_GEN_STUCK_MS + 1000);
  const again = await submit('通话记录') as { route: string; jobId: string };
  expect(again.route).toBe('cloud');
  expect(server.db.prepare('SELECT uuid FROM scheduled_messages').all()).toMatchObject([{ uuid: getCloudGenJobById(again.jobId)!.uuid }]);
  expect(uuid).not.toBe(getCloudGenJobById(again.jobId)!.uuid);
});

it('正在跑的在上游也是待执行；晚了很久才被领走的，从领走那一刻算，不会撤掉它', async () => {
  const { jobId } = await submit('通话记录') as { jobId: string };
  const { uuid } = getCloudGenJobById(jobId)!;
  const at = Date.now();
  vi.useFakeTimers({ toFake: ['Date'], now: at + CLOUD_GEN_STUCK_MS - 60_000 });
  const running = server.fire(uuid);
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  expect(await ActiveMsgClient.getRemoteTaskStatus(uuid)).toMatchObject({ state: 'pending', touchedAfterMs: expect.any(Number) });
  vi.setSystemTime(at + CLOUD_GEN_STUCK_MS + 60_000);
  expect(await submit('通话记录')).toEqual({ route: 'busy', jobId });
  calls[0].release();
  await running;
  expect(await submit('通话记录')).toEqual({ route: 'landed', jobId });
});

it('停止后马上重来：旧的那次模型请求被掐断，新的不用等它，也只有新的落地', async () => {
  const first = await start('通话记录');
  void cancelCloudGenJob(first.jobId);
  const second = await start('通话记录');
  await second.reply();
  await first.running;
  expect(await submit('通话记录')).toEqual({ route: 'landed', jobId: second.jobId });
  expect(h.landed).toEqual(['通话记录的结果']);
});

it('同一角色的两个手机应用同时上云，各自落地；同一个应用不重复', async () => {
  const call = await start('通话记录');
  const order = await start('购物订单');
  expect(await submit('通话记录')).toEqual({ route: 'busy', jobId: call.jobId });
  await order.reply();
  expect((await submit('购物订单')).route).toBe('landed');
  await call.reply();
  expect((await submit('通话记录')).route).toBe('landed');
  expect(h.landed).toEqual(['购物订单的结果', '通话记录的结果']);
  expect([callsOf('通话记录').length, callsOf('购物订单').length]).toEqual([1, 1]);
});
