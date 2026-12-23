// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
const mocks = vi.hoisted(() => ({ os: {} as Record<string, any>, share: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => mocks.os }));
vi.mock('./shareExport', () => ({ shareOrDownloadFile: mocks.share }));
vi.mock('./exportGuard', () => ({ confirmExportSafety: async () => true }));
import Character from '../apps/Character';
import { DB } from './db';

const LOOK = {
    chatProfileAppearance: { customCss: '.chat-profile-sheet{color:red}' },
    dateAppearance: { preset: 'paper', customCss: '.meeting-reading{color:red}' },
    chatAppearance: { chatBubbleFontSize: 20 },
    chatDecorationCssIsolated: true,
    dateLightReading: true,
    dateReadingShowAvatars: true,
    videoCallBackground: 'https://example.com/call.png',
    companionBackground: 'preset:dawn',
    companionThemeColor: '#112233',
};
let root: Root, host: HTMLElement;
beforeEach(async () => {
    mocks.share.mockReset().mockResolvedValue('downloaded');
    mocks.os = {
        characters: [{ id: 'c1', name: '小明', avatar: '', description: '', systemPrompt: '人设', memories: [], sprites: { happy: 'https://example.com/a.png' }, ...LOOK }],
        characterGroups: [], worldbooks: [], userProfile: { name: '用户' }, activeCharacterId: 'c1',
        apiConfig: {}, apiPresets: [], theme: { chatProfileAppearance: { customCss: '.chat-profile-sheet{color:blue}' } },
        addToast: vi.fn(), addWorldbook: vi.fn(), updateCharacter: vi.fn(), updateTheme: vi.fn(), setActiveCharacterId: vi.fn(), openApp: vi.fn(), closeApp: vi.fn(),
    };
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => { root.render(React.createElement(Character)); });
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); });

it('导出的角色卡不带名片、见面和其他外观字段，立绘照常保留，本机角色不变', async () => {
    const before = structuredClone(mocks.os.characters[0]);
    await act(async () => { [...host.querySelectorAll('h3')].find(node => node.textContent === '小明')!.click(); });
    await act(async () => { [...host.querySelectorAll('button')].find(node => node.textContent?.includes('导出角色卡'))!.click(); });
    await vi.waitFor(() => expect(mocks.share).toHaveBeenCalled());
    const card = JSON.parse(mocks.share.mock.calls[0][0].content);
    expect(card).toMatchObject({ type: 'sully_character_card', name: '小明', systemPrompt: '人设', sprites: before.sprites });
    for (const key of Object.keys(LOOK)) expect(card, key).not.toHaveProperty(key);
    expect(mocks.os.characters[0]).toEqual(before);
});

it('导入带外观的旧卡时丢弃这些字段，样式不合格也不影响导入，收卡人的全局样式不变', async () => {
    const save = vi.spyOn(DB, 'saveCharacter').mockResolvedValue(undefined as any);
    const theme = structuredClone(mocks.os.theme);
    const card = { type: 'sully_character_card', version: 1, name: '来客', avatar: '', systemPrompt: '人设', ...LOOK,
        chatProfileAppearance: { customCss: 'body .secret{color:red}' }, dateAppearance: { preset: 'none', customCss: '@import "https://a.example/x.css";' } };
    const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [new File([JSON.stringify(card)], 'card.json', { type: 'application/json' })] });
    vi.spyOn(window, 'setTimeout').mockReturnValue(0 as any); // 导入成功后会刷新页面，jsdom 不支持
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await vi.waitFor(() => expect(mocks.os.addToast).toHaveBeenCalled());
    expect(mocks.os.addToast).toHaveBeenCalledWith('角色 来客 导入成功', 'success');
    const saved = save.mock.calls[0][0];
    expect(saved).toMatchObject({ name: '来客', systemPrompt: '人设' });
    for (const key of Object.keys(LOOK)) expect(saved, key).not.toHaveProperty(key);
    expect(mocks.os.theme).toEqual(theme);
    expect(mocks.os.updateTheme).not.toHaveBeenCalled();
});
