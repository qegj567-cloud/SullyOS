// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ toast: vi.fn(), compress: vi.fn(), store: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ addToast: mocks.toast }) }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./file', () => ({ processImageToBlob: mocks.compress, processImage: mocks.compress, isAnimatedImage: async () => false }));
vi.mock('./blobRef', async importOriginal => ({ ...(await importOriginal<typeof import('./blobRef')>()), putImageBlob: mocks.store }));
import StoryMaskBox from '../components/date/story/StoryMaskBox';
import TrackerEntrySheet from '../components/handbook/TrackerEntrySheet';
import PixelAssetGenerator from '../apps/pixelHome/PixelAssetGenerator';

let root: Root, host: HTMLDivElement, warn: ReturnType<typeof vi.spyOn>;
const render = (node: React.ReactElement) => act(async () => root.render(node));
const button = (text: string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(text))!;
const click = (target: Element) => act(async () => (target as HTMLElement).click());
const png = (name = 'a.png') => new File([name], name, { type: 'image/png' });
/** 和浏览器一样：清值会把同一个 FileList 清空。 */
const choose = async (files: File[]) => {
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    const list: any = { length: files.length, ...files, [Symbol.iterator]: Array.prototype[Symbol.iterator] };
    let value = 'C:\\fakepath\\a.png';
    Object.defineProperty(input, 'files', { value: list, configurable: true });
    Object.defineProperty(input, 'value', { configurable: true, get: () => value, set: next => {
        value = next;
        for (let i = 0; i < files.length; i++) delete list[i];
        list.length = 0;
    } });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    return input;
};

beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:pick', revokeObjectURL: () => {} }));
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); warn.mockRestore(); vi.unstubAllGlobals(); });

it('打卡照片压缩后存成令牌，选完清空输入框；失败时提示并留着原来的照片', async () => {
    const onSave = vi.fn(), onCancel = vi.fn(), old = 'data:image/png;base64,QUJD', small = new Blob(['small']);
    const tracker = { id: 'food', name: '饮食', color: '#abc', schema: [{ key: 'meal', label: '照片', kind: 'photo' }], createdAt: 1, updatedAt: 1 } as any;
    await render(React.createElement(TrackerEntrySheet, {
        visible: true, tracker, date: '2026-12-23', onCancel, onSave,
        existingEntry: { id: 'e', trackerId: 'food', date: '2026-12-23', values: { meal: old }, createdAt: 1, updatedAt: 1 },
    }));
    expect((host.querySelector('[aria-label="查看大图"] img') as HTMLImageElement).src).toBe(old);

    const failure = new Error('decode');
    mocks.compress.mockRejectedValueOnce(failure);
    await click(button('换一张'));
    await choose([png()]);
    expect(mocks.toast).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.at(-1)).toContain(failure);
    await click(button('更新'));
    expect(onSave).toHaveBeenLastCalledWith({ meal: old });

    mocks.compress.mockResolvedValueOnce(small);
    mocks.store.mockResolvedValueOnce('blobref:b_meal');
    await click(button('换一张'));
    const input = await choose([png()]);
    expect(input.value).toBe('');
    expect(mocks.store).toHaveBeenCalledWith(small);
    await click(button('更新'));
    expect(onSave).toHaveBeenLastCalledWith({ meal: 'blobref:b_meal' });
    // 打开选图器和看大图的点击不能冒泡成「点背景关闭」
    await click(host.querySelector('[aria-label="查看大图"]')!);
    expect(document.querySelector('dialog')).not.toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
});

it('剧场人物头像先裁剪再存成令牌；人物保存失败时提示，草稿还在', async () => {
    const onSave = vi.fn(), onSelect = vi.fn();
    await render(React.createElement(StoryMaskBox, {
        user: { name: '小明', avatar: '', bio: '' } as any, characters: [], masks: [], selected: { type: 'user' },
        onSelect, onSave, onDelete: vi.fn(), onBack: vi.fn(),
    }));
    await click(button('原创人物'));
    const name = host.querySelector('input[placeholder="人物名字"]') as HTMLInputElement;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, '夜航员');
        name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(host.querySelector('[aria-label="人物头像"]')!);
    await choose([png()]);
    const photo = document.querySelector('dialog img') as HTMLImageElement;
    Object.defineProperties(photo, { naturalWidth: { value: 400 }, naturalHeight: { value: 300 } });
    await act(async () => photo.dispatchEvent(new Event('load')));
    mocks.compress.mockResolvedValueOnce(new Blob(['small']));
    mocks.store.mockResolvedValueOnce('blobref:b_mask');
    await click(button('使用原图'));
    expect(document.querySelector('dialog')).toBeNull();

    const failure = new Error('abort');
    onSave.mockRejectedValueOnce(failure);
    await click(button('保存并佩戴'));
    expect(mocks.toast).toHaveBeenCalledWith('原创人物保存失败，请重试', 'error');
    expect(warn.mock.calls.at(-1)).toContain(failure);
    expect(onSelect).not.toHaveBeenCalled();
    await click(button('保存并佩戴'));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ name: '夜航员', avatar: 'blobref:b_mask' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
});

it('图片转像素多选时每张都会处理，结束后提示失败张数', async () => {
    mocks.compress.mockRejectedValue(new Error('图片加载失败'));
    await render(React.createElement(PixelAssetGenerator, { onGenerated: vi.fn() }));
    await choose([png('1.png'), png('2.png'), new File(['x'], '3.txt', { type: 'text/plain' })]);
    expect(mocks.compress).toHaveBeenCalledTimes(2);
    expect(mocks.toast).toHaveBeenCalledTimes(1);
    expect(mocks.toast.mock.calls[0][0]).toContain('3 张图片');
});
