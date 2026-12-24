import { describe, it, expect, vi, beforeEach } from 'vitest';

// 回归守卫：iOS 包不带小红书（docs/ios-package.md）。从网页版导入的备份可能带着已开启的
// 小红书配置和凭据，iOS 包里必须判定为未启用：提示词不教、工具不跑、云端工具配置不带，
// 存储里的原值不改。闸落在配置的来源处（gateXhsForPackage），这里钉住它下游的几个判定。
const pkg = vi.hoisted(() => ({ hasXhs: false }));
vi.mock('./iosPackage', () => ({
    get IS_IOS_PACKAGE() { return !pkg.hasXhs; }, get IS_PACKAGED_APP() { return !pkg.hasXhs; },
    packageHas: (feature: string) => feature === 'xiaohongshu' ? pkg.hasXhs : true,
}));
vi.mock('./dailySchedule', () => ({ getDailyScheduleForChar: vi.fn(async () => null) }));

import { gateXhsForPackage } from './xhsMcpConfig';
import { resolveXhsConfig } from './agenticTools';
import { buildToolConfig } from './amsgToolPack';
import { hasWorkerUnreachableXhs } from './amsgInstantChat';
import { ChatPrompts } from './chatPrompts';
import { loadRealtimeConfigFromLocalStorage } from './activeMsgRuntime';
import { INSTALLED_APPS } from '../constants';
import { AppID } from '../types';

/** 网页版导出的备份里一份已经开好的小红书配置。 */
const importedConfig = () => ({
    weatherEnabled: false,
    newsEnabled: false,
    notionEnabled: false,
    xhsEnabled: true,
    xhsMcpConfig: {
        enabled: true,
        mode: 'lite' as const,
        serverUrl: 'https://xhs.example.com/api',
        cookie: 'a1=x; web_session=y',
        loggedInUserId: 'u1',
    },
}) as any;

const char = { id: 'char-xhs', name: '阿一', xhsEnabled: true } as any;

const promptFor = async (realtimeConfig: any) => {
    const parts = await ChatPrompts.buildSystemPromptParts(
        char, { name: '小明' } as any, [], [], [], [], realtimeConfig,
    );
    return parts.stable;
};

beforeEach(() => { pkg.hasXhs = false; });

describe('iOS 包：导入的小红书配置不生效', () => {
    it('生效视图里小红书关闭，存储里的原值不动', () => {
        const stored = importedConfig();
        const gated = gateXhsForPackage(stored);
        expect(gated.xhsEnabled).toBe(false);
        expect(gated.xhsMcpConfig.enabled).toBe(false);
        // 凭据留着，备份导回网页版照常可用
        expect(gated.xhsMcpConfig.cookie).toBe('a1=x; web_session=y');
        expect(stored.xhsEnabled).toBe(true);
        expect(stored.xhsMcpConfig.enabled).toBe(true);
    });

    it('聊天工具、云端工具配置、即时对话路由都判定为未启用', () => {
        const gated = gateXhsForPackage(importedConfig());
        expect(resolveXhsConfig(char, gated).enabled).toBe(false);
        expect(buildToolConfig(gated).xhsMcpConfig?.enabled).toBe(false);
        const local = gateXhsForPackage({ ...importedConfig(), xhsMcpConfig: { enabled: true, serverUrl: 'http://localhost:18060/mcp' } });
        expect(hasWorkerUnreachableXhs(char, local)).toBe(false);
    });

    it('提示词里没有小红书段', async () => {
        expect(await promptFor(importedConfig())).toContain('小红书（你的社交账号）');
        expect(await promptFor(gateXhsForPackage(importedConfig()))).not.toContain('小红书（你的社交账号）');
    }, 20000);

    it('后台推送路径直接读 localStorage 的那份也过闸', () => {
        localStorage.setItem('os_realtime_config', JSON.stringify(importedConfig()));
        try {
            const loaded = loadRealtimeConfigFromLocalStorage();
            expect(loaded?.xhsMcpConfig?.enabled).toBe(false);
            expect(resolveXhsConfig(char, loaded as any).enabled).toBe(false);
            // 读不改写
            expect(JSON.parse(localStorage.getItem('os_realtime_config')!).xhsMcpConfig.enabled).toBe(true);
        } finally {
            localStorage.removeItem('os_realtime_config');
        }
    });

    it('App 清单里没有自由活动和小红书图库', () => {
        const ids = INSTALLED_APPS.map(app => app.id);
        expect(ids).not.toContain(AppID.XhsFreeRoam);
        expect(ids).not.toContain(AppID.XhsStock);
    });
});

describe('网页版与安卓包：原样返回', () => {
    it('同一个对象，小红书照常启用', () => {
        pkg.hasXhs = true;
        const stored = importedConfig();
        expect(gateXhsForPackage(stored)).toBe(stored);
        expect(resolveXhsConfig(char, gateXhsForPackage(stored)).enabled).toBe(true);
    });
});
