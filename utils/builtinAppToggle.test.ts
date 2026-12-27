import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { DOCK_APPS, INSTALLED_APPS } from '../constants';
import { AppID, type CharacterProfile } from '../types';
import { setBuiltinAppEnabled } from './builtinAppToggle';
import { ChatPrompts } from './chatPrompts';
import { checkCustomAppWrite } from './customApps/writes';
import { DB } from './db';
import { executeAppLockDirective, listLockableApps, readAppLockSettings, writeAppLockSettings, type AppLock } from './appLock';
import { getAppLockPromptContext } from './appLockPromptContext';
import { DISABLEABLE_APP_IDS, DISABLED_APPS_KEY, isAppDisabled, readDisabledApps, writeDisabledApps } from './disabledApps';
import { ensurePublicFriendFeed, publishFriendPost, PUBLIC_FRIEND_FEED, readFriendFeed } from './friendFeed';
import { landFriendFeedEmotionAction, prepareFriendFeedEmotionTask } from './friendFeedEmotion';
import { prepareFriendFeedMainTask } from './friendFeedMain';
import { availableLauncherWidgets, finalizeLayoutForSave, layoutBaseForSave, resolveLauncherLayout } from './launcherLayout';
import { launcherWidgetKinds } from './launcherWidgetKinds';
import { collectLocalDocuments, restoreLocalDocuments } from './localDocumentBackup';
import { getSARModuleRuntimePlan } from './vrWorld/sarModuleRuntime';

const { track } = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock('./analytics', async original => ({ ...await original<typeof import('./analytics')>(), trackEvent: track }));

const char = { id: 'c1', name: '小白', systemPrompt: '', memories: [], vrState: { enabled: true, intervalMinutes: 60 } } as unknown as CharacterProfile;
const user = { name: '小明' } as any;

beforeEach(async () => {
    localStorage.clear();
    track.mockClear();
    await DB.deleteDB();
    await DB.saveCharacter(char);
    await DB.saveUserProfile(user);
});

