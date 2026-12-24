// @vitest-environment jsdom
// 恢复文字备份后角色没有头像：神经链接的列表和详情显示名字首字，不出现裂图。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import CharacterApp from '../apps/Character';

const os = vi.hoisted(() => ({
    characters: [{ id: 'char', name: '小夏', avatar: '', description: '', systemPrompt: '', memories: [] }],
    activeCharacterId: 'char', setActiveCharacterId: () => {}, closeApp: () => {}, openApp: () => {}, addToast: () => {}, updateCharacter: async () => {},
    apiConfig: { baseUrl: '', apiKey: '', model: '' }, apiPresets: [], userProfile: { name: '小明' }, worldbooks: [], groups: [], characterGroups: [], realtimeConfig: {}, theme: {},
    memoryPalaceConfig: { embedding: {}, lightLLM: {}, rerank: {} }, remoteVectorConfig: {},
}));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
let root: Root, host: HTMLElement;
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('没有头像的角色显示名字首字', async () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root.render(createElement(CharacterApp)));
    const avatar = (alt: string) => decodeURIComponent(host.querySelector(`img[alt="${alt}"]`)?.getAttribute('src') ?? '');
    expect(avatar('小夏')).toContain('>小</text>');
    await act(async () => (host.querySelector('img[alt="小夏"]') as HTMLElement).click());
    await vi.waitFor(() => expect(avatar('A')).toContain('>小</text>'));
});
