// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLauncherImages, LauncherImages, useLauncherImage, useLauncherImages } from '../components/os/launcherImages';

const read = vi.hoisted(() => vi.fn<(key: string) => Promise<Blob | null>>());
vi.mock('./blobRef', () => ({
    getBlobForRef: read,
    isBlobRef: (key?: string) => key?.startsWith('blobref:'),
    useBlobRefUrl: (value?: string) => value,
}));

let seq: number;
const create = vi.fn(() => 'blob:cached-' + ++seq);
const revoke = vi.fn();
beforeEach(() => {
    seq = 0;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('URL', { createObjectURL: create, revokeObjectURL: revoke });
    read.mockResolvedValue(new Blob(['photo']));
});
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it('同一图标只读一次，返回桌面的首次渲染已有图片，替换或锁屏后不复用旧图', async () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    const frames: (string | undefined)[] = [];
    let icons = { app: 'blobref:1' };
    function Tile() {
        const { src } = useLauncherImage(icons.app);
        frames.push(src);
        return React.createElement('img', { src });
    }
    function Shell({ home, locked }: { home: boolean; locked: boolean }) {
        const cache = useLauncherImages(icons, undefined, locked);
        return React.createElement(LauncherImages.Provider, { value: cache },
            home && !locked ? React.createElement(Tile) : null);
    }
    const render = (home: boolean, locked = false) =>
        act(async () => root.render(React.createElement(Shell, { home, locked })));
    await render(false);
    expect(read).not.toHaveBeenCalled();
    await render(true);
    await render(false);
    frames.length = 0;
    await render(true);
    expect(frames).toEqual(['blob:cached-1']);
    expect(read).toHaveBeenCalledTimes(1);
    icons = { app: 'blobref:2' };
    await render(true);
    expect(revoke).toHaveBeenCalledWith('blob:cached-1');
    expect(host.querySelector('img')?.src).toBe('blob:cached-2');
    await render(false, true);
    expect(revoke).toHaveBeenCalledWith('blob:cached-2');
    await render(true);
    expect(read).toHaveBeenCalledTimes(3);
    icons = { app: 'data:image/png;base64,AA==' };
    await render(true);
    expect(host.querySelector('img')?.src).toBe(icons.app);
    expect(read).toHaveBeenCalledTimes(3);
    act(() => root.unmount());
});

it('取消读取不泄漏 URL，缺图、故障可在下次重试', async () => {
    const images = createLauncherImages();
    const notify = vi.fn();
    images.subscribe('x', notify)();
    await Promise.resolve();
    expect(create).not.toHaveBeenCalled();
    read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('read'));
    for (const result of [null, null, 'blob:cached-1']) {
        const unsubscribe = images.subscribe('x', notify);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(images.get('x')).toBe(result);
        unsubscribe();
    }
    expect(notify).toHaveBeenCalledTimes(3);
    images.clear();
    expect(revoke).toHaveBeenCalledOnce();
});

it('限制闲置图片的数量与字节数，正在使用的图片不会被挤掉', async () => {
    const images = createLauncherImages();
    const leave = images.subscribe('live', vi.fn());
    const another = images.subscribe('live', vi.fn());
    const exits = Array.from({ length: 49 }, (_, i) => images.subscribe(String(i), vi.fn()));
    await Promise.resolve();
    exits.forEach(exit => exit());
    expect(images.get('0')).toBeUndefined();
    expect(images.get('1')).toBeDefined();
    expect(read).toHaveBeenCalledTimes(50);
    leave();
    read.mockResolvedValueOnce(new Blob([new ArrayBuffer(4 * 1024 * 1024)]));
    const exit = images.subscribe('big', vi.fn());
    await Promise.resolve();
    exit();
    expect(images.get('1')).toBeUndefined();
    expect(images.get('live')).toBeDefined();
    expect(images.get('big')).toBeDefined();
    another();
    expect(images.get('big')).toBeUndefined();
    images.clear();
    expect(revoke).toHaveBeenCalledTimes(51);
});