describe('停用名单', () => {
    it('只收可停用的应用，设置和应用管理混进来也不生效', () => {
        localStorage.setItem(DISABLED_APPS_KEY, JSON.stringify([AppID.Settings, AppID.AppManager, AppID.Chat, AppID.Study, 3]));
        expect([...readDisabledApps()]).toEqual([AppID.Study]);
        localStorage.setItem(DISABLED_APPS_KEY, '{坏的');
        vi.spyOn(console, 'warn').mockImplementationOnce(() => {});
        expect(readDisabledApps().size).toBe(0);
    });

    it('可停用的应用都在桌面上，并且都有上报用的名字', async () => {
        const installed = new Set<string>(INSTALLED_APPS.map(app => app.id));
        for (const id of DISABLEABLE_APP_IDS) {
            expect(installed.has(id)).toBe(true);
            await setBuiltinAppEnabled(id, false);
            expect(track).toHaveBeenLastCalledWith('切换内置应用', { 应用: INSTALLED_APPS.find(app => app.id === id)!.name, 状态: '停用' });
        }
        expect(readDisabledApps().size).toBe(DISABLEABLE_APP_IDS.size);
    });

    it('恢复旧备份后仍是停用；媒体包不带', () => {
        writeDisabledApps([AppID.VRWorld]);
        const local = { [DISABLED_APPS_KEY]: localStorage.getItem(DISABLED_APPS_KEY)! };
        const data = collectLocalDocuments('text_only', local);
        expect(collectLocalDocuments('media_only', local)).toBeUndefined();
        localStorage.clear();
        restoreLocalDocuments(data, {}, false);
        expect(isAppDisabled(AppID.VRWorld)).toBe(true);
    });

    it('组件按不认识的种类处理，实例留在主题里', () => {
        const theme = { launcherWidgetInstances: { 'widget:friendFeedLatest#a': {} } } as any;
        expect(availableLauncherWidgets(theme)).toContain('widget:friendFeedLatest#a');
        writeDisabledApps([AppID.FriendFeed]);
        expect(launcherWidgetKinds({}).friendFeedLatest).toBeUndefined();
        expect(launcherWidgetKinds({}).clock).toBeDefined();
        expect(availableLauncherWidgets(theme)).not.toContain('widget:friendFeedLatest#a');
        expect(theme.launcherWidgetInstances).toHaveProperty(['widget:friendFeedLatest#a']);
    });

    it('没整理过桌面时，停用期间第一次整理也不丢原来的位置', () => {
        const ids = INSTALLED_APPS.map(app => app.id as string).filter(id => !(DOCK_APPS as string[]).includes(id));
        const visible = ids.filter(id => id !== AppID.FriendFeed);
        const place = (layout: { items: { id: string; page: number; x: number; y: number }[] }) => {
            const item = layout.items.find(entry => entry.id === AppID.FriendFeed)!;
            return [item.page, item.x, item.y];
        };
        const original = place(resolveLauncherLayout({}, 'portrait', ids).layout);
        writeDisabledApps([AppID.FriendFeed]);
        const shown = resolveLauncherLayout({}, 'portrait', visible).layout;
        const saved = finalizeLayoutForSave(shown, layoutBaseForSave({}, 'portrait', ids), [...availableLauncherWidgets({}), ...visible], 'portrait', launcherWidgetKinds({}));
        writeDisabledApps([]);
        expect(place(resolveLauncherLayout({ launcherLayouts: { portrait: saved } }, 'portrait', ids).layout)).toEqual(original);
    });

    it('停用的应用不能再上锁、不教给角色；已经上的锁照常能解，勾选不动', () => {
        const owner = { id: 'c1', name: '小白', appLockEnabled: true };
        writeAppLockSettings({ apps: [AppID.FriendFeed, AppID.Study], chat: false, chatAlsoCall: false, chatAlsoDate: false });
        writeDisabledApps([AppID.FriendFeed]);
        const run = (op: 'lock' | 'unlock', locks: AppLock[]) => executeAppLockDirective({
            directive: { op, kind: 'app', target: '哔哔', minutes: 30 } as any, char: owner, messageTime: 1000, now: 1000,
            locks, settings: readAppLockSettings(), characters: [owner], lockableApps: listLockableApps(INSTALLED_APPS),
        });
        expect(run('lock', []).result).toEqual({ status: 'skipped', reason: 'not-lockable' });
        const held: AppLock = { kind: 'app', targetId: AppID.FriendFeed, byCharId: 'c1', until: 99_999, at: 1 };
        expect(run('unlock', [held])).toMatchObject({ locks: [], result: { status: 'applied', notice: '小白 解开了『哔哔』' } });
        const teaching = getAppLockPromptContext(owner, 1000).teaching;
        expect(teaching).toContain('自习室');
        expect(teaching).not.toContain('哔哔');
        expect(readAppLockSettings().apps).toContain(AppID.FriendFeed);
    });

    it('外壳和彼方调度的闸门位置', () => {
        const shell = readFileSync('components/PhoneShell.tsx', 'utf8');
        expect(shell).toContain('if (disabledApps.has(activeApp)) return <AppDisabledScreen />;');
        expect(shell).toContain('!disabledApps.has(AppID.VRWorld) && <SARModuleMonitor />');
        // 闸要在撤调度之前：停用期间撤掉的话，重新启用后就不再登入了
        const run = readFileSync('context/OSContext.tsx', 'utf8').split('const runVR = async')[1];
        expect(run.indexOf('if (isAppDisabled(AppID.VRWorld)) return;')).toBeGreaterThan(0);
        expect(run.indexOf('if (isAppDisabled(AppID.VRWorld)) return;')).toBeLessThan(run.indexOf('VRScheduler.stop(charId)'));
        // 见面重掷：等回复期间停用彼方，信封仍要按开始时的计划拆
        const reroll = readFileSync('apps/DateApp.tsx', 'utf8').split("variant: 'reroll'")[0];
        expect(reroll.match(/getSARModuleRuntimePlan\(speaker, user\)/g)).toHaveLength(2);
    });
});

