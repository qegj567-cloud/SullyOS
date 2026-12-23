/**
 * 应用内锁的状态与纯逻辑。行为说明见 docs/app-lock.md。
 *
 * 锁和可锁名单都存在 localStorage（按用户空间隔离由 userSpaces 的存储外壳负责）。
 * 不做内存缓存，每次现读：缓存一份的话，切换用户空间后会读到上一个人的锁。
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppID } from '../types';
import type { AppLockDirective, AppLockKind } from './appLockParse';
import { isAppDisabled } from './disabledApps';

export interface AppLock {
    kind: AppLockKind;
    targetId: string;
    byCharId: string;
    until: number;
    at: number;
    note?: string;
}

export interface AppLockSettings {
    apps: string[];
    chat: boolean;
    chatAlsoCall: boolean;
    chatAlsoDate: boolean;
}

export const APP_LOCKS_KEY = 'os_app_locks_v1';
export const APP_LOCK_SETTINGS_KEY = 'os_app_lock_settings_v1';
export const APP_LOCKS_CHANGED_EVENT = 'sullyos:app-locks-changed';

export const DEFAULT_APP_LOCK_SETTINGS: AppLockSettings = { apps: [], chat: false, chatAlsoCall: false, chatAlsoDate: false };

/**
 * 始终打得开、不进可锁名单的 App。设置必须在这里：一键解除在设置里。
 * 应用管理也必须在这里：停用、卸载自定义 App（以后还有收回授权）都在里面，锁住它等于拿走用户的刹车。
 * 聊天 App 本身只能按联系人锁。后几项没有桌面图标，只从别处跳进去，用户在名单里看不到它们，
 * 也就不该被角色凭名字锁上。
 */
export const ALWAYS_OPEN_APP_IDS: ReadonlySet<string> = new Set<string>([
    AppID.Launcher, AppID.Settings, AppID.AppManager, AppID.FAQ, AppID.Chat,
    AppID.SpaceManager, // 存储不足时仍可管理空间，受锁内容由空间管家单独拦截。
    AppID.ThemeMaker, AppID.Browser, AppID.Handbook, AppID.QQBridge, AppID.CharCreatorDev, AppID.WorldHome,
    AppID.CustomApp,
]);

export interface LockableApp { id: string; name: string }

// ─── 读写 ────────────────────────────────────────────────────────────────

const readRaw = (key: string): string | null => {
    try { return localStorage.getItem(key); } catch { return null; }
};

const isLock = (v: any): v is AppLock => !!v && typeof v === 'object'
    && (v.kind === 'app' || v.kind === 'chat')
    && typeof v.targetId === 'string' && !!v.targetId
    && typeof v.byCharId === 'string' && !!v.byCharId
    && Number.isFinite(v.until) && Number.isFinite(v.at)
    && (v.note === undefined || typeof v.note === 'string');

const parseLocks = (text: string | null): AppLock[] => {
    if (!text) return [];
    try {
        const value = JSON.parse(text);
        return Array.isArray(value) ? value.filter(isLock) : [];
    } catch { return []; }
};

const notifyChanged = () => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(APP_LOCKS_CHANGED_EVENT));
};

export const readAppLocks = (): AppLock[] => parseLocks(readRaw(APP_LOCKS_KEY));

export const writeAppLocks = (locks: AppLock[]): void => {
    localStorage.setItem(APP_LOCKS_KEY, JSON.stringify(locks));
    notifyChanged();
};

export const readAppLockSettings = (): AppLockSettings => {
    try {
        const value = JSON.parse(readRaw(APP_LOCK_SETTINGS_KEY) || 'null');
        if (!value || typeof value !== 'object') return { ...DEFAULT_APP_LOCK_SETTINGS };
        return {
            apps: Array.isArray(value.apps) ? value.apps.filter((id: unknown) => typeof id === 'string') : [],
            chat: value.chat === true,
            chatAlsoCall: value.chatAlsoCall === true,
            chatAlsoDate: value.chatAlsoDate === true,
        };
    } catch { return { ...DEFAULT_APP_LOCK_SETTINGS }; }
};

export const writeAppLockSettings = (settings: AppLockSettings): void => {
    localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify(settings));
    notifyChanged();
};

// ─── 纯函数 ──────────────────────────────────────────────────────────────

export const activeAppLocks = (locks: AppLock[], now: number): AppLock[] => locks.filter(l => l.until > now);

