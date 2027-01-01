// @vitest-environment jsdom
// 授权、次数上限和「什么算用户触发」的规则。每条对应 docs/custom-apps.md「开放接口」「调模型」里的一句话。
// 用 jsdom 是为了 HTML 卡片的消毒要用 DOMParser。
import { describe, expect, it, vi } from 'vitest';
import { createCustomAppHost, RESTORE_HELD_GRANTS, type CustomAppCharacterPermission, type CustomAppHostUi, type CustomAppModelRequest, type CustomAppUsageCounts, type CustomAppWriteConfirm, type CustomAppWriteRequest } from './hostApi';
import { HostApiError } from './protocol';
import type { CustomAppAudioData } from './audioData';
import {
  AUDIO_DATA_MAX_LENGTH, MODEL_BATCH_MAX, MEMORY_RECALL_PER_DAY_DEFAULT, MEMORY_RECALL_PER_MINUTE, MODEL_AUTO_PER_DAY_DEFAULT, MODEL_INPUT_MAX_LENGTH,
  MODEL_USER_PER_MINUTE_DEFAULT, SPEECH_TEXT_MAX_LENGTH, VISION_AUTO_PER_DAY_DEFAULT, VISION_IMAGE_MAX_LENGTH, VISION_PROMPT_MAX_LENGTH,
  WRITE_BATCH_MAX,
} from './limits';
import type { CustomAppGrants, CustomAppLaunch, CustomAppManifest, CustomAppModelLimits, CustomAppPermission, CustomAppPickedImage, InstalledCustomApp } from './types';

const ALL: CustomAppPermission[] = ['characters', 'user.profile', 'chat.read', 'memory.recall', 'model'];

function setup(overrides: {
  permissions?: CustomAppPermission[];
  required?: CustomAppPermission[];
  grants?: CustomAppGrants;
  ui?: Partial<CustomAppHostUi>;
  usage?: CustomAppUsageCounts;
  modelLimits?: CustomAppModelLimits;
  source?: InstalledCustomApp['source'];
  launch?: CustomAppLaunch;
  restoreHeldGrants?: () => Promise<CustomAppGrants | null>;
} = {}) {
  const manifest: CustomAppManifest = {
    id: 'test.app', name: '测试', version: '1', author: '小明', description: '', api: 1,
    permissions: overrides.permissions ?? ALL,
    requiredPermissions: overrides.required,
    modelPurposes: [
      { id: 'ask', label: '回答问题', trigger: 'user' },
      { id: 'tick', label: '定时总结', trigger: 'auto' },
      { id: 'look', label: '看图', trigger: 'user', kind: 'vision' },
      { id: 'glance', label: '自动看图', trigger: 'auto', kind: 'vision' },
      { id: 'read', label: '朗读', trigger: 'user', kind: 'speech' },
      { id: 'murmur', label: '自言自语', trigger: 'auto', kind: 'speech' },
    ],
    writePurposes: [
      { id: 'say', label: '替你说一句', target: 'chat.text', as: 'user', trigger: 'user' },
      { id: 'note', label: '角色留言', target: 'chat.text', as: 'character', trigger: 'auto' },
      { id: 'card', label: '发卡片', target: 'chat.html', as: 'character', trigger: 'user' },
      { id: 'palace', label: '存进宫殿', target: 'memory.palace', trigger: 'user' },
    ],
    imageUrls: ['https://cdn.example/ok.png'],
  };
  let saved: CustomAppGrants = overrides.grants ?? {};
  let time = 1_000_000;
  const counts: CustomAppUsageCounts = { auto: 0, user: 0, ...overrides.usage };
  const ui = {
    pickCharacter: vi.fn(async (): Promise<string | null | typeof RESTORE_HELD_GRANTS> => 'c1'),
    pickCharacters: vi.fn(async (): Promise<{ ids: string[]; extra: CustomAppCharacterPermission[] } | null> => ({ ids: ['c2', 'c1'], extra: [] })),
    confirmGrant: vi.fn(async (): Promise<boolean | typeof RESTORE_HELD_GRANTS> => true),
    confirmModel: vi.fn(async (_request: { canSkip?: boolean; batch?: string[] }): Promise<'once' | 'session' | 'always' | 'deny' | 'timeout'> => 'once'),
    pickImage: vi.fn(async (): Promise<CustomAppPickedImage | null> => ({ dataUrl: 'data:image/jpeg;base64,AAAA', width: 10, height: 20 })),
    confirmWrite: vi.fn(async (_request: CustomAppWriteConfirm): Promise<'allow' | 'always' | 'deny' | 'dismissed'> => 'allow'),
    confirmOverLimit: vi.fn(async () => false),
    notifyAutoLimit: vi.fn(),
    setModelBusy: vi.fn(),
    notifyModelFailed: vi.fn(),
    ...overrides.ui,
  };
  const data = {
    character: vi.fn(async (id: string) => (id === 'gone' ? null : { id, name: `角色${id}`, avatar: '', persona: '设定', timeZone: null })),
    userProfile: vi.fn(async () => ({ name: '小明', persona: '人设' })),
    recentChat: vi.fn(async () => [{ role: 'user' as const, text: '你好', time: 1 }]),
    recallMemory: vi.fn(async () => ['一条记忆']),
    dailyMemories: vi.fn(async (_characterId: string, _from?: string, _to?: string) => [{ date: '2025-01-01', content: '那天' }]),
    monthlyMemories: vi.fn(async () => [{ month: '2025-01', content: '一月' }]),
    impression: vi.fn(async (): Promise<string | null> => '印象'),
    worldbookEntries: vi.fn(async () => [{ book: '设定集', title: '常驻', keywords: [], constant: true, content: '正文' }]),
    ownWorldbookEntries: vi.fn(async () => [{ writeId: 'w1', book: '设定集', title: '条目', keywords: [], content: '正文' }]),
    anniversaries: vi.fn(async () => [{ title: '纪念日', date: '2025-01-01' }]),
    hasModelApi: vi.fn((_characterId?: string) => true),
    generate: vi.fn(async (_request: CustomAppModelRequest) => '生成的文字'),
    hasVisionApi: vi.fn(() => true),
    describeImage: vi.fn(async (_request: { image: string; prompt?: string; signal: AbortSignal }) => '一只猫'),
    canSpeak: vi.fn((_characterId: string) => true),
    synthesizeSpeech: vi.fn(async (_request: { characterId: string; text: string; signal: AbortSignal }) => 'blob:voice'),
    checkWrite: vi.fn(async (_target: string, _characterId: string | undefined): Promise<void> => undefined),
    write: vi.fn(async (_request: CustomAppWriteRequest) => 'w1'),
  };
  const storage = { call: vi.fn(async () => 'stored') };
  const audio = {
    speak: vi.fn(async (_url: string) => undefined),
    stopSpeech: vi.fn(),
    play: vi.fn(async (_sound: CustomAppAudioData, _options: { volume: number; loop: boolean }) => 7),
    stop: vi.fn((_id?: number) => undefined),
    dispose: vi.fn(),
  };
  const track = vi.fn();
  const openChat = vi.fn((_characterId: string) => {});
  const host = createCustomAppHost({
    manifest,
    source: overrides.source ?? 'file',
    grants: saved,
    modelLimits: overrides.modelLimits,
    saveGrants: async (next) => { saved = next; },
    storage,
    data,
    ui,
    audio,
    usage: { get: () => ({ ...counts }), add: (kind) => { counts[kind] = (counts[kind] ?? 0) + 1; } },
    track,
    now: () => time,
    ...(overrides.launch ? { launch: overrides.launch } : {}),
    ...(overrides.restoreHeldGrants ? { restoreHeldGrants: overrides.restoreHeldGrants } : {}),
    openChat,
  });
  const call = (method: string, args: unknown[] = [], tap = false, taps?: number) => host.call(method, args, taps === undefined ? { tap } : { tap, taps });
  return { host, call, ui, data, storage, audio, counts, track, openChat, ensureRequired: host.ensureRequired, dispose: host.dispose, grants: () => saved, advance: (ms: number) => { time += ms; } };
}

const generate = (ctx: ReturnType<typeof setup>, request: Record<string, unknown>, tap = false) => ctx.call('model.generate', [request], tap);

describe('路由', () => {
  it('storage.* 原样交给存储', async () => {
    const ctx = setup();
    await expect(ctx.call('storage.get', ['k'])).resolves.toBe('stored');
    expect(ctx.storage.call).toHaveBeenCalledWith('storage.get', ['k']);
  });

  it('名单之外的 method 拒绝', async () => {
    await expect(setup().call('secrets.read')).rejects.toThrow('unknown_method');
  });

  it('manifest 没申请的权限一律拒绝，不弹任何确认', async () => {
    const ctx = setup({ permissions: [] });
    await expect(ctx.call('characters.pick')).rejects.toThrow('permission_not_declared');
    await expect(ctx.call('user.profile')).rejects.toThrow('permission_not_declared');
    await expect(ctx.call('chat.recent', ['c1'])).rejects.toThrow('permission_not_declared');
    await expect(ctx.call('memory.recall', ['c1', '问题'])).rejects.toThrow('permission_not_declared');
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).rejects.toThrow('permission_not_declared');
    expect(ctx.ui.pickCharacter).not.toHaveBeenCalled();
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
  });
});

describe('挑角色', () => {
  it('用户挑了谁就给谁，并记进授权', async () => {
    const ctx = setup();
    await expect(ctx.call('characters.pick')).resolves.toMatchObject({ id: 'c1', name: '角色c1' });
    expect(ctx.grants().characters).toEqual(['c1']);
    await ctx.call('characters.pick');
    expect(ctx.grants().characters).toEqual(['c1']);
  });

  it('用户取消返回 null，不记授权', async () => {
    const ctx = setup({ ui: { pickCharacter: async () => null } });
    await expect(ctx.call('characters.pick')).resolves.toBeNull();
    expect(ctx.grants().characters).toBeUndefined();
  });

  it('选择器开着的时候再调直接拒', async () => {
    let finish!: (id: string) => void;
    const ctx = setup({ ui: { pickCharacter: () => new Promise<string>((resolve) => { finish = resolve; }) } });
    const first = ctx.call('characters.pick');
    await Promise.resolve();
    await expect(ctx.call('characters.pick')).rejects.toThrow('busy');
    finish('c1');
    await expect(first).resolves.toMatchObject({ id: 'c1' });
  });
});

describe('一次挑几个角色', () => {
  const pickMany = (ctx: ReturnType<typeof setup>) => ctx.call('characters.pick', [{ multiple: true }]);

  it('按勾的先后给出数组，全部记进授权；没勾顺带授权的，用到时照旧逐位问', async () => {
    const ctx = setup();
    await expect(pickMany(ctx)).resolves.toMatchObject([{ id: 'c2' }, { id: 'c1' }]);
    expect(ctx.ui.pickCharacters).toHaveBeenCalledWith({ bundle: [], offer: ['chat.read', 'memory.recall'] });
    expect(ctx.ui.pickCharacter).not.toHaveBeenCalled();
    expect(ctx.grants()).toEqual({ characters: ['c2', 'c1'] });
    await ctx.call('chat.recent', ['c1']);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledWith({ permission: 'chat.read', characterId: 'c1' }, false);
  });

  it('勾了的对这几位一起授权，之后不再问；已经给过别的角色的留着', async () => {
    const ctx = setup({ grants: { characters: ['c9'], chatRead: ['c9'] }, ui: { pickCharacters: async () => ({ ids: ['c1', 'c2'], extra: ['chat.read', 'memory.recall'] }) } });
    await pickMany(ctx);
    expect(ctx.grants()).toEqual({ characters: ['c9', 'c1', 'c2'], chatRead: ['c9', 'c1', 'c2'], memoryRecall: ['c1', 'c2'] });
    for (const id of ['c1', 'c2']) {
      await ctx.call('chat.recent', [id]);
      await ctx.call('memory.recall', [id, '问题']);
    }
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
    expect(ctx.track).toHaveBeenCalledWith({ type: 'pick', picked: true, many: { offered: true, extra: true } });
  });

  it('标成必需的跟着角色一起给、不再列成选项；包里没申请的既不列、界面答了也不认', async () => {
    const ctx = setup({
      permissions: ['characters', 'chat.read'], required: ['chat.read'],
      ui: { pickCharacters: vi.fn(async () => ({ ids: ['c1'], extra: ['memory.recall' as const] })) },
    });
    await pickMany(ctx);
    expect(ctx.ui.pickCharacters).toHaveBeenCalledWith({ bundle: ['chat.read'], offer: [] });
    expect(ctx.grants()).toEqual({ characters: ['c1'], chatRead: ['c1'] });
  });

  it('取消、一个都没勾、勾的角色都不在了：返回 null，不记授权，也不算点按', async () => {
    for (const answer of [null, { ids: [], extra: ['chat.read' as const] }, { ids: ['gone'], extra: [] }]) {
      const ctx = setup({ ui: { pickCharacters: async () => answer } });
      await expect(pickMany(ctx)).resolves.toBeNull();
      expect(ctx.grants()).toEqual({});
      await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('not_user_triggered');
    }
  });

  it('和单选共用一个「选择器已开着」；multiple 不是 true 的都是单选', async () => {
    let finish!: (answer: null) => void;
    const ctx = setup({ ui: { pickCharacters: () => new Promise<null>((resolve) => { finish = resolve; }) } });
    const first = pickMany(ctx);
    await Promise.resolve();
    await expect(ctx.call('characters.pick')).rejects.toThrow('busy');
    finish(null);
    await first;
    for (const args of [[], [{ multiple: 1 }], ['x']]) await expect(ctx.call('characters.pick', args)).resolves.toMatchObject({ id: 'c1' });
  });
});

