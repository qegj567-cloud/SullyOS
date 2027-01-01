/** 云端生成的回复由 Worker 锁手机（docs/app-lock.md「云端生成的回复」）。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeLatch } from '../../../test/fixtures/fakeLatch';
import { AMSG_CHAT_PRESENCE_KEY } from '../../../utils/amsgChatPresence';
import { AMSG_FIRE_PACK_KEY, AMSG_SILENT_MARK, FIRE_PACK_VERSION } from '../../../utils/amsgFirePack';
import { phoneLockReference } from '../../../utils/latch';
import { AMSG_TOOL_CONFIG_KEY, AMSG_TOOL_PACK_KEY } from '../../../utils/amsgToolPack';
import { amsgFireSettled, amsgHooks } from './index';

const NOW = new Date();
const CHAR_ID = 'char-lock';
const TASK_UUID = '11111111-2222-4333-8444-555555555555';
const MIN = 60_000;
const LOCK = '[[ACTION:LOCK | phone | 学习 | 45 | 写作业]]';
const REFERENCE = phoneLockReference('default', CHAR_ID);

let latch: ReturnType<typeof installFakeLatch>;
beforeEach(() => {
  for (const method of ['log', 'warn'] as const) vi.spyOn(console, method).mockImplementation(() => {});
  latch = installFakeLatch();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** 跑一次定时主动消息：onBeforeFire → 生成期间的变化 → onLLMOutput。 */
const fire = async (output: string, opts: {
  reference?: string | null; latchKey?: string | null; presence?: string;
  /** 在 onLLMOutput 还没跑完时拿到 scratch 和几个口子，模拟上游不等它就收尾。 */
  onStarted?: (run: any) => void;
} = {}) => {
  const reference = opts.reference === undefined ? REFERENCE : opts.reference;
  const latchKey = opts.latchKey === undefined ? 'latch-key' : opts.latchKey;
  const rows = new Map<string, string>([
    [AMSG_FIRE_PACK_KEY, JSON.stringify({
      v: FIRE_PACK_VERSION, template: '现在说一句话', lastUserMessageAt: null, tzId: 'Asia/Shanghai', userTzId: 'Asia/Shanghai',
      targetName: '小明', builtAt: NOW.getTime() - MIN, pendingTasks: [], scene: null, selfScheduleEnabled: true,
      ...(reference ? { phoneLockReference: reference } : {}),
    })],
    [AMSG_TOOL_PACK_KEY, JSON.stringify({ v: 1, charName: '阿澈', xhsEnabled: false, activeMemoryMonths: [], memories: [], timeAwarenessEnabled: true })],
  ]);
  const config = JSON.stringify({
    v: 1, proxyWorkerUrl: '', weatherEnabled: false, newsEnabled: false, notionEnabled: false, feishuEnabled: false,
    ...(latchKey ? { latchKey } : {}),
  });
  const base = {
    readState: vi.fn(async (namespace: string) => namespace.startsWith('amsg:char:')
      ? [...rows].map(([key, value]) => ({ key, value })) : [{ key: AMSG_TOOL_CONFIG_KEY, value: config }]),
    writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })),
    emitResult: vi.fn(async (_result: any) => ({ messageId: 'm', pushed: false })),
    scratch: {} as Record<string, unknown>,
  };
  const metadata = { charId: CHAR_ID, amsgMode: 'auto', amsgTaskInstruction: '想到什么说什么', amsgExpirePolicy: 'expire' };
  await amsgHooks.onBeforeFire({
    task: { id: 1, uuid: TASK_UUID, contactName: '阿澈', recurrenceType: 'none', nextSendAt: NOW.toISOString(), metadata },
    userId: 'u1', now: NOW, ...base,
  } as any);
  if (opts.presence) rows.set(AMSG_CHAT_PRESENCE_KEY, opts.presence);
  opts.onStarted?.(base);
  const decision = await amsgHooks.onLLMOutput({
    sessionId: 's', taskId: 1, taskUuid: TASK_UUID, llmResponse: {}, llmOutputText: output, contactName: '阿澈', metadata, ...base,
  } as any) as any;
  return { decision, ...base };
};
const lastDirectives = (decision: any) => decision.pushPayloads.at(-1).metadata.directives;
const settle = (run: { scratch: any; readState: any; writeState: any; emitResult: any }, info: Record<string, unknown>) =>
  amsgFireSettled({ scratch: run.scratch, readState: run.readState, writeState: run.writeState, emitResult: run.emitResult, ...info } as any);

