// utils/cloudGen/results.test.ts
// 代跑结果落地的回归守卫：经 amsgResults 分发进来；附件拼回 OpenAI 形状交给落地函数；重放靠底账
// 挡住；失败结果标 failed；登记表里查不到的只交给声明接收的落地函数；落地抛错不销账；点名兜底
// （先拉账本再下结论）；停止之后结果再到也不落地。
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  readAttachment: vi.fn(),
  getRemoteTaskStatus: vi.fn(),
  cancelTask: vi.fn(),
  clearClientStateValue: vi.fn(),
  drainOutboxAndFlush: vi.fn(),
  settleCloudApiCall: vi.fn(),
  trackEvent: vi.fn(),
  lander: {
    land: vi.fn(),
    onFailed: vi.fn(async () => {}),
    acceptsOrphanResults: false,
  },
}));

vi.mock('../activeMsgClient', () => ({
  ActiveMsgClient: {
    readAttachment: h.readAttachment, getRemoteTaskStatus: h.getRemoteTaskStatus,
    cancelTask: h.cancelTask, clearClientStateValue: h.clearClientStateValue,
  },
}));
vi.mock('../activeMsgRuntime', () => ({ drainOutboxAndFlush: h.drainOutboxAndFlush }));
vi.mock('../apiCallLog', () => ({
  cloudApiCallLogId: (id: string) => `cloud-${id}`,
  settleCloudApiCall: h.settleCloudApiCall,
}));
vi.mock('../analytics', () => ({ trackEvent: h.trackEvent }));
vi.mock('./landers', () => ({ loadCloudGenLander: async () => h.lander }));

import { dispatchAmsgResult } from '../amsgResults';
import { applyCloudGenResult } from './results';
import {
  CLOUD_GEN_STALE_MS, cancelCloudGenJob, cloudGenJobLeftPage, endCloudGenJobsWithoutWorker, getCloudGenJobById, isCloudGenJobDone, listCloudGenJobs,
  markRunningCloudGenJobsLeft, putCloudGenJob, sweepStaleCloudGenJobs, whileSubmittingCloudGen,
} from './registry';
import { claimCloudGenSave } from './run';

const REF = { version: 1, namespace: 'amsg:attachments', key: 'k', taskUuid: 'tu', occurrenceMs: 1, expiresAt: 2 };
const okResult = (jobId = 'job-1') => ({
  resultKind: 'cloud-gen', v: 1, jobId, purpose: 'persona-sim', charId: 'c1', ok: true, attachment: REF,
  usage: { promptTokens: 100, completionTokens: 900, backendModel: 'served' },
});
const record = (overrides: Record<string, unknown> = {}) => ({
  jobId: 'job-1', purpose: 'persona-sim' as const, charId: 'c1', charName: '小明', uuid: 'tu',
  submittedAt: Date.now(), snapshotAt: Date.now(), status: 'running' as const, notify: true, context: { theme: '雨天' },
  ...overrides,
});
const OUTPUT = JSON.stringify({ v: 1, content: '剧本正文', reasoning: '想了想', finishReason: 'length' });

beforeEach(() => {
  localStorage.clear();
  h.readAttachment.mockReset().mockResolvedValue(OUTPUT);
  h.getRemoteTaskStatus.mockReset();
  h.cancelTask.mockReset().mockResolvedValue({ alreadyGone: false });
  h.clearClientStateValue.mockReset().mockResolvedValue(undefined);
  h.drainOutboxAndFlush.mockReset().mockResolvedValue([]);
  h.settleCloudApiCall.mockClear();
  h.trackEvent.mockClear();
  h.lander.land.mockReset().mockResolvedValue('landed');
  h.lander.onFailed.mockClear();
  h.lander.acceptsOrphanResults = false;
});

