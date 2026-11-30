// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { describe, expect, it, vi } from 'vitest';
import { OSPreviewProvider, OSProvider, useOS } from '../context/OSContext';
import PhotoWidget from '../components/launcher/widgets/PhotoWidget';
import { blobToDataUrl, dataUrlToBlob, getBlobForRef, isBlobRef, migrateWidgetInstanceImages, putImageBlob, stripInlineWidgetInstanceImages } from './blobRef';
import { stripBackupImages } from './backupExport';
import type { OSTheme } from '../types';

// 照片组件每个实例的图存在 theme.launcherWidgetInstances[<条目 id>].config.image，值是 blobref 令牌。
// 这个位置只存在 os_theme（localStorage）里，没有 assets 表的 widget_* 兜底，所以：
//   · data: 值（从外观预设、备份进来）要在进主题前转成令牌，绝不能原样落进 localStorage；
//   · 预设导出会把令牌解析成 data URL，导入时要转回令牌，应用后 localStorage 里也只有令牌。

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PHOTO = 'widget:photo#p1';

type OS = ReturnType<typeof useOS>;

// OSProvider 冷启动在 jsdom 里要好几秒
vi.setConfig({ testTimeout: 60_000 });

// jsdom 的 Blob 存不进 fake-indexeddb（读回来会卡住），换成 Node 的 Blob / File；
// jsdom 的 FileReader 又不认 Node 的 Blob，补一个够 blob-store 和 JSZip 用的。
class NodeFileReader {
    result: string | ArrayBuffer | null = null;
    error: unknown = null;
    onload: ((e: { target: NodeFileReader }) => void) | null = null;
    onerror: ((e: { target: NodeFileReader }) => void) | null = null;
    private read(blob: Blob, map: (buf: ArrayBuffer) => string | ArrayBuffer) {
        blob.arrayBuffer().then(
            buf => { this.result = map(buf); this.onload?.({ target: this }); },
            err => { this.error = err; this.onerror?.({ target: this }); },
        );
    }
    readAsDataURL(blob: Blob) { this.read(blob, buf => `data:${blob.type};base64,${Buffer.from(buf).toString('base64')}`); }
    // JSZip 按 instanceof 认 ArrayBuffer，jsdom 和 Node 不是同一个；交 Buffer 给它，走 Node Buffer 那条路
    readAsArrayBuffer(blob: Blob) { this.read(blob, buf => Buffer.from(buf) as unknown as ArrayBuffer); }
}
Object.assign(globalThis, { Blob: NodeBlob, File: NodeFile, FileReader: NodeFileReader, IS_REACT_ACT_ENVIRONMENT: true });

/** 挂一个真的 OSProvider，拿到每次渲染后最新的 useOS()。 */
async function mountOS() {
    globalThis.fetch = vi.fn(async () => Response.json({}));
    const host = document.createElement('div');
    const root = createRoot(host);
    const latest: { os?: OS } = {};
    const Probe = () => {
        latest.os = useOS();
        return createElement('output', { 'data-ready': String(latest.os.isDataLoaded) });
    };
    await act(async () => root.render(createElement(OSProvider, { children: createElement(Probe) })));
    await vi.waitFor(() => expect(host.querySelector('[data-ready="true"]')).toBeTruthy(), { timeout: 20_000 });
    return { os: () => latest.os!, unmount: () => act(() => root.unmount()) };
}

const storedTheme = (): OSTheme => JSON.parse(localStorage.getItem('os_theme') || '{}');

describe('照片组件实例图的辅助函数', () => {
    it('data: 转成令牌、blob: 去掉；没有要处理的返回原对象', async () => {
        const clean = { [PHOTO]: { config: { image: 'blobref:b_x' } }, 'widget:clock#a': {} };
        expect(stripInlineWidgetInstanceImages(clean)).toBe(clean);
        expect(await migrateWidgetInstanceImages(clean)).toBe(clean);
        expect(stripInlineWidgetInstanceImages(undefined)).toBeUndefined();

        const dirty = { [PHOTO]: { config: { image: TINY_PNG, note: 'x' } }, 'widget:photo#p2': { config: { image: 'blob:http://x/1' } } };
        const migrated = await migrateWidgetInstanceImages(dirty);
        expect(isBlobRef(migrated[PHOTO].config!.image)).toBe(true);
        expect(migrated[PHOTO].config!.note).toBe('x');
        expect(migrated['widget:photo#p2'].config).toEqual({});
        expect(await blobToDataUrl((await getBlobForRef(migrated[PHOTO].config!.image))!)).toBe(TINY_PNG);
        // 原对象不动
        expect(dirty[PHOTO].config.image).toBe(TINY_PNG);
    });
});

