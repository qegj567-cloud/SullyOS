// utils/providerConsentCloud.test.ts
//
// 回归守卫（发送前同意 · 交给主动消息 Worker 代发的那条路）：未同意的服务商，地址、密钥和要发的
// 内容都不离开手机。用真的 activeMsgClient，请求拦在 SDK 和 fetch 两处，看到底交出去了什么。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./iosPackage', async (original) => ({ ...await original<object>(), IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true }));
const { reiClient } = vi.hoisted(() => ({
  reiClient: {
    init: vi.fn(),
    putClientState: vi.fn(),
    syncClientState(entries: any): any { return this.putClientState(entries); },
    getCapabilities: vi.fn(),
    putLlmCredentials: vi.fn(),
    deleteLlmCredentials: vi.fn(),
    updateMessage: vi.fn(),
    encryptPayload: vi.fn(),
    getKnownServerFeatures: (): string[] | null => null,
    setServerFeatures: () => {},
  },
}));
vi.mock('@rei-standard/amsg-client', () => ({ ReiClient: vi.fn(() => reiClient) }));
vi.mock('./keepAlive', () => ({
  KeepAlive: { init: vi.fn().mockResolvedValue(undefined), reregister: vi.fn().mockResolvedValue(undefined) },
}));
const globalConfig: Record<string, unknown> = {};
vi.mock('./activeMsgStore', () => ({
  ActiveMsgStore: {
    ensureUserId: async () => '3f2b1c8a-9d4e-4a1b-8c2d-000000000043',
    getGlobalConfig: async () => ({ ...globalConfig }),
    saveGlobalConfig: vi.fn().mockResolvedValue(undefined),
  },
}));

import { ActiveMsgClient } from './activeMsgClient';
import * as analytics from './analytics';
import { clearInstantChatPending, sendInstantChatTurn } from './amsgInstantChat';
import * as apiCallLog from './apiCallLog';
import { CHAT_GEN_EVENTS } from './chatGenEvents';
import { forgetAllCredIds } from './amsgLlmCredentials';
import { syncCloudAwayTask } from './awayMessage';
import { ChatPrompts } from './chatPrompts';
import { armDateLeaveReminder } from './dateLeaveReminder';
import * as lifeReminderCore from './lifeReminderCore';
import { syncLifeReminders } from './lifeReminders';
import { DB } from './db';
import {
  answerProviderConsent, ensureProviderConsent, grantProviderConsent, isProviderConsentDeclined,
  pendingProviderConsentHost, resetProviderConsentForTest,
} from './providerConsent';

const CHAR = { id: 'char-consent', name: '小满', memories: [], activeMsg2Config: { enabled: true, tasks: [] } } as any;
const EMO_CHAR = { ...CHAR, scheduleFeatureEnabled: true, emotionConfig: { enabled: true } };
const API = {
  baseUrl: 'https://chat.example/v1', apiKey: 'sk-chat', model: 'm',
  emotionApi: { baseUrl: 'https://emotion.example/v1', apiKey: 'sk-emotion', model: 'e' },
} as any;

/** 加密前的全部上行内容，加上直接走 SDK 的凭据、状态和改任务。 */
let uploads: unknown[] = [];
const uploadedText = () => JSON.stringify(uploads);
const posted = (path: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(path));

const decline = (host: string) => {
  void ensureProviderConsent(`https://${host}/v1`);
  answerProviderConsent(host, false);
};

const send = (extra: Record<string, unknown> = {}) => ActiveMsgClient.sendInstantChat({
  char: CHAR, chatMessages: [{ role: 'user', content: '今天好累' }],
  api: { baseUrl: API.baseUrl, apiKey: API.apiKey, model: API.model },
  userProfile: { name: '小明' }, groups: [], realtimeConfig: {}, ...extra,
} as any);

const schedule = (char = CHAR) => ActiveMsgClient.scheduleCharacterTask({
  char, config: char.activeMsg2Config,
  task: { mode: 'auto', firstSendTime: new Date(Date.now() + 3600_000).toISOString(), recurrenceType: 'none' },
  userProfile: { name: '小明' } as any, groups: [], realtimeConfig: {} as any, apiConfig: API,
});