describe('成功结果', () => {
  it('经分发口进来，附件拼回本机直连的响应形状交给落地函数', async () => {
    putCloudGenJob(record());
    expect(await dispatchAmsgResult(okResult())).toBe(true);

    expect(h.readAttachment).toHaveBeenCalledWith(REF);
    const [response, rec, info] = h.lander.land.mock.calls[0];
    expect(response).toEqual({
      choices: [{ message: { role: 'assistant', content: '剧本正文', reasoning_content: '想了想' }, finish_reason: 'length' }],
      usage: { prompt_tokens: 100, completion_tokens: 900 },
      model: 'served',
    });
    expect(rec).toMatchObject({ jobId: 'job-1', context: { theme: '雨天' } });
    expect(info).toMatchObject({ jobId: 'job-1', purpose: 'persona-sim', charId: 'c1' });
    expect(getCloudGenJobById('job-1')?.status).toBe('landed');
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ id: 'cloud-job-1', ok: true, promptTokens: 100 }));
  });

  it('同一份结果再来一次（补收、推送各送一遍）→ 直接销账，不再落地', async () => {
    putCloudGenJob(record());
    await applyCloudGenResult(okResult());
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.lander.land).toHaveBeenCalledTimes(1);
    expect(isCloudGenJobDone('job-1')).toBe(true);
  });

  it('落地函数说不要了 → 登记表里删掉', async () => {
    putCloudGenJob(record());
    h.lander.land.mockResolvedValue('discarded');
    await applyCloudGenResult(okResult());
    expect(getCloudGenJobById('job-1')).toBeNull();
  });

  it('落地函数判结果不合格 → 按失败收尾：标 failed、交给 onFailed、调用记录记失败、销账', async () => {
    putCloudGenJob(record());
    const failed = { code: 'truncated', message: '剧本被截断了' };
    h.lander.land.mockResolvedValue({ failed });
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error: failed });
    expect(h.lander.onFailed).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'job-1' }), failed);
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ id: 'cloud-job-1', ok: false }));
    expect(isCloudGenJobDone('job-1')).toBe(true);
  });

  it('后台用途落地即删记录，没有界面会来收；失败的留着', async () => {
    putCloudGenJob(record({ purpose: 'memory-extract' }));
    await applyCloudGenResult({ ...okResult(), purpose: 'memory-extract' });
    expect(h.lander.land).toHaveBeenCalledTimes(1);
    expect(getCloudGenJobById('job-1')).toBeNull();
    putCloudGenJob(record({ jobId: 'job-2', purpose: 'memory-extract' }));
    h.lander.land.mockResolvedValue({ failed: { code: 'truncated', message: '被截断' } });
    await applyCloudGenResult({ ...okResult('job-2'), purpose: 'memory-extract' });
    expect(getCloudGenJobById('job-2')?.status).toBe('failed');
  });

  it('落地抛错 → 不销账、不记底账，下次再来', async () => {
    putCloudGenJob(record());
    h.lander.land.mockRejectedValue(new Error('IDB 卡住'));
    expect(await applyCloudGenResult(okResult())).toBe(false);
    expect(isCloudGenJobDone('job-1')).toBe(false);
    expect(getCloudGenJobById('job-1')?.status).toBe('running');
  });

  it('读附件网络出错 → 不销账', async () => {
    putCloudGenJob(record());
    h.readAttachment.mockRejectedValue(new Error('offline'));
    expect(await applyCloudGenResult(okResult())).toBe(false);
  });

  it('附件过期取不回来 → 标失败并销账', async () => {
    putCloudGenJob(record());
    h.readAttachment.mockResolvedValue(null);
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error: { code: 'attachment-missing' } });
    expect(h.lander.land).not.toHaveBeenCalled();
  });
});

