// 用药和饮水提醒到点：应用通知不调模型；角色来说时不受主动频率限制、也不消耗额度；说不成时有应用通知兜底。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { amsgFireSettled, amsgHooks, amsgStaleSkip } from './index';
import {
  AMSG_FIRE_PACK_KEY, AMSG_LAST_SKIP_KEY, AMSG_SELF_LOG_KEY, AMSG_SLOT_TASK_INSTRUCTION, FIRE_PACK_VERSION, parseSelfLog,
} from '../../../utils/amsgFirePack';
import { AMSG_TOOL_CONFIG_KEY, AMSG_TOOL_PACK_KEY } from '../../../utils/amsgToolPack';
import { AMSG_DAILY_SENDS_KEY, AMSG_LIMITS_KEY } from '../../../utils/amsgLimits';
import { LIFE_REMINDER_NAMESPACE, type LifeReminderRecord } from '../../../utils/lifeReminderCore';

const NOW = new Date('2026-12-10T00:00:00.000Z'); // 上海 08:00
const CHAR_ID = 'char-1';
const ID = 'default:med:p1';

const record = (extra: Partial<LifeReminderRecord> = {}): LifeReminderRecord => ({
  v: 1, id: ID, type: 'med', sender: 'app', text: '已到用药时间', taskUuids: ['task-1'], tzId: 'Asia/Shanghai',
  med: { plan: { id: 'p1', name: '维生素D', time: '08:00', enabled: true, createdAt: 0, startDate: '2026-12-01' }, takenDates: [] },
  ...extra,
});

const setup = (opts: { value?: string; charRows?: Array<{ key: string; value: string }>; enabled?: boolean; charId?: string } = {}) => {
  const rows = [
    { key: AMSG_FIRE_PACK_KEY, value: JSON.stringify({
      v: FIRE_PACK_VERSION, template: AMSG_SLOT_TASK_INSTRUCTION, lastUserMessageAt: null, tzId: 'America/New_York', userTzId: 'Asia/Shanghai',
      targetName: '小明', builtAt: NOW.getTime() - 3600_000, pendingTasks: [], scene: null, selfScheduleEnabled: opts.enabled !== false,
    }) },
    { key: AMSG_TOOL_PACK_KEY, value: JSON.stringify({ v: 1, charName: 'Nyah', xhsEnabled: false, activeMemoryMonths: [], memories: [], timeAwarenessEnabled: true }) },
    ...(opts.charRows ?? []),
  ];
  const value = opts.value ?? JSON.stringify(record());
  const readState = vi.fn(async (ns: string) => {
    if (ns === LIFE_REMINDER_NAMESPACE) return [{ key: ID, value }];
    if (ns.startsWith('amsg:char:')) return rows;
    return [{ key: AMSG_TOOL_CONFIG_KEY, value: JSON.stringify({ v: 1, proxyWorkerUrl: '', weatherEnabled: false, newsEnabled: false, notionEnabled: false, feishuEnabled: false }) }];
  });
  const writes: Array<{ key: string; value: string | null }> = [];
  const writeState = vi.fn(async (_ns: string, entries: Array<{ key: string; value: string | null }>) => {
    writes.push(...entries); return { upserted: entries.length, skipped: 0, deleted: 0 };
  });
  const emitResult = vi.fn(async (_payload: Record<string, any>) => ({ messageId: 'm1', pushed: true }));
  const metadata = { charId: opts.charId ?? CHAR_ID, amsgExpirePolicy: 'force', amsgClientTaskId: 'client-1', amsgLifeReminder: ID, amsgTaskInstruction: '旧指令' };
  const ctx = {
    task: { id: 7, uuid: 'task-1', contactName: 'Nyah', recurrenceType: 'daily', nextSendAt: NOW.toISOString(), metadata },
    userId: 'u1', readState, writeState, emitResult, now: NOW, scratch: {} as Record<string, unknown>,
  } as any;
  return { ctx, emitResult, writes, metadata, readState, writeState };
};
afterEach(() => vi.restoreAllMocks());

describe('应用通知', () => {
  it('发一条系统通知就结束，不读角色状态、不调模型', async () => {
    const { ctx, emitResult, readState } = setup({ charId: 'app:life_record:med' });
    expect(await amsgHooks.onBeforeFire(ctx)).toEqual({ skip: true });
    expect(emitResult).toHaveBeenCalledTimes(1);
    expect(emitResult.mock.calls[0][0]).toMatchObject({
      resultKind: 'life-reminder', charId: 'app:life_record:med',
      notification: { title: '生活记录', body: '已到用药时间', show: 'always' },
    });
    expect(readState.mock.calls.every(([ns]) => ns === LIFE_REMINDER_NAMESPACE)).toBe(true);
  });
  it.each([
    ['已关闭', '{}'],
    ['换过时间或发送方，这条是旧任务', JSON.stringify(record({ taskUuids: ['task-2'] }))],
    ['当天已打卡', JSON.stringify(record({ med: { ...record().med!, takenDates: ['2026-12-10'] } }))],
  ])('%s时不响', async (_name, value) => {
    const { ctx, emitResult } = setup({ value });
    expect(await amsgHooks.onBeforeFire(ctx)).toEqual({ skip: true });
    expect(emitResult).not.toHaveBeenCalled();
  });
  it('通知没落进收件箱时抛错，交给上游重试', async () => {
    const { ctx, emitResult } = setup();
    emitResult.mockRejectedValueOnce(new Error('D1 不可用'));
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow('D1 不可用');
  });
});

