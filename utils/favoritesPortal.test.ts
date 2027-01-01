// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FavoritesPortal from '../components/chat/VoiceFavoritesPortal';
import type { ContentFavorite } from './contentFavorites';
import type { VoiceFavorite } from './voiceFavorites';

const mocks = vi.hoisted(() => ({ content: vi.fn(), voices: vi.fn(), audio: vi.fn(), track: vi.fn() }));
vi.mock('./analytics', () => ({ trackEvent: mocks.track }));
vi.mock('./contentFavorites', () => ({
    CONTENT_FAVORITES_CHANGED_EVENT: 'content-changed',
    listContentFavorites: mocks.content,
    resolveContentFavorite: async (favorite: ContentFavorite) => {
        if (favorite.kind === 'image') return { favorite, imageUrl: favorite.id.startsWith('http') ? favorite.id : null, reference: null };
        return { favorite, message: favorite.snapshot || { type: 'text', content: '旧版原话' }, sourceAvailable: true };
    },
}));
vi.mock('./voiceFavorites', () => ({
    VOICE_FAVORITES_CHANGED_EVENT: 'voices-changed',
    listVoiceFavorites: mocks.voices,
    getVoiceFavoriteBlob: mocks.audio,
    voiceFavoriteSourceLabel: (source: string) => source === 'call' ? '通话' : '见面',
}));
vi.mock('../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({}) }));
vi.mock('../components/os/TokenImg', () => ({ default: () => null }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: vi.fn() }));

const base = { charId: 'private-a', charName: '小星', sourceTimestamp: 100, favoritedAt: 100 };
const chat: ContentFavorite = {
    ...base, id: 'chat-a', kind: 'chat', messageId: 10,
    snapshot: { type: 'text', role: 'assistant', content: '看星星的约定', timestamp: 100 },
};
const voice: VoiceFavorite = {
    ...base, id: 'voice-a', source: 'call', sourceKey: 'private-source', sourceTimestamp: 200,
    originalText: '今晚看星星', spokenText: 'Meet at midnight', translation: '今晚见',
};
const other = { ...voice, id: 'voice-b', charId: 'private-b', source: 'date' as const, originalText: '明天看星星', spokenText: '', translation: '' };
let host: HTMLDivElement, root: Root;
const jump = vi.fn();
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    mocks.content.mockResolvedValue([chat, { ...base, id: 'photo', kind: 'image', references: [] }]);
    mocks.voices.mockResolvedValue([voice, other]);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});
const render = () => act(async () => { root.render(React.createElement(FavoritesPortal, { inline: true, onClose: vi.fn(), onJumpToMessage: jump })); });
const click = (selector: string) => act(async () => { host.querySelector<HTMLButtonElement>(selector)!.click(); });
const search = () => click('[aria-label="搜索收藏"]');
const rows = () => [...host.querySelectorAll('article')].map(item => item.textContent);
const query = (value: string) => act(async () => {
    const input = host.querySelector('input[type=search]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
});
const choose = (value: string) => act(async () => {
    const select = host.querySelector('select')!;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
});

it('读取失败时说明原因并可重试，不显示成没有收藏', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failure = new Error('read failed');
    mocks.content.mockRejectedValueOnce(failure);
    await render();
    expect(host.textContent).toContain('无法读取收藏');
    expect(host.textContent).not.toContain('暂无');
    expect(warn).toHaveBeenCalledWith(expect.any(String), failure);
    let load!: (items: ContentFavorite[]) => void;
    mocks.content.mockReturnValueOnce(new Promise(resolve => { load = resolve; }));
    await act(async () => { [...host.querySelectorAll('button')].find(button => button.textContent === '重试')!.click(); });
    expect(host.textContent).toContain('正在整理收藏'); // 点了要有反应
    expect(host.textContent).not.toContain('无法读取收藏');
    await act(async () => load([chat]));
    expect(rows()).toHaveLength(1);
    warn.mockRestore();
});

