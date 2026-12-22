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
  getCharacterAnniversaries: vi.fn(),
  synthesizeSpeech: vi.fn(),
  canSynthesizeSpeech: vi.fn(),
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
vi.mock('../ttsRouter', async (importOriginal) => ({
  ...(await importOriginal<object>()), synthesizeSpeech: mocks.synthesizeSpeech, canSynthesizeSpeech: mocks.canSynthesizeSpeech,
}));
vi.mock('../db', async (importOriginal) => {
  const original = await importOriginal<{ DB: object }>();
  return { ...original, DB: { ...original.DB, getCharacterAnniversaries: mocks.getCharacterAnniversaries } };
});

import { createCustomAppHostData, type CustomAppHostState } from './hostData';
import type { CustomAppModelRequest, CustomAppWriteConfirm } from './hostApi';
import { HostApiError, ModelOutputTruncatedError } from './protocol';
import { createOutputLimitError } from '../outputLimit';
import { localGenPurposeLabel } from '../localGenInterruption';
import { getLocalDateKey } from '../localDate';
import { ContextBuilder } from '../context';

const USER_MARKS = ['小明', 'USER_BIO_MARK', 'PERSONA_APPEARANCE_MARK', 'PERSONA_SUPPLEMENT_MARK', 'IMPRESSION_MARK', 'SCHEDULE_MARK', 'HOLIDAY_MARK', 'HOME_NOTES_MARK'];
const MEMORY_MARKS = ['MONTHLY_MARK', 'DETAIL_MARK', 'INSIGHT_MARK', 'RECALL_MARK', 'PLATE_MARK', 'IMPRESSION_MARK', 'SCHEDULE_MARK'];

const thisMonth = new Date().toISOString().slice(0, 7);
const today = getLocalDateKey();

