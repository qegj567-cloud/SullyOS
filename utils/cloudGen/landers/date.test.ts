// 见面代跑落地的回归守卫（走真库）：现场变了要丢弃、不合格的按失败、同一份来两次只存一条且只推进一次、
// 重掷先存后删、时间戳取云端生成完成的时刻、埋点每轮一次。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ trackEvent: vi.fn(), markDirty: vi.fn(), markNotified: vi.fn(async () => {}) }));
vi.mock('../../analytics', () => ({ trackEvent: h.trackEvent }));
vi.mock('../../amsgStateSync', () => ({ markAmsgStateDirty: h.markDirty }));
vi.mock('../../activeMsgRuntime', () => ({ loadRealtimeConfigFromLocalStorage: () => ({ marker: 'rt' }) }));
vi.mock('../../activeMsgStore', () => ({ ActiveMsgStore: { markExpiredNoticesNotified: h.markNotified } }));

import type { CharacterProfile, UserProfile } from '../../../types';
import { freezeMeetingSarPlan, type DateCloudContext } from '../../dateCloudGen';
import { dropDateCloudScene, hasDateCloudScene } from '../../dateCloudScene';
import { DB } from '../../db';
import { outputLimitMessageFixed } from '../../outputLimit';
import { installSARModuleOnCharacter, installSARModuleOnUser } from '../../vrWorld/sarModuleRuntime';
import { SAR_MODULE_CATALOG } from '../../vrWorld/sarModuleShop';
import { getCloudGenJobById, putCloudGenJob, removeCloudGenJob } from '../registry';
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
    status: 'running', notify: true, context: { kind: 'send', encounterId: 'enc', actionChoices: false, ...context },
  };
  putCloudGenJob(record);
  return record;
};
const land = (record: CloudGenJobRecord, response = reply('角色抬起头。'), createdAt?: number) =>
  lander.land(response, record, { jobId: record.jobId, purpose: 'date', charId, ...(createdAt ? { createdAt } : {}) });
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
    removeCloudGenJob(`job-${charId}`);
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

  it('同一份结果来两次，或两个标签页同时落：只存一条，SAR 只推进一次，埋点只记一次', async () => {
    const sarModule = installSARModuleOnCharacter(SAR_MODULE_CATALOG[0], T0);
    await DB.saveCharacter({ id: charId, name: '小明', vrState: { enabled: true, intervalMinutes: 120, sarModule } } as CharacterProfile);
    const userMessageId = await say('user', '你好', T0);
    const sar = freezeMeetingSarPlan({ character: sarModule, hasActiveEffect: true, hasAfterglow: false, requiresEnvelope: true }, userMessageId, false);
    const record = putJob({ userMessageId, sar });
    // 没有 Web Locks 的环境靠「存过就不再收尾」挡先后两次；有的环境连同时到达也挡得住
    const results = (globalThis.navigator as any)?.locks
      ? await Promise.all([land(record), land(record)]) : [await land(record), await land(record)];
    expect(results).toEqual(['landed', 'landed']);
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

describe('现场变了就丢弃，什么都不写', () => {
  const expectDiscarded = async (record: CloudGenJobRecord | null, rows: number) => {
    expect(await lander.land(reply('过时的回复'), record, { jobId: record?.jobId ?? 'x', purpose: 'date', charId })).toBe('discarded');
    expect(await dateRows()).toHaveLength(rows);
    expect(h.trackEvent).not.toHaveBeenCalled();
  };

  it('登记表里没有这条', () => expectDiscarded(null, 0));
  it('任务已被停止', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    removeCloudGenJob(record.jobId);
    await expectDiscarded(record, 1);
  });
  it('写库那一下被停止：刚存的那条删掉，不推进、不记成功', async () => {
    const userMessageId = await say('user', '你好', T0);
    const record = putJob({ userMessageId, inPersonNoticeIds: ['n1'] });
    const save = DB.saveMessageOnce.bind(DB);
    vi.spyOn(DB, 'saveMessageOnce').mockImplementation(async (...args: Parameters<typeof DB.saveMessageOnce>) => {
      const id = await save(...args);
      removeCloudGenJob(record.jobId);
      return id;
    });
    expect(await land(record)).toBe('discarded');
    expect((await dateRows()).map(m => m.role)).toEqual(['user']);
    expect(h.markNotified).not.toHaveBeenCalled();
    expect(events('见面生成结果')).toEqual([]);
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
  it.each([['同一场', 'enc'], ['另一场', 'enc-2']])('用户已经在%s往下走了', async (_, encounterId) => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    await say('user', '下一句', T0 + 1, encounterId);
    await expectDiscarded(record, 2);
  });
  it('私聊里的新消息不算往下走', async () => {
    const record = putJob({ userMessageId: await say('user', '你好', T0) });
    await DB.saveMessage({ charId, role: 'user', type: 'text', content: '私聊' } as any);
    expect(await land(record)).toBe('landed');
  });
  it('重掷：旧回复已删除；旧回复之后又有新消息', async () => {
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
