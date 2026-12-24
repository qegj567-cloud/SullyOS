// 见面代跑落地的回归守卫（走真库）：晚到的放回自己那一轮、那一轮没有位置了才丢弃、不合格的按失败、同一份来两次只存一条且只推进一次、
// 重掷先存后删、时间戳取云端生成完成的时刻、埋点每轮一次。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ trackEvent: vi.fn(), markDirty: vi.fn(), markNotified: vi.fn(async () => {}), taskStatus: vi.fn(), drain: vi.fn(), readAttachment: vi.fn() }));
vi.mock('../../analytics', () => ({ trackEvent: h.trackEvent }));
vi.mock('../../amsgStateSync', () => ({ markAmsgStateDirty: h.markDirty }));
vi.mock('../../activeMsgRuntime', () => ({ loadRealtimeConfigFromLocalStorage: () => ({ marker: 'rt' }), drainOutboxAndFlush: h.drain }));
vi.mock('../../activeMsgClient', () => ({ ActiveMsgClient: { getRemoteTaskStatus: h.taskStatus, readAttachment: h.readAttachment } }));
vi.mock('../../amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));
vi.mock('./index', async () => { const { lander } = await import('./date'); return { loadCloudGenLander: async () => lander }; });
vi.mock('../../activeMsgStore', () => ({ ActiveMsgStore: { markExpiredNoticesNotified: h.markNotified, getGlobalConfig: async () => ({ workerUrl: 'https://worker.invalid', enabled: true }) } }));

import type { CharacterProfile, UserProfile } from '../../../types';
import { dateSubject, freezeMeetingSarPlan, settlePreviousDateReply, type DateCloudContext } from '../../dateCloudGen';
import { dropDateCloudScene, hasDateCloudScene } from '../../dateCloudScene';
import { DB } from '../../db';
import { MeetingGeneration } from '../../meetingGeneration';
import { sortMessagesChronologically } from '../../dateHistory';
import { loadCharacterContextMessages } from '../../chatContextRange';
import { outputLimitMessageFixed } from '../../outputLimit';
import { installSARModuleOnCharacter, installSARModuleOnUser } from '../../vrWorld/sarModuleRuntime';
import { SAR_MODULE_CATALOG } from '../../vrWorld/sarModuleShop';
import { askCloudGenSlot, CLOUD_GEN_LOST, closeCloudGenJob, getCloudGenJobById, markCloudGenJobFailed, putCloudGenJob } from '../registry';
import { applyCloudGenResult } from '../results';
import type { CloudGenJobRecord, CloudGenResponse } from '../types';
import { lander } from './date';

let seq = 0;
let charId: string;
const T0 = Date.now() - 60_000;

const say = (role: 'user' | 'assistant', content: string, timestamp: number, encounterId = 'enc') => DB.saveMessage({
  charId, role, type: 'text', content, timestamp, metadata: { source: 'date', dateEncounterId: encounterId },
} as any);
const dateRows = () => DB.getRecentMessagesByCharIdAndSource(charId, 'date', 100);
const reply = (content: string, extra: { reasoning?: string; finish?: string } = {}): CloudGenResponse => ({
  choices: [{ message: { role: 'assistant', content, ...(extra.reasoning ? { reasoning_content: extra.reasoning } : {}) }, finish_reason: extra.finish ?? 'stop' }],
});
const putJob = (context: Partial<DateCloudContext>): CloudGenJobRecord => {
  const record: CloudGenJobRecord = {
    jobId: `job-${charId}`, purpose: 'date', charId, charName: '小明', uuid: 'u', submittedAt: T0, snapshotAt: T0,
    subject: dateSubject(context.kind ?? 'send', context.replacesMessageId ?? context.userMessageId!),
    status: 'running', notify: true, context: { kind: 'send', encounterId: 'enc', actionChoices: false, ...context },
  };
  putCloudGenJob(record);
  return record;
};
const land = (record: CloudGenJobRecord, response = reply('角色抬起头。'), createdAt?: number) =>
  lander.land(response, record, createdAt ? { createdAt } : {});
/** 点名判丢，之后结果才到。 */
const lose = (record: CloudGenJobRecord) => markCloudGenJobFailed(record.jobId, CLOUD_GEN_LOST)!;
const events = (name: string) => h.trackEvent.mock.calls.filter(([event]) => event === name).map(([, props]) => props);

beforeEach(async () => {
  localStorage.clear();
  vi.clearAllMocks();
  charId = `date-cloud-${++seq}`;
  await DB.saveCharacter({ id: charId, name: '小明' } as CharacterProfile);
  await DB.saveUserProfile({ name: '用户', avatar: '', bio: '' } as UserProfile);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('发送', () => {
  it('存成与本机一致的回复，时间取云端生成完成的时刻，回执销账、快照打脏、埋点各一次', async () => {
    const userMessageId = await say('user', '你好', T0);
    const record = putJob({ userMessageId, inPersonNoticeIds: ['n1'] });
    expect(await land(record, reply('角色抬起头。'), T0 + 20_000)).toBe('landed');

    const saved = (await dateRows()).at(-1)!;
    expect(saved).toMatchObject({ role: 'assistant', type: 'text', content: '角色抬起头。', timestamp: T0 + 20_000 });
    expect(saved.metadata).toEqual({ source: 'date', dateEncounterId: 'enc', dateActionChoices: [], deliveryId: record.jobId });
    expect(getCloudGenJobById(record.jobId)?.context).toMatchObject({ replyMessageId: saved.id, truncated: false });
    expect(h.markNotified).toHaveBeenCalledWith(charId, ['n1']);
    expect(h.markDirty).toHaveBeenCalledWith(expect.objectContaining({ char: expect.objectContaining({ id: charId }), realtimeConfig: { marker: 'rt' } }));
    expect(events('见面生成结果')).toEqual([{ 阶段: '回复', 结果: '成功' }]);
    expect(events('见面行动建议结果')).toEqual([]);
    expect(events('重掷见面回复')).toEqual([]);
  });

  it('云端的钟偏早或偏晚：回复不排到用户那句前面，也不跑到未来', async () => {
    const userMessageId = await say('user', '你好', T0);
    await land(putJob({ userMessageId }), undefined, T0 - 50_000);
    expect((await dateRows()).at(-1)!.timestamp).toBe(T0 + 1);

    charId += '-b';
    await DB.saveCharacter({ id: charId, name: '小明' } as CharacterProfile);
    await land(putJob({ userMessageId: await say('user', '你好', T0) }), undefined, Date.now() + 3_600_000);
    expect((await dateRows()).at(-1)!.timestamp).toBeLessThanOrEqual(Date.now());
  });

  it('写库之前先占住：从这一刻起不能再停', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    const save = DB.saveMessageOnce.bind(DB);
    let saving: unknown;
    vi.spyOn(DB, 'saveMessageOnce').mockImplementation(async (...args: Parameters<typeof DB.saveMessageOnce>) => {
      saving = getCloudGenJobById(record.jobId)?.saving;
      return save(...args);
    });
    expect(await land(record)).toBe('landed');
    expect(saving).toEqual(expect.any(Number));
  });

  it('没带生成时刻（推送直达）用当前时刻', async () => {
    const before = Date.now();
    await land(putJob({ userMessageId: await say('user', '你好', T0) }));
    expect((await dateRows()).at(-1)!.timestamp).toBeGreaterThanOrEqual(before);
  });

  it('行动建议开着：建议进 metadata、不进正文，结果记一次；关着：拆掉但不存', async () => {
    const raw = '角色合上书。\n⟦ACTIONS⟧\ndaily｜接过书。\n⟦/ACTIONS⟧';
    const userMessageId = await say('user', '你好', T0);
    await land(putJob({ userMessageId, actionChoices: true }), reply(raw));
    const saved = (await dateRows()).at(-1)!;
    expect(saved.content).toBe('角色合上书。');
    expect(saved.metadata.dateActionChoices).toEqual([{ kind: 'daily', text: '接过书。' }]);
    expect(events('见面行动建议结果')).toEqual([{ 结果: '部分' }]);

    await DB.deleteMessage(saved.id);
    closeCloudGenJob(`job-${charId}`);
    await land(putJob({ userMessageId, actionChoices: false }), reply(raw));
    expect((await dateRows()).at(-1)).toMatchObject({ content: '角色合上书。', metadata: { dateActionChoices: [] } });
    expect(events('见面行动建议结果')).toHaveLength(1);
  });

  it('话说到一半被截断：照常落地，记下来让页面提示', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    expect(await land(record, reply('角色抬起', { finish: 'length' }))).toBe('landed');
    expect(getCloudGenJobById(record.jobId)?.context).toMatchObject({ truncated: true });
  });

  it('场次快照落地后留着；落地途中用户另开了一场的，去掉的快照不写回来', async () => {
    const scene = { cameFromChat: false, openingMode: 'approach' as const, isNovelMode: false };
    const record = putJob({ userMessageId: await say('user', '你好', T0), scene });
    await land(record);
    expect(getCloudGenJobById(record.jobId)?.context).toMatchObject({ scene, replyMessageId: expect.any(Number) });

    charId += '-b';
    await DB.saveCharacter({ id: charId, name: '小明' } as CharacterProfile);
    const second = putJob({ userMessageId: await say('user', '你好', T0), scene });
    const landing = land(second);
    dropDateCloudScene(second.jobId);
    expect(await landing).toBe('landed');
    expect(getCloudGenJobById(second.jobId)?.context).toMatchObject({ replyMessageId: expect.any(Number) });
    expect(hasDateCloudScene(second.jobId)).toBe(false);
  });

  it('同一份结果来两次（落地到一半页面被杀）：只存一条，SAR 只推进一次，埋点只记一次', async () => {
    const sarModule = installSARModuleOnCharacter(SAR_MODULE_CATALOG[0], T0);
    await DB.saveCharacter({ id: charId, name: '小明', vrState: { enabled: true, intervalMinutes: 120, sarModule } } as CharacterProfile);
    const userMessageId = await say('user', '你好', T0);
    const sar = freezeMeetingSarPlan({ character: sarModule, hasActiveEffect: true, hasAfterglow: false, requiresEnvelope: true }, userMessageId, false);
    const record = putJob({ userMessageId, sar });
    expect([await land(record), await land(record)]).toEqual(['landed', 'landed']);
    expect((await dateRows()).filter((m) => m.role === 'assistant')).toHaveLength(1);
    expect((await DB.getCharacter(charId))?.vrState?.sarModule?.remainingTurns).toBe(sarModule.remainingTurns - 1);
    expect(events('见面生成结果')).toHaveLength(1);
  });

  it('SAR：外显整段写到用户消息，角色外显进回复，事件写上，两边各推进一回合', async () => {
    const char = { id: charId, name: '小明', vrState: { enabled: true, intervalMinutes: 120, sarModule: installSARModuleOnCharacter(SAR_MODULE_CATALOG[0], T0) } } as CharacterProfile;
    const userModule = installSARModuleOnUser(SAR_MODULE_CATALOG[0], char, T0);
    await DB.saveCharacter(char);
    await DB.saveUserProfile({ name: '用户', avatar: '', bio: '', vrState: { enabled: true, sarModule: userModule } } as unknown as UserProfile);
    const userMessageId = await say('user', '你好', T0);
    const sar = freezeMeetingSarPlan({ character: char.vrState!.sarModule, user: userModule, hasActiveEffect: true, hasAfterglow: false, requiresEnvelope: true }, userMessageId, false);
    const raw = '<SAR_MODULE_OUTPUT><CHAR_TRUE>真话</CHAR_TRUE><CHAR_SURFACE>外显</CHAR_SURFACE><USER_SURFACE>[动作] 第一行\n第二行</USER_SURFACE></SAR_MODULE_OUTPUT>';
    await land(putJob({ userMessageId, sar }), reply(raw));
    const [user, saved] = await dateRows();
    expect(saved.content).toBe('真话');
    expect(saved.metadata.sarModuleSurface.surface).toBe('外显');
    expect(user.metadata.sarModuleSurface).toMatchObject({ target: 'user', surface: '[动作] 第一行\n第二行' });
    expect(user.metadata.sarModuleEvents).toHaveLength(2);
    expect((await DB.getCharacter(charId))?.vrState?.sarModule?.remainingTurns).toBe(char.vrState!.sarModule!.remainingTurns - 1);
    expect((await DB.getUserProfile())?.vrState?.sarModule?.remainingTurns).toBe(userModule.remainingTurns - 1);
  });

  it('外显写不进去不影响回复落地', async () => {
    const userModule = installSARModuleOnUser(SAR_MODULE_CATALOG[0], { id: charId, name: '小明' }, T0);
    const userMessageId = await say('user', '你好', T0);
    const sar = freezeMeetingSarPlan({ user: userModule, hasActiveEffect: true, hasAfterglow: false, requiresEnvelope: true }, userMessageId, false);
    vi.spyOn(DB, 'updateMessageMetadata').mockRejectedValue(new Error('写不进'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await land(putJob({ userMessageId, sar }), reply('<CHAR_TRUE>真话</CHAR_TRUE><USER_SURFACE>外显</USER_SURFACE>'))).toBe('landed');
    expect((await dateRows()).at(-1)!.content).toBe('真话');
  });
});

describe('那一轮没有它的位置了就丢弃，什么都不写', () => {
  const expectDiscarded = async (record: CloudGenJobRecord, rows: number) => {
    expect(await land(record, reply('过时的回复'))).toBe('discarded');
    expect(await dateRows()).toHaveLength(rows);
    expect(h.trackEvent).not.toHaveBeenCalled();
  };

  it('任务已被停止', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    closeCloudGenJob(record.jobId);
    await expectDiscarded(record, 1);
  });
  it('读库那一会儿被停止：不写', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    const landing = land(record, reply('过时的回复'));
    closeCloudGenJob(record.jobId);
    expect(await landing).toBe('discarded');
    expect((await dateRows()).map(m => m.role)).toEqual(['user']);
  });

  it('角色已删除', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    vi.spyOn(DB, 'getCharacter').mockResolvedValue(null as any);
    await expectDiscarded(record, 1);
  });
  it('触发这一轮的用户消息已删除', async () => {
    const userMessageId = await say('user', '你好', T0);
    const record = putJob({ userMessageId });
    await DB.deleteMessage(userMessageId);
    await expectDiscarded(record, 0);
  });
  it('这一轮已经有别的回复（在本机重新生成过）', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    await say('assistant', '本机的回复', T0 + 1000);
    await say('user', '下一句', T0 + 2000);
    await expectDiscarded(lose(record), 3);
  });
  it('重掷：用户已经接着旧回复往下说；旧回复已删除', async () => {
    const userMessageId = await say('user', '你好', T0);
    const replacesMessageId = await say('assistant', '旧回复', T0 + 1);
    const record = putJob({ kind: 'reroll', userMessageId, replacesMessageId });
    const next = await say('user', '下一句', T0 + 2);
    await expectDiscarded(record, 3);
    await DB.deleteMessage(next);
    await DB.deleteMessage(replacesMessageId);
    await expectDiscarded(record, 1);
  });
});

