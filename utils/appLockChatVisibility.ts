/**
 * 「用户此刻正在看着和这个角色的私聊」的判断。被锁的窗口屏幕上是遮罩页，
 * 这个角色的消息要照常计未读、照常弹提示，所以窗口被锁时算「没在看」（docs/app-lock.md「锁住之后」）。
 */
import { AppID } from '../types';
import { findAppLock, type AppLock } from './appLock';

export const isViewingChatWith = (
    view: { activeApp: string; activeCharId: string | null | undefined },
    charId: string,
    locks: AppLock[],
    now: number,
): boolean => view.activeApp === AppID.Chat && view.activeCharId === charId && !findAppLock(locks, 'chat', charId, now);
