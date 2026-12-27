// 见面这一侧等云端结果的回归守卫：落地 / 失败 / 作废三种收尾；停止取消云端任务，离开不取消；
// 发起新的一轮之前先等上一份有结论，不撤、不重交；同一轮重试直接用上一份；判丢之后晚到的能认出来。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  submit: vi.fn(), cancelTask: vi.fn(async () => ({ alreadyGone: false })), clearValue: vi.fn(async () => {}),
  taskStatus: vi.fn(), drain: vi.fn(),
  getMessageById: vi.fn(), getRecent: vi.fn(), getFrom: vi.fn(), trackDate: vi.fn(), logShown: vi.fn(),
}));
vi.mock('./cloudGen/submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: h.clearValue, getRemoteTaskStatus: h.taskStatus } }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://worker.invalid', enabled: true }) } }));
vi.mock('./activeMsgRuntime', () => ({ drainOutboxAndFlush: h.drain }));
vi.mock('./amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));
vi.mock('./cloudGen/landers', () => ({ loadCloudGenLander: async () => ({}) }));
vi.mock('./db', () => ({ DB: { getMessageById: h.getMessageById, getRecentMessagesByCharIdAndSource: h.getRecent, getMessagesFromId: h.getFrom } }));
vi.mock('./dateAnalytics', () => ({ trackDateGeneration: h.trackDate }));
vi.mock('./requestFailure', async (original) => ({ ...await original<typeof import('./requestFailure')>(), logShownInPlace: h.logShown }));

import {
  dateSubject, dropMeetingCloudJob, forgetLostDateReply, generateDateReplyInCloud, readReplyBeforeTurn, resumeDateReplyInCloud,
  settlePreviousDateReply, viewMeeting, watchLateDateReplies, type DateCloudContext,
} from './dateCloudGen';
import { hasDateCloudScene } from './dateCloudScene';
import {
  CLOUD_GEN_LOST, closeCloudGenJob, getCloudGenJobById, isCloudGenJobClosed, markCloudGenJobFailed, putCloudGenJob,
  updateCloudGenJob,
} from './cloudGen/registry';
import type { CloudGenSubmitInput } from './cloudGen/types';
import { describeGenerationError } from './generationRuns';
import { MeetingGeneration } from './meetingGeneration';
import { createOutputLimitError, outputLimitMessageFixed } from './outputLimit';

const input = { purpose: 'date', char: { id: 'c', name: '小明' }, subject: 'send:1' } as CloudGenSubmitInput & { subject: string };
const put = (jobId: string, context: Partial<DateCloudContext> = {}, submittedAt = Date.now()) => putCloudGenJob({
  jobId, purpose: 'date', charId: 'c', charName: '小明', uuid: `uuid-${jobId}`, submittedAt, snapshotAt: Date.now(),
  subject: context.replacesMessageId ? dateSubject('reroll', context.replacesMessageId) : dateSubject('send', context.userMessageId ?? 1),
  status: 'running', notify: true, context: { kind: 'send', encounterId: 'enc', userMessageId: 1, actionChoices: false, ...context },
});
const lose = (jobId: string) => markCloudGenJobFailed(jobId, CLOUD_GEN_LOST);
/** 替 results.ts 收下一份结果：落地函数占住、存回复，登记标 landed。 */
/** 交出去：登记一条 running，返回 cloud。 */
const accept = (jobId: string) => h.submit.mockImplementationOnce(async () => { put(jobId); return { route: 'cloud', jobId }; });
const land = (jobId: string, replyMessageId = 9) => {
  const context = getCloudGenJobById(jobId)!.context as object;
  updateCloudGenJob(jobId, { saving: Date.now() });
  updateCloudGenJob(jobId, { status: 'landed', settledAt: Date.now(), error: undefined, seen: undefined, context: { ...context, replyMessageId, truncated: true } });
};
const flush = () => new Promise((resolve) => setTimeout(resolve));
const row = (id: number, role: string, encounterId = 'enc', timestamp = id) => ({ id, role, timestamp, metadata: { source: 'date', dateEncounterId: encounterId } });
let rows: ReturnType<typeof row>[];

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  h.submit.mockReset();
  h.cancelTask.mockReset().mockResolvedValue({ alreadyGone: false });
  h.getMessageById.mockReset().mockResolvedValue({ id: 9, content: '回复' });
  h.taskStatus.mockReset().mockResolvedValue({ state: 'pending' });
  h.drain.mockReset().mockResolvedValue([]);
  h.getFrom.mockReset().mockImplementation(async (_charId: string, fromId: number) => ({ messages: rows.filter((m) => m.id >= fromId) }));
  rows = [row(1, 'user')];
  viewMeeting('c');
});

