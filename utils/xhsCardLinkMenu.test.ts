// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

vi.hoisted(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
import MessageItem from '../components/chat/MessageItem';
import { PRESET_THEMES } from '../components/chat/ChatConstants';
import type { Message } from '../types';

afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

// iOS 只看链接元素自己的 -webkit-touch-callout，写在链接里面的元素上不起作用
it('小红书卡片只在按住「长按此处复制链接」那一行时放行系统链接菜单，其余部分仍是消息长按菜单', async () => {
    vi.useFakeTimers();
    const onLongPress = vi.fn();
    const message = { id: 1, charId: 'c', role: 'assistant', type: 'xhs_card', content: '', timestamp: 1,
        metadata: { xhsNote: { noteId: 'a'.repeat(24), title: '晚饭' } } } as Message;
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => root.render(React.createElement(MessageItem, {
        msg: message, isFirstInGroup: true, isLastInGroup: true, activeTheme: PRESET_THEMES.default, charAvatar: '', charName: '角色', userAvatar: '',
        onLongPress, onReply: () => {}, selectionMode: false, isSelected: false, onToggleSelect: () => {},
    } as any)));
    const card = host.querySelector<HTMLAnchorElement>('a.sully-chat-card-face')!;
    const style = vi.spyOn(card.style, 'setProperty'); // jsdom 不认识这个属性，只能看写入
    const hold = async (selector: string) => {
        const target = card.querySelector(selector)!;
        const fire = (type: string) => target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, button: 0 }), { pointerId: 1, pointerType: 'touch' }));
        await act(async () => { fire('pointerdown'); vi.advanceTimersByTime(700); fire('pointerup'); });
    };
    await hold('.sully-chat-card-action');
    expect(style).toHaveBeenLastCalledWith('-webkit-touch-callout', 'default');
    expect(onLongPress).not.toHaveBeenCalled();
    await hold('.sully-chat-card-title');
    expect(style).toHaveBeenLastCalledWith('-webkit-touch-callout', 'none');
    expect(onLongPress).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
});
