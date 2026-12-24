// @vitest-environment jsdom
// 原处生成交云端后的收尾守卫：落地返回上下文、失败写明原因、记录消失要说明、停止取消任务；
// 上一份好了直接用、在跑就接着等；停止之后马上能再发起；开始写库后不能再停；判丢后晚到的撤掉失败提示；页面重开后接得回来。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

const h = vi.hoisted(() => ({ submit: vi.fn(), cancelTask: vi.fn(), clearValue: vi.fn(async () => {}), track: vi.fn() }));
vi.mock('./submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('../activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: h.clearValue } }));
vi.mock('./analytics', () => ({ trackCloudGenOutcome: h.track }));

import { useCloudGenResume } from '../../hooks/useCloudGenResume';
import { describeGenerationError, dismissGeneration, GenerationTurn, getGenerationState, runGeneration } from '../generationRuns';
import { createOutputLimitError } from '../outputLimit';
import { claimCloudGenSave, closeCloudGenJob, CLOUD_GEN_LOST, getCloudGenJobById, isCloudGenJobClosed, markCloudGenJobFailed, putCloudGenJob, updateCloudGenJob } from './registry';
import { runCloudGeneration } from './run';
import type { CloudGenSubmitInput } from './types';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const input = { purpose: 'check-phone', char: { id: 'c', name: '小明' } } as CloudGenSubmitInput;
const put = (jobId: string) => putCloudGenJob({
  jobId, purpose: 'check-phone', charId: 'c', charName: '小明', uuid: `uuid-${jobId}`, submittedAt: Date.now(), snapshotAt: Date.now(),
  status: 'running', notify: true, context: { type: 'call' },
});
const accept = (jobId: string) => h.submit.mockImplementationOnce(async () => { put(jobId); return { route: 'cloud', jobId }; });
const land = (jobId: string) => updateCloudGenJob(jobId, { status: 'landed', settledAt: Date.now(), error: undefined, seen: undefined, context: { type: 'call', message: '已刷新' } });
const flush = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  h.submit.mockReset();
  h.cancelTask.mockReset().mockResolvedValue({ alreadyGone: false });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  dismissGeneration('checkphone:c:call');
});

describe('等到结论', () => {
  it('落地：返回落地后的登记上下文，登记留给「进入」', async () => {
    accept('j1');
    const turn = runCloudGeneration(input, new GenerationTurn());
    await flush();
    land('j1');
    expect(await turn).toEqual({ route: 'cloud', context: { type: 'call', message: '已刷新' } });
    expect(getCloudGenJobById('j1')?.status).toBe('landed');
  });

  it('失败：原因给原处显示，标成看过；输出上限与本机同一句', async () => {
    for (const [message, local] of [
      ['模型返回的内容格式有误。请重试。', new Error('模型返回的内容格式有误。请重试。')],
      [createOutputLimitError().message, createOutputLimitError()],
    ] as const) {
      accept('j1');
      const turn = runCloudGeneration(input, new GenerationTurn());
      turn.catch(() => {});
      await flush();
      markCloudGenJobFailed('j1', { code: 'invalid-output', message });
      expect(describeGenerationError(await turn.catch((e) => e))).toEqual(describeGenerationError(local));
      expect(getCloudGenJobById('j1')?.seen).toBe(true);
    }
  });

  it('记录不见了（现场已变、被撤掉）：说明原因，不会一直等', async () => {
    accept('j1');
    const turn = runCloudGeneration(input, new GenerationTurn());
    turn.catch(() => {});
    await flush();
    closeCloudGenJob('j1');
    await expect(turn).rejects.toThrow('本次结果未采用');
  });

  it('没交上、交的时候出错：在本机生成，这一轮仍可停止', async () => {
    const gen = new GenerationTurn();
    h.submit.mockResolvedValueOnce({ route: 'local', reason: 'worker-unsupported' });
    expect(await runCloudGeneration(input, gen)).toEqual({ route: 'local' });
    h.submit.mockRejectedValueOnce(new Error('boom'));
    expect(await runCloudGeneration(input, gen)).toEqual({ route: 'local' });
    expect(gen.abort()).toBe(true);
  });

  it.each(['landed', 'busy'])('提交口说用上一份（%s）：等的就是它，不在本机再生成', async (route) => {
    put('theirs');
    if (route === 'landed') land('theirs');
    h.submit.mockResolvedValue({ route, jobId: 'theirs' });
    const turn = runCloudGeneration(input, new GenerationTurn());
    await flush();
    if (route === 'busy') land('theirs');
    expect(await turn).toEqual({ route: 'cloud', context: { type: 'call', message: '已刷新' } });
    expect(h.cancelTask).not.toHaveBeenCalled();
  });

  it('判丢之后结果晚到：原处的失败提示撤掉', async () => {
    const key = 'checkphone:c:call';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    accept('j1');
    const turn = runGeneration(key, '正在生成', (gen) => runCloudGeneration(input, gen));
    await flush();
    markCloudGenJobFailed('j1', CLOUD_GEN_LOST);
    await turn;
    expect(getGenerationState(key).status).toBe('failed');
    land('j1');
    expect(getGenerationState(key).status).toBe('idle');
  });
});