it('关键词混排聊天和语音，译文、朗读文本、来源也可搜索，播放前不读取音频', async () => {
    await render();
    await search();
    await query('星星');
    expect(rows()).toEqual(['今晚看星星', '明天看星星', '看星星的约定'].map(text => expect.stringContaining(text)));
    await click('article:last-child button');
    expect(jump).toHaveBeenCalledWith('private-a', 10, undefined);
    await query('今晚见');
    expect(rows()).toHaveLength(1);
    await query('  ＭＥＥＴ   AT ');
    expect(rows()[0]).toContain('Meet at midnight');
    await query('通话');
    expect(rows()).toHaveLength(1);
    expect(mocks.audio).not.toHaveBeenCalled();
    mocks.audio.mockResolvedValueOnce(null);
    await click('[aria-label="播放"]');
    expect(mocks.audio.mock.calls).toEqual([['voice-a']]);
});

it('同名角色按 ID 分开，角色筛选适用于图片、聊天和语音，不上报查询或身份', async () => {
    await render();
    const options = [...host.querySelectorAll('option')];
    expect(new Set(options.map(option => option.textContent)).size).toBe(3);
    await choose('char:private-b');
    expect(rows()).toHaveLength(0);
    await click('[role=tab]:last-child');
    expect(rows()).toHaveLength(0);
    await choose('char:private-a');
    expect(rows()).toHaveLength(1);
    await search();
    await query('星星');
    expect(rows()).toHaveLength(2);
    await choose('');
    expect(rows()).toHaveLength(3);
    await click('[aria-label="关闭收藏搜索"]');
    expect(rows()).toHaveLength(1);
    expect(mocks.track.mock.calls).toEqual([['按角色筛选收藏'], ['按角色筛选收藏'], ['打开收藏搜索']]);
});

it('保留语音来源，允许查看全部命中并在筛选后回到第一页', async () => {
    mocks.voices.mockResolvedValue([voice, ...Array.from({ length: 11 }, (_, i) => ({ ...other, id: 'b' + i }))]);
    await render();
    await click('[role=tab]:nth-child(2)');
    await click('[aria-label="按语音来源筛选"] button:nth-child(3)');
    await search();
    await query('星星');
    expect(rows()).toEqual([expect.stringContaining('今晚看星星')]);
    await click('[role=tab]:first-child');
    await click('[aria-label="下一页"]');
    expect(rows()).toHaveLength(3);
    await choose('char:private-a');
    expect(rows()).toHaveLength(2);
    expect(host.querySelector('footer')?.textContent).toContain('第 1 / 1 页');
});

it('旧收藏无快照时补读原消息，群聊与同一发言人的私聊分开', async () => {
    mocks.content.mockResolvedValue([chat, { ...chat, id: 'legacy', groupId: 'g', charName: '旅行群', snapshot: undefined }]);
    await render();
    await search();
    await query('旧版原话');
    expect(rows()).toHaveLength(1);
    await choose('char:private-a');
    expect(rows()).toHaveLength(0);
    await choose('group:g');
    expect(rows()[0]).toContain('旧版原话');
});

it('图片收藏和收藏对话里的图片都能点开翻看', async () => {
    const url = (name: string) => `https://img.test/${name}.png`;
    const shown = () => document.querySelector<HTMLImageElement>('dialog [data-current] img')?.src;
    const inViewer = (label: string) => act(async () => { document.querySelector<HTMLButtonElement>(`dialog [aria-label="${label}"]`)!.click(); });
    const line = { role: 'user' as const, timestamp: 100, senderName: '我' };
    mocks.content.mockResolvedValue([
        ...['a', 'gone', 'b'].map(name => ({ ...base, id: name === 'gone' ? name : url(name), kind: 'image', references: [] })),
        { ...chat, conversation: [
            { ...line, messageId: 1, type: 'image', content: url('c') }, { ...line, messageId: 2, type: 'text', content: '看这张' },
            { ...line, messageId: 3, type: 'image', content: url('d') },
        ] },
    ]);
    await render();
    await act(async () => { host.querySelectorAll<HTMLButtonElement>('[aria-label="查看大图"]')[1].click(); });
    expect(shown()).toBe(url('d'));
    await inViewer('上一张'); expect(shown()).toBe(url('c'));
    await inViewer('关闭图片预览');
    await click('[role=tab]:last-child');
    await click('[aria-label="查看大图"]');
    expect(shown()).toBe(url('a'));
    // 原图已丢失的那条不占位置
    await inViewer('下一张'); expect(shown()).toBe(url('b'));
    await inViewer('关闭图片预览'); expect(document.querySelector('dialog')).toBeNull();
});