describe('照片组件实例图经过 OSContext 的真实链路', () => {
    it('updateTheme 收到 data: 时，state 和 os_theme 里都是令牌，不是那串 data URL', async () => {
        const { os, unmount } = await mountOS();
        try {
            await act(async () => { await os().updateTheme({ launcherWidgetInstances: { [PHOTO]: { config: { image: TINY_PNG } } } }); });
            const raw = localStorage.getItem('os_theme')!;
            expect(raw).not.toContain('data:image');
            const token = storedTheme().launcherWidgetInstances![PHOTO].config!.image;
            expect(isBlobRef(token)).toBe(true);
            expect(os().theme.launcherWidgetInstances![PHOTO].config!.image).toBe(token);
            expect(await getBlobForRef(token)).not.toBeNull();
        } finally {
            unmount();
        }
    });

    it('导出预设 → 导入预设 → 应用：config.image 仍是令牌、图还在，localStorage 里没有 data URL', async () => {
        const { os, unmount } = await mountOS();
        try {
            const token = await putImageBlob(dataUrlToBlob(TINY_PNG));
            await act(async () => { await os().updateTheme({ launcherWidgetInstances: { [PHOTO]: { config: { image: token } } } }); });
            await act(async () => { await os().saveAppearancePreset('带照片'); });
            const saved = os().appearancePresets.find(p => p.name === '带照片')!;
            expect(saved.theme.launcherWidgetInstances![PHOTO].config!.image).toBe(token);

            let exported: Blob | undefined;
            await act(async () => { exported = await os().exportAppearancePreset(saved.id); });
            // 导出文件自包含：令牌被解析成了 data URL
            const JSZip = (await import('jszip')).default;
            const text = await (await JSZip.loadAsync(Buffer.from(await exported!.arrayBuffer()))).file('preset.json')!.async('string');
            expect(JSON.parse(text).theme.launcherWidgetInstances[PHOTO].config.image).toBe(TINY_PNG);

            let importedId = '';
            await act(async () => { importedId = await os().importAppearancePreset(new File([exported!], 'preset.zip')); });
            const imported = os().appearancePresets.find(p => p.id === importedId)!;
            const importedImage = imported.theme.launcherWidgetInstances![PHOTO].config!.image;
            expect(isBlobRef(importedImage)).toBe(true);
            expect(await blobToDataUrl((await getBlobForRef(importedImage))!)).toBe(TINY_PNG);

            // 先换掉当前主题里的实例，再应用导入的预设
            await act(async () => { await os().updateTheme({ launcherWidgetInstances: {} }); });
            await act(async () => { await os().applyAppearancePreset(importedId); });
            expect(localStorage.getItem('os_theme')).not.toContain('data:image');
            const applied = storedTheme().launcherWidgetInstances![PHOTO].config!.image;
            expect(isBlobRef(applied)).toBe(true);
            expect(os().theme.launcherWidgetInstances![PHOTO].config!.image).toBe(applied);
            expect(await getBlobForRef(applied)).not.toBeNull();
        } finally {
            unmount();
        }
    });

    it('导出时照片要明确勾选才带；应用时没勾「桌面布局与组件」就保留本机的组件和图', async () => {
        const { os, unmount } = await mountOS();
        try {
            const token = await putImageBlob(dataUrlToBlob(TINY_PNG));
            await act(async () => { await os().updateTheme({ launcherWidgetInstances: { [PHOTO]: { config: { image: token } } } }); });
            await act(async () => { await os().saveAppearancePreset('可选内容'); });
            const saved = os().appearancePresets.find(p => p.name === '可选内容')!;

            const JSZip = (await import('jszip')).default;
            const exportedImage = async (selection: Record<string, boolean>) => {
                let blob: Blob | undefined;
                await act(async () => { blob = await os().exportAppearancePreset(saved.id, selection); });
                const text = await (await JSZip.loadAsync(Buffer.from(await blob!.arrayBuffer()))).file('preset.json')!.async('string');
                return JSON.parse(text).theme.launcherWidgetInstances[PHOTO].config.image;
            };
            expect(await exportedImage({})).toBeUndefined();
            expect(await exportedImage({ photos: true })).toBe(TINY_PNG);

            // 本机换成另一个照片组件，再应用预设但不换桌面布局与组件
            const mine = await putImageBlob(dataUrlToBlob(TINY_PNG.replace('AAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQ', 'AAAAC0lEQVR42mNkYPhfDwAChwGA60e6kg')));
            const LOCAL = 'widget:photo#mine';
            await act(async () => { await os().updateTheme({ launcherWidgetInstances: { [LOCAL]: { config: { image: mine } } }, launcherWidgetCss: '.sully-widget{color:red}' }); });
            await act(async () => { await os().applyAppearancePreset(saved.id, { desktop: false }); });
            expect(os().theme.launcherWidgetInstances).toEqual({ [LOCAL]: { config: { image: mine } } });
            expect(storedTheme().launcherWidgetInstances).toEqual({ [LOCAL]: { config: { image: mine } } });
            // 没在预设里的组件样式不属于勾选项，照旧跟着预设整份替换
            expect(os().theme.launcherWidgetCss).toBeUndefined();

            await act(async () => { await os().applyAppearancePreset(saved.id); });
            expect(os().theme.launcherWidgetInstances).toEqual({ [PHOTO]: { config: { image: token } } });
        } finally {
            unmount();
        }
    });

    it('应用一个还压着 data: 的预设（老预设、别处来的）也先转成令牌再落 localStorage', async () => {
        const { os, unmount } = await mountOS();
        try {
            await act(async () => { await os().saveAppearancePreset('手搓的'); });
            const preset = os().appearancePresets.find(p => p.name === '手搓的')!;
            // 绕过导入迁移，直接把 data: 塞进内存里的预设
            preset.theme = { ...preset.theme, launcherWidgetInstances: { [PHOTO]: { config: { image: TINY_PNG } } } };
            await act(async () => { await os().applyAppearancePreset(preset.id); });
            expect(localStorage.getItem('os_theme')).not.toContain('data:image');
            expect(isBlobRef(storedTheme().launcherWidgetInstances![PHOTO].config!.image)).toBe(true);
        } finally {
            unmount();
        }
    });
});

