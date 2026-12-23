// worker/amsg/src/dateCloudReply.test.ts
//
// 回归守卫（见面离开提醒 × 见面云端回复，docs/date-leave-reminder.md）：
//   快照里还没有的回复接在对话末尾，快照已有或更新的不接；没有这条状态时请求逐字节不变；
//   回复还在跑时提醒不发，跑完后按等待时长重新计时；人回来照旧作废。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { amsgHooks } from './index';
import { appendDateReply, hasPendingDateReply } from './dateCloudReply';
import { ChatPrompts } from '../../../utils/chatPrompts';
import { cleanApiMessages } from '../../../utils/promptMessageCleanup';
import { AMSG_CHAT_PRESENCE_KEY } from '../../../utils/amsgChatPresence';
import { CLOUD_GEN_NAMESPACE, cloudGenDateReplyKey } from '../../../utils/amsgCloudGenJob';
import {
  AMSG_FIRE_PACK_KEY, AMSG_LAST_SKIP_KEY, AMSG_SELF_LOG_KEY, AMSG_SLOT_SELF_LOG, AMSG_SLOT_TASK_INSTRUCTION, FIRE_PACK_VERSION,
} from '../../../utils/amsgFirePack';
import { AMSG_TOOL_CONFIG_KEY, AMSG_TOOL_PACK_KEY } from '../../../utils/amsgToolPack';

const CHAR_ID = 'char-date';
const NOW = new Date('2026-07-25T12:00:00.000Z');
const MIN = 60_000;
const ago = (minutes: number) => NOW.getTime() - minutes * MIN;
const REPLY = '[happy] “那我们走吧。”';
const TRANSCRIPT = '【小明】\n[2026-07-25 19:50] [约会] 我们去散步？';

const makeCtx = (opts: {
  presence?: Record<string, unknown> | null;
  reply?: { text?: string; completedAt: number; replaces?: string } | string | null;
  builtAt?: number;
  template?: string;
  tasks?: Array<Record<string, unknown>>;
  metadata?: Record<string, unknown>;
  toolPack?: Record<string, unknown>;
  selfLog?: string;
} = {}) => {
  const presence = opts.presence === null ? null : { v: 1, charId: CHAR_ID, activeAt: ago(20), lastUserMessageAt: null, scene: 'date', ...opts.presence };
  const charRows = [
    { key: AMSG_FIRE_PACK_KEY, value: JSON.stringify({
      v: FIRE_PACK_VERSION,
      template: opts.template ?? `【最近对话上下文】\n${TRANSCRIPT}${AMSG_SLOT_SELF_LOG}\n\n【本次任务】\n${AMSG_SLOT_TASK_INSTRUCTION}`,
      lastUserMessageAt: null, tzId: 'Asia/Shanghai', userTzId: 'Asia/Shanghai', targetName: '小明',
      builtAt: opts.builtAt ?? ago(20), pendingTasks: [], scene: null, selfScheduleEnabled: true,
    }) },
    { key: AMSG_TOOL_PACK_KEY, value: JSON.stringify({
      v: 1, charName: 'Nyah', xhsEnabled: false, activeMemoryMonths: [], memories: [], timeAwarenessEnabled: true, ...opts.toolPack,
    }) },
    ...(presence ? [{ key: AMSG_CHAT_PRESENCE_KEY, value: JSON.stringify(presence) }] : []),
    ...(opts.selfLog ? [{ key: AMSG_SELF_LOG_KEY, value: opts.selfLog }] : []),
  ];
  const replyValue = opts.reply == null ? null
    : typeof opts.reply === 'string' ? opts.reply : JSON.stringify({ v: 1, jobId: 'job-1', text: REPLY, ...opts.reply });
  const writeState = vi.fn(async (..._args: any[]) => ({ upserted: 1, skipped: 0, deleted: 0 }));
  const listTasks = vi.fn(async () => ({ tasks: opts.tasks ?? [], pagination: { hasMore: false } }));
  const ctx = {
    task: {
      id: 7, uuid: 'task-uuid', contactName: 'Nyah', recurrenceType: 'none', nextSendAt: NOW.toISOString(),
      metadata: {
        charId: CHAR_ID, amsgExpirePolicy: 'force', amsgTaskInstruction: '去找对方', amsgClientTaskId: 'client-1',
        amsgDateLeave: true, amsgDateLeaveDelayMinutes: 5, ...opts.metadata,
      },
    },
    userId: 'u1',
    readState: vi.fn(async (ns: string) => {
      if (ns.startsWith('amsg:char:')) return charRows;
      if (ns === CLOUD_GEN_NAMESPACE) return replyValue === null ? [] : [{ key: cloudGenDateReplyKey(CHAR_ID), value: replyValue }];
      return [{ key: AMSG_TOOL_CONFIG_KEY, value: JSON.stringify({ v: 1, proxyWorkerUrl: '', weatherEnabled: false, newsEnabled: false, notionEnabled: false, feishuEnabled: false }) }];
    }),
    writeState, listTasks, now: NOW, scratch: {} as Record<string, unknown>,
  } as any;
  return { ctx, writeState, listTasks };
};
const fire = async (ctx: any) => (await amsgHooks.onBeforeFire(ctx)) as any;
const promptOf = async (ctx: any) => (await fire(ctx)).messages[0].content as string;
const dateJob = (extra: Record<string, unknown> = {}) => ({
  uuid: 'date-job', status: 'pending', metadata: { charId: CHAR_ID, amsgKind: 'cloud-gen', amsgCloudGenPurpose: 'date', ...extra },
});

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => { log = vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });
const logged = (tag: string) => log.mock.calls.filter((c: unknown[]) => c[0] === tag).map((c: unknown[]) => c[1]);