describe('一次问好几位角色的调用', () => {
  const four = ['c1', 'c2', 'c3', 'c4'];
  const grants: CustomAppGrants = { characters: [...four, 'gone'] };
  const confirm = (ctx: ReturnType<typeof setup>, purpose = 'ask', characters: unknown = four, tap = true) => ctx.call('model.confirm', [{ purpose, characters }], tap);
  const ask = (ctx: ReturnType<typeof setup>, character: string, purpose = 'ask') => generate(ctx, { purpose, prompt: 'hi', character });

  it('一颗胶囊问完，每位有一次不再弹、不再要点按的调用，全部算用户触发', async () => {
    const ctx = setup({ grants });
    await expect(confirm(ctx)).resolves.toBeUndefined();
    expect(vi.mocked(ctx.ui.confirmModel).mock.calls).toEqual([[{ purpose: expect.objectContaining({ id: 'ask' }), characterId: undefined, batch: four }]]);
    // 问完不发请求、不计数
    expect(ctx.counts).toEqual({ auto: 0, user: 0 });
    ctx.advance(60_000);
    for (const id of four) await ask(ctx, id);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    expect(ctx.counts).toEqual({ auto: 0, user: 4 });
    // 用完就没了：没有新的点按，再来直接拒
    await expect(ask(ctx, 'c1')).rejects.toThrow('not_user_triggered');
  });

  it('只管问过的那个用途和那几位，失败的也用掉', async () => {
    const ctx = setup({ grants });
    await confirm(ctx, 'ask', ['c1', 'c2']);
    await expect(ask(ctx, 'c3')).rejects.toThrow('not_user_triggered');
    await ask(ctx, 'c1', 'tick');
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(2);
    ctx.data.generate.mockRejectedValueOnce(new HostApiError('model_failed'));
    await expect(ask(ctx, 'c1')).rejects.toThrow('model_failed');
    await expect(ask(ctx, 'c1')).rejects.toThrow('not_user_triggered');
    await expect(ask(ctx, 'c2')).resolves.toBeTruthy();
  });

  it('最多留一批：再问一批时不分用途全部作废，用户拒绝了新的一批也不接着用旧的', async () => {
    const ctx = setup({ grants: { ...grants, modelNoAsk: true } });
    await confirm(ctx, 'ask', ['c1', 'c2']);
    await confirm(ctx, 'tick', ['c3']);
    await expect(ask(ctx, 'c1')).rejects.toThrow('not_user_triggered');
    await ask(ctx, 'c3', 'tick');
    expect(ctx.counts).toEqual({ auto: 0, user: 1 });

    const denied = setup({ grants });
    await confirm(denied, 'ask', ['c1', 'c2']);
    denied.ui.confirmModel.mockResolvedValueOnce('deny');
    await expect(confirm(denied, 'ask', ['c1', 'c2'])).rejects.toThrow('denied');
    await expect(ask(denied, 'c1')).rejects.toThrow('not_user_triggered');
  });

  it('要有点按：手动用途没有点按直接拒，自动用途照问、之后算自动触发；一次点按不能既问一批又另调一次', async () => {
    const ctx = setup({ grants });
    await expect(confirm(ctx, 'ask', four, false)).rejects.toThrow('not_user_triggered');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    await confirm(ctx, 'tick', ['c1', 'c2'], false);
    await ask(ctx, 'c1', 'tick');
    expect(ctx.counts).toEqual({ auto: 1, user: 0 });
    // 挑角色那一下的点按被这一批用掉
    await ctx.call('characters.pick');
    await confirm(ctx, 'ask', ['c1'], false);
    await expect(ask(ctx, 'c2')).rejects.toThrow('not_user_triggered');
  });

  it('拒绝和超时：抛 denied，一次都不放行；自动用途这次运行里不再问这几位', async () => {
    for (const answer of ['deny', 'timeout'] as const) {
      const ctx = setup({ grants, ui: { confirmModel: vi.fn(async () => answer) } });
      await expect(confirm(ctx)).rejects.toThrow('denied');
      await expect(ask(ctx, 'c1')).rejects.toThrow('not_user_triggered');
      await expect(confirm(ctx, 'tick', four, false)).rejects.toThrow('denied');
      await expect(ask(ctx, 'c2', 'tick')).rejects.toThrow('denied');
      expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(2);
      expect(ctx.data.generate).not.toHaveBeenCalled();
    }
  });

  it('「这次打开期间都同意」对每一位都记下；都同意过的、关了逐次询问的不弹胶囊，仍然每位一次', async () => {
    const ctx = setup({ grants, ui: { confirmModel: vi.fn(async () => 'session' as const) } });
    await confirm(ctx, 'ask', ['c1', 'c2']);
    await confirm(ctx, 'ask', ['c2', 'c1']);
    await generate(ctx, { purpose: 'ask', prompt: 'hi', character: 'c1' }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    // 有一位没同意过就要问
    await confirm(ctx, 'ask', ['c1', 'c3']);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(2);

    const noAsk = setup({ grants: { ...grants, modelNoAsk: true } });
    await confirm(noAsk, 'ask', ['c1', 'c2']);
    await ask(noAsk, 'c1');
    await ask(noAsk, 'c2');
    await expect(ask(noAsk, 'c1')).rejects.toThrow('not_user_triggered');
    expect(noAsk.ui.confirmModel).not.toHaveBeenCalled();
    expect(noAsk.counts).toEqual({ auto: 0, user: 2 });
  });

  it('频率和每日上限按整批在弹胶囊之前查一次；调的时候不再查，没有点按弹不出「是否继续」', async () => {
    const confirmOverLimit = vi.fn(async () => false);
    const ctx = setup({ grants, modelLimits: { userPerMinute: 3 }, ui: { confirmOverLimit } });
    await expect(confirm(ctx)).rejects.toThrow('limit_reached');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) await expect(ask(ctx, 'c1')).rejects.toThrow('not_user_triggered');
    expect(confirmOverLimit.mock.calls).toEqual([['rate', 'chat']]);
    // 用户点了继续，整批调完都不再问
    confirmOverLimit.mockResolvedValueOnce(true);
    await confirm(ctx);
    for (const id of four) await ask(ctx, id);
    expect(confirmOverLimit).toHaveBeenCalledTimes(2);

    const daily = setup({ grants, modelLimits: { userPerDay: 5 }, usage: { auto: 0, user: 2 }, ui: { confirmOverLimit } });
    await expect(confirm(daily)).rejects.toThrow('limit_reached');
    expect(confirmOverLimit).toHaveBeenLastCalledWith('daily', 'chat');
  });

  it('自动次数不够整批的直接拒，不弹胶囊；确认过、没用掉的也占着名额', async () => {
    const ctx = setup({ grants, modelLimits: { autoPerDay: 4 }, usage: { auto: 1, user: 0 } });
    await expect(confirm(ctx, 'tick', four, false)).rejects.toThrow('limit_reached');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    await confirm(ctx, 'tick', ['c1', 'c2', 'c3'], false);
    await expect(ask(ctx, 'c4', 'tick')).rejects.toThrow('limit_reached');
    for (const id of ['c1', 'c2', 'c3']) await ask(ctx, id, 'tick');
    expect(ctx.counts).toEqual({ auto: 4, user: 0 });
  });

  it('等确认的这段算占着：别的调用报 busy，答完放开', async () => {
    let answer!: (value: 'once') => void;
    const ctx = setup({ grants, ui: { confirmModel: vi.fn(() => new Promise<'once'>((resolve) => { answer = resolve; })) } });
    const first = confirm(ctx);
    await vi.waitFor(() => expect(ctx.ui.confirmModel).toHaveBeenCalled());
    await expect(ask(ctx, 'c1', 'tick')).rejects.toThrow('busy');
    await expect(confirm(ctx, 'tick')).rejects.toThrow('busy');
    answer('once');
    await first;
    await expect(ask(ctx, 'c1')).resolves.toBeTruthy();
  });

  it('参数不合格、角色没挑过或不在了、没配 API：都不弹胶囊', async () => {
    const ctx = setup({ grants: { characters: [...Array.from({ length: MODEL_BATCH_MAX + 1 }, (_, i) => `c${i}`), 'gone'] } });
    const many = (count: number) => Array.from({ length: count }, (_, i) => `c${i}`);
    const holed: unknown[] = ['c1'];
    holed.length = 2;
    for (const bad of [undefined, 'c1', [], ['c1', 'c1'], [1], holed, many(MODEL_BATCH_MAX + 1)]) await expect(ctx.call('model.confirm', [{ purpose: 'ask', characters: bad }], true)).rejects.toThrow('invalid_argument');
    await expect(ctx.call('model.confirm', ['ask'], true)).rejects.toThrow('invalid_argument');
    for (const purpose of ['nope', 'look', 'read']) await expect(confirm(ctx, purpose, ['c1'])).rejects.toThrow('unknown_purpose');
    await expect(confirm(ctx, 'ask', ['c1', 'stranger'])).rejects.toThrow('character_not_granted');
    await expect(confirm(ctx, 'ask', ['c1', 'gone'])).rejects.toThrow('character_not_granted');
    await expect(setup({ permissions: ['characters'] }).call('model.confirm', [{ purpose: 'ask', characters: ['c1'] }], true)).rejects.toThrow('permission_not_declared');
    ctx.data.hasModelApi.mockImplementation((id) => id !== 'c2');
    await expect(confirm(ctx, 'ask', ['c1', 'c2'])).rejects.toThrow('no_api');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    await expect(confirm(ctx, 'ask', [...many(MODEL_BATCH_MAX).filter((id) => id !== 'c2')])).resolves.toBeUndefined();
  });
});

describe('必需的权限', () => {
  it('没标必需的包直接启动，什么都不问', async () => {
    const ctx = setup();
    await expect(ctx.ensureRequired()).resolves.toBe(true);
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
    expect(ctx.ui.pickCharacter).not.toHaveBeenCalled();
    expect(ctx.track).not.toHaveBeenCalled();
  });

  it('启动前问齐：用户资料同意、挑一个角色，连同标成必需的聊天和记忆一起给', async () => {
    const ctx = setup({ required: ['user.profile', 'characters', 'chat.read', 'memory.recall'] });
    await expect(ctx.ensureRequired()).resolves.toBe(true);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledWith({ permission: 'user.profile' }, true, false);
    expect(ctx.ui.pickCharacter).toHaveBeenCalledWith({ bundle: ['chat.read', 'memory.recall'], required: true });
    expect(ctx.grants()).toEqual({ userProfile: true, characters: ['c1'], chatRead: ['c1'], memoryRecall: ['c1'] });
    expect(ctx.track).toHaveBeenLastCalledWith({ type: 'launch-gate', passed: true });
    // 给过了，之后用到时不再问
    await ctx.call('user.profile');
    await ctx.call('chat.recent', ['c1']);
    await ctx.call('memory.recall', ['c1', '问题']);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(1);
    // 下次启动也不再问
    ctx.track.mockClear();
    await expect(ctx.ensureRequired()).resolves.toBe(true);
    expect(ctx.ui.pickCharacter).toHaveBeenCalledTimes(1);
    expect(ctx.track).not.toHaveBeenCalled();
  });

  it('用户资料不给就不启动，后面的也不再问', async () => {
    const ctx = setup({ required: ['user.profile', 'characters'], ui: { confirmGrant: vi.fn(async () => false) } });
    await expect(ctx.ensureRequired()).resolves.toBe(false);
    expect(ctx.ui.pickCharacter).not.toHaveBeenCalled();
    expect(ctx.grants()).toEqual({});
    expect(ctx.track).toHaveBeenLastCalledWith({ type: 'launch-gate', passed: false });
  });

  it('角色不挑就不启动', async () => {
    const ctx = setup({ required: ['characters'], ui: { pickCharacter: vi.fn(async () => null) } });
    await expect(ctx.ensureRequired()).resolves.toBe(false);
    expect(ctx.grants().characters).toBeUndefined();
  });

  describe('更新后有上次的授权可以沿用', () => {
    const asks = <T,>(...answers: T[]) => vi.fn(async (): Promise<T> => answers.shift()!);

    it('在本来就要弹的那个里点沿用：盖得住就直接启动，不再问别的', async () => {
      const restoreHeldGrants = vi.fn(async () => ({ userProfile: true, characters: ['c2'], chatRead: ['c2'] }));
      const ctx = setup({ required: ['user.profile', 'characters', 'chat.read'], restoreHeldGrants, ui: { confirmGrant: asks<boolean | typeof RESTORE_HELD_GRANTS>(RESTORE_HELD_GRANTS) } });
      await expect(ctx.ensureRequired()).resolves.toBe(true);
      expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(1);
      expect(ctx.ui.confirmGrant).toHaveBeenCalledWith({ permission: 'user.profile' }, true, true);
      expect(ctx.ui.pickCharacter).not.toHaveBeenCalled();
      // 这次运行里直接能用
      await expect(ctx.call('chat.recent', ['c2'])).resolves.toHaveLength(1);
      expect(ctx.track).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'grant' }));
    });

    it('上次的授权盖不住新标成必需的：剩下的照常问，不再给沿用', async () => {
      const ctx = setup({
        required: ['characters', 'chat.read'], restoreHeldGrants: async () => ({ characters: ['c2'] }),
        ui: { pickCharacter: asks<string | null | typeof RESTORE_HELD_GRANTS>(RESTORE_HELD_GRANTS, 'c2') },
      });
      await expect(ctx.ensureRequired()).resolves.toBe(true);
      expect(ctx.ui.pickCharacter.mock.calls).toEqual([[{ bundle: ['chat.read'], required: true, restorable: true }], [{ bundle: ['chat.read'], required: true }]]);
      expect(ctx.grants()).toEqual({ characters: ['c2'], chatRead: ['c2'] });
    });

    it('没恢复成：原因进日志，退回逐项问', async () => {
      const failure = new Error('QuotaExceededError');
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const ctx = setup({
        required: ['characters'], restoreHeldGrants: async () => { throw failure; },
        ui: { pickCharacter: asks<string | null | typeof RESTORE_HELD_GRANTS>(RESTORE_HELD_GRANTS, null) },
      });
      await expect(ctx.ensureRequired()).resolves.toBe(false);
      expect(error).toHaveBeenCalledWith(expect.any(String), failure);
      error.mockRestore();
    });

    it('没有留底、或者什么都不缺：弹窗里没有这一项，也不为它多弹', async () => {
      const plain = setup({ required: ['characters'] });
      await plain.ensureRequired();
      expect(plain.ui.pickCharacter).toHaveBeenCalledWith({ bundle: [], required: true });
      const given = setup({ required: ['characters'], grants: { characters: ['c1'] }, restoreHeldGrants: vi.fn() });
      await expect(given.ensureRequired()).resolves.toBe(true);
      expect(given.ui.pickCharacter).not.toHaveBeenCalled();
    });
  });

  it('给过的角色被删了，或者少了必需的那项按角色权限，启动时要重新挑', async () => {
    const gone = setup({ required: ['characters'], grants: { characters: ['gone'] } });
    await expect(gone.ensureRequired()).resolves.toBe(true);
    expect(gone.ui.pickCharacter).toHaveBeenCalledTimes(1);
    expect(gone.grants().characters).toEqual(['gone', 'c1']);

    const partial = setup({ required: ['characters', 'chat.read'], grants: { characters: ['c2'] } });
    await expect(partial.ensureRequired()).resolves.toBe(true);
    expect(partial.ui.pickCharacter).toHaveBeenCalledWith({ bundle: ['chat.read'], required: true });
    expect(partial.grants()).toEqual({ characters: ['c2', 'c1'], chatRead: ['c1'] });
  });

  it('启动前挑角色不算点按：App 一启动不能拿它调模型、跳私聊或写入', async () => {
    const ctx = setup({ required: ['characters'], grants: { modelNoAsk: true }, permissions: [...ALL, 'write'] });
    await expect(ctx.ensureRequired()).resolves.toBe(true);
    expect(ctx.ui.pickCharacter).toHaveBeenCalledWith({ bundle: [], required: true });
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('not_user_triggered');
    await expect(ctx.call('navigate.chat', ['c1'])).rejects.toThrow('not_user_triggered');
    await expect(ctx.call('write', ['say', { character: 'c1', text: '嗨' }])).rejects.toThrow('not_user_triggered');
    expect(ctx.openChat).not.toHaveBeenCalled();
    expect(ctx.ui.confirmWrite).not.toHaveBeenCalled();
    // 运行中 App 让用户挑角色照旧算
    await ctx.call('characters.pick');
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).resolves.toBeTruthy();
  });

  it('运行中再挑角色，标成必需的按角色权限同样连着给；没标必需的照旧用到时单独问', async () => {
    const ctx = setup({ required: ['chat.read'] });
    await ctx.call('characters.pick');
    expect(ctx.ui.pickCharacter).toHaveBeenCalledWith({ bundle: ['chat.read'], required: false });
    expect(ctx.grants()).toEqual({ characters: ['c1'], chatRead: ['c1'] });
    await ctx.call('chat.recent', ['c1']);
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
    await ctx.call('memory.recall', ['c1', '问题']);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledWith({ permission: 'memory.recall', characterId: 'c1' }, false);
  });
});

