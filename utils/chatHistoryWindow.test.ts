import { describe, expect, it } from 'vitest';
import type { Message } from '../types';
import { createChatHistoryWindow, expandChatHistoryWindow, mergeRecentMessages } from './chatHistoryWindow';

describe('chat history browsing window', () => {
    it('centers the initial window on a search result', () => {
        expect(createChatHistoryWindow(200, 100, 25)).toEqual({ start: 75, end: 126 });
    });

    it('clamps the initial window at both ends of history', () => {
        expect(createChatHistoryWindow(40, 3, 25)).toEqual({ start: 0, end: 29 });
        expect(createChatHistoryWindow(40, 38, 25)).toEqual({ start: 13, end: 40 });
    });

    it('expands in either direction without crossing history bounds', () => {
        const initial = { start: 25, end: 76 };
        expect(expandChatHistoryWindow(initial, 100, 'older', 30)).toEqual({ start: 0, end: 76 });
        expect(expandChatHistoryWindow(initial, 100, 'newer', 30)).toEqual({ start: 25, end: 100 });
        expect(initial).toEqual({ start: 25, end: 76 });
    });

    it('回复途中只读到末尾一截时，前面的历史留在列表里，删掉的末尾消息不再出现', () => {
        const row = (id: number, content = '') => ({ id, content } as Message);
        const all = [1, 2, 3, 4, 5].map(id => row(id));
        expect(mergeRecentMessages(all, [row(4, '改过'), row(6)]).map(m => [m.id, m.content])).toEqual([[1, ''], [2, ''], [3, ''], [4, '改过'], [6, '']]);
        expect(mergeRecentMessages(all, [])).toBe(all);
    });
});
