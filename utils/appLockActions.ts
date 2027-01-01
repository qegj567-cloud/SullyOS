/**
 * 应用内锁带副作用的一层：读写锁状态、锁真机并与 Latch 同步、往私聊里写系统提示。纯逻辑在 appLock.ts，Latch 的接口在 latch.ts。
 *
 * 这里写的系统消息 role 为 system、metadata.source 标明来源：它们只进聊天记录，不触发回复，
 * 也不算离开后消息的计时起点（awayMessageCore 只认用户发言和见面/通话来源）。
 */
import type { CharacterProfile, UserProfile } from '../types';
import { DB } from './db';
import { resolveCharacterUser } from './userPersona';
import { INSTALLED_APPS } from '../constants';
import {
    activeAppLocks,
    appLockTargetLabel,
    appsLockedWithPhone,
    executeAppLockDirective,
    isPhoneLockHere,
    listLockableApps,
    PHONE_TARGET_ID,
    phoneLockedText,
    readAppLockSettings,
    readAppLocks,
    readPhoneLockState,
    writeAppLocks,
    writePhoneLockState,
    type AppLock,
    type AppLockExecResult,
    type LockableApp,
    type PhoneLock,
    type PhoneLockNote,
} from './appLock';
import type { AppLockDirective } from './appLockParse';
import { fetchLatchPresets, fetchPhoneLock, lockPhone, phoneLockReference, readPhoneLockReference, unlockPhone, type LatchLock, type PhoneLockOutcome } from './latch';
import { activeLatch, noteLatchPresets, readLatchConnection } from './latchConnection';
import { listUserSpaces, SESSION_SPACE_ID } from './userSpaces';

export const APP_LOCK_SOURCE = 'app-lock';
export const APP_LOCK_USER_RELEASE_SOURCE = 'app-lock-user-release';
/** 手机没锁成、没解开，和手机锁在别处提前结束。和 app-lock 分开：年度报告按那个来源数锁过几次。 */
export const APP_LOCK_PHONE_NOTE_SOURCE = 'app-lock-phone-note';

type LockingChar = Pick<CharacterProfile, 'id' | 'name' | 'appLockEnabled'>;
/** 一条锁指令，连同云端已经执行过的真机那一半（没有就由本机执行）。 */
export type AppLockAction = AppLockDirective & { phone?: PhoneLockOutcome };

const saveNotice = (charId: string, content: string, source: string, metadata?: Record<string, any>) => DB.saveMessage({
    charId,
    role: 'system',
    type: 'system',
    content,
    metadata: { ...(metadata || {}), source },
});

// ─── 手机锁 ───────────────────────────────────────────────────────────────

/**
 * 动手机锁的步骤逐个进行：请求 Latch 到写回本机之间不插别的，
 * 否则同步读到的旧状态会把等待期间刚锁上的那把清掉。排进来的步骤里不能再等另一个排队的。
 */
let phoneQueue: Promise<unknown> = Promise.resolve();
const inPhoneQueue = <T>(step: () => Promise<T>): Promise<T> => {
    const done = phoneQueue.then(step);
    phoneQueue = done.catch(() => { /* 错误由调用方处理，这里只管排队 */ });
    return done;
};

/** 同步时写的系统提示后面没有气泡跟着，聊天正开着的话要喊它刷新。 */
const saveSyncNotice = async (charId: string, content: string, source: string): Promise<void> => {
    await saveNotice(charId, content, source);
    window.dispatchEvent(new CustomEvent('active-msg-progress', { detail: { charId } }));
};

/** 本机记着的、没到期的手机锁。 */
const currentPhoneLock = (): PhoneLock | null => {
    const { lock } = readPhoneLockState();
    return lock && lock.until > Date.now() ? lock : null;
};

/** 手机锁着时，这里同时锁上哪些 App。 */
const appsToLock = (): string[] => appsLockedWithPhone(readAppLockSettings(), listLockableApps(INSTALLED_APPS));