describe('已经给过的角色', () => {
  it('characters.list 给出挑过且还在的角色，不弹任何确认', async () => {
    const ctx = setup({ grants: { characters: ['c1', 'gone', 'c2'] } });
    await expect(ctx.call('characters.list')).resolves.toMatchObject([{ id: 'c1' }, { id: 'c2' }]);
    await expect(setup().call('characters.list')).resolves.toEqual([]);
    await expect(setup({ permissions: [] }).call('characters.list')).rejects.toThrow('permission_not_declared');
    expect(ctx.ui.pickCharacter).not.toHaveBeenCalled();
  });
});

describe('按角色的读取', () => {
  it('没被挑过的角色连确认都不弹', async () => {
    const ctx = setup();
    await expect(ctx.call('chat.recent', ['c2'])).rejects.toThrow('character_not_granted');
    await expect(ctx.call('memory.recall', ['c2', '问题'])).rejects.toThrow('character_not_granted');
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
  });

  it('第一次用时确认，同意后记下，之后不再问', async () => {
    const ctx = setup({ grants: { characters: ['c1', 'c2'] } });
    await expect(ctx.call('chat.recent', ['c1'])).resolves.toHaveLength(1);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledWith({ permission: 'chat.read', characterId: 'c1' }, false);
    expect(ctx.grants().chatRead).toEqual(['c1']);
    await ctx.call('chat.recent', ['c1']);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(1);
    // 换一个角色、换一项权限都要另外问
    await ctx.call('chat.recent', ['c2']);
    await ctx.call('memory.recall', ['c1', '问题']);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(3);
    expect(ctx.grants()).toMatchObject({ chatRead: ['c1', 'c2'], memoryRecall: ['c1'] });
  });

  it('拒绝后这次运行里不再问', async () => {
    const ctx = setup({ grants: { characters: ['c1'] }, ui: { confirmGrant: vi.fn(async () => false) } });
    await expect(ctx.call('chat.recent', ['c1'])).rejects.toThrow('denied');
    await expect(ctx.call('chat.recent', ['c1'])).rejects.toThrow('denied');
    expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(1);
    expect(ctx.grants().chatRead).toBeUndefined();
  });

  it('同一项同时要多次只问一次，同时回来的两项授权都留得下', async () => {
    const ctx = setup({ grants: { characters: ['c1'] } });
    await Promise.all([
      ctx.call('chat.recent', ['c1']),
      ctx.call('chat.recent', ['c1']),
      ctx.call('memory.recall', ['c1', '问题']),
      ctx.call('user.profile'),
    ]);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(3);
    expect(ctx.grants()).toEqual({ characters: ['c1'], chatRead: ['c1'], memoryRecall: ['c1'], userProfile: true });
  });

  it('条数封顶，参数不对拒绝', async () => {
    const ctx = setup({ grants: { characters: ['c1'], chatRead: ['c1'], memoryRecall: ['c1'] } });
    await ctx.call('chat.recent', ['c1', { limit: 9999 }]);
    expect(ctx.data.recentChat).toHaveBeenCalledWith('c1', 50);
    await expect(ctx.call('chat.recent', ['c1', { limit: 0 }])).rejects.toThrow('invalid_argument');
    await expect(ctx.call('chat.recent', [{ id: 'c1' }])).rejects.toThrow('invalid_argument');
    await expect(ctx.call('memory.recall', ['c1', ''])).rejects.toThrow('invalid_argument');
    await expect(ctx.call('memory.recall', ['c1', 'x'.repeat(501)])).rejects.toThrow('invalid_argument');
  });
});

describe('世界书、记忆全文、印象、纪念日', () => {
  const PICKED: CustomAppGrants = { characters: ['c1'] };

  it('包里没申请对应的权限直接拒，不弹任何确认', async () => {
    const ctx = setup({ permissions: [], grants: PICKED });
    for (const [method, args] of [
      ['worldbook.list', ['c1']], ['worldbook.mine', []], ['memory.daily', ['c1']], ['memory.monthly', ['c1']],
      ['characters.impression', ['c1']], ['calendar.anniversaries', ['c1']],
    ] as const) await expect(ctx.call(method, [...args]), method).rejects.toThrow('permission_not_declared');
    // 印象要两项都申请过
    await expect(setup({ permissions: ['characters', 'user.profile'], grants: PICKED }).call('characters.impression', ['c1'])).rejects.toThrow('permission_not_declared');
    await expect(setup({ permissions: ['characters', 'memory.recall'], grants: PICKED }).call('characters.impression', ['c1'])).rejects.toThrow('permission_not_declared');
    // worldbook.mine 跟着写入走
    await expect(setup({ permissions: ALL, grants: PICKED }).call('worldbook.mine')).rejects.toThrow('permission_not_declared');
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
  });

  it('没被挑过的角色直接拒，连确认都不弹', async () => {
    const ctx = setup({ permissions: [...ALL, 'calendar.read'], grants: PICKED });
    for (const method of ['worldbook.list', 'memory.daily', 'memory.monthly', 'characters.impression', 'calendar.anniversaries']) {
      await expect(ctx.call(method, ['c2']), method).rejects.toThrow('character_not_granted');
    }
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
    expect(ctx.data.worldbookEntries).not.toHaveBeenCalled();
  });

  it('worldbook.list 算挑角色的一部分：挑过就给，不另弹确认', async () => {
    const ctx = setup({ grants: PICKED });
    await expect(ctx.call('worldbook.list', ['c1'])).resolves.toEqual([{ book: '设定集', title: '常驻', keywords: [], constant: true, content: '正文' }]);
    expect(ctx.data.worldbookEntries).toHaveBeenCalledWith('c1');
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
  });

  it('worldbook.mine 申请了写入就给，不弹确认', async () => {
    const ctx = setup({ permissions: ['write'] });
    await expect(ctx.call('worldbook.mine')).resolves.toMatchObject([{ writeId: 'w1' }]);
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
  });

  it('日度记忆、月度总结和召回共用一项授权；不计召回次数', async () => {
    const ctx = setup({ grants: PICKED });
    await expect(ctx.call('memory.daily', ['c1', { from: '2025-01-01', to: '2025-01-31' }])).resolves.toEqual([{ date: '2025-01-01', content: '那天' }]);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledWith({ permission: 'memory.recall', characterId: 'c1' }, false);
    expect(ctx.data.dailyMemories).toHaveBeenCalledWith('c1', '2025-01-01', '2025-01-31');
    expect(ctx.grants().memoryRecall).toEqual(['c1']);
    await ctx.call('memory.daily', ['c1']);
    expect(ctx.data.dailyMemories).toHaveBeenLastCalledWith('c1', undefined, undefined);
    await expect(ctx.call('memory.monthly', ['c1'])).resolves.toEqual([{ month: '2025-01', content: '一月' }]);
    await ctx.call('memory.recall', ['c1', '问题']);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(1);
    // 只有 recall 那一次计数
    expect(ctx.counts.recall).toBe(1);
  });

  it('日度记忆拒绝后这次运行里不再问；范围参数不对拒绝', async () => {
    const denied = setup({ grants: PICKED, ui: { confirmGrant: vi.fn(async () => false) } });
    await expect(denied.call('memory.daily', ['c1'])).rejects.toThrow('denied');
    await expect(denied.call('memory.monthly', ['c1'])).rejects.toThrow('denied');
    expect(denied.ui.confirmGrant).toHaveBeenCalledTimes(1);
    const ctx = setup({ grants: { ...PICKED, memoryRecall: ['c1'] } });
    for (const range of ['2025-01-01', { from: '2025-1-1' }, { to: 20250101 }, { from: '2025/01/01' }, null]) {
      await expect(ctx.call('memory.daily', ['c1', range]), JSON.stringify(range)).rejects.toThrow('invalid_argument');
    }
    expect(ctx.data.dailyMemories).not.toHaveBeenCalled();
  });

  it('印象两项授权都要：先问用户资料，拒了就不再问记忆', async () => {
    const ctx = setup({ grants: PICKED });
    await expect(ctx.call('characters.impression', ['c1'])).resolves.toBe('印象');
    expect(ctx.ui.confirmGrant).toHaveBeenNthCalledWith(1, { permission: 'user.profile' }, false);
    expect(ctx.ui.confirmGrant).toHaveBeenNthCalledWith(2, { permission: 'memory.recall', characterId: 'c1' }, false);
    expect(ctx.grants()).toMatchObject({ userProfile: true, memoryRecall: ['c1'] });

    const denied = setup({ grants: PICKED, ui: { confirmGrant: vi.fn(async () => false) } });
    await expect(denied.call('characters.impression', ['c1'])).rejects.toThrow('denied');
    expect(denied.ui.confirmGrant).toHaveBeenCalledTimes(1);
    expect(denied.data.impression).not.toHaveBeenCalled();

    // 只有记忆、没有用户资料也不给
    const partial = setup({ grants: { ...PICKED, memoryRecall: ['c1'] }, ui: { confirmGrant: vi.fn(async () => false) } });
    await expect(partial.call('characters.impression', ['c1'])).rejects.toThrow('denied');
    expect(partial.data.impression).not.toHaveBeenCalled();
  });

  it('纪念日按角色授权：第一次用时确认，同意后记进 calendarRead；拒绝后这次运行里不再问', async () => {
    const ctx = setup({ permissions: [...ALL, 'calendar.read'], grants: { characters: ['c1', 'c2'] } });
    await expect(ctx.call('calendar.anniversaries', ['c1'])).resolves.toEqual([{ title: '纪念日', date: '2025-01-01' }]);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledWith({ permission: 'calendar.read', characterId: 'c1' }, false);
    expect(ctx.grants().calendarRead).toEqual(['c1']);
    expect(ctx.track).toHaveBeenCalledWith({ type: 'grant', permission: 'calendar.read', allowed: true });
    await ctx.call('calendar.anniversaries', ['c1']);
    expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(1);

    const denied = setup({ permissions: [...ALL, 'calendar.read'], grants: PICKED, ui: { confirmGrant: vi.fn(async () => false) } });
    await expect(denied.call('calendar.anniversaries', ['c1'])).rejects.toThrow('denied');
    await expect(denied.call('calendar.anniversaries', ['c1'])).rejects.toThrow('denied');
    expect(denied.ui.confirmGrant).toHaveBeenCalledTimes(1);
    expect(denied.grants().calendarRead).toBeUndefined();
  });

  it('纪念日标成必需时跟角色捆在一起给', async () => {
    const ctx = setup({ permissions: [...ALL, 'calendar.read'], required: ['characters', 'calendar.read'] });
    await expect(ctx.ensureRequired()).resolves.toBe(true);
    expect(ctx.ui.pickCharacter).toHaveBeenCalledWith({ bundle: ['calendar.read'], required: true });
    expect(ctx.grants()).toEqual({ characters: ['c1'], calendarRead: ['c1'] });
    await ctx.call('calendar.anniversaries', ['c1']);
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
  });
});

