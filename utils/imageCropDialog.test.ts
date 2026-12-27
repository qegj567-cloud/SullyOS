// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ImageCropDialog, { type CropOptions } from '../components/os/ImageCropDialog';
import { trackEvent } from './analytics';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ addToast: vi.fn() }) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
let alpha = 255;
const draw = vi.fn(), encode = vi.fn();
const done = vi.fn(async (_blob: Blob) => {}), close = vi.fn();
const text = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find(node => node.textContent === label);

async function open(file: Blob, options: CropOptions = {}) {
    await act(async () => root.render(React.createElement(ImageCropDialog, { place: '我的头像', file, onDone: done, onClose: close, ...options })));
    const img = document.querySelector<HTMLImageElement>('.image-crop-frame img')!;
    Object.defineProperties(img, { naturalWidth: { value: 3000 }, naturalHeight: { value: 2000 } });
    await act(async () => { img.dispatchEvent(new Event('load')); });
    await vi.waitFor(() => expect([...document.querySelectorAll('footer button')].some(node => !(node as HTMLButtonElement).disabled)).toBe(true));
}

beforeEach(() => {
    vi.clearAllMocks(); alpha = 255;
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:crop'), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
        return { canvas: this, drawImage: draw, fillRect: vi.fn(), getImageData: () => ({ data: [0, 0, 0, alpha] }) } as any;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (callback, type) { encode(type); callback(new Blob(['cropped'], { type })); });
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.restoreAllMocks(); });

it('不动直接确定，取最大的居中方块；不透明存 JPEG，有透明存 PNG，给了底色一律 JPEG', async () => {
    await open(new Blob(['x'], { type: 'image/png' }));
    await act(async () => text('确定')!.click());
    expect(draw.mock.calls[0].slice(1)).toEqual([500, 0, 2000, 2000, 0, 0, 1024, 1024]);
    expect(encode).toHaveBeenLastCalledWith('image/jpeg');
    expect(close).toHaveBeenCalledOnce();
    act(() => root.render(null)); alpha = 0;
    await open(new Blob(['x'], { type: 'image/png' }));
    await act(async () => text('确定')!.click());
    expect(encode).toHaveBeenLastCalledWith('image/png');
    act(() => root.render(null));
    await open(new Blob(['x'], { type: 'image/png' }), { background: '#fff' });
    await act(async () => text('确定')!.click());
    expect(encode).toHaveBeenLastCalledWith('image/jpeg');
});

it('动图不裁，交出原文件；不提供原图的地方按第一帧裁', async () => {
    const gif = new Blob(['GIF89a'], { type: 'image/gif' });
    await open(gif);
    expect(text('确定')).toBeUndefined();
    await act(async () => text('使用原图')!.click());
    expect(done).toHaveBeenCalledWith(gif);
    expect(trackEvent).toHaveBeenCalledWith('调整图片', { 位置: '我的头像', 结果: '使用原图' });
    act(() => root.render(null));
    await open(gif, { allowOriginal: false });
    expect(text('使用原图')).toBeUndefined(); expect(text('确定')).toBeDefined();
});

it('保存失败时留在这一页、显示原因并记下原错误', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cause = new Error('写入失败'); done.mockRejectedValueOnce(cause);
    await open(new Blob(['x'], { type: 'image/jpeg' }));
    await act(async () => text('确定')!.click());
    expect(close).not.toHaveBeenCalled();
    expect(document.querySelector('dialog [role=alert]')!.textContent).toBe('写入失败');
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.anything(), cause);
    await act(async () => text('确定')!.click());
    expect(close).toHaveBeenCalledOnce();
});

it('图片打不开时记失败，之后退出不再记取消', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => root.render(React.createElement(ImageCropDialog, { place: '角色头像', file: new Blob(['x']), onDone: done, onClose: close })));
    await act(async () => { document.querySelector('.image-crop-frame img')!.dispatchEvent(new Event('error')); });
    await act(async () => document.querySelector<HTMLButtonElement>('dialog [aria-label="取消"]')!.click());
    expect(close).toHaveBeenCalledOnce();
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['调整图片', { 位置: '角色头像', 结果: '失败', 原因: '无法打开' }]]);
});