describe('登记表里查不到的结果', () => {
  it('落地函数没声明接收 → 销账丢弃', async () => {
    expect(await applyCloudGenResult(okResult('stranger'))).toBe(true);
    expect(h.readAttachment).not.toHaveBeenCalled();
    expect(h.lander.land).not.toHaveBeenCalled();
  });

  it('声明接收 → 照样交给它，record 为 null', async () => {
    h.lander.acceptsOrphanResults = true;
    await applyCloudGenResult(okResult('stranger'));
    expect(h.lander.land).toHaveBeenCalledWith(expect.anything(), null, expect.objectContaining({ jobId: 'stranger' }));
  });
});

describe('失败结果', () => {
  it('标成 failed、调用记录记失败、交给 onFailed', async () => {
    putCloudGenJob(record());
    const failed = { ...okResult(), ok: false, attachment: undefined, error: { code: 'LLM_CALL_FAILED', message: '429' } };
    expect(await applyCloudGenResult(failed)).toBe(true);
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error: { code: 'LLM_CALL_FAILED' } });
    expect(h.lander.onFailed).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'job-1' }), { code: 'LLM_CALL_FAILED', message: '429' });
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
    expect(h.lander.land).not.toHaveBeenCalled();
  });
});

describe('点名兜底', () => {
  it('在原处等的功能没等到 Worker 收下的答复：半分钟就去问，任务没建成的标失败', async () => {
    const at = Date.now() - 31_000;
    putCloudGenJob(record({ jobId: 'unsure', uuid: 'u-unsure', purpose: 'date', submittedAt: at }));
    putCloudGenJob(record({ jobId: 'accepted', uuid: 'u-accepted', purpose: 'date', charId: 'c2', submittedAt: at, acceptedAt: at }));
    putCloudGenJob(record({ jobId: 'background', uuid: 'u-background', charId: 'c3', submittedAt: at }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    await sweepStaleCloudGenJobs();
    expect(h.getRemoteTaskStatus.mock.calls.map(([uuid]) => uuid)).toEqual(['u-unsure']);
    expect(getCloudGenJobById('unsure')).toMatchObject({ status: 'failed', error: { code: 'lost' } });
    expect(getCloudGenJobById('accepted')?.status).toBe('running');
    expect(getCloudGenJobById('background')?.status).toBe('running');
  });

  it('跑太久的去问云端：行没了标失败，还在排队的留着', async () => {
    const old = Date.now() - CLOUD_GEN_STALE_MS - 1000;
    putCloudGenJob(record({ jobId: 'gone', uuid: 'u-gone', submittedAt: old }));
    putCloudGenJob(record({ jobId: 'queued', uuid: 'u-queued', purpose: 'dream', submittedAt: old }));
    h.getRemoteTaskStatus.mockImplementation(async (uuid: string) => ({ state: uuid === 'u-gone' ? 'gone' : 'pending' }));
    await sweepStaleCloudGenJobs();
    expect(getCloudGenJobById('gone')).toMatchObject({ status: 'failed', error: { code: 'lost' } });
    expect(getCloudGenJobById('queued')?.status).toBe('running');
    // 超时判失败也要走落地函数的失败收尾，用户发起的功能才弹得出失败提示。
    expect(h.lander.onFailed).toHaveBeenCalledTimes(1);
    expect(h.lander.onFailed).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'gone' }), expect.objectContaining({ code: 'lost' }));
  });

  // 离开很久再回来：任务行已经消失，结果躺在账本上，点名比上线补收先跑。直接判「任务丢失」的话，
  // 真结果随后到了要么补一次失败提示，要么登记已被收走、整份丢掉。
  it('任务行没了、结果在账本上 → 先落地，不判任务丢失', async () => {
    putCloudGenJob(record({ submittedAt: Date.now() - CLOUD_GEN_STALE_MS - 1000 }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    h.drainOutboxAndFlush.mockImplementation(async () => {
      await applyCloudGenResult(okResult());
      return [{ push: okResult() }];
    });
    await sweepStaleCloudGenJobs();
    expect(getCloudGenJobById('job-1')?.status).toBe('landed');
    expect(h.lander.onFailed).not.toHaveBeenCalled();
  });

  it('账本没读成、或结果在账本上但这次没落成 → 不下结论，留给下一次', async () => {
    putCloudGenJob(record({ submittedAt: Date.now() - CLOUD_GEN_STALE_MS - 1000 }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    h.drainOutboxAndFlush.mockResolvedValue(null);
    await sweepStaleCloudGenJobs();
    expect(getCloudGenJobById('job-1')?.status).toBe('running');
    h.drainOutboxAndFlush.mockResolvedValue([{ push: okResult() }]);
    await sweepStaleCloudGenJobs();
    expect(getCloudGenJobById('job-1')?.status).toBe('running');
  });

  it('超过一天的记录不论状态都清掉，免得一直挡着这个功能', () => {
    putCloudGenJob(record({ submittedAt: Date.now() - 25 * 60 * 60_000 }));
    expect(listCloudGenJobs()).toEqual([]);
  });
});

describe('停止已交云端的生成', () => {
  it('本机当场收尾，再撤远端；结果之后再到也不落地', async () => {
    putCloudGenJob(record());
    const cancelling = cancelCloudGenJob('job-1');
    // 不等远端：这时登记已经没了，底账已经记上。
    expect(getCloudGenJobById('job-1')).toBeNull();
    expect(isCloudGenJobDone('job-1')).toBe(true);
    await cancelling;
    expect(h.cancelTask).toHaveBeenCalledWith('tu', { allowWhenDisabled: true }); // 刚关掉总开关时停止，也要撤得掉
    expect(h.clearClientStateValue).toHaveBeenCalledWith('amsg:cloud-gen', 'gen:job-1', { allowWhenDisabled: true });
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ id: 'cloud-job-1', superseded: true }));

    h.lander.acceptsOrphanResults = true;
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.lander.land).not.toHaveBeenCalled();
  });

  it('正在读附件时按了停止 → 读回来也不落地', async () => {
    putCloudGenJob(record());
    h.readAttachment.mockImplementation(async () => { await cancelCloudGenJob('job-1'); return OUTPUT; });
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.lander.land).not.toHaveBeenCalled();
  });

  it('停止见面的那一份：云端记下的那条回复也撤掉；别的功能不碰那个键', async () => {
    putCloudGenJob(record({ jobId: 'd', purpose: 'date' }));
    await cancelCloudGenJob('d');
    expect(h.clearClientStateValue).toHaveBeenCalledWith('amsg:cloud-gen', 'date-reply:c1', { allowWhenDisabled: true });
    h.clearClientStateValue.mockClear();
    putCloudGenJob(record({ jobId: 'p' }));
    await cancelCloudGenJob('p');
    expect(h.clearClientStateValue.mock.calls.map(([, key]) => key)).toEqual(['gen:p']);
  });

  it('远端撤不掉只留日志、不抛；已经结束的不动', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    h.cancelTask.mockRejectedValue(new Error('offline'));
    putCloudGenJob(record());
    await cancelCloudGenJob('job-1');
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ jobId: 'job-1' }), expect.any(Error));
    expect(h.clearClientStateValue).toHaveBeenCalled();
    warn.mockRestore();

    putCloudGenJob(record({ jobId: 'done', status: 'landed', settledAt: Date.now() }));
    await cancelCloudGenJob('done');
    expect(getCloudGenJobById('done')?.status).toBe('landed');
  });
});

