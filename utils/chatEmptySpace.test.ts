// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import Chat from '../apps/Chat';
import { AppID, type Message } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import { DB } from './db';

const state = vi.hoisted(() => ({ characters: [] as any[], active: 'missing', close: vi.fn(), open: vi.fn(), clearUnread: vi.fn() }));
vi.mock('../context/OSContext', () => { const context = {
    activeApp: 'chat',
    theme: {}, userProfile: { name: '测试用户', avatar: '', bio: '' },
    apiConfig: {}, apiPresets: [], availableModels: [], customThemes: [], groups: [], characterGroups: [],
    unreadMessages: {}, realtimeConfig: {}, memoryPalaceConfig: {}, remoteVectorConfig: {},
    closeApp: state.close, openApp: state.open, clearUnread: state.clearUnread, setActiveCharacterId: vi.fn(),
    addToast: vi.fn(), updateCharacter: vi.fn(), updateUserProfile: vi.fn(),
}; return { useOS: () => ({ ...context, characters: state.characters, activeCharacterId: state.active }) }; });
vi.mock('../hooks/useChatAI', () => ({ useChatAI: () => ({
    isTyping: false, streamingBubbles: [], streamingThinking: '', streamingHandoverIds: [], triggerAI: vi.fn(),
    setLastTokenUsage: vi.fn(), setLastDigestResult: vi.fn(), setMemoryPalaceResult: vi.fn(),
}) }));
// Keep this UI regression independent of a real IndexedDB favorite read finishing after jsdom teardown.
vi.mock('./contentFavorites', async importOriginal => ({
    ...await importOriginal<typeof import('./contentFavorites')>(),
    listContentFavorites: async () => [],
}));
vi.mock('../hooks/useStreamingVoice', () => ({ useStreamingVoice: () => ({ state: null, stop: vi.fn() }) }));
vi.mock('../components/chat/MemoryContextSelfCheck', () => ({ default: () => null }));
vi.mock('../components/chat/ChatHeaderShell', () => ({ default: () => React.createElement('header', null, '聊天标题') }));
vi.mock('../components/chat/ChatInputArea', () => ({ default: () => React.createElement('footer', null, '聊天输入') }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { state.characters = []; state.active = 'missing'; appShortcutLaunch.consume(AppID.Chat); vi.restoreAllMocks(); vi.clearAllMocks(); });

it('renders an empty space and remains stable when characters appear and disappear', async () => {
    vi.spyOn(DB, 'initializeEmojiData').mockResolvedValue(undefined);
    vi.spyOn(DB, 'getEmojis').mockResolvedValue([]);
    vi.spyOn(DB, 'getEmojiCategories').mockResolvedValue([]);
    const host = document.createElement('div'), root = createRoot(host);
    try {
        await act(async () => root.render(React.createElement(Chat)));
        expect(host.textContent).toContain('暂无可用的角色');
        const entry = Array.from(host.querySelectorAll('button')).find(b => b.textContent === '前往神经链接');
        expect(entry).toBeDefined();
        await act(async () => entry!.click());
        expect(state.open).toHaveBeenCalledWith(AppID.Character);

        state.characters = [{ id: 'new', name: '新角色', avatar: '', memories: [], description: '', systemPrompt: '' }];
        await act(async () => root.render(React.createElement(Chat)));
        expect(host.querySelector('.sully-chat-root')).not.toBeNull();

        state.characters = [];
        await act(async () => root.render(React.createElement(Chat)));
        expect(host.textContent).toContain('暂无可用的角色');
        await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === '返回桌面')!.click());
        expect(state.close).toHaveBeenCalledOnce();
    } finally { await act(async () => root.unmount()); }
});

it('后台挂载不清未读，回到前台且最近消息读取成功才清', async () => {
    state.characters = [{ id: 'missing', name: '测试角色', avatar: '', memories: [], description: '', systemPrompt: '' }];
    vi.spyOn(DB, 'initializeEmojiData').mockResolvedValue(undefined);
    vi.spyOn(DB, 'getEmojis').mockResolvedValue([]);
    vi.spyOn(DB, 'getEmojiCategories').mockResolvedValue([]);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const result = { messages: [{ id: 1, charId: 'missing', type: 'text', role: 'assistant', timestamp: 1, content: '归来' } as Message], totalCount: 1 };
    const recent = vi.spyOn(DB, 'getRecentMessagesWithCount').mockResolvedValue(result);
    const root = createRoot(document.createElement('div'));
    try {
        await act(async () => root.render(React.createElement(Chat)));
        expect(recent).toHaveBeenCalled();
        expect(state.clearUnread).not.toHaveBeenCalled();
        visibility.mockReturnValue('visible');
        const loaded = Promise.withResolvers<typeof result>();
        recent.mockReturnValueOnce(loaded.promise);
        await act(async () => {
            document.dispatchEvent(new Event('visibilitychange'));
            await new Promise(resolve => setTimeout(resolve, 10));
        });
        expect(state.clearUnread).not.toHaveBeenCalled();
        await act(async () => loaded.resolve(result));
        expect(state.clearUnread).toHaveBeenCalledWith('missing');
    } finally { await act(async () => root.unmount()); }
});

