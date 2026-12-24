// utils/cloudGen/results.test.ts
// 代跑结果落地的回归守卫：经 amsgResults 分发进来；附件拼回 OpenAI 形状交给落地函数；重放靠登记表
// 挡住；失败结果标 failed；登记表里查不到的丢弃；落地抛错不销账；点名兜底
// （先拉账本再下结论）；停止之后结果再到也不落地。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  ready: true,
  configBroken: false,
  workerUrl: 'https://w.test',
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
  },
}));

vi.mock('../activeMsgClient', () => ({
  ActiveMsgClient: {
    readAttachment: h.readAttachment, getRemoteTaskStatus: h.getRemoteTaskStatus,
    cancelTask: h.cancelTask, clearClientStateValue: h.clearClientStateValue,
  },
}));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => { if (h.configBroken) throw new Error('IDB 卡住'); return { workerUrl: h.workerUrl, enabled: h.ready }; } } }));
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
  CLOUD_GEN_STALE_MS, CLOUD_GEN_STALLED_MS, CLOUD_GEN_STUCK_MS, isBackgroundCloudGenStalled, markCloudGenJobFailed, subscribeCloudGenJobs, askCloudGenSlot, cancelCloudGenJob, claimCloudGenSave, cloudGenJobLeftPage, dismissCloudGenJob, endUnreachableCloudGenJobs, getCloudGenJobById,
  closeCloudGenJob, isCloudGenJobClosed, listCloudGenJobs, markRunningCloudGenJobsLeft, putCloudGenJob, updateCloudGenJob, sweepStaleCloudGenJobs, whileSubmittingCloudGen,
} from './registry';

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
  h.ready = true;
  h.configBroken = false;
  h.workerUrl = 'https://w.test';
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
    expect(info).toEqual({});
    expect(getCloudGenJobById('job-1')?.status).toBe('landed');
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ id: 'cloud-job-1', ok: true, promptTokens: 100 }));
  });

  it('同一份结果再来一次（补收、推送各送一遍）→ 直接销账，不再落地', async () => {
    putCloudGenJob(record());
    await applyCloudGenResult(okResult());
    expect(await applyCloudGenResult(okResult())).toBe(true);
    // 界面收走之后再来一遍也认得出
    dismissCloudGenJob('job-1');
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.lander.land).toHaveBeenCalledTimes(1);
  });

  it('落地函数说不要了 → 收走，同一份再到也不收', async () => {
    putCloudGenJob(record());
    h.lander.land.mockResolvedValue('discarded');
    await applyCloudGenResult(okResult());
    expect(getCloudGenJobById('job-1')).toBeNull();
    await applyCloudGenResult(okResult());
    expect(h.lander.land).toHaveBeenCalledTimes(1);
  });

  it('落地函数判结果不合格 → 按失败收尾：标 failed、交给 onFailed、调用记录记失败、销账', async () => {
    putCloudGenJob(record());
    const failed = { code: 'truncated', message: '剧本被截断了' };
    h.lander.land.mockResolvedValue({ failed });
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error: failed });
    expect(h.lander.onFailed).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'job-1' }), failed);
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ id: 'cloud-job-1', ok: false }));
    await applyCloudGenResult(okResult());
    expect(h.lander.land).toHaveBeenCalledTimes(1);
  });

  it('后台用途落地后由处理的一方收走，处理得快、先收走了的不会又变回落地', async () => {
    putCloudGenJob(record({ purpose: 'memory-extract' }));
    await applyCloudGenResult({ ...okResult(), purpose: 'memory-extract' });
    expect(getCloudGenJobById('job-1')?.status).toBe('landed');
    putCloudGenJob(record({ jobId: 'job-2', purpose: 'memory-extract' }));
    h.lander.land.mockImplementation(async () => { closeCloudGenJob('job-2'); return 'landed'; });
    await applyCloudGenResult({ ...okResult('job-2'), purpose: 'memory-extract' });
    expect(isCloudGenJobClosed('job-2')).toBe(true);
  });

  it('写库写到一半抛错 → 不销账，下次再来；等在原处的又可以停止', async () => {
    putCloudGenJob(record());
    h.lander.land.mockImplementation(async () => { claimCloudGenSave('job-1'); throw new Error('IDB 卡住'); });
    expect(await applyCloudGenResult(okResult())).toBe(false);
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'running' });
    expect(getCloudGenJobById('job-1')?.saving).toBeUndefined();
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
  it('销账丢弃，再来一遍不重复上报', async () => {
    expect(await applyCloudGenResult(okResult('stranger'))).toBe(true);
    expect(await applyCloudGenResult(okResult('stranger'))).toBe(true);
    expect(h.trackEvent).toHaveBeenCalledTimes(1);
    expect(h.readAttachment).not.toHaveBeenCalled();
    expect(h.lander.land).not.toHaveBeenCalled();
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

  describe('任务一直排不上', () => {
    const stuck = (overrides: Record<string, unknown> = {}) =>
      putCloudGenJob(record({ purpose: 'date', submittedAt: Date.now() - CLOUD_GEN_STUCK_MS, ...overrides }));
    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      h.getRemoteTaskStatus.mockResolvedValue({ state: 'pending' });
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it('先撤掉再按失败收尾：写明原因、清掉输入、进统计；可以重新发起，晚到的不收', async () => {
      stuck();
      await sweepStaleCloudGenJobs();
      expect(h.cancelTask).toHaveBeenCalledWith('tu');
      const error = { code: 'not-started', message: '云端任务未能开始运行。请重试。' };
      expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error });
      expect(h.lander.onFailed).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'job-1' }), error);
      await vi.waitFor(() => expect(h.clearClientStateValue).toHaveBeenCalledWith('amsg:cloud-gen', 'gen:job-1', { allowWhenDisabled: true }));
      expect(h.trackEvent).toHaveBeenCalledWith('云端生成', expect.objectContaining({ 结果: '失败', 原因: '一直没开跑' }));
      expect(await askCloudGenSlot({ purpose: 'date', charId: 'c1' })).toBeNull();
      await applyCloudGenResult(okResult());
      expect(h.lander.land).not.toHaveBeenCalled();
    });

    it('可能正在跑的不动：交出不够久，或是不久前才被领走', async () => {
      stuck({ submittedAt: Date.now() - CLOUD_GEN_STUCK_MS + 1000 });
      await sweepStaleCloudGenJobs();
      stuck({ jobId: 'job-2', charId: 'c2', submittedAt: Date.now() - 2 * CLOUD_GEN_STUCK_MS });
      h.getRemoteTaskStatus.mockResolvedValue({ state: 'pending', touchedAfterMs: 1.5 * CLOUD_GEN_STUCK_MS });
      await sweepStaleCloudGenJobs();
      expect(h.cancelTask).not.toHaveBeenCalled();
      expect(listCloudGenJobs().map((r) => r.status)).toEqual(['running', 'running']);
    });

    it('撤不掉、或撤的时候刚好跑完：不下结论，接着等', async () => {
      stuck();
      h.cancelTask.mockRejectedValueOnce(new Error('offline'));
      await sweepStaleCloudGenJobs();
      expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'running', unreachableSince: expect.any(Number) });
      h.cancelTask.mockResolvedValueOnce({ alreadyGone: true });
      expect(await askCloudGenSlot({ purpose: 'date', charId: 'c1' })).toMatchObject({ status: 'running' });
      expect(h.lander.onFailed).not.toHaveBeenCalled();
    });

    it('结果其实在账本上、只是任务行没清掉：先落地，不撤', async () => {
      stuck();
      h.drainOutboxAndFlush.mockImplementation(async () => { await applyCloudGenResult(okResult()); return [{ push: okResult() }]; });
      await sweepStaleCloudGenJobs();
      expect(getCloudGenJobById('job-1')?.status).toBe('landed');
      expect(h.cancelTask).not.toHaveBeenCalled();
    });
  });

  it('有结论的留一天；还可能有结果回来的留 7 天，关掉应用过个周末再打开照样收得下', async () => {
    const day = 24 * 60 * 60_000;
    putCloudGenJob(record({ jobId: 'landed', charId: 'c2', status: 'landed', submittedAt: Date.now() - 2 * day, settledAt: Date.now() - 1.1 * day }));
    putCloudGenJob(record({ jobId: 'old', charId: 'c3', submittedAt: Date.now() - 8 * day }));
    putCloudGenJob(record({ submittedAt: Date.now() - 3 * day }));
    expect(listCloudGenJobs().map((r) => r.jobId)).toEqual(['job-1']);
    await applyCloudGenResult(okResult());
    expect(h.lander.land).toHaveBeenCalledTimes(1);
    expect(await applyCloudGenResult(okResult('old'))).toBe(true);
    expect(h.lander.land).toHaveBeenCalledTimes(1);
  });
});