/** 目标只要还有一把没到期的锁就是锁着的；多把时返回到期最晚的那把（遮罩页按它倒计时）。 */
export const findAppLock = (locks: AppLock[], kind: AppLockKind, targetId: string, now: number): AppLock | null => {
    let found: AppLock | null = null;
    for (const lock of activeAppLocks(locks, now)) {
        if (lock.kind === kind && lock.targetId === targetId && (!found || lock.until > found.until)) found = lock;
    }
    return found;
};

const sameTarget = (a: Pick<AppLock, 'kind' | 'targetId'>, b: Pick<AppLock, 'kind' | 'targetId'>) =>
    a.kind === b.kind && a.targetId === b.targetId;

/** 同一个角色对同一个目标再次上锁，覆盖之前那把；别的角色的锁不动。 */
export const addAppLock = (locks: AppLock[], lock: AppLock): AppLock[] =>
    [...locks.filter(l => !(l.byCharId === lock.byCharId && sameTarget(l, lock))), lock];

/** 只解这个角色自己设下的锁；不带目标时解它的全部。 */
export const removeAppLocksByChar = (
    locks: AppLock[],
    charId: string,
    target?: Pick<AppLock, 'kind' | 'targetId'>,
): AppLock[] => locks.filter(l => !(l.byCharId === charId && (!target || sameTarget(l, target))));

export const appLocksByChar = (locks: AppLock[], charId: string, now: number): AppLock[] =>
    activeAppLocks(locks, now).filter(l => l.byCharId === charId);

export const listLockableApps = <T extends LockableApp>(installedApps: T[]): T[] =>
    installedApps.filter(app => !ALWAYS_OPEN_APP_IDS.has(app.id));

/** 系统提示和一键解除时列出的目标名：App 写名字，联系人写「和 XX 的聊天窗口」。 */
export const appLockTargetLabel = (
    lock: Pick<AppLock, 'kind' | 'targetId'>,
    ctx: { characters: { id: string; name: string }[]; apps: LockableApp[] },
): string => {
    if (lock.kind === 'app') return ctx.apps.find(a => a.id === lock.targetId)?.name ?? lock.targetId;
    const name = ctx.characters.find(c => c.id === lock.targetId)?.name ?? lock.targetId;
    return `和${name}的聊天窗口`;
};

const norm = (s: string) => s.trim().toLowerCase();
const SELF_WORDS = new Set(['自己', '我', 'self']);

export interface ResolvedAppLockTarget { kind: AppLockKind; targetId: string; displayName: string }

export const resolveAppLockTarget = (
    directive: AppLockDirective,
    ctx: { characters: { id: string; name: string }[]; lockableApps: LockableApp[]; selfCharId: string },
): ResolvedAppLockTarget | null => {
    const { kind, target } = directive;
    if (!kind || !target) return null;
    if (kind === 'app') {
        const t = norm(target);
        const app = ctx.lockableApps.find(a => norm(a.name) === t || norm(a.id) === t);
        return app ? { kind, targetId: app.id, displayName: app.name } : null;
    }
    const wanted = SELF_WORDS.has(norm(target)) ? null : target.trim();
    const char = wanted == null
        ? ctx.characters.find(c => c.id === ctx.selfCharId)
        : ctx.characters.find(c => c.name.trim() === wanted);
    return char ? { kind, targetId: char.id, displayName: char.name } : null;
};

export type AppLockSkipReason = 'disabled' | 'unknown-target' | 'not-lockable' | 'expired' | 'not-locked' | 'duplicate';

export type AppLockExecResult =
    | { status: 'applied'; op: 'lock' | 'unlock'; notice: string }
    | { status: 'skipped'; reason: AppLockSkipReason };

export interface ExecuteAppLockInput {
    directive: AppLockDirective;
    char: { id: string; name: string; appLockEnabled?: boolean };
    /** 这条消息生成的时刻。到期从这里算，云端消息晚到不顺延。 */
    messageTime: number;
    now: number;
    locks: AppLock[];
    settings: AppLockSettings;
    characters: { id: string; name: string }[];
    lockableApps: LockableApp[];
}