it.each(['confirmed', 'rejected'])('reviews just the life card without reloading the chat (%s)', async action => {
    state.characters = [{ id: 'missing', name: '测试角色', avatar: '', memories: [], description: '', systemPrompt: '' }];
    vi.spyOn(DB, 'initializeEmojiData').mockResolvedValue(undefined);
    vi.spyOn(DB, 'getEmojis').mockResolvedValue([]);
    vi.spyOn(DB, 'getEmojiCategories').mockResolvedValue([]);
    const card: Message = {
        id: 41, charId: 'missing', type: 'life_card', role: 'assistant', timestamp: 1, content: '记账',
        metadata: { module: 'expense', summary: '车票', recordId: 'ticket', reviewStatus: 'active' },
    };
    const recent = vi.spyOn(DB, 'getRecentMessagesWithCount').mockResolvedValue({ messages: [card], totalCount: 1 });
    vi.spyOn(DB, 'getLifeRecordById').mockResolvedValue(null);
    let saved = card;
    const update = vi.spyOn(DB, 'updateMessageMetadata').mockImplementation(async (_, edit) => {
        saved = { ...saved, metadata: edit(saved.metadata) };
    });
    const read = vi.spyOn(DB, 'getMessageById').mockImplementation(async () => saved);
    const host = document.createElement('div'), root = createRoot(host);
    const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === label)!;
    try {
        await act(async () => root.render(React.createElement(Chat)));
        const scroller = host.querySelector<HTMLElement>('.sully-chat-messages')!;
        const input = host.querySelector('footer');
        expect(input).not.toBeNull();
        scroller.scrollTop = 123;
        recent.mockClear();
        read.mockClear();
        if (action === 'rejected') {
            await act(async () => button('✗ 否决').click());
            await act(async () => button('取消').click());
            expect(update).not.toHaveBeenCalled();
            expect(read).not.toHaveBeenCalled();
            await act(async () => button('✗ 否决').click());
            await act(async () => button('确认否决').click());
        } else {
            // 写入失败后回查旧状态，仍可重试。连点确认也只写一次。
            const failure = new Error('save failed');
            const error = vi.spyOn(console, 'error').mockImplementationOnce(() => {});
            update.mockRejectedValueOnce(failure);
            await act(async () => button('✓ 确认').click());
            expect(error).toHaveBeenCalledWith('[LifeRecord] resolve failed:', failure);
            error.mockRestore();
            expect(read).toHaveBeenCalledWith(card.id);
            expect(scroller.textContent).not.toContain('已确认');
            read.mockClear();
            update.mockClear();
            await act(async () => { button('✓ 确认').click(); button('✓ 确认').click(); });
        }
        expect(update).toHaveBeenCalledOnce();
        expect(read).toHaveBeenCalledOnce();
        expect(read).toHaveBeenCalledWith(card.id);
        expect(recent).not.toHaveBeenCalled();
        expect(scroller.textContent).toContain(action === 'confirmed' ? '已确认' : '已否决');
        expect(host.querySelector('.sully-chat-messages')).toBe(scroller);
        expect(scroller.scrollTop).toBe(123);
        expect(host.querySelector('footer')).toBe(input);
    } finally { await act(async () => root.unmount()); }
});

it('日程完成通知直达那个角色的日程面板；没挂载时留着，进了别人的聊天就作罢；内嵌的聊天不接', async () => {
    const character = (id: string) => ({ id, name: id, avatar: '', memories: [], description: '', systemPrompt: '' });
    state.characters = [character('甲'), character('乙')];
    vi.spyOn(DB, 'initializeEmojiData').mockResolvedValue(undefined);
    vi.spyOn(DB, 'getEmojis').mockResolvedValue([]);
    vi.spyOn(DB, 'getEmojiCategories').mockResolvedValue([]);
    const ask = (characterId: string) => appShortcutLaunch.request({ appId: AppID.Chat, characterId, entryId: 'schedule' });
    const host = document.body.appendChild(document.createElement('div')); let root = createRoot(host);
    const show = (active: string, props = {}) => act(async () => { state.active = active; root.render(React.createElement(Chat, props)); });
    const remount = async () => { await act(async () => root.unmount()); root = createRoot(host); };
    const panel = () => [...document.querySelectorAll('[role="dialog"]')].map(node => node.textContent).find(text => text?.includes('の日程/情绪')) ?? '';
    try {
        // 聊天正开着另一个角色：切换和打开面板一起生效
        await show('甲');
        expect(panel()).toBe('');
        await act(async () => { ask('乙'); state.active = '乙'; root.render(React.createElement(Chat)); });
        expect(panel()).toContain('乙の日程/情绪');

        // 点通知时聊天没挂载（没打开，或被应用内锁挡着）
        await remount();
        ask('甲');
        await show('甲');
        expect(panel()).toContain('甲の日程/情绪');
        await remount();
        ask('甲');
        await show('乙');
        expect(panel()).toBe('');
        await show('甲');
        expect(panel()).toBe('');

        await remount();
        ask('甲');
        await show('甲', { homePhone: { characterId: '甲', onBack: () => {} } });
        expect(panel()).toBe('');
        expect(appShortcutLaunch.consume(AppID.Chat)).toMatchObject({ characterId: '甲' });
    } finally { await act(async () => root.unmount()); host.remove(); }
});