describe('等待期间关掉主动消息 2.0', () => {
  it('在飞的按失败收尾并写明原因；云端任务和输入照撤，结果之后再到也不落地', async () => {
    putCloudGenJob(record());
    putCloudGenJob(record({ jobId: 'other', charId: 'c2', uuid: 'tu-2', purpose: 'memory-extract' }));
    putCloudGenJob(record({ jobId: 'landed', charId: 'c3', status: 'landed', settledAt: Date.now() }));
    putCloudGenJob(record({ jobId: 'date', charId: 'c4', uuid: 'tu-4', purpose: 'date' }));
    await endCloudGenJobsWithoutWorker();
    const error = { code: 'amsg2-off', message: expect.stringContaining('主动消息 2.0 已停用') };
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error });
    expect(getCloudGenJobById('other')).toMatchObject({ status: 'failed', error });
    expect(getCloudGenJobById('landed')?.status).toBe('landed');
    expect(h.lander.onFailed.mock.calls.map(([r]: any[]) => r.jobId)).toEqual(['job-1', 'other', 'date']);
    // 总开关已经关了：这两步要能越过它，否则云端照样跑完。见面的另清云端记下的回复
    await vi.waitFor(() => expect(h.clearClientStateValue).toHaveBeenCalledTimes(4));
    expect(h.clearClientStateValue).toHaveBeenCalledWith('amsg:cloud-gen', 'date-reply:c4', { allowWhenDisabled: true });
    expect(h.cancelTask).toHaveBeenCalledWith('tu', expect.objectContaining({ allowWhenDisabled: true }));
    expect(h.clearClientStateValue).toHaveBeenCalledWith('amsg:cloud-gen', 'gen:job-1', { allowWhenDisabled: true });
    // 用户自己关的：调用记录写已顶替，埋点不记失败，与停止相同
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ id: 'cloud-job-1', superseded: true }));
    expect(h.trackEvent).not.toHaveBeenCalled();

    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.lander.land).not.toHaveBeenCalled();
  });

  it('结果正在落地的不动；落地函数写库前发现已经收掉的，不再写', async () => {
    putCloudGenJob(record());
    h.lander.land.mockImplementation(async () => { await endCloudGenJobsWithoutWorker(); return 'landed'; });
    await applyCloudGenResult(okResult());
    expect(getCloudGenJobById('job-1')?.status).toBe('landed');
    expect(h.cancelTask).not.toHaveBeenCalled();

    putCloudGenJob(record({ jobId: 'job-2', charId: 'c2' }));
    await endCloudGenJobsWithoutWorker();
    expect(claimCloudGenSave(getCloudGenJobById('job-2')!)).toBeNull();
    // 别的标签页先落完地的（job-1）不算收掉，落地函数自己认得出来
    expect(claimCloudGenSave(getCloudGenJobById('job-1')!)).not.toBeNull();
  });

  it('别的标签页正在写库的让它写完；写到一半被杀的，到点名时限照收', async () => {
    putCloudGenJob(record({ context: { saving: true } }));
    putCloudGenJob(record({ jobId: 'dead', charId: 'c2', context: { saving: true }, submittedAt: Date.now() - CLOUD_GEN_STALE_MS - 1000 }));
    await endCloudGenJobsWithoutWorker();
    expect(getCloudGenJobById('job-1')?.status).toBe('running');
    expect(getCloudGenJobById('dead')?.status).toBe('failed');
  });

  it('任务还在交的等它建好再收，否则撤回会落在建任务之前', async () => {
    putCloudGenJob(record());
    let created!: () => void;
    const submitting = whileSubmittingCloudGen('job-1', () => new Promise<void>((resolve) => { created = resolve; }));
    await vi.waitFor(() => expect(created).toBeDefined());
    await endCloudGenJobsWithoutWorker();
    expect(getCloudGenJobById('job-1')?.status).toBe('running');
    created();
    await submitting;
    await endCloudGenJobsWithoutWorker();
    expect(getCloudGenJobById('job-1')?.status).toBe('failed');
  });
});

