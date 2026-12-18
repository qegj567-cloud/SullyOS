// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CharacterCardWidget } from '../components/launcher/builtin/CharacterCardWidget';
import { DB, openDB } from './db';
import { PREVIEW_MESSAGE_TEXT } from './launcherWidgetData';
import { AppID } from '../types';

vi.mock('../context/OSContext', () => ({ useOS: () => os, isPaperWallpaper: () => false }));

const alice = { id: 'alice', name: '小甲', description: '甲的简介', avatar: 'blobref:b_alice' };
const bob = { id: 'bob', name: '小乙', description: '乙的简介', avatar: '' };
const os = {
    theme: { skin: 'default' }, characters: [alice, bob], activeCharacterId: alice.id,
    isDataLoaded: true, lastMsgTimestamp: 0, unreadMessages: { alice: 11 },
    openApp: vi.fn(), setActiveCharacterId: vi.fn(),
};
const card = (config: Record<string, string> = {}, staticPreview = false, editing = false) =>
    React.createElement(CharacterCardWidget, { config, staticPreview, editing, id: 'widget:character', size: { w: 4, h: 1 } });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL() { return 'blob:avatar'; }
        static revokeObjectURL() {}
    });
    vi.spyOn(DB, 'getBlobAsset').mockResolvedValue(new Blob(['avatar']));
    Object.assign(os, { theme: { skin: 'default' }, characters: [alice, bob], activeCharacterId: alice.id, lastMsgTimestamp: 0 });
    host = document.createElement('div');
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

// 排在组件的只读事务后面，保证游标和后续 React 更新都已完成。
async function settleReads() {
    await act(async () => {
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('messages', 'readwrite');
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error);
            tx.objectStore('messages').get(0);
        });
    });
}

it('居家组件页角色未设头像时显示首字，不请求空图片', async () => {
    Object.assign(os, { theme: { skin: 'homely' }, characters: [{ ...alice, avatar: '', name: '小屋' }] });
    await act(async () => root.render(card()));
    await settleReads();
    expect(host.querySelector('img[alt="char"]')).toBeNull();
    expect(host.querySelector('[aria-hidden="true"]')?.textContent).toBe('小');
});

it('角色卡只读最后一条可见私聊，同一头像仅读一次，无关角色更新不重查', async () => {
    const msg = { charId: alice.id, role: 'assistant' as const, type: 'text' as const };
    await DB.saveMessage({ ...msg, content: '更早写入', timestamp: 9999 });
    await DB.saveMessage({ ...msg, content: '晚安%%BILINGUAL%%Good night', timestamp: 10 });
    await DB.saveMessage({ ...msg, content: '见面内容', metadata: { source: 'date' } });
    await DB.saveMessage({ ...msg, content: '群聊内容', groupId: 'group' });
    const count = vi.spyOn(IDBIndex.prototype, 'count');
    const cursor = vi.spyOn(IDBIndex.prototype, 'openCursor');
    const advance = vi.spyOn(IDBCursor.prototype, 'continue');
    act(() => root.render(card()));
    await settleReads();
    expect(host.textContent).toContain('晚安');
    expect(host.textContent).not.toContain('Good night');
    expect(host.textContent).toContain('9+');
    expect(host.querySelector('img')?.getAttribute('src')).toBe('blob:avatar');
    const metrics = () => ({
        counts: count.mock.calls.length, cursors: cursor.mock.calls.length,
        steps: advance.mock.calls.length, avatars: vi.mocked(DB.getBlobAsset).mock.calls.length,
    });
    const initial = metrics();
    expect(initial).toEqual({ counts: 0, cursors: 1, steps: 2, avatars: 1 });

    os.characters = [alice, { ...bob, name: '改名' }];
    act(() => root.render(card()));
    await settleReads();
    expect(metrics()).toEqual(initial);

    await DB.saveMessage({ ...msg, content: 'blobref:b_private', type: 'image' });
    os.lastMsgTimestamp++;
    act(() => root.render(card()));
    await settleReads();
    expect(host.textContent).toContain('[图片]');
    expect(cursor).toHaveBeenCalledTimes(2);
    expect(count).not.toHaveBeenCalled();

    os.activeCharacterId = bob.id;
    act(() => root.render(card()));
    expect(host.textContent).not.toContain('[图片]');
    await settleReads();
    expect(host.textContent).toContain('乙的简介');
    os.characters = [alice, { ...bob, description: '新简介' }];
    act(() => root.render(card()));
    expect(host.textContent).toContain('新简介');
    expect(cursor).toHaveBeenCalledTimes(3);
});

it('静态预览同步展示示例，动森固定角色按指定对象打开，整理时不跳转', async () => {
    os.activeCharacterId = bob.id;
    const cursor = vi.spyOn(IDBIndex.prototype, 'openCursor');
    const html = renderToStaticMarkup(card({}, true));
    expect(html).toContain('小甲');
    expect(html).toContain(PREVIEW_MESSAGE_TEXT);
    expect(cursor).not.toHaveBeenCalled();
    os.theme = { skin: 'animalcrossing' };
    const config = { charId: alice.id };
    act(() => root.render(card(config, false, true)));
    await settleReads();
    (host.firstElementChild as HTMLElement).click();
    expect(os.openApp).not.toHaveBeenCalled();
    act(() => root.render(card(config)));
    (host.firstElementChild as HTMLElement).click();
    expect(os.setActiveCharacterId).toHaveBeenCalledWith(alice.id);
    expect(os.openApp).toHaveBeenCalledWith(AppID.Chat);
    expect(cursor).toHaveBeenCalledTimes(1);
});