/** 结束手机上 owns 认的那把锁。编号记下来：锁上它的那条云端消息晚到时，不再当成一把新的。 */
const endPhoneLock = async (owns: (lock: LatchLock) => boolean): Promise<PhoneLockOutcome> => {
    const access = activeLatch();
    if (!access) return { ok: false, reason: 'key' };
    const outcome = await unlockPhone(access, owns);
    if (outcome.ok && outcome.lockId) writePhoneLockState({ seen: [...readPhoneLockState().seen, outcome.lockId] });
    return outcome;
};

/** 让 Latch 执行一条手机锁指令。 */
const runPhoneDirective = async (directive: AppLockDirective, charId: string, messageTime: number, identity: string, signal?: AbortSignal): Promise<PhoneLockOutcome> => {
    const reference = phoneLockReference(SESSION_SPACE_ID, charId);
    if (directive.op === 'unlock') return endPhoneLock(lock => lock.reference === reference);
    const access = activeLatch();
    return access ? lockPhone(access, {
        preset: directive.target, until: messageTime + directive.minutes * 60_000, note: directive.note,
        reference, identity, signal, onPresets: presets => noteLatchPresets(access, presets),
    }) : { ok: false, reason: 'key' };
};

/** 手机锁在别处变了，告诉上锁的角色。它在别的用户空间时先记下，等切回那里再写：会话只读写自己空间的数据。 */
const tellLocker = async (note: PhoneLockNote): Promise<void> => {
    if (note.spaceId !== SESSION_SPACE_ID) {
        if (!listUserSpaces().some(space => space.id === note.spaceId)) return; // 本机没有这个空间，没有谁可以告诉
        writePhoneLockState({ notes: [...readPhoneLockState().notes, note] });
        return;
    }
    const char = await DB.getCharacter(note.charId);
    if (!char) return;
    if (note.event === 'released') await saveUserRelease(char, '手机', await DB.getUserProfile());
    else await saveSyncNotice(char.id, `${char.name} 设下的手机锁定${note.event === 'replaced' ? '已被其他锁定取代' : '已提前结束'}`, APP_LOCK_PHONE_NOTE_SOURCE);
};

/**
 * 认领来的锁，上锁的角色在本机就连带锁上 App 并告诉它，不论开关开没开：关掉开关不影响已有的锁。
 * 角色在别的用户空间的，等切回那里再做。本机找不到这个角色时只留记录：同一把密钥可能被另一份糯米机共用，
 * 这把锁多半是那边的，不能据此结束它，也不知道该告诉谁。
 */
const settleClaim = async (lock: PhoneLock): Promise<void> => {
    const char = isPhoneLockHere(lock) ? await DB.getCharacter(lock.byCharId) : null;
    if (!char) return;
    const { unclaimed: _, ...settled } = lock;
    writePhoneLockState({ lock: { ...settled, apps: appsToLock() } });
    await saveSyncNotice(char.id, phoneLockedText(char.name, Math.max(1, Math.round((lock.until - lock.at) / 60_000)), lock.preset), APP_LOCK_SOURCE);
};

const syncNow = async (discarded: AppLockAction[]): Promise<void> => {
    const { lock: known, notes, seen } = readPhoneLockState();
    const mine = notes.filter(note => note.spaceId === SESSION_SPACE_ID);
    if (mine.length) writePhoneLockState({ notes: notes.filter(note => !mine.includes(note)) });
    for (const note of mine) await tellLocker(note);

    const access = activeLatch();
    if (!access) return;
    // 已经执行过、告诉过角色的不算丢弃
    const settled = (id: string) => seen.includes(id) && !(known?.unclaimed && known.lockId === id);
    const dropped = discarded.flatMap(({ op, phone }) => op === 'lock' && phone?.ok && phone.lockId && !settled(phone.lockId) ? [phone.lockId] : []);
    if (dropped.length) await endPhoneLock(lock => dropped.includes(lock.id));

    const current = await fetchPhoneLock(access);
    const owner = current?.until ? readPhoneLockReference(current.reference) : null;
    const recorded = currentPhoneLock();
    if (recorded && recorded.lockId !== current?.id) {
        writePhoneLockState({ lock: null });
        // 同一个角色换了一把（改时长），认领时会告诉它，这里不说
        if (owner?.spaceId !== recorded.spaceId || owner.charId !== recorded.byCharId) {
            await tellLocker({ spaceId: recorded.spaceId, charId: recorded.byCharId, event: current ? 'replaced' : 'ended' });
        }
    }
    if (!current || !owner) return;
    if (recorded?.lockId !== current.id) {
        const presets = await fetchLatchPresets(access).catch((error: unknown) => {
            console.warn('[latch] 认领手机锁时未能读取白名单预设', error);
            return [];
        });
        const preset = presets.find(item => item.id === current.presetId)?.name;
        const seenBefore = seen.includes(current.id);
        writePhoneLockState({ lock: {
            kind: 'phone', targetId: PHONE_TARGET_ID, lockId: current.id, spaceId: owner.spaceId, byCharId: owner.charId,
            at: Date.parse(current.from), until: Date.parse(current.until!),
            apps: seenBefore && owner.spaceId === SESSION_SPACE_ID ? appsToLock() : [],
            ...(preset ? { preset } : {}), ...(current.note ? { note: current.note } : {}),
            ...(seenBefore ? {} : { unclaimed: true }),
        } });
    }
    const lock = currentPhoneLock();
    if (lock?.unclaimed) await settleClaim(lock);
};

