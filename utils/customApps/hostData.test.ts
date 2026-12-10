// 防外泄的回归守卫：以角色身份生成时提示词不超出授权、读私聊不带出图片数据。
// buildCharacterRequest 用真的：以后 renderCoreContext 新加了用户或记忆数据而这里没跟上，这些测试会挂。
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, Message, UserProfile } from '../../types';

const mocks = vi.hoisted(() => ({
  safeFetchJson: vi.fn(),
  injectMemoryPalace: vi.fn(),
  getById: vi.fn(),
  loadCharacterContextMessages: vi.fn(),
  resolveRefToDataUrl: vi.fn(),
  getDailyScheduleForChar: vi.fn(),
  getCachedUserHolidayReminder: vi.fn(),
}));

vi.mock('../safeApi', async (importOriginal) => ({ ...(await importOriginal<object>()), safeFetchJson: mocks.safeFetchJson }));
vi.mock('../memoryPalace/pipeline', async (importOriginal) => ({ ...(await importOriginal<object>()), injectMemoryPalace: mocks.injectMemoryPalace }));
vi.mock('../memoryPalace/db', async (importOriginal) => {
  const original = await importOriginal<{ MemoryNodeDB: object }>();
  return { ...original, MemoryNodeDB: { ...original.MemoryNodeDB, getById: mocks.getById } };
});
vi.mock('../chatContextRange', async (importOriginal) => ({ ...(await importOriginal<object>()), loadCharacterContextMessages: mocks.loadCharacterContextMessages }));
vi.mock('../blobRef', async (importOriginal) => ({ ...(await importOriginal<object>()), resolveRefToDataUrl: mocks.resolveRefToDataUrl }));
vi.mock('../userHolidays', async (importOriginal) => ({ ...(await importOriginal<object>()), getCachedUserHolidayReminder: mocks.getCachedUserHolidayReminder }));
vi.mock('../dailySchedule', async (importOriginal) => ({ ...(await importOriginal<object>()), getDailyScheduleForChar: mocks.getDailyScheduleForChar }));

import { createCustomAppHostData, type CustomAppHostState } from './hostData';
import type { CustomAppModelRequest, CustomAppWriteConfirm } from './hostApi';
import { HostApiError, ModelOutputTruncatedError } from './protocol';
import { localGenPurposeLabel } from '../localGenInterruption';

const USER_MARKS = ['小明', 'USER_BIO_MARK', 'PERSONA_APPEARANCE_MARK', 'PERSONA_SUPPLEMENT_MARK', 'IMPRESSION_MARK', 'SCHEDULE_MARK', 'HOLIDAY_MARK', 'HOME_NOTES_MARK'];
const MEMORY_MARKS = ['MONTHLY_MARK', 'DETAIL_MARK', 'INSIGHT_MARK', 'RECALL_MARK', 'PLATE_MARK', 'IMPRESSION_MARK', 'SCHEDULE_MARK'];

const thisMonth = new Date().toISOString().slice(0, 7);
const character = (): CharacterProfile => ({
  id: 'c1', name: '阿澄', avatar: 'blobref:avatar1', description: '', systemPrompt: '角色设定正文',
  userPersona: { name: '小明同学', appearance: 'PERSONA_APPEARANCE_MARK', supplement: 'PERSONA_SUPPLEMENT_MARK' },
  homeDefinition: { kind: 'real', notes: 'HOME_NOTES_MARK' },
  impression: { personality_core: { summary: 'IMPRESSION_MARK', interaction_style: '', observed_traits: [] } },
  memories: [{ id: 'm1', date: `${thisMonth}-01`, summary: 'DETAIL_MARK', mood: 'calm' }],
  refinedMemories: { '2025-01': 'MONTHLY_MARK' },
  activeMemoryMonths: [thisMonth],
  selfInsights: ['INSIGHT_MARK'],
  memoryPalaceEnabled: true,
  memoryPalaceInjection: 'STALE_RECALL_MARK',
  roomPlatesInjection: 'STALE_PLATE_MARK',
  scheduleFeatureEnabled: true,
} as unknown as CharacterProfile);

const user: UserProfile = { name: '小明', avatar: '', bio: 'USER_BIO_MARK' };
let state: CustomAppHostState;
const host = (source: 'file' | 'reviewed' = 'file') => createCustomAppHostData({ id: 'demo', name: '小测验', source }, () => state);

