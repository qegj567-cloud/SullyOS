import { describe, expect, it } from 'vitest';
import { EMPTY_CHAT_STREAMING, patchChatStreaming, setSessionEntry, type ChatStreamingPreview, type SessionKeyedState } from './sessionKeyedState';

describe('按会话存的界面状态', () => {
    it('没变时返回同一个对象，删掉不存在的会话也不换对象', () => {
        const record = { a: 1 };
        expect(setSessionEntry(record, 'a', 1)).toBe(record);
        expect(setSessionEntry(record, 'b', null)).toBe(record);
        expect(setSessionEntry(record, 'a', null)).toEqual({});
        expect(setSessionEntry(record, 'b', 2)).toEqual({ a: 1, b: 2 });
    });

    it('私聊预览只写进发起那一轮的角色，另一个角色读到的是空预览', () => {
        let state: SessionKeyedState<ChatStreamingPreview> = {};
        state = patchChatStreaming(state, 'A', 'bubbles', ['在吗']);
        state = patchChatStreaming(state, 'A', 'handoverIds', [7]);
        expect(state.A).toEqual({ bubbles: ['在吗'], thinking: '', handoverIds: [7] });
        expect(state.B ?? EMPTY_CHAT_STREAMING).toBe(EMPTY_CHAT_STREAMING);
    });

    it('函数式更新原样返回时不触发重画，三样都清空后整份删掉', () => {
        let state: SessionKeyedState<ChatStreamingPreview> = patchChatStreaming({}, 'A', 'thinking', '想想');
        expect(patchChatStreaming(state, 'A', 'thinking', prev => prev)).toBe(state);
        expect(patchChatStreaming({}, 'A', 'bubbles', [])).toEqual({});
        state = patchChatStreaming(state, 'A', 'thinking', '');
        expect(state).toEqual({});
    });
});