/**
 * 和 Latch 核对一次手机锁，以它的状态为准：糯米机的锁本机没记的认领，记着而已经不在的清掉，都告诉上锁的角色。
 * 本机没接住的锁（响应丢了、云端锁好后消息没处理成、别的空间锁的）全靠这里补上，不在各处另做补救。
 * 只认领和显示，不结束任何没人要的锁：那只是从本机数据推断的。
 * discarded 是不再处理的回复里的指令（用户停止、收到时角色已删除），其中真机已经锁上、没执行过的先解开。
 * 什么时候调用见 docs/app-lock.md「同步」。不轮询；读不到状态时保持原样，等下一次。
 */
export const syncPhoneLock = (discarded: AppLockAction[] = []): Promise<void> => inPhoneQueue(() => syncNow(discarded)).catch((error: unknown) => {
    console.warn('[latch] 同步手机锁定状态失败', error);
});

// ─── 执行角色的指令 ───────────────────────────────────────────────────────

/**
 * 逐条执行一条回复里的锁指令，写回状态，并对执行成功、或手机没锁成的每条写一条系统提示。返回每条的结果。
 * 锁手机要等 Latch 回应，所以每条都现读现写：等待期间别处可能改过锁（用户一键解除、另一个角色的消息）。
 * metadata 合进系统提示：主动消息带上和正文气泡相同的继承标记，重试时认得出这条是哪趟留下的。
 * signal：用户停止了这条回复。后面的指令不再执行，还没发出的上锁不再发，已经发出的等它有结果再解开。
 */
export const applyAppLockDirectives = async ({ char, directives, messageTime, characters, lockableApps, metadata, signal }: {
    char: LockingChar;
    directives: AppLockAction[];
    messageTime: number;
    characters: { id: string; name: string }[];
    lockableApps: LockableApp[];
    metadata?: Record<string, any>;
    signal?: AbortSignal;
}): Promise<AppLockExecResult[]> => {
    const results: AppLockExecResult[] = [];
    let stopped: AppLockAction | null = null;
    for (const [index, action] of directives.entries()) {
        const step = async () => {
            if (signal?.aborted) return;
            const run = (phone: PhoneLockOutcome | undefined) => executeAppLockDirective({
                directive: action, char, messageTime, now: Date.now(), locks: readAppLocks(), settings: readAppLockSettings(),
                characters, lockableApps, seenPhoneLocks: readPhoneLockState().seen, latchConnected: !!readLatchConnection(), phone,
            });
            let { locks, result } = run(action.phone);
            if (result.status === 'phone-needed') {
                const phone = await runPhoneDirective(action, char.id, messageTime, `${char.id}|${messageTime}|${index}`, signal);
                if (signal?.aborted) { stopped = { ...action, phone }; return; }
                ({ locks, result } = run(phone));
            }
            // 云端锁好之后、指令送到之前用户关掉了开关：这把就是这条指令锁的，结束它
            const { phone } = action;
            if (result.status === 'skipped' && result.reason === 'disabled' && action.op === 'lock' && phone?.ok) {
                await endPhoneLock(lock => lock.id === phone.lockId);
            }
            results.push(result as AppLockExecResult); // 带着结果执行的不会再要求动真机
            if (result.status === 'skipped') return;
            writeAppLocks(locks);
            await saveNotice(char.id, (result as Exclude<AppLockExecResult, { status: 'skipped' }>).notice, result.status === 'applied' ? APP_LOCK_SOURCE : APP_LOCK_PHONE_NOTE_SOURCE, metadata);
        };
        await (action.kind === 'phone' || !action.kind ? inPhoneQueue(step) : step());
        if (signal?.aborted) break;
    }
    if (stopped) await syncPhoneLock([stopped]);
    else if (results.some(result => result.status === 'failed' && result.reason === 'unknown')) void syncPhoneLock();
    return results;
};

