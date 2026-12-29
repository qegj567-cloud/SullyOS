// utils/activeMsgClient.credRefs.test.ts
//
// 回归守卫（任务怎么带凭据）：
//   1. 达标的 worker 上，任务只带引用、一个内联凭据字段都不写——上游对「引用与内联同传」
//      是直接 400，写多一个字段就是整条排程发不出去。
//   2. 不达标的 worker 上原样走内联老路，且一个凭据请求都不发。主动消息 2.0 对所有人开放，
//      旧 worker 是真实存在的运行时状态，这条回落不能退化。
//   3. 云端说「引用的凭据不存在」时当场补传再重试一次（换过 master key / 点过清空云端数据
//      之后，本地那本指纹底账是脏的，不自愈的话用户会一直排不成任务）。
//   4. 即时对话：情绪评估的副 API 凭据改走引用之后，任务 metadata 里只剩提示词模板。
//   5. 即时对话绝不单挂 emotion 引用——上游 scheduleTask 见到任何 credRefs 就不再复制内联
//      三件套，只挂 emotion 的话，角色在这一轮里自排的任务会继承一份没有聊天凭据的空壳。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { reiClient } = vi.hoisted(() => ({
  reiClient: {
    init: vi.fn(),
    putClientState: vi.fn(),
    syncClientState(entries: any): any { return this.putClientState(entries); },
    getCapabilities: vi.fn(),
    putLlmCredentials: vi.fn(),
    deleteLlmCredentials: vi.fn(),
    encryptPayload: vi.fn(),
    getKnownServerFeatures: (): string[] | null => null,
    setServerFeatures: () => {},
  },
}));
vi.mock('@rei-standard/amsg-client', () => ({ ReiClient: vi.fn(() => reiClient) }));
vi.mock('./keepAlive', () => ({
  KeepAlive: { init: vi.fn().mockResolvedValue(undefined), reregister: vi.fn().mockResolvedValue(undefined) },
}));

const TEST_USER_ID = '3f2b1c8a-9d4e-4a1b-8c2d-000000000042';
/** 能力位在测里现改：达标 / 不达标两条路都要跑到。 */
const globalConfig: Record<string, unknown> = {
  userId: TEST_USER_ID,
  workerUrl: 'https://amsg.example.workers.dev',
  serverToken: '',
  llmCredentialsSupported: true,
};
vi.mock('./activeMsgStore', () => ({
  ActiveMsgStore: {
    ensureUserId: async () => TEST_USER_ID,
    getGlobalConfig: async () => ({ ...globalConfig }),
    saveGlobalConfig: vi.fn().mockResolvedValue(undefined),
  },
}));

import { ActiveMsgClient, requireAnthropicWorker } from './activeMsgClient';
import { ActiveMsgStore } from './activeMsgStore';
import { requestStartupUpdateCheck, STARTUP_UPDATE_CHECK_STORAGE_KEY } from './amsgAutoUpdateTrigger';
import { AMSG_BUNDLE_VERSION } from './amsgBundleVersion';
import { forgetAllCredIds } from './amsgLlmCredentials';
import { clearInstantChatPending } from './amsgInstantChat';
import { ChatPrompts } from './chatPrompts';
import { DB } from './db';

const CHAR_ID = 'char-credrefs';
const CHAR = {
  id: CHAR_ID,
  name: '小满',
  memories: [],
  activeMsg2Config: { enabled: true, tasks: [] },
} as any;
const API = { baseUrl: 'https://api.example.dev/v1', apiKey: 'sk-global', model: 'gpt-global' } as any;

/** 这一轮 POST 出去的那份任务载荷（加密前）。 */
const capturedPayloads: any[] = [];
/** 每次 POST 的返回，按顺序取；用完了就一直回最后一个。 */
let scheduleResponses: Array<{ status: number; body: unknown }> = [];
let postedPaths: string[] = [];
/** 每次 POST 的明文外壳（即时对话那条的外壳是明文 JSON，里面才是信封）。 */
let postedBodies: any[] = [];

const respond = () => {
  const next = scheduleResponses.length > 1 ? scheduleResponses.shift()! : scheduleResponses[0];
  return {
    status: next.status,
    text: async () => JSON.stringify(next.body),
    headers: new Headers({ 'content-type': 'application/json' }),
  };
};