describe('等到结论', () => {
  it('落地：读出那条回复，收走登记记录，页面不再记埋点', async () => {
    accept('j1');
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    land('j1');
    expect(await turn).toEqual({ route: 'landed', reply: { id: 9, content: '回复' }, truncated: true });
    expect(h.getMessageById).toHaveBeenCalledWith(9);
    expect(getCloudGenJobById('j1')).toBeNull();
    generation.finish(true);
    expect(h.trackDate).not.toHaveBeenCalled();
  });

  it('提交返回时就已经落地了，照样拿得到', async () => {
    h.submit.mockImplementationOnce(async () => { put('j1'); land('j1'); return { route: 'cloud', jobId: 'j1' }; });
    expect(await generateDateReplyInCloud(input, new MeetingGeneration('见面对话'))).toMatchObject({ route: 'landed' });
  });

  it('失败：抛出给原处显示的错误，记日志带任务号和错误码，收走记录，页面不再记埋点', async () => {
    accept('j1');
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    turn.catch(() => {});
    await flush();
    markCloudGenJobFailed('j1', { code: 'LLM_CALL_FAILED', message: 'LLM API error 429: too many' });
    const error = await turn.catch((e) => e);
    expect(describeGenerationError(error)).toMatchObject({ title: 'API 请求失败' });
    expect(h.logShown).toHaveBeenCalledWith(expect.stringMatching(/j1.*LLM_CALL_FAILED/), error);
    expect(getCloudGenJobById('j1')).toBeNull();
    generation.finish(false);
    expect(h.trackDate).not.toHaveBeenCalled();
  });

  it('输出上限的失败在原处显示的说明与本机一致', async () => {
    accept('j1');
    const turn = generateDateReplyInCloud(input, new MeetingGeneration('见面对话'));
    turn.catch(() => {});
    await flush();
    markCloudGenJobFailed('j1', { code: 'invalid-output', message: outputLimitMessageFixed(8000) });
    expect(describeGenerationError(await turn.catch((e) => e))).toEqual(describeGenerationError(createOutputLimitError({ fixed: true, maxTokens: 8000 })));
  });

  it('记录不见了（落地时判定现场变了）：作废，不报错', async () => {
    accept('j1');
    const turn = generateDateReplyInCloud(input, new MeetingGeneration('见面对话'));
    await flush();
    closeCloudGenJob('j1');
    expect(await turn).toEqual({ route: 'discarded' });
    expect(h.logShown).not.toHaveBeenCalled();
  });

  it('没交上、或交的时候出错：在本机生成，这一轮仍可停止', async () => {
    h.submit.mockResolvedValueOnce({ route: 'local', reason: 'feature-off' });
    const generation = new MeetingGeneration('见面对话');
    expect(await generateDateReplyInCloud(input, generation)).toEqual({ route: 'local' });
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {});
    h.submit.mockRejectedValueOnce(new Error('boom'));
    expect(await generateDateReplyInCloud(input, generation)).toEqual({ route: 'local' });
    expect(generation.stop('停止')).toBe(true);
  });
});

