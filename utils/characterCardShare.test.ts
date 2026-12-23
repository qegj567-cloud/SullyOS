// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.hoisted(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
const mocks = vi.hoisted(() => ({ os: {} as Record<string, any>, share: vi.fn(), track: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => mocks.os }));
vi.mock('./shareExport', () => ({ shareOrDownloadFile: mocks.share }));
vi.mock('./exportGuard', () => ({ confirmExportSafety: async () => true }));
vi.mock('./analytics', async original => ({ ...await original<typeof import('./analytics')>(), trackEvent: mocks.track }));
import Character from '../apps/Character';
import { DB } from './db';
import { getBlobForRef, isBlobRef, putImageBlob } from './blobRef';

const LOOK = {
    chatProfileAppearance: { customCss: '.chat-profile-sheet{color:red}' },
    dateAppearance: { preset: 'paper', customCss: '.meeting-reading{color:red}' },
    chatAppearance: { chatBubbleFontSize: 20 },
    chatDecorationCssIsolated: true,
    dateLightReading: true,
    dateReadingShowAvatars: true,
};
const BACKGROUNDS = {
    dateBackground: 'https://img.example.com/date.png',
    videoCallBackground: 'https://example.com/call.png',
    companionBackground: 'preset:sakura',
    companionThemeColor: '#112233',
};
let root: Root, host: HTMLElement;
beforeEach(async () => {
    mocks.track.mockReset();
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


const button = (text: string) => [...host.querySelectorAll('button')].find(node => node.textContent?.includes(text));
const click = (node?: Element | null) => act(async () => { (node as HTMLElement).click(); });
const dialog = () => host.querySelector('[role=dialog]');
const choices = () => [...host.querySelectorAll<HTMLElement>('[role=dialog] [role=checkbox]')];
const tick = (text: string) => click(choices().find(node => node.textContent!.startsWith(text)));
const confirm = (text: string) => click([...dialog()!.querySelectorAll('button')].find(node => node.textContent === text));
const tracked = (name: string) => mocks.track.mock.calls.filter(call => call[0] === name);

async function openExport(look: Record<string, unknown> = {}) {
    Object.assign(mocks.os.characters[0], look);
    await act(async () => { root.render(React.createElement(Character)); });
    await click([...host.querySelectorAll('h3')].find(node => node.textContent === '小明'));
    await click(button('导出角色卡'));
}
async function exported() {
    await vi.waitFor(() => expect(mocks.share).toHaveBeenCalled());
    return JSON.parse(mocks.share.mock.calls[0][0].content);
}
async function pickFile(card: unknown) {
    const save = vi.spyOn(DB, 'saveCharacter').mockResolvedValue(undefined as any);
    const input = host.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([JSON.stringify(card)], 'card.json', { type: 'application/json' })] });
    // 导入成功后会刷新页面，jsdom 不支持
    const timer = window.setTimeout.bind(window);
    vi.spyOn(window, 'setTimeout').mockImplementation(((fn: any, ms?: number, ...rest: any[]) => ms === 500 ? 0 : timer(fn, ms, ...rest)) as any);
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    return save;
}
const card = (extra: Record<string, unknown>) => ({ type: 'sully_character_card', version: 1, name: '来客', avatar: '', systemPrompt: '人设', ...extra });

it('没有背景与场景的角色直接导出，不带名片、见面和其他外观字段，立绘照常保留，本机角色不变', async () => {
    const before = structuredClone(mocks.os.characters[0]);
    await openExport();
    expect(dialog()).toBeNull();
    const out = await exported();
    expect(out).toMatchObject({ type: 'sully_character_card', name: '小明', systemPrompt: '人设', sprites: before.sprites });
    for (const key of Object.keys(LOOK)) expect(out, key).not.toHaveProperty(key);
    expect(mocks.os.characters[0]).toEqual(before);
    expect(tracked('导出角色卡')).toEqual([['导出角色卡', { 背景与场景: '未设置' }]]);
});