describe('埋点：用时、期间离开过、失败与丢弃原因', () => {
  const tracked = () => h.trackEvent.mock.calls.filter(([name]) => name === '云端生成').map(([, data]) => data);

  it('结果带着 Worker 落账时刻 → 按它算用时', async () => {
    const submittedAt = Date.now();
    putCloudGenJob(record({ submittedAt }));
    await applyCloudGenResult(okResult(), { createdAt: submittedAt + 200_000 });
    expect(tracked()).toEqual([{ 功能: '人格模拟', 结果: '已落地', 云端用时: '3-5分钟', 期间离开过: '否' }]);
  });

  it('推送直达没带落账时刻：页面一直开着按现在算，离开过就报未知', async () => {
    putCloudGenJob(record());
    await applyCloudGenResult(okResult());
    putCloudGenJob(record({ jobId: 'job-2', charId: 'c2' }));
    markRunningCloudGenJobsLeft();
    await applyCloudGenResult(okResult('job-2'));
    expect(tracked()).toEqual([
      { 功能: '人格模拟', 结果: '已落地', 云端用时: '1分钟内', 期间离开过: '否' },
      { 功能: '人格模拟', 结果: '已落地', 云端用时: '未知', 期间离开过: '是' },
    ]);
  });

  it('早于这次页面加载交出的算离开过（页面被杀后重开）', () => {
    const before = record({ submittedAt: performance.timeOrigin - 1 });
    expect(cloudGenJobLeftPage(before)).toBe(true);
    expect(cloudGenJobLeftPage(record())).toBe(false);
  });

  it('进后台只给在飞的记上离开过', () => {
    putCloudGenJob(record());
    putCloudGenJob(record({ jobId: 'landed', charId: 'c2', status: 'landed', settledAt: Date.now() }));
    markRunningCloudGenJobsLeft();
    expect(getCloudGenJobById('job-1')?.leftPage).toBe(true);
    expect(getCloudGenJobById('landed')?.leftPage).toBeUndefined();
  });

  it('查不到登记直接丢掉的那份也报：已丢弃 / 查不到登记，不带离开过', async () => {
    await applyCloudGenResult(okResult('stranger'), { createdAt: Date.now() });
    expect(tracked()).toEqual([{ 功能: '人格模拟', 结果: '已丢弃', 云端用时: '未知', 原因: '查不到登记' }]);
  });

  it('落地函数说不要了 → 已丢弃 / 现场变了', async () => {
    putCloudGenJob(record());
    h.lander.land.mockResolvedValue('discarded');
    await applyCloudGenResult(okResult());
    expect(tracked()).toEqual([{ 功能: '人格模拟', 结果: '已丢弃', 云端用时: '1分钟内', 期间离开过: '否', 原因: '现场变了' }]);
  });

  it('云端报失败：码按白名单映射，毒药串只会报出「其他」', async () => {
    putCloudGenJob(record());
    const poison = 'sk-POISON https://x';
    await applyCloudGenResult({ ...okResult(), ok: false, attachment: undefined, error: { code: poison, message: poison } });
    putCloudGenJob(record({ jobId: 'job-2', charId: 'c2' }));
    await applyCloudGenResult({ ...okResult('job-2'), ok: false, attachment: undefined, error: { code: 'LLM_CALL_FAILED', message: '429' } });
    expect(tracked()).toEqual([
      { 功能: '人格模拟', 结果: '失败', 云端用时: '1分钟内', 期间离开过: '否', 原因: '其他' },
      { 功能: '人格模拟', 结果: '失败', 云端用时: '1分钟内', 期间离开过: '否', 原因: '模型报错' },
    ]);
    expect(JSON.stringify(h.trackEvent.mock.calls)).not.toMatch(/POISON|https|429|小明|c1/);
  });

  it('点名兜底标失败：用时未知，原因照码映射', async () => {
    putCloudGenJob(record({ uuid: 'u-gone', submittedAt: Date.now() - CLOUD_GEN_STALE_MS - 1000 }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    await sweepStaleCloudGenJobs();
    expect(tracked()).toEqual([{ 功能: '人格模拟', 结果: '失败', 云端用时: '未知', 期间离开过: '是', 原因: '任务丢失' }]);
  });
});
