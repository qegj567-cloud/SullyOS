// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Gallery from '../apps/Gallery';
import { shareOrDownloadBlob } from './shareExport';

const mocks = vi.hoisted(() => ({ images: vi.fn(), saveReview: vi.fn(), remove: vi.fn(), favorite: vi.fn(), respond: vi.fn() }));
// 角色列表的引用要稳定：相册计数的 effect 依赖它
const os = vi.hoisted(() => ({ closeApp: () => {}, addToast: () => {}, characters: [{ id: 'c', name: '小星', avatar: '' }], apiConfig: { baseUrl: 'https://api.test', apiKey: 'k', model: 'm' } }));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./appShortcutLaunch', () => ({ useAppShortcut: vi.fn() }));
vi.mock('./db', () => ({ DB: { getGalleryImages: mocks.images, updateGalleryImageReview: mocks.saveReview, deleteGalleryImage: mocks.remove } }));
vi.mock('./safeApi', () => ({ safeFetchJson: async (...args: unknown[]) => { await mocks.respond(...args); return { choices: [{ message: { content: '很好看' } }] }; } }));
vi.mock('./shareExport', () => ({ fetchBlobForShare: vi.fn(async () => new Blob(['x'], { type: 'image/png' })), shareOrDownloadBlob: vi.fn(async () => 'downloaded') }));
vi.mock('./contentFavorites', () => ({
    CONTENT_FAVORITES_CHANGED_EVENT: 'content-changed', makeImageContentFavoriteId: (url: string) => url,
    getContentFavoriteById: mocks.favorite, removeContentFavoriteById: vi.fn(), saveGalleryImageContentFavorite: vi.fn(),
}));

const url = (id: string) => `https://img.test/${id}.png`;
let host: HTMLDivElement, root: Root;
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === label || b.textContent?.includes(label));
const press = (label: string) => act(async () => { button(label)!.click(); });
const shown = () => host.querySelector<HTMLImageElement>('[data-current] img')?.src;

beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mocks.favorite.mockResolvedValue(null);
    mocks.images.mockImplementation(async () => [3, 2, 1].map(n => ({ id: `p${n}`, charId: 'c', url: url(`p${n}`), timestamp: n, savedDate: `2026-01-0${n}` })));
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await act(async () => root.render(React.createElement(Gallery)));
    await press('小星');
    await act(async () => host.querySelector<HTMLElement>('.aspect-square')!.click());
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it('大图页可翻到同角色的其他照片，日期随图更换，并能保存当前这张', async () => {
    expect(shown()).toBe(url('p3'));
    await press('下一张');
    expect(shown()).toBe(url('p2'));
    expect(host.textContent).toContain('2026-01-02');
    await press('保存图片');
    expect(shareOrDownloadBlob).toHaveBeenCalledOnce();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(shareOrDownloadBlob).mockRejectedValueOnce(new Error('磁盘已满'));
    await press('保存图片');
    expect(host.querySelector('[role=alert]')?.textContent).toBe('保存失败，请重试');
});

it('点评期间翻到别的照片，结果写回发起的那张，不把画面拉回去', async () => {
    let finish!: (value: unknown) => void;
    mocks.respond.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await press('让 TA 点评照片');
    expect(button('停止')).toBeDefined();
    await press('下一张');
    expect(button('停止')).toBeUndefined();
    await act(async () => { finish({ ok: true }); });
    expect(mocks.saveReview).toHaveBeenCalledWith('p3', '很好看');
    expect(shown()).toBe(url('p2'));
    expect(host.textContent).not.toContain('很好看');
    await press('上一张');
    expect(host.textContent).toContain('很好看');
});

it('收藏状态以当前照片为准，上一张较晚返回的结果作废', async () => {
    let late!: (value: unknown) => void;
    mocks.favorite.mockImplementation((id: string) => id === url('p2') ? new Promise(resolve => { late = resolve; }) : Promise.resolve(null));
    await press('下一张'); await press('下一张');
    await act(async () => { late({ id: 'x' }); });
    expect(button('收藏图片')!.getAttribute('aria-label')).toBe('收藏图片');
});

it('删除当前照片后回到相册列表', async () => {
    await press('下一张');
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="保存图片"]')!.nextElementSibling!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    await act(async () => [...document.querySelectorAll('button')].filter(b => b.textContent === '删除').pop()!.click());
    expect(mocks.remove).toHaveBeenCalledWith('p2');
    expect(host.querySelector('.image-stage')).toBeNull();
    expect(host.querySelectorAll('.aspect-square')).toHaveLength(2);
});