describe('停止', () => {
  it('等待中停止：立刻中断，取消云端任务，结果再到也不落地', async () => {
    accept('j1');
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    expect(generation.stop('停止')).toBe(true);
    expect(getCloudGenJobById('j1')).toBeNull();
    expect(isCloudGenJobClosed('j1')).toBe(true);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    await flush();
    expect(h.cancelTask).toHaveBeenCalledWith('uuid-j1', { allowWhenDisabled: true });
    expect(h.trackDate.mock.calls).toEqual([['见面对话', '停止']]);
  });

  it('提交口还没返回时停止：立刻停下，不回到本机生成', async () => {
    let rejected!: () => void;
    h.submit.mockImplementationOnce(() => new Promise((resolve) => { rejected = () => resolve({ route: 'local', reason: 'submit-failed' }); }));
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    generation.stop('停止');
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    expect((h.submit.mock.calls[0][0] as CloudGenSubmitInput).signal?.aborted).toBe(true);
    rejected();
  });

  /** 带图的提交口停在补传图片上：还没登记，中断时抛 AbortError。 */
  const stuckUploading = () => h.submit.mockImplementationOnce(({ signal }: CloudGenSubmitInput) => new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));

  it('补传图片途中停止：就是停止，不当成没交上转本机，不记那条日志', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stuckUploading();
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    const settledLocal = vi.fn();
    turn.then(settledLocal, () => {});
    expect(generation.stop('停止')).toBe(true);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    await flush();
    expect(settledLocal).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(h.logShown).not.toHaveBeenCalled();
    expect(h.trackDate.mock.calls).toEqual([['见面对话', '停止']]);
    warn.mockRestore();
  });

  it('补传图片途中停止后立刻再发一句：马上交出新的一轮，不被旧的一轮顶掉', async () => {
    stuckUploading();
    const first = new MeetingGeneration('见面对话');
    const stopped = generateDateReplyInCloud(input, first);
    await flush();
    first.stop('停止');
    accept('new');
    const turn = generateDateReplyInCloud(input, new MeetingGeneration('见面对话'));
    await expect(stopped).rejects.toBeTruthy();
    await flush();
    expect(h.submit).toHaveBeenCalledTimes(2);
    expect(getCloudGenJobById('new')?.status).toBe('running');
    land('new');
    expect(await turn).toMatchObject({ route: 'landed' });
  });

  it('停下的那一轮还没撤完：下一轮马上交，由提交口顶替旧的', async () => {
    h.cancelTask.mockImplementationOnce(() => new Promise(() => {}));
    accept('j1');
    const first = new MeetingGeneration('见面对话');
    const stopped = generateDateReplyInCloud(input, first);
    await flush();
    first.stop('停止');
    await expect(stopped).rejects.toBeTruthy();
    accept('j2');
    const turn = generateDateReplyInCloud(input, new MeetingGeneration('见面对话'));
    await flush();
    land('j2');
    expect(await turn).toMatchObject({ route: 'landed' });
  });

  it('回复已经存进库、还在收尾时不能再停', async () => {
    accept('j1');
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    updateCloudGenJob('j1', { saving: Date.now() });
    expect(generation.stop('停止')).toBe(false);
    land('j1');
    expect(await turn).toMatchObject({ route: 'landed' });
    expect(h.cancelTask).not.toHaveBeenCalled();
  });
});

describe('离开这一场', () => {
  it('已经交给云端的不取消，也不记「退出」：回复到了由落地函数存进记录', async () => {
    accept('j1');
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    expect(generation.stop('退出')).toBe(true);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    await flush();
    expect(getCloudGenJobById('j1')?.status).toBe('running');
    expect(h.cancelTask).not.toHaveBeenCalled();
    expect(h.trackDate).not.toHaveBeenCalled();
    land('j1');
    await flush();
    expect(getCloudGenJobById('j1')?.status).toBe('landed');
  });

  it('还没交出去的就此作罢，记一次「退出」', async () => {
    h.submit.mockImplementationOnce(() => new Promise(() => {}));
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    generation.stop('退出');
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    expect((h.submit.mock.calls[0][0] as CloudGenSubmitInput).signal?.aborted).toBe(true);
    expect(h.trackDate.mock.calls).toEqual([['见面对话', '退出']]);
  });

  it('正等着上一份时离开：上一份照跑，新的这一轮不再发起', async () => {
    put('old');
    rows = [row(1, 'user'), row(2, 'user')];
    const generation = new MeetingGeneration('见面对话');
    const settled = settlePreviousDateReply('c', dateSubject('send', 2), generation);
    settled.catch(() => {});
    await flush();
    generation.stop('退出');
    await expect(settled).rejects.toMatchObject({ name: 'AbortError' });
    await flush();
    expect(getCloudGenJobById('old')?.status).toBe('running');
    expect(h.cancelTask).not.toHaveBeenCalled();
    expect(h.trackDate.mock.calls).toEqual([['见面对话', '退出']]);
  });

  it('结束一场或另开一场：在跑的、判丢的留着等结果，去掉恢复入口；已有结论的收走', () => {
    const scene = { cameFromChat: false, openingMode: 'approach' as const, isNovelMode: false };
    put('landed', { userMessageId: 3 });
    land('landed');
    put('lost', { scene });
    lose('lost');
    put('running', { userMessageId: 2, scene });
    dropMeetingCloudJob('c');
    expect(getCloudGenJobById('landed')).toBeNull();
    expect(getCloudGenJobById('lost')).toMatchObject({ status: 'failed', seen: true });
    expect(getCloudGenJobById('running')?.status).toBe('running');
    expect([hasDateCloudScene('lost'), hasDateCloudScene('running')]).toEqual([false, false]);
    expect(h.cancelTask).not.toHaveBeenCalled();
  });
});

