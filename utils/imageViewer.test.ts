// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ImageViewer, { type ViewerImage } from '../components/os/ImageViewer';
import { getBlobForRef } from './blobRef';
import { handleLocalBack } from './localBackHandlers';
import { fetchBlobForShare, shareOrDownloadBlob } from './shareExport';

vi.mock('./shareExport', () => ({ fetchBlobForShare: vi.fn(), shareOrDownloadBlob: vi.fn(async () => 'downloaded') }));
vi.mock('./blobRef', async load => ({ ...await load<typeof import('./blobRef')>(), getBlobForRef: vi.fn(async () => null) }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot>;
const close = vi.fn();
const url = (id: string) => `https://img.test/${id}.jpg`;
const open = (images: ViewerImage[], initial = 0) => act(async () => root.render(React.createElement(ImageViewer, { images, initial, onClose: close })));
const shown = () => document.querySelector<HTMLImageElement>('dialog [data-current] img');
const button = (label: string) => document.querySelector<HTMLButtonElement>(`dialog [aria-label="${label}"]`);
const frame = () => document.querySelector<HTMLElement>('.image-stage-frame')!;
const pointer = (type: string, target: Element, x: number, y: number, at: number, id = 1) => act(async () => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperties(event, { pointerId: { value: id }, pointerType: { value: 'touch' }, isPrimary: { value: id === 1 }, timeStamp: { value: at } });
    target.dispatchEvent(event);
});
const swipe = async (dx: number, at: number) => {
    await pointer('pointerdown', shown()!, 200, 300, at);
    await pointer('pointermove', frame(), 200 + dx / 2, 300, at + 200);
    await pointer('pointermove', frame(), 200 + dx, 300, at + 400);
    await pointer('pointerup', frame(), 200 + dx, 300, at + 420);
};

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 400, height: 600 } as DOMRect);
    for (const [key, value] of [['clientWidth', 400], ['clientHeight', 600], ['offsetWidth', 400], ['offsetHeight', 300]] as const) vi.spyOn(HTMLElement.prototype, key, 'get').mockReturnValue(value);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(800);
    HTMLElement.prototype.setPointerCapture = vi.fn();
    const host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ''; vi.restoreAllMocks(); });

const three = ['a', 'b', 'c'].map(id => ({ sources: [url(id)] }));

it('左右滑翻页，滑得不够或到头时弹回，只挂相邻的图', async () => {
    await open(three);
    expect(document.querySelectorAll('dialog img')).toHaveLength(2);
    await swipe(-40, 1000); expect(shown()!.src).toBe(url('a'));
    await swipe(-200, 3000); expect(shown()!.src).toBe(url('b'));
    expect(document.querySelector('dialog')!.textContent).toContain('2 / 3');
    await swipe(200, 5000); expect(shown()!.src).toBe(url('a'));
    await swipe(300, 7000); expect(shown()!.src).toBe(url('a'));
});

it('双指放大后单指拖动图片而不是翻页，换图后恢复原大小', async () => {
    await open(three);
    const target = shown()!;
    await pointer('pointerdown', target, 150, 300, 0, 1);
    await pointer('pointerdown', target, 250, 300, 10, 2);
    await pointer('pointermove', frame(), 350, 300, 20, 2);
    await pointer('pointerup', frame(), 350, 300, 30, 2);
    await pointer('pointerup', frame(), 150, 300, 40, 1);
    expect(shown()!.parentElement!.style.transform).toContain('scale(2)');
    await swipe(-300, 1000);
    expect(shown()!.src).toBe(url('a'));
    await act(async () => button('下一张')!.click());
    expect(shown()!.src).toBe(url('b')); expect(shown()!.parentElement!.style.transform).toContain('scale(1)');
});