describe('停止', () => {
  it('等待中停止：立刻中断，取消任务，结果再到也不落地', async () => {
    accept('j1');
    let revoked!: () => void;
    h.cancelTask.mockImplementationOnce(() => new Promise((resolve) => { revoked = () => resolve({}); })); // 撤回卡住也不拖住界面
    const gen = new GenerationTurn();
    const turn = runCloudGeneration(input, gen);
    turn.catch(() => {});
    await flush();
    expect(gen.abort()).toBe(true);
    await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    expect(isCloudGenJobClosed('j1')).toBe(true);
    expect(claimCloudGenSave('j1')).toBe(false);
    await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalled());
    expect(h.cancelTask).toHaveBeenCalledWith('uuid-j1', { allowWhenDisabled: true });
    revoked();
  });

  it('停止之后马上能再发起，不等上一份撤完', async () => {
    accept('j1');
    h.cancelTask.mockImplementation(() => new Promise(() => {}));
    const gen = new GenerationTurn();
    runCloudGeneration(input, gen).catch(() => {});
    await flush();
    gen.abort();
    h.submit.mockResolvedValueOnce({ route: 'local', reason: 'feature-off' });
    expect(await runCloudGeneration(input, new GenerationTurn())).toEqual({ route: 'local' });
  });

  it('落地函数开始写库之后不能再停', async () => {
    accept('j1');
    const gen = new GenerationTurn();
    const turn = runCloudGeneration(input, gen);
    await flush();
    expect(claimCloudGenSave('j1')).toBe(true);
    expect(gen.abort()).toBe(false);
    land('j1');
    expect(await turn).toMatchObject({ route: 'cloud' });
  });
});

describe('页面重开后', () => {
  const key = 'checkphone:c:call';
  const mount = async (onDone = vi.fn()) => {
    const Page = () => { useCloudGenResume(['check-phone'], () => ({ key, label: '正在生成通话记录', onDone })); return null; };
    const root = createRoot(document.createElement('div'));
    await act(async () => { root.render(React.createElement(Page)); });
    return { onDone, unmount: () => act(async () => root.unmount()) };
  };

  it('还在跑的接回原处，落地后交还结果并标成看过；记录留着给别的标签页', async () => {
    put('j1');
    const page = await mount();
    expect(getGenerationState(key)).toMatchObject({ status: 'running', label: '正在生成通话记录', canStop: true });
    await act(async () => { land('j1'); await flush(); });
    expect(getGenerationState(key).status).toBe('idle');
    expect(page.onDone).toHaveBeenCalledWith({ type: 'call', message: '已刷新' });
    expect(getCloudGenJobById('j1')).toMatchObject({ status: 'landed', seen: true });
    await page.unmount();
  });

  it('关着期间失败的，打开就写明原因；已经落地的只收走', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    put('j1');
    markCloudGenJobFailed('j1', { code: 'invalid-output', message: '模型未返回内容。请重试。' });
    const page = await mount();
    await act(flush);
    expect(getGenerationState(key)).toMatchObject({ status: 'failed', failure: { title: '模型未返回内容' } });
    await page.unmount();
    dismissGeneration(key);
    await (await mount()).unmount();
    expect(getGenerationState(key).status).toBe('idle'); // 看过的失败不再提
    put('j2'); land('j2');
    await (await mount()).unmount();
    expect(getGenerationState(key).status).toBe('idle');
    expect(getCloudGenJobById('j2')?.seen).toBe(true);
  });
});
