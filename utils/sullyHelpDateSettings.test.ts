import { expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { readHelpDeskSettings } from './sullyHelpSettings';
import type { CharacterProfile } from '../types';

vi.mock('./activeMsgStore', async importOriginal => {
    const actual = await importOriginal<typeof import('./activeMsgStore')>();
    return { ...actual, ActiveMsgStore: { ...actual.ActiveMsgStore, getGlobalConfig: vi.fn(async () => null) } };
});
const ios = vi.hoisted(() => ({ on: false }));
vi.mock('./iosPackage', async importOriginal => ({ ...await importOriginal<typeof import('./iosPackage')>(), get IS_IOS_PACKAGE() { return ios.on; }, get IS_PACKAGED_APP() { return ios.on; } }));
const os = { isDataLoaded: true, apiConfig: {}, memoryPalaceConfig: { lightLLM: {}, embedding: {} }, realtimeConfig: {}, theme: {} } as any;

it('Sully-11 读取当前角色的见面设置，保留范围说明而不带私人正文或素材', async () => {
    const char = { id: 'test', name: 'PRIVATE_NAME', dateActionChoicesEnabled: true,
        dateStyleConfig: { style: 'slice_of_life', tone: 'daily_warm', pov: 'first-you', extra: 'PRIVATE_EXTRA', sceneSeed: 'PRIVATE_SCENE' },
        dateExtraPresets: [{ id: 'PRIVATE_ID', name: 'PRIVATE_PRESET', content: 'PRIVATE_CONTENT', experience: { style: 'syrup' } }],
        dateObserve: { enabled: true, style: 'ink', fields: { place: { enabled: false, hint: 'PRIVATE_HINT' } }, custom: [{ id: 'PRIVATE_DIM', label: 'PRIVATE_LABEL', hint: 'PRIVATE_HINT' }] },
        dateLeaveReminder: { enabled: true, delayMinutes: 12 }, dateBackground: 'https://PRIVATE_IMAGE', dateEntryBackground: 'https://PRIVATE_ENTRY',
        dateSkinSets: [{ id: 'PRIVATE_SKIN', name: 'PRIVATE_NAME', sprites: { normal: 'PRIVATE_IMAGE' } }], activeSkinSetId: 'PRIVATE_SKIN',
        dateAvatarOnly: true, dateVoiceEnabled: true, dateTimeAwarenessEnabled: false, dateAppearance: { preset: 'paper', name: 'PRIVATE_NAME', customCss: 'PRIVATE_CSS' },
    } as CharacterProfile;
    const result = await readHelpDeskSettings(os, char);
    expect(result.指定角色设置).toMatchObject({
        陪伴默认体验: { 行动选择: true, 文风: 'slice_of_life', 基调: 'daily_warm', 场景已设: true, 完整体验预设数: 1, 作用范围: expect.stringContaining('不包含本场临时内容') },
        见面设置: { 观测协议: { 开启: true, 样式: 'ink', 启用的基础维度数: 3, 启用的自定义维度数: 1 }, 离开提醒: { 开启: true, 等待分钟: 12 }, 只显示头像: true, 当前套装: '自定义套装', 套装数: 2, 背景已设: true, 入口背景已设: true, 阅读样式: 'paper', 语音播放: true, 见面时间感知: false },
    });
    expect(JSON.stringify(result)).not.toContain('PRIVATE');
    const changed = await readHelpDeskSettings(os, { ...char, dateActionChoicesEnabled: false, dateLeaveReminder: { enabled: false } });
    expect(changed.指定角色设置).toMatchObject({ 陪伴默认体验: { 行动选择: false }, 见面设置: { 离开提醒: { 开启: false, 等待分钟: 5 } } });
    const unknown = await readHelpDeskSettings(os, { ...char, dateStyleConfig: { style: 'PRIVATE_STYLE' }, dateObserve: { style: 'PRIVATE_STYLE' } } as any);
    expect(JSON.stringify(unknown)).not.toContain('PRIVATE');
    expect((await readHelpDeskSettings(os)).指定角色设置).toEqual(expect.any(String));
});

it('Sully-11 的设置摘要写明当前平台：网页版、安卓安装包或 iOS 安装包', async () => {
    const native = vi.spyOn(Capacitor, 'isNativePlatform');
    const platform = vi.spyOn(Capacitor, 'getPlatform');
    try {
        native.mockReturnValue(false); platform.mockReturnValue('web');
        expect((await readHelpDeskSettings(os)).当前平台).toBe('网页版（含添加到主屏幕）');
        native.mockReturnValue(true); platform.mockReturnValue('android');
        expect((await readHelpDeskSettings(os)).当前平台).toBe('安卓安装包');
        ios.on = true; platform.mockReturnValue('ios');
        expect((await readHelpDeskSettings(os)).当前平台).toBe('iOS 安装包');
        expect((await readHelpDeskSettings({ ...os, isDataLoaded: false })).当前平台).toBe('iOS 安装包');
    } finally {
        ios.on = false; native.mockRestore(); platform.mockRestore();
    }
});

it('Sully-11 的设置摘要带上应用锁的名单、开关人数和角色自己的两个开关，不带锁的对象', async () => {
    const { APP_LOCKS_KEY, APP_LOCK_SETTINGS_KEY } = await import('./appLock');
    localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify({ apps: ['vrworld'], chat: true, chatAlsoCall: true }));
    localStorage.setItem('sullyos_latch_v1', JSON.stringify({ key: 'PRIVATE_KEY', presets: ['PRIVATE_PRESET'] }));
    localStorage.setItem(APP_LOCKS_KEY, JSON.stringify([
        { kind: 'app', targetId: 'PRIVATE_TARGET', byCharId: 'a', until: Date.now() + 60_000, at: Date.now() },
        { kind: 'app', targetId: 'PRIVATE_TARGET', byCharId: 'b', until: Date.now() - 60_000, at: Date.now() - 120_000 },
    ]));
    const characters = [{ id: 'a', name: 'PRIVATE_NAME', appLockEnabled: true }, { id: 'b', name: 'PRIVATE_NAME' }] as CharacterProfile[];
    const result = await readHelpDeskSettings({ ...os, characters }, { ...characters[0], appLockProactive: true });
    expect(result).toMatchObject({ 应用锁: { 可被锁的App数: 1, 联系人聊天窗口: true, 同时锁定电话: true, 同时锁定见面: false, 允许上锁的角色数: 1, 正在生效的锁数: 1, Latch: '已连接', Latch白名单预设数: 1 } });
    expect(result.指定角色设置).toMatchObject({ 应用锁: { 允许上锁: true, 允许主动上锁: true } });
    expect(JSON.stringify(result)).not.toContain('PRIVATE');
    localStorage.clear();
});

it('Sully-11 的设置摘要带上日程的风格、生成方式和今天有没有停止过', async () => {
    localStorage.clear();
    const { markScheduleStoppedToday } = await import('./scheduleFeature');
    const summary = async (char: Partial<CharacterProfile>) => ((await readHelpDeskSettings(os, { id: 'a', name: 'PRIVATE_NAME', ...char } as CharacterProfile)).指定角色设置 as any).日程与情绪;
    expect(await summary({})).toBe('关闭');
    expect(await summary({ scheduleFeatureEnabled: true })).toEqual({ 风格: '生活系', 生成方式: '自动', 今天停止过生成: false });
    markScheduleStoppedToday({ id: 'a' });
    expect(await summary({ scheduleStyle: 'mindful', scheduleGenerationMode: 'manual' })).toEqual({ 风格: '意识系', 生成方式: '手动', 今天停止过生成: true });
    localStorage.clear();
});
