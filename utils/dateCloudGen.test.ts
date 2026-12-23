// 见面这一侧等云端结果的回归守卫：落地 / 失败 / 记录消失三种收尾；停止与上传途中停止都要取消；
// 上一轮留下的任务先取消再交；停下的那一轮收完尾才交下一轮；已经存库的不能再停。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  submit: vi.fn(), cancelTask: vi.fn(async () => ({ alreadyGone: false })), clearValue: vi.fn(async () => {}),
  getMessageById: vi.fn(), getRecent: vi.fn(), trackDate: vi.fn(), logShown: vi.fn(),
}));
vi.mock('./cloudGen/submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: h.clearValue } }));
vi.mock('./db', () => ({ DB: { getMessageById: h.getMessageById, getRecentMessagesByCharIdAndSource: h.getRecent } }));
vi.mock('./dateAnalytics', () => ({ trackDateGeneration: h.trackDate }));
vi.mock('./requestFailure', async (original) => ({ ...await original<typeof import('./requestFailure')>(), logShownInPlace: h.logShown }));

import { dropMeetingCloudJob, generateDateReplyInCloud, readReplyBeforeTurn, resumeDateReplyInCloud, viewMeeting } from './dateCloudGen';
import { hasDateCloudScene } from './dateCloudScene';
import {
  dismissCloudGenJob, getCloudGenJobById, isCloudGenJobDone, markCloudGenJobFailed, putCloudGenJob, removeCloudGenJob, updateCloudGenJob,
} from './cloudGen/registry';
import type { CloudGenSubmitInput } from './cloudGen/types';
import { describeGenerationError } from './generationRuns';
import { MeetingGeneration } from './meetingGeneration';
import { createOutputLimitError, outputLimitMessageFixed } from './outputLimit';

const input = { purpose: 'date', char: { id: 'c', name: '小明' } } as CloudGenSubmitInput;
const put = (jobId: string) => putCloudGenJob({
  jobId, purpose: 'date', charId: 'c', charName: '小明', uuid: `uuid-${jobId}`, submittedAt: Date.now(), snapshotAt: Date.now(),
  status: 'running', notify: true, context: { kind: 'send', encounterId: 'enc', userMessageId: 1, actionChoices: false },
});
/** 交出去：登记一条 running，返回 cloud。 */
const accept = (jobId: string) => h.submit.mockImplementationOnce(async () => { put(jobId); return { route: 'cloud', jobId }; });
const land = (jobId: string, replyMessageId = 9) => updateCloudGenJob(jobId, {
  status: 'landed', settledAt: Date.now(), context: { kind: 'send', encounterId: 'enc', userMessageId: 1, actionChoices: false, replyMessageId, truncated: true },
});
const flush = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  h.submit.mockReset();
  h.cancelTask.mockReset().mockResolvedValue({ alreadyGone: false });
  h.getMessageById.mockReset().mockResolvedValue({ id: 9, content: '回复' });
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
    removeCloudGenJob('j1');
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
    expect(isCloudGenJobDone('j1')).toBe(true);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    await flush();
    expect(h.cancelTask).toHaveBeenCalledWith('uuid-j1', { allowWhenDisabled: true });
    expect(h.trackDate.mock.calls).toEqual([['见面对话', '停止']]);
  });

  it('上传途中停止：界面立刻停下，等任务建好再取消；没交上的也不回到本机生成', async () => {
    let accepted!: () => void;
    h.submit.mockImplementationOnce(() => { put('j1'); return new Promise((resolve) => { accepted = () => resolve({ route: 'cloud', jobId: 'j1' }); }); });
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    generation.stop('停止');
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    await flush();
    expect(h.cancelTask).not.toHaveBeenCalled();
    accepted();
    await flush();
    expect(h.cancelTask).toHaveBeenCalledWith('uuid-j1', { allowWhenDisabled: true });

    let rejected!: () => void;
    h.submit.mockImplementationOnce(() => new Promise((resolve) => { rejected = () => resolve({ route: 'local', reason: 'submit-failed' }); }));
    const second = new MeetingGeneration('见面对话');
    const next = generateDateReplyInCloud(input, second);
    await flush();
    second.stop('停止');
    rejected();
    await expect(next).rejects.toMatchObject({ name: 'AbortError' });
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
    expect(h.submit).toHaveBeenCalledTimes(2); // 旧的一轮已经收完尾，不用等满 10 秒
    expect(getCloudGenJobById('new')?.status).toBe('running');
    land('new');
    expect(await turn).toMatchObject({ route: 'landed' });
  });

  it('停下的那一轮还没撤完，下一轮等它收完尾再交', async () => {
    let revoked!: () => void;
    h.cancelTask.mockImplementationOnce(() => new Promise((resolve) => { revoked = () => resolve({ alreadyGone: false }); }));
    accept('j1');
    const first = new MeetingGeneration('见面对话');
    const stopped = generateDateReplyInCloud(input, first);
    await flush();
    first.stop('停止');
    await expect(stopped).rejects.toBeTruthy();
    accept('j2');
    const turn = generateDateReplyInCloud(input, new MeetingGeneration('见面对话'));
    await flush();
    expect(h.submit).toHaveBeenCalledTimes(1);
    revoked();
    await flush();
    expect(h.submit).toHaveBeenCalledTimes(2);
    land('j2');
    expect(await turn).toMatchObject({ route: 'landed' });
  });

  it('回复已经存进库、还在收尾时不能再停', async () => {
    accept('j1');
    const generation = new MeetingGeneration('见面对话');
    const turn = generateDateReplyInCloud(input, generation);
    await flush();
    updateCloudGenJob('j1', { context: { kind: 'send', encounterId: 'enc', userMessageId: 1, actionChoices: false, replyMessageId: 9 } });
    expect(generation.stop('停止')).toBe(false);
    land('j1');
    expect(await turn).toMatchObject({ route: 'landed' });
    expect(h.cancelTask).not.toHaveBeenCalled();
  });
});