beforeEach(() => {
  localStorage.clear();
  resetProviderConsentForTest();
  forgetAllCredIds();
  uploads = [];
  for (const key of Object.keys(globalConfig)) delete globalConfig[key];
  Object.assign(globalConfig, { workerUrl: 'https://amsg.example.dev', serverToken: '', llmCredentialsSupported: true });
  const record = (result: unknown) => async (...args: unknown[]) => {
    uploads.push(JSON.parse(JSON.stringify(args)));
    return result;
  };
  reiClient.init.mockReset().mockResolvedValue(undefined);
  reiClient.getCapabilities.mockReset().mockResolvedValue({ features: ['llm-credentials'] });
  reiClient.putClientState.mockReset().mockImplementation(record({ success: true }));
  reiClient.putLlmCredentials.mockReset().mockImplementation(record({ success: true, data: {} }));
  reiClient.deleteLlmCredentials.mockReset().mockResolvedValue({ success: true, data: { deleted: 1 } });
  reiClient.updateMessage.mockReset().mockImplementation(record({ success: true, data: { uuid: 'u', updatedAt: 'T1' } }));
  reiClient.encryptPayload.mockReset().mockImplementation(record({ iv: 'i', authTag: 't', encryptedData: 'e' }));
  vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([] as any);
  vi.spyOn(DB, 'getEmojis').mockResolvedValue([] as any);
  vi.spyOn(DB, 'getEmojiCategories').mockResolvedValue([] as any);
  vi.spyOn(ChatPrompts, 'buildSystemPrompt').mockResolvedValue('SYS');
  vi.spyOn(ChatPrompts, 'buildMessageHistory').mockReturnValue({ apiMessages: [] } as any);
  vi.spyOn(ChatPrompts, 'filterVisibleEmojis').mockReturnValue({ emojis: [], categories: [] } as any);
  vi.spyOn(ActiveMsgClient, 'registerPushSubscription').mockResolvedValue(undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const instant = String(url).includes('instant-chat');
    return {
      status: instant ? 202 : 200,
      text: async () => JSON.stringify(instant
        ? { status: 'accepted', uuid: 'instant-uuid' }
        : { success: true, data: { uuid: 'remote-uuid', status: 'pending', diagnosticReproduction: 1 } }),
      headers: new Headers({ 'content-type': 'application/json' }),
    };
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('即时对话', () => {
  it('没答复之前什么都不交；同意后照常发出', async () => {
    const sending = send();
    await vi.waitFor(() => expect(pendingProviderConsentHost()).toBe('chat.example'));
    expect(uploads).toEqual([]);
    expect(posted('instant-chat')).toEqual([]);

    answerProviderConsent('chat.example', true);
    await expect(sending).resolves.toMatchObject({ uuid: 'instant-uuid' });
    expect(uploadedText()).toContain('sk-chat');
  });

  // 不支持凭据表的 Worker 走内联：只跳过凭据行的话，地址和密钥会写进任务体。
  it.each([true, false])('不同意 → 整轮失败，没有任何内容或凭据交出去（Worker 支持凭据表：%s）', async (supported) => {
    globalConfig.llmCredentialsSupported = supported;
    decline('chat.example');
    const error = await send().catch(e => e);
    expect(isProviderConsentDeclined(error)).toBe(true);
    expect(error.message).toContain('未同意向 chat.example 发送内容');
    expect(uploads).toEqual([]);
    expect(posted('instant-chat')).toEqual([]);
  });

  it.each([true, false])('只有情绪评估那家没同意 → 聊天照发，请求里没有评估配置、地址和密钥（Worker 支持凭据表：%s）', async (supported) => {
    globalConfig.llmCredentialsSupported = supported;
    grantProviderConsent('chat.example');
    decline('emotion.example');
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const lampOff = vi.fn();
    events.addEventListener(CHAT_GEN_EVENTS.emotionDone, lampOff);

    await expect(send({ emotionEval: { prompt: '评估提示词', api: API.emotionApi } })).resolves.toMatchObject({ uuid: 'instant-uuid' });
    expect(uploadedText()).toContain('chat.example');
    expect(uploadedText()).toContain('sk-chat');
    for (const secret of ['emotion.example', 'sk-emotion', '评估提示词', 'amsgEmotionEval']) expect(uploadedText()).not.toContain(secret);
    // 云端不会送回熄灯信号，这里要自己熄，否则安全网到点会误报 Worker 太旧
    expect(lampOff).toHaveBeenCalledTimes(1);
  });

  // 拼评估配置的那段在 useChatAI 里，要整个聊天流程才跑得到，这里分两截钉：不带评估配置的一轮只记
  // 聊天那一笔；useChatAI 在征得同意之后才拼评估配置，先问聊天那家。
  it('情绪评估那家被拒时，成功的一轮不记情绪评估的调用记录', async () => {
    const record = vi.spyOn(apiCallLog, 'recordCloudApiCall').mockImplementation(() => {});
    grantProviderConsent('chat.example');
    decline('emotion.example');
    const emotionEval = await ensureProviderConsent(API.emotionApi.baseUrl) ? { prompt: 'P', api: API.emotionApi } : undefined;
    const result = await sendInstantChatTurn({
      char: CHAR, chatMessages: [{ role: 'user', content: '在吗' }], api: API,
      userProfile: { name: '小明' } as any, groups: [], realtimeConfig: {} as any, ...(emotionEval ? { emotionEval } : {}),
    });
    clearInstantChatPending(CHAR.id);
    expect(result.ok).toBe(true);
    expect(record.mock.calls.map(([entry]) => entry.route)).toEqual(['cloud-instant-chat']);

    const src = readFileSync(resolve(__dirname, '../hooks/useChatAI.ts'), 'utf8');
    const gate = src.slice(src.indexOf('const cloudEmotionAllowed ='), src.indexOf('const cloudEmotionEval ='));
    expect(gate).toContain('emotionEvalEnabled && instantChatRoute');
    expect(gate.indexOf('ensureProviderConsent(effectiveApi.baseUrl)')).toBeGreaterThan(-1);
    expect(gate.indexOf('ensureProviderConsent(emotionApi.baseUrl)')).toBeGreaterThan(gate.indexOf('ensureProviderConsent(effectiveApi.baseUrl)'));
    expect(src).toContain('const cloudEmotionEval = (emotionEvalEnabled && instantChatRoute && emotionApi && cloudEmotionAllowed)');
  });

  it('没同意不算发送失败：原因照常交给聊天，不报失败、不计轮数、不进调用记录', async () => {
    const [track, round, failure, record] = [
      vi.spyOn(analytics, 'trackEvent'), vi.spyOn(analytics, 'noteInstantChatRound'),
      vi.spyOn(analytics, 'noteInstantChatFailure'), vi.spyOn(apiCallLog, 'recordCloudApiCall'),
    ];
    const turn = () => sendInstantChatTurn({
      char: CHAR, chatMessages: [{ role: 'user', content: '在吗' }], api: API,
      userProfile: { name: '小明' } as any, groups: [], realtimeConfig: {} as any,
    });
    decline('chat.example');
    const result = await turn();
    expect(result.ok).toBe(false);
    expect(result.error).toContain('未同意向 chat.example 发送内容');
    for (const spy of [track, round, failure, record]) expect(spy).not.toHaveBeenCalled();

    // 真的没发出去的照旧计
    grantProviderConsent('chat.example');
    reiClient.putLlmCredentials.mockRejectedValue(new Error('offline'));
    expect((await turn()).ok).toBe(false);
    expect(track).toHaveBeenCalledWith('即时对话发送失败');
    for (const spy of [round, failure, record]) expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('排程、后台任务和测试推送', () => {
  it('聊天那家没同意 → 不排任务，打包好的上下文也不上传', async () => {
    decline('chat.example');
    expect(isProviderConsentDeclined(await schedule().catch(e => e))).toBe(true);
    expect(uploads).toEqual([]);
    expect(posted('schedule-message')).toEqual([]);
  });

  it('只有情绪评估那家没同意 → 任务照排，只带聊天凭据', async () => {
    grantProviderConsent('chat.example');
    decline('emotion.example');
    await expect(schedule(EMO_CHAR)).resolves.toMatchObject({ uuid: 'remote-uuid' });
    expect(uploadedText()).toContain(`"credRefs":{"chat":"char:${CHAR.id}/chat"}`);
    expect(uploadedText()).toContain('sk-chat');
    expect(uploadedText()).not.toContain('emotion.example');
    expect(uploadedText()).not.toContain('sk-emotion');
  });

  it('后台任务没同意 → 任务输入也不上传', async () => {
    decline('light.example');
    const error = await ActiveMsgClient.scheduleBackgroundJob({
      kind: 'k', charId: CHAR.id, charName: CHAR.name, jobKey: 'j', jobId: 'j', jobInput: { text: '私密材料' },
      credRow: { credId: `char:${CHAR.id}/memory`, value: { apiUrl: 'https://light.example/v1/chat/completions', apiKey: 'sk-light', primaryModel: 'm' } },
    }).catch(e => e);
    expect(isProviderConsentDeclined(error)).toBe(true);
    expect(uploads).toEqual([]);
  });

  it('测试推送没同意 → 不建任务，也不当成「可能已创建」', async () => {
    decline('test.example');
    const error = await ActiveMsgClient.scheduleReproduction(
      '55555555-5555-4555-8555-555555555555', { baseUrl: 'https://test.example/v1', apiKey: 'sk-test', model: 'm' }, 60,
    ).catch(e => e);
    expect(isProviderConsentDeclined(error)).toBe(true);
    expect(error).not.toHaveProperty('diagnosticMayBeCreated');
    expect(uploads).toEqual([]);
  });
});

describe('应用自动安排的任务', () => {
  const awayDeps = (tasks: unknown[]) => ({
    char: { ...CHAR, id: 'char-away', awayMessage: { enabled: true, delayMinutes: 90 }, activeMsg2Config: { enabled: true, tasks } } as any,
    lastUserAt: Date.now(), userProfile: { name: '小明' } as any, groups: [], realtimeConfig: {} as any, apiConfig: API, updateCharacter: vi.fn(),
  });
  const at = new Date(Date.now() + 60_000).toISOString();
  const existing = (kind: 'away' | 'dateLeave') => ({ taskUuid: `t-${kind}`, mode: 'auto', firstSendTime: at, recurrenceType: 'none', status: 'scheduled', [kind]: true });

  it.each([
    ['新建', []],
    ['已有一条', [existing('away'), existing('dateLeave')]],
  ])('没答复过时，离开后消息和见面离开提醒不建也不续，不弹卡（%s）', async (_name, tasks) => {
    const deps = awayDeps(tasks);
    await syncCloudAwayTask(deps);
    await armDateLeaveReminder({ ...deps, char: { ...deps.char, dateLeaveReminder: { enabled: true } } });
    expect(uploads).toEqual([]);
    expect(posted('schedule-message')).toEqual([]);
    expect(pendingProviderConsentHost()).toBeNull();

    // 同意之后照常
    grantProviderConsent('chat.example');
    await syncCloudAwayTask(deps);
    expect(uploads.length).toBeGreaterThan(0);
  });

  it('聊天那家同意、情绪那家没答复过：照排，不带情绪评估，也不弹卡', async () => {
    grantProviderConsent('chat.example');
    const deps = awayDeps([]);
    await syncCloudAwayTask({ ...deps, char: { ...EMO_CHAR, id: 'char-away-emo', awayMessage: deps.char.awayMessage } });
    expect(posted('schedule-message')).toHaveLength(1);
    expect(pendingProviderConsentHost()).toBeNull();
    expect(uploadedText()).not.toContain('sk-emotion');
  });

  it('用药提醒选了角色：没答复过就改由应用通知，不弹卡', async () => {
    vi.spyOn(DB, 'getLifeRecordSettings').mockResolvedValue({} as any);
    vi.spyOn(DB, 'getAllLifeRecords').mockResolvedValue([] as any);
    vi.spyOn(lifeReminderCore, 'buildLifeReminderDrafts').mockReturnValue([
      { id: 'water:1', type: 'water', sender: CHAR.id, times: ['09:00'] },
    ] as any);
    vi.spyOn(DB, 'getAllMedPlans').mockResolvedValue([{ reminder: true }] as any);
    vi.spyOn(ActiveMsgClient, 'probeLifeReminderSupport').mockResolvedValue('supported' as any);
    const byChar = vi.spyOn(ActiveMsgClient, 'scheduleCharacterTask');
    const byApp = vi.spyOn(ActiveMsgClient, 'scheduleAppReminderTask').mockResolvedValue(undefined as any);
    await expect(syncLifeReminders({
      characters: [CHAR], apiConfig: API, userProfile: { name: '小明' } as any, groups: [], realtimeConfig: {} as any,
    })).rejects.toMatchObject({ fallback: true, missing: false });
    expect(byChar).not.toHaveBeenCalled();
    expect(byApp).toHaveBeenCalledTimes(1);
    expect(pendingProviderConsentHost()).toBeNull();
  });
});

describe('补刷任务行', () => {
  const remote = (uuid: string, charId: string, credRefs?: Record<string, string>) =>
    ({ uuid, charId, status: 'pending', messageType: 'auto', messageSubtype: 'chat', credRefs });
  const other = { ...CHAR, id: 'char-other', dialogueApi: { baseUrl: 'https://declined.example/v1', apiKey: 'sk-declined', model: 'd' } };

  it('没同意的角色跳过、不计入失败，其余角色照常刷新', async () => {
    grantProviderConsent('chat.example');
    decline('declined.example');
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([other, CHAR] as any);
    vi.spyOn(ActiveMsgClient, 'listAllTasks').mockResolvedValue([remote('t-declined', other.id), remote('t-ok', CHAR.id)]);
    expect(await ActiveMsgClient.refreshApiCredentialsForPendingTasks(API)).toEqual({ status: 'ok', updated: 1, failed: 0 });
    expect(reiClient.updateMessage.mock.calls.map(([uuid]) => uuid)).toEqual(['t-ok']);
    expect(uploadedText()).not.toContain('sk-declined');
  });

  it('只有情绪评估那家没同意 → 聊天凭据照刷，任务上的 emotion 引用摘掉', async () => {
    grantProviderConsent('chat.example');
    decline('emotion.example');
    const refs = { chat: `char:${CHAR.id}/chat`, emotion: `char:${CHAR.id}/emotion` };
    const result = await ActiveMsgClient.refreshCharPendingAiTaskCredentials({
      char: EMO_CHAR, config: EMO_CHAR.activeMsg2Config, apiConfig: API,
      tasks: [{ taskUuid: 't', mode: 'auto' } as any], remoteTasks: [remote('t', CHAR.id, refs)],
    });
    expect(result.failed).toBe(0);
    expect(reiClient.updateMessage.mock.calls[0][1].credRefs).toEqual({ chat: refs.chat });
    expect(uploadedText()).not.toContain('sk-emotion');
  });

  it('情绪评估已关、旧引用的行已随整套凭据清掉 → 去掉引用再改一次，不算失败', async () => {
    grantProviderConsent('chat.example');
    const refs = { chat: `char:${CHAR.id}/chat`, emotion: `char:${CHAR.id}/emotion` };
    reiClient.updateMessage.mockImplementation(async (_uuid: string, updates: any) => updates.credRefs.emotion
      ? { success: false, error: { code: 'CREDENTIAL_NOT_FOUND' } }
      : { success: true, data: { uuid: 't', updatedAt: 'T1' } });
    const refresh = () => ActiveMsgClient.refreshCharPendingAiTaskCredentials({
      char: CHAR, config: CHAR.activeMsg2Config, apiConfig: API,
      tasks: [{ taskUuid: 't', mode: 'auto' } as any], remoteTasks: [remote('t', CHAR.id, refs)],
    });
    expect(await refresh()).toEqual({ status: 'ok', updated: 1, failed: 0 });

    // 断网、别的错误码：照原样记失败，不摘引用、不多发一次
    for (const outcome of [async () => { throw new Error('offline'); }, async () => ({ success: false, error: { code: 'UPDATE_CONFLICT' } })]) {
      reiClient.updateMessage.mockReset().mockImplementation(outcome);
      expect(await refresh()).toEqual({ status: 'partial', updated: 0, failed: 1 });
      expect(reiClient.updateMessage).toHaveBeenCalledTimes(1);
    }
  });

  it('没答复过的服务商只跳过，不弹确认卡', async () => {
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([CHAR] as any);
    vi.spyOn(ActiveMsgClient, 'listAllTasks').mockResolvedValue([remote('t', CHAR.id)]);
    expect(await ActiveMsgClient.refreshApiCredentialsForPendingTasks(API)).toEqual({ status: 'ok', updated: 0, failed: 0 });
    expect(pendingProviderConsentHost()).toBeNull();
    expect(uploads).toEqual([]);
  });
});

it('总开关暂停时仍可删除云端凭据', async () => {
  globalConfig.enabled = false;
  await expect(ActiveMsgClient.deleteLlmCredentials({ all: true })).rejects.toThrow('总开关已关闭');
  await expect(ActiveMsgClient.deleteLlmCredentials({ all: true }, { allowWhenDisabled: true })).resolves.toBe(1);
  expect(reiClient.deleteLlmCredentials).toHaveBeenCalledWith({ all: true });
});