beforeEach(() => {
  capturedPayloads.length = 0;
  postedPaths = [];
  postedBodies = [];
  scheduleResponses = [{ status: 200, body: { success: true, data: { uuid: 'remote-uuid', status: 'pending' } } }];
  globalConfig.llmCredentialsSupported = true;
  delete globalConfig.anthropicMessagesSupported;
  delete globalConfig.anthropicMessagesWorkerUrl;
  delete globalConfig.initializedAt;
  delete globalConfig.workerBundleVersion;
  localStorage.removeItem(STARTUP_UPDATE_CHECK_STORAGE_KEY);
  forgetAllCredIds();
  reiClient.init.mockReset().mockResolvedValue(undefined);
  reiClient.putClientState.mockReset().mockResolvedValue({ success: true });
  reiClient.putLlmCredentials.mockReset().mockResolvedValue({ success: true, data: { upserted: 1 } });
  reiClient.deleteLlmCredentials.mockReset().mockResolvedValue({ success: true, data: { deleted: 3 } });
  reiClient.getCapabilities.mockReset().mockResolvedValue({ serverVersion: '2.6.0-next.17', features: [] });
  reiClient.encryptPayload.mockReset().mockImplementation(async (payload: unknown) => {
    capturedPayloads.push(JSON.parse(JSON.stringify(payload)));
    return { iv: 'iv', authTag: 'tag', encryptedData: 'enc' };
  });
  vi.spyOn(DB, 'getRecentMessagesByCharId').mockResolvedValue([] as any);
  vi.spyOn(DB, 'getEmojis').mockResolvedValue([] as any);
  vi.spyOn(DB, 'getEmojiCategories').mockResolvedValue([] as any);
  vi.spyOn(ChatPrompts, 'buildSystemPrompt').mockResolvedValue('SYS');
  vi.spyOn(ChatPrompts, 'buildMessageHistory').mockReturnValue({ apiMessages: [] } as any);
  vi.spyOn(ChatPrompts, 'filterVisibleEmojis').mockReturnValue({ emojis: [], categories: [] } as any);
  vi.spyOn(ActiveMsgClient, 'registerPushSubscription').mockResolvedValue(undefined);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    postedPaths.push(String(url));
    try { postedBodies.push(JSON.parse(String(init?.body ?? 'null'))); } catch { postedBodies.push(null); }
    return respond();
  }));
  clearInstantChatPending(CHAR_ID);
});