describe('上一轮留下的任务', () => {
  it('交的时候发现还有一份在跑：取消旧的再交一次；还是交不上就在本机生成', async () => {
    put('old');
    h.submit.mockResolvedValueOnce({ route: 'busy', jobId: 'old' });
    accept('new');
    const turn = generateDateReplyInCloud(input, new MeetingGeneration('见面对话'));
    await flush();
    await flush();
    expect(h.cancelTask).toHaveBeenCalledWith('uuid-old', { allowWhenDisabled: true });
    land('new');
    expect(await turn).toMatchObject({ route: 'landed' });

    h.submit.mockReset().mockResolvedValue({ route: 'busy', jobId: 'old' });
    expect(await generateDateReplyInCloud(input, new MeetingGeneration('见面对话'))).toEqual({ route: 'local' });
    expect(h.submit).toHaveBeenCalledTimes(2);
  });

  it('开始新的一场：在跑的留着等落地，已有结论的收走', async () => {
    put('old');
    dropMeetingCloudJob('c');
    expect(getCloudGenJobById('old')?.status).toBe('running');
    expect(isCloudGenJobDone('old')).toBe(false);
    await flush();
    expect(h.cancelTask).not.toHaveBeenCalled();

    land('old');
    dropMeetingCloudJob('c');
    expect(getCloudGenJobById('old')).toBeNull();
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

  it('停止照样取消云端任务，下一轮等它撤完再交', async () => {
    let revoked!: () => void;
    h.cancelTask.mockImplementationOnce(() => new Promise((resolve) => { revoked = () => resolve({ alreadyGone: false }); }));
    put('j1');
    const generation = new MeetingGeneration('见面对话');
    const turn = resumeDateReplyInCloud('j1', generation);
    expect(generation.stop('停止')).toBe(true);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    await flush();
    expect(h.cancelTask).toHaveBeenCalledWith('uuid-j1', { allowWhenDisabled: true });
    accept('j2');
    const next = generateDateReplyInCloud(input, new MeetingGeneration('见面对话'));
    await flush();
    expect(h.submit).not.toHaveBeenCalled();
    revoked();
    await flush();
    land('j2');
    expect(await next).toMatchObject({ route: 'landed' });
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
    const row = (id: number, role: string, enc = 'enc') => ({ id, role, metadata: { dateEncounterId: enc } });
    h.getRecent.mockResolvedValue([row(1, 'assistant'), row(2, 'assistant'), row(3, 'user'), row(4, 'assistant', '别的一场')]);
    const context = { kind: 'send' as const, encounterId: 'enc', userMessageId: 5, actionChoices: false };
    expect(await readReplyBeforeTurn('c', context)).toMatchObject({ id: 2 });
    expect(h.getRecent).toHaveBeenCalledWith('c', 'date', 50, 5);
    expect(await readReplyBeforeTurn('c', { ...context, kind: 'reroll', replacesMessageId: 9 })).toMatchObject({ id: 9 });
    h.getMessageById.mockResolvedValue(null);
    expect(await readReplyBeforeTurn('c', { ...context, kind: 'reroll', replacesMessageId: 9 })).toMatchObject({ id: 2 });
  });
});
