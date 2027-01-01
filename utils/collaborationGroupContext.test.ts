// @vitest-environment jsdom
/** 协同选「不读取」时只用协同窗口的内容：发出的请求里既没有私聊原文，也没有角色所在群的原文。 */
import { settleTurns } from './testSettle';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import CollaborationWindow from '../features/collaboration/CollaborationWindow';
import { collaborationProfileFromApi } from '../features/collaboration/api';
import { CollaborationStore } from '../features/collaboration/store';
import { DEFAULT_COLLABORATION_SETTINGS, type CollaborationChatContextChoice, type CollaborationMode } from '../features/collaboration/types';
import { DB } from './db';
import { safeFetchJson } from './safeApi';

vi.mock('../features/collaboration/CollaborationBeautyLibrary', () => ({ default: () => null }));
vi.mock('../components/chat/CssCodeEditor', () => ({ default: () => null }));
vi.mock('../components/share/BeautyPresetPreview', () => ({ default: () => null }));
vi.mock('./safeApi', async importOriginal => ({ ...await importOriginal<typeof import('./safeApi')>(), safeFetchJson: vi.fn() }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const api = { baseUrl: 'https://api.example/v1', apiKey: 'key', model: 'model', stream: false, temperature: 0.8 };
const pause = () => settleTurns(30);
async function requestText(mode: CollaborationMode, choice: CollaborationChatContextChoice): Promise<string> {
    const charId = crypto.randomUUID(), groupId = crypto.randomUUID();
    const character = { id: charId, name: '阿澈', avatar: '', description: '', systemPrompt: '核心设定', memories: [], contextRangeMode: 'manual', contextRangePolicyVersion: 1, contextLimit: 20, timeAwarenessEnabled: false, scheduleFeatureEnabled: false } as any;
    await DB.saveCharacter(character);
    await DB.saveMessage({ charId, role: 'user', type: 'text', content: '私聊里的暗号是红茶' } as any);
    await DB.saveMessage({ charId, groupId, role: 'assistant', type: 'text', content: '群里的暗号是蓝鲸' } as any);
    const profile = collaborationProfileFromApi(api, '当前 ChatApp');
    await CollaborationStore.saveSettings({ ...DEFAULT_COLLABORATION_SETTINGS, immersive: profile, focused: profile, recentChatContextCount: choice });
    await CollaborationStore.saveSession({ id: `s-${charId}`, charId, title: '窗口甲', mode, createdAt: 1, updatedAt: 1 });
    await CollaborationStore.saveMessage({ id: `m-${charId}`, sessionId: `s-${charId}`, role: 'user', content: '做一份贺卡', createdAt: 1 });
    vi.mocked(safeFetchJson).mockReset();
    vi.mocked(safeFetchJson).mockResolvedValue({ choices: [{ message: { content: '好。' } }] });
    HTMLElement.prototype.scrollTo = vi.fn();
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    const press = async (run: () => unknown) => { await act(async () => { run(); await pause(); }); await act(pause); };
    const button = (match: (item: HTMLButtonElement) => boolean) => press(() => [...host.querySelectorAll('button')].find(match)!.click());
    await press(() => root.render(createElement(CollaborationWindow, {
        open: true, character, user: { name: '小明', avatar: '', bio: '' }, theme: { user: {}, ai: {} }, chatApi: api, apiPresets: [], availableModels: [],
        characters: [character], groups: [{ id: groupId, name: '茶话会', members: [charId] }], emojis: [], emojiCategories: [], chatCollaborationEnabled: false,
        onClose: vi.fn(), onSendToChat: vi.fn(), onInstallArtifact: vi.fn(), onRestoreStyle: vi.fn(), onArchiveToMemory: vi.fn(), onToggleChatCollaboration: vi.fn(), notify: vi.fn(),
    } as any)));
    await vi.waitFor(() => expect(host.querySelector('[aria-label="协同窗口列表"]')).not.toBeNull());
    await button(item => item.getAttribute('aria-label') === '协同窗口列表');
    await press(() => host.querySelector<HTMLButtonElement>('aside .group button')!.click());
    await button(item => item.getAttribute('aria-label') === '重新生成上一条回复');
    await button(item => item.textContent === '重新生成');
    const sent = () => vi.mocked(safeFetchJson).mock.calls.map(call => String(call[1]?.body)).find(text => text.includes('做一份贺卡'));
    await vi.waitFor(async () => { await act(pause); expect(sent()).toBeDefined(); });
    const body = sent()!;
    await act(async () => root.unmount()); host.remove();
    return body;
}

it.each(['immersive', 'focused'] as const)('%s 选「不读取」：没有私聊和群聊原文', async mode => {
    const body = await requestText(mode, 0);
    expect(body).toContain('做一份贺卡');
    expect(body).not.toContain('蓝鲸');
    expect(body).not.toContain('红茶');
});

it('沉浸式选了条数时照旧带上群聊背景', async () => {
    const body = await requestText('immersive', 10);
    expect(body).toContain('红茶');
    expect(body).toContain('蓝鲸');
});