it('导出前只列出设置过的背景与场景，默认全部不勾，不勾就不带', async () => {
    await openExport({ ...BACKGROUNDS, chatBackground: '' });
    expect(choices().map(node => node.textContent)).toEqual(['见面背景外部图片 · img.example.com', '视频通话背景外部图片 · example.com', '陪伴桌面背景', '陪伴桌面主题色']);
    expect(choices().every(node => node.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(mocks.share).not.toHaveBeenCalled();
    await confirm('导出');
    const out = await exported();
    for (const key of Object.keys({ ...LOOK, ...BACKGROUNDS })) expect(out, key).not.toHaveProperty(key);
    expect(tracked('导出角色卡')).toEqual([['导出角色卡', { 背景与场景: '没带' }]]);
});

it('关掉导出弹窗就不导出', async () => {
    await openExport(BACKGROUNDS);
    await click(host.querySelector('[role=dialog] [aria-label=关闭]'));
    expect(dialog()).toBeNull();
    expect(mocks.share).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalledWith('导出角色卡', expect.anything());
});

it('导出时勾选的本机图片内嵌进卡；读不出来的跳过并提示，其余照常；再导入时存成本机图片', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // fake-indexeddb 存不了 jsdom 的 Blob，图片表换成内存
    const images = new Map<string, Blob>();
    vi.spyOn(DB, 'putBlobAsset').mockImplementation(async (id, blob) => { images.set(id, blob); });
    vi.spyOn(DB, 'getBlobAsset').mockImplementation(async id => images.get(id) ?? null);
    const local = await putImageBlob(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
    await openExport({ ...BACKGROUNDS, videoCallBackground: local, chatBackground: 'blobref:b_missing' });
    for (const name of ['聊天背景', '视频通话背景', '陪伴桌面主题色']) await tick(name);
    await confirm('导出');
    const out = await exported();
    expect(out).toMatchObject({ videoCallBackground: 'data:image/png;base64,AQID', companionThemeColor: '#112233' });
    for (const key of [...Object.keys(LOOK), 'chatBackground', 'dateBackground', 'companionBackground']) expect(out, key).not.toHaveProperty(key);
    expect(JSON.stringify(out)).not.toContain('blobref:');
    await vi.waitFor(() => expect(mocks.os.addToast).toHaveBeenCalledWith('角色卡已生成并导出，以下内容无法导出，未包含在内：聊天背景', 'info'));
    expect(mocks.os.characters[0].videoCallBackground).toBe(local);
    expect(tracked('导出角色卡')).toEqual([['导出角色卡', { 背景与场景: '带了' }]]);

    await act(async () => { root.render(React.createElement(Character, { key: 'receiver' } as any)); });
    const save = await pickFile(out);
    await vi.waitFor(() => expect(choices().map(node => node.textContent)).toEqual(['视频通话背景', '陪伴桌面主题色']));
    expect(choices().every(node => node.getAttribute('aria-checked') === 'false')).toBe(true);
    await tick('视频通话背景');
    await confirm('导入');
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    const saved = save.mock.calls[0][0];
    expect(isBlobRef(saved.videoCallBackground)).toBe(true);
    expect(saved.videoCallBackground).not.toBe(local);
    expect((await getBlobForRef(saved.videoCallBackground!))?.size).toBe(3);
    expect(saved).not.toHaveProperty('companionThemeColor');
    expect(tracked('导入角色卡')).toEqual([['导入角色卡', { 背景与场景: '采用了' }]]);
});

it('导入带外观、背景值无法使用的旧卡时不弹窗，丢弃这些字段，收卡人的全局样式不变', async () => {
    const theme = structuredClone(mocks.os.theme);
    const old = { ...LOOK, chatProfileAppearance: { customCss: 'body .secret{color:red}' }, dateAppearance: { preset: 'none', customCss: '@import "https://a.example/x.css";' },
        chatBackground: 'blobref:b_theirs', dateBackground: 'data:image/svg+xml;base64,PHN2Zz4=', companionBackground: 'preset:none', companionThemeColor: 'red' };
    const save = await pickFile(card(old));
    await vi.waitFor(() => expect(mocks.os.addToast).toHaveBeenCalledWith('角色 来客 导入成功', 'success'));
    expect(dialog()).toBeNull();
    const saved = save.mock.calls[0][0];
    expect(saved).toMatchObject({ name: '来客', systemPrompt: '人设' });
    for (const key of Object.keys(old)) expect(saved, key).not.toHaveProperty(key);
    expect(mocks.os.theme).toEqual(theme);
    expect(mocks.os.updateTheme).not.toHaveBeenCalled();
    expect(tracked('导入角色卡')).toEqual([['导入角色卡', { 背景与场景: '卡里没有' }]]);
});

it('导入弹窗只列可用的项；关掉弹窗照常导入角色，不采用背景', async () => {
    const save = await pickFile(card({ ...BACKGROUNDS, chatBackground: 'blobref:b_theirs' }));
    await vi.waitFor(() => expect(choices()).toHaveLength(4));
    expect(save).not.toHaveBeenCalled();
    await tick('见面背景');
    await click(host.querySelector('[role=dialog] [aria-label=关闭]'));
    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    for (const key of [...Object.keys(BACKGROUNDS), 'chatBackground']) expect(save.mock.calls[0][0], key).not.toHaveProperty(key);
    // 统计只有固定取值，不带字段名、图片和域名
    expect(tracked('导入角色卡')).toEqual([['导入角色卡', { 背景与场景: '未采用' }]]);
    expect(JSON.stringify(mocks.track.mock.calls)).not.toMatch(/example\.com|preset|#112233/);
});

it('「取消导入」什么都不写入，之后可以重新选择', async () => {
    const worldbook = { mountedWorldbooks: [{ id: 'w1', title: '设定', content: '正文', category: '' }] };
    const save = await pickFile(card({ ...BACKGROUNDS, ...worldbook }));
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    await click(button('取消导入'));
    expect(dialog()).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(mocks.os.addWorldbook).not.toHaveBeenCalled();
    expect(mocks.os.addToast).not.toHaveBeenCalled();
    expect(tracked('导入角色卡')).toEqual([]);
});