describe('把快照里还没有的见面回复接在对话末尾', () => {
  it('接在用户那句话后面，形态与其他见面消息一致，自述日志仍在它之后', async () => {
    const { ctx, writeState } = makeCtx({ reply: { completedAt: ago(8) }, selfLog: JSON.stringify({
      v: 4, basePackAt: ago(20), anchorUserMsgAt: null, unansweredSends: 1, tasks: [], entries: [{ id: 'x', at: ago(6), text: '刚发过的一句' }],
    }) });
    const text = await promptOf(ctx);
    expect(text).toContain(`${TRANSCRIPT}\n\n【Nyah】\n[2026-07-25 19:52] [约会] ${REPLY}\n\n【这之后`);
    expect(logged('[amsg:date-reply]')).toEqual([{
      taskId: 7, charId: CHAR_ID, jobId: 'job-1', appended: true, completedAt: ago(8), packBuiltAt: ago(20),
    }]);
    // 只接在这次请求里，不回写快照；日志不带正文。
    expect(writeState).not.toHaveBeenCalled();
    expect((ctx.scratch.fire as any).firePack.template).not.toContain(REPLY);
    expect(JSON.stringify(log.mock.calls)).not.toContain('走吧');
  });

  it('和 buildMessageHistory 渲染出来的见面消息逐字相同（语音标签、译文、时间感知开关）', () => {
    const content = '<语音>走吧</语音 >\n[happy] “走。” <date-voice lang="ja">行こう</date-voice>\n原文%%BILINGUAL%%译文';
    for (const timeAwarenessEnabled of [true, false]) {
      const char = { id: CHAR_ID, name: 'Nyah', timeAwarenessEnabled, customTimezoneEnabled: true, customTimezone: 'Asia/Tokyo' } as any;
      const message = { id: 1, charId: CHAR_ID, role: 'assistant', type: 'text', content, timestamp: ago(8), metadata: { source: 'date' } } as any;
      const rendered = cleanApiMessages(ChatPrompts.buildMessageHistory([message], 1, char, { name: '小明' } as any, []).apiMessages)[0].content;
      expect(appendDateReply(`x${AMSG_SLOT_SELF_LOG}`, { v: 1, jobId: 'j', text: content, completedAt: ago(8) },
        { pack: { builtAt: ago(20), tzId: 'Asia/Tokyo' }, charName: 'Nyah', showClock: timeAwarenessEnabled }))
        .toBe(`x\n\n【Nyah】\n${rendered}${AMSG_SLOT_SELF_LOG}`);
      expect(rendered.startsWith('[2026-07-25 20:52]')).toBe(timeAwarenessEnabled);
    }
  });

  it('正文里有 $ 也原样接上', () => {
    expect(appendDateReply(AMSG_SLOT_SELF_LOG, { v: 1, jobId: 'j', text: "$& $' 五块", completedAt: 2 },
      { pack: { builtAt: 1, tzId: 'Asia/Shanghai' }, charName: 'Nyah', showClock: false })).toContain("[约会] $& $' 五块");
  });

  it.each([
    ['没有这条状态', { reply: null }],
    ['快照比回复新', { reply: { completedAt: ago(8) }, builtAt: ago(7) }],
    ['状态损坏', { reply: '{坏的' }],
  ])('%s：请求与没有见面云端回复时逐字节相同', async (_name, opts) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const plain = makeCtx({ builtAt: (opts as any).builtAt });
    plain.ctx.readState = ((read) => async (ns: string) => (ns === CLOUD_GEN_NAMESPACE ? [] : read(ns)))(plain.ctx.readState);
    plain.ctx.listTasks = undefined;
    const { listTasks: _omit, ...actual } = makeCtx(opts as any).ctx;
    expect(JSON.stringify(await fire(actual))).toBe(JSON.stringify(await fire(plain.ctx)));
  });

  it('没有这条状态时的请求原文钉死', async () => {
    expect(await promptOf(makeCtx().ctx)).toBe(`【最近对话上下文】\n${TRANSCRIPT}\n\n【本次任务】\n去找对方`);
  });

  it('因快照更新而没带也留日志', async () => {
    await fire(makeCtx({ reply: { completedAt: ago(8) }, builtAt: ago(7) }).ctx);
    expect(logged('[amsg:date-reply]')).toMatchObject([{ appended: false, completedAt: ago(8), packBuiltAt: ago(7) }]);
  });

  it('手机的钟走得慢：快照看起来更旧但已经有这条回复，不接第二遍', async () => {
    const template = `${TRANSCRIPT}\n\n【Nyah】\n[2026-07-25 19:40] [约会] ${REPLY}${AMSG_SLOT_SELF_LOG}\n${AMSG_SLOT_TASK_INSTRUCTION}`;
    const text = await promptOf(makeCtx({ reply: { completedAt: ago(8) }, template }).ctx);
    expect(text.split(REPLY)).toHaveLength(2);
  });

  it('只管见面离开提醒：普通定时任务不读、不接、不等', async () => {
    const { ctx } = makeCtx({ reply: { completedAt: ago(1) }, tasks: [dateJob()], metadata: { amsgDateLeave: undefined } });
    expect(await promptOf(ctx)).not.toContain(REPLY);
    expect(ctx.readState.mock.calls.map(([ns]: [string]) => ns)).not.toContain(CLOUD_GEN_NAMESPACE);
  });
});