describe('晚到的放回自己那一轮', () => {
  it.each([
    ['用户在同一场接着说了，那一句也已经有回复', 'enc'],
    ['另开了一场，开场白已经存下', 'enc-2'],
  ])('%s：排在后面的消息前面，界面和模型上下文都对', async (_, encounterId) => {
    const userMessageId = await say('user', '你好', T0);
    const record = lose(putJob({ userMessageId }));
    if (encounterId === 'enc') await say('user', '下一句', T0 + 10_000, encounterId);
    await say('assistant', '后面的内容', T0 + 20_000, encounterId);
    expect(await land(record, reply('晚到的回复'), T0 + 30_000)).toBe('landed');
    const rows = await dateRows();
    const saved = rows.at(-1)!; // 编号最大
    expect(saved).toMatchObject({ content: '晚到的回复', timestamp: T0 + (encounterId === 'enc' ? 10_000 : 20_000) - 1 });
    expect(saved.metadata.dateEncounterId).toBe('enc');
    const expected = ['你好', '晚到的回复', ...(encounterId === 'enc' ? ['下一句'] : []), '后面的内容'];
    expect(sortMessagesChronologically(rows).map((m) => m.content)).toEqual(expected);
    expect((await loadCharacterContextMessages((await DB.getCharacter(charId))!)).map((m) => m.content)).toEqual(expected);
  });

  it('下一句紧跟着发出（只差一毫秒）：仍排在两句中间', async () => {
    const record = lose(putJob({ userMessageId: await say('user', '你好', T0) }));
    await say('user', '下一句', T0 + 1);
    await land(record, reply('晚到的回复'));
    expect(sortMessagesChronologically(await dateRows()).map((m) => m.content)).toEqual(['你好', '晚到的回复', '下一句']);
  });

  it('等的时候用户在私聊里说了话：照样落地，排在那句话前面', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    await DB.saveMessage({ charId, role: 'user', type: 'text', content: '私聊', timestamp: T0 + 5000 } as any);
    expect(await land(record, reply('回复'))).toBe('landed');
    expect((await loadCharacterContextMessages((await DB.getCharacter(charId))!)).map((m) => m.content)).toEqual(['你好', '回复', '私聊']);
  });

  it('重掷的旧回复在上一场，另开一场之后照样换掉', async () => {
    const userMessageId = await say('user', '你好', T0);
    const replacesMessageId = await say('assistant', '旧回复', T0 + 1000);
    const record = lose(putJob({ kind: 'reroll', userMessageId, replacesMessageId }));
    await say('assistant', '新的开场白', T0 + 5000, 'enc-2');
    expect(await land(record, reply('新回复'))).toBe('landed');
    expect(sortMessagesChronologically(await dateRows()).map((m) => m.content)).toEqual(['你好', '新回复', '新的开场白']);
  });

  it('收尾与按时落地相同：SAR 推进一次、回执销账、快照打脏；判丢时记过失败，不再记成功', async () => {
    const sarModule = installSARModuleOnCharacter(SAR_MODULE_CATALOG[0], T0);
    await DB.saveCharacter({ id: charId, name: '小明', vrState: { enabled: true, intervalMinutes: 120, sarModule } } as CharacterProfile);
    const userMessageId = await say('user', '你好', T0);
    const sar = freezeMeetingSarPlan({ character: sarModule, hasActiveEffect: true, hasAfterglow: false, requiresEnvelope: true }, userMessageId, false);
    const record = lose(putJob({ userMessageId, sar, inPersonNoticeIds: ['n1'] }));
    await say('user', '下一句', T0 + 10_000);
    await land(record);
    expect((await DB.getCharacter(charId))?.vrState?.sarModule?.remainingTurns).toBe(sarModule.remainingTurns - 1);
    expect(h.markNotified).toHaveBeenCalledWith(charId, ['n1']);
    expect(h.markDirty).toHaveBeenCalledOnce();
    expect(events('见面生成结果')).toEqual([]);
  });
});