afterEach(() => {
  clearInstantChatPending(CHAR_ID);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('原生接口只提交给已确认支持且地址一致的 Worker，OpenAI 不受新门槛影响', async () => {
  await expect(requireAnthropicWorker(['https://api.test/v1/chat/completions'])).resolves.toBeUndefined();
  await expect(requireAnthropicWorker(['https://api.anthropic.com/v1/messages'])).rejects.toThrow('尚未就绪');
  globalConfig.anthropicMessagesSupported=true;
  globalConfig.anthropicMessagesWorkerUrl='https://other-worker.test';
  await expect(requireAnthropicWorker(['https://api.anthropic.com/v1/messages'])).rejects.toThrow('尚未就绪');
  globalConfig.anthropicMessagesWorkerUrl=globalConfig.workerUrl;
  await expect(requireAnthropicWorker(['https://api.anthropic.com/v1/messages'])).resolves.toBeUndefined();
});

it('旧 Worker 的存量内联任务不会被更新成它不支持的原生凭据', async () => {
  const update=vi.spyOn(ActiveMsgClient,'updatePendingTasksRemote');
  await expect(ActiveMsgClient.refreshCharPendingAiTaskCredentials({char:CHAR,apiConfig:{...API,baseUrl:'https://api.anthropic.com',apiType:'anthropic'},tasks:[{taskUuid:'legacy',mode:'auto'} as any],remoteTasks:[{uuid:'legacy'}]})).rejects.toThrow('尚未就绪');
  expect(update).not.toHaveBeenCalled();expect(reiClient.putLlmCredentials).not.toHaveBeenCalled();
});

it('新版冷启动自动更新 Worker 后复查原生能力，无需用户重连', async () => {
  globalConfig.initializedAt=1;
  vi.spyOn(ActiveMsgStore,'saveGlobalConfig').mockImplementation(async patch => Object.assign(globalConfig,patch) as any);
  const connect=vi.spyOn(ActiveMsgClient,'connect');
  let upgraded=false;
  const network=vi.fn(async (url: string) => {
    if (String(url).endsWith('/self-update')) {
      upgraded=true;
      return Response.json({success:true,data:{message:'updated'}});
    }
    expect(String(url)).toContain('/config-check');
    return Response.json({success:true,data:{workerVersion:upgraded?AMSG_BUNDLE_VERSION:'old',instantTick:true,anthropicMessages:upgraded}});
  });
  vi.stubGlobal('fetch',network);
  expect(await requestStartupUpdateCheck(Date.now(),'native-update-test')).toBe('updated');
  expect(globalConfig.anthropicMessagesSupported).toBe(true);
  expect(network).toHaveBeenCalledTimes(3);
  await expect(requireAnthropicWorker(['https://api.anthropic.com/v1/messages'])).resolves.toBeUndefined();
  expect(network).toHaveBeenCalledTimes(3);
  expect(connect).not.toHaveBeenCalled();
});

it('自动部署晚于启动探测时，首次原生请求自动纠正旧的不支持结果', async () => {
  globalConfig.anthropicMessagesSupported=false;
  globalConfig.anthropicMessagesWorkerUrl=globalConfig.workerUrl;
  vi.spyOn(ActiveMsgStore,'saveGlobalConfig').mockImplementation(async patch => Object.assign(globalConfig,patch) as any);
  const network=vi.fn(async()=>Response.json({success:true,data:{workerVersion:AMSG_BUNDLE_VERSION,instantTick:true,anthropicMessages:true}}));
  vi.stubGlobal('fetch',network);
  await expect(requireAnthropicWorker(['https://api.anthropic.com/v1/messages'])).resolves.toBeUndefined();
  await expect(requireAnthropicWorker(['https://api.anthropic.com/v1/messages'])).resolves.toBeUndefined();
  expect(network).toHaveBeenCalledTimes(1);
});

it('登记凭据被拒时带出云端包在 cause 里的错误码，供调用方分流', async () => {
  reiClient.putLlmCredentials.mockResolvedValue({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: '服务器内部错误', cause: { code: 'CLOUD_OWNER_RETIRED', message: 'retired' } },
  });
  await expect(ActiveMsgClient.putLlmCredentials([{
    credId: 'char:char-x/chat',
    value: { apiUrl: 'https://api.test/v1/chat/completions', apiKey: 'k', primaryModel: 'm' },
  }])).rejects.toMatchObject({ code: 'CLOUD_OWNER_RETIRED' });
});

/** 排程 POST 出去的那份任务载荷（云端状态那份没有 messageType，据此认出来）。 */
const scheduledTask = () => capturedPayloads.filter((p) => p && 'messageType' in p).at(-1);
/** 传上去的凭据行（扁平化所有批次）。 */
const putRows = () => reiClient.putLlmCredentials.mock.calls.flatMap(([rows]: any[]) => rows);

const schedule = (config: any = { enabled: true, tasks: [] }, char = CHAR, apiConfig: typeof API = API) => ActiveMsgClient.scheduleCharacterTask({
  char,
  config,
  task: { mode: 'auto', firstSendTime: new Date(Date.now() + 3600_000).toISOString(), recurrenceType: 'none' },
  userProfile: { name: '小明' } as any,
  groups: [],
  realtimeConfig: {} as any,
  apiConfig,
});

describe('排程任务的凭据', () => {
  it('达标的 worker：任务只带 credRefs，内联三件套一个字段都不写', async () => {
    await schedule();

    const task = scheduledTask();
    expect(task.credRefs).toEqual({ chat: `char:${CHAR_ID}/chat` });
    expect(task, '引用与内联同传上游直接 400').not.toHaveProperty('apiUrl');
    expect(task).not.toHaveProperty('apiKey');
    expect(task).not.toHaveProperty('primaryModel');
  });

  it('凭据行在建任务之前就登记好（上游建任务前会挨个查引用）', async () => {
    await schedule();

    expect(putRows()).toEqual([{
      credId: `char:${CHAR_ID}/chat`,
      owner: { type: 'character', id: CHAR_ID }, ownerGeneration: 0,
      value: {
        apiUrl: 'https://api.example.dev/v1/chat/completions',
        apiKey: 'sk-global',
        primaryModel: 'gpt-global',
      },
    }]);
    expect(reiClient.putLlmCredentials.mock.invocationCallOrder[0])
      .toBeLessThan((globalThis.fetch as any).mock.invocationCallOrder.at(-1));
  });

  it.each([true, false])('角色默认 API 进入实际排程载荷（凭据表支持=%s）', async supported => {
    globalConfig.llmCredentialsSupported = supported;
    const dialogueApi = { baseUrl: 'https://role.example/v1', apiKey: 'role-key', model: 'role-model' };
    await schedule(undefined, { ...CHAR, dialogueApi });
    const expected = { apiUrl: dialogueApi.baseUrl + '/chat/completions', apiKey: dialogueApi.apiKey, primaryModel: dialogueApi.model };
    if (supported) {
      expect(putRows()[0].value).toEqual(expected);
      expect(scheduledTask()).not.toHaveProperty('apiKey');
    } else {
      expect(scheduledTask()).toMatchObject(expected);
    }
  });

  it('旧角色的单独 API 不再参与排程', async () => {
    await schedule({
      enabled: true,
      tasks: [],
      useSecondaryApi: true,
      secondaryApi: { baseUrl: 'https://alt.example.dev/v1', apiKey: 'sk-alt', model: 'gpt-alt' },
    });

    expect(putRows()[0].value).toEqual({
      apiUrl: 'https://api.example.dev/v1/chat/completions', apiKey: 'sk-global', primaryModel: 'gpt-global',
    });
  });

  it('值没变 → 第二次排程一个凭据请求都不发', async () => {
    await schedule();
    reiClient.putLlmCredentials.mockClear();
    await schedule();
    expect(reiClient.putLlmCredentials).not.toHaveBeenCalled();
  });

  it('不达标的 worker：原样内联，不带 credRefs，也不发凭据请求', async () => {
    globalConfig.llmCredentialsSupported = false;

    await schedule();

    const task = scheduledTask();
    expect(task.apiUrl).toBe('https://api.example.dev/v1/chat/completions');
    expect(task.apiKey).toBe('sk-global');
    expect(task.primaryModel).toBe('gpt-global');
    expect(task).not.toHaveProperty('credRefs');
    expect(reiClient.putLlmCredentials).not.toHaveBeenCalled();
  });

  it('固定消息（不走 LLM）永远不带凭据引用', async () => {
    await ActiveMsgClient.scheduleCharacterTask({
      char: CHAR,
      config: { enabled: true, tasks: [] } as any,
      task: {
        mode: 'fixed',
        firstSendTime: new Date(Date.now() + 3600_000).toISOString(),
        recurrenceType: 'none',
        userMessage: '晚安',
      },
      userProfile: { name: '小明' } as any,
      groups: [],
      realtimeConfig: {} as any,
      apiConfig: API,
    });

    expect(scheduledTask()).not.toHaveProperty('credRefs');
    expect(reiClient.putLlmCredentials).not.toHaveBeenCalled();
  });

  it('云端说这行凭据不存在 → 强传一次再重排一次，用户看不到失败', async () => {
    // 先排一次让本地底账记上「传过了」，再把云端那行「弄丢」。
    await schedule();
    reiClient.putLlmCredentials.mockClear();
    postedPaths = [];
    scheduleResponses = [
      { status: 409, body: { success: false, error: { code: 'CREDENTIAL_NOT_FOUND', message: '凭据不存在' } } },
      { status: 200, body: { success: true, data: { uuid: 'retried-uuid', status: 'pending' } } },
    ];

    const result = await schedule();

    expect(result.uuid).toBe('retried-uuid');
    // 底账说「没变过」，所以这一次必须是绕过指纹的强传，否则重排还是同一个 409。
    expect(putRows()).toHaveLength(1);
    expect(postedPaths.filter((p) => p.includes('schedule-message'))).toHaveLength(2);
  });

  it('补传之后还是不认 → 抛错交给用户，不无限重试', async () => {
    scheduleResponses = [
      { status: 409, body: { success: false, error: { code: 'CREDENTIAL_NOT_FOUND', message: '凭据不存在' } } },
    ];

    await expect(schedule()).rejects.toThrow('凭据不存在');
    expect(postedPaths.filter((p) => p.includes('schedule-message'))).toHaveLength(2);
  });
});

describe('即时对话的凭据与情绪评估', () => {
  const EVAL_SPEC = {
    prompt: '模板 __EMOTION_EVAL_SYSTEM_PROMPT__ __EMOTION_EVAL_HISTORY__',
    api: { baseUrl: 'https://eval.example.dev/v1', apiKey: 'sk-eval', model: 'eval-mini' },
  };

  const send = (extra: Record<string, unknown> = {}) => {
    scheduleResponses = [{ status: 202, body: { status: 'accepted', uuid: 'instant-uuid' } }];
    return ActiveMsgClient.sendInstantChat({
      char: CHAR,
      chatMessages: [{ role: 'user', content: '在吗' }],
      api: { baseUrl: 'https://api.example.dev/v1', apiKey: 'sk-global', model: 'claude-sonnet-4-thinking' },
      userProfile: { name: '小明' } as any,
      groups: [],
      realtimeConfig: {} as any,
      ...extra,
    } as any);
  };

  it('达标的 worker：聊天与情绪两个引用一起带，评估配置里只剩提示词模板', async () => {
    await send({ emotionEval: EVAL_SPEC });

    const task = scheduledTask();
    expect(task.credRefs).toEqual({
      chat: `char:${CHAR_ID}/instant`,
      emotion: `char:${CHAR_ID}/emotion`,
    });
    expect(task).not.toHaveProperty('apiKey');
    expect(task.metadata.amsgEmotionEval, '副 API 的 apiKey 不该再进任务 metadata')
      .toEqual({ prompt: EVAL_SPEC.prompt });
  });

  it('即时对话那行存的是当轮终值（-thinking 后缀不能被抹平）', async () => {
    await send({ emotionEval: EVAL_SPEC });

    const instantRow = putRows().find((row: any) => row.credId === `char:${CHAR_ID}/instant`);
    expect(instantRow.value.primaryModel).toBe('claude-sonnet-4-thinking');
    const emotionRow = putRows().find((row: any) => row.credId === `char:${CHAR_ID}/emotion`);
    expect(emotionRow.value).toEqual({
      apiUrl: 'https://eval.example.dev/v1/chat/completions', apiKey: 'sk-eval', primaryModel: 'eval-mini',
    });
  });

  it('秘密请求编号随加密评估配置保留，凭据引用仍不携带副 API key', async () => {
    await send({emotionEval: {...EVAL_SPEC, homeSecretRequestId: 'secret-request'}});
    expect(scheduledTask().metadata.amsgEmotionEval).toEqual({
      prompt: EVAL_SPEC.prompt, homeSecretRequestId: 'secret-request',
    });
  });

  it('这一轮不评估 → 只带聊天那个引用（绝不出现单挂 emotion 的空壳）', async () => {
    await send();

    expect(scheduledTask().credRefs).toEqual({ chat: `char:${CHAR_ID}/instant` });
    expect(putRows().map((row: any) => row.credId)).toEqual([`char:${CHAR_ID}/instant`]);
  });

  it('不达标的 worker：内联三件套 + 评估配置照旧带凭据', async () => {
    globalConfig.llmCredentialsSupported = false;

    await send({ emotionEval: EVAL_SPEC });

    const task = scheduledTask();
    expect(task).not.toHaveProperty('credRefs');
    expect(task.apiKey).toBe('sk-global');
    expect(task.metadata.amsgEmotionEval).toEqual(EVAL_SPEC);
    expect(reiClient.putLlmCredentials).not.toHaveBeenCalled();
  });

  // 回归守卫：本地底账只记得「这个入口传过什么」。云端那行被别的入口（iOS 上 Safari
  // 和主屏 App 各存各的）或别的 Worker 改成别的模型之后，底账还说「没变」，于是一轮
  // 都不传，本地怎么切 API 云端都还用那份旧的。凭据必须每一轮都随请求交给 worker。
  it('值没变的第二轮照样把这一轮的凭据随请求带上（不看底账）', async () => {
    await send();
    postedBodies = [];
    capturedPayloads.length = 0;
    reiClient.putLlmCredentials.mockClear();

    await send();

    expect(reiClient.putLlmCredentials, '底账说没变，单独登记那一步照旧省掉').not.toHaveBeenCalled();
    const outer = postedBodies.find((b) => b && 'taskPayload' in b);
    expect(outer.credPayload).toEqual({ iv: 'iv', authTag: 'tag', encryptedData: 'enc' });
    const credBody = capturedPayloads.find((p) => p && 'credentials' in p);
    expect(credBody.credentials).toEqual([{
      credId: `char:${CHAR_ID}/instant`,
      owner: { type: 'character', id: CHAR_ID }, ownerGeneration: 0,
      value: {
        apiUrl: 'https://api.example.dev/v1/chat/completions',
        apiKey: 'sk-global',
        primaryModel: 'claude-sonnet-4-thinking',
      },
    }]);
  });

  it('不达标的 worker（内联凭据）不带 credPayload', async () => {
    globalConfig.llmCredentialsSupported = false;
    await send();
    const outer = postedBodies.find((b) => b && 'taskPayload' in b);
    expect(outer).not.toHaveProperty('credPayload');
  });

  it('包装层回「引用的凭据不存在」→ 补传后重发一次', async () => {
    await send();
    reiClient.putLlmCredentials.mockClear();
    postedPaths = [];
    scheduleResponses = [
      {
        status: 409,
        body: {
          success: false,
          error: {
            code: 'INSTANT_CHAT_TASK_FAILED',
            upstream: { success: false, error: { code: 'CREDENTIAL_NOT_FOUND', message: '凭据不存在' } },
          },
        },
      },
      { status: 202, body: { status: 'accepted', uuid: 'instant-retried' } },
    ];

    const result = await ActiveMsgClient.sendInstantChat({
      char: CHAR,
      chatMessages: [{ role: 'user', content: '在吗' }],
      api: { baseUrl: 'https://api.example.dev/v1', apiKey: 'sk-global', model: 'claude-sonnet-4-thinking' },
      userProfile: { name: '小明' } as any,
      groups: [],
      realtimeConfig: {} as any,
    } as any);

    expect(result.uuid).toBe('instant-retried');
    expect(reiClient.putLlmCredentials).toHaveBeenCalledTimes(1);
    expect(postedPaths.filter((p) => p.includes('instant-chat'))).toHaveLength(2);
  });
});

describe('能力探测', () => {
  it('features 有 llm-credentials → 存 true；没有 → 存 false', async () => {
    reiClient.getCapabilities.mockResolvedValue({ serverVersion: '2.6.0-next.17', features: ['llm-credentials'] });
    await expect(ActiveMsgClient.probeWorkerFeatures()).resolves.toMatchObject({ llmCredentialsSupported: true });

    reiClient.getCapabilities.mockResolvedValue({ serverVersion: '2.6.0-next.16', features: ['client-state'] });
    await expect(ActiveMsgClient.probeWorkerFeatures()).resolves.toMatchObject({ llmCredentialsSupported: false });
  });

  it('老 worker 没有这个端点（null）/ 探测抛错 → 一律 false', async () => {
    reiClient.getCapabilities.mockResolvedValue(null);
    await expect(ActiveMsgClient.probeWorkerFeatures()).resolves.toMatchObject({ llmCredentialsSupported: false });

    reiClient.getCapabilities.mockRejectedValue(new Error('offline'));
    await expect(ActiveMsgClient.probeWorkerFeatures()).resolves.toMatchObject({ llmCredentialsSupported: false });
  });
});

describe('删凭据行', () => {
  it('删角色时按名字删那三行，并把本地底账一起划掉', async () => {
    await schedule();
    await ActiveMsgClient.deleteLlmCredentials({ credIds: [`char:${CHAR_ID}/chat`] });

    expect(reiClient.deleteLlmCredentials).toHaveBeenCalledWith({ credIds: [`char:${CHAR_ID}/chat`] });
    // 底账划掉了 → 下次排程会重新传一遍（不然那行永远补不回来）。
    reiClient.putLlmCredentials.mockClear();
    await schedule();
    expect(reiClient.putLlmCredentials).toHaveBeenCalledTimes(1);
  });
});

// 回归守卫（T1–T3）：定时类云端生成与本地私聊用同一套采样温度、输出上限和思考参数。
// 不传温度时上游会落到供应商默认值；输出上限曾读 2.0 设置里单独那一项；思考参数一项都不带，
// 靠请求体参数开思考的渠道到点就没有心象。
describe('排程任务的模型参数与本地私聊一致', () => {
  it('温度与输出上限跟随 API 设置（默认 0.85 / 8000），不读 2.0 设置里的 maxTokens', async () => {
    await schedule({ enabled: true, tasks: [], maxTokens: 120 });
    expect(scheduledTask()).toMatchObject({ temperature: 0.85, maxTokens: 8000 });
    expect(scheduledTask()).not.toHaveProperty('llmExtraBody');

    await schedule(undefined, { ...CHAR, dialogueApi: { baseUrl: 'https://role.example/v1', apiKey: 'k', model: 'm', temperature: 0.4, maxTokens: 3000 } });
    expect(scheduledTask()).toMatchObject({ temperature: 0.4, maxTokens: 3000 });
  });

  it('开了思考过程展示：带思考三件套、不带温度（与本地同一个门）', async () => {
    await schedule(undefined, { ...CHAR, showThinkingChain: true });
    const task = scheduledTask();
    expect(task).not.toHaveProperty('temperature');
    expect(task.maxTokens).toBe(8000);
    expect(task.llmExtraBody).toEqual({
      thinking: { type: 'enabled', budget_tokens: 4000 },
      reasoning_effort: 'medium',
      extra_body: { thinking: { type: 'enabled', budget_tokens: 4000 } },
    });
  });

  it('Gemini 在 2.0 开着时让步：不带思考参数，温度照传', async () => {
    await schedule(undefined, { ...CHAR, showThinkingChain: true, dialogueApi: { baseUrl: 'https://g.example/v1', apiKey: 'k', model: 'gemini-2.5-pro' } });
    expect(scheduledTask()).toMatchObject({ temperature: 0.85 });
    expect(scheduledTask()).not.toHaveProperty('llmExtraBody');
  });

  it('Gemini 指定了推理强度：Worker 会去掉重发才带，旧的或没读到版本的不带，更新后刷新存量任务时补上', async () => {
    const dialogueApi = { baseUrl: 'https://g.example/v1', apiKey: 'k', model: 'gemini-3.8-flash', reasoningEffort: 'low' };
    const update = vi.spyOn(ActiveMsgClient, 'updatePendingTasksRemote').mockResolvedValue({ updated: 1, failed: [] });
    for (const [version, sent] of [[undefined, null], ['2026-12-29', null], ['2026-12-29.1', { reasoning_effort: 'low' }]] as const) {
      Object.assign(globalConfig, { workerBundleVersion: version, anthropicMessagesWorkerUrl: globalConfig.workerUrl });
      await schedule(undefined, { ...CHAR, dialogueApi });
      expect(scheduledTask().llmExtraBody ?? null).toEqual(sent);
      update.mockClear();
      await ActiveMsgClient.refreshCharPendingAiTaskCredentials({
        char: { ...CHAR, dialogueApi }, apiConfig: API,
        tasks: [{ taskUuid: 'u1', mode: 'auto' } as any], remoteTasks: [{ uuid: 'u1', credRefs: { chat: `char:${CHAR_ID}/chat` } }],
      });
      expect(update.mock.calls[0][1]).toMatchObject({ llmExtraBody: sent });
    }
  });

  it('改了 API 设置后刷新存量任务时，模型参数一起改成新值', async () => {
    const update = vi.spyOn(ActiveMsgClient, 'updatePendingTasksRemote').mockResolvedValue({ updated: 1, failed: [] });
    await ActiveMsgClient.refreshCharPendingAiTaskCredentials({
      char: { ...CHAR, showThinkingChain: true }, apiConfig: { ...API, temperature: 0.3, maxTokens: 4000 },
      tasks: [{ taskUuid: 'u1', mode: 'auto' } as any], remoteTasks: [{ uuid: 'u1', credRefs: { chat: `char:${CHAR_ID}/chat` } }],
    });
    expect(update.mock.calls[0][1]).toMatchObject({
      temperature: null,
      maxTokens: 4000,
      // 思考预算不超过输出上限的一半（见 dialogueLlmParams.thinkingBudgetFor）
      llmExtraBody: { reasoning_effort: 'medium', thinking: { type: 'enabled', budget_tokens: 2000 } },
    });
  });
});

// 回归守卫（T7）：定时类到点也跑情绪评估，副 API 凭据走 credRefs.emotion 那一行。
describe('排程任务带上情绪评估的副 API 引用', () => {
  const EMO_CHAR = { ...CHAR, scheduleFeatureEnabled: true, emotionConfig: { enabled: true } };
  const EMO_API = { ...API, emotionApi: { baseUrl: 'https://eval.example/v1', apiKey: 'sk-eval', model: 'eval-mini' } };

  it('开了情绪评估：任务带 emotion 引用，那一行先登记好', async () => {
    await schedule(undefined, EMO_CHAR, EMO_API);
    expect(scheduledTask().credRefs).toEqual({ chat: `char:${CHAR_ID}/chat`, emotion: `char:${CHAR_ID}/emotion` });
    expect(putRows().find((r: any) => r.credId === `char:${CHAR_ID}/emotion`)?.value)
      .toEqual({ apiUrl: 'https://eval.example/v1/chat/completions', apiKey: 'sk-eval', primaryModel: 'eval-mini' });
  });

  it('没开情绪评估：只带聊天引用', async () => {
    await schedule();
    expect(scheduledTask().credRefs).toEqual({ chat: `char:${CHAR_ID}/chat` });
  });
});

// 定时类的模型名跟即时对话同一条 -thinking 后缀规则：chat 这一行只有定时类在用，后缀就写在这一行。
describe('chat 凭据行的模型名带思考后缀', () => {
  const RELAY = { baseUrl: 'https://relay.example/v1', apiKey: 'k', model: 'claude-sonnet-4' };
  const chatRow = () => putRows().find((r: any) => r.credId === `char:${CHAR_ID}/chat`);

  it('中转 + claude 系 + 开了思考 → 带 -thinking', async () => {
    await schedule(undefined, { ...CHAR, showThinkingChain: true, dialogueApi: RELAY });
    expect(chatRow().value.primaryModel).toBe('claude-sonnet-4-thinking');
  });

  it('没开思考或原生 Anthropic → 保留原模型名', async () => {
    await schedule(undefined, { ...CHAR, dialogueApi: RELAY });
    expect(chatRow().value.primaryModel).toBe('claude-sonnet-4');
    reiClient.putLlmCredentials.mockClear();
    forgetAllCredIds();
    globalConfig.anthropicMessagesSupported = true;
    globalConfig.anthropicMessagesWorkerUrl = globalConfig.workerUrl;
    await schedule(undefined, { ...CHAR, showThinkingChain: true, dialogueApi: { ...RELAY, baseUrl: 'https://api.anthropic.com/v1/messages', apiType: 'anthropic' } });
    expect(chatRow().value.primaryModel).toBe('claude-sonnet-4');
  });
});

// #7 内联凭据（老 Worker）的任务：primaryModel 也带思考后缀，和 llmExtraBody 对齐。
describe('内联凭据任务的模型名', () => {
  const RELAY = { baseUrl: 'https://relay.example/v1', apiKey: 'k', model: 'claude-sonnet-4' };
  it('排程与凭据刷新都写带后缀的模型名', async () => {
    globalConfig.llmCredentialsSupported = false;
    await schedule(undefined, { ...CHAR, showThinkingChain: true, dialogueApi: RELAY });
    expect(scheduledTask().primaryModel).toBe('claude-sonnet-4-thinking');
    const update = vi.spyOn(ActiveMsgClient, 'updatePendingTasksRemote').mockResolvedValue({ updated: 1, failed: [] });
    await ActiveMsgClient.refreshCharPendingAiTaskCredentials({
      char: { ...CHAR, showThinkingChain: true, dialogueApi: RELAY }, apiConfig: API,
      tasks: [{ taskUuid: 'u1', mode: 'auto' } as any], remoteTasks: [{ uuid: 'u1' }],
    });
    expect(update.mock.calls[0][1]).toMatchObject({ primaryModel: 'claude-sonnet-4-thinking' });
  });
});
