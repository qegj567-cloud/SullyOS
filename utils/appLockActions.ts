/**
 * 应用内锁带副作用的一层：读写锁状态、往私聊里写系统提示。纯逻辑在 appLock.ts。
 *
 * 这里写的系统消息 role 为 system、metadata.source 标明来源：它们只进聊天记录，不触发回复，
 * 也不算离开后消息的计时起点（awayMessageCore 只认用户发言和见面/通话来源）。
 */
import type { CharacterProfile, UserProfile } from '../types';
import { DB } from './db';
import { resolveCharacterUser } from './userPersona';
import {
    activeAppLocks,
    appLockTargetLabel,
    executeAppLockDirective,
    readAppLockSettings,
    readAppLocks,
    writeAppLocks,
    type AppLock,
    type AppLockExecResult,
    type LockableApp,
} from './appLock';
import type { AppLockDirective } from './appLockParse';

export const APP_LOCK_SOURCE = 'app-lock';
export const APP_LOCK_USER_RELEASE_SOURCE = 'app-lock-user-release';

type LockingChar = Pick<CharacterProfile, 'id' | 'name' | 'appLockEnabled'>;

const saveNotice = (charId: string, content: string, source: string, metadata?: Record<string, any>) => DB.saveMessage({
    charId,
    role: 'system',
    type: 'system',
    content,
    metadata: { ...(metadata || {}), source },
});

/**
 * 逐条执行一条回复里的锁指令，写回状态，并对执行成功的每条写一条系统提示。返回每条的结果。
 * metadata 合进系统提示：主动消息带上和正文气泡相同的继承标记，重试时认得出这条是哪趟留下的。
 */
export const applyAppLockDirectives = async ({ char, directives, messageTime, characters, lockableApps, metadata }: {
    char: LockingChar;
    directives: AppLockDirective[];
    messageTime: number;
    characters: { id: string; name: string }[];
    lockableApps: LockableApp[];
    metadata?: Record<string, any>;
}): Promise<AppLockExecResult[]> => {
    if (!directives.length) return [];
    const now = Date.now();
    const settings = readAppLockSettings();
    let locks = readAppLocks();
    const results: AppLockExecResult[] = [];
    for (const directive of directives) {
        const out = executeAppLockDirective({ directive, char, messageTime, now, locks, settings, characters, lockableApps });
        locks = out.locks;
        results.push(out.result);
    }
    if (results.some(r => r.status === 'applied')) writeAppLocks(locks);
    for (const r of results) {
        if (r.status === 'applied') await saveNotice(char.id, r.notice, APP_LOCK_SOURCE, metadata);
    }
    return results;
};

/**
 * 设置里的一键解除：清掉全部锁，给每个仍然存在的上锁角色写一条只列它那几把的系统消息。返回解除的锁数。
 * 消息里写用户的名字而不是「你」：这条会进角色的上下文，「你」在那里指的是角色自己。
 * 名字按角色解析：给这个角色单独设过用户名时，它在上下文里认得的是那个名字。
 */
export const releaseAllAppLocksByUser = async ({ characters, apps, userProfile }: {
    characters: Pick<CharacterProfile, 'id' | 'name' | 'userPersona'>[];
    apps: LockableApp[];
    userProfile: UserProfile;
}): Promise<number> => {
    const active = activeAppLocks(readAppLocks(), Date.now());
    writeAppLocks([]);
    const byChar = new Map<string, AppLock[]>();
    for (const lock of active) byChar.set(lock.byCharId, [...(byChar.get(lock.byCharId) ?? []), lock]);
    for (const [charId, locks] of byChar) {
        const char = characters.find(c => c.id === charId);
        if (!char) continue;
        const who = resolveCharacterUser(userProfile, char).name?.trim() || '用户';
        const labels = locks.map(l => appLockTargetLabel(l, { characters, apps })).join('、');
        await saveNotice(charId, `${who} 在设置里解除了 ${char.name} 设下的锁：${labels}`, APP_LOCK_USER_RELEASE_SOURCE);
    }
    return active.length;
};
