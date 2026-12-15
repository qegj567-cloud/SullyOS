// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    ALWAYS_OPEN_APP_IDS,
    APP_LOCK_SETTINGS_KEY,
    APP_LOCKS_CHANGED_EVENT,
    APP_LOCKS_KEY,
    DEFAULT_APP_LOCK_SETTINGS,
    addAppLock,
    appLocksByChar,
    executeAppLockDirective,
    findAppLock,
    listLockableApps,
    readAppLockSettings,
    readAppLocks,
    removeAppLocksByChar,
    resolveAppLockTarget,
    subscribeAppLocks,
    useAppLocks,
    writeAppLocks,
    type AppLock,
    type AppLockSettings,
    type ExecuteAppLockInput,
} from './appLock';
import { INSTALLED_APPS } from '../constants';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const MIN = 60_000;
const T0 = 1_800_000_000_000;
const lock = (over: Partial<AppLock> = {}): AppLock =>
    ({ kind: 'app', targetId: 'vrworld', byCharId: 'c1', until: T0 + 30 * MIN, at: T0, ...over });

const characters = [{ id: 'c1', name: '阿澈' }, { id: 'c2', name: '小明' }];
const lockableApps = [{ id: 'vrworld', name: '彼方' }, { id: 'music', name: '音乐' }];
const allOn: AppLockSettings = { apps: ['vrworld', 'music'], chat: true, chatAlsoCall: false, chatAlsoDate: false };

const exec = (over: Partial<ExecuteAppLockInput>) => executeAppLockDirective({
    directive: { op: 'lock', kind: 'app', target: '彼方', minutes: 45 },
    char: { id: 'c1', name: '阿澈', appLockEnabled: true },
    messageTime: T0,
    now: T0,
    locks: [],
    settings: allOn,
    characters,
    lockableApps,
    ...over,
});

beforeEach(() => localStorage.clear());

describe('读写', () => {
    it('坏数据读成空', () => {
        localStorage.setItem(APP_LOCKS_KEY, '{oops');
        expect(readAppLocks()).toEqual([]);
        localStorage.setItem(APP_LOCKS_KEY, JSON.stringify({ a: 1 }));
        expect(readAppLocks()).toEqual([]);
        localStorage.setItem(APP_LOCKS_KEY, JSON.stringify([lock(), { kind: 'phone' }, null]));
        expect(readAppLocks()).toEqual([lock()]);
        localStorage.setItem(APP_LOCK_SETTINGS_KEY, '"x"');
        expect(readAppLockSettings()).toEqual(DEFAULT_APP_LOCK_SETTINGS);
    });

    it('不缓存：存储被换掉（切用户空间）后立即读到新内容', () => {
        writeAppLocks([lock()]);
        expect(readAppLocks()).toHaveLength(1);
        localStorage.setItem(APP_LOCKS_KEY, '[]');
        expect(readAppLocks()).toEqual([]);
    });

    it('写入后派发事件', () => {
        const spy = vi.fn();
        window.addEventListener(APP_LOCKS_CHANGED_EVENT, spy);
        writeAppLocks([]);
        window.removeEventListener(APP_LOCKS_CHANGED_EVENT, spy);
        expect(spy).toHaveBeenCalledTimes(1);
    });
});

describe('subscribeAppLocks', () => {
    it('本页写入和别的标签页写入（storage 事件）都通知，无关的键不通知；退订后不再通知', () => {
        const spy = vi.fn();
        const unsubscribe = subscribeAppLocks(spy);
        writeAppLocks([]);
        window.dispatchEvent(new StorageEvent('storage', { key: APP_LOCKS_KEY }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));
        expect(spy).toHaveBeenCalledTimes(2);
        unsubscribe();
        writeAppLocks([]);
        window.dispatchEvent(new StorageEvent('storage', { key: APP_LOCKS_KEY }));
        expect(spy).toHaveBeenCalledTimes(2);
    });
});