/** 纯逻辑版的执行：返回新的锁列表（顺手去掉已到期的）和结果。规则见 docs/app-lock.md「执行时的规则」。 */
export const executeAppLockDirective = (input: ExecuteAppLockInput): { locks: AppLock[]; result: AppLockExecResult } => {
    const { directive, char, messageTime, now, settings, characters, lockableApps } = input;
    const locks = activeAppLocks(input.locks, now);
    const skip = (reason: AppLockSkipReason) => ({ locks, result: { status: 'skipped', reason } as AppLockExecResult });
    // 开关没开时解锁也不执行：关掉开关不解除已有的锁，那些锁等到期或由用户一键解除。
    if (!char.appLockEnabled) return skip('disabled');

    const labelCtx = { characters, apps: lockableApps };

    if (directive.op === 'unlock' && !directive.target) {
        const own = appLocksByChar(locks, char.id, now);
        if (!own.length) return skip('not-locked');
        const labels = own.map(l => appLockTargetLabel(l, labelCtx)).join('、');
        return {
            locks: removeAppLocksByChar(locks, char.id),
            result: { status: 'applied', op: 'unlock', notice: `${char.name} 解开了自己设下的全部锁：${labels}` },
        };
    }

    const resolved = resolveAppLockTarget(directive, { characters, lockableApps, selfCharId: char.id });
    if (!resolved) return skip('unknown-target');
    const label = appLockTargetLabel(resolved, labelCtx);

    if (directive.op === 'unlock') {
        if (!appLocksByChar(locks, char.id, now).some(l => sameTarget(l, resolved))) return skip('not-locked');
        return {
            locks: removeAppLocksByChar(locks, char.id, resolved),
            result: { status: 'applied', op: 'unlock', notice: `${char.name} 解开了『${label}』` },
        };
    }

    // 调用方传进来的 App 列表没滤干净、或名单里混进了设置这类 id 时，也不能把它锁上。
    const listed = resolved.kind === 'app'
        ? settings.apps.includes(resolved.targetId) && !ALWAYS_OPEN_APP_IDS.has(resolved.targetId) && !isAppDisabled(resolved.targetId)
        : settings.chat;
    if (!listed) return skip('not-lockable');

    const until = messageTime + directive.minutes * 60_000;
    if (until <= now) return skip('expired');
    // 同一条消息重放（云端重试、回连后几轮照抄同一个标签）算出的到期时刻相同，按重复跳过，
    // 不重新计时、不再写一条系统提示。真要续锁，角色在新消息里写，到期时刻自然不同。
    if (locks.some(l => l.byCharId === char.id && sameTarget(l, resolved) && l.until === until)) return skip('duplicate');

    const lock: AppLock = {
        kind: resolved.kind,
        targetId: resolved.targetId,
        byCharId: char.id,
        until,
        at: messageTime,
        ...(directive.note ? { note: directive.note } : {}),
    };
    return {
        locks: addAppLock(locks, lock),
        result: { status: 'applied', op: 'lock', notice: `${char.name} 锁了『${label}』${directive.minutes} 分钟` },
    };
};

// ─── React ───────────────────────────────────────────────────────────────

/** 锁有变化时回调：本页写入发自定义事件，别的标签页写入只会触发 storage 事件，两种都要听。 */
export const subscribeAppLocks = (onChange: () => void): (() => void) => {
    const onStorage = (e: StorageEvent) => { if (e.key === APP_LOCKS_KEY || e.key === null) onChange(); };
    window.addEventListener(APP_LOCKS_CHANGED_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    return () => {
        window.removeEventListener(APP_LOCKS_CHANGED_EVENT, onChange);
        window.removeEventListener('storage', onStorage);
    };
};

// setTimeout 超过 2^31-1 毫秒会立刻触发；锁最长 24 小时，这里只是兜底。
const MAX_TIMER_MS = 2_147_483_647;

/**
 * 当前没到期的锁。快照用原始字符串，useSyncExternalStore 才能按值判断有没有变。
 * 到期靠一个对准最近到期时刻的定时器，加上回到前台时重查；不做轮询（docs/performance.md）。
 */
export const useAppLocks = (): AppLock[] => {
    const raw = useSyncExternalStore(subscribeAppLocks, () => readRaw(APP_LOCKS_KEY), () => null);
    const [tick, setTick] = useState(0);
    const active = useMemo(() => activeAppLocks(parseLocks(raw), Date.now()), [raw, tick]);

    useEffect(() => {
        const recheck = () => setTick(t => t + 1);
        const onVisible = () => { if (document.visibilityState === 'visible') recheck(); };
        document.addEventListener('visibilitychange', onVisible);
        const nextUntil = active.reduce<number | null>((min, l) => (min == null || l.until < min ? l.until : min), null);
        const timer = nextUntil == null
            ? undefined
            : setTimeout(recheck, Math.min(MAX_TIMER_MS, Math.max(0, nextUntil - Date.now() + 1)));
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            if (timer !== undefined) clearTimeout(timer);
        };
    }, [active]);

    return active;
};