describe('发起新的一轮之前问到上一份已经好了（从账本到落库走一遍）', () => {
  /** 任务行已经没了，结果躺在账本上，拉账本时交给 results.ts。 */
  const waitingInOutbox = (record: CloudGenJobRecord) => {
    h.taskStatus.mockResolvedValue({ state: 'missing' });
    h.readAttachment.mockResolvedValue(JSON.stringify({ v: 1, content: '晚到的回复', reasoning: '', finishReason: 'stop' }));
    h.drain.mockImplementation(async () => {
      expect(await applyCloudGenResult({
        resultKind: 'cloud-gen', v: 1, jobId: record.jobId, purpose: 'date', charId, ok: true,
        attachment: { version: 1, namespace: 'amsg:attachments', key: 'k', taskUuid: 'u', occurrenceMs: 1, expiresAt: 2 },
      }, { createdAt: T0 + 90_000 } as any)).toBe(true);
      return [];
    });
  };

  it('新的一句已经存库：旧回复排在它前面，登记标成已落地', async () => {
    const record = lose(putJob({ userMessageId: await say('user', '你好', T0) }));
    waitingInOutbox(record);
    const next = await say('user', '再说一句', T0 + 40_000);
    expect(await settlePreviousDateReply(charId, dateSubject('send', next), new MeetingGeneration('见面对话'))).toEqual({ reply: null });
    expect((await loadCharacterContextMessages((await DB.getCharacter(charId))!)).map((m) => m.content)).toEqual(['你好', '晚到的回复', '再说一句']);
    expect(getCloudGenJobById(record.jobId)).toMatchObject({ status: 'landed' });
    expect(events('见面生成结果')).toEqual([]);
  });

  it('同一句话重试：直接用它，这一次记一次成功', async () => {
    const userMessageId = await say('user', '你好', T0);
    waitingInOutbox(lose(putJob({ userMessageId })));
    const used = await settlePreviousDateReply(charId, dateSubject('send', userMessageId), new MeetingGeneration('见面对话'));
    expect(used?.reply).toMatchObject({ route: 'landed', reply: { content: '晚到的回复' } });
    expect(events('见面生成结果')).toEqual([{ 阶段: '回复', 结果: '成功' }]);
    expect(await dateRows()).toHaveLength(2);
  });

  it('同一句话重试，问的途中先改回在跑、随即落地：仍只记一次成功', async () => {
    const userMessageId = await say('user', '你好', T0);
    const record = lose(putJob({ userMessageId }));
    waitingInOutbox(record);
    const arrive = h.drain.getMockImplementation()!;
    // 第一趟拉账本没落成（账本还留着这条），按在跑算；随后推送把它带到
    h.drain.mockImplementationOnce(async () => [{ push: { jobId: record.jobId } }]);
    const pending = settlePreviousDateReply(charId, dateSubject('send', userMessageId), new MeetingGeneration('见面对话'));
    await vi.waitFor(() => expect(getCloudGenJobById(record.jobId)).toMatchObject({ status: 'running', lostAt: expect.any(Number) }));
    await arrive();
    expect((await pending)?.reply).toMatchObject({ route: 'landed' });
    expect(events('见面生成结果')).toEqual([{ 阶段: '回复', 结果: '成功' }]);
  });

  it('判过丢又改回在跑、没有人重试等它：落地不再记成功', async () => {
    const record = lose(putJob({ userMessageId: await say('user', '你好', T0) }));
    h.taskStatus.mockResolvedValue({ state: 'pending' });
    await askCloudGenSlot({ purpose: 'date', charId });
    waitingInOutbox(record);
    await h.drain();
    expect(getCloudGenJobById(record.jobId)).toMatchObject({ status: 'landed' });
    expect(events('见面生成结果')).toEqual([]);
  });
});