describe('回复确定要发出时', () => {
  it('当场锁上真机，结果挂在原来的指令上', async () => {
    const { decision } = await fire(`去写作业。\n${LOCK}`);
    expect(latch.lock).toMatchObject({ note: '写作业', presetId: 'p-study', reference: REFERENCE });
    expect(lastDirectives(decision)).toEqual([{
      type: 'app_lock', kind: 'phone', target: '学习', minutes: 45, note: '写作业',
      phone: { ok: true, lockId: latch.lock!.id, until: Date.parse(latch.lock!.until!), preset: '学习', push: 'sent' },
    }]);
    expect(Math.abs(Date.parse(latch.lock!.until!) - Date.now() - 45 * MIN)).toBeLessThan(5_000);
  });

  it('只有动作、没有正文时同样执行', async () => {
    const { emitResult } = await fire(LOCK);
    expect(latch.lock).not.toBeNull();
    const result = emitResult.mock.calls.find(([r]) => r.resultKind === 'assistant-actions')![0];
    expect(result.push.metadata.directives[0].phone).toMatchObject({ ok: true, lockId: latch.lock!.id });
  });

  it('推送里不带密钥', async () => {
    const { decision } = await fire(`去写作业。\n${LOCK}`);
    expect(JSON.stringify(decision)).not.toContain('latch-key');
  });

  it('手机上是别人的锁：不覆盖、不解开，当场下结论', async () => {
    for (const reference of [null, phoneLockReference('default', 'someone-else'), phoneLockReference('u_other', CHAR_ID)]) {
      const theirs = latch.place({ reference });
      const { decision } = await fire(`去写作业。\n${LOCK}`);
      expect(lastDirectives(decision)[0].phone).toEqual({ ok: false, reason: 'occupied' });
      await fire('放过你了。\n[[ACTION:UNLOCK]]');
      expect(latch.lock).toEqual(theirs);
    }
  });

  it('手机上是这个角色自己的锁：可以覆盖，也可以解开，不需要手机把编号传上来', async () => {
    latch.place({ id: 'mine', reference: REFERENCE });
    await fire(`再久一点。\n${LOCK}`);
    expect(latch.lock!.id).not.toBe('mine');

    for (const [id, tag] of [['mine-1', '[[ACTION:UNLOCK | phone]]'], ['mine-2', '[[ACTION:UNLOCK]]']]) {
      latch.place({ id, reference: REFERENCE });
      const { decision } = await fire(`放过你了。\n${tag}`);
      expect(latch.lock).toBeNull();
      expect(lastDirectives(decision)[0].phone).toEqual({ ok: true, lockId: id, push: 'sent' });
    }
  });

  it('两次响应都丢了：靠状态认出已经锁上；状态也读不到时写明结果未知', async () => {
    latch.loseResponses = 2;
    const { decision } = await fire(`去写作业。\n${LOCK}`);
    expect(lastDirectives(decision)[0].phone).toMatchObject({ ok: true, lockId: latch.lock!.id });
    latch.lock = null;
    latch.loseResponses = 2;
    latch.statusDown = true;
    const lost = await fire(`去写作业。\n${LOCK}`);
    expect(lastDirectives(lost.decision)[0].phone).toEqual({ ok: false, reason: 'unknown' });
  });

  it('Latch 出错时消息照发，失败原因随指令带回', async () => {
    latch.offline = true;
    const { decision } = await fire(`去写作业。\n${LOCK}`);
    expect(decision.decision).toBe('finish');
    expect(lastDirectives(decision)[0].phone).toEqual({ ok: false, reason: 'network' });
  });
});