describe('重掷：对话里只留新回复', () => {
  const OLD = '[normal] “改天吧。” <date-voice lang="ja">また今度</date-voice>';
  const char = { id: CHAR_ID, name: 'Nyah', customTimezoneEnabled: true, customTimezone: 'Asia/Shanghai' } as any;
  /** 与页面打包同一条渲染路径（formatHistoryLine 只在外面套说话人标头）。 */
  const transcriptOf = (rows: Array<[role: 'user' | 'assistant', content: string, minutesAgo: number, source?: string]>) =>
    cleanApiMessages(ChatPrompts.buildMessageHistory(rows.map(([role, content, minutes, source = 'date'], i) => (
      { id: i + 1, charId: CHAR_ID, role, type: 'text', content, timestamp: ago(minutes), metadata: { source } })) as any, 50, char, { name: '小明' } as any, []).apiMessages)
      .map((m) => `【${m.role === 'user' ? '小明' : 'Nyah'}】\n${m.content.trim()}`).join('\n\n');
  const wrap = (transcript: string) => `【最近对话上下文】\n${transcript}${AMSG_SLOT_SELF_LOG}\n\n【本次任务】\n${AMSG_SLOT_TASK_INSTRUCTION}`;
  const rerolled = async (before: string, reply: Record<string, unknown> = {}) => promptOf(makeCtx({
    template: wrap(before), reply: { completedAt: ago(8), replaces: OLD, ...reply },
  }).ctx);
  const expected = (after: string) => `【最近对话上下文】\n${after}\n\n【本次任务】\n去找对方`;

  it('旧回复被新回复换掉，结果与页面落库后重新打包的对话逐字相同', async () => {
    const turn = [['user', '我们去散步？', 10]] as Array<['user', string, number]>;
    expect(await rerolled(transcriptOf([...turn, ['assistant', OLD, 9]]))).toBe(expected(transcriptOf([...turn, ['assistant', REPLY, 8]])));
    // 旧回复之后又在私聊里说过话：页面落库后新回复同样排在最后。
    const chat = ['user', '在忙', 8.5, 'chat'] as ['user', string, number, string];
    expect(await rerolled(transcriptOf([...turn, ['assistant', OLD, 9], chat]))).toBe(expected(transcriptOf([...turn, chat, ['assistant', REPLY, 8]])));
    // 旧回复是快照里唯一一条时也去得掉。
    expect(await rerolled(transcriptOf([['assistant', OLD, 9]]))).not.toContain('改天吧');
  });

  it('同一句更早也说过：只换末尾那一处', async () => {
    const early = [['assistant', OLD, 15], ['user', '我们去散步？', 10]] as any[];
    expect(await rerolled(transcriptOf([...early, ['assistant', OLD, 9]]))).toBe(expected(transcriptOf([...early, ['assistant', REPLY, 8]])));
    // 快照还没有被换掉的那条，更早的同一句不能动。
    expect(await rerolled(transcriptOf(early))).toBe(expected(transcriptOf([...early, ['assistant', REPLY, 8]])));
  });

  it.each([
    ['末尾是另一句', [['user', '去吗', 10], ['assistant', '[normal] “改天吧。” 她笑了。', 9]]],
    ['末尾是等长的另一句，同一句更早说过', [['assistant', OLD, 15], ['user', '去吗', 10], ['assistant', '[normal] “下次吧。”', 9]]],
    ['末尾是用户说的同一句', [['assistant', '[normal] “早。”', 11], ['user', '[normal] “改天吧。”', 10]]],
  ] as Array<[string, any[]]>)('找不到旧正文（%s）→ 照常接在末尾', async (_name, rows) => {
    expect(await rerolled(transcriptOf(rows))).toBe(expected(transcriptOf([...rows, ['assistant', REPLY, 8]])));
  });

  it('新回复正好是旧回复的开头：不会被当成快照里已经有了', async () => {
    const user = ['user', '去吗', 10] as any;
    expect(await rerolled(transcriptOf([user, ['assistant', '[happy] “走。”\n她站起来。', 9]]), {
      text: '[happy] “走。”', replaces: '[happy] “走。”\n她站起来。',
    })).toBe(expected(transcriptOf([user, ['assistant', '[happy] “走。”', 8]])));
  });
});