describe('发起新的一轮之前先等上一份', () => {
  const settle = (generation = new MeetingGeneration('见面对话'), subject = dateSubject('send', 2)) => {
    const pending = settlePreviousDateReply('c', subject, generation);
    pending.catch(() => {});
    return pending;
  };
  const drainLands = (jobId: string) => {
    h.taskStatus.mockResolvedValue({ state: 'missing' });
    h.drain.mockImplementation(async () => { if (getCloudGenJobById(jobId)?.status !== 'landed') land(jobId); return []; });
  };
  beforeEach(() => { rows = [row(1, 'user'), row(2, 'user')]; });

  it('没有上一份：什么都不问', async () => {
    expect(await settle()).toBeNull();
    expect(h.taskStatus).not.toHaveBeenCalled();
    expect(h.drain).not.toHaveBeenCalled();
  });

  it('旧回复已经好了（判丢过的也算）：先收下，再继续新的这一轮', async () => {
    put('old');
    lose('old');
    drainLands('old');
    expect(await settle()).toEqual({ reply: null });
    expect(h.cancelTask).not.toHaveBeenCalled();
    expect(h.trackDate).not.toHaveBeenCalled(); // 新的这一轮还没有结局
  });

  it('旧的还在跑、或问不到：一直等到它有结论，不撤、不放行', async () => {
    put('old', { encounterId: '另一场' });
    h.taskStatus.mockRejectedValue(new Error('断网'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const done = vi.fn();
    const pending = settle().then(done);
    await flush();
    await flush();
    expect(done).not.toHaveBeenCalled();
    expect(getCloudGenJobById('old')?.status).toBe('running');
    expect(h.cancelTask).not.toHaveBeenCalled();
    land('old');
    await pending;
    expect(done).toHaveBeenCalledWith({ reply: null });
    warn.mockRestore();
  });

  it('旧的失败或云端没有了：接着处理新的这一轮', async () => {
    put('old');
    h.taskStatus.mockResolvedValue({ state: 'missing' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await settle()).toEqual({ reply: null });
    expect(isCloudGenJobClosed('old')).toBe(true);
    warn.mockRestore();
  });

  it('等的时候停止：停的是正在等的那一份', async () => {
    put('old');
    const generation = new MeetingGeneration('见面对话');
    const pending = settle(generation);
    await flush();
    expect(generation.stop('停止')).toBe(true);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(isCloudGenJobClosed('old')).toBe(true);
    await flush();
    expect(h.cancelTask).toHaveBeenCalledWith('uuid-old', { allowWhenDisabled: true });
    expect(h.trackDate.mock.calls).toEqual([['见面对话', '停止']]);
  });

  it('旧的就是这一轮，已经好了：直接用；上次记的是失败，这次重试记一次成功', async () => {
    put('old');
    lose('old');
    drainLands('old');
    const generation = new MeetingGeneration('见面对话');
    expect(await settle(generation, dateSubject('send', 1))).toEqual({ reply: { route: 'landed', reply: { id: 9, content: '回复' }, truncated: true } });
    expect(h.trackDate.mock.calls).toEqual([['见面对话', true]]);
    expect(generation.stop('停止')).toBe(false);
  });

  it('旧的就是这一轮，判过丢、其实还在跑：等它，到了直接用，这次重试记一次成功', async () => {
    put('old');
    lose('old');
    const pending = settle(undefined, dateSubject('send', 1));
    await flush();
    expect(getCloudGenJobById('old')?.status).toBe('running'); // 问到还在跑，改回等待中
    land('old');
    expect(await pending).toMatchObject({ reply: { route: 'landed', reply: { id: 9 } } });
    expect(h.cancelTask).not.toHaveBeenCalled();
    expect(h.trackDate.mock.calls).toEqual([['见面对话', true]]); // 判过丢的，落地函数不记
  });

  it('同时留着两份：都等到有结论，其中就是这一轮的那份仍认得出', async () => {
    put('own', {}, Date.now() - 1000);
    lose('own');
    put('other', { userMessageId: 5, encounterId: '另一场' });
    rows.push(row(5, 'user', '另一场'));
    h.taskStatus.mockImplementation(async (uuid: string) => ({ state: uuid === 'uuid-own' ? 'missing' : 'pending' }));
    h.drain.mockImplementation(async () => { land('own'); return []; });
    const pending = settle(undefined, dateSubject('send', 1));
    await flush();
    await flush();
    land('other');
    expect(await pending).toMatchObject({ reply: { route: 'landed' } });
  });

  it('用户已经接着旧回复往下说，还在重掷的那份没有位置了：直接撤掉，不等', async () => {
    rows = [row(1, 'user'), row(2, 'assistant'), row(3, 'user')];
    put('reroll', { kind: 'reroll', userMessageId: 1, replacesMessageId: 2 });
    expect(await settle(undefined, dateSubject('send', 3))).toEqual({ reply: null });
    expect(isCloudGenJobClosed('reroll')).toBe(true);
  });

  it('新回复已经存下、旧的还没删就被打断：不撤，留给落地函数补完', async () => {
    rows = [row(1, 'user'), row(2, 'assistant'), row(3, 'assistant')];
    (rows[2].metadata as any).deliveryId = 'reroll';
    put('reroll', { kind: 'reroll', userMessageId: 1, replacesMessageId: 2 });
    drainLands('reroll');
    await settle(undefined, dateSubject('reroll', 3));
    expect(h.cancelTask).not.toHaveBeenCalled();
    expect(getCloudGenJobById('reroll')?.status).not.toBe('running');
  });

  it('改过原话再重试：对着旧话生成、没等到的那份不再用', async () => {
    put('old');
    lose('old');
    forgetLostDateReply('c', 1);
    expect(isCloudGenJobClosed('old')).toBe(true);
    put('running');
    forgetLostDateReply('c', 1);
    expect(getCloudGenJobById('running')?.status).toBe('running');
  });

  it('重掷没等到，之后改了触发它的那句话、或要换掉的那条回复：再重掷不拿旧话的回复', async () => {
    for (const edited of [1, 5]) {
      rows = [row(1, 'user'), row(5, 'assistant')];
      put('reroll', { kind: 'reroll', userMessageId: 1, replacesMessageId: 5 });
      lose('reroll');
      forgetLostDateReply('c', 3); // 改别的消息不影响
      expect(getCloudGenJobById('reroll')?.status).toBe('failed');
      forgetLostDateReply('c', edited);
      drainLands('reroll');
      expect(await settle(undefined, dateSubject('reroll', 5))).toBeNull();
      localStorage.clear();
    }
  });
});

describe('判丢之后回复又到了', () => {
  it('落地时回调一次；没判过丢的不管', () => {
    put('lost');
    lose('lost');
    const landed = vi.fn();
    const stop = watchLateDateReplies('c', landed);
    land('lost');
    updateCloudGenJob('lost', { snapshotAt: 5 });
    expect(landed.mock.calls.map(([record]) => record.jobId)).toEqual(['lost']);
    put('normal');
    land('normal');
    expect(landed).toHaveBeenCalledOnce();
    stop();
    put('later');
    lose('later');
    land('later');
    expect(landed).toHaveBeenCalledOnce();
  });
});

describe('页面重开后回到那一场', () => {
  const scene = { cameFromChat: false, openingMode: 'approach' as const, isNovelMode: false };
  const addScene = (jobId: string) => updateCloudGenJob(jobId, { context: { ...getCloudGenJobById(jobId)!.context as object, scene } });

  it('还在跑的接着等，到了收走记录；已有结论的立刻给出', async () => {
    put('j1');
    const turn = resumeDateReplyInCloud('j1', new MeetingGeneration('见面对话'));
    await flush();
    land('j1');
    expect(await turn).toMatchObject({ route: 'landed', reply: { id: 9 }, truncated: true });
    expect(getCloudGenJobById('j1')).toBeNull();

    put('j2');
    land('j2');
    expect(await resumeDateReplyInCloud('j2', new MeetingGeneration('见面对话'))).toMatchObject({ route: 'landed' });
    put('j3');
    markCloudGenJobFailed('j3', { code: 'x', message: '云端超时' });
    await expect(resumeDateReplyInCloud('j3', new MeetingGeneration('见面对话'))).rejects.toThrow('云端超时');
    expect(getCloudGenJobById('j3')).toBeNull();
    expect(await resumeDateReplyInCloud('不在了', new MeetingGeneration('见面对话'))).toEqual({ route: 'discarded' });
  });

  it('停止照样取消云端任务', async () => {
    put('j1');
    const generation = new MeetingGeneration('见面对话');
    const turn = resumeDateReplyInCloud('j1', generation);
    turn.catch(() => {});
    expect(generation.stop('停止')).toBe(true);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    await flush();
    expect(h.cancelTask).toHaveBeenCalledWith('uuid-j1', { allowWhenDisabled: true });
  });

  it('回复到的时候人不在画面前：记录留着，看到了才收走', async () => {
    viewMeeting(null);
    accept('j1');
    const turn = generateDateReplyInCloud(input, new MeetingGeneration('见面对话'));
    await flush();
    land('j1');
    await turn;
    expect(getCloudGenJobById('j1')?.status).toBe('landed');
    viewMeeting('别人');
    expect(getCloudGenJobById('j1')).not.toBeNull();
    viewMeeting('c');
    expect(getCloudGenJobById('j1')).toBeNull();
  });

  it('看着画面时，在跑的记录和快照都不动；开始新的一场才去掉快照，不取消', async () => {
    put('j1');
    addScene('j1');
    viewMeeting('c');
    expect(hasDateCloudScene('j1')).toBe(true);
    dropMeetingCloudJob('c');
    expect(hasDateCloudScene('j1')).toBe(false);
    expect(getCloudGenJobById('j1')?.status).toBe('running');
    await flush();
    expect(h.cancelTask).not.toHaveBeenCalled();
  });

  it('等待时画面上的那条：重掷取旧回复，否则取同一场里用户那句之前的最后一条', async () => {
    // 5 是触发这一轮的话；6 是更早一轮晚到的回复，按时间排在 5 前面
    h.getRecent.mockResolvedValue([row(1, 'assistant'), row(2, 'assistant'), row(3, 'user'), row(4, 'assistant', '别的一场'), row(5, 'user'), row(6, 'assistant', 'enc', 3.5)]);
    const context = { kind: 'send' as const, encounterId: 'enc', userMessageId: 5, actionChoices: false };
    expect(await readReplyBeforeTurn('c', context)).toMatchObject({ id: 6 });
    expect(await readReplyBeforeTurn('c', { ...context, userMessageId: 3 })).toMatchObject({ id: 2 });
    expect(await readReplyBeforeTurn('c', { ...context, kind: 'reroll', replacesMessageId: 9 })).toMatchObject({ id: 9 });
    h.getMessageById.mockResolvedValue(null);
    expect(await readReplyBeforeTurn('c', { ...context, kind: 'reroll', replacesMessageId: 9 })).toMatchObject({ id: 6 });
  });
});