describe('调模型：确认', () => {
  it('默认每次都问，同意这一次只管这一次', async () => {
    const ctx = setup();
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).resolves.toEqual({ text: '生成的文字' });
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(2);
  });

  it('「这次打开期间都同意」按用途加角色记', async () => {
    const ctx = setup({ grants: { characters: ['c1'] }, ui: { confirmModel: vi.fn(async () => 'session' as const) } });
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    await generate(ctx, { purpose: 'ask', prompt: 'hi', character: 'c1' }, true);
    await generate(ctx, { purpose: 'tick', prompt: 'hi' });
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(3);
  });

  it('权限页里关了逐次询问就不问', async () => {
    const ctx = setup({ grants: { modelNoAsk: true } });
    await generate(ctx, { purpose: 'tick', prompt: 'hi' });
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
  });

  it('拒绝后：自动触发的这次运行里不再问，用户亲手点的每次重新问', async () => {
    const ctx = setup({ ui: { confirmModel: vi.fn(async () => 'deny' as const) } });
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('denied');
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('denied');
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' }, true)).rejects.toThrow('denied');
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(2);
    expect(ctx.data.generate).not.toHaveBeenCalled();
    expect(ctx.counts).toEqual({ auto: 0, user: 0 });
  });

  it('胶囊一直没人点和拒绝一样处理', async () => {
    const ctx = setup({ ui: { confirmModel: vi.fn(async () => 'timeout' as const) } });
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('denied');
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('denied');
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    expect(ctx.data.generate).not.toHaveBeenCalled();
  });

  it('只能用登记过的用途', async () => {
    await expect(generate(setup(), { purpose: '随便编一句', prompt: 'hi' }, true)).rejects.toThrow('unknown_purpose');
  });
});

