// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHAT_GEN_EVENTS, registerEmbeddedChatView, setChatViewSnapshot } from './chatGenEvents';
import { CHAT_UNREAD_KEY, addChatUnread, clearChatUnread, getChatUnread, installChatUnread, registerChatReader, subscribeChatUnread } from './chatUnread';
import { isSharedSpaceKey } from './userSpaces';
import { canMigrateLocalKey } from './independentUserRemap';
import { privateLocalExcluded } from './userSpaceBackup';

function deliver(charId: string, event = 'active-msg-received') {
    window.dispatchEvent(new CustomEvent(event, { detail: { charId, charName: '隐私姓名', body: '消息原文' } }));
}
const sync = () => window.dispatchEvent(new StorageEvent('storage', { key: CHAT_UNREAD_KEY }));
let stop: () => void;
beforeEach(() => {
    stop = installChatUnread();
    localStorage.removeItem(CHAT_UNREAD_KEY);
    sync();
    setChatViewSnapshot(false, null);
});
afterEach(() => { stop(); vi.restoreAllMocks(); });

describe('私聊未读', () => {
    it('先收件后挂载，进度不计数，重启后只保留各角色计数', async () => {
        deliver('a', 'active-msg-progress');
        deliver('a');
        deliver('b', CHAT_GEN_EVENTS.replyArrived);
        addChatUnread('b', 3);
        expect(getChatUnread()).toEqual({ a: 1, b: 4 });
        expect(JSON.parse(localStorage.getItem(CHAT_UNREAD_KEY)!)).toEqual({ a: 1, b: 4 });
        vi.resetModules();
        expect((await import('./chatUnread')).getChatUnread()).toEqual({ a: 1, b: 4 });
        clearChatUnread('a');
        expect(getChatUnread()).toEqual({ b: 4 });
    });
    it('进入聊天的深链仍在锁屏后方，或浏览器切到后台时继续计数', () => {
        setChatViewSnapshot(false, 'a');
        deliver('a');
        setChatViewSnapshot(true, 'a');
        deliver('a'); // route entered but Chat hasn't mounted yet
        const close = registerChatReader('a');
        deliver('a');
        deliver('b');
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        deliver('a');
        close();
        expect(getChatUnread()).toEqual({ a: 3, b: 1 });
    });
    it('家园小手机可见时也算在看', () => {
        const close = registerEmbeddedChatView('a');
        const leave = registerChatReader('a');
        try { deliver('a'); } finally { close(); leave(); }
        expect(getChatUnread()).toEqual({});
    });
    it('跨标签页只同步自己空间的正常正整数，清空最后一条时移除本机键', () => {
        const refresh = vi.fn();
        const unsubscribe = subscribeChatUnread(refresh);
        localStorage.setItem(CHAT_UNREAD_KEY, JSON.stringify({ a: 3, b: -1, c: 0, d: '原文' }));
        sync();
        expect(getChatUnread()).toEqual({ a: 3 });
        clearChatUnread('a');
        expect(localStorage.getItem(CHAT_UNREAD_KEY)).toBeNull();
        expect(refresh).toHaveBeenCalledTimes(2);
        unsubscribe();
        expect(isSharedSpaceKey(CHAT_UNREAD_KEY)).toBe(false);
        expect(privateLocalExcluded(CHAT_UNREAD_KEY)).toBe(true);
        expect(canMigrateLocalKey(CHAT_UNREAD_KEY)).toBe(false);
    });
    it('配额不足时保留内存计数和原始错误', () => {
        const error = new Error('quota');
        vi.spyOn(Object.getPrototypeOf(localStorage), 'setItem').mockImplementationOnce(() => { throw error; });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        deliver('a');
        deliver('a');
        expect(getChatUnread()).toEqual({ a: 2 });
        expect(warn).toHaveBeenCalledWith(expect.any(String), error);
    });
});
