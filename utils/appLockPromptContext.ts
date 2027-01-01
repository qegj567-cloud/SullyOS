/**
 * 某个角色此刻该带的应用内锁提示词素材：教学文字，和它自己设下、还没到期的锁。
 * 本地私聊（chatPrompts）和定时主动消息打包（activeMsgClient）取同一份，
 * 两边各算一遍的话，云端和本地教的写法、报的锁名会悄悄走样。
 */
import { INSTALLED_APPS } from '../constants';
import type { CharacterProfile } from '../types';
import { appLocksByChar, appLockTargetLabel, isAppListed, listLockableApps, readAppLockSettings, readAppLocks } from './appLock';
import { APP_LOCK_MAX_MINUTES } from './appLockParse';
import { buildAppLockTeaching } from './appLockPrompt';
import { getCharNameById } from './charNameRegistry';
import { latchPresetLabel } from './latch';
import { readLatchConnection } from './latchConnection';

export interface AppLockPromptContext {
    teaching: string;
    /** null = 什么都不用告诉角色（没开开关，或既锁不了东西、手上也没有锁）。 */
    locks: { label: string; until: number }[] | null;
}

export const getAppLockPromptContext = (
    char: Pick<CharacterProfile, 'id' | 'appLockEnabled' | 'appLockProactive'>,
    now: number,
): AppLockPromptContext => {
    if (char.appLockEnabled !== true) return { teaching: '', locks: null };
    const settings = readAppLockSettings();
    const latch = readLatchConnection();
    const teaching = buildAppLockTeaching({
        proactive: char.appLockProactive === true,
        appNames: listLockableApps(INSTALLED_APPS).filter(app => isAppListed(settings, app.id)).map(app => app.name),
        chatLockable: settings.chat,
        // 密钥失效时锁不了，不教
        phonePresets: latch && !latch.invalid ? latch.presets.map(latchPresetLabel).filter(Boolean) : null,
        maxMinutes: APP_LOCK_MAX_MINUTES,
    });
    const ownLocks = appLocksByChar(readAppLocks(), char.id, now);
    // 名单清空后什么都锁不了，也就不教；但之前锁下的还没到期，照样让角色知道。
    if (!teaching && ownLocks.length === 0) return { teaching, locks: null };
    return {
        teaching,
        locks: ownLocks.map(lock => ({
            label: lock.kind === 'chat' && lock.targetId === char.id
                ? '你和对方的这个聊天窗口'
                : appLockTargetLabel(lock, {
                    characters: [{ id: lock.targetId, name: getCharNameById(lock.targetId) || '一位联系人' }],
                    apps: INSTALLED_APPS,
                }),
            until: lock.until,
        })),
    };
};