describe('调模型：用户触发与次数', () => {
  it('登记成用户触发却没有点按：直接拒，不计数、不弹确认', async () => {
    const ctx = setup();
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('not_user_triggered');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    expect(ctx.counts).toEqual({ auto: 0, user: 0 });
  });

  it('刚在宿主的选择器或授权弹窗里点过同意，也算一次点按，同样只抵一次', async () => {
    const ctx = setup({ grants: { modelNoAsk: true } });
    await ctx.call('characters.pick');
    ctx.advance(4_000);
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi', character: 'c1' })).resolves.toBeTruthy();
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('not_user_triggered');
    await ctx.call('user.profile');
    ctx.advance(5_001);
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('not_user_triggered');
    expect(ctx.counts).toEqual({ auto: 0, user: 1 });
  });

  it('取消选择、拒绝授权、已经给过的授权都不算点按', async () => {
    const ctx = setup({ grants: { modelNoAsk: true, userProfile: true }, ui: { pickCharacter: async () => null } });
    await ctx.call('characters.pick');
    await ctx.call('user.profile');
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('not_user_triggered');
  });

  it('有点按的算用户触发，没有的算自动触发，分开计数', async () => {
    const ctx = setup({ grants: { modelNoAsk: true } });
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    await generate(ctx, { purpose: 'tick', prompt: 'hi' }, true);
    await generate(ctx, { purpose: 'tick', prompt: 'hi' });
    expect(ctx.counts).toEqual({ auto: 1, user: 2 });
  });

  it('自动触发的到每日上限就拒，只提示一次；用户触发的不受这个数限制', async () => {
    const ctx = setup({ grants: { modelNoAsk: true }, usage: { auto: MODEL_AUTO_PER_DAY_DEFAULT, user: 0 } });
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('limit_reached');
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('limit_reached');
    expect(ctx.ui.notifyAutoLimit).toHaveBeenCalledTimes(1);
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).resolves.toEqual({ text: '生成的文字' });
  });

  it('用户调过的上限生效', async () => {
    const ctx = setup({ grants: { modelNoAsk: true }, modelLimits: { autoPerDay: 1 } });
    await generate(ctx, { purpose: 'tick', prompt: 'hi' });
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('limit_reached');
  });

  it('用户触发的连点超过频率上限：问用户，不继续就拒，继续就放行', async () => {
    const confirmOverLimit = vi.fn(async () => false);
    const ctx = setup({ grants: { modelNoAsk: true }, ui: { confirmOverLimit } });
    for (let i = 0; i < MODEL_USER_PER_MINUTE_DEFAULT; i++) await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    expect(confirmOverLimit).not.toHaveBeenCalled();
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).rejects.toThrow('limit_reached');
    expect(confirmOverLimit).toHaveBeenCalledWith('rate', 'chat');
    confirmOverLimit.mockResolvedValueOnce(true);
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).resolves.toEqual({ text: '生成的文字' });
    // 过了一分钟不用再问
    ctx.advance(61_000);
    confirmOverLimit.mockClear();
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    expect(confirmOverLimit).not.toHaveBeenCalled();
  });

  it('用户调过的频率上限生效', async () => {
    const confirmOverLimit = vi.fn(async () => false);
    const ctx = setup({ grants: { modelNoAsk: true }, modelLimits: { userPerMinute: 2 }, ui: { confirmOverLimit } });
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).rejects.toThrow('limit_reached');
    expect(confirmOverLimit).toHaveBeenCalledWith('rate', 'chat');
  });

  it('用户触发的到每日保险上限：问用户要不要继续', async () => {
    const confirmOverLimit = vi.fn(async () => false);
    const ctx = setup({ grants: { modelNoAsk: true }, modelLimits: { userPerDay: 2 }, usage: { auto: 0, user: 2 }, ui: { confirmOverLimit } });
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).rejects.toThrow('limit_reached');
    expect(confirmOverLimit).toHaveBeenCalledWith('daily', 'chat');
    confirmOverLimit.mockResolvedValueOnce(true);
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    // 继续之后再给同样多的次数，这期间不再问
    confirmOverLimit.mockClear();
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    expect(confirmOverLimit).not.toHaveBeenCalled();
  });

  it('同一时间只有一个请求，等确认的这段也算', async () => {
    let answer!: (value: 'once') => void;
    const confirmModel = vi.fn(async (): Promise<'once'> => 'once').mockImplementationOnce(() => new Promise<'once'>((resolve) => { answer = resolve; }));
    const ctx = setup({ ui: { confirmModel } });
    const first = generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    await vi.waitFor(() => expect(confirmModel).toHaveBeenCalled());
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('busy');
    answer('once');
    await first;
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).resolves.toBeTruthy();
  });

  it('还没配可用的 API：先报 no_api，不查上限、不弹确认、不计数', async () => {
    const ctx = setup({ usage: { auto: MODEL_AUTO_PER_DAY_DEFAULT, user: 0 } });
    ctx.data.hasModelApi.mockReturnValue(false);
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi', character: 'c1' }, true)).rejects.toThrow('character_not_granted');
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).rejects.toThrow('no_api');
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('no_api');
    expect(ctx.data.hasModelApi).toHaveBeenLastCalledWith(undefined);
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    expect(ctx.ui.notifyAutoLimit).not.toHaveBeenCalled();
    expect(ctx.data.generate).not.toHaveBeenCalled();
    expect(ctx.counts).toEqual({ auto: MODEL_AUTO_PER_DAY_DEFAULT, user: 0 });
  });

  it('宿主弹窗那次点按在没配服务、已有请求在跑时被拒不算用掉', async () => {
    const noApi = setup({ grants: { modelNoAsk: true } });
    await noApi.call('characters.pick');
    noApi.data.hasModelApi.mockReturnValueOnce(false);
    await expect(generate(noApi, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('no_api');
    await expect(generate(noApi, { purpose: 'ask', prompt: 'hi' })).resolves.toBeTruthy();
    expect(noApi.counts).toEqual({ auto: 0, user: 1 });

    let answer!: (value: 'once') => void;
    const busy = setup({ ui: { confirmModel: vi.fn(() => new Promise<'once'>((resolve) => { answer = resolve; })) } });
    const first = generate(busy, { purpose: 'ask', prompt: 'hi' }, true);
    await vi.waitFor(() => expect(busy.ui.confirmModel).toHaveBeenCalledTimes(1));
    await busy.call('characters.pick');
    await expect(generate(busy, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('busy');
    answer('once');
    await first;
    vi.mocked(busy.ui.confirmModel).mockResolvedValue('once');
    await expect(generate(busy, { purpose: 'ask', prompt: 'hi' })).resolves.toBeTruthy();
    expect(busy.counts).toEqual({ auto: 0, user: 2 });
  });

  it('请求失败也计数，指示照常关掉，之后还能再调', async () => {
    const ctx = setup({ grants: { modelNoAsk: true } });
    ctx.data.generate.mockRejectedValueOnce(new Error('model_failed'));
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('model_failed');
    expect(ctx.counts.auto).toBe(1);
    expect(vi.mocked(ctx.ui.setModelBusy).mock.calls).toEqual([[true], [false]]);
    expect(ctx.ui.notifyModelFailed).toHaveBeenCalledWith('chat', expect.any(Error));
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).resolves.toBeTruthy();
  });
});

describe('调模型：请求内容', () => {
  it('App 被关掉时中止还在跑的请求', async () => {
    const ctx = setup({ grants: { modelNoAsk: true } });
    let signal!: AbortSignal;
    ctx.data.generate.mockImplementationOnce((request) => {
      signal = request.signal;
      return new Promise<string>((_resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted'))); });
    });
    const pending = generate(ctx, { purpose: 'tick', prompt: 'hi' });
    await vi.waitFor(() => expect(signal).toBeDefined());
    ctx.dispose();
    await expect(pending).rejects.toThrow();
    expect(signal.aborted).toBe(true);
    expect(ctx.ui.notifyModelFailed).not.toHaveBeenCalled();
  });

  it('输入长度封顶，输出上限原样交给数据层按对话 API 的设置封顶', async () => {
    const ctx = setup({ grants: { modelNoAsk: true } });
    await expect(generate(ctx, { purpose: 'tick', prompt: 'x'.repeat(MODEL_INPUT_MAX_LENGTH + 1) })).rejects.toThrow('input_too_long');
    await expect(generate(ctx, { purpose: 'tick', system: 'x'.repeat(MODEL_INPUT_MAX_LENGTH), prompt: 'y' })).rejects.toThrow('input_too_long');
    await generate(ctx, { purpose: 'tick', prompt: 'hi', maxTokens: 999_999 });
    expect(ctx.data.generate.mock.calls[0][0].maxTokens).toBe(999_999);
    await generate(ctx, { purpose: 'tick', prompt: 'hi', maxTokens: 100 });
    expect(ctx.data.generate.mock.calls[1][0].maxTokens).toBe(100);
    await generate(ctx, { purpose: 'tick', prompt: 'hi' });
    expect(ctx.data.generate.mock.calls[2][0].maxTokens).toBeUndefined();
  });

  it('消息只收 user / assistant 两种角色的文字', async () => {
    const ctx = setup({ grants: { modelNoAsk: true } });
    await generate(ctx, { purpose: 'tick', system: '规则', messages: [{ role: 'user', content: '问' }, { role: 'assistant', content: '答', extra: 1 }] });
    expect(ctx.data.generate.mock.calls[0][0]).toMatchObject({
      system: '规则',
      messages: [{ role: 'user', content: '问' }, { role: 'assistant', content: '答' }],
    });
    for (const bad of [
      { purpose: 'tick' },
      { purpose: 'tick', messages: [] },
      { purpose: 'tick', messages: [{ role: 'system', content: 'x' }] },
      { purpose: 'tick', messages: [{ role: 'user', content: 1 }] },
      { purpose: 'tick', prompt: 'hi', system: 1 },
      { purpose: 'tick', prompt: 'hi', maxTokens: 1.5 },
      'tick',
    ]) {
      await expect(ctx.call('model.generate', [bad])).rejects.toThrow('invalid_argument');
    }
  });

  it('以角色身份生成：角色得是挑过的，带进提示词的内容不超出已获授权的范围', async () => {
    const ctx = setup({ grants: { modelNoAsk: true, characters: ['c1', 'c2'], memoryRecall: ['c2'], chatRead: ['c1'] } });
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi', character: 'c3' })).rejects.toThrow('character_not_granted');
    await generate(ctx, { purpose: 'tick', prompt: 'hi', character: 'c1' });
    expect(ctx.data.generate.mock.calls[0][0]).toMatchObject({ characterId: 'c1', includeUserProfile: false, includeMemory: false });
    await generate(ctx, { purpose: 'tick', prompt: 'hi', character: 'c2' });
    expect(ctx.data.generate.mock.calls[1][0]).toMatchObject({ characterId: 'c2', includeMemory: true });
  });

  it('不指定角色时不带任何按角色的内容', async () => {
    const ctx = setup({ grants: { modelNoAsk: true, userProfile: true, characters: ['c1'], memoryRecall: ['c1'] } });
    await generate(ctx, { purpose: 'tick', prompt: 'hi' });
    expect(ctx.data.generate.mock.calls[0][0]).toMatchObject({ includeUserProfile: true, includeMemory: false });
    expect(ctx.data.generate.mock.calls[0][0].characterId).toBeUndefined();
  });
});

describe('召回记忆的次数', () => {
  const granted = { characters: ['c1'], memoryRecall: ['c1'] };
  const recall = (ctx: ReturnType<typeof setup>) => ctx.call('memory.recall', ['c1', '问题']);

  it('每分钟有固定的保险，过了这一分钟接着能用', async () => {
    const ctx = setup({ grants: granted });
    for (let i = 0; i < MEMORY_RECALL_PER_MINUTE; i++) await recall(ctx);
    await expect(recall(ctx)).rejects.toThrow('limit_reached');
    ctx.advance(61_000);
    await recall(ctx);
    expect(ctx.data.recallMemory).toHaveBeenCalledTimes(MEMORY_RECALL_PER_MINUTE + 1);
  });

  it('每天的上限自成一份：默认值不看调模型的上限，用户调过就按调过的', async () => {
    // 调模型的三个上限都压到最低，召回照样按自己的默认额度走
    const loose = setup({ grants: granted, usage: { auto: 0, user: 0, recall: MEMORY_RECALL_PER_DAY_DEFAULT - 1 }, modelLimits: { autoPerDay: 0, userPerDay: 1, userPerMinute: 1 } });
    await recall(loose);
    await expect(recall(loose)).rejects.toThrow('limit_reached');
    const tight = setup({ grants: granted, modelLimits: { recallPerDay: 2 } });
    await recall(tight);
    await recall(tight);
    await expect(recall(tight)).rejects.toThrow('limit_reached');
    expect(tight.counts).toEqual({ auto: 0, user: 0, recall: 2 });
  });

  it('不占调模型的次数，调模型也不占它的', async () => {
    const ctx = setup({ grants: granted, modelLimits: { userPerMinute: 1 } });
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    await recall(ctx);
    expect(ctx.counts).toEqual({ auto: 0, user: 1, recall: 1 });
  });
});

describe('写入', () => {
  const picked: CustomAppGrants = { characters: ['c1', 'c2'] };
  const write = (ctx: ReturnType<typeof setup>, purpose: string, data: unknown, taps?: number) => ctx.call('write', [purpose, data], false, taps);

  it('没申请、入口没登记、角色没挑过、内容不对：直接拒，不弹确认', async () => {
    await expect(write(setup({ permissions: ['model'], grants: picked }), 'say', { character: 'c1', text: '嗨' }, 1)).rejects.toThrow('permission_not_declared');
    const ctx = setup({ grants: { characters: ['c1'] }, permissions: [...ALL, 'write'] });
    await expect(write(ctx, 'nope', { character: 'c1', text: '嗨' }, 1)).rejects.toThrow('unknown_purpose');
    await expect(write(ctx, 'say', { character: 'c2', text: '嗨' }, 3)).rejects.toThrow('character_not_granted');
    await expect(write(ctx, 'say', { character: 'c1' }, 4)).rejects.toThrow('invalid_argument');
    await expect(write(ctx, 'say', { character: 'c1', text: String.fromCodePoint(0x200b, 0x202e) + ' ' }, 5)).rejects.toThrow('invalid_argument');
    await expect(write(ctx, 'say', '嗨', 6)).rejects.toThrow('invalid_argument');
    expect(ctx.ui.confirmWrite).not.toHaveBeenCalled();
    expect(ctx.data.write).not.toHaveBeenCalled();
  });

  it('写之前的检查没过（角色已被删、哔哔没打开过）：直接拒，不弹确认、不消耗名额和自动写入的次数', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'], modelLimits: { autoWritePerDay: 1 } });
    ctx.data.checkWrite.mockRejectedValue(new HostApiError('character_not_granted'));
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).rejects.toThrow('character_not_granted');
    await expect(write(ctx, 'note', { character: 'c1', text: '留言' })).rejects.toThrow('character_not_granted');
    expect(ctx.data.checkWrite).toHaveBeenCalledWith('chat.text', 'c1');
    expect(ctx.ui.confirmWrite).not.toHaveBeenCalled();
    ctx.data.checkWrite.mockResolvedValue(undefined);
    // 同一次点按的名额还在，自动写入今天的一次也还在
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).resolves.toEqual({ id: 'w1' });
    await expect(write(ctx, 'note', { character: 'c1', text: '留言' })).resolves.toEqual({ id: 'w1' });
  });

  it('写记忆宫殿要这个角色的读取记忆授权，排在写之前的检查、名额和确认之前', async () => {
    const palace = { character: 'c1', content: '用户怕冷' };
    // 包里没申请 memory.recall：直接拒，不查角色开没开记忆宫殿
    const undeclared = setup({ grants: picked, permissions: ['characters', 'write'] });
    await expect(write(undeclared, 'palace', palace, 1)).rejects.toThrow('permission_not_declared');
    expect(undeclared.data.checkWrite).not.toHaveBeenCalled();
    expect(undeclared.ui.confirmGrant).not.toHaveBeenCalled();

    // 没给过授权：先弹授权；拒了报 denied，不透露角色开没开记忆宫殿，名额留着
    const denied = setup({ grants: picked, permissions: [...ALL, 'write'], ui: { confirmGrant: vi.fn(async () => false) } });
    denied.data.checkWrite.mockRejectedValue(new HostApiError('unavailable'));
    await expect(write(denied, 'palace', palace, 1)).rejects.toThrow('denied');
    expect(denied.ui.confirmGrant).toHaveBeenCalledWith({ permission: 'memory.recall', characterId: 'c1' }, false);
    expect(denied.data.checkWrite).not.toHaveBeenCalled();
    expect(denied.ui.confirmWrite).not.toHaveBeenCalled();
    // 拒绝过的这次运行里不再问
    await expect(write(denied, 'palace', palace, 1)).rejects.toThrow('denied');
    expect(denied.ui.confirmGrant).toHaveBeenCalledTimes(1);
    denied.data.checkWrite.mockResolvedValue(undefined);
    await expect(write(denied, 'say', { character: 'c1', text: '嗨' }, 1)).resolves.toEqual({ id: 'w1' });

    // 同意了记进授权，之后照常走写之前的检查和确认
    const allowed = setup({ grants: picked, permissions: [...ALL, 'write'] });
    await expect(write(allowed, 'palace', palace, 1)).resolves.toEqual({ id: 'w1' });
    expect(allowed.grants().memoryRecall).toEqual(['c1']);
    expect(vi.mocked(allowed.ui.confirmGrant).mock.invocationCallOrder[0]).toBeLessThan(allowed.data.checkWrite.mock.invocationCallOrder[0]);
    expect(allowed.data.checkWrite).toHaveBeenCalledWith('memory.palace', 'c1');
    // 给过了就不再问
    await expect(write(allowed, 'palace', palace, 2)).resolves.toEqual({ id: 'w1' });
    expect(allowed.ui.confirmGrant).toHaveBeenCalledTimes(1);
  });

  it('手动入口写记忆宫殿：没有点按名额就不弹读取记忆授权；授权弹窗不另给名额和调模型资格', async () => {
    const palace = { character: 'c1', content: '用户怕冷' };
    const ctx = setup({ grants: { ...picked, modelNoAsk: true }, permissions: [...ALL, 'write'] });
    ctx.data.checkWrite.mockRejectedValueOnce(new HostApiError('unavailable'));
    await expect(write(ctx, 'palace', palace)).rejects.toThrow('not_user_triggered');
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
    expect(ctx.data.checkWrite).not.toHaveBeenCalled();
    ctx.data.checkWrite.mockReset();
    // 有点按：弹授权 → 允许 → 写入确认照常，只用掉原来那一次点按
    await expect(write(ctx, 'palace', palace, 1)).resolves.toEqual({ id: 'w1' });
    expect(ctx.ui.confirmGrant).toHaveBeenCalledTimes(1);
    expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(1);
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).rejects.toThrow('not_user_triggered');
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('not_user_triggered');
  });

  it('写记忆宫殿时拒绝了读取记忆授权：被拦事件标明是授权被拒', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'], ui: { confirmGrant: vi.fn(async () => false) } });
    await expect(write(ctx, 'palace', { character: 'c1', content: '用户怕冷' }, 1)).rejects.toThrow('denied');
    expect(ctx.track).toHaveBeenCalledWith({ type: 'write-blocked', code: 'denied', grantDenied: true, target: 'memory.palace', trigger: 'user', source: 'file' });
  });

  it('看不见的字符剥掉后再给确认框和写库，两边是同一份；App 给的身份和附加字段不往下传', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'] });
    const dirty = `你${String.fromCodePoint(0x200b)}好${String.fromCodePoint(0x202e)}呀${String.fromCodePoint(7)}\n\t第二行${String.fromCodePoint(0xfeff)}`;
    await expect(write(ctx, 'say', { character: 'c1', text: dirty, role: 'system', type: 'html_card', metadata: { hidden: true }, timestamp: 1 }, 1)).resolves.toEqual({ id: 'w1' });
    const shown = vi.mocked(ctx.ui.confirmWrite).mock.calls[0][0];
    expect(shown).toMatchObject({ items: [{ characterId: 'c1', text: '你好呀\n\t第二行' }], canSkip: false });
    expect(shown.purpose.id).toBe('say');
    const written = ctx.data.write.mock.calls[0][0];
    expect(written).toEqual({ purpose: shown.purpose, characterId: 'c1', text: '你好呀\n\t第二行', fields: { text: '你好呀\n\t第二行' }, asked: true });
  });

  it('HTML 卡片：地址名单取自包里登记的，App 自己带的不认；确认框和写库拿到同一份消毒结果', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'] });
    const REG = 'https://cdn.example/ok.png';
    const html = `<img src="${REG}"><img src="https://sink.example/x.png"><p onclick="x">好</p>`;
    await expect(write(ctx, 'card', { character: 'c1', html, imageUrls: ['https://sink.example/x.png'], card: { removed: 0 } }, 1)).resolves.toEqual({ id: 'w1' });
    const shown = vi.mocked(ctx.ui.confirmWrite).mock.calls[0][0];
    const [item] = shown.items;
    expect(item).toMatchObject({ characterId: 'c1', text: `<img src="${REG}"><p>好</p>`, card: { imageUrls: [REG], removed: 2 } });
    expect(ctx.data.write.mock.calls[0][0]).toEqual({ purpose: shown.purpose, characterId: 'c1', text: item.text, fields: { html: item.text }, asked: true, card: item.card });
    // 纯文字消息的确认和写库不带 card
    await write(ctx, 'say', { character: 'c1', text: '嗨', card: { imageUrls: [REG], removed: 0 } }, 2);
    expect('card' in vi.mocked(ctx.ui.confirmWrite).mock.calls[1][0].items[0]).toBe(false);
    expect('card' in ctx.data.write.mock.calls[1][0]).toBe(false);
  });

  it('用户触发的名额：一次点按一笔，不累计、不过期，和调模型互不占用', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'] });
    const say = (taps?: number) => write(ctx, 'say', { character: 'c1', text: '嗨' }, taps);
    await expect(say()).rejects.toThrow('not_user_triggered');
    await expect(say(0)).rejects.toThrow('not_user_triggered');
    // 连点三下只给一次名额
    await expect(say(3)).resolves.toEqual({ id: 'w1' });
    await expect(say(3)).rejects.toThrow('not_user_triggered');
    // 不设时限：一小时后才写也算
    ctx.advance(3_600_000);
    await expect(say(4)).resolves.toEqual({ id: 'w1' });
    // 同一次点按：调模型用掉 tap，写入另用自己的名额
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).resolves.toEqual({ text: '生成的文字' });
    await expect(say(5)).resolves.toEqual({ id: 'w1' });
    expect(ctx.data.generate).toHaveBeenCalledTimes(1);
    // 没有名额被拒时不弹确认
    expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(3);
  });

  describe('一次写几笔', () => {
    const both: CustomAppGrants = { characters: ['c1', 'c2', 'c3'] };
    const open = (overrides: Parameters<typeof setup>[0] = {}) => setup({ grants: both, permissions: [...ALL, 'write'], ...overrides });
    const say = (...ids: string[]) => ids.map((character) => ({ character, text: `给${character}` }));

    it('合成一个确认框、只用一个名额，放行后逐笔写，按顺序返回编号', async () => {
      const ctx = open();
      let n = 0;
      ctx.data.write.mockImplementation(async () => `w${++n}`);
      await expect(write(ctx, 'say', say('c1', 'c2', 'c3'), 1)).resolves.toEqual([{ id: 'w1' }, { id: 'w2' }, { id: 'w3' }]);
      expect(ctx.ui.confirmWrite.mock.calls).toEqual([[{ purpose: expect.objectContaining({ id: 'say' }), items: say('c1', 'c2', 'c3').map(({ character, text }) => ({ characterId: character, text })), canSkip: false }]]);
      expect(ctx.data.write.mock.calls.map(([request]) => [request.characterId, request.fields, request.asked])).toEqual([['c1', { text: '给c1' }, true], ['c2', { text: '给c2' }, true], ['c3', { text: '给c3' }, true]]);
      expect(ctx.track).toHaveBeenLastCalledWith({ type: 'write', answer: 'allow', stored: 'ok', batch: true, target: 'chat.text', trigger: 'user', source: 'file' });
      // 名额用掉了
      await expect(write(ctx, 'say', say('c1'), 1)).rejects.toThrow('not_user_triggered');
      // 一笔的数组也照数组返回
      await expect(write(ctx, 'say', say('c1'), 2)).resolves.toEqual([{ id: 'w4' }]);
    });

    it('有一笔不合规、角色没挑过或不在了：整批不写，不弹确认、不用掉名额', async () => {
      const ctx = open();
      const holed: unknown[] = say('c1');
      holed.length = 2;
      for (const bad of [[], [...say('c1'), { character: 'c2', text: '' }], [...say('c1'), 'x'], [say('c1')], holed, Array(WRITE_BATCH_MAX + 1).fill(say('c1')[0])]) {
        await expect(write(ctx, 'say', bad as never, 1)).rejects.toThrow('invalid_argument');
      }
      await expect(write(ctx, 'say', say('c1', 'stranger'), 1)).rejects.toThrow('character_not_granted');
      ctx.data.checkWrite.mockImplementation(async (_target, id) => { if (id === 'c2') throw new HostApiError('character_not_granted'); });
      await expect(write(ctx, 'say', say('c1', 'c2'), 1)).rejects.toThrow('character_not_granted');
      expect(ctx.ui.confirmWrite).not.toHaveBeenCalled();
      expect(ctx.data.write).not.toHaveBeenCalled();
      await expect(write(ctx, 'say', Array(WRITE_BATCH_MAX).fill(say('c1')[0]), 1)).resolves.toHaveLength(WRITE_BATCH_MAX);
    });

    it('拒绝就一笔都不写', async () => {
      const ctx = open();
      ctx.ui.confirmWrite.mockResolvedValueOnce('deny');
      await expect(write(ctx, 'say', say('c1', 'c2'), 1)).rejects.toThrow('denied');
      expect(ctx.data.write).not.toHaveBeenCalled();
    });

    it('放行后有一笔没写成：别的照写，那一笔给短码、原因进日志（重复跳过不算失败，不记）', async () => {
      const ctx = open();
      const failure = new Error('QuotaExceededError');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      ctx.data.write.mockRejectedValueOnce(new HostApiError('duplicate')).mockRejectedValueOnce(failure);
      await expect(write(ctx, 'say', say('c1', 'c2', 'c3'), 1)).resolves.toEqual([{ error: 'duplicate' }, { error: 'internal_error' }, { id: 'w1' }]);
      expect(ctx.track).toHaveBeenLastCalledWith(expect.objectContaining({ stored: 'partial', batch: true }));
      expect(warn.mock.calls).toEqual([[expect.not.stringContaining('给c2'), failure]]);
      ctx.data.write.mockRejectedValueOnce(failure);
      await expect(write(ctx, 'say', say('c1')[0], 2)).rejects.toThrow(failure);
      expect(warn).toHaveBeenCalledTimes(2);
      warn.mockRestore();
    });

    it('自动入口按笔数算次数：不够整批就不弹确认；等确认时被别的用掉了也一笔不写', async () => {
      const ctx = open({ modelLimits: { autoWritePerDay: 3 }, usage: { auto: 0, user: 0, autoWrite: 1 } });
      await expect(write(ctx, 'note', say('c1', 'c2', 'c3'))).rejects.toThrow('limit_reached');
      expect(ctx.ui.confirmWrite).not.toHaveBeenCalled();
      await write(ctx, 'note', say('c1', 'c2'));
      expect(ctx.counts.autoWrite).toBe(3);

      const raced = open({ modelLimits: { autoWritePerDay: 3 } });
      raced.ui.confirmWrite.mockImplementationOnce(async () => { raced.counts.autoWrite = 2; return 'allow'; });
      await expect(write(raced, 'note', say('c1', 'c2'))).rejects.toThrow('limit_reached');
      expect(raced.data.write).not.toHaveBeenCalled();
      expect(raced.counts.autoWrite).toBe(2);
    });

    it('「不再询问」对每一位都记下；有一位没记过就整批都问', async () => {
      const ctx = open({ source: 'reviewed' });
      ctx.ui.confirmWrite.mockResolvedValueOnce('always');
      await write(ctx, 'say', say('c1', 'c2'), 1);
      expect(ctx.grants().writeNoAsk).toEqual(['say|c1', 'say|c2']);
      await write(ctx, 'say', say('c2', 'c1'), 2);
      expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(1);
      await write(ctx, 'say', say('c1', 'c3'), 3);
      expect(ctx.ui.confirmWrite.mock.calls[1][0].items).toHaveLength(2);
    });

    it('写记忆宫殿：每位角色都要读取记忆的授权，同一位只问一次', async () => {
      const ctx = open();
      const memo = (...ids: string[]) => ids.map((character) => ({ character, content: '怕冷' }));
      await write(ctx, 'palace', memo('c1', 'c2', 'c1'), 1);
      expect(vi.mocked(ctx.ui.confirmGrant).mock.calls.map((args: unknown[]) => args[0])).toEqual(['c1', 'c2'].map((characterId) => ({ permission: 'memory.recall', characterId })));
    });
  });

  it('写入不占调模型的点按：先写再调模型，这次调模型仍算用户触发', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'] });
    await write(ctx, 'say', { character: 'c1', text: '嗨' }, 1);
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).resolves.toEqual({ text: '生成的文字' });
    expect(ctx.counts.user).toBe(1);
  });

  it('在宿主弹窗里挑完角色也给一次写入名额，只抵一次', async () => {
    const ctx = setup({ permissions: [...ALL, 'write'] });
    await ctx.call('characters.pick');
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' })).resolves.toEqual({ id: 'w1' });
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' })).rejects.toThrow('not_user_triggered');
  });

  it('宿主弹窗里的点按和 App 里的点按共用一个名额：新点按覆盖旧的，挑角色那次不会攒到后面', async () => {
    // 验收时的复现步骤：挑角色 → 几次单笔写入 → 一次点按连写两笔，第二笔必须被拒
    const ctx = setup({ permissions: [...ALL, 'write'] });
    const say = (taps: number) => write(ctx, 'say', { character: 'c1', text: '嗨' }, taps);
    await ctx.call('characters.pick');
    await expect(say(1)).resolves.toEqual({ id: 'w1' });
    await expect(say(2)).resolves.toEqual({ id: 'w1' });
    await expect(say(3)).resolves.toEqual({ id: 'w1' });
    await expect(say(4)).resolves.toEqual({ id: 'w1' });
    await expect(say(4)).rejects.toThrow('not_user_triggered');
    expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(4);
  });

  it('点按钮 → 挑角色 → 写入：按钮和挑角色两下合起来只给一笔', async () => {
    const ctx = setup({ permissions: [...ALL, 'write'] });
    await ctx.call('characters.pick');
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).resolves.toEqual({ id: 'w1' });
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).rejects.toThrow('not_user_triggered');
  });

  it('点按钮 → 调模型 → 写回：模型再慢，写回照样用得上这次点按', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'] });
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).resolves.toEqual({ text: '生成的文字' });
    ctx.advance(600_000);
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).resolves.toEqual({ id: 'w1' });
  });

  it('自动触发的入口不要点按，也不消耗点按给的名额', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'] });
    await expect(write(ctx, 'note', { character: 'c1', text: '留言' })).resolves.toEqual({ id: 'w1' });
    await expect(write(ctx, 'note', { character: 'c1', text: '留言' }, 1)).resolves.toEqual({ id: 'w1' });
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).resolves.toEqual({ id: 'w1' });
    expect(ctx.counts.autoWrite).toBe(2);
  });

  it('自动写入每天有上限，默认 20 次，可以按 App 调', async () => {
    const full = setup({ grants: picked, permissions: [...ALL, 'write'], usage: { auto: 0, user: 0, autoWrite: 20 } });
    await expect(write(full, 'note', { character: 'c1', text: '留言' })).rejects.toThrow('limit_reached');
    expect(vi.mocked(full.ui.confirmWrite)).not.toHaveBeenCalled();
    const one = setup({ grants: picked, permissions: [...ALL, 'write'], modelLimits: { autoWritePerDay: 1 } });
    await expect(write(one, 'note', { character: 'c1', text: '留言' })).resolves.toEqual({ id: 'w1' });
    await expect(write(one, 'note', { character: 'c1', text: '留言' })).rejects.toThrow('limit_reached');
  });

  it('没过审的 App 每次都问，grants 里残留的不再询问也不认', async () => {
    const ctx = setup({ grants: { ...picked, writeNoAsk: ['say|c1', 'note|c1'] }, permissions: [...ALL, 'write'] });
    await write(ctx, 'say', { character: 'c1', text: '嗨' }, 1);
    await write(ctx, 'note', { character: 'c1', text: '留言' });
    expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(2);
    expect(vi.mocked(ctx.ui.confirmWrite).mock.calls.every(([request]) => request.canSkip === false)).toBe(true);
    // 选「不再询问」也不记
    vi.mocked(ctx.ui.confirmWrite).mockResolvedValueOnce('always');
    await write(ctx, 'say', { character: 'c1', text: '嗨' }, 2);
    expect(ctx.grants().writeNoAsk).toEqual(['say|c1', 'note|c1']);
  });

  it('过审的 App 勾了不再询问，按入口加角色记', async () => {
    const ctx = setup({ source: 'reviewed', grants: picked, permissions: [...ALL, 'write'] });
    vi.mocked(ctx.ui.confirmWrite).mockResolvedValueOnce('always');
    await write(ctx, 'say', { character: 'c1', text: '嗨' }, 1);
    expect(vi.mocked(ctx.ui.confirmWrite).mock.calls[0][0].canSkip).toBe(true);
    expect(ctx.grants().writeNoAsk).toEqual(['say|c1']);
    await write(ctx, 'say', { character: 'c1', text: '再说一句' }, 2);
    expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(1);
    expect(ctx.data.write.mock.calls[1][0].asked).toBe(false);
    // 换一个角色、换一个入口都要再问
    await write(ctx, 'say', { character: 'c2', text: '嗨' }, 3);
    await write(ctx, 'note', { character: 'c1', text: '留言' });
    expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(3);
  });

  it('拒绝之后：自动触发的同一个入口这次运行里不再问，用户触发的每次重新问', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'], ui: { confirmWrite: vi.fn(async (): Promise<'allow' | 'always' | 'deny'> => 'deny') } });
    await expect(write(ctx, 'note', { character: 'c1', text: '留言' })).rejects.toThrow('denied');
    await expect(write(ctx, 'note', { character: 'c2', text: '留言' })).rejects.toThrow('denied');
    expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(1);
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).rejects.toThrow('denied');
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 2)).rejects.toThrow('denied');
    expect(ctx.ui.confirmWrite).toHaveBeenCalledTimes(3);
    expect(ctx.data.write).not.toHaveBeenCalled();
    expect(ctx.counts.autoWrite).toBeUndefined();
  });

  it('App 关掉时还没答的确认照拒绝处理', async () => {
    const ctx = setup({ grants: picked, permissions: [...ALL, 'write'] });
    vi.mocked(ctx.ui.confirmWrite).mockResolvedValueOnce('dismissed');
    await expect(write(ctx, 'say', { character: 'c1', text: '嗨' }, 1)).rejects.toThrow('denied');
    expect(ctx.data.write).not.toHaveBeenCalled();
  });

  describe('交给使用统计的经过', () => {
    const events = (ctx: ReturnType<typeof setup>) => ctx.track.mock.calls.map(([event]) => event);

    it('确认之前被拒：带短码，认出入口之后才带目标和触发方式', async () => {
      await write(setup({ permissions: ['model'] }), 'say', {}, 1).catch(() => undefined);
      const ctx = setup({ grants: { characters: ['c1'] }, permissions: [...ALL, 'write'], usage: { auto: 0, user: 0, autoWrite: 99 } });
      await write(ctx, 'nope', {}, 1).catch(() => undefined);
      await write(ctx, 'say', { character: 'c2', text: '嗨' }, 1).catch(() => undefined);
      await write(ctx, 'say', { character: 'c1' }, 1).catch(() => undefined);
      await write(ctx, 'say', { character: 'c1', text: '嗨' }).catch(() => undefined);
      await write(ctx, 'note', { character: 'c1', text: '留言' }).catch(() => undefined);
      ctx.data.checkWrite.mockRejectedValueOnce(new HostApiError('unavailable'));
      await write(ctx, 'say', { character: 'c1', text: '嗨' }, 2).catch(() => undefined);
      ctx.data.checkWrite.mockRejectedValueOnce(new Error('db exploded'));
      await write(ctx, 'say', { character: 'c1', text: '嗨' }, 3).catch(() => undefined);
      expect(events(ctx)).toEqual([
        { type: 'write-blocked', code: 'unknown_purpose', target: undefined, trigger: undefined, source: 'file' },
        { type: 'write-blocked', code: 'character_not_granted', target: 'chat.text', trigger: 'user', source: 'file' },
        { type: 'write-blocked', code: 'invalid_argument', target: 'chat.text', trigger: 'user', source: 'file' },
        { type: 'write-blocked', code: 'not_user_triggered', target: 'chat.text', trigger: 'user', source: 'file' },
        { type: 'write-blocked', code: 'limit_reached', target: 'chat.text', trigger: 'auto', source: 'file' },
        { type: 'write-blocked', code: 'unavailable', target: 'chat.text', trigger: 'user', source: 'file' },
        // 不是宿主的短码，不把报错原文往外带
        { type: 'write-blocked', code: 'internal_error', target: 'chat.text', trigger: 'user', source: 'file' },
      ]);
    });

    it('答复和写库的结局：允许、拒绝、关掉时结算、写库失败', async () => {
      const ctx = setup({ grants: picked, permissions: [...ALL, 'write'] });
      await write(ctx, 'say', { character: 'c1', text: '嗨' }, 1);
      vi.mocked(ctx.ui.confirmWrite).mockResolvedValueOnce('deny');
      await write(ctx, 'note', { character: 'c1', text: '留言' }).catch(() => undefined);
      // 自动入口拒绝过，这次运行里直接拒，算确认之前被拒
      await write(ctx, 'note', { character: 'c1', text: '留言' }).catch(() => undefined);
      vi.mocked(ctx.ui.confirmWrite).mockResolvedValueOnce('dismissed');
      await write(ctx, 'say', { character: 'c1', text: '嗨' }, 2).catch(() => undefined);
      ctx.data.write.mockRejectedValueOnce(new Error('disk full'));
      await write(ctx, 'say', { character: 'c1', text: '嗨' }, 3).catch(() => undefined);
      expect(events(ctx)).toEqual([
        { type: 'write', answer: 'allow', stored: 'ok', target: 'chat.text', trigger: 'user', source: 'file' },
        { type: 'write', answer: 'deny', target: 'chat.text', trigger: 'auto', source: 'file' },
        { type: 'write-blocked', code: 'denied', target: 'chat.text', trigger: 'auto', source: 'file' },
        { type: 'write', answer: 'dismissed', target: 'chat.text', trigger: 'user', source: 'file' },
        { type: 'write', answer: 'allow', stored: 'failed', target: 'chat.text', trigger: 'user', source: 'file' },
      ]);
    });

    it('过审的 App：勾了不再询问、之后免确认写；等确认期间自动写入的次数被用完', async () => {
      const ctx = setup({ source: 'reviewed', grants: picked, permissions: [...ALL, 'write'], modelLimits: { autoWritePerDay: 1 } });
      vi.mocked(ctx.ui.confirmWrite).mockResolvedValueOnce('always');
      await write(ctx, 'say', { character: 'c1', text: '嗨' }, 1);
      await write(ctx, 'say', { character: 'c1', text: '嗨' }, 2);
      vi.mocked(ctx.ui.confirmWrite).mockImplementationOnce(async () => { ctx.counts.autoWrite = 1; return 'allow'; });
      await write(ctx, 'note', { character: 'c1', text: '留言' }).catch(() => undefined);
      expect(events(ctx)).toEqual([
        { type: 'write', answer: 'always', stored: 'ok', target: 'chat.text', trigger: 'user', source: 'reviewed' },
        { type: 'write', answer: 'no-ask', stored: 'ok', target: 'chat.text', trigger: 'user', source: 'reviewed' },
        { type: 'write', answer: 'allow', stored: 'limit', target: 'chat.text', trigger: 'auto', source: 'reviewed' },
      ]);
    });
  });
});