const request = (extra: Partial<CustomAppModelRequest> = {}): CustomAppModelRequest => ({
  purpose: { id: 'ask', label: '出题', trigger: 'user' },
  system: 'APP_SYSTEM',
  messages: [{ role: 'user', content: 'APP_MESSAGE' }],
  maxTokens: 300,
  includeUserProfile: false,
  includeMemory: false,
  signal: new AbortController().signal,
  ...extra,
});

const sentBody = () => JSON.parse(mocks.safeFetchJson.mock.calls.at(-1)![1].body);
const sentText = () => mocks.safeFetchJson.mock.calls.at(-1)![1].body as string;

beforeEach(() => {
  vi.clearAllMocks();
  state = {
    characters: [character()],
    userProfile: user,
    apiConfig: { baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'model-x' } as CustomAppHostState['apiConfig'],
    apiPresets: [],
  };
  mocks.safeFetchJson.mockResolvedValue({ choices: [{ message: { content: '模型回复' } }] });
  mocks.injectMemoryPalace.mockImplementation(async (char: CharacterProfile) => {
    char.memoryPalaceInjection = 'RECALL_MARK';
    char.roomPlatesInjection = 'PLATE_MARK';
    return { outcome: 'success' };
  });
  // 节日提醒会带出用户所在地区
  mocks.getCachedUserHolidayReminder.mockReturnValue('HOLIDAY_MARK');
  mocks.getDailyScheduleForChar.mockResolvedValue({
    id: 'c1_today', charId: 'c1', date: 'today', generatedAt: 0, slots: [{ startTime: '00:00', activity: 'SCHEDULE_MARK' }],
  });
});

describe('以角色身份生成', () => {
  it('没有 user.profile 授权：不带用户名字、人设、角色专属用户资料、印象', async () => {
    await host().generate(request({ characterId: 'c1', includeMemory: true }));
    const text = sentText();
    for (const mark of USER_MARKS) expect(text).not.toContain(mark);
    expect(text).toContain('角色设定正文');
    // 家园只去掉用户写的补充设定，「有个家园」这层背景还在
    expect(text).toContain('你们的家园');
    expect(mocks.injectMemoryPalace.mock.calls[0][3]).toBe('用户');
  });

  it('没有 memory.recall 授权：不带月度总结、详细记忆、自我认知、召回、门牌，也不跑召回', async () => {
    await host().generate(request({ characterId: 'c1', includeUserProfile: true }));
    const text = sentText();
    for (const mark of [...MEMORY_MARKS, 'STALE_RECALL_MARK', 'STALE_PLATE_MARK']) expect(text).not.toContain(mark);
    expect(mocks.injectMemoryPalace).not.toHaveBeenCalled();
    expect(text).toContain('小明');
  });

  it('两项都有时这些内容都在（证明上面不是因为压根没拼进去才过的）', async () => {
    await host().generate(request({ characterId: 'c1', includeUserProfile: true, includeMemory: true }));
    const text = sentText();
    for (const mark of [...USER_MARKS, ...MEMORY_MARKS]) expect(text).toContain(mark);
    // 召回在副本上跑，查询用最后一条用户消息
    expect(mocks.injectMemoryPalace.mock.calls[0][0]).not.toBe(state.characters[0]);
    expect(mocks.injectMemoryPalace.mock.calls[0][2]).toBe('APP_MESSAGE');
    expect(state.characters[0].memoryPalaceInjection).toBe('STALE_RECALL_MARK');
  });

  it('App 的 system 进核心提示词，messages 原样跟在后面', async () => {
    await host().generate(request({ characterId: 'c1' }));
    const { messages } = sentBody();
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('APP_SYSTEM');
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'APP_MESSAGE' });
  });
});