describe('判丢之后', () => {
  const lose = async (overrides: Record<string, unknown> = {}) => {
    putCloudGenJob(record({ submittedAt: Date.now() - CLOUD_GEN_STALE_MS - 1000, ...overrides }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    await sweepStaleCloudGenJobs();
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error: { code: 'lost' } });
  };

  it('结果晚到照样落地，失败标记随之撤掉；提示已经看过也一样', async () => {
    await lose();
    dismissCloudGenJob('job-1');
    expect(getCloudGenJobById('job-1')?.seen).toBe(true);
    h.trackEvent.mockClear();
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.lander.land).toHaveBeenCalledTimes(1);
    const after = getCloudGenJobById('job-1');
    expect(after?.status).toBe('landed');
    expect(after?.error).toBeUndefined();
    expect(after?.seen).toBeUndefined();
    expect(h.trackEvent).toHaveBeenCalledWith('云端生成', expect.objectContaining({ 结果: '已落地', 晚到: '是' }));
  });

  it('停止过、或这件事又交了新的一份：晚到的不收', async () => {
    await lose();
    await cancelCloudGenJob('job-1');
    await applyCloudGenResult(okResult());
    localStorage.clear();
    await lose();
    putCloudGenJob(record({ jobId: 'job-2' }));
    await applyCloudGenResult(okResult());
    expect(h.lander.land).not.toHaveBeenCalled();
    expect(getCloudGenJobById('job-2')?.status).toBe('running');
  });

  it('同功能交的是另一件事：晚到的照样落地', async () => {
    await lose({ subject: 'a' });
    putCloudGenJob(record({ jobId: 'job-2', subject: 'b' }));
    await applyCloudGenResult(okResult());
    expect(h.lander.land).toHaveBeenCalledTimes(1);
  });

  it('晚到的是云端报失败：换成真实原因，不再提示一遍，之后也不再等', async () => {
    await lose();
    h.lander.onFailed.mockClear();
    await applyCloudGenResult({ ...okResult(), ok: false, attachment: undefined, error: { code: 'LLM_CALL_FAILED', message: '429' } });
    expect(getCloudGenJobById('job-1')?.error?.code).toBe('LLM_CALL_FAILED');
    expect(h.lander.onFailed).not.toHaveBeenCalled();
    expect(await askCloudGenSlot({ purpose: 'persona-sim', charId: 'c1' })).toBeNull();
  });
});

