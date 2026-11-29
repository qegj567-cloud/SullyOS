import { describe, expect, it } from 'vitest';
import { AppID } from '../types';
import type { AppLock } from './appLock';
import { isViewingChatWith } from './appLockChatVisibility';

const now = 1_000_000;
const lockOn = (targetId: string, until = now + 60_000): AppLock => ({ kind: 'chat', targetId, byCharId: 'c1', until, at: now - 1000 });
const inChatWith = (activeCharId: string) => ({ activeApp: AppID.Chat, activeCharId });

describe('isViewingChatWith', () => {
    it('开着和这个角色的聊天、没锁时算在看', () => {
        expect(isViewingChatWith(inChatWith('c2'), 'c2', [], now)).toBe(true);
    });

    it('窗口被锁时算没在看，未读不能被吞', () => {
        expect(isViewingChatWith(inChatWith('c2'), 'c2', [lockOn('c2')], now)).toBe(false);
    });

    it('锁到期后恢复成在看', () => {
        expect(isViewingChatWith(inChatWith('c2'), 'c2', [lockOn('c2', now)], now)).toBe(true);
    });

    it('别人的窗口被锁、App 被锁都不影响', () => {
        const appLock: AppLock = { ...lockOn('c2'), kind: 'app' };
        expect(isViewingChatWith(inChatWith('c2'), 'c2', [lockOn('c3'), appLock], now)).toBe(true);
    });

    it('不在聊天 App 或看的是别人时算没在看', () => {
        expect(isViewingChatWith({ activeApp: AppID.Launcher, activeCharId: 'c2' }, 'c2', [], now)).toBe(false);
        expect(isViewingChatWith(inChatWith('c3'), 'c2', [], now)).toBe(false);
    });
});
