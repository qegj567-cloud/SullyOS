import { afterEach, expect, it, vi } from 'vitest';
import { readHelpDeskSettings } from './sullyHelpSettings';
import { NAV_APPEARANCE_KEY } from './floatingSettings';
import { CUSTOM_APP_PROXY_KEY } from './customApps/networkProxy';
import { ActiveMsgStore } from './activeMsgStore';

vi.mock('./activeMsgStore', async importOriginal => {
    const actual = await importOriginal<typeof import('./activeMsgStore')>();
    return { ...actual, ActiveMsgStore: { ...actual.ActiveMsgStore, getGlobalConfig: vi.fn(async () => null) } };
});
const ios = vi.hoisted(() => ({ on: false, store: false }));
vi.mock('./iosPackage', () => ({ get IS_IOS_PACKAGE() { return ios.on; }, get IS_PACKAGED_APP() { return ios.on; }, packageHas: (feature: string) => !ios.on || (feature === 'customApps' && !ios.store) }));
const installed = vi.hoisted(() => ({ snapshot: { apps: [] as unknown[], loaded: false } }));
vi.mock('./customApps/installed', () => ({ getInstalledCustomAppsSnapshot: () => installed.snapshot }));

const base = { isDataLoaded: true, apiConfig: {}, memoryPalaceConfig: { lightLLM: {}, embedding: {} }, realtimeConfig: {}, theme: {} } as any;

it.each(['fishaudio', 'elevenlabs'])('答疑只显示 %s 的型号类别与录制配置状态，不传自填内容', async ttsProvider => {
    const result = await readHelpDeskSettings({ ...base, apiConfig: {
        ttsProvider, fishAudioModel: 'PRIVATE_FISH', elevenLabsModel: 'PRIVATE_EL',
        fishAudioApiKey: 'PRIVATE_FKEY', elevenLabsApiKey: 'PRIVATE_EKEY',
        minimaxApiKey: 'PRIVATE_MKEY', aceStepApiKey: 'PRIVATE_TOKEN',
    } }, { id: 'a', voiceProfile: { fishModel: 'PRIVATE_MODEL', model: 'PRIVATE_MM' } } as any);
    expect(result).toHaveProperty('指定角色设置.鱼声单独选择模型', true);
    expect(result).toHaveProperty('写歌.Replicate已填', true);
    expect(JSON.stringify(result)).toContain('非内置型号');
    expect(JSON.stringify(result)).not.toContain('PRIVATE');
});

it('只给十一号展示已生效的透眼、后发浅色和基础头皮开关，不带作品内容', async () => {
    const summary = async (project: unknown) => {
        const result = await readHelpDeskSettings(base, { id: 'a', chibiStudio: { vectorPet: { project, updatedAt: 1 } } } as any);
        expect(JSON.stringify(result)).not.toContain('PRIVATE_FACE');
        return result;
    };
    const absent = await summary(undefined);
    expect(absent).not.toHaveProperty('指定角色设置.桌宠眼睛透过头发');
    expect(absent).not.toHaveProperty('指定角色设置.桌宠眉毛透过头发');
    expect(absent).not.toHaveProperty('指定角色设置.桌宠后发浅色');
    expect(absent).not.toHaveProperty('指定角色设置.桌宠基础头皮');
    const off = { 指定角色设置: { 桌宠眼睛透过头发: false, 桌宠后发浅色: false, 桌宠基础头皮: false } };
    expect(await summary({ version: 17, eyeOverlay: true, rearHairLight: true })).toMatchObject(off);
    expect(await summary({ eyesOverHair: 'PRIVATE_FACE', rearHairLight: 'PRIVATE_FACE' })).toMatchObject(off);
    for (const eyesOverHair of [true, false]) {
        const project = { version: 18, eyesOverHair, rearHairLight: !eyesOverHair, artwork: 'PRIVATE_FACE' };
        expect(await summary({ ...project, version: 19 })).toHaveProperty('指定角色设置.桌宠眉毛透过头发', eyesOverHair);
        expect(await summary(project)).toMatchObject({ 指定角色设置: {
            桌宠眼睛透过头发: eyesOverHair, 桌宠眉毛透过头发: false, 桌宠后发浅色: !eyesOverHair, 桌宠基础头皮: false,
        } });
    }
    for (const body of ['01', '02']) {
        const project = { version: 19, figure: { body, edits: 'PRIVATE_FACE' } };
        expect(await summary(project)).toHaveProperty('指定角色设置.桌宠基础头皮', true);
        expect(await summary({ ...project, hairBase: false })).toHaveProperty('指定角色设置.桌宠基础头皮', false);
        expect(await summary({ ...project, version: 18, hairBase: true })).toHaveProperty('指定角色设置.桌宠基础头皮', false);
    }
    for (const body of ['original', 'PRIVATE_FACE', undefined]) {
        expect(await summary({ version: 19, figure: { body }, hairBase: true })).toHaveProperty('指定角色设置.桌宠基础头皮', false);
    }
});

