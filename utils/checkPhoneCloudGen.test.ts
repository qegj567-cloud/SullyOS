// @vitest-environment jsdom
// 查手机生成 App 数据接入云端代跑的回归守卫：请求与本机同一份；落地形态与本机相同、重复到达只写一次；
// 晚到时角色已删、App 已卸载、已经另外刷新过的丢弃；期间删掉的联系人不加回来；页面重开后接得回来、能停。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ submit: vi.fn(), useOS: vi.fn(), toast: vi.fn(), cancelTask: vi.fn(async () => ({})), clearValue: vi.fn(async () => {}) }));
vi.mock('../context/OSContext', () => ({ useOS: h.useOS }));
vi.mock('./cloudGen/submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: h.clearValue } }));
vi.mock('../apps/PersonaSim', () => ({ default: () => null, LifeLog: () => null, generatePersonaScript: vi.fn() }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async (_input: unknown, messages: unknown[]) => messages } }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));

import CheckPhone from '../apps/CheckPhone';
import { AppID, type CharacterProfile, type PhoneContact, type UserProfile } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import { lander, slimPhoneContacts, type CheckPhoneCloudContext } from './cloudGen/landers/checkPhone';
import { cancelCloudGenJob, getCloudGenJobById, putCloudGenJob, updateCloudGenJob } from './cloudGen/registry';
import type { CloudGenJobRecord, CloudGenResponse, CloudGenSubmitInput } from './cloudGen/types';
import { DB } from './db';
import { PHONE_GENERATION_COMMITTED } from './phoneGeneration';
import { syncLandedPhoneGeneration } from './phoneAppGeneration';
import { dismissGeneration } from './generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const contact = (id: string, name: string, extra: Partial<PhoneContact> = {}) =>
  ({ id, name, affinity: 0, status: 'friend', kind: 'npc', createdAt: 1, ...extra }) as PhoneContact;
const saveChar = (id: string, name: string, phoneState: object) => DB.saveCharacter({ id, name, phoneState: { records: [], ...phoneState } } as unknown as CharacterProfile);
const response = (value: unknown): CloudGenResponse => ({ choices: [{ message: { role: 'assistant', content: JSON.stringify(value) }, finish_reason: 'stop' }] });
const put = (context: Partial<CheckPhoneCloudContext>, jobId = 'job-1'): CloudGenJobRecord => {
  putCloudGenJob({
    jobId, purpose: 'check-phone', charId: 'a', charName: '小明', uuid: `uuid-${jobId}`, submittedAt: Date.now(), snapshotAt: Date.now(),
    acceptedAt: Date.now(), status: 'running', notify: true, context: { type: 'call', logPrefix: '通话记录', label: '正在生成通话记录', ...context },
  });
  return getCloudGenJobById(jobId)!;
};
const land = (record: CloudGenJobRecord, value: unknown) => lander.land(response(value), record, { jobId: record.jobId, purpose: 'check-phone', charId: 'a' });
const phone = async () => (await DB.getCharacter('a'))!.phoneState!;
const cards = async () => (await DB.getMessagesByCharId('a')).filter((m) => m.type === 'phone_card');
const CALLS = [{ title: '同事', value: '未接', detail: '忘了回' }, { title: '家里', value: '呼入', detail: '报平安' }];

beforeEach(async () => {
  localStorage.clear();
  vi.clearAllMocks();
  h.submit.mockReset();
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

  it('晚到且现场已变：角色删了、自定义 App 卸载了、这个 App 另外刷新过，都丢弃', async () => {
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
    expect(await lander.land({ choices: [{ message: { role: 'assistant', content: '' }, finish_reason: 'length' }] }, put({}), { jobId: 'job-1', purpose: 'check-phone', charId: 'a' }))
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
  const settle = () => act(async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0)); });

  it('先试着交云端，消息与参数和本机那次一致；没交上照旧在本机生成', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(response(CALLS)));
    h.submit.mockResolvedValue({ route: 'local', reason: 'worker-unsupported' });
    const page = await mount();
    await act(async () => page.button('刷新通话')!.click());
    await vi.waitFor(async () => { await settle(); expect((await phone()).records).toHaveLength(2); });
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]!.body));
    const input = h.submit.mock.calls[0][0] as CloudGenSubmitInput;
    expect(input).toMatchObject({ purpose: 'check-phone', messages: body.messages, params: { temperature: body.temperature }, context: { type: 'call', logPrefix: '通话记录' } });
    expect(Object.keys(body).sort()).toEqual(['messages', 'model', 'temperature']);
    await page.unmount();
    fetchSpy.mockRestore();
  });

  it('页面打开之后，别的标签页把同一个 App 交给了云端：这里再刷新时等那一份，不另外请求模型', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(response(CALLS)));
    const page = await mount();
    const record = put({});
    h.submit.mockResolvedValue({ route: 'busy', jobId: record.jobId });
    await act(async () => page.button('刷新通话')!.click());
    await vi.waitFor(async () => { await settle(); expect(h.submit).toHaveBeenCalled(); });
    await act(async () => { await land(record, CALLS); updateCloudGenJob('job-1', { status: 'landed', settledAt: Date.now() }); });
    await vi.waitFor(async () => { await settle(); expect(h.toast).toHaveBeenCalledWith('已刷新 2 条数据', 'success'); });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect((await phone()).records).toHaveLength(2);
    await page.unmount();
    fetchSpy.mockRestore();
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