// 挂载的世界书：前两条在自定义 App 场景里模型可能看到（关键词条目由 App 的消息命中），其余几种都不会进提示词
const WORLDBOOK_VISIBLE = ['WB_CONSTANT_MARK', 'WB_KEYWORD_MARK'];
const WORLDBOOK_HIDDEN = ['WB_SCENE_OFF_MARK', 'WB_DISABLED_MARK', 'WB_BOOK_OFF_MARK', 'WB_NO_KEY_MARK', 'WB_ZERO_MARK'];
const mountedWorldbooks = () => [
  { id: 'wb1', title: '常驻', content: 'WB_CONSTANT_MARK', category: '设定集', group: '大组', position: 1, order: 10 },
  { id: 'wb2', title: '暗号', content: 'WB_KEYWORD_MARK', category: '设定集', key: ['APP_MESSAGE'], constant: false, position: 4, depth: 2, order: 20 },
  { id: 'wb3', title: '只在私聊', content: 'WB_SCENE_OFF_MARK', category: '设定集', scenes: ['chat.private'] },
  { id: 'wb4', title: '停用的', content: 'WB_DISABLED_MARK', category: '设定集', disable: true },
  { id: 'wb5', title: '整本关了', content: 'WB_BOOK_OFF_MARK', category: '旧书', bookDisabled: true },
  { id: 'wb6', title: '没关键词', content: 'WB_NO_KEY_MARK', category: '设定集', key: [], constant: false },
  { id: 'wb7', title: '概率为零', content: 'WB_ZERO_MARK', category: '设定集', useProbability: true, probability: 0 },
];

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
  mountedWorldbooks: mountedWorldbooks(),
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
  // 今天的纪念日，带约定和角色的留言
  mocks.getCharacterAnniversaries.mockResolvedValue([{
    id: 'a1', title: 'ANNIV_MARK', date: today, kind: 'once', charId: 'c1', aiThought: 'THOUGHT_MARK',
    appointment: { time: '19:00', place: 'APPOINTMENT_MARK' }, proposedAppointment: { time: '20:00', place: 'PROPOSED_MARK' },
  }]);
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

  it('挂载的世界书随挑角色给出：自定义 App 场景允许的进提示词，场景关掉、单条停用、整本关闭、永远触发不了的不进', async () => {
    await host().generate(request({ characterId: 'c1' }));
    const text = sentText();
    for (const mark of WORLDBOOK_VISIBLE) expect(text).toContain(mark);
    for (const mark of WORLDBOOK_HIDDEN) expect(text).not.toContain(mark);
  });

  it('纪念日不进自定义 App 场景的提示词（只有私聊带今日纪念日），没有 calendar.read 也读不到', async () => {
    await host().generate(request({ characterId: 'c1', includeUserProfile: true, includeMemory: true }));
    for (const mark of ['ANNIV_MARK', 'APPOINTMENT_MARK', 'PROPOSED_MARK', 'THOUGHT_MARK']) expect(sentText()).not.toContain(mark);
    // 证明样本本身有效：私聊场景会带上今天的纪念日
    const privateChat = await ContextBuilder.buildCharacterRequest({ scene: 'chat.private', char: character(), user }, [{ role: 'user', content: 'hi' }]);
    expect(JSON.stringify(privateChat)).toContain('ANNIV_MARK');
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

  it('输出上限跟随对话 API 的设置，App 只能要得更少', async () => {
    // 没设时按 8000，App 不传就用它
    await host().generate(request({ maxTokens: undefined }));
    expect(sentBody().max_tokens).toBe(8000);
    state.apiConfig = { ...state.apiConfig, maxTokens: 12000 };
    await host().generate(request({ maxTokens: undefined }));
    expect(sentBody().max_tokens).toBe(12000);
    await host().generate(request({ maxTokens: 999_999 }));
    expect(sentBody().max_tokens).toBe(12000);
    await host().generate(request({ maxTokens: 300 }));
    expect(sentBody().max_tokens).toBe(300);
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
    expect(text).toContain('在与「阿澄」的私聊中，以「阿澄」的名义发送一条消息');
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

  // 公共层认出「达到上限、没写出正文」后抛带标记的错误，这里只认这个标记，不自己再比结束原因
  it('达到输出上限没写出正文：判断单独认出来，App 的 generate 拿到 output_limit', async () => {
    mocks.safeFetchJson.mockRejectedValueOnce(createOutputLimitError({ finishReason: 'length', maxTokens: 8000 }));
    await expect(host().judgeWrite(confirm(), new AbortController().signal)).rejects.toBeInstanceOf(ModelOutputTruncatedError);
    mocks.safeFetchJson.mockRejectedValueOnce(createOutputLimitError({ finishReason: 'max_tokens' }));
    const error = await host().generate(request()).catch((e: unknown) => e);
    expect(error).toEqual(new HostApiError('output_limit'));
    expect((error as Error).message).toBe('output_limit');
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
    expect(await host().character('c1')).toEqual({ id: 'c1', name: '阿澄', avatar: 'data:image/png;base64,QQ==', persona: '角色设定正文', timeZone: null });
    for (const avatar of ['data:image/svg+xml,<svg/>', 'https://example.com/a.png', '/avatars/a.png', '🐱', 'blob:https://x/1']) {
      state.characters[0].avatar = avatar;
      expect((await host().character('c1'))?.avatar).toBe('');
    }
    mocks.resolveRefToDataUrl.mockRejectedValueOnce(new Error('missing'));
    state.characters[0].avatar = 'blobref:gone';
    expect((await host().character('c1'))?.avatar).toBe('');
    expect(await host().character('nope')).toBeNull();
  });

  it('timeZone：开了自定义时区给 IANA 名，没开或没填是 null', async () => {
    Object.assign(state.characters[0], { customTimezoneEnabled: true, customTimezone: 'Asia/Tokyo' });
    expect((await host().character('c1'))?.timeZone).toBe('Asia/Tokyo');
    Object.assign(state.characters[0], { customTimezoneEnabled: false });
    expect((await host().character('c1'))?.timeZone).toBeNull();
    Object.assign(state.characters[0], { customTimezoneEnabled: true, customTimezone: '' });
    expect((await host().character('c1'))?.timeZone).toBeNull();
  });
});

describe('worldbookEntries', () => {
  it('和以角色身份生成时可能带上的条目一致，只给书名、标题、关键词、常驻和正文', async () => {
    const entries = await host().worldbookEntries('c1');
    expect(entries).toEqual([
      { book: '设定集', title: '常驻', keywords: [], constant: true, content: 'WB_CONSTANT_MARK' },
      { book: '设定集', title: '暗号', keywords: ['APP_MESSAGE'], constant: false, content: 'WB_KEYWORD_MARK' },
    ]);
    expect(entries.map((entry) => entry.content)).toEqual(WORLDBOOK_VISIBLE);
    const text = JSON.stringify(entries);
    for (const mark of WORLDBOOK_HIDDEN) expect(text).not.toContain(mark);
    expect(text).not.toMatch(/wb\d|大组|position|depth|order/);
  });

  it('宏不展开（展开要用用户名字）；找不到角色抛 character_not_granted', async () => {
    state.characters[0].mountedWorldbooks = [{ id: 'wb1', title: '称呼', content: '{{char}}叫{{user}}小名', category: '设定集' }];
    expect((await host().worldbookEntries('c1'))[0].content).toBe('{{char}}叫{{user}}小名');
    await expect(host().worldbookEntries('nope')).rejects.toMatchObject({ code: 'character_not_granted' });
  });
});

describe('日度记忆和月度总结', () => {
  beforeEach(() => {
    state.characters[0].memories = [
      { id: 'm1', date: '2025-03-02', summary: '三月二日', mood: 'calm' },
      { id: 'm2', date: '2024/3/5', summary: '旧写法的日期', mood: 'palace', palaceMemoryId: 'NODE_SECRET' },
      { id: 'm3', date: '2025年1月9日', summary: '一月九日', initiatedBy: { appId: 'x', purposeId: 'y', writeId: 'WRITE_SECRET' } },
    ];
    state.characters[0].refinedMemories = { '2025-02': '二月总结', '2024-12': '十二月总结' };
  });

  it('日度记忆旧的在前，日期规整成 YYYY-MM-DD，只给日期和正文', async () => {
    const daily = await host().dailyMemories('c1');
    expect(daily).toEqual([
      { date: '2024-03-05', content: '旧写法的日期' },
      { date: '2025-01-09', content: '一月九日' },
      { date: '2025-03-02', content: '三月二日' },
    ]);
    expect(JSON.stringify(daily)).not.toMatch(/NODE_SECRET|WRITE_SECRET|palace|calm|m\d/);
  });

  it('from、to 含两端，只给一头也行', async () => {
    expect((await host().dailyMemories('c1', '2025-01-09', '2025-03-01')).map((item) => item.date)).toEqual(['2025-01-09']);
    expect((await host().dailyMemories('c1', '2025-01-10')).map((item) => item.date)).toEqual(['2025-03-02']);
    expect((await host().dailyMemories('c1', undefined, '2024-03-05')).map((item) => item.date)).toEqual(['2024-03-05']);
  });

  it('月度总结旧的在前；找不到角色抛 character_not_granted', async () => {
    expect(await host().monthlyMemories('c1')).toEqual([{ month: '2024-12', content: '十二月总结' }, { month: '2025-02', content: '二月总结' }]);
    await expect(host().dailyMemories('nope')).rejects.toMatchObject({ code: 'character_not_granted' });
    await expect(host().monthlyMemories('nope')).rejects.toMatchObject({ code: 'character_not_granted' });
  });
});

describe('impression', () => {
  it('拼成提示词里那几行；没有印象时是 null', async () => {
    const text = await host().impression('c1');
    expect(text).toContain('- 核心评价: IMPRESSION_MARK');
    state.characters[0].impression = undefined;
    expect(await host().impression('c1')).toBeNull();
    await expect(host().impression('nope')).rejects.toMatchObject({ code: 'character_not_granted' });
  });
});

describe('anniversaries', () => {
  it('只给标题和日期，约定和角色的留言不给', async () => {
    const list = await host().anniversaries('c1');
    expect(list).toEqual([{ title: 'ANNIV_MARK', date: today }]);
    expect(mocks.getCharacterAnniversaries).toHaveBeenCalledWith('c1');
    await expect(host().anniversaries('nope')).rejects.toMatchObject({ code: 'character_not_granted' });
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

describe('识图和语音合成由宿主代发', () => {
  const SECRET = 'sk-VISION-SECRET';
  const vision = { id: 'look', label: '看图', trigger: 'user' as const, kind: 'vision' as const };
  const image = 'data:image/png;base64,AAAA';
  beforeEach(() => {
    state.apiConfig = { ...state.apiConfig, visionApi: { enabled: true, baseUrl: 'https://vision.example.com/v1', apiKey: SECRET, model: 'eye-1' } } as CustomAppHostState['apiConfig'];
  });

  it('用用户的识图 API 发，带上 App 的提问，记在这个 App 名下', async () => {
    mocks.safeFetchJson.mockResolvedValueOnce({ choices: [{ message: { content: '  一只猫  ' } }] });
    expect(host().hasVisionApi()).toBe(true);
    await expect(host().describeImage({ purpose: vision, image, prompt: '图里有什么动物？', signal: new AbortController().signal })).resolves.toBe('一只猫');
    const [url, init, , , meta] = mocks.safeFetchJson.mock.calls.at(-1)!;
    expect(url).toBe('https://vision.example.com/v1/chat/completions');
    expect(JSON.parse(init.body).messages[0].content).toEqual([
      { type: 'text', text: '图里有什么动物？' },
      { type: 'image_url', image_url: { url: image } },
    ]);
    expect(meta).toMatchObject({ appId: 'custom-app', appName: '小测验（自定义 App）', purpose: '自定义 App · 看图' });
  });

  it('没配识图 API 时 hasVisionApi 为假，硬发报 no_api', async () => {
    state.apiConfig = { ...state.apiConfig, visionApi: { enabled: false, baseUrl: '', apiKey: '', model: '' } } as CustomAppHostState['apiConfig'];
    expect(host().hasVisionApi()).toBe(false);
    await expect(host().describeImage({ purpose: vision, image, signal: new AbortController().signal })).rejects.toThrow('no_api');
  });

  it('请求失败只报 model_failed，凭据和报错原文不外漏；达到输出上限报 output_limit', async () => {
    mocks.safeFetchJson.mockRejectedValueOnce(new Error(`401 invalid key ${SECRET}`));
    const failed = await host().describeImage({ purpose: vision, image, signal: new AbortController().signal }).catch((error) => error);
    expect(failed).toBeInstanceOf(HostApiError);
    expect(failed.message).toBe('model_failed');
    expect(JSON.stringify(failed)).not.toContain(SECRET);
    mocks.safeFetchJson.mockRejectedValueOnce(createOutputLimitError({ maxTokens: 4000, fixed: true }));
    await expect(host().describeImage({ purpose: vision, image, signal: new AbortController().signal })).rejects.toBeInstanceOf(ModelOutputTruncatedError);
  });

  it('语音合成用角色的音色，失败只报 model_failed，服务商报错不外漏', async () => {
    mocks.canSynthesizeSpeech.mockReturnValue(true);
    mocks.synthesizeSpeech.mockResolvedValueOnce('blob:voice');
    expect(host().canSpeak('c1')).toBe(true);
    expect(host().canSpeak('gone')).toBe(false);
    await expect(host().synthesizeSpeech({ characterId: 'c1', text: '晚安', signal: new AbortController().signal })).resolves.toBe('blob:voice');
    expect(mocks.synthesizeSpeech.mock.calls[0][1]).toMatchObject({ id: 'c1' });
    mocks.synthesizeSpeech.mockRejectedValueOnce(new Error(`MiniMax key ${SECRET} invalid`));
    const failed = await host().synthesizeSpeech({ characterId: 'c1', text: '晚安', signal: new AbortController().signal }).catch((error) => error);
    expect(failed).toBeInstanceOf(HostApiError);
    expect(failed.message).toBe('model_failed');
    mocks.canSynthesizeSpeech.mockReturnValue(false);
    await expect(host().synthesizeSpeech({ characterId: 'c1', text: '晚安', signal: new AbortController().signal })).rejects.toThrow('unavailable');
  });
});
