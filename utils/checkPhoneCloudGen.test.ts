// @vitest-environment jsdom
// 查手机生成 App 数据接入云端代跑的回归守卫：请求与本机同一份；落地形态与本机相同、重复到达只写一次；
// 晚到时角色已删、App 已卸载、已经另外刷新过的丢弃；期间删掉的联系人不加回来；页面重开后接得回来、能停。
// 再刷新时先问上一份：好了就用、在跑就等、确定没有才再发起；判丢后晚到的照样落地，失败提示随之撤掉。
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ submit: vi.fn(), useOS: vi.fn(), toast: vi.fn(), cancelTask: vi.fn(async () => ({})), clearValue: vi.fn(async () => {}),
  status: vi.fn(), readAttachment: vi.fn(), drain: vi.fn(), recall: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: h.useOS }));
vi.mock('./cloudGen/submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: h.clearValue, getRemoteTaskStatus: h.status, readAttachment: h.readAttachment } }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://worker.invalid', enabled: true }) } }));
vi.mock('./activeMsgRuntime', () => ({ drainOutboxAndFlush: h.drain }));
vi.mock('./amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));
vi.mock('../apps/PersonaSim', () => ({ default: () => null, LifeLog: () => null, generatePersonaScript: vi.fn() }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_input: unknown, messages: unknown[]) => messages } }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: h.recall }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));

import CheckPhone from '../apps/CheckPhone';
import { AppID, type CharacterProfile, type PhoneContact, type UserProfile } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import { checkPhoneSubject, lander, slimPhoneContacts, type CheckPhoneCloudContext } from './cloudGen/landers/checkPhone';
import { cancelCloudGenJob, CLOUD_GEN_STALE_MS, getCloudGenJobById, putCloudGenJob, sweepStaleCloudGenJobs, updateCloudGenJob } from './cloudGen/registry';
import { applyCloudGenResult } from './cloudGen/results';
import type { CloudGenJobRecord, CloudGenResponse, CloudGenSubmitInput } from './cloudGen/types';
import { DB } from './db';
import { PHONE_GENERATION_COMMITTED } from './phoneGeneration';
import { syncLandedPhoneGeneration } from './phoneAppGeneration';
import { dismissGeneration, getGenerationState } from './generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const contact = (id: string, name: string, extra: Partial<PhoneContact> = {}) =>
  ({ id, name, affinity: 0, status: 'friend', kind: 'npc', createdAt: 1, ...extra }) as PhoneContact;
const saveChar = (id: string, name: string, phoneState: object) => DB.saveCharacter({ id, name, phoneState: { records: [], ...phoneState } } as unknown as CharacterProfile);
const response = (value: unknown): CloudGenResponse => ({ choices: [{ message: { role: 'assistant', content: JSON.stringify(value) }, finish_reason: 'stop' }] });
const put = (context: Partial<CheckPhoneCloudContext>, jobId = 'job-1'): CloudGenJobRecord => {
  putCloudGenJob({
    jobId, purpose: 'check-phone', charId: 'a', charName: '小明', uuid: `uuid-${jobId}`, submittedAt: Date.now(), snapshotAt: Date.now(),
    acceptedAt: Date.now(), status: 'running', notify: true, subject: context.type ?? 'call', context: { type: 'call', logPrefix: '通话记录', label: '正在生成通话记录', ...context },
  });
  return getCloudGenJobById(jobId)!;
};
const land = (record: CloudGenJobRecord, value: unknown) => lander.land(response(value), record, {});
const phone = async () => (await DB.getCharacter('a'))!.phoneState!;
const cards = async () => (await DB.getMessagesByCharId('a')).filter((m) => m.type === 'phone_card');
const CALLS = [{ title: '同事', value: '未接', detail: '忘了回' }, { title: '家里', value: '呼入', detail: '报平安' }];

beforeEach(async () => {
  localStorage.clear();
  vi.clearAllMocks();
  h.submit.mockReset(); h.status.mockReset().mockResolvedValue({ state: 'pending' }); h.readAttachment.mockReset(); h.drain.mockReset().mockResolvedValue([]);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  dismissGeneration('checkphone:a:call');
  await DB.importFullData({ characters: [], messages: [] } as any);
  await saveChar('a', '小明', { customApps: [{ id: 'app-1', name: '日记本' }] });
  await saveChar('b', '小红', {});
  await DB.saveUserProfile({ name: '用户' } as UserProfile);
});

