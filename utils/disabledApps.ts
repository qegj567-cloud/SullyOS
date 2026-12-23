/**
 * 内置应用的停用名单。行为说明见 docs/builtin-app-toggle.md。
 *
 * 存在 localStorage，按用户空间隔离，进备份。不做内存缓存：缓存一份的话，切换用户空间后会读到上一个人的名单。
 */
import { useMemo, useSyncExternalStore } from 'react';
import { AppID } from '../types';

export const DISABLED_APPS_KEY = 'os_disabled_apps_v1';
export const DISABLED_APPS_CHANGED_EVENT = 'sullyos:disabled-apps-changed';

/**
 * 能停用的内置应用。加新的之前先核对它没打开时在跑什么、往聊天和别的应用里放什么，
 * 把停止逻辑补齐再加进来（docs/builtin-app-toggle.md「加一个可停用的应用」）。
 */
export const DISABLEABLE_APP_IDS: ReadonlySet<string> = new Set<string>([
    AppID.FriendFeed, AppID.VRWorld, AppID.DesktopPet,
    AppID.Social, AppID.Study, AppID.Game, AppID.Novel, AppID.Songwriting, AppID.HotNews,
    AppID.Guidebook, AppID.LifeSim, AppID.Journal, AppID.SpecialMoments, AppID.AppMarket,
]);

const readRaw = (): string | null => {
    try { return localStorage.getItem(DISABLED_APPS_KEY); } catch { return null; /* 没有存储的环境（测试、Worker）等同于没停用 */ }
};

/** 只认可停用的应用：名单可能来自备份，混进设置或应用管理的话用户就没有地方恢复。 */
export const cleanDisabledApps = (value: unknown): string[] =>
    Array.isArray(value) ? [...new Set(value)].filter((id): id is string => typeof id === 'string' && DISABLEABLE_APP_IDS.has(id)) : [];

const parse = (raw: string | null): ReadonlySet<string> => {
    if (!raw) return new Set();
    try { return new Set(cleanDisabledApps(JSON.parse(raw))); } catch (error) {
        console.warn('[disabledApps] 停用名单无法解析，按全部启用处理', error);
        return new Set();
    }
};

export const readDisabledApps = (): ReadonlySet<string> => parse(readRaw());
export const isAppDisabled = (appId: string): boolean => readDisabledApps().has(appId);

export const writeDisabledApps = (ids: unknown): void => {
    localStorage.setItem(DISABLED_APPS_KEY, JSON.stringify(cleanDisabledApps(ids)));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(DISABLED_APPS_CHANGED_EVENT));
};

/** 本页写入发自定义事件，别的标签页写入只触发 storage 事件，两种都要听。 */
export const subscribeDisabledApps = (onChange: () => void): (() => void) => {
    const onStorage = (e: StorageEvent) => { if (e.key === DISABLED_APPS_KEY || e.key === null) onChange(); };
    window.addEventListener(DISABLED_APPS_CHANGED_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
        window.removeEventListener(DISABLED_APPS_CHANGED_EVENT, onChange);
        window.removeEventListener('storage', onStorage);
    };
};

/** 快照用原始字符串，useSyncExternalStore 才能按值判断有没有变。 */
export const useDisabledApps = (): ReadonlySet<string> => {
    const raw = useSyncExternalStore(subscribeDisabledApps, readRaw, () => null);
    return useMemo(() => parse(raw), [raw]);
};