describe('内容不合格按失败收尾，报的错与本机一致', () => {
  it.each([
    ['达到输出上限、只有思考', reply('', { reasoning: '想了很久', finish: 'length' }), outputLimitMessageFixed(8000)],
    ['空回复', reply(''), '模型返回了空回复，请重试或检查渠道/模型设置'],
    ['只有行动建议', reply('⟦ACTIONS⟧\ndaily｜接过书。\n⟦/ACTIONS⟧'), '模型未返回角色正文，请重试'],
  ])('%s', async (_, response, message) => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    expect(await land(record, response)).toEqual({ failed: { code: 'invalid-output', message } });
    expect(await dateRows()).toHaveLength(1);
    expect(h.trackEvent).not.toHaveBeenCalled(); // 由 onFailed 记，云端报的失败也走那里
    await lander.onFailed!(record, { code: 'invalid-output', message });
    expect(events('见面生成结果')).toEqual([{ 阶段: '回复', 结果: '失败' }]);
  });
});

describe('重掷', () => {
  const setup = async () => {
    const userMessageId = await say('user', '你好', T0);
    const replacesMessageId = await say('assistant', '旧回复', T0 + 1);
    return { userMessageId, replacesMessageId, record: putJob({ kind: 'reroll', userMessageId, replacesMessageId }) };
  };

  it('新回复存好才删旧的，记一次重掷；重放时旧的已删也认得出是同一份', async () => {
    const { record } = await setup();
    const steps: string[] = [];
    const save = DB.saveMessageOnce, remove = DB.deleteMessage;
    vi.spyOn(DB, 'saveMessageOnce').mockImplementation(async (...args) => { const id = await save(...args); steps.push('存新'); return id; });
    vi.spyOn(DB, 'deleteMessage').mockImplementation(async (id) => { steps.push('删旧'); return remove(id); });
    expect(await land(record, reply('新回复'))).toBe('landed');
    expect(steps).toEqual(['存新', '删旧']);
    expect(await land(record, reply('新回复'))).toBe('landed');
    expect((await dateRows()).map((m) => m.content)).toEqual(['你好', '新回复']);
    expect(events('见面生成结果')).toEqual([{ 阶段: '重生成回复', 结果: '成功' }]);
    expect(events('重掷见面回复')).toEqual([{ 目标: '回复' }]);
  });

  it('新回复没存成：旧回复留着，抛出去下次再落', async () => {
    const { record } = await setup();
    vi.spyOn(DB, 'saveMessageOnce').mockRejectedValue(new Error('存不进'));
    await expect(land(record)).rejects.toThrow('存不进');
    expect((await dateRows()).map((m) => m.content)).toEqual(['你好', '旧回复']);
  });

  it('旧回复那次没删成：下次再落时补删，不会留两条', async () => {
    const { record } = await setup();
    vi.spyOn(DB, 'deleteMessage').mockRejectedValueOnce(new Error('删不掉'));
    await expect(land(record, reply('新回复'))).rejects.toThrow('删不掉');
    expect(await land(record, reply('新回复'))).toBe('landed');
    expect((await dateRows()).map((m) => m.content)).toEqual(['你好', '新回复']);
  });

  it('SAR 效果照用，不推进回合', async () => {
    const { userMessageId, replacesMessageId } = await setup();
    const sarModule = installSARModuleOnCharacter(SAR_MODULE_CATALOG[0], T0);
    await DB.saveCharacter({ id: charId, name: '小明', vrState: { enabled: true, intervalMinutes: 120, sarModule } } as CharacterProfile);
    const sar = freezeMeetingSarPlan({ character: sarModule, hasActiveEffect: true, hasAfterglow: false, requiresEnvelope: true }, userMessageId, true);
    await land(putJob({ kind: 'reroll', userMessageId, replacesMessageId, sar }), reply('<CHAR_TRUE>真话</CHAR_TRUE><CHAR_SURFACE>外显</CHAR_SURFACE>'));
    expect((await dateRows()).at(-1)!.metadata.sarModuleSurface.surface).toBe('外显');
    expect((await DB.getCharacter(charId))?.vrState?.sarModule?.remainingTurns).toBe(sarModule.remainingTurns);
  });
});
