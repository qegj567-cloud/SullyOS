// utils/providerConsentCloudSync.test.ts
//
// 回归守卫（发送前同意 · 后台补传、撤回后的云端清理、有本地退路的两条代跑）。
// 用户没同意不是故障：不重试、不进「查看报错」，也不挡住其他服务商。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));
vi.mock('./activeMsgClient', () => ({
  ActiveMsgClient: {
    putLlmCredentials: vi.fn(),
    deleteLlmCredentials: vi.fn(),
    refreshApiCredentialsForPendingTasks: vi.fn(),
    scheduleBackgroundJob: vi.fn(),
    probeCloudGenSupportDetailed: vi.fn(async () => 'supported'),
  },
  isLlmCredentialsReady: vi.fn(async () => true),
  owesInstantChatReply: () => false,
  mayHaveCreatedBackgroundJob: () => false,
  resolveChatMessagesForUpload: async (messages: unknown[]) => messages,
}));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: vi.fn() } }));
vi.mock('./amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));

import { ActiveMsgClient } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { AMSG2_PENDING_CRED_SYNC_LS_KEY, resumePendingAmsgStateSync, syncAmsgLlmCredentials } from './amsgStateSync';
import { forgetAllCredIds } from './amsgLlmCredentials';
import { MAIN_API_STORAGE_KEY } from './apiSlots';
import { trySubmitCloudGeneration } from './cloudGen/submit';
import { DB } from './db';
import { submitPlateConsolidation } from './memoryPalace/roomPlateCloud';
import {
  answerProviderConsent, ensureProviderConsent, grantProviderConsent, pendingProviderConsentHost, revokeProviderConsent,
} from './providerConsent';

// 不调 resetProviderConsentForTest：它会清掉 amsgStateSync 在模块顶层登记的那个清理函数，
// 而「加载模块就已登记」正是要钉住的。各用例用不同的域名，互不影响。
let seq = 0;
const host = (name: string) => `${name}-${++seq}.example`;
const api = (h: string) => ({ baseUrl: `https://${h}/v1`, apiKey: `key-of-${h}`, model: 'm' }) as any;
const charOf = (id: string, dialogueApi?: unknown) => ({ id, name: id, dialogueApi, activeMsg2Config: { enabled: true, tasks: [] } }) as any;
const decline = (h: string) => { void ensureProviderConsent(`https://${h}`); answerProviderConsent(h, false); };
const putHosts = () => vi.mocked(ActiveMsgClient.putLlmCredentials).mock.calls.flatMap(([rows]) => rows.map(row => new URL(row.value.apiUrl).host));
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  forgetAllCredIds();
  vi.mocked(ActiveMsgStore.getGlobalConfig).mockReset().mockResolvedValue({ workerUrl: 'https://amsg.example.dev' } as any);
  vi.mocked(ActiveMsgClient.putLlmCredentials).mockReset().mockResolvedValue(1);
  vi.mocked(ActiveMsgClient.deleteLlmCredentials).mockReset().mockResolvedValue(1);
  vi.mocked(ActiveMsgClient.refreshApiCredentialsForPendingTasks).mockReset().mockResolvedValue({ status: 'ok', updated: 0, failed: 0 });
  vi.mocked(ActiveMsgClient.scheduleBackgroundJob).mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('后台补传', () => {
  it('跳过没同意的行，其余照传；不重试、不报错、不留欠账', async () => {
    const [ok, no] = [host('ok'), host('no')];
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-no', api(no)), charOf('c-ok')]);
    grantProviderConsent(ok);
    decline(no);
    await settle();
    vi.mocked(ActiveMsgClient.putLlmCredentials).mockClear();

    syncAmsgLlmCredentials(api(ok));
    await vi.advanceTimersByTimeAsync(600_000);

    expect(putHosts()).toEqual([ok]);
    expect(ActiveMsgClient.putLlmCredentials).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(AMSG2_PENDING_CRED_SYNC_LS_KEY)).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
    const warned = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(warned).toContain('跳过一行凭据（chat）');
    expect(warned).not.toContain('key-of-');
  });

  it('启动补传遇到没答复过的服务商：不弹确认卡，那几行不上传', async () => {
    const [ok, unasked] = [host('ok'), host('unasked')];
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-unasked', api(unasked)), charOf('c-ok')]);
    grantProviderConsent(ok);
    resumePendingAmsgStateSync({ characters: [], userProfile: {} as any, groups: [], apiConfig: api(ok) });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(pendingProviderConsentHost()).toBeNull();
    expect(putHosts()).toEqual([ok]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('筛完行之后才撤回（上传那一刻被拦）也不进重试', async () => {
    const ok = host('late');
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-late')]);
    grantProviderConsent(ok);
    vi.mocked(ActiveMsgClient.putLlmCredentials).mockRejectedValue(Object.assign(new Error('未同意'), { providerConsentDeclined: true }));
    syncAmsgLlmCredentials(api(ok));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(ActiveMsgClient.putLlmCredentials).toHaveBeenCalledTimes(1);
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe('不再同意时清云端', () => {
  it('已连接：先整套删除，再把仍然同意的补传回去', async () => {
    const [ok, no] = [host('ok'), host('no')];
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-no', api(no)), charOf('c-ok')]);
    grantProviderConsent(ok);
    localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(api(ok)));
    decline(no); // 确认卡上点不同意
    await settle();

    expect(ActiveMsgClient.deleteLlmCredentials).toHaveBeenCalledTimes(1);
    expect(ActiveMsgClient.deleteLlmCredentials).toHaveBeenCalledWith({ all: true }, { allowWhenDisabled: true });
    expect(putHosts()).toEqual([ok]);
    expect(vi.mocked(ActiveMsgClient.deleteLlmCredentials).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(ActiveMsgClient.putLlmCredentials).mock.invocationCallOrder[0]);
  });

  it('拒绝的那家从不上云（向量化、决策模型）→ 不删，不打断正在云端生成的回复', async () => {
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-ok')]);
    localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(api(host('main'))));
    decline(host('embedding'));
    await settle();
    expect(ActiveMsgClient.deleteLlmCredentials).not.toHaveBeenCalled();
    expect(ActiveMsgClient.putLlmCredentials).not.toHaveBeenCalled();
  });

  it.each([
    ['主对话', (h: string) => ({ main: api(h) })],
    ['角色独立 API', (h: string) => ({ main: api('main-x.example'), char: api(h) })],
    ['情绪副 API', (h: string) => ({ main: { ...api('main-x.example'), emotionApi: api(h) } })],
    ['记忆副 API', (h: string) => ({ main: api('main-x.example'), store: ['os_memory_palace_config', { lightLLM: api(h) }] })],
    ['查手机 API（代跑）', (h: string) => ({ main: api('main-x.example'), store: ['check_phone_api', api(h)] })],
  ] as [string, (h: string) => { main: unknown; char?: unknown; store?: [string, unknown] }][])('拒绝会上云的那家 → 照旧清理：%s', async (_name, setup) => {
    const h = host('cloud');
    const { main, char, store } = setup(h);
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-x', char)]);
    localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(main));
    if (store) localStorage.setItem(store[0], JSON.stringify(store[1]));
    decline(h);
    await settle();
    expect(ActiveMsgClient.deleteLlmCredentials).toHaveBeenCalledTimes(1);
  });

  it('没配置主动消息后端：一个请求都不发', async () => {
    vi.mocked(ActiveMsgStore.getGlobalConfig).mockResolvedValue({ workerUrl: '' } as any);
    localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(api(host('main'))));
    await revokeProviderConsent(host('gone'));
    await settle();
    expect(ActiveMsgClient.deleteLlmCredentials).not.toHaveBeenCalled();
    expect(ActiveMsgClient.putLlmCredentials).not.toHaveBeenCalled();
  });

  it('确知这台 Worker 没有凭据表：不发那个必然失败的删除', async () => {
    vi.mocked(ActiveMsgStore.getGlobalConfig).mockResolvedValue({
      workerUrl: 'https://old.example.dev', workerFeatures: { url: 'https://old.example.dev', features: ['client-state'] },
    } as any);
    await expect(revokeProviderConsent(host('old'))).resolves.toBeUndefined();
    expect(ActiveMsgClient.deleteLlmCredentials).not.toHaveBeenCalled();
  });

  it('删除失败：原错误传给调用方，不接着补传', async () => {
    const cause = new Error('worker unreachable');
    vi.mocked(ActiveMsgClient.deleteLlmCredentials).mockRejectedValue(cause);
    localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(api(host('main'))));
    await expect(revokeProviderConsent(host('fail'))).rejects.toBe(cause);
    await settle();
    expect(ActiveMsgClient.putLlmCredentials).not.toHaveBeenCalled();
  });
});

it('撤回后的补传不会马上又弹卡询问刚撤回的那家', async () => {
  const [ok, gone] = [host('ok'), host('gone')];
  vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-gone', api(gone)), charOf('c-ok')]);
  grantProviderConsent(ok);
  grantProviderConsent(gone);
  localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(api(ok)));
  await revokeProviderConsent(gone);
  await settle();
  expect(pendingProviderConsentHost()).toBeNull();
  expect(putHosts()).toEqual([ok]);
});

describe('同意之后补传', () => {
  it('把拒绝过的改为同意 → 这家的凭据补传上去', async () => {
    const h = host('regrant');
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-regrant')]);
    localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(api(h)));
    decline(h);
    await settle();
    expect(putHosts()).toEqual([]);
    grantProviderConsent(h);
    await settle();
    expect(putHosts()).toEqual([h]);
  });

  it('补传途中又点了同意：不重入，结束后只再补一趟，不循环', async () => {
    const [a, b] = [host('a'), host('b')];
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([charOf('c-a'), charOf('c-b', api(b))]);
    localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(api(a)));
    let running = 0;
    let maxRunning = 0;
    vi.mocked(ActiveMsgClient.putLlmCredentials).mockImplementation(async (rows) => {
      maxRunning = Math.max(maxRunning, ++running);
      await new Promise(resolve => setTimeout(resolve, 10));
      running -= 1;
      return rows.length;
    });
    grantProviderConsent(a);
    await settle();
    expect(running).toBe(1);
    // 第一趟还没传完，又答复了别处弹出的两张卡
    void ensureProviderConsent(`https://${b}`);
    answerProviderConsent(b, true);
    grantProviderConsent(a);
    await vi.advanceTimersByTimeAsync(600_000);

    // 原来那趟，加上途中几次同意合并成的一趟
    expect(ActiveMsgClient.putLlmCredentials).toHaveBeenCalledTimes(2);
    expect(maxRunning).toBe(1);
    expect(localStorage.getItem(AMSG2_PENDING_CRED_SYNC_LS_KEY)).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  it('没配置主动消息后端：一个请求都不发', async () => {
    vi.mocked(ActiveMsgStore.getGlobalConfig).mockResolvedValue({ workerUrl: '' } as any);
    const h = host('no-worker');
    localStorage.setItem(MAIN_API_STORAGE_KEY, JSON.stringify(api(h)));
    grantProviderConsent(h);
    await settle();
    expect(ActiveMsgClient.putLlmCredentials).not.toHaveBeenCalled();
    expect(ActiveMsgClient.refreshApiCredentialsForPendingTasks).not.toHaveBeenCalled();
    expect(localStorage.getItem(AMSG2_PENDING_CRED_SYNC_LS_KEY)).toBeNull();
  });
});

describe('有本地退路的走本地，任务输入不上传', () => {
  it('门牌整理', async () => {
    const no = host('plate');
    const submit = () => submitPlateConsolidation({
      charId: 'c1', charName: '小满', userName: '小明', identityContext: '', plates: [], materials: [], llmConfig: api(no), snapshotAt: 1,
    });
    const asking = submit();
    await settle();
    answerProviderConsent(no, false);
    expect(await asking).toBe('local');
    expect(ActiveMsgClient.scheduleBackgroundJob).not.toHaveBeenCalled();
    grantProviderConsent(no);
    vi.mocked(ActiveMsgClient.scheduleBackgroundJob).mockResolvedValueOnce({ uuid: 'u', dispatch: 'kicked' });
    expect(await submit()).toBe('cloud');
  });

  it('代跑', async () => {
    const no = host('gen');
    decline(no);
    expect(await trySubmitCloudGeneration({
      purpose: 'schedule', char: { id: 'c1', name: '小满' }, messages: [{ role: 'user', content: '生成日程' }],
      params: {}, api: api(no), context: {}, apiMeta: { appName: '日程', purpose: '生成' },
    } as any)).toMatchObject({ route: 'local' });
    expect(ActiveMsgClient.scheduleBackgroundJob).not.toHaveBeenCalled();
  });
});