it('双击放大再双击还原；点图外空白关闭，点图片不关', async () => {
    await open(three);
    const tap = async (target: Element, at: number) => { await pointer('pointerdown', target, 200, 300, at); await pointer('pointerup', frame(), 200, 300, at + 50); };
    await tap(shown()!, 1000); await tap(shown()!, 1200);
    expect(button('缩小图片')).not.toBeNull();
    await tap(shown()!, 3000); await tap(shown()!, 3200);
    expect(button('放大图片')).not.toBeNull();
    expect(close).not.toHaveBeenCalled();
    await tap(frame(), 5000);
    // 抬手时先不关，否则随后的 click 会落到底下的界面
    expect(close).not.toHaveBeenCalled();
    await act(async () => frame().click()); expect(close).toHaveBeenCalledOnce();
});

it('图片还没加载出来时有提示，放大不起作用', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(0);
    await open([{ sources: [url('slow')] }]);
    expect(document.querySelector('dialog [role=status]')!.textContent).toContain('正在读取');
    await act(async () => button('放大图片')!.click());
    expect(shown()!.parentElement!.style.transform).toContain('scale(1)');
    await act(async () => { shown()!.dispatchEvent(new Event('load')); });
    expect(document.querySelector('dialog [role=status]')).toBeNull();
});

it('打不开时的「查看原图」点得到，不会当成点空白关掉', async () => {
    await open([{ sources: [url('dead')], link: 'https://img.test/page' }]);
    await act(async () => { shown()!.dispatchEvent(new Event('error')); });
    const link = document.querySelector('dialog a')!;
    await pointer('pointerdown', link, 200, 300, 0); await pointer('pointerup', link, 200, 300, 50);
    link.addEventListener('click', event => event.preventDefault());
    await act(async () => { link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
    expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
});

it('保存时去掉文件名里的斜杠，名称里的小数点不当成扩展名', async () => {
    vi.mocked(fetchBlobForShare).mockResolvedValue(new Blob(['x'], { type: 'image/png' }));
    await open([{ sources: [url('a')], name: '左/右弓步 1.5' }]);
    await act(async () => button('保存图片')!.click());
    expect(shareOrDownloadBlob).toHaveBeenCalledWith(expect.objectContaining({ fileName: '左 右弓步 1.5.png' }));
});

it('系统返回只关图', async () => {
    await open(three);
    await act(async () => { expect(handleLocalBack()).toBe(true); });
    expect(close).toHaveBeenCalledOnce();
});

it('令牌对应的图已不在本机时换用后一个地址，全部打不开时不露裂图', async () => {
    await open([{ sources: ['blobref:gone', url('spare')], link: 'https://img.test/page' }]);
    expect(getBlobForRef).toHaveBeenCalledWith('blobref:gone');
    expect(shown()!.src).toBe(url('spare'));
    await act(async () => { shown()!.dispatchEvent(new Event('error')); });
    expect(shown()).toBeNull();
    expect(document.querySelector('dialog')!.textContent).toContain('图片无法显示');
    expect(document.querySelector('dialog a')!.getAttribute('href')).toBe('https://img.test/page');
});

it('保存时当前地址读不到就换后面的地址，全失败才提示', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(fetchBlobForShare).mockRejectedValueOnce(new Error('cors')).mockResolvedValueOnce(new Blob(['x'], { type: 'image/jpeg' }));
    await open([{ sources: [url('direct'), url('proxy')], name: '动态配图' }]);
    await act(async () => button('保存图片')!.click());
    expect(vi.mocked(fetchBlobForShare).mock.calls.map(call => call[0])).toEqual([url('direct'), url('proxy')]);
    expect(shareOrDownloadBlob).toHaveBeenCalledWith(expect.objectContaining({ fileName: '动态配图.jpg' }));
    const cause = new Error('offline');
    vi.mocked(fetchBlobForShare).mockRejectedValue(cause);
    await act(async () => button('保存图片')!.click());
    expect(document.querySelector('dialog [role=alert]')!.textContent).toContain('保存失败');
    expect(warn).toHaveBeenCalledWith(expect.any(String), cause);
});