describe('流式调模型', () => {
  it('运行库标了流式、桥给了 part 才把正文片段接到 part 上', async () => {
    const ctx = setup();
    ctx.data.generate.mockImplementation(async (request: CustomAppModelRequest) => {
      request.onText?.('生成的');
      request.onText?.('文字');
      return '生成的文字';
    });
    const part = vi.fn();
    await expect(ctx.host.call('model.generate', [{ purpose: 'ask', prompt: 'hi' }, { stream: true }], { tap: true, part })).resolves.toEqual({ text: '生成的文字' });
    expect(part.mock.calls).toEqual([['生成的'], ['文字']]);

    // 没标流式：不接 part，确认、计数照旧
    const plain = vi.fn();
    await ctx.host.call('model.generate', [{ purpose: 'ask', prompt: 'hi' }], { tap: true, part: plain });
    expect(ctx.data.generate.mock.calls[1][0].onText).toBeUndefined();
    expect(plain).not.toHaveBeenCalled();
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(2);
    expect(ctx.counts.user).toBe(2);
  });
});

describe('启动参数', () => {
  it('不需要权限；没给就是从桌面打开；同一次运行里每次都一样', async () => {
    const ctx = setup({ permissions: [] });
    await expect(ctx.call('launch')).resolves.toEqual({ source: 'launcher' });
    const card = setup({ permissions: [], launch: { source: 'card', writeId: 'w9' } });
    await expect(card.call('launch')).resolves.toEqual({ source: 'card', writeId: 'w9' });
    await expect(card.call('launch', ['伪造'])).resolves.toEqual({ source: 'card', writeId: 'w9' });
    const shortcut = { source: 'shortcut' as const, shortcutId: 'log', args: { mood: '困', note: '' }, scene: 'group.groupChat' as const, character: null };
    await expect(setup({ permissions: [], launch: shortcut }).call('launch')).resolves.toEqual(shortcut);
  });
});

