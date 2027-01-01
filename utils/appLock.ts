/**
 * 应用内锁的状态与纯逻辑。行为说明见 docs/app-lock.md。
 *
 * 锁和可锁名单都存在 localStorage（按用户空间隔离由 userSpaces 的存储外壳负责），手机锁例外：
 * 一台手机同时只有一把，各用户空间共用一份记录。读写都经 readAppLocks / writeAppLocks，调用方不用区分。
 * 不做内存缓存，每次现读：缓存一份的话，切换用户空间后会读到上一个人的锁。
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppID } from '../types';
import type { AppLockDirective, AppLockKind } from './appLockParse';
import { isAppDisabled } from './disabledApps';
import type { PhoneLockFailure, PhoneLockOutcome } from './latch';
import { SESSION_SPACE_ID } from './userSpaces';

interface AppLockBase {
    targetId: string;
    byCharId: string;
    until: number;
    at: number;
    note?: string;
}
/**
 * 手机锁在本机的记录，是 Latch 状态的副本。apps 是同时锁上的糯米机 App（上锁那一刻用户勾选的）。
 * targetId 固定是 PHONE_TARGET_ID。
 */
export interface PhoneLock extends AppLockBase {
    kind: 'phone';
    /** Latch 里那把锁的编号，只用来分辨是不是同一把。 */
    lockId: string;
    /** 上锁的角色在哪个用户空间。连带的 App 只在那里锁，角色编号也只在那里有意义。 */
    spaceId: string;
    preset?: string;
    apps: string[];
    /** 同步时认领来的，还没告诉上锁的角色：它在别的用户空间，或本机没有这个角色。 */
    unclaimed?: true;
}
/** 手机锁在别的用户空间里变了，等切回上锁角色所在的空间时补给它的系统提示。 */
export interface PhoneLockNote { spaceId: string; charId: string; event: 'ended' | 'replaced' | 'released' }
export interface PhoneLockState {
    lock: PhoneLock | null;
    /** 记过的锁编号，最近的几个。同一把锁先由同步认领、后有云端指令送到时，靠它不写第二遍。 */
    seen: string[];
    notes: PhoneLockNote[];
}
export type AppLock = (AppLockBase & { kind: 'app' | 'chat' }) | PhoneLock;
export const PHONE_TARGET_ID = 'phone';

export interface AppLockSettings {
    apps: string[];
    chat: boolean;
    chatAlsoCall: boolean;
    chatAlsoDate: boolean;
}

export const APP_LOCKS_KEY = 'os_app_locks_v1';
/** 设备状态，各用户空间共用，不进备份（userSpaces.ts、userSpaceBackup.ts）。 */
export const PHONE_LOCK_KEY = 'sullyos_phone_lock_v1';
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
    && (v.kind === 'app' || v.kind === 'chat' || (v.kind === 'phone' && typeof v.lockId === 'string' && typeof v.spaceId === 'string' && Array.isArray(v.apps)))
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

const parsePhoneState = (text: string | null): PhoneLockState => {
    let value: any = null;
    try { value = JSON.parse(text || 'null'); } catch { /* 内容损坏，按没有记录处理，下次同步补回 */ }
    return {
        lock: isLock(value?.lock) && value.lock.kind === 'phone' ? value.lock : null,
        seen: Array.isArray(value?.seen) ? value.seen : [],
        notes: Array.isArray(value?.notes) ? value.notes : [],
    };
};
const SEEN_MAX = 20;

export const readPhoneLockState = (): PhoneLockState => parsePhoneState(readRaw(PHONE_LOCK_KEY));

const storePhoneLockState = (patch: Partial<PhoneLockState>): void => {
    const next = { ...readPhoneLockState(), ...patch };
    next.seen = [...new Set([...next.seen, ...(next.lock ? [next.lock.lockId] : [])])].slice(-SEEN_MAX);
    localStorage.setItem(PHONE_LOCK_KEY, JSON.stringify(next));
};
export const writePhoneLockState = (patch: Partial<PhoneLockState>): void => {
    storePhoneLockState(patch);
    notifyChanged();
};

/** 两处存储的原文，useAppLocks 按它判断有没有变。 */
const readRawLocks = (): string => JSON.stringify([readRaw(APP_LOCKS_KEY), readRaw(PHONE_LOCK_KEY)]);
const parseRawLocks = (raw: string): AppLock[] => {
    const [locks, phone] = JSON.parse(raw);
    const { lock } = parsePhoneState(phone);
    return lock ? [...parseLocks(locks), lock] : parseLocks(locks);
};

