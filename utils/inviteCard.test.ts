// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { Message } from '../types';
import MessageItem from '../components/chat/MessageItem';
import { buildChatRequestPayload } from './chatRequestPayload';

// MessageItem 用 memo 只比几个状态位，漏了邀请的状态的话，点完「婉拒」画面纹丝不动。
it('同一张卡片换了状态会当场重画', async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const fixed = {
        isFirstInGroup: true, isLastInGroup: true, activeTheme: { id: 't', name: 'T', user: {}, ai: {} } as any,
        charAvatar: '', charName: '阿澈', userAvatar: '', onLongPress: vi.fn(), onReply: vi.fn(),
        selectionMode: false, isSelected: false, onToggleSelect: vi.fn(),
    };
    const host = document.createElement('div'), root = createRoot(host);
    const show = (status: string) => act(async () => root.render(React.createElement(MessageItem, {
        ...fixed,
        msg: { id: 1, charId: 'c', role: 'assistant', type: 'invite_card', content: '[见面邀请] 江边', timestamp: 1, metadata: { invite: { kind: 'meet', place: '江边', status } } } as Message,
    })));
    await show('pending');
    expect(host.textContent).toContain('赴约');
    await show('declined');
    expect(host.textContent).toContain('已婉拒');
    expect(host.querySelector('button.sully-chat-card-action')).toBeNull();
    await act(async () => root.unmount());
});

it('只有普通私聊教来电和邀请', async () => {
    const char = { id: 'teach', name: '阿澈', systemPrompt: '', avatar: '', proactiveCall: 'allow', meetInviteEnabled: true } as any;
    const prompt = async (patch: object) => (await buildChatRequestPayload({
        scene: 'chat.private', char, userProfile: { name: '小明', bio: '', avatar: '' } as any, groups: [], emojis: [], categories: [], contextLimit: 20,
        recallEntryPoint: 'chat_app', historyMsgs: [{ id: 1, charId: 'teach', role: 'user', type: 'text', content: '在吗', timestamp: Date.now() }] as Message[], ...patch,
    })).systemPrompt;
    expect(await prompt({})).toMatch(/ACTION:CALL[\s\S]*ACTION:MEET/);
    expect(await prompt({ appPrompt: { rules: '', scene: '' } })).not.toMatch(/ACTION:(CALL|MEET)/);
});