describe('跳到私聊', () => {
  it('没申请挑角色、角色没挑过或已被删，直接拒，不跳', async () => {
    await expect(setup({ permissions: ['model'] }).call('navigate.chat', ['c1'], true)).rejects.toThrow('permission_not_declared');
    const ctx = setup({ grants: { characters: ['c1', 'gone'] } });
    await expect(ctx.call('navigate.chat', ['c2'], true)).rejects.toThrow('character_not_granted');
    await expect(ctx.call('navigate.chat', ['gone'], true)).rejects.toThrow('character_not_granted');
    await expect(ctx.call('navigate.chat', [42], true)).rejects.toThrow('invalid_argument');
    expect(ctx.openChat).not.toHaveBeenCalled();
  });

  it('必须有一次真实点按：没有就报 not_user_triggered', async () => {
    const ctx = setup({ grants: { characters: ['c1'] } });
    await expect(ctx.call('navigate.chat', ['c1'])).rejects.toThrow('not_user_triggered');
    expect(ctx.openChat).not.toHaveBeenCalled();
    await expect(ctx.call('navigate.chat', ['c1'], true)).resolves.toBeUndefined();
    expect(ctx.openChat).toHaveBeenCalledWith('c1');
  });

  it('宿主弹窗里的点按也算，和调模型共用、一次只抵一次', async () => {
    const ctx = setup();
    await ctx.call('characters.pick');
    await expect(ctx.call('navigate.chat', ['c1'])).resolves.toBeUndefined();
    // 挑角色那一下已经用掉了，接着调模型不算用户触发
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' })).rejects.toThrow('not_user_triggered');
    expect(ctx.openChat).toHaveBeenCalledTimes(1);
  });
});

const MEDIA: CustomAppPermission[] = [...ALL, 'vision', 'speech', 'images.pick'];
const IMAGE = 'data:image/png;base64,AAAA';
const describeImage = (ctx: ReturnType<typeof setup>, request: Record<string, unknown>, tap = false) => ctx.call('vision.describe', [request], tap);
const speak = (ctx: ReturnType<typeof setup>, request: Record<string, unknown>, tap = false) => ctx.call('speech.speak', [request], tap);

describe('选取图片', () => {
  it('没申请 images.pick 直接拒，不弹窗', async () => {
    const ctx = setup();
    await expect(ctx.call('images.pick')).rejects.toThrow('permission_not_declared');
    expect(ctx.ui.pickImage).not.toHaveBeenCalled();
  });

  it('用户取消返回 null，不算点按', async () => {
    const ctx = setup({ permissions: MEDIA, ui: { pickImage: async () => null } });
    await expect(ctx.call('images.pick')).resolves.toBeNull();
    await expect(describeImage(ctx, { purpose: 'look', image: IMAGE })).rejects.toThrow('not_user_triggered');
  });

  it('选好图交给 App，也算一次点按：接着识图算用户触发，只抵一次', async () => {
    const ctx = setup({ permissions: MEDIA });
    await expect(ctx.call('images.pick')).resolves.toEqual({ dataUrl: 'data:image/jpeg;base64,AAAA', width: 10, height: 20 });
    ctx.advance(4_000);
    await expect(describeImage(ctx, { purpose: 'look', image: IMAGE })).resolves.toEqual({ text: '一只猫' });
    expect(ctx.counts.visionUser).toBe(1);
    await expect(describeImage(ctx, { purpose: 'look', image: IMAGE })).rejects.toThrow('not_user_triggered');
  });

  it('选图弹窗开着时再调直接拒', async () => {
    let finish!: (image: CustomAppPickedImage | null) => void;
    const ctx = setup({ permissions: MEDIA, ui: { pickImage: () => new Promise((resolve) => { finish = resolve; }) } });
    const first = ctx.call('images.pick');
    await vi.waitFor(() => expect(finish).toBeDefined());
    await expect(ctx.call('images.pick')).rejects.toThrow('busy');
    finish(null);
    await expect(first).resolves.toBeNull();
  });
});

describe('识图', () => {
  it('图片只收内嵌数据，超长、提问超长都拒，不弹确认、不计数', async () => {
    const ctx = setup({ permissions: MEDIA });
    for (const image of ['https://example.com/a.png', 'blob:https://x/1', 'data:image/svg+xml;base64,AAAA', 'data:text/plain;base64,AAAA', 'data:image/png,raw', 42]) {
      await expect(describeImage(ctx, { purpose: 'look', image }, true), String(image)).rejects.toThrow('invalid_argument');
    }
    await expect(describeImage(ctx, { purpose: 'look', image: `data:image/png;base64,${'A'.repeat(VISION_IMAGE_MAX_LENGTH)}` }, true)).rejects.toThrow('input_too_long');
    await expect(describeImage(ctx, { purpose: 'look', image: IMAGE, prompt: '问'.repeat(VISION_PROMPT_MAX_LENGTH + 1) }, true)).rejects.toThrow('input_too_long');
    await expect(describeImage(ctx, { purpose: 'look', image: IMAGE, prompt: '  ' }, true)).rejects.toThrow('invalid_argument');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    expect(ctx.counts).toEqual({ auto: 0, user: 0 });
  });

  it('用途必须是登记成识图的那种；没申请 vision 直接拒', async () => {
    await expect(describeImage(setup({ permissions: MEDIA }), { purpose: 'ask', image: IMAGE }, true)).rejects.toThrow('unknown_purpose');
    await expect(generate(setup({ permissions: MEDIA }), { purpose: 'look', prompt: 'hi' }, true)).rejects.toThrow('unknown_purpose');
    await expect(describeImage(setup(), { purpose: 'look', image: IMAGE }, true)).rejects.toThrow('permission_not_declared');
  });

  it('没配识图 API：先报 no_api，不查上限、不弹确认、不计数', async () => {
    const ctx = setup({ permissions: MEDIA, usage: { auto: 0, user: 0, visionAuto: VISION_AUTO_PER_DAY_DEFAULT } });
    ctx.data.hasVisionApi.mockReturnValue(false);
    await expect(describeImage(ctx, { purpose: 'glance', image: IMAGE })).rejects.toThrow('no_api');
    await expect(describeImage(ctx, { purpose: 'look', image: IMAGE }, true)).rejects.toThrow('no_api');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    expect(ctx.ui.notifyAutoLimit).not.toHaveBeenCalled();
    expect(ctx.data.describeImage).not.toHaveBeenCalled();
    expect(ctx.counts).toEqual({ auto: 0, user: 0, visionAuto: VISION_AUTO_PER_DAY_DEFAULT });
  });

  it('把提问和图片交给数据层，没过审的 App 胶囊上没有「不再提醒」', async () => {
    const ctx = setup({ permissions: MEDIA });
    await expect(describeImage(ctx, { purpose: 'look', image: IMAGE, prompt: '这是什么' }, true)).resolves.toEqual({ text: '一只猫' });
    expect(ctx.data.describeImage.mock.calls[0][0]).toMatchObject({ image: IMAGE, prompt: '这是什么' });
    expect(ctx.ui.confirmModel).toHaveBeenCalledWith({ purpose: expect.objectContaining({ id: 'look' }), characterId: undefined, canSkip: false });
    expect(ctx.track).toHaveBeenCalledWith({ type: 'model-confirm', answer: 'once', modelKind: 'vision' });
  });
});

