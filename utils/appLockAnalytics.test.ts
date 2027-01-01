/**
 * 应用内锁的统计：每条指令的结局、没执行的原因、写坏的标签都要报，
 * 但目标名、角色名、留言、具体分钟数一个字都不能出门（docs/analytics.md「加新埋点的规矩」）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async (orig) => ({ ...(await orig<object>()), trackEvent }));

import { applyAssistantPostProcessing, type PostProcessCtx } from './applyAssistantPostProcessing';
import { APP_LOCKS_KEY, APP_LOCK_SETTINGS_KEY } from './appLock';
import { trackAppLockReleaseAll, trackAppLockResults, trackAppLockScreenShown, trackLatchConnect } from './appLockAnalytics';
import { LatchError } from './latch';
import { AppID } from '../types';
import { DB } from './db';

const SECRET_NOTE = '小明的秘密留言-731';
const SECRET_NAME = '小明私设的角色名-732';

const makeCtx = (char: any, extra: Partial<PostProcessCtx> = {}): PostProcessCtx => ({
    char,
    userProfile: { name: '小明' } as any,
    emojis: [],
    contextMsgs: [],
    fullMessages: [],
    initialData: {},
    historyMsgCount: 0,
    xhsCaches: {
        xsecTokenCache: new Map(), noteTitleCache: new Map(), commentUserIdCache: new Map(),
        commentAuthorNameCache: new Map(), commentParentIdCache: new Map(),
    },
    api: { baseUrl: 'http://localhost:0', headers: {}, effectiveApi: { baseUrl: 'http://localhost:0', apiKey: '', model: 'test' } },
    hooks: { setMessages: vi.fn(), addToast: vi.fn() },
    instantRender: true,
    ...extra,
});

const lockEvents = () => trackEvent.mock.calls.filter(([name]) => name === '角色执行应用锁').map(([, data]) => data);

beforeEach(() => {
    trackEvent.mockClear();
    localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify({ apps: [AppID.VRWorld], chat: false }));
    localStorage.setItem(APP_LOCKS_KEY, '[]');
});

describe('应用锁统计', () => {
    it('本地回复：生效、不在名单里、对不上、写坏的标签各报一次结局，不带目标、留言和分钟数', async () => {
        const char = { id: 'lock-stat-local', name: SECRET_NAME, appLockEnabled: true };
        await DB.saveCharacter(char as any);
        await applyAssistantPostProcessing([
            `[[ACTION:LOCK | app | 彼方 | 45 | ${SECRET_NOTE}]]`,
            '[[ACTION:LOCK | chat | 自己 | 300]]',
            `[[ACTION:LOCK | app | ${SECRET_NAME} | 30]]`,
            '[[ACTION:LOCK | app]]',
            '去睡觉',
        ].join('\n'), makeCtx(char));

        expect(lockEvents()).toEqual([
            { 操作: '上锁', 类型: 'App', 来源: '本地回复', 结果: '已生效', 时长: '30分钟-1小时' },
            { 操作: '上锁', 类型: '联系人窗口', 来源: '本地回复', 结果: '没执行', 原因: '不在名单里', 时长: '3-8小时' },
            { 操作: '上锁', 类型: 'App', 来源: '本地回复', 结果: '没执行', 原因: '目标对不上', 时长: '30分钟内' },
            { 来源: '本地回复', 结果: '没执行', 原因: '标签写坏' },
        ]);
        const dump = JSON.stringify(trackEvent.mock.calls);
        for (const secret of [SECRET_NOTE, SECRET_NAME, '45', '300', AppID.VRWorld]) expect(dump).not.toContain(secret);
    });

    it('云端下发的指令报云端来源；送到时已过期、本来没锁都算没执行', async () => {
        const char = { id: 'lock-stat-cloud', name: '阿澈', appLockEnabled: true };
        await applyAssistantPostProcessing('去睡觉', makeCtx(char, {
            skipSecondPassLLM: true,
            spokenAt: Date.now() - 60 * 60_000,
            directives: [
                { type: 'app_lock', kind: 'app', target: '彼方', minutes: 45 },
                { type: 'app_unlock' },
            ],
        }));
        expect(lockEvents()).toEqual([
            { 操作: '上锁', 类型: 'App', 来源: '云端下发', 结果: '没执行', 原因: '送到时已过期', 时长: '30分钟-1小时' },
            { 操作: '解锁', 类型: '全部', 来源: '云端下发', 结果: '没执行', 原因: '本来没锁' },
        ]);
    });

    it('没开应用锁的角色：合法标签报角色没开，写坏的标签不报', async () => {
        const char = { id: 'lock-stat-disabled', name: '阿澈' };
        await applyAssistantPostProcessing('[[ACTION:LOCK | app | 彼方 | 45]]\n【锁定】\n哼', makeCtx(char));
        expect(lockEvents()).toEqual([
            { 操作: '上锁', 类型: 'App', 来源: '本地回复', 结果: '没执行', 原因: '角色没开', 时长: '30分钟-1小时' },
        ]);
    });

    it('判为重复的那次不报：同一把锁只算一次', async () => {
        const char = { id: 'lock-stat-dup', name: '阿澈', appLockEnabled: true };
        await applyAssistantPostProcessing('[[ACTION:LOCK | app | 彼方 | 45]]\n去睡\n[[ACTION:LOCK | app | 彼方 | 45]]', makeCtx(char));
        expect(lockEvents()).toEqual([
            { 操作: '上锁', 类型: 'App', 来源: '本地回复', 结果: '已生效', 时长: '30分钟-1小时' },
        ]);
    });

    it('认不出的跳过原因报其他，原样不出门', () => {
        trackAppLockResults({
            directives: [{ op: 'unlock', kind: 'chat', target: SECRET_NAME }],
            results: [{ status: 'skipped', reason: SECRET_NOTE as any }],
            fromCloud: false,
            malformedCount: 0,
        });
        expect(lockEvents()).toEqual([{ 操作: '解锁', 类型: '联系人窗口', 来源: '本地回复', 结果: '没执行', 原因: '其他' }]);
    });

    it('遮罩页和一键解除只报固定值与档位', () => {
        trackAppLockScreenShown('chat');
        trackAppLockScreenShown(SECRET_NAME);
        trackAppLockReleaseAll(5, 'done');
        trackAppLockReleaseAll(1, 'notes-failed');
        trackAppLockReleaseAll(1, 'phone-still-locked');
        expect(trackEvent.mock.calls).toEqual([
            ['撞上应用锁遮罩页', { 类型: '联系人窗口' }],
            ['撞上应用锁遮罩页', { 类型: '全部' }],
            ['一键解除应用锁', { 锁数: '4+', 结果: '完成' }],
            ['一键解除应用锁', { 锁数: '1', 结果: '记录没写进去' }],
            ['一键解除应用锁', { 锁数: '1', 结果: '手机没解开' }],
        ]);
    });

    it('锁手机和连接 Latch：预设名、密钥、错误原文都不上报', () => {
        trackAppLockResults({
            directives: [
                { op: 'lock', kind: 'phone', target: SECRET_NAME, minutes: 45, note: SECRET_NAME },
                { op: 'lock', kind: 'phone', target: SECRET_NAME, minutes: 45 },
                { op: 'lock', kind: 'phone', target: SECRET_NAME, minutes: 45 },
            ],
            results: [
                { status: 'failed', op: 'lock', reason: 'occupied', notice: SECRET_NAME },
                { status: 'failed', op: 'lock', reason: SECRET_NAME as any, notice: SECRET_NAME },
                { status: 'skipped', reason: 'ended' },
            ],
            fromCloud: true,
            malformedCount: 0,
        });
        trackLatchConnect();
        for (const error of ['format', new LatchError('invalid_key'), new LatchError('no_response'), new Error(SECRET_NAME)]) trackLatchConnect(error);
        const common = { 操作: '上锁', 类型: '手机', 来源: '云端下发', 结果: '手机没成', 时长: '30分钟-1小时' };
        expect(trackEvent.mock.calls).toEqual([
            ['角色执行应用锁', { ...common, 原因: '手机已被锁定' }],
            ['角色执行应用锁', { ...common, 原因: '其他' }],
            ['连接Latch', { 结果: '成功' }],
            ...['格式有误', '密钥无效', '无法连接', '其他'].map(原因 => ['连接Latch', { 结果: '失败', 原因 }]),
        ]);
    });
});