describe('仅文字备份后的照片组件', () => {
    it('stripBackupImages 把令牌清空，组件回到「没图」的占位，而不是一张坏图', () => {
        const theme = { launcherWidgetInstances: { [PHOTO]: { config: { image: 'blobref:b_abc' } } } };
        const stripped = stripBackupImages(theme);
        const config = stripped.launcherWidgetInstances[PHOTO].config;
        expect(config.image).toBe('');
        const html = renderToStaticMarkup(createElement(OSPreviewProvider, { value: { theme: {}, addToast: () => {} } as never },
            createElement(PhotoWidget, { id: PHOTO, size: { w: 2, h: 2 }, config, editing: false, staticPreview: true })));
        expect(html).toContain('点一下选一张图');
        expect(html).not.toContain('<img');
    });

    it('有图时静态预览同步画出图片', () => {
        const html = renderToStaticMarkup(createElement(OSPreviewProvider, { value: { theme: {}, addToast: () => {} } as never },
            createElement(PhotoWidget, { id: PHOTO, size: { w: 1, h: 1 }, config: { image: TINY_PNG }, editing: false, staticPreview: true })));
        expect(html).toContain(`src="${TINY_PNG}"`);
        expect(html).not.toContain('type="file"');
    });
});

describe('照片组件点一下', () => {
    const mount = async (props: { config: Record<string, string>; editing: boolean; onSettings: () => void }) => {
        const host = document.createElement('div');
        const root = createRoot(host);
        await act(async () => root.render(createElement(OSPreviewProvider, { value: { theme: {}, addToast: () => {} } as never },
            createElement(PhotoWidget, { id: PHOTO, size: { w: 2, h: 2 }, staticPreview: false, ...props }))));
        return { card: host.querySelector<HTMLButtonElement>('.sully-widget-card')!, unmount: () => act(() => root.unmount()) };
    };

    it('有图时在桌面上点一下打开设置面板；整理模式里不响应（那时由桌面统一处理）；没图时是选图', async () => {
        const onSettings = vi.fn();
        const withImage = await mount({ config: { image: TINY_PNG }, editing: false, onSettings });
        act(() => withImage.card.click());
        expect(onSettings).toHaveBeenCalledTimes(1);
        withImage.unmount();

        const editing = await mount({ config: { image: TINY_PNG }, editing: true, onSettings });
        act(() => editing.card.click());
        expect(onSettings).toHaveBeenCalledTimes(1);
        editing.unmount();

        const empty = await mount({ config: {}, editing: false, onSettings });
        act(() => empty.card.click());
        expect(onSettings).toHaveBeenCalledTimes(1);
        empty.unmount();
    });
});

describe('照片组件的选图口径', () => {
    const source = readFileSync(path.resolve(__dirname, '../components/launcher/widgets/PhotoWidget.tsx'), 'utf8');
    it('压缩后存成令牌，不跳过压缩、不写 data URL', () => {
        expect(source).toContain('processImageToBlob(file, { maxWidth: 800, quality: 0.9 })');
        expect(source).toContain('return putImageBlob(blob);');
        expect(source).not.toContain('skipCompression');
        expect(source).not.toContain('readAsDataURL');
    });
});