describe('落地', () => {
  it('记录和私聊卡片一起写入；同一份再到不多写', async () => {
    const record = put({});
    expect(await land(record, CALLS)).toBe('landed');
    expect((getCloudGenJobById('job-1')!.context as CheckPhoneCloudContext).message).toBe('已刷新 2 条数据');
    expect(await land(record, CALLS)).toBe('landed');
    expect((await phone()).records.map((r) => [r.type, r.title, r.value, r.detail])).toEqual([['call', '同事', '未接', '忘了回'], ['call', '家里', '呼入', '报平安']]);
    expect((await cards()).map((m) => m.metadata.phoneCard.app)).toEqual(['通话记录', '通话记录']);
  });

  it('另一个标签页写的库：这一页从库里把新内容并回内存', async () => {
    await land(put({}), CALLS);
    const got: any[] = [];
    const on = (event: Event) => got.push((event as CustomEvent).detail);
    window.addEventListener(PHONE_GENERATION_COMMITTED, on);
    await syncLandedPhoneGeneration('a', 'call');
    window.removeEventListener(PHONE_GENERATION_COMMITTED, on);
    expect(got).toMatchObject([{ charId: 'a', generation: { records: [{ title: '同事' }, { title: '家里' }] } }]);
  });

  it('晚到且现场已变：角色删了、虚构应用卸载了、这个 App 另外刷新过，都丢弃', async () => {
    const custom = put({ type: 'app-1', logPrefix: '日记本' });
    await saveChar('a', '小明', { customApps: [] });
    expect(await land(custom, CALLS)).toBe('discarded');
    const call = put({});
    await saveChar('a', '小明', { records: [{ id: 'fresh', type: 'call', title: '新的', detail: '', timestamp: call.snapshotAt + 1 }] });
    expect(await land(call, CALLS)).toBe('discarded');
    expect((await phone()).records.map((r) => r.id)).toEqual(['fresh']);
    // 别的 App 刷新过不影响这一份
    const order = put({ type: 'order', logPrefix: '购物APP' });
    expect(await land(order, CALLS)).toBe('landed');
    await DB.deleteCharacter('a');
    expect(await land(put({}), CALLS)).toBe('discarded');
  });

  it('扫描通讯录：期间删掉的联系人不加回来，改过的不盖掉，新认识的加进来', async () => {
    const before = [contact('ct-1', '同事', { affinity: 10, avatar: 'data:x' }), contact('ct-2', '房东', { affinity: 5 })];
    const record = put({ type: 'contacts', logPrefix: '通讯录', contacts: slimPhoneContacts(before) });
    expect(JSON.stringify(record.context)).not.toContain('data:x');
    await saveChar('a', '小明', { contacts: [{ ...before[1], affinity: 60, note: '手写备注' }] });
    expect(await land(record, [
      { title: '同事', affinity: 1, detail: 'x' }, { title: '房东', affinity: 1, detail: 'y' }, { title: '小红', kind: 'real', linkedName: '小红', affinity: 30, detail: '新认识' }, { title: '用户', detail: 'z' },
    ])).toBe('landed');
    expect((await phone()).contacts!.map((c) => [c.name, c.affinity, c.note, c.linkedCharId])).toEqual([['房东', 60, '手写备注', undefined], ['小红', 30, '新认识', 'b']]);
  });

  it('格式不对、输出上限写光：按失败收尾，不写入；停止后到的结果不写入', async () => {
    expect(await land(put({}), { not: 'array' })).toMatchObject({ failed: { message: '模型返回的内容格式有误。请重试。' } });
    expect(await lander.land({ choices: [{ message: { role: 'assistant', content: '' }, finish_reason: 'length' }] }, put({}), {}))
      .toMatchObject({ failed: { message: expect.stringContaining('输出上限') } });
    const record = put({});
    await cancelCloudGenJob('job-1');
    expect(await land(record, CALLS)).toBe('discarded');
    expect((await phone()).records).toEqual([]);
  });
});

