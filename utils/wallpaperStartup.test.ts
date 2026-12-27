// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_WALLPAPER, OSProvider, useOS } from '../context/OSContext';
import Appearance from '../apps/Appearance';
import { openBackupZip } from './backupZipReader';
import { DB } from './db';
import { withSharedAssetLock } from './sharedAssetLock';

const desktop = 'blobref:b_desktop';
const lock = 'blobref:b_lock';
const icon = 'https://example.org/icon.png';
let os: ReturnType<typeof useOS>;
let unmount: (() => void) | undefined;

async function waitForRender(assertion: () => void | Promise<void>) {
    await vi.waitFor(async () => {
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
        await assertion();
    }, { timeout: 20_000, interval: 1 });
}

async function start(showAppearance = false) {
    function Capture() {
        os = useOS();
        return showAppearance && os.isDataLoaded ? createElement(Appearance) : null;
    }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    unmount = () => { act(() => root.unmount()); host.remove(); };
    await act(async () => root.render(createElement(OSProvider, { children: createElement(Capture) })));
    await waitForRender(() => expect(os.isDataLoaded).toBe(true));
}

beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = vi.fn((blob: Blob) => 'blob:img-' + blob.size);
        static revokeObjectURL = vi.fn();
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await DB.putBlobAsset('b_desktop', new Blob(['desktop'], { type: 'image/png' }));
    await DB.putBlobAsset('b_lock', new Blob(['lock'], { type: 'image/png' }));
    await DB.saveAsset('wallpaper', desktop);
    await DB.saveAsset('lock_wallpaper', lock);
    await DB.saveAsset('icon_chat', icon);
});

afterEach(async () => {
    unmount?.();
    unmount = undefined;
    // 换掉的旧图在后台排队删除。各条用例用同样的图片编号，不等它删完，会删到下一条刚存好的图
    await withSharedAssetLock('exclusive', async () => {});
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
});

function failStartupRead(error: Error) {
    const read = DB.getBlobAsset;
    return vi.spyOn(DB, 'getBlobAsset').mockImplementation(async id => {
        if (id === 'b_desktop') throw error;
        if (id === 'b_lock') return null;
        return read(id);
    });
}

it('读取抛错或暂时缺图时不改引用，仍装载图标，切深色也不丢图，下次启动自动恢复', async () => {
    const error = new Error('read failed');
    const read = failStartupRead(error);
    const save = vi.spyOn(DB, 'saveAsset');
    const remove = vi.spyOn(DB, 'deleteAsset');
    const removeBlob = vi.spyOn(DB, 'deleteBlobAsset');
    await start();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('壁纸'), 'wallpaper', error);
    expect(os.theme.wallpaper).toBe(DEFAULT_WALLPAPER);
    expect(os.theme.lockWallpaper).toBeUndefined();
    expect(os.customIcons.chat).toBe(icon);
    await act(async () => { await os.updateTheme({ darkMode: true }); });
    expect(await DB.getAsset('wallpaper')).toBe(desktop);
    expect(await DB.getAsset('lock_wallpaper')).toBe(lock);
    unmount!();
    read.mockRestore();
    await start();
    expect(os.theme.wallpaper).toBe('blob:img-7');
    expect(os.theme.lockWallpaper).toBe('blob:img-4');
    for (const slot of ['wallpaper', 'lock_wallpaper']) {
        expect(save).not.toHaveBeenCalledWith(slot, expect.anything());
        expect(remove).not.toHaveBeenCalledWith(slot);
    }
    expect(removeBlob).not.toHaveBeenCalledWith('b_desktop');
    expect(removeBlob).not.toHaveBeenCalledWith('b_lock');
}, 45_000);

it('创建桌面图片 URL 失败不影响锁屏和图标，主动重置仍能清掉引用', async () => {
    const error = new Error('URL creation failed');
    vi.mocked(URL.createObjectURL).mockImplementationOnce(() => { throw error; });
    await start();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('壁纸'), 'wallpaper', error);
    expect(os.theme.wallpaper).toBe(DEFAULT_WALLPAPER);
    expect(os.theme.lockWallpaper).toBe('blob:img-4');
    expect(os.customIcons.chat).toBe(icon);
    expect(await DB.getAsset('wallpaper')).toBe(desktop);
    await act(async () => { await os.updateTheme({ wallpaper: DEFAULT_WALLPAPER, lockWallpaper: undefined }); });
    expect(await DB.getAsset('wallpaper')).toBeNull();
    expect(await DB.getAsset('lock_wallpaper')).toBeNull();
}, 30_000);