describe('判丢 → 问不到、改回在跑', () => {
  const tracked = () => h.trackEvent.mock.calls.filter(([name]) => name === '云端生成' ).map(([, data]) => data).filter((data) => data.结果 !== '沿用上一份');
  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    putCloudGenJob(record({ submittedAt: Date.now() - CLOUD_GEN_STALE_MS - 1000 }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    await sweepStaleCloudGenJobs();
    h.getRemoteTaskStatus.mockRejectedValue(new Error('offline'));
    expect(await askCloudGenSlot({ purpose: 'persona-sim', charId: 'c1' })).toMatchObject({ status: 'running' });
    h.lander.onFailed.mockClear();
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('云端报失败：统计不再报一次；用户又等了一轮，要告诉他真实原因', async () => {
    const error = { code: 'LLM_CALL_FAILED', message: '429' };
    await applyCloudGenResult({ ...okResult(), ok: false, attachment: undefined, error });
    expect(tracked()).toMatchObject([{ 结果: '失败', 原因: '任务丢失' }]);
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error });
    expect(h.lander.onFailed).toHaveBeenCalledTimes(1);
  });

  it('落地了：带「晚到」', async () => {
    await applyCloudGenResult(okResult());
    expect(tracked()).toMatchObject([{ 结果: '失败' }, { 结果: '已落地', 晚到: '是' }]);
  });
});