describe('查手机页面', () => {
  const mount = async () => {
    const characters = await DB.getAllCharacters();
    h.useOS.mockReturnValue({
      characters, activeCharacterId: 'a', characterGroups: [], apiPresets: [], updateCharacter: vi.fn(), closeApp: vi.fn(), addToast: h.toast,
      apiConfig: { apiKey: 'test', baseUrl: 'https://example.test/v1', model: 'test' }, userProfile: { name: '用户' },
    });
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    await act(async () => {
      appShortcutLaunch.request({ appId: AppID.CheckPhone, entryId: 'call', characterId: 'a' });
      root.render(React.createElement(CheckPhone));
    });
    const button = (label: string) => [...host.querySelectorAll('button')].find((node) => node.textContent?.includes(label));
    return { host, button, unmount: () => act(async () => { root.unmount(); host.remove(); }) };
  };
  const settle = () => act(() => settleTurns());

  it('先试着交云端，消息与参数和本机那次一致；没交上照旧在本机生成', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(response(CALLS)));
    h.submit.mockResolvedValue({ route: 'local', reason: 'worker-unsupported' });
    const page = await mount();
    await act(async () => page.button('刷新通话')!.click());
    await vi.waitFor(async () => { await settle(); expect((await phone()).records).toHaveLength(2); });
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]!.body));
    const input = h.submit.mock.calls[0][0] as CloudGenSubmitInput;
    expect(input).toMatchObject({ purpose: 'check-phone', messages: body.messages, params: { temperature: body.temperature }, context: { type: 'call', logPrefix: '通话记录' }, notifyCopy: { target: 'app:check-phone:a:call' } });
    expect(Object.keys(body).sort()).toEqual(['messages', 'model', 'temperature']);
    await page.unmount();
    fetchSpy.mockRestore();
  });

  it('从完成通知或顶部小条进来，停在刷新的那个应用；虚构应用已卸载时停在手机桌面', async () => {
    const page = await mount();
    const openApp = vi.fn();
    const enter = async (type: string) => {
      await act(async () => { lander.open!(put({ type }), openApp); });
      await settle();
    };
    await enter('order');
    expect(page.button('刷新订单')).toBeDefined();
    await enter('app-1');
    expect(page.button('刷新数据')).toBeDefined();
    await enter('gone');
    expect(page.button('刷新')).toBeUndefined();
    expect(page.host.textContent).toContain('日记本');
    expect(openApp).toHaveBeenCalledWith(AppID.CheckPhone);
    await page.unmount();
  });

  it('页面打开之后，别的标签页把同一个 App 交给了云端：这里再刷新时等那一份，不另外请求模型', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(response(CALLS)));
    const page = await mount();
    const record = put({});
    await act(async () => page.button('刷新通话')!.click());
    await vi.waitFor(async () => { await settle(); expect(h.status).toHaveBeenCalledWith('uuid-job-1'); });
    await act(async () => { await land(record, CALLS); updateCloudGenJob('job-1', { status: 'landed', settledAt: Date.now() }); });
    await vi.waitFor(async () => { await settle(); expect(h.toast).toHaveBeenCalledWith('已刷新 2 条数据', 'success'); });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(h.submit).not.toHaveBeenCalled();
    expect(h.cancelTask).not.toHaveBeenCalled();
    expect(h.recall).not.toHaveBeenCalled();
    expect((await phone()).records).toHaveLength(2);
    await page.unmount();
    fetchSpy.mockRestore();
  });

  /** 结果真的送到：走与线上相同的收件路。 */
  const arrive = (value: unknown, jobId = 'job-1') => {
    h.readAttachment.mockResolvedValue(JSON.stringify({ v: 1, content: JSON.stringify(value), reasoning: '', finishReason: 'stop' }));
    return applyCloudGenResult({ resultKind: 'cloud-gen', v: 1, jobId, purpose: 'check-phone', charId: 'a', ok: true,
      attachment: { version: 1, namespace: 'amsg:attachments', key: 'k', taskUuid: 'tu', occurrenceMs: 1, expiresAt: 2 } });
  };
  /** 点刷新、交上去，然后云端查不到、账本上也没有：判丢。 */
  const refreshAndLose = async (page: Awaited<ReturnType<typeof mount>>) => {
    h.submit.mockImplementationOnce(async () => { put({}); return { route: 'cloud', jobId: 'job-1' }; });
    await act(async () => page.button('刷新通话')!.click());
    await vi.waitFor(async () => { await settle(); expect(getCloudGenJobById('job-1')).not.toBeNull(); });
    h.status.mockResolvedValue({ state: 'gone' });
    await act(async () => { await sweepStaleCloudGenJobs(Date.now() + CLOUD_GEN_STALE_MS + 1); });
    await vi.waitFor(async () => { await settle(); expect(page.host.textContent).toContain('未收到结果'); });
  };

  it('判丢之后晚到：照样写入，失败提示撤掉，内存跟着更新；页面关着时提示也一样撤掉', async () => {
    let page = await mount();
    await refreshAndLose(page);
    const committed = vi.fn();
    window.addEventListener(PHONE_GENERATION_COMMITTED, committed);
    await act(async () => { expect(await arrive(CALLS)).toBe(true); });
    await vi.waitFor(async () => { await settle(); expect(h.toast).toHaveBeenCalledWith('已刷新 2 条数据', 'success'); });
    expect(committed).toHaveBeenCalledTimes(2); // 写库那次，加上页面把库里的并回内存那次
    expect(page.host.textContent).not.toContain('未收到结果');
    expect((await phone()).records).toHaveLength(2);
    await page.unmount();

    await saveChar('a', '小明', {});
    page = await mount();
    await refreshAndLose(page);
    await page.unmount();
    committed.mockClear();
    expect(await arrive(CALLS)).toBe(true);
    window.removeEventListener(PHONE_GENERATION_COMMITTED, committed);
    expect(committed).toHaveBeenCalledTimes(1);
    expect(getGenerationState('checkphone:a:call').status).toBe('idle');
    expect((await phone()).records).toHaveLength(2);
  });

  it('判丢之后重试：上一份好了直接用，不再交；确定没有了才重新发起，旧的再到不写入', async () => {
    let page = await mount();
    await refreshAndLose(page);
    h.drain.mockImplementationOnce(async () => { await arrive(CALLS); return [{ push: { jobId: 'job-1' } }]; });
    await act(async () => page.button('重试')!.click());
    await vi.waitFor(async () => { await settle(); expect(h.toast).toHaveBeenCalledWith('已刷新 2 条数据', 'success'); });
    expect(h.submit).toHaveBeenCalledTimes(1);
    expect((await phone()).records).toHaveLength(2);
    await page.unmount();

    await saveChar('a', '小明', {});
    page = await mount();
    await refreshAndLose(page);
    h.submit.mockImplementationOnce(async () => { put({}, 'job-2'); return { route: 'cloud', jobId: 'job-2' }; });
    await act(async () => page.button('重试')!.click());
    await vi.waitFor(async () => { await settle(); expect(getCloudGenJobById('job-2')).not.toBeNull(); });
    expect(await arrive(CALLS)).toBe(true);
    expect((await phone()).records).toHaveLength(0);
    await act(async () => { await arrive([CALLS[0]], 'job-2'); });
    await vi.waitFor(async () => { await settle(); expect(h.toast).toHaveBeenCalledWith('已刷新 1 条数据', 'success'); });
    await page.unmount();
  });

  it('虚构应用改过说明或版式后再刷新：按旧说明生成的那份停掉，按新说明重新发起；没改过的照样先用上一份', async () => {
    const app = { id: 'app-1', name: '日记本', icon: '', color: '', prompt: '写日记' };
    const refresh = async (current: typeof app & { layout?: 'feed' }) => {
      await saveChar('a', '小明', { customApps: [current] });
      const page = await mount();
      await act(async () => { lander.open!(put({ type: 'app-1' }, 'opener'), vi.fn()); });
      await cancelCloudGenJob('opener');
      await settle();
      const old = { ...put({ type: 'app-1', logPrefix: '日记本' }, 'old'), subject: checkPhoneSubject('app-1', app) };
      putCloudGenJob({ ...old, status: 'failed', error: { code: 'lost', message: '' }, settledAt: Date.now() });
      h.status.mockResolvedValue({ state: 'gone' });
      h.drain.mockImplementation(async () => { await arrive(CALLS, 'old'); return [{ push: { jobId: 'old' } }]; });
      h.submit.mockReset().mockImplementation(async (input: CloudGenSubmitInput) => { putCloudGenJob({ ...old, jobId: 'new', status: 'running', subject: input.subject, submittedAt: Date.now() }); return { route: 'cloud', jobId: 'new' }; });
      await act(async () => page.button('刷新数据')!.click());
      return page;
    };
    let page = await refresh(app);
    await vi.waitFor(async () => { await settle(); expect((await phone()).records).toHaveLength(2); });
    expect(h.submit).not.toHaveBeenCalled();
    await page.unmount();

    for (const changed of [{ ...app, prompt: '写诗' }, { ...app, layout: 'feed' as const }]) {
      localStorage.clear(); dismissGeneration('checkphone:a:app-1');
      page = await refresh(changed);
      await vi.waitFor(async () => { await settle(); expect(h.submit).toHaveBeenCalledOnce(); });
      expect(getCloudGenJobById('old')).toBeNull();
      expect(await arrive(CALLS, 'old')).toBe(true);
      expect((await phone()).records).toHaveLength(0);
      // 新的那份落到同一个应用
      await act(async () => { await arrive([CALLS[0]], 'new'); });
      await vi.waitFor(async () => { await settle(); expect((await phone()).records.map((r) => r.type)).toEqual(['app-1']); });
      await page.unmount();
    }
  });

  it('页面重开：在跑的仍显示生成中，落地后提示；能停止', async () => {
    const record = put({});
    let page = await mount();
    expect(page.host.textContent).toContain('正在生成通话记录');
    expect(page.button('停止')).toBeDefined();
    await act(async () => { await land(record, CALLS); updateCloudGenJob('job-1', { status: 'landed', settledAt: Date.now() }); });
    await settle();
    expect(h.toast).toHaveBeenCalledWith('已刷新 2 条数据', 'success');
    expect(getCloudGenJobById('job-1')?.seen).toBe(true);
    await page.unmount();

    put({}, 'job-2');
    page = await mount();
    const now = Date.now(), clock = vi.spyOn(Date, 'now').mockReturnValue(now + 1000);
    await act(async () => page.button('停止')!.click());
    clock.mockRestore();
    await settle();
    expect(getCloudGenJobById('job-2')).toBeNull();
    expect(page.button('刷新通话')).toBeDefined();
    await page.unmount();
  });
});