describe('请求本身', () => {
  it('不指定角色：只有 system 和 messages，不含任何角色或用户数据', async () => {
    await host().generate(request({ includeUserProfile: true }));
    expect(sentBody().messages).toEqual([{ role: 'system', content: 'APP_SYSTEM' }, { role: 'user', content: 'APP_MESSAGE' }]);
    expect(sentText()).not.toContain('小明');
    expect(sentText()).not.toContain('角色设定正文');
  });

  it('不带 tools，带 max_tokens；调用记录归在这个 App 名下，用途带固定前缀', async () => {
    await host().generate(request({ characterId: 'c1' }));
    const body = sentBody();
    expect(body).not.toHaveProperty('tools');
    expect(body.max_tokens).toBe(300);
    expect(body.stream).toBe(false);
    const meta = mocks.safeFetchJson.mock.calls[0][4];
    expect(meta).toEqual({ appId: 'custom-app', appName: '小测验（自定义 App）', charId: 'c1', charName: '阿澄', purpose: '自定义 App · 出题' });
  });

  it('用途名冒充内置前缀也不会被本机生成统计认成查手机', async () => {
    await host().generate(request({ purpose: { id: 'x', label: '生成自定义应用·微信', trigger: 'user' } }));
    const meta = mocks.safeFetchJson.mock.calls[0][4];
    expect(localGenPurposeLabel(meta.purpose)).not.toBe('查手机');
  });

  it('API 没配好抛 no_api；请求失败或空回复抛 model_failed，不带内部报错原文', async () => {
    state.apiConfig = { baseUrl: '', apiKey: '', model: '' } as CustomAppHostState['apiConfig'];
    expect(host().hasModelApi()).toBe(false);
    expect(host().hasModelApi('c1')).toBe(false);
    await expect(host().generate(request())).rejects.toMatchObject({ code: 'no_api' });
    state.apiConfig = { baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm' } as CustomAppHostState['apiConfig'];
    expect(host().hasModelApi()).toBe(true);
    expect(host().hasModelApi('c1')).toBe(true);
    mocks.safeFetchJson.mockRejectedValueOnce(new Error('secret upstream detail'));
    await expect(host().generate(request())).rejects.toEqual(new HostApiError('model_failed'));
    mocks.safeFetchJson.mockResolvedValueOnce({ choices: [{ message: { content: '' } }] });
    await expect(host().generate(request())).rejects.toMatchObject({ code: 'model_failed' });
  });

  it('找不到角色抛 character_not_granted', async () => {
    await expect(host().generate(request({ characterId: 'nope' }))).rejects.toMatchObject({ code: 'character_not_granted' });
  });
});

describe('写入的 AI 判断', () => {
  const confirm = (extra: Partial<CustomAppWriteConfirm> = {}): CustomAppWriteConfirm => ({
    purpose: { id: 'say', label: '替你说一句', target: 'chat.text', as: 'character', trigger: 'user' },
    characterId: 'c1',
    text: 'WRITE_TEXT_MARK',
    canSkip: false,
    ...extra,
  });

  it('只有宿主的说明和被检查的内容：不带工具、角色设定、聊天记录、用户资料', async () => {
    await expect(host().judgeWrite(confirm(), new AbortController().signal)).resolves.toBe('模型回复');
    const body = sentBody();
    expect(body).not.toHaveProperty('tools');
    // 输出上限跟用户对话 API 的设置走（没设是 8000），不另设更小的：带思考的模型会把小上限花在思考上，正文为空
    expect(body.max_tokens).toBe(8000);
    expect(body.stream).toBe(false);
    expect(body.messages.map((message: { role: string }) => message.role)).toEqual(['system', 'user']);
    const text = sentText();
    expect(text).toContain('WRITE_TEXT_MARK');
    // 目标说明由宿主拼，带角色名字
    expect(text).toContain('往与「阿澄」的私聊里，以「阿澄」的名义发一条消息');
    for (const mark of ['角色设定正文', ...USER_MARKS, ...MEMORY_MARKS]) expect(text).not.toContain(mark);
    expect(mocks.loadCharacterContextMessages).not.toHaveBeenCalled();
    expect(mocks.injectMemoryPalace).not.toHaveBeenCalled();
  });

  it('说明里的审核状态按 App 的来源：文件导入的说没经过审核，过审的不说', async () => {
    await host('file').judgeWrite(confirm(), new AbortController().signal);
    expect(sentText()).toContain('没有经过审核');
    await host('reviewed').judgeWrite(confirm(), new AbortController().signal);
    expect(sentText()).not.toContain('没有经过审核');
  });

  it('调用记录归在这个 App 名下，用途固定，不挂角色', async () => {
    await host().judgeWrite(confirm(), new AbortController().signal);
    expect(mocks.safeFetchJson.mock.calls[0][4]).toEqual({ appId: 'custom-app', appName: '小测验（自定义 App）', purpose: '自定义 App · 判断写入内容' });
  });

  it('接口解析和不指定角色的 generate 同一套：角色有自己的默认 API 也走全局的', async () => {
    state.characters[0].dialogueApi = { baseUrl: 'https://char.example.com/v1', apiKey: 'ck', model: 'char-model' } as CharacterProfile['dialogueApi'];
    await host().generate(request());
    const generateUrl = mocks.safeFetchJson.mock.calls.at(-1)![0];
    await host().judgeWrite(confirm(), new AbortController().signal);
    expect(mocks.safeFetchJson.mock.calls.at(-1)![0]).toBe(generateUrl);
    expect(sentBody().model).toBe('model-x');
  });

  it('HTML 卡片带上角色读到的文字和图片地址', async () => {
    await host().judgeWrite(confirm({
      purpose: { id: 'card', label: '发卡片', target: 'chat.html', as: 'character', trigger: 'user' },
      text: '<div>卡片</div>',
      card: { textPreview: 'PREVIEW_MARK', imageUrls: ['https://cdn.example/a.png'], removed: 0 },
    }), new AbortController().signal);
    expect(sentText()).toContain('PREVIEW_MARK');
    expect(sentText()).toContain('https://cdn.example/a.png');
  });

  it('没配接口时不可用；请求失败或空回复抛错，中止信号传给请求', async () => {
    state.apiConfig = { baseUrl: '', apiKey: '', model: '' } as CustomAppHostState['apiConfig'];
    expect(host().hasModelApi()).toBe(false);
    await expect(host().judgeWrite(confirm(), new AbortController().signal)).rejects.toMatchObject({ code: 'no_api' });
    expect(mocks.safeFetchJson).not.toHaveBeenCalled();
    state.apiConfig = { baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm' } as CustomAppHostState['apiConfig'];
    mocks.safeFetchJson.mockRejectedValueOnce(new Error('aborted'));
    const controller = new AbortController();
    await expect(host().judgeWrite(confirm(), controller.signal)).rejects.toMatchObject({ code: 'model_failed' });
    expect(mocks.safeFetchJson.mock.calls.at(-1)![1].signal).toBe(controller.signal);
    mocks.safeFetchJson.mockResolvedValueOnce({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] });
    const empty = await host().judgeWrite(confirm(), new AbortController().signal).catch((error: unknown) => error);
    expect(empty).toMatchObject({ code: 'model_failed' });
    expect(empty).not.toBeInstanceOf(ModelOutputTruncatedError);
  });

  it('空回复且结束原因是达到输出上限：单独认出来；对 App 的 generate 照旧是 model_failed', async () => {
    const truncated = { choices: [{ message: { content: '', reasoning_content: '想了很久' }, finish_reason: 'length' }] };
    mocks.safeFetchJson.mockResolvedValueOnce(truncated);
    await expect(host().judgeWrite(confirm(), new AbortController().signal)).rejects.toBeInstanceOf(ModelOutputTruncatedError);
    mocks.safeFetchJson.mockResolvedValueOnce(truncated);
    await expect(host().generate(request())).rejects.toMatchObject({ code: 'model_failed' });
    mocks.safeFetchJson.mockResolvedValueOnce({ choices: [{ message: { content: '' }, finish_reason: 'max_tokens' }] });
    await expect(host().judgeWrite(confirm(), new AbortController().signal)).rejects.toBeInstanceOf(ModelOutputTruncatedError);
    // 有正文时被截断照常返回
    mocks.safeFetchJson.mockResolvedValueOnce({ choices: [{ message: { content: '半句' }, finish_reason: 'length' }] });
    await expect(host().judgeWrite(confirm(), new AbortController().signal)).resolves.toBe('半句');
  });
});

describe('recentChat', () => {
  const message = (id: number, extra: Partial<Message>): Message => ({
    id, charId: 'c1', role: 'user', type: 'text', content: `第${id}条`, timestamp: id, ...extra,
  } as Message);

  it('只给私聊、按条数截取、非文字变占位、切掉译文、没有图片令牌和内嵌数据、不出现真实用户名', async () => {
    mocks.loadCharacterContextMessages.mockResolvedValue([
      message(1, {}),
      message(2, { content: '你好%%BILINGUAL%%hello' }),
      message(3, { role: 'assistant', type: 'image', content: 'blobref:abc123' }),
      message(4, { content: 'data:image/png;base64,AAAA' }),
      message(5, { role: 'assistant', content: '看这个 blobref:abc123 和 data:image/png;base64,BBBB 呀' }),
      message(6, { type: 'interaction', content: '' }),
      message(7, { content: '见面', metadata: { source: 'date' } }),
      message(8, { content: '通话', metadata: { source: 'call' } }),
      message(9, { content: '群聊', groupId: 'g1' }),
      message(10, { role: 'system', content: '系统' }),
    ]);
    const result = await host().recentChat('c1', 5);
    expect(result).toEqual([
      { role: 'user', text: '你好', time: 2 },
      { role: 'character', text: '[图片]', time: 3 },
      { role: 'user', text: '[图片]', time: 4 },
      { role: 'character', text: '看这个 [图片] 和 [图片] 呀', time: 5 },
      { role: 'user', text: '[系统: 用户戳了阿澄一下]', time: 6 },
    ]);
    const text = JSON.stringify(result);
    expect(text).not.toMatch(/blobref:|data:|小明|hello/);
  });

  it('卡片里存着的用户名也换成占位', async () => {
    mocks.loadCharacterContextMessages.mockResolvedValue([
      message(1, { type: 'trpg_card', content: '', metadata: { trpg: { gameTitle: '古堡', userName: '小明', excerpt: [{ speaker: '主持人', text: '门开了' }] } } }),
      message(2, { type: 'novel_card', content: '', metadata: { novel: { bookTitle: '夏夜', userName: '小明', chapters: [{ index: 1, summary: '开头' }] } } }),
    ] as Message[]);
    const text = JSON.stringify(await host().recentChat('c1', 5));
    expect(text).toContain('古堡');
    expect(text).toContain('夏夜');
    expect(text).not.toContain('小明');
  });

  it('找不到角色抛 character_not_granted', async () => {
    await expect(host().recentChat('nope', 5)).rejects.toMatchObject({ code: 'character_not_granted' });
  });
});

describe('character', () => {
  it('persona 是核心设定；头像只给允许的 data 图片，其余空串', async () => {
    mocks.resolveRefToDataUrl.mockImplementation(async (value: string) => (value.startsWith('blobref:') ? 'data:image/png;base64,QQ==' : value));
    expect(await host().character('c1')).toEqual({ id: 'c1', name: '阿澄', avatar: 'data:image/png;base64,QQ==', persona: '角色设定正文' });
    for (const avatar of ['data:image/svg+xml,<svg/>', 'https://example.com/a.png', '/avatars/a.png', '🐱', 'blob:https://x/1']) {
      state.characters[0].avatar = avatar;
      expect((await host().character('c1'))?.avatar).toBe('');
    }
    mocks.resolveRefToDataUrl.mockRejectedValueOnce(new Error('missing'));
    state.characters[0].avatar = 'blobref:gone';
    expect((await host().character('c1'))?.avatar).toBe('');
    expect(await host().character('nope')).toBeNull();
  });
});

describe('recallMemory', () => {
  it('在副本上跑、按回执取正文；原角色对象不被改', async () => {
    mocks.injectMemoryPalace.mockImplementation(async (char: CharacterProfile, _messages, _query, _userName, trace) => {
      char.memoryPalaceInjection = 'RECALL_MARK';
      trace.onRecallReceipt(['n1', 'missing', 'n2']);
      return { outcome: 'success' };
    });
    mocks.getById.mockImplementation(async (id: string) => (id === 'missing' ? undefined : { id, content: `记忆${id}` }));
    expect(await host().recallMemory('c1', '上次去哪了')).toEqual(['记忆n1', '记忆n2']);
    const [copy, recent, query, userName, trace] = mocks.injectMemoryPalace.mock.calls[0];
    expect(copy).not.toBe(state.characters[0]);
    expect(recent).toEqual([]);
    expect(query).toBe('上次去哪了');
    expect(userName).toBe('用户');
    expect(trace.entryPoint).toBe('direct');
    expect(state.characters[0].memoryPalaceInjection).toBe('STALE_RECALL_MARK');
  });

  it('宫殿没开或没配向量时抛 unavailable，出错抛 internal_error，空结果给空数组', async () => {
    mocks.injectMemoryPalace.mockResolvedValueOnce({ outcome: 'skipped_palace_disabled' });
    await expect(host().recallMemory('c1', 'q')).rejects.toMatchObject({ code: 'unavailable' });
    mocks.injectMemoryPalace.mockResolvedValueOnce({ outcome: 'skipped_embedding_unconfigured' });
    await expect(host().recallMemory('c1', 'q')).rejects.toMatchObject({ code: 'unavailable' });
    mocks.injectMemoryPalace.mockResolvedValueOnce({ outcome: 'error' });
    await expect(host().recallMemory('c1', 'q')).rejects.toMatchObject({ code: 'internal_error' });
    mocks.injectMemoryPalace.mockResolvedValueOnce({ outcome: 'empty' });
    expect(await host().recallMemory('c1', 'q')).toEqual([]);
  });
});