const saveUserRelease = (char: Pick<CharacterProfile, 'id' | 'name' | 'userPersona'>, labels: string, userProfile: UserProfile | null) => {
    const who = (userProfile && resolveCharacterUser(userProfile, char).name?.trim()) || '用户';
    return saveNotice(char.id, `${who} 在设置里解除了 ${char.name} 设下的锁：${labels}`, APP_LOCK_USER_RELEASE_SOURCE);
};

/**
 * 设置里的一键解除：清掉全部锁，给每个仍然存在的上锁角色写一条只列它那几把的系统消息。
 * 手机锁不管是哪个用户空间的角色上的都解。phoneOnly 只结束手机锁，断开 Latch 时用：
 * 断开之后角色和用户都没法再从这里解开它，所以本机没有记录也要去问一次。
 * 糯米机里的锁先当场解开，再去结束手机锁。没能结束的手机锁留着条目（不再锁任何糯米机 App），用户可以再点一次。
 * 返回值 phone：done 是手机上已经没有糯米机的锁；locked 是记着一把、没能结束；unknown 是本机没有记录，也没能问到。
 * 消息里写用户的名字而不是「你」：这条会进角色的上下文，「你」在那里指的是角色自己。
 * 名字按角色解析：给这个角色单独设过用户名时，它在上下文里认得的是那个名字。
 */
export const releaseAllAppLocksByUser = async ({ characters, apps, userProfile, phoneOnly }: {
    characters: Pick<CharacterProfile, 'id' | 'name' | 'userPersona'>[];
    apps: LockableApp[];
    userProfile: UserProfile;
    phoneOnly?: boolean;
}): Promise<{ released: number; phone: 'done' | 'locked' | 'unknown' }> => {
    const locks = activeAppLocks(readAppLocks(), Date.now());
    const released = new Map<string, string[]>();
    const add = (charId: string, label: string) => released.set(charId, [...(released.get(charId) ?? []), label]);
    let count = 0;
    writeAppLocks(locks.flatMap((l): AppLock[] => l.kind === 'phone' ? [{ ...l, apps: [] }] : phoneOnly ? [l] : []));
    const phone = await inPhoneQueue(async () => {
        const recorded = currentPhoneLock(); // 排在前面的同步可能刚认领到一把
        if (!recorded && !phoneOnly) return 'done';
        const owners: { spaceId: string; charId: string }[] = [];
        const outcome = await endPhoneLock(lock => {
            const owner = readPhoneLockReference(lock.reference);
            if (owner) owners.push(owner);
            return !!owner;
        });
        if (!outcome.ok) {
            if (recorded) writePhoneLockState({ lock: { ...recorded, apps: [] } });
            return recorded ? 'locked' : 'unknown';
        }
        writePhoneLockState({ lock: null });
        const owner = owners[0] ?? (recorded && { spaceId: recorded.spaceId, charId: recorded.byCharId });
        if (!owner) return 'done';
        count += 1;
        if (owner.spaceId === SESSION_SPACE_ID) add(owner.charId, '手机');
        else await tellLocker({ ...owner, event: 'released' });
        return 'done';
    });
    for (const lock of phoneOnly ? [] : locks) {
        if (lock.kind === 'phone') continue;
        count += 1;
        add(lock.byCharId, appLockTargetLabel(lock, { characters, apps }));
    }
    for (const [charId, labels] of released) {
        const char = characters.find(c => c.id === charId);
        if (char) await saveUserRelease(char, labels.join('、'), userProfile);
    }
    return { released: count, phone };
};