it('summarizes the manual avatar choice without sending the whitebox stylesheet', async () => {
    const role = { id: 'a', chromeCustomCss: '.PRIVATE_AVATAR { display: none }' };
    const manual = { enabled: true, chatAvatarLayoutManual: true, chatAvatarVisibility: 'hide_ai', chatAvatarPlacement: 'above_group' };
    const initial = await readHelpDeskSettings(base, role as any);
    expect(initial).toMatchObject({ 指定角色设置: { 聊天头像: { 规则: '按当前装扮显示' } } });
    const result = await readHelpDeskSettings(base, { ...role, chatFineTune: manual } as any);
    expect(result).toMatchObject({ 指定角色设置: { 聊天头像: { 规则: '已手动选择', 位置: '每轮气泡上方', 显示: '隐藏角色侧' } } });
    expect(JSON.stringify(result)).not.toContain('PRIVATE_AVATAR');
});

afterEach(() => {
    ios.on = false;
    ios.store = false;
    installed.snapshot = { apps: [], loaded: false };
});

it('Sully-11 能看出悬浮球改过颜色和图片，不读取具体色号或图片内容到回答里', async () => {
    localStorage.setItem(NAV_APPEARANCE_KEY, JSON.stringify({ color: '#c0ffee', image: 'data:image/png;base64,AAAA' }));
    try {
        const summary = await readHelpDeskSettings(base);
        expect(summary).toMatchObject({ 悬浮球样式: '改色加图' });
        expect(JSON.stringify(summary)).not.toMatch(/#c0ffee|data:image/);
    } finally { localStorage.removeItem(NAV_APPEARANCE_KEY); }
});

it('Sully-11 读到自定义 App 的个数，App 的名字、标识和授权给了哪些角色都不带', async () => {
    installed.snapshot = {
        loaded: true,
        apps: [
            { id: 'PRIVATE_ID', name: 'PRIVATE_NAME', disabled: false, grants: { modelNoAsk: true, characters: ['PRIVATE_CHAR'], shortcutCharacters: ['PRIVATE_CHAR'] } },
            { id: 'PRIVATE_ID2', name: 'PRIVATE_NAME2', disabled: true, grants: { modelNoAsk: 'PRIVATE_FLAG' } },
            { id: 'PRIVATE_ID3', name: 'PRIVATE_NAME3', disabled: false, grants: {}, heldGrants: { grants: { characters: ['PRIVATE_CHAR'] } } },
        ],
    };
    const result = await readHelpDeskSettings(base);
    expect((result as Record<string, unknown>).自定义App).toEqual({ 已安装数: 3, 停用数: 1, 关了调模型逐次询问的数: 1, 更新后有上次的授权待沿用的数: 1, 打开了供角色使用的数: 1, 联网代理已配置: false });
    expect(JSON.stringify(result)).not.toContain('PRIVATE');
});

it('联网代理只说配没配，地址和密钥不带', async () => {
    installed.snapshot = { apps: [], loaded: true };
    localStorage.setItem(CUSTOM_APP_PROXY_KEY, JSON.stringify({ url: 'https://PRIVATE.workers.dev', key: 'PRIVATE_KEY' }));
    try {
        const result = await readHelpDeskSettings(base);
        expect((result as Record<string, unknown>).自定义App).toMatchObject({ 联网代理已配置: true });
        expect(JSON.stringify(result)).not.toContain('PRIVATE');
    } finally { localStorage.removeItem(CUSTOM_APP_PROXY_KEY); }
});

it('安装列表还没载入时说明不可判断，iOS 安装包也给这一项', async () => {
    expect((await readHelpDeskSettings(base) as Record<string, unknown>).自定义App).toBe('列表还没载入，本轮不可判断');
    ios.on = true;
    installed.snapshot = { apps: [], loaded: true };
    expect((await readHelpDeskSettings(base) as Record<string, unknown>).自定义App).toMatchObject({ 已安装数: 0 });
    // App Store 构建不带自定义 App
    ios.store = true;
    expect((await readHelpDeskSettings(base) as Record<string, unknown>).自定义App).toBe('此版本不支持自定义应用');
});

it('大陆连接优化只列这份构建有的开关：iOS 包没有小红书和网易云', async () => {
    const relay = async () => {
        vi.mocked(ActiveMsgStore.getGlobalConfig).mockResolvedValueOnce({ relayFeatures: { xhs: true, music: true, search: true } } as any);
        return (await readHelpDeskSettings(base) as any).主动消息全局.大陆连接优化;
    };
    expect(await relay()).toMatchObject({ 小红书: true, 网易云: true, 搜索与笔记: true });
    ios.on = true;
    expect(Object.keys(await relay())).toEqual(['主动消息', '点单', '搜索与笔记', '令牌已填']);
});

it('Live2D 校准答疑只读取数量，模型作者的分组和部件名称留在本机', async () => {
    const character = { id: 'model-owner', videoAvatar: {
        format: 'live2d', touchGroups: [{ label: 'PRIVATE_GROUP', elementIds: ['PRIVATE_MESH'] }],
        touchBindings: [{ elementId: 'PRIVATE_MESH', zone: 'head' }],
        actions: [
            { kind: 'motion', name: 'PRIVATE_MOTION', authoredMotion: { Version: 3 } },
            { kind: 'params', name: 'PRIVATE_PARAMS' },
            { kind: 'motion', file: 'PRIVATE_FILE' },
        ],
    }, videoAvatarWardrobe: [{ format: 'live2d', actions: [
        { kind: 'motion', authoredMotion: { Version: 3 } },
    ] }] } as unknown as Parameters<typeof readHelpDeskSettings>[1];
    const summary = await readHelpDeskSettings(base, character);
    expect(summary).toMatchObject({ 指定角色设置: { 当前Live2D自制动作数: 1, 当前Live2D触摸校准: {
        已归纳分组数: 1, 已分配部件数: 1, 手画区域数: 0,
    } } });
    expect(JSON.stringify(summary)).not.toContain('PRIVATE');
});

it('自动记忆整理因问不到后台停住时写进摘要，只写到停住的角色；开着分步维护时不写', async () => {
    const { CLOUD_GEN_STALLED_MS, putCloudGenJob } = await import('./cloudGen/registry');
    const read = async (id: string, config = base) => {
        const result = await readHelpDeskSettings(config, { id } as any) as any;
        return [result.全局记忆服务.有角色因无法连接后台而暂停自动整理, result.指定角色设置.因无法连接后台而暂停自动整理];
    };
    expect(await read('a')).toEqual([false, false]);
    const at = Date.now() - CLOUD_GEN_STALLED_MS;
    putCloudGenJob({ jobId: 'j', purpose: 'memory-extract', charId: 'a', charName: '小明', uuid: 'u', submittedAt: at, snapshotAt: at, status: 'running', notify: false, context: null, unreachableSince: at });
    expect(await read('a')).toEqual([true, true]);
    expect(await read('b')).toEqual([true, false]);
    expect(await read('a', { ...base, memoryPalaceConfig: { ...base.memoryPalaceConfig, manualMaintenance: true } })).toEqual([false, false]);
});

it('云端生成的每一行开关都在摘要里，记忆整理只有开关一项', async () => {
    const { ActiveMsgStore } = await import('./activeMsgStore');
    vi.mocked(ActiveMsgStore.getGlobalConfig).mockResolvedValueOnce({ cloudGen: { memory: { enabled: false } } } as any);
    const result = await readHelpDeskSettings(base) as any;
    const { CLOUD_GEN_SWITCHES } = await import('./cloudGen/types');
    expect(Object.keys(result.主动消息全局.云端生成)).toEqual(['私聊', ...CLOUD_GEN_SWITCHES.map(({ label }) => label)]);
    expect(result.主动消息全局.云端生成.记忆整理).toBe(false);
    expect(result.主动消息全局.云端生成.见面).toMatchObject({ 云端生成: true, 完成时通知: true });
});

it('协同设置只给「单次最大输出」的数值，不带接口地址、Key 和自定义样式', async () => {
    const { CollaborationStore } = await import('../features/collaboration/store');
    const { DEFAULT_COLLABORATION_SETTINGS } = await import('../features/collaboration/types');
    const profile = { baseUrl: 'https://PRIVATE_HOST/v1', apiKey: 'PRIVATE_KEY', model: 'PRIVATE_MODEL', stream: true, temperature: 0.7 };
    const load = vi.spyOn(CollaborationStore, 'loadSettings');
    load.mockResolvedValueOnce({ ...DEFAULT_COLLABORATION_SETTINGS, immersive: profile, focused: profile, customCss: 'PRIVATE_CSS', maxOutputTokens: 32000 });
    const filled = await readHelpDeskSettings(base);
    expect(filled).toHaveProperty('协同工作', { 单次最大输出: 32000 });
    expect(JSON.stringify(filled)).not.toContain('PRIVATE');
    load.mockResolvedValueOnce(DEFAULT_COLLABORATION_SETTINGS);
    expect(await readHelpDeskSettings(base)).toHaveProperty('协同工作.单次最大输出', '未填写，使用默认值');
    load.mockRejectedValueOnce(new Error('读取失败'));
    expect(await readHelpDeskSettings(base)).toHaveProperty('协同工作', '未能读取');
    load.mockRestore();
});