describe('纯函数', () => {
    it('多把锁时返回到期最晚的那把，已到期的不算', () => {
        const locks = [lock({ byCharId: 'c1', until: T0 + 10 * MIN }), lock({ byCharId: 'c2', until: T0 + 20 * MIN })];
        expect(findAppLock(locks, 'app', 'vrworld', T0)?.byCharId).toBe('c2');
        expect(findAppLock(locks, 'app', 'vrworld', T0 + 15 * MIN)?.byCharId).toBe('c2');
        expect(findAppLock(locks, 'app', 'vrworld', T0 + 20 * MIN)).toBeNull();
        expect(findAppLock(locks, 'chat', 'vrworld', T0)).toBeNull();
    });

    it('同角色同目标覆盖，不同角色各锁各的', () => {
        let locks = addAppLock([], lock({ until: T0 + 10 * MIN }));
        locks = addAppLock(locks, lock({ until: T0 + 5 * MIN }));
        expect(locks).toEqual([lock({ until: T0 + 5 * MIN })]);
        locks = addAppLock(locks, lock({ byCharId: 'c2' }));
        expect(locks).toHaveLength(2);
    });

    it('按角色解锁只动这个角色的', () => {
        const locks = [lock(), lock({ targetId: 'music' }), lock({ byCharId: 'c2' })];
        expect(removeAppLocksByChar(locks, 'c1', { kind: 'app', targetId: 'vrworld' }))
            .toEqual([lock({ targetId: 'music' }), lock({ byCharId: 'c2' })]);
        expect(removeAppLocksByChar(locks, 'c1')).toEqual([lock({ byCharId: 'c2' })]);
        expect(appLocksByChar(locks, 'c2', T0)).toEqual([lock({ byCharId: 'c2' })]);
    });

    it('可锁名单去掉桌面、设置、使用帮助和聊天 App；id 按字符串保留自定义 App', () => {
        const out = listLockableApps([...INSTALLED_APPS, { id: 'custom_app_1', name: '自定义' }]).map(a => a.id);
        for (const id of ['launcher', 'settings', 'faq', 'chat']) expect(out).not.toContain(id);
        // 应用管理里有停用和卸载，锁住它等于拿走用户的刹车
        expect(out).not.toContain('app_manager');
        expect(ALWAYS_OPEN_APP_IDS.has('app_manager')).toBe(true);
        expect(out).not.toContain('space_manager');
        expect(ALWAYS_OPEN_APP_IDS.has('space_manager')).toBe(true);
        expect(out).toContain('vrworld');
        expect(out).toContain('custom_app_1');
        expect(ALWAYS_OPEN_APP_IDS.has('world_home')).toBe(true);
        // 自定义 App 的运行页（docs/custom-apps.md「桌面图标」）不在角色可锁的名单里
        expect(ALWAYS_OPEN_APP_IDS.has('custom_app')).toBe(true);
    });
});

describe('resolveAppLockTarget', () => {
    const ctx = { characters, lockableApps, selfCharId: 'c1' };
    it('App 按名字或 id，忽略大小写和首尾空白', () => {
        expect(resolveAppLockTarget({ op: 'unlock', kind: 'app', target: ' 彼方 ' }, ctx)).toEqual({ kind: 'app', targetId: 'vrworld', displayName: '彼方' });
        expect(resolveAppLockTarget({ op: 'unlock', kind: 'app', target: 'VRWorld' }, ctx)?.targetId).toBe('vrworld');
        expect(resolveAppLockTarget({ op: 'unlock', kind: 'app', target: '设置' }, ctx)).toBeNull();
    });
    it('chat：自己/我/self 指上锁的角色，否则按名字精确匹配', () => {
        for (const t of ['自己', '我', 'Self']) {
            expect(resolveAppLockTarget({ op: 'unlock', kind: 'chat', target: t }, ctx)?.targetId).toBe('c1');
        }
        expect(resolveAppLockTarget({ op: 'unlock', kind: 'chat', target: '小明' }, ctx)?.targetId).toBe('c2');
        expect(resolveAppLockTarget({ op: 'unlock', kind: 'chat', target: '小' }, ctx)).toBeNull();
    });
});