it('推送没发出去时抛错重试；兜底那一次当场多试一回', async () => {
  const { ctx, emitResult } = setup();
  emitResult.mockResolvedValue({ messageId: 'm1', pushed: false });
  await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow('没有推送出去');
  const second = setup({ value: JSON.stringify(record({ sender: CHAR_ID })) });
  second.emitResult.mockResolvedValueOnce({ messageId: 'm1', pushed: false });
  await amsgFireSettled({
    status: 'failed', willRetry: false, metadata: second.metadata, readState: second.readState, writeState: second.writeState,
    emitResult: second.emitResult, scratch: {},
  } as any);
  expect(second.emitResult).toHaveBeenCalledTimes(2);
});

describe('角色来说', () => {
  const value = JSON.stringify(record({ sender: CHAR_ID }));
  const strict = [
    { key: AMSG_LIMITS_KEY, value: JSON.stringify({ v: 1, selfScheduleEnabled: true, dailySendCap: 1, recurringStopAfter: 1, maxUnansweredSends: 1 }) },
    { key: AMSG_DAILY_SENDS_KEY, value: JSON.stringify({ v: 1, day: '2026-12-10', sends: 5, llmCalls: 5 }) },
    { key: AMSG_SELF_LOG_KEY, value: JSON.stringify({
      v: 4, basePackAt: NOW.getTime() - 3600_000, anchorUserMsgAt: null, entries: [], unansweredSends: 9, recurringSends: { 'client-1': 9 }, tasks: [],
    }) },
  ];

  it('每日、连发、连续没回都到上限了照样说，用现算的指令', async () => {
    const { ctx, emitResult } = setup({ value, charRows: strict });
    const fired = await amsgHooks.onBeforeFire(ctx) as any;
    expect(fired.messages[0].content).toContain('提醒 TA 用药：维生素D');
    expect(fired.messages[0].content).not.toContain('旧指令');
    expect(emitResult).not.toHaveBeenCalled();
  });
  it('发出去后不占每日次数和连发额度，但角色记得自己说过', async () => {
    const { ctx, writes, metadata, writeState } = setup({ value, charRows: strict });
    await amsgHooks.onBeforeFire(ctx);
    await amsgHooks.onLLMOutput({
      sessionId: 's', taskId: 7, taskUuid: 'task-1', llmResponse: {}, llmOutputText: '该吃药啦', contactName: 'Nyah',
      metadata: { ...metadata, amsgMode: 'auto' }, scratch: ctx.scratch, writeState,
    } as any);
    await amsgFireSettled({ status: 'sent', sentCount: 1, llmCalls: 1, scratch: ctx.scratch, writeState, metadata } as any);
    const log = parseSelfLog(writes.filter(w => w.key === AMSG_SELF_LOG_KEY).at(-1)!.value!)!;
    expect(log.entries.at(-1)).toMatchObject({ text: '该吃药啦', reminder: true });
    expect(log.unansweredSends).toBe(9);
    expect(log.recurringSends).toEqual({ 'client-1': 9 });
    const daily = writes.filter(w => w.key === AMSG_DAILY_SENDS_KEY).at(-1);
    expect(JSON.parse(daily!.value!)).toMatchObject({ sends: 5, llmCalls: 6 });
  });
  it('模型没写出内容时，不在主动消息面板写「没响」', async () => {
    const { ctx, writes, metadata, writeState } = setup({ value });
    await amsgHooks.onBeforeFire(ctx);
    const decision = await amsgHooks.onLLMOutput({
      sessionId: 's', taskId: 7, taskUuid: 'task-1', llmResponse: {}, llmOutputText: '', contactName: 'Nyah',
      metadata: { ...metadata, amsgMode: 'auto' }, scratch: ctx.scratch, writeState,
    } as any) as any;
    expect(decision.decision).toBe('skip-push');
    expect(writes.some(w => w.key === AMSG_LAST_SKIP_KEY)).toBe(false);
  });
  it('角色关了 2.0 时改由应用通知，不写主动消息的跳过原因', async () => {
    const { ctx, emitResult, writes } = setup({ value, enabled: false });
    expect(await amsgHooks.onBeforeFire(ctx)).toEqual({ skip: true });
    expect(emitResult).toHaveBeenCalledTimes(1);
    expect(writes.some(w => w.key === AMSG_LAST_SKIP_KEY)).toBe(false);
  });
  it.each([
    ['生成失败且不再重试', { status: 'failed', willRetry: false }, 1],
    ['模型没写出内容', { status: 'skipped', skipReason: 'skip-push' }, 1],
    ['还会重试', { status: 'failed', willRetry: true }, 0],
    ['内容已进收件箱，只是推送没发完', { status: 'failed', willRetry: false, outboxed: true }, 0],
    ['到点判断不用响', { status: 'skipped', skipReason: 'before-fire' }, 0],
    ['正常发出', { status: 'sent', sentCount: 1 }, 0],
  ])('%s', async (_name, info, times) => {
    const { emitResult, metadata, readState, writeState } = setup({ value });
    await amsgFireSettled({ ...info, metadata, readState, writeState, emitResult, scratch: {} } as any);
    expect(emitResult).toHaveBeenCalledTimes(times);
  });
});

it('服务停摆后过期跳过，不在主动消息面板留原因', async () => {
  const { metadata, writeState, writes } = setup();
  await amsgStaleSkip({ id: 7, uuid: 'task-1' }, {
    reason: 'stale', action: 'fast_forwarded', metadata, occurrenceMs: NOW.getTime(), skippedCount: 1, nextSendAt: null, writeState,
  } as any);
  expect(writes).toEqual([]);
});