describe('哔哔', () => {
    const seedNotice = async () => {
        await ensurePublicFriendFeed();
        await publishFriendPost(PUBLIC_FRIEND_FEED, '小明', '今天的咖啡没有煮糊');
        expect((await readFriendFeed()).notices?.filter(n => !n.done)).toHaveLength(1);
    };

    it('停用后聊天、情绪评估和刷新都领不到任务，应用也不能代发动态', async () => {
        await seedNotice();
        await setBuiltinAppEnabled(AppID.FriendFeed, false);
        expect(await prepareFriendFeedMainTask(char.id)).toBeUndefined();
        expect(await prepareFriendFeedEmotionTask(char.id, () => 0)).toBeUndefined();
        expect(await prepareFriendFeedEmotionTask(char.id, () => 0, undefined, 'refresh', 'self')).toBeUndefined();
        await expect(checkCustomAppWrite('feed.post', undefined)).rejects.toMatchObject({ code: 'unavailable' });
    });

    it('停用前发出的请求晚到时丢弃，已有动态保留', async () => {
        await ensurePublicFriendFeed();
        const task = (await prepareFriendFeedEmotionTask(char.id, () => 0))!;
        await setBuiltinAppEnabled(AppID.FriendFeed, false);
        expect(await landFriendFeedEmotionAction(char.id, { requestId: task.id, kind: 'post', text: '晚到的动态' }, 'emotion')).toBe(false);
        expect((await readFriendFeed()).posts).toHaveLength(0);
    });

    it('重新启用时作废积压的通知，之后的新动态照常通知', async () => {
        await seedNotice();
        await setBuiltinAppEnabled(AppID.FriendFeed, false);
        await setBuiltinAppEnabled(AppID.FriendFeed, true);
        expect(await prepareFriendFeedMainTask(char.id)).toBeUndefined();
        expect((await readFriendFeed()).posts).toHaveLength(1);
        await publishFriendPost(PUBLIC_FRIEND_FEED, '小明', '第二杯也没有煮糊');
        expect((await prepareFriendFeedMainTask(char.id))?.prompt).toContain('第二杯也没有煮糊');
    });

    it('哔哔数据读不出来时也能重新启用', async () => {
        await setBuiltinAppEnabled(AppID.FriendFeed, false);
        await DB.saveAsset('friend_feed_v1', '{坏的');
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        await setBuiltinAppEnabled(AppID.FriendFeed, true);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('作废积压通知失败'), expect.anything());
        warn.mockRestore();
        expect(isAppDisabled(AppID.FriendFeed)).toBe(false);
    });
});

describe('彼方', () => {
    const build = () => ChatPrompts.buildSystemPromptParts(char, user, [], [], [], [],
        undefined, undefined, undefined, undefined, undefined, undefined, { scene: 'chat.private' });

    it('停用后不再给角色讲彼方，角色的接入状态不变', async () => {
        expect((await build()).stable).toContain('### 关于《彼方》');
        writeDisabledApps([AppID.VRWorld]);
        expect((await build()).stable).not.toContain('### 关于《彼方》');
        expect(char.vrState?.enabled).toBe(true);
    });

    it('SAR 模块停用时暂停，重新启用后接着算', () => {
        const module = { runId: 'r', phase: 'active', remainingTurns: 4 };
        const loaded = { ...char, vrState: { ...char.vrState, sarModule: module } } as any;
        writeDisabledApps([AppID.VRWorld]);
        expect(getSARModuleRuntimePlan(loaded, user)).toMatchObject({ character: undefined, hasActiveEffect: false, requiresEnvelope: false });
        writeDisabledApps([]);
        expect(getSARModuleRuntimePlan(loaded, user)).toMatchObject({ character: { remainingTurns: 4 }, requiresEnvelope: true });
    });
});