describe('不该锁的', () => {
  it('没开「允许 TA 上锁」的角色（包里没有 reference）、没连接 Latch：不请求', async () => {
    await fire(`去写作业。\n${LOCK}`, { reference: null });
    await fire(`去写作业。\n${LOCK}`, { latchKey: null });
    expect(latch.requests).toEqual([]);
  });

  it('生成期间用户开口、这条被丢弃：不锁', async () => {
    const presence = JSON.stringify({ v: 1, charId: CHAR_ID, activeAt: Date.now(), lastUserMessageAt: Date.now() + 5_000 });
    const { decision } = await fire(`去写作业。\n${LOCK}`, { presence });
    expect(decision.decision).toBe('skip-push');
    expect(latch.requests).toEqual([]);
  });

  it('角色决定这次不说（SILENT）：不锁', async () => {
    await fire(`${AMSG_SILENT_MARK}\n${LOCK}`);
    expect(latch.requests).toEqual([]);
  });
});

describe('收尾', () => {
  const TWO = `去写作业。\n\n写完找我。\n${LOCK}`;

  it.each([
    ['没发出去、要重来', { status: 'failed', outboxed: false, sentCount: 0, total: 2, willRetry: true }],
    ['取消，第一段已经发出、整批已经入箱', { status: 'cancelled', outboxed: true, sentCount: 1, total: 2 }],
    ['没入箱，只发出第一段', { status: 'failed', outboxed: false, sentCount: 1, total: 2, willRetry: false }],
  ])('带指令的末段到不了手机就解开：%s', async (_, info) => {
    const run = await fire(TWO);
    expect(run.decision.pushPayloads).toHaveLength(2);
    expect(latch.lock).not.toBeNull();
    await settle(run, info);
    expect(latch.lock).toBeNull();
  });

  it.each([
    ['整批已经入箱，推送失败', { status: 'failed', outboxed: true, sentCount: 0, total: 2 }],
    ['没入箱，全部发出', { status: 'sent', outboxed: false, sentCount: 2, total: 2 }],
  ])('末段会到手机的不动：%s', async (_, info) => {
    const run = await fire(TWO);
    await settle(run, info);
    expect(latch.lock).not.toBeNull();
  });

  it('只解本轮锁上的：本轮没锁成时，之前那把留着', async () => {
    const earlier = latch.place({ id: 'earlier', reference: REFERENCE, until: new Date(Date.now() + MIN).toISOString() });
    const inner = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: any, init: any) => String(url).endsWith('/locks') ? Promise.reject(new TypeError('Failed to fetch')) : inner(url, init));
    const run = await fire(TWO);
    await settle(run, { status: 'failed', outboxed: false, sentCount: 0, total: 2, willRetry: true });
    expect(latch.lock).toEqual(earlier);
  });

  it('等 Latch 途中总时限到了：先等那次上锁有结果再解开，不再发新的，也不再交出动作', async () => {
    const inner = globalThis.fetch;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let started = false;
    vi.stubGlobal('fetch', async (url: any, init: any) => {
      if (String(url).endsWith('/locks')) { started = true; await gate; }
      return inner(url, init);
    });
    let base: any;
    const running = fire(`${LOCK}\n[[ACTION:LOCK | phone | 学习 | 90]]`, { onStarted: (run) => { base = run; } });
    await vi.waitFor(() => expect(started).toBe(true));
    const settled = settle(base, { status: 'failed', outboxed: false, sentCount: 0, total: 0, error: new Error('AGENTIC_TOTAL_TIMEOUT'), willRetry: true });
    release();
    await Promise.all([running, settled]);
    expect(latch.calls('POST', /^\/locks$/)).toHaveLength(1);
    expect(latch.lock).toBeNull();
    expect(base.emitResult.mock.calls.some(([r]: any) => r.resultKind === 'assistant-actions')).toBe(false);
  });

  it('总时限到的时候上锁请求还没发出：不再发', async () => {
    const inner = globalThis.fetch;
    let base: any, settled: Promise<void> | undefined;
    vi.stubGlobal('fetch', async (url: any, init: any) => {
      if (String(url).endsWith('/presets')) settled = settle(base, { status: 'failed', outboxed: false, sentCount: 0, total: 0, willRetry: true });
      return inner(url, init);
    });
    await fire(`去写作业。\n${LOCK}`, { onStarted: (run) => { base = run; } });
    await settled;
    expect(latch.calls('POST', /./)).toEqual([]);
    expect(latch.lock).toBeNull();
  });
});