describe('发起之前先问上一份', () => {
  const ask = () => askCloudGenSlot({ purpose: 'persona-sim', charId: 'c1' });

  it('没有没落地的上一份：一个请求都不发', async () => {
    expect(await ask()).toBeNull();
    putCloudGenJob(record({ status: 'landed', settledAt: Date.now() }));
    expect(await ask()).toBeNull();
    putCloudGenJob(record({ status: 'failed', settledAt: Date.now(), error: { code: 'LLM_CALL_FAILED', message: '429' } }));
    expect(await ask()).toBeNull();
    putCloudGenJob(record());
    await cancelCloudGenJob('job-1');
    expect(await ask()).toBeNull();
    expect(h.getRemoteTaskStatus).not.toHaveBeenCalled();
    expect(h.drainOutboxAndFlush).not.toHaveBeenCalled();
  });

  it('结果就在账本上：当场落地，答复是已落地。刚交出去的也问', async () => {
    putCloudGenJob(record());
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    h.drainOutboxAndFlush.mockImplementation(async () => { await applyCloudGenResult(okResult()); return [{ push: okResult() }]; });
    expect(await ask()).toMatchObject({ jobId: 'job-1', status: 'landed' });
    expect(h.trackEvent).toHaveBeenCalledWith('云端生成', { 功能: '人格模拟', 结果: '沿用上一份', 原因: '已经落地' });
  });

  it('还在跑：接着等，不撤销', async () => {
    putCloudGenJob(record({ submittedAt: Date.now() - CLOUD_GEN_STALE_MS - 1000 }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'pending' });
    expect(await ask()).toMatchObject({ status: 'running' });
    expect(h.cancelTask).not.toHaveBeenCalled();
    expect(h.trackEvent).toHaveBeenCalledWith('云端生成', { 功能: '人格模拟', 结果: '沿用上一份', 原因: '接着等' });
  });

  it('问不到、账本读不成：不当成没有。判过丢的改回在跑，用户可以停止，停止之后不再问', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    putCloudGenJob(record({ status: 'failed', settledAt: Date.now(), seen: true, error: { code: 'lost', message: '没收到' } }));
    h.getRemoteTaskStatus.mockRejectedValue(new Error('offline'));
    const waiting = await ask();
    expect(waiting).toMatchObject({ status: 'running' });
    expect(waiting?.error).toBeUndefined();
    expect(waiting?.seen).toBeUndefined();
    updateCloudGenJob('job-1', { status: 'failed', error: { code: 'lost', message: '没收到' } });
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    h.drainOutboxAndFlush.mockResolvedValue(null);
    expect(await ask()).toMatchObject({ status: 'running' });
    await cancelCloudGenJob('job-1');
    expect(await ask()).toBeNull();
  });

  it('后台整理刚问出没了的留着，失败间隔从登记里读；下次再问仍没有才收走', async () => {
    putCloudGenJob(record({ purpose: 'memory-extract' }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    const again = () => askCloudGenSlot({ purpose: 'memory-extract', charId: 'c1' });
    expect(await again()).toBeNull();
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', error: { code: 'lost' } });
    expect(await again()).toBeNull();
    expect(isCloudGenJobClosed('job-1')).toBe(true);
  });

  it('后台整理问到还在跑：让路，不报「接着等」；刚落地的照报', async () => {
    putCloudGenJob(record({ purpose: 'memory-extract' }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'pending' });
    const again = () => askCloudGenSlot({ purpose: 'memory-extract', charId: 'c1' });
    expect(await again()).toMatchObject({ status: 'running' });
    expect(h.trackEvent).not.toHaveBeenCalled();
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    h.drainOutboxAndFlush.mockImplementation(async () => { await applyCloudGenResult({ ...okResult(), purpose: 'memory-extract' }); return []; });
    expect(await again()).toMatchObject({ status: 'landed' });
    expect(h.trackEvent).toHaveBeenCalledWith('云端生成', { 功能: '记忆提取', 结果: '沿用上一份', 原因: '已经落地' });
  });

  it('失败了、或云端查不到了：可以重新发起，失败照常收尾一次', async () => {
    putCloudGenJob(record());
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'completed', lastError: { errorCode: 'LLM_CALL_FAILED', reason: '429' } });
    expect(await ask()).toBeNull();
    expect(getCloudGenJobById('job-1')?.error?.code).toBe('LLM_CALL_FAILED');
    putCloudGenJob(record({ jobId: 'job-2' }));
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    expect(await ask()).toBeNull();
    expect(isCloudGenJobClosed('job-2')).toBe(true); // 确定没了的随之收走，之后不再为它发请求
    expect(h.lander.onFailed).toHaveBeenCalledTimes(2);
  });

  it('2.0 已停用：不问，在飞的按停用收掉', async () => {
    putCloudGenJob(record());
    h.ready = false;
    expect(await ask()).toBeNull();
    expect(getCloudGenJobById('job-1')?.error?.code).toBe('amsg2-off');
    expect(h.getRemoteTaskStatus).not.toHaveBeenCalled();
  });

  it('读不到本机配置：不当成 2.0 已停用，在跑的不动', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    putCloudGenJob(record());
    h.configBroken = true;
    h.getRemoteTaskStatus.mockRejectedValue(new Error('IDB 卡住'));
    expect(await ask()).toMatchObject({ status: 'running' });
    expect(h.cancelTask).not.toHaveBeenCalled();
  });

  it('换了一台 Worker：旧任务查不到，在飞的当场收掉并说明原因，判丢的不再等', async () => {
    putCloudGenJob(record({ workerUrl: 'https://old.test' }));
    putCloudGenJob(record({ jobId: 'lost', subject: 'b', workerUrl: 'https://old.test', status: 'failed', settledAt: Date.now(), error: { code: 'lost', message: '没收到' } }));
    expect(await ask()).toBeNull();
    expect(getCloudGenJobById('job-1')?.error).toMatchObject({ code: 'worker-changed', message: expect.stringContaining('Worker 已更换') });
    expect(isCloudGenJobClosed('lost')).toBe(true);
    expect(h.getRemoteTaskStatus).not.toHaveBeenCalled();
  });

  it('判过丢的，问的这一会儿结果落了地：查询失败也不会把它改回在跑', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    putCloudGenJob(record({ status: 'failed', settledAt: Date.now(), error: { code: 'lost', message: '没收到' } }));
    h.getRemoteTaskStatus.mockImplementation(async () => { await applyCloudGenResult(okResult()); throw new Error('timeout'); });
    expect(await ask()).toMatchObject({ status: 'landed' });
    await applyCloudGenResult(okResult());
    expect(h.lander.land).toHaveBeenCalledTimes(1);
  });

  it('问的时候结果开始写库：收起停止键，这时停也停不掉，不会显示停止了内容却写进去', async () => {
    putCloudGenJob(record());
    const onSaving = vi.fn();
    h.lander.land.mockImplementation(async () => { claimCloudGenSave('job-1'); await cancelCloudGenJob('job-1'); return 'landed'; });
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    h.drainOutboxAndFlush.mockImplementation(async () => { await applyCloudGenResult(okResult()); return []; });
    expect(await askCloudGenSlot({ purpose: 'persona-sim', charId: 'c1' }, { onSaving })).toMatchObject({ status: 'landed' });
    expect(onSaving).toHaveBeenCalled();
    expect(h.cancelTask).not.toHaveBeenCalled();
  });

  it('判丢后问不到、又确定没了：后台整理的失败从第一次算起，不再收尾一遍', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const lostAt = Date.now() - 20 * 60_000;
    putCloudGenJob(record({ purpose: 'memory-extract', submittedAt: lostAt - CLOUD_GEN_STALE_MS, status: 'failed', settledAt: lostAt, error: { code: 'lost', message: '没收到' } }));
    h.getRemoteTaskStatus.mockRejectedValueOnce(new Error('offline'));
    await askCloudGenSlot({ purpose: 'memory-extract', charId: 'c1' });
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
    await sweepStaleCloudGenJobs();
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'failed', settledAt: lostAt });
    expect(h.lander.onFailed).not.toHaveBeenCalled();
  });

  it('问的半路按了停止：连上一份一起停，结果之后再到也不收', async () => {
    putCloudGenJob(record());
    let answer!: (value: unknown) => void;
    h.getRemoteTaskStatus.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const controller = new AbortController();
    const asking = askCloudGenSlot({ purpose: 'persona-sim', charId: 'c1' }, { signal: controller.signal });
    await vi.waitFor(() => expect(answer).toBeDefined());
    controller.abort();
    expect(isCloudGenJobClosed('job-1')).toBe(true);
    answer({ state: 'pending' });
    await expect(asking).rejects.toThrow();
    await applyCloudGenResult(okResult());
    expect(h.lander.land).not.toHaveBeenCalled();
  });
});