describe('executeAppLockDirective 执行规则', () => {
    it('上锁成功：到期 = 消息生成时刻 + 分钟数，并给出系统提示', () => {
        const out = exec({ directive: { op: 'lock', kind: 'app', target: '彼方', minutes: 45, note: '去睡' } });
        expect(out.locks).toEqual([{ kind: 'app', targetId: 'vrworld', byCharId: 'c1', until: T0 + 45 * MIN, at: T0, note: '去睡' }]);
        expect(out.result).toEqual({ status: 'applied', op: 'lock', notice: '阿澈 锁了『彼方』45 分钟' });
    });

    it('角色开关没开：上锁和解锁都不执行', () => {
        const char = { id: 'c1', name: '阿澈', appLockEnabled: false };
        expect(exec({ char }).result).toEqual({ status: 'skipped', reason: 'disabled' });
        const locks = [lock()];
        const out = exec({ char, locks, directive: { op: 'unlock' } });
        expect(out.result).toEqual({ status: 'skipped', reason: 'disabled' });
        expect(out.locks).toEqual(locks);
    });

    it('App 不在可锁名单里不执行', () => {
        expect(exec({ settings: { ...allOn, apps: ['music'] } }).result).toEqual({ status: 'skipped', reason: 'not-lockable' });
    });

    it('联系人总开关没开不执行', () => {
        const out = exec({ settings: { ...allOn, chat: false }, directive: { op: 'lock', kind: 'chat', target: '自己', minutes: 5 } });
        expect(out.result).toEqual({ status: 'skipped', reason: 'not-lockable' });
    });

    it('始终可用的 App 哪怕混进名单和 App 列表也锁不上', () => {
        const out = exec({
            lockableApps: [...lockableApps, { id: 'settings', name: '设置' }],
            settings: { ...allOn, apps: [...allOn.apps, 'settings'] },
            directive: { op: 'lock', kind: 'app', target: '设置', minutes: 5 },
        });
        expect(out.result).toEqual({ status: 'skipped', reason: 'not-lockable' });
        expect(out.locks).toEqual([]);
    });

    it('目标名字对不上不执行', () => {
        expect(exec({ directive: { op: 'lock', kind: 'app', target: '不存在', minutes: 5 } }).result)
            .toEqual({ status: 'skipped', reason: 'unknown-target' });
    });

    it('云端消息晚到不顺延：送到时已过期的跳过，没过期的按原到期时刻', () => {
        expect(exec({ messageTime: T0, now: T0 + 45 * MIN }).result).toEqual({ status: 'skipped', reason: 'expired' });
        expect(exec({ messageTime: T0, now: T0 + 40 * MIN }).locks[0].until).toBe(T0 + 45 * MIN);
    });

    it('同角色再次上锁覆盖之前那把', () => {
        const out = exec({ locks: [lock({ until: T0 + 5 * MIN })] });
        expect(out.locks).toHaveLength(1);
        expect(out.locks[0].until).toBe(T0 + 45 * MIN);
    });

    it('同角色对同目标已有到期时刻相同的锁：算重复，不改锁、不给系统提示', () => {
        const existing = [lock({ until: T0 + 45 * MIN, note: '原来的留言' })];
        const out = exec({ locks: existing, now: T0 + 3 * MIN });
        expect(out.result).toEqual({ status: 'skipped', reason: 'duplicate' });
        expect(out.locks).toEqual(existing);
        // 别的角色锁着同一个目标、到期时刻也一样时，不算这个角色的重复
        expect(exec({ locks: [lock({ byCharId: 'c2', until: T0 + 45 * MIN })] }).result.status).toBe('applied');
    });

    it('解锁只解自己的；别人锁的目标对自己算没锁', () => {
        const locks = [lock({ byCharId: 'c2' })];
        const out = exec({ locks, directive: { op: 'unlock', kind: 'app', target: '彼方' } });
        expect(out.result).toEqual({ status: 'skipped', reason: 'not-locked' });
        expect(out.locks).toEqual(locks);
        const all = exec({ locks, directive: { op: 'unlock' } });
        expect(all.result).toEqual({ status: 'skipped', reason: 'not-locked' });
        expect(all.locks).toEqual(locks);
    });

    it('指定目标解锁 / 全部解锁', () => {
        const mine = [lock(), lock({ kind: 'chat', targetId: 'c2' })];
        const other = lock({ byCharId: 'c2' });
        const one = exec({ locks: [...mine, other], directive: { op: 'unlock', kind: 'app', target: '彼方' } });
        expect(one.locks).toEqual([mine[1], other]);
        expect(one.result).toEqual({ status: 'applied', op: 'unlock', notice: '阿澈 解开了『彼方』' });
        const all = exec({ locks: [...mine, other], directive: { op: 'unlock' } });
        expect(all.locks).toEqual([other]);
        expect(all.result).toEqual({ status: 'applied', op: 'unlock', notice: '阿澈 解开了自己设下的全部锁：彼方、和小明的聊天窗口' });
    });

    it('关掉开关或移出名单后，原有的锁仍然在', () => {
        const locks = [lock()];
        const out = exec({ locks, settings: DEFAULT_APP_LOCK_SETTINGS, directive: { op: 'lock', kind: 'app', target: '音乐', minutes: 5 } });
        expect(out.locks).toEqual(locks);
    });
});

describe('useAppLocks', () => {
    let host: HTMLDivElement;
    let root: Root;
    const Probe = () => React.createElement('span', null, String(useAppLocks().length));

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(T0);
        host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    });
    afterEach(async () => {
        await act(async () => root.unmount());
        host.remove();
        vi.useRealTimers();
    });

    it('写入即刷新，到期由对准到期时刻的单个定时器触发，没有锁时不留定时器', async () => {
        await act(async () => root.render(React.createElement(Probe)));
        expect(host.textContent).toBe('0');
        expect(vi.getTimerCount()).toBe(0);

        const spy = vi.spyOn(globalThis, 'setTimeout');
        await act(async () => writeAppLocks([lock({ until: T0 + 10 * MIN })]));
        // React 自己会排 0ms 的任务；我们只应留下一个对准到期时刻的定时器。
        expect(spy.mock.calls.map(c => c[1]).filter(ms => ms)).toEqual([10 * MIN + 1]);
        spy.mockRestore();
        expect(host.textContent).toBe('1');

        await act(async () => { vi.advanceTimersByTime(10 * MIN - 10); });
        expect(host.textContent).toBe('1');
        await act(async () => { vi.advanceTimersByTime(20); });
        expect(host.textContent).toBe('0');
        expect(vi.getTimerCount()).toBe(0);
    });

    it('回到前台时重查', async () => {
        writeAppLocks([lock({ until: T0 + MIN })]);
        await act(async () => root.render(React.createElement(Probe)));
        expect(host.textContent).toBe('1');
        // 模拟后台期间定时器被冻住：只挪系统时间，不推进定时器。
        vi.setSystemTime(T0 + 2 * MIN);
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(host.textContent).toBe('0');
    });
});