it('长按临时回退的壁纸时先确认，取消保留原图，只重置确认的那一张', async () => {
    const read = failStartupRead(new Error('read failed'));
    await start(true);
    read.mockRestore();
    async function reset(preview: string, button: string) {
        const target = Array.from(document.querySelectorAll('span')).find(el => el.textContent === preview)!;
        await act(async () => {
            target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        });
        await waitForRender(() => expect(document.body.textContent).toContain('已保存的壁纸暂时没有显示'));
        await act(async () => {
            Array.from(document.querySelectorAll('button')).find(el => el.textContent === button)!.click();
        });
    }
    await reset('更换壁纸', '取消');
    expect(await DB.getAsset('wallpaper')).toBe(desktop);
    await reset('更换锁屏', '跟随桌面');
    await waitForRender(async () => { expect(await DB.getAsset('lock_wallpaper')).toBeNull(); });
    expect(await DB.getAsset('wallpaper')).toBe(desktop);
}, 30_000);

it('旧 data 图片迁移后读不到新图时仍可显示原串，读取正常的锁屏按原流程迁移', async () => {
    const image = 'data:image/png;base64,YQ==';
    await DB.saveAsset('wallpaper', image);
    await DB.saveAsset('lock_wallpaper', 'data:image/png;base64,YmI=');
    vi.mocked(URL.createObjectURL).mockImplementationOnce(() => { throw new Error('URL failed'); });
    await start();
    expect(os.theme.wallpaper).toBe(image);
    expect(await DB.getAsset('wallpaper')).toBe(image);
    expect(os.theme.lockWallpaper).toBe('blob:img-2');
    expect(await DB.getAsset('lock_wallpaper')).toMatch(/^blobref:/);
}, 30_000);

/** 备份里的壁纸和锁屏：各是应用数据表里的一行，没有时是 undefined。 */
async function packedWallpapers(file: Blob) {
    const zip = await openBackupZip(file);
    try {
        const { spaces } = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        const pages = await Promise.all(spaces[0].stores.assets.map(async (path: string) => JSON.parse(await zip.file(path)!.async('string'))));
        const rows = new Map(pages.flat().map(row => [row.id, row.data]));
        return { wallpaper: rows.get('wallpaper'), lockWallpaper: rows.get('lock_wallpaper') };
    } finally { await zip.close(); }
}

it('显示回退时外观预设不夹带原图，个人整合备份仍可恢复原图，已移除的引用不复活', async () => {
    const read = failStartupRead(new Error('read failed'));
    await start();
    read.mockRestore();
    await act(async () => { await os.saveAppearancePreset('显示的外观'); });
    const saved = os.appearancePresets.find(preset => preset.name === '显示的外观')!;
    expect(saved.theme.wallpaper).toBe(DEFAULT_WALLPAPER);
    expect(saved.theme.lockWallpaper).toBeUndefined();
    async function backup(mode: 'full' | 'media_only' | 'text_only') {
        let file!: File;
        await act(async () => { file = new File([await os.exportSystem(mode)], 'backup.zip'); });
        return file;
    }
    const file = await backup('full');
    expect(await packedWallpapers(file)).toEqual({ wallpaper: desktop, lockWallpaper: lock });
    expect(await packedWallpapers(await backup('media_only'))).toEqual({ wallpaper: desktop, lockWallpaper: lock });
    expect(await packedWallpapers(await backup('text_only'))).toEqual({ wallpaper: '', lockWallpaper: '' });
    await DB.deleteAsset('wallpaper');
    await DB.deleteAsset('lock_wallpaper');
    expect(await packedWallpapers(await backup('media_only'))).toEqual({});
    await DB.deleteBlobAsset('b_desktop');
    await DB.deleteBlobAsset('b_lock');
    await act(async () => { await os.importSystem(file); });
    expect(await DB.getAsset('wallpaper')).toBe(desktop);
    expect(await DB.getAsset('lock_wallpaper')).toBe(lock);
    expect(await (await DB.getBlobAsset('b_desktop'))?.text()).toBe('desktop');
    expect(await (await DB.getBlobAsset('b_lock'))?.text()).toBe('lock');
}, 60_000);