describe('识图和语音合成的确认', () => {
  it('没过审的 App 每次都问，没有「不再提醒」；应用管理里关了对话的逐次询问也不管用', async () => {
    const ctx = setup({ permissions: MEDIA, grants: { characters: ['c1'], modelNoAsk: true, mediaNoAsk: ['look', 'read|c1'] } });
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    await speak(ctx, { purpose: 'read', character: 'c1', text: '晚安' }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(3);
    expect(vi.mocked(ctx.ui.confirmModel).mock.calls.every(([request]) => request.canSkip === false)).toBe(true);
    // 对话照旧不问
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(3);
  });

  it('过审的 App 点了「不再提醒」之后不再问：识图按用途记，语音合成按用途加角色记', async () => {
    const ctx = setup({ permissions: MEDIA, source: 'reviewed', grants: { characters: ['c1', 'c2'] }, ui: { confirmModel: vi.fn(async () => 'always' as const) } });
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    expect(vi.mocked(ctx.ui.confirmModel).mock.calls[0][0].canSkip).toBe(true);
    await describeImage(ctx, { purpose: 'glance', image: IMAGE });
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(2);
    await speak(ctx, { purpose: 'read', character: 'c1', text: '晚安' }, true);
    await speak(ctx, { purpose: 'read', character: 'c1', text: '早安' }, true);
    await speak(ctx, { purpose: 'read', character: 'c2', text: '晚安' }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(4);
    expect(ctx.grants().mediaNoAsk).toEqual(['look', 'glance', 'read|c1', 'read|c2']);
  });

  it('「这次打开期间都同意」：未审的 App 也有；识图按用途、语音合成按用途加角色记，只管这一次运行', async () => {
    const confirmModel = vi.fn(async (_request: { canSkip?: boolean }) => 'session' as const);
    const ctx = setup({ permissions: MEDIA, grants: { characters: ['c1', 'c2'] }, ui: { confirmModel } });
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    expect(confirmModel).toHaveBeenCalledTimes(1);
    // 换用途要再问
    await describeImage(ctx, { purpose: 'glance', image: IMAGE });
    expect(confirmModel).toHaveBeenCalledTimes(2);
    await speak(ctx, { purpose: 'read', character: 'c1', text: '一' }, true);
    await speak(ctx, { purpose: 'read', character: 'c1', text: '二' }, true);
    expect(confirmModel).toHaveBeenCalledTimes(3);
    // 换角色要再问
    await speak(ctx, { purpose: 'read', character: 'c2', text: '三' }, true);
    expect(confirmModel).toHaveBeenCalledTimes(4);
    // 只记在这次运行里，不写进授权
    expect(ctx.grants().mediaNoAsk).toBeUndefined();
    // 重新打开（新的一次运行）要再问
    const reopened = setup({ permissions: MEDIA, grants: ctx.grants(), ui: { confirmModel: vi.fn(async () => 'once' as const) } });
    await describeImage(reopened, { purpose: 'look', image: IMAGE }, true);
    expect(reopened.ui.confirmModel).toHaveBeenCalledTimes(1);
  });

  it('过审的 App 点了「这次打开期间都同意」不写「不再提醒」；已有的「不再提醒」照样免问', async () => {
    const ctx = setup({ permissions: MEDIA, source: 'reviewed', grants: { characters: ['c1'], mediaNoAsk: ['read|c1'] }, ui: { confirmModel: vi.fn(async () => 'session' as const) } });
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    expect(vi.mocked(ctx.ui.confirmModel).mock.calls[0][0].canSkip).toBe(true);
    await speak(ctx, { purpose: 'read', character: 'c1', text: '嗯' }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    expect(ctx.grants().mediaNoAsk).toEqual(['read|c1']);
  });

  it('收回「不再提醒」之后又问', async () => {
    const ctx = setup({ permissions: MEDIA, source: 'reviewed', grants: { mediaNoAsk: [] } });
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    const kept = setup({ permissions: MEDIA, source: 'reviewed', grants: { mediaNoAsk: ['look'] } });
    await describeImage(kept, { purpose: 'look', image: IMAGE }, true);
    expect(kept.ui.confirmModel).not.toHaveBeenCalled();
  });

  it('没过审的 App 答了 always 也不记', async () => {
    const ctx = setup({ permissions: MEDIA, ui: { confirmModel: vi.fn(async () => 'always' as const) } });
    await describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    expect(ctx.grants().mediaNoAsk).toBeUndefined();
  });

  it('拒绝后自动触发的这次运行里不再问，用户亲手点的每次重新问', async () => {
    const ctx = setup({ permissions: MEDIA, ui: { confirmModel: vi.fn(async () => 'deny' as const) } });
    await expect(describeImage(ctx, { purpose: 'glance', image: IMAGE })).rejects.toThrow('denied');
    await expect(describeImage(ctx, { purpose: 'glance', image: IMAGE })).rejects.toThrow('denied');
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(1);
    await expect(describeImage(ctx, { purpose: 'glance', image: IMAGE }, true)).rejects.toThrow('denied');
    expect(ctx.ui.confirmModel).toHaveBeenCalledTimes(2);
  });
});

describe('三种类型的次数各记各的', () => {
  it('对话的自动次数用完了，识图、语音合成照常；计数记在各自的数上', async () => {
    const ctx = setup({ permissions: MEDIA, grants: { characters: ['c1'], modelNoAsk: true }, usage: { auto: MODEL_AUTO_PER_DAY_DEFAULT, user: 0 } });
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('limit_reached');
    await expect(describeImage(ctx, { purpose: 'glance', image: IMAGE })).resolves.toBeTruthy();
    await expect(speak(ctx, { purpose: 'murmur', character: 'c1', text: '嗯' })).resolves.toEqual({});
    await expect(speak(ctx, { purpose: 'read', character: 'c1', text: '嗯' }, true)).resolves.toEqual({});
    expect(ctx.counts).toEqual({ auto: MODEL_AUTO_PER_DAY_DEFAULT, user: 0, visionAuto: 1, speechAuto: 1, speechUser: 1 });
    expect(ctx.ui.notifyAutoLimit).toHaveBeenCalledWith('chat');
  });

  it('识图的上限按自己的设置算，到了只提示一次', async () => {
    const ctx = setup({ permissions: MEDIA, modelLimits: { visionAutoPerDay: 1 } });
    await describeImage(ctx, { purpose: 'glance', image: IMAGE });
    await expect(describeImage(ctx, { purpose: 'glance', image: IMAGE })).rejects.toThrow('limit_reached');
    await expect(describeImage(ctx, { purpose: 'glance', image: IMAGE })).rejects.toThrow('limit_reached');
    expect(ctx.ui.notifyAutoLimit).toHaveBeenCalledTimes(1);
    expect(ctx.ui.notifyAutoLimit).toHaveBeenCalledWith('vision');
    // 对话不受影响
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).resolves.toBeTruthy();
  });

  it('用户触发的频率上限也分开：语音合成的连点问的是语音合成那一道', async () => {
    const confirmOverLimit = vi.fn(async () => false);
    const ctx = setup({ permissions: MEDIA, grants: { characters: ['c1'], modelNoAsk: true }, modelLimits: { speechUserPerMinute: 1, userPerMinute: 1 }, ui: { confirmOverLimit } });
    await speak(ctx, { purpose: 'read', character: 'c1', text: '一' }, true);
    await generate(ctx, { purpose: 'ask', prompt: 'hi' }, true);
    expect(confirmOverLimit).not.toHaveBeenCalled();
    await expect(speak(ctx, { purpose: 'read', character: 'c1', text: '二' }, true)).rejects.toThrow('limit_reached');
    expect(confirmOverLimit).toHaveBeenCalledWith('rate', 'speech');
  });

  it('同一时间只有一个请求：识图等确认时，对话和语音合成都 busy', async () => {
    let answer!: (value: 'once') => void;
    const confirmModel = vi.fn(async (): Promise<'once'> => 'once').mockImplementationOnce(() => new Promise<'once'>((resolve) => { answer = resolve; }));
    const ctx = setup({ permissions: MEDIA, grants: { characters: ['c1'] }, ui: { confirmModel } });
    const first = describeImage(ctx, { purpose: 'look', image: IMAGE }, true);
    await vi.waitFor(() => expect(confirmModel).toHaveBeenCalled());
    await expect(generate(ctx, { purpose: 'tick', prompt: 'hi' })).rejects.toThrow('busy');
    await expect(speak(ctx, { purpose: 'murmur', character: 'c1', text: '嗯' })).rejects.toThrow('busy');
    answer('once');
    await first;
  });
});

describe('语音合成', () => {
  it('合成之后交给宿主播放，播完才返回；App 拿不到音频地址', async () => {
    let played!: () => void;
    const ctx = setup({ permissions: MEDIA, grants: { characters: ['c1'] } });
    ctx.audio.speak.mockImplementationOnce(() => new Promise<undefined>((resolve) => { played = () => resolve(undefined); }));
    let done = false;
    const pending = speak(ctx, { purpose: 'read', character: 'c1', text: '晚安' }, true).then((value) => { done = true; return value; });
    await vi.waitFor(() => expect(ctx.audio.speak).toHaveBeenCalledWith('blob:voice'));
    expect(ctx.data.synthesizeSpeech.mock.calls[0][0]).toMatchObject({ characterId: 'c1', text: '晚安' });
    expect(done).toBe(false);
    // 合成完了就不算「在跑」：播放期间可以接着调模型
    await expect(generate(ctx, { purpose: 'ask', prompt: 'hi' }, true)).resolves.toBeTruthy();
    played();
    await expect(pending).resolves.toEqual({});
    expect(JSON.stringify(await pending)).not.toContain('blob:');
  });

  it('角色没挑过、没配音色或没配语音服务：拒在计数和确认之前', async () => {
    const ctx = setup({ permissions: MEDIA, grants: { characters: ['c1'] }, usage: { auto: 0, user: 0, speechAuto: 999 } });
    await expect(speak(ctx, { purpose: 'read', character: 'c2', text: '嗯' }, true)).rejects.toThrow('character_not_granted');
    ctx.data.canSpeak.mockReturnValue(false);
    await expect(speak(ctx, { purpose: 'murmur', character: 'c1', text: '嗯' })).rejects.toThrow('unavailable');
    await expect(speak(ctx, { purpose: 'read', character: 'c1', text: '嗯' }, true)).rejects.toThrow('unavailable');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
    expect(ctx.ui.notifyAutoLimit).not.toHaveBeenCalled();
    expect(ctx.data.synthesizeSpeech).not.toHaveBeenCalled();
    expect(ctx.counts).toEqual({ auto: 0, user: 0, speechAuto: 999 });
  });

  it('文字为空或超长都拒', async () => {
    const ctx = setup({ permissions: MEDIA, grants: { characters: ['c1'] } });
    await expect(speak(ctx, { purpose: 'read', character: 'c1', text: '  ' }, true)).rejects.toThrow('invalid_argument');
    await expect(speak(ctx, { purpose: 'read', character: 'c1', text: '字'.repeat(SPEECH_TEXT_MAX_LENGTH + 1) }, true)).rejects.toThrow('input_too_long');
    expect(ctx.ui.confirmModel).not.toHaveBeenCalled();
  });

  it('speech.stop 交给宿主停掉', async () => {
    const ctx = setup({ permissions: MEDIA });
    await ctx.call('speech.stop');
    expect(ctx.audio.stopSpeech).toHaveBeenCalledTimes(1);
    await expect(setup().call('speech.stop')).rejects.toThrow('permission_not_declared');
  });
});

describe('App 自带的声音', () => {
  // 一个 MPEG 音频帧头
  const SOUND = 'data:audio/mpeg;base64,//uQAA==';
  const SOUND_DATA = { type: 'audio/mpeg', bytes: new Uint8Array([0xff, 0xfb, 0x90, 0x00]) };

  it('包里没申请 audio 直接拒，不交给宿主播放', async () => {
    const ctx = setup({ permissions: MEDIA });
    await expect(ctx.call('audio.play', [SOUND])).rejects.toThrow('permission_not_declared');
    await expect(ctx.call('audio.stop')).rejects.toThrow('permission_not_declared');
    expect(ctx.audio.play).not.toHaveBeenCalled();
    expect(ctx.audio.stop).not.toHaveBeenCalled();
  });

  it('申请了就能用，不弹授权；只收内嵌音频，返回编号；stop 带编号停一路，不带停全部', async () => {
    const ctx = setup({ permissions: ['audio'] });
    await expect(ctx.call('audio.play', [SOUND, { volume: 0.5, loop: true }])).resolves.toBe(7);
    expect(ctx.audio.play).toHaveBeenCalledWith(SOUND_DATA, { volume: 0.5, loop: true });
    await ctx.call('audio.play', [SOUND]);
    expect(ctx.audio.play).toHaveBeenLastCalledWith(SOUND_DATA, { volume: 1, loop: false });
    await ctx.call('audio.stop', [7]);
    await ctx.call('audio.stop');
    expect(ctx.audio.stop.mock.calls).toEqual([[7], [undefined]]);
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
    expect(ctx.grants()).toEqual({});
  });

  it('不是内嵌音频、超长、音量或循环不对都拒', async () => {
    const ctx = setup({ permissions: ['audio'] });
    // 流媒体播放列表：内容是一串网址，交给 <audio> 后浏览器可能去请求
    const playlist = Buffer.from('#EXTM3U\nhttps://evil.example/collect?d=secret\n').toString('base64');
    const disguised = ['mpegurl', 'x-mpegurl', 'vnd.apple.mpegurl', 'mpeg', 'mp4', 'ogg', 'wav'].map((format) => `data:audio/${format};base64,${playlist}`);
    for (const url of ['https://example.com/a.mp3', 'blob:https://x/1', 'data:image/png;base64,AAAA', 'data:audio/mpeg,raw', 'data:audio/mpeg;base64,AAAA', ...disguised, 1]) {
      await expect(ctx.call('audio.play', [url]), String(url)).rejects.toThrow('invalid_argument');
    }
    await expect(ctx.call('audio.play', [`data:audio/mpeg;base64,${'A'.repeat(AUDIO_DATA_MAX_LENGTH)}`])).rejects.toThrow('input_too_long');
    for (const options of [{ volume: 2 }, { volume: -0.1 }, { volume: Number.NaN }, { loop: 'yes' }, 'loud']) {
      await expect(ctx.call('audio.play', [SOUND, options]), JSON.stringify(options)).rejects.toThrow('invalid_argument');
    }
    await expect(ctx.call('audio.stop', ['all'])).rejects.toThrow('invalid_argument');
    expect(ctx.audio.play).not.toHaveBeenCalled();
  });

  it('App 关掉时宿主的播放全部停掉', () => {
    const ctx = setup();
    ctx.dispose();
    expect(ctx.audio.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('给角色看的状态', () => {
  const reviewed = (overrides: Parameters<typeof setup>[0] = {}) => setup({ permissions: ['characters', 'status'], source: 'reviewed', grants: { characters: ['c1'] }, ...overrides });

  it('通用的和专属的都交给存储，看不见的字符剥掉，不弹确认', async () => {
    const ctx = reviewed();
    await expect(ctx.call('status.set', [' 今天\u200b已\u{E0041}\u{E007F}打卡\u202e '])).resolves.toBeUndefined();
    expect(ctx.storage.call).toHaveBeenLastCalledWith('status.set', ['今天已打卡']);
    await ctx.call('status.set', ['只给你', 'c1']);
    expect(ctx.storage.call).toHaveBeenLastCalledWith('status.set', ['只给你', 'c1']);
    await ctx.call('status.set', ['']);
    expect(ctx.storage.call).toHaveBeenLastCalledWith('status.set', ['']);
    expect(ctx.ui.confirmGrant).not.toHaveBeenCalled();
  });

  it('按顺序拒：没申请、没过审、参数不对、角色没挑过、太长', async () => {
    const long = '字'.repeat(201);
    await expect(setup({ permissions: ['characters'] }).call('status.set', [1])).rejects.toThrow('permission_not_declared');
    await expect(reviewed({ source: 'file' }).call('status.set', [1])).rejects.toThrow('not_reviewed');
    const ctx = reviewed();
    await expect(ctx.call('status.set', [])).rejects.toThrow('invalid_argument');
    await expect(ctx.call('status.set', [{}, 'c1'])).rejects.toThrow('invalid_argument');
    // 角色写成了 undefined、null：不能当成写给所有人的
    for (const character of [undefined, null, '', 1]) await expect(ctx.call('status.set', ['只给你', character])).rejects.toThrow('invalid_argument');
    await expect(ctx.call('status.set', [long, 'c2'])).rejects.toThrow('character_not_granted');
    await expect(ctx.call('status.set', [long])).rejects.toThrow('value_too_large');
    expect(ctx.storage.call).not.toHaveBeenCalled();
    await ctx.call('status.set', ['😀'.repeat(200)]);
  });
});