export const readAppLocks = (): AppLock[] => parseRawLocks(readRawLocks());

export const writeAppLocks = (locks: AppLock[]): void => {
    const phone = locks.find(l => l.kind === 'phone') ?? null;
    if (phone || readPhoneLockState().lock) storePhoneLockState({ lock: phone });
    localStorage.setItem(APP_LOCKS_KEY, JSON.stringify(locks.filter(l => l.kind !== 'phone')));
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

/** 手机锁是不是这个用户空间里的角色上的。别的空间看得到它、能一键解除，但它不锁这里的 App。 */
export const isPhoneLockHere = (lock: PhoneLock): boolean => lock.spaceId === SESSION_SPACE_ID;

/** 这把锁锁不锁得住这个目标。手机锁连带锁上一批 App，不锁任何聊天窗口：用户要能回来找角色。 */
export const appLockCovers = (lock: AppLock, kind: 'app' | 'chat', targetId: string): boolean => lock.kind === 'phone'
    ? kind === 'app' && isPhoneLockHere(lock) && lock.apps.includes(targetId)
    : lock.kind === kind && lock.targetId === targetId;

/** 目标只要还有一把没到期的锁就是锁着的；多把时返回到期最晚的那把（遮罩页按它倒计时）。 */
export const findAppLock = (locks: AppLock[], kind: 'app' | 'chat', targetId: string, now: number): AppLock | null => {
    let found: AppLock | null = null;
    for (const lock of activeAppLocks(locks, now)) {
        if (appLockCovers(lock, kind, targetId) && (!found || lock.until > found.until)) found = lock;
    }
    return found;
};

/** 是不是这个角色的锁。两个空间里可以有编号相同的角色，手机锁还要看空间。 */
const isLockBy = (lock: AppLock, charId: string): boolean => lock.byCharId === charId && (lock.kind !== 'phone' || isPhoneLockHere(lock));

const sameTarget = (a: Pick<AppLock, 'kind' | 'targetId'>, b: Pick<AppLock, 'kind' | 'targetId'>) =>
    a.kind === b.kind && a.targetId === b.targetId;

/** 同一个角色对同一个目标再次上锁，覆盖之前那把；别的角色的锁不动。手机同时只有一把，新的一定换下旧的。 */
export const addAppLock = (locks: AppLock[], lock: AppLock): AppLock[] =>
    [...locks.filter(l => !((l.kind === 'phone' || l.byCharId === lock.byCharId) && sameTarget(l, lock))), lock];

/** 只解这个角色自己设下的锁；不带目标时解它的全部。 */
export const removeAppLocksByChar = (
    locks: AppLock[],
    charId: string,
    target?: Pick<AppLock, 'kind' | 'targetId'>,
): AppLock[] => locks.filter(l => !(isLockBy(l, charId) && (!target || sameTarget(l, target))));

export const appLocksByChar = (locks: AppLock[], charId: string, now: number): AppLock[] =>
    activeAppLocks(locks, now).filter(l => isLockBy(l, charId));

export const listLockableApps = <T extends LockableApp>(installedApps: T[]): T[] =>
    installedApps.filter(app => !ALWAYS_OPEN_APP_IDS.has(app.id));

/** 这个 App 此刻能不能被锁：在名单里、不是始终可用的、没有停用。 */
export const isAppListed = (settings: AppLockSettings, appId: string): boolean =>
    settings.apps.includes(appId) && !ALWAYS_OPEN_APP_IDS.has(appId) && !isAppDisabled(appId);

/** 手机锁此刻连带锁上哪些 App。 */
export const appsLockedWithPhone = (settings: AppLockSettings, apps: LockableApp[]): string[] =>
    apps.filter(app => isAppListed(settings, app.id)).map(app => app.id);

/** 系统提示和一键解除时列出的目标名：App 写名字，联系人写「和 XX 的聊天窗口」。 */
export const appLockTargetLabel = (
    lock: Pick<AppLock, 'kind' | 'targetId'>,
    ctx: { characters: { id: string; name: string }[]; apps: LockableApp[] },
): string => {
    if (lock.kind === 'phone') return '手机';
    if (lock.kind === 'app') return ctx.apps.find(a => a.id === lock.targetId)?.name ?? lock.targetId;
    const name = ctx.characters.find(c => c.id === lock.targetId)?.name ?? lock.targetId;
    return `和${name}的聊天窗口`;
};

const norm = (s: string) => s.trim().toLowerCase();
const SELF_WORDS = new Set(['自己', '我', 'self']);

export interface ResolvedAppLockTarget { kind: 'app' | 'chat'; targetId: string; displayName: string }

export const resolveAppLockTarget = (
    directive: AppLockDirective,
    ctx: { characters: { id: string; name: string }[]; lockableApps: LockableApp[]; selfCharId: string },
): ResolvedAppLockTarget | null => {
    const { kind, target } = directive;
    if (!kind || !target || kind === 'phone') return null; // 手机锁的目标是 Latch 的预设名，由 latch.ts 对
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

/** ended：同一条消息重放时，那把手机锁已经结束了。 */
export type AppLockSkipReason = 'disabled' | 'unknown-target' | 'not-lockable' | 'expired' | 'not-locked' | 'duplicate' | 'ended';

export type AppLockExecResult =
    | { status: 'applied'; op: 'lock' | 'unlock'; notice: string }
    | { status: 'skipped'; reason: AppLockSkipReason }
    /** 真机没锁成或没解开。糯米机里跟着不锁、不解，写一条系统提示说明原因。 */
    | { status: 'failed'; op: 'lock' | 'unlock'; reason: PhoneLockFailure; notice: string };

/** 要先动真机：调用方去找 Latch 执行，再带着 phone 结果重来一次。 */
export interface PhoneLockNeeded { status: 'phone-needed' }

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
    /** 本机记过的手机锁编号（PhoneLockState.seen）。 */
    seenPhoneLocks: string[];
    /** 连接过 Latch。没连接时手机不在可锁的范围里。 */
    latchConnected: boolean;
    /** 真机那一半的结果：云端执行过的随消息带来，其余由调用方执行后补上。 */
    phone?: PhoneLockOutcome;
}

const PHONE_FAILURE_TEXT: Record<Exclude<PhoneLockFailure, 'unknown'>, string> = {
    occupied: '手机上已有其他锁定',
    preset: '没有找到对应的白名单预设',
    key: 'Latch 密钥已失效',
    network: '未收到 Latch 的响应',
    server: 'Latch 返回了错误',
};
/** 手机没锁上、没解开时写给角色的话。结果未知的单独说：没有确认过，不能说没有锁上。 */
const phoneLockFailedText = (name: string, reason: PhoneLockFailure): string => reason === 'unknown'
    ? `${name} 尝试锁定手机，但未收到 Latch 的确认，暂时无法确定手机是否已锁定`
    : `${name} 没有锁上手机：${PHONE_FAILURE_TEXT[reason]}`;
const phoneUnlockFailedText = (reason: PhoneLockFailure): string => reason === 'unknown'
    ? '尝试解开手机时未收到 Latch 的确认，暂时无法确定手机是否已解锁'
    : `没有解开手机：${PHONE_FAILURE_TEXT[reason]}，手机仍处于锁定状态`;
export const phoneLockedText = (name: string, minutes: number, preset?: string): string =>
    `${name} 锁了『手机』${minutes} 分钟${preset ? `，白名单预设「${preset}」` : ''}`;

/** 服务器上已经生效、但手机没收到推送时，接在系统提示后面。 */
const pushRemark = (push: string, effect: string): string => push === 'failed' ? `，推送未送达，打开 Latch 后${effect}`
    : push === 'partial' ? `，部分设备未收到推送，打开 Latch 后${effect}` : '';

/** 纯逻辑版的执行：返回新的锁列表（顺手去掉已到期的）和结果。规则见 docs/app-lock.md「执行时的规则」。 */
export const executeAppLockDirective = (input: ExecuteAppLockInput): { locks: AppLock[]; result: AppLockExecResult | PhoneLockNeeded } => {
    const { directive, char, messageTime, now, settings, characters, lockableApps, phone } = input;
    const locks = activeAppLocks(input.locks, now);
    const skip = (reason: AppLockSkipReason) => ({ locks, result: { status: 'skipped', reason } as AppLockExecResult });
    // 开关没开时解锁也不执行：关掉开关不解除已有的锁，那些锁等到期或由用户一键解除。
    if (!char.appLockEnabled) return skip('disabled');

    const labelCtx = { characters, apps: lockableApps };
    const ownLocks = appLocksByChar(locks, char.id, now);
    const ownPhone = ownLocks.find(l => l.kind === 'phone');

    if (directive.op === 'unlock' && (directive.kind === 'phone' || !directive.target)) {
        // 手机锁没锁着由 Latch 说了算，本机没有记录也要去解
        if (!phone && input.latchConnected) return { locks, result: { status: 'phone-needed' } };
        const failure = phone && !phone.ok && phone.reason !== 'ended' && (ownPhone || directive.kind === 'phone') ? phone.reason : null;
        // 云端晚到的解锁，解开的可能是更早的一把，此刻记着的这把留给同步去核对
        const phoneReleased = !!phone?.ok && (ownPhone ? !phone.lockId || phone.lockId === ownPhone.lockId : !!phone.lockId);
        const released = ownLocks.filter(l => l.kind === 'phone' ? phoneReleased : !directive.kind);
        if (!released.length && !phoneReleased && !failure) return skip('not-locked');
        const remaining = locks.filter(l => !released.includes(l));
        const labels = [...(phoneReleased ? ['手机'] : []), ...released.filter(l => l.kind !== 'phone').map(l => appLockTargetLabel(l, labelCtx))].join('、');
        if (failure) return {
            locks: remaining,
            result: {
                status: 'failed', op: 'unlock', reason: failure,
                notice: `${char.name} ${labels ? `解开了自己设下的锁：${labels}，但` : ''}${phoneUnlockFailedText(failure)}`,
            },
        };
        const remark = phoneReleased && phone?.ok ? pushRemark(phone.push, '解除锁定') : '';
        return {
            locks: remaining,
            result: {
                status: 'applied', op: 'unlock',
                notice: directive.kind === 'phone' ? `${char.name} 解开了『手机』${remark}` : `${char.name} 解开了自己设下的全部锁：${labels}${remark}`,
            },
        };
    }

    const until = directive.op === 'lock' ? messageTime + directive.minutes * 60_000 : 0;

    if (directive.op === 'lock' && directive.kind === 'phone') {
        if (!phone) {
            if (!input.latchConnected) return skip('not-lockable');
            if (until <= now) return skip('expired');
            if (ownPhone?.until === until) return skip('duplicate');
            return { locks, result: { status: 'phone-needed' } };
        }
        if (!phone.ok) {
            if (phone.reason === 'ended') return skip('ended');
            return { locks, result: { status: 'failed', op: 'lock', reason: phone.reason, notice: phoneLockFailedText(char.name, phone.reason) } };
        }
        // 同步已经认领过，或同一条消息重放
        if (!phone.lockId || input.seenPhoneLocks.includes(phone.lockId)) return skip('duplicate');
        const lock: PhoneLock = {
            kind: 'phone', targetId: PHONE_TARGET_ID, byCharId: char.id, spaceId: SESSION_SPACE_ID, until: phone.until ?? until, at: messageTime,
            lockId: phone.lockId, apps: appsLockedWithPhone(settings, lockableApps),
            ...(phone.preset ? { preset: phone.preset } : {}),
            ...(directive.note ? { note: directive.note } : {}),
        };
        return {
            // 云端锁的送到时可能已经过期：真机确实锁过，照样写系统提示，只是不再记成生效
            locks: lock.until > now ? addAppLock(locks, lock) : locks,
            result: {
                status: 'applied', op: 'lock',
                notice: `${phoneLockedText(char.name, directive.minutes, phone.preset)}${pushRemark(phone.push, '开始锁定')}`,
            },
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
    if (!(resolved.kind === 'app' ? isAppListed(settings, resolved.targetId) : settings.chat)) return skip('not-lockable');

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
    const onStorage = (e: StorageEvent) => { if (e.key === APP_LOCKS_KEY || e.key === PHONE_LOCK_KEY || e.key === null) onChange(); };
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
    const raw = useSyncExternalStore(subscribeAppLocks, readRawLocks, () => '[null,null]');
    const [tick, setTick] = useState(0);
    const active = useMemo(() => activeAppLocks(parseRawLocks(raw), Date.now()), [raw, tick]);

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