describe('后台整理一直问不到云端', () => {
  const start = Date.UTC(2026, 0, 1);
  const hour = 60 * 60_000;
  const at = (ms: number) => vi.spyOn(Date, 'now').mockReturnValue(start + ms);
  const offline = () => h.getRemoteTaskStatus.mockRejectedValue(new Error('offline'));
  const online = (state: string) => h.getRemoteTaskStatus.mockResolvedValue({ state });
  const ask = (purpose: 'memory-extract' | 'persona-sim' = 'memory-extract') => askCloudGenSlot({ purpose, charId: 'c1' });
  const since = () => getCloudGenJobById('job-1')?.unreachableSince;

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    at(0);
    putCloudGenJob(record({ purpose: 'memory-extract' }));
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it('从第一次问不到算起满三天才算停住；到点那次巡查会通知界面；只算这个角色的', async () => {
    offline();
    at(10 * hour); // 交出之后的十个小时没有问过，不算
    await ask();
    at(10 * hour + CLOUD_GEN_STALLED_MS - 1);
    await sweepStaleCloudGenJobs();
    expect(isBackgroundCloudGenStalled()).toBe(false);

    const seen: boolean[] = [];
    const off = subscribeCloudGenJobs(() => seen.push(isBackgroundCloudGenStalled('c1')));
    at(10 * hour + CLOUD_GEN_STALLED_MS);
    await sweepStaleCloudGenJobs();
    off();
    expect(seen).toContain(true);
    expect(isBackgroundCloudGenStalled()).toBe(true);
    expect(isBackgroundCloudGenStalled('c2')).toBe(false);
  });

  it('中间问到一次就清掉，之后重新算', async () => {
    offline();
    await ask();
    at(2 * 24 * hour);
    h.getRemoteTaskStatus.mockResolvedValue({ state: 'pending', touchedAfterMs: 2 * 24 * hour }); // 刚被重新领走
    await ask();
    expect(since()).toBeUndefined();
    offline();
    at(2.5 * 24 * hour);
    await ask();
    expect(since()).toBe(start + 2.5 * 24 * hour);
    at(4 * 24 * hour);
    expect(isBackgroundCloudGenStalled()).toBe(false);
  });

  it('状态问到了、账本没读成，也算没问到；账本读成了，结果没落成也算问到', async () => {
    online('gone');
    h.drainOutboxAndFlush.mockResolvedValue(null);
    await ask();
    expect(since()).toBe(start);
    h.drainOutboxAndFlush.mockResolvedValue([{ push: okResult() }]);
    await ask();
    expect(getCloudGenJobById('job-1')?.status).toBe('running');
    expect(since()).toBeUndefined();
  });

  it('判丢之后又问不到：从改回在跑那次算起；再判丢时清掉', async () => {
    markCloudGenJobFailed('job-1', { code: 'lost', message: '没收到' });
    offline();
    at(24 * hour);
    await ask();
    expect(getCloudGenJobById('job-1')).toMatchObject({ status: 'running', unreachableSince: start + 24 * hour });
    online('gone');
    await sweepStaleCloudGenJobs();
    expect(getCloudGenJobById('job-1')?.status).toBe('failed');
    expect(since()).toBeUndefined();
  });

  it('交出超过 7 天照样留着、接着让路，结果晚到也收；判丢的也留着', async () => {
    offline();
    await ask();
    at(30 * 24 * hour);
    expect(await ask()).toMatchObject({ jobId: 'job-1', status: 'running' });
    expect(isBackgroundCloudGenStalled()).toBe(true);
    await applyCloudGenResult({ ...okResult(), purpose: 'memory-extract' });
    expect(h.lander.land).toHaveBeenCalledTimes(1);
    expect(isBackgroundCloudGenStalled()).toBe(false);

    putCloudGenJob(record({ jobId: 'lost', charId: 'c2', purpose: 'memory-digest', submittedAt: start, status: 'failed', settledAt: start, error: { code: 'lost', message: '没收到' } }));
    expect(getCloudGenJobById('lost')?.status).toBe('failed');
  });

  it('关掉 2.0、换了 Worker：在等的收掉，不再算停住', async () => {
    offline();
    await ask();
    at(4 * 24 * hour);
    expect(isBackgroundCloudGenStalled()).toBe(true);
    h.ready = false;
    await endUnreachableCloudGenJobs();
    expect(isBackgroundCloudGenStalled()).toBe(false);

    h.ready = true;
    putCloudGenJob(record({ jobId: 'job-2', purpose: 'memory-plate', workerUrl: 'https://w.test', unreachableSince: start }));
    expect(isBackgroundCloudGenStalled()).toBe(true);
    h.workerUrl = 'https://other.test';
    await endUnreachableCloudGenJobs();
    expect(isBackgroundCloudGenStalled()).toBe(false);
  });

  it('其他用途问不到多久都不算', async () => {
    closeCloudGenJob('job-1');
    putCloudGenJob(record({ jobId: 'p' }));
    offline();
    await ask('persona-sim');
    at(4 * 24 * hour);
    await ask('persona-sim');
    expect(getCloudGenJobById('p')?.unreachableSince).toBe(start);
    expect(isBackgroundCloudGenStalled()).toBe(false);
  });
});

