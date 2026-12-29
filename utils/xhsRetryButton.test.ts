// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import MessageItem from '../components/chat/MessageItem';
import type { Message } from '../types';

it('重新获取独立于原帖链接，点击不重复，原卡只改 metadata 就能刷新', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div');
    const root = createRoot(host);
    let finish!: () => void;
    const retry = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const msg: Message = {
        id: 123, charId: 'xhs', type: 'xhs_card', role: 'user', content: '分享', timestamp: 1,
        metadata: { xhsNote: { noteId: 'a'.repeat(24), title: '分享', detailStatus: 'unavailable' } },
    };
    const render = async (message: Message, selectionMode = false, enabled = true) => {
        await act(async () => root.render(createElement(MessageItem, {
            msg: message, isFirstInGroup: true, isLastInGroup: true, selectionMode,
            activeTheme: { id: 'xhs', name: 'xhs', user: {}, ai: {} } as any,
            charAvatar: '', charName: '角色', userAvatar: '', isSelected: false,
            onLongPress: vi.fn(), onReply: vi.fn(), onToggleSelect: vi.fn(),
            onRetryXhsCard: enabled ? retry : undefined,
        })));
    };
    const button = () => host.querySelector<HTMLButtonElement>('button.sully-chat-card-action');
    try {
        await render(msg, false, false);
        expect(button()).toBeNull();
        await render(msg, true);
        expect(button()).toBeNull();
        await render({ ...msg, role: 'assistant' });
        expect(button()).toBeNull();
        await render(msg);
        expect(button()?.textContent).toBe('重新获取');
        expect(button()?.closest('a')).toBeNull();
        expect(host.querySelector('a')?.href).toContain('xiaohongshu.com');
        await act(async () => button()!.click());
        expect(button()?.disabled).toBe(true);
        button()!.click();
        expect(retry).toHaveBeenCalledTimes(1);
        expect(retry).toHaveBeenCalledWith(msg);
        await act(async () => finish());
        expect(button()?.disabled).toBe(false);
        await render({ ...msg, metadata: { xhsNote: { ...msg.metadata.xhsNote, detailStatus: 'loaded', desc: '补回正文' } } });
        expect(button()).toBeNull();
        expect(host.textContent).toContain('补回正文');
    } finally {
        await act(async () => root.unmount());
        vi.unstubAllGlobals();
    }
});