describe('提醒不抢在见面回复之前', () => {
  it('见面回复还在跑 → 改期，不发、不留 last_skip', async () => {
    const { ctx, writeState } = makeCtx({ tasks: [dateJob()] });
    await expect(fire(ctx)).resolves.toEqual({ defer: { afterMs: 45_000, reschedule: true } });
    expect(logged('[amsg:defer]')).toEqual([{ taskId: 7, charId: CHAR_ID, reason: 'date-reply-in-flight' }]);
    expect(JSON.stringify(writeState.mock.calls)).not.toContain(AMSG_LAST_SKIP_KEY);
  });

  it('别的角色的见面、同角色别的代跑不挡', async () => {
    const { ctx } = makeCtx({ tasks: [dateJob({ charId: 'other' }), dateJob({ amsgCloudGenPurpose: 'schedule' }), { uuid: 'plain', metadata: null }] });
    expect(await fire(ctx)).toHaveProperty('messages');
  });

  it('任务超过一页时翻到底', async () => {
    const list = vi.fn(async ({ offset }: { offset: number }) => ({
      tasks: offset === 0 ? [{ metadata: {} }] : [dateJob()], pagination: { hasMore: offset === 0 },
    }));
    expect(await hasPendingDateReply(list, CHAR_ID)).toBe(true);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('回复 2 分钟前才完成 → 从那时起重新等 5 分钟；没有租约时也一样', async () => {
    for (const presence of [{}, null]) {
      const { ctx } = makeCtx({ presence, reply: { completedAt: ago(2) } });
      await expect(fire(ctx)).resolves.toEqual({ defer: { afterMs: 3 * MIN, reschedule: true } });
    }
  });

  it('先查还在不在跑、再读回复：两次读取之间完成的那条不会漏', async () => {
    const { ctx } = makeCtx({ reply: { completedAt: ago(8) } });
    const order: string[] = [];
    const { readState, listTasks } = ctx;
    ctx.readState = async (ns: string, o: unknown) => { if (ns === CLOUD_GEN_NAMESPACE) order.push('reply'); return readState(ns, o); };
    ctx.listTasks = async (o: unknown) => { order.push('tasks'); return listTasks(o); };
    await fire(ctx);
    expect(order.slice(0, 2)).toEqual(['tasks', 'reply']);
  });

  it('走开后在私聊里开过口：回复在跑也照旧作废', async () => {
    const { ctx } = makeCtx({ presence: { scene: undefined, activeAt: ago(3) }, tasks: [dateJob()], reply: { completedAt: ago(2) } });
    await expect(fire(ctx)).resolves.toEqual({ skip: true });
  });

  it('人还在见面里：按租约推迟，不查任务、不读回复', async () => {
    const { ctx, listTasks } = makeCtx({ presence: { activeAt: ago(1) }, tasks: [dateJob()] });
    await expect(fire(ctx)).resolves.toEqual({ defer: { afterMs: 4 * MIN, reschedule: true } });
    expect(listTasks).not.toHaveBeenCalled();
  });
});