describe('停止已交云端的生成', () => {
  it('本机当场收尾，再撤远端；结果之后再到也不落地', async () => {
    putCloudGenJob(record());
    const cancelling = cancelCloudGenJob('job-1');
    // 不等远端：这时登记已经收走。
    expect(getCloudGenJobById('job-1')).toBeNull();
    expect(isCloudGenJobClosed('job-1')).toBe(true);
    await cancelling;
    expect(h.cancelTask).toHaveBeenCalledWith('tu', { allowWhenDisabled: true }); // 刚关掉总开关时停止，也要撤得掉
    expect(h.clearClientStateValue).toHaveBeenCalledWith('amsg:cloud-gen', 'gen:job-1', { allowWhenDisabled: true });
    expect(h.settleCloudApiCall).toHaveBeenCalledWith(expect.objectContaining({ id: 'cloud-job-1', superseded: true }));

    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.lander.land).not.toHaveBeenCalled();
  });

  it('正在读附件时按了停止 → 读回来也不落地', async () => {
    putCloudGenJob(record());
    h.readAttachment.mockImplementation(async () => { await cancelCloudGenJob('job-1'); return OUTPUT; });
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.lander.land).not.toHaveBeenCalled();
  });

  it('落地函数读库途中按了停止：和停止一样没有结局，不报「现场变了」', async () => {
    putCloudGenJob(record());
    h.lander.land.mockImplementation(async () => { await cancelCloudGenJob('job-1'); return claimCloudGenSave('job-1') ? 'landed' : 'discarded'; });
    expect(await applyCloudGenResult(okResult())).toBe(true);
    expect(h.trackEvent).not.toHaveBeenCalled();
  });

  it('上一次落地还卡着时停止：再送来的当场销账，不排在它后面', async () => {
    putCloudGenJob(record());
    let release!: (value: string) => void;
    h.readAttachment.mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    const hung = applyCloudGenResult(okResult());
    await vi.waitFor(() => expect(release).toBeDefined());
    await cancelCloudGenJob('job-1');
    expect(await applyCloudGenResult(okResult())).toBe(true);
    release(OUTPUT);
    await hung;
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
  beforeEach(() => { h.ready = false; });

  it('在飞的按失败收尾并写明原因；云端任务和输入照撤，结果之后再到也不落地', async () => {
    putCloudGenJob(record());
    putCloudGenJob(record({ jobId: 'other', charId: 'c2', uuid: 'tu-2', purpose: 'memory-extract' }));
    putCloudGenJob(record({ jobId: 'landed', charId: 'c3', status: 'landed', settledAt: Date.now() }));
    putCloudGenJob(record({ jobId: 'date', charId: 'c4', uuid: 'tu-4', purpose: 'date' }));
    await endUnreachableCloudGenJobs();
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
    h.lander.land.mockImplementation(async () => { await endUnreachableCloudGenJobs(); return 'landed'; });
    await applyCloudGenResult(okResult());
    expect(getCloudGenJobById('job-1')?.status).toBe('landed');
    expect(h.cancelTask).not.toHaveBeenCalled();

    putCloudGenJob(record({ jobId: 'job-2', charId: 'c2' }));
    await endUnreachableCloudGenJobs();
    expect(claimCloudGenSave('job-2')).toBe(false);
    // 上次写到一半、已经标成落地的（job-1）不算收掉，落地函数自己认得出来
    expect(claimCloudGenSave('job-1')).toBe(true);
  });

  it('写到一半页面被杀的照收', async () => {
    putCloudGenJob(record({ saving: Date.now() }));
    await endUnreachableCloudGenJobs();
    expect(getCloudGenJobById('job-1')?.status).toBe('failed');
  });

  it('任务还在交的等它建好再收，否则撤回会落在建任务之前', async () => {
    putCloudGenJob(record());
    let created!: () => void;
    const submitting = whileSubmittingCloudGen('job-1', () => new Promise<void>((resolve) => { created = resolve; }));
    await vi.waitFor(() => expect(created).toBeDefined());
    await endUnreachableCloudGenJobs();
    expect(getCloudGenJobById('job-1')?.status).toBe('running');
    created();
    await submitting;
    await endUnreachableCloudGenJobs();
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

  it('等满七天没有结论：到期时调用记录收成失败、报一次任务丢失；结果之后才到也不再报', async () => {
    putCloudGenJob(record({ submittedAt: Date.now() - 8 * 24 * 60 * 60_000 }));
    await applyCloudGenResult(okResult());
    expect(isCloudGenJobClosed('job-1')).toBe(true);
    expect(h.settleCloudApiCall.mock.calls).toEqual([[{ id: 'cloud-job-1', ok: false }]]);
    expect(tracked()).toEqual([{ 功能: '人格模拟', 结果: '失败', 云端用时: '未知', 期间离开过: '是', 原因: '任务丢失' }]);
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
