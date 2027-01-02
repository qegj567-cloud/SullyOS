// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_WIDGET_KINDS, launcherWidgetKinds, type LauncherWidgetKind } from './launcherWidgetKinds';
import {
    fitScale,
    galleryApps,
    galleryPages,
    launcherCellMetrics,
    recommendedGalleryPages,
    searchGalleryApps,
    wallpaperBackgroundImage,
    widgetFaceBox,
} from './launcherWidgetGallery';

const NAMES = new Map([
    ['character', '神经链接'],
    ['chat', 'Message'],
    ['music', '音乐'],
    ['bank', '存钱罐'],
    ['schedule', '时光契约'],
    ['hot_news', '热点'],
]);

const kind = (def: Partial<LauncherWidgetKind> & Pick<LauncherWidgetKind, 'kind' | 'app'>): LauncherWidgetKind => ({
    name: def.kind, description: '', sizes: [{ w: 2, h: 2 }], ...def,
});

describe('组件库按 App 分组', () => {
    it('系统最前、自制最后，中间按传入的 App 顺序；没有组件的 App 和查不到名字的 App 不出现', () => {
        const kinds = launcherWidgetKinds({
            launcherCustomWidgets: [{ id: 't1', name: '我的模板', sizes: ['2x2'], html: '<div></div>', css: '' }],
        } as never);
        const apps = galleryApps(kinds, 'portrait', NAMES);
        const order = apps.map(app => app.app);
        expect(order[0]).toBe('system');
        expect(order[order.length - 1]).toBe('custom');
        expect(order.slice(1, -1)).toEqual(['character', 'chat', 'music', 'bank', 'schedule', 'hot_news']);
        expect(apps[0].name).toBe('系统');
        expect(apps[apps.length - 1].name).toBe('自制');
    });

    // 种类表会继续加新组件，这里用固定的小表
    const FIXTURE = {
        clock: kind({ kind: 'clock', app: 'system', sizes: [{ w: 4, h: 2 }, { w: 2, h: 2 }] }),
        image: kind({ kind: 'image', app: 'system', inGallery: false }),
        character: kind({ kind: 'character', app: 'chat', sizes: [{ w: 4, h: 1 }] }),
        battery: kind({ kind: 'battery', app: 'system', sizes: [{ w: 2, h: 1 }, { w: 2, h: 2 }] }),
        tall: kind({ kind: 'tall', app: 'schedule', sizes: [{ w: 4, h: 6 }], landscapeSizes: [{ w: 4, h: 4 }] }),
        empty: kind({ kind: 'empty', app: 'bank', sizes: [] }),
    };

    it('不进组件库的、这个方向一个尺寸都没有的种类不出现；同一 App 下按种类表顺序', () => {
        const apps = galleryApps(FIXTURE, 'portrait', NAMES);
        expect(apps.map(app => app.app)).toEqual(['system', 'chat', 'schedule']);
        expect(apps[0].widgets.map(w => w.def.kind)).toEqual(['clock', 'battery']);
        // 横屏只有 4 行：用 landscapeSizes
        const landscape = galleryApps(FIXTURE, 'landscape', NAMES);
        expect(landscape.find(app => app.app === 'schedule')!.widgets[0].sizes).toEqual([{ w: 4, h: 4 }]);
    });

    it('详情页分页：每种组件的每个尺寸各一页，先种类后尺寸', () => {
        const pages = galleryPages(galleryApps(FIXTURE, 'portrait', NAMES)[0]);
        expect(pages.map(p => `${p.def.kind} ${p.size.w}x${p.size.h}`)).toEqual(['clock 4x2', 'clock 2x2', 'battery 2x1', 'battery 2x2']);
    });
});

describe('推荐区', () => {
    it('优先挑偏好表里的 2x2', () => {
        const apps = galleryApps(BUILTIN_WIDGET_KINDS, 'portrait', NAMES);
        expect(recommendedGalleryPages(apps).map(p => p.def.kind)).toEqual(['chatPreview', 'music', 'hotNews', 'bankToday']);
        expect(recommendedGalleryPages(apps).every(p => p.size.w === 2 && p.size.h === 2)).toBe(true);
    });

    it('偏好的不在组件库里或没有 2x2 时跳过，用别的 2x2 补齐，不挑自制模板', () => {
        const kinds = {
            music: kind({ kind: 'music', app: 'music', inGallery: false }),
            hotNews: kind({ kind: 'hotNews', app: 'hot_news', sizes: [{ w: 4, h: 2 }] }),
            chatPreview: kind({ kind: 'chatPreview', app: 'chat' }),
            'custom:x': kind({ kind: 'custom:x', app: 'custom' }),
            other: kind({ kind: 'other', app: 'bank' }),
        };
        const apps = galleryApps(kinds, 'portrait', NAMES);
        expect(recommendedGalleryPages(apps).map(p => p.def.kind)).toEqual(['chatPreview', 'other']);
    });
});

describe('搜索', () => {
    const apps = galleryApps(BUILTIN_WIDGET_KINDS, 'portrait', NAMES);
    it('按组件名、App 名、说明匹配，返回整行 App', () => {
        expect(searchGalleryApps(apps, '最近消息').map(a => a.app)).toEqual(['chat']);
        expect(searchGalleryApps(apps, 'message').map(a => a.app)).toEqual(['chat']);
        expect(searchGalleryApps(apps, '日预算').map(a => a.app)).toEqual(['bank']);
        expect(searchGalleryApps(apps, 'ＭＥＳＳＡＧＥ').map(a => a.app)).toEqual(['chat']);
        expect(searchGalleryApps(apps, 'message 最近').map(a => a.app)).toEqual(['chat']);
    });
    it('空关键词返回全部，没命中返回空', () => {
        expect(searchGalleryApps(apps, '  ')).toHaveLength(apps.length);
        expect(searchGalleryApps(apps, '不存在的东西')).toEqual([]);
    });
});

describe('预览尺寸', () => {
    it('由网格量出一格大小；量不出时返回 null', () => {
        expect(launcherCellMetrics({ width: 340, height: 606 }, { cols: 4, rows: 6 }, 12, 6)).toEqual({ cellW: 76, cellH: 96, colGap: 12, rowGap: 6 });
        expect(launcherCellMetrics({ width: 0, height: 0 }, { cols: 4, rows: 6 }, 12, 6)).toBeNull();
    });
    it('放不下等比缩小，放得下不放大', () => {
        const box = { width: 164, height: 164 };
        expect(fitScale(box, 82, 400)).toBeCloseTo(0.5);
        expect(fitScale(box, 1000, 1000)).toBe(1);
        expect(fitScale(box, 0, 100)).toBe(1);
    });
});

describe('组件卡面和图标对齐', () => {
    const phone = { cellW: 76, cellH: 96, colGap: 12, rowGap: 6 };
    const tablet = { cellW: 120, cellH: 148, colGap: 16, rowGap: 8 };
    const pitch = (m: typeof phone) => ({ x: m.cellW + m.colGap, y: m.cellH + m.rowGap });

    it('手机：上沿和首行图标齐平，下沿和末行图标的底边齐平，不压到名字', () => {
        for (const h of [2, 4, 6]) expect(widgetFaceBox({ w: 4, h }, phone).height).toBe((h - 1) * pitch(phone).y + 56);
        expect(widgetFaceBox({ w: 1, h: 1 }, phone)).toEqual({ width: 56, height: 56 });
    });
    it('一行高的 2×1、4×1 在手机上画到图标名字的下沿，下面要写名字的仍和图标一样高；平板上画满图标带', () => {
        for (const w of [2, 4]) expect(widgetFaceBox({ w, h: 1 }, phone).height).toBe(74);
        expect(widgetFaceBox({ w: 2, h: 1 }, phone, true).height).toBe(56);
        expect(widgetFaceBox({ w: 2, h: 1 }, { ...phone, cellH: 70 }).height).toBe(70);
        for (const w of [2, 4]) expect(widgetFaceBox({ w, h: 1 }, tablet).height).toBe(widgetFaceBox({ w, h: 1 }, tablet, true).height);
    });
    it('2×2 是正方形，左右比图标多出来的宽度各种宽度都一样', () => {
        for (const m of [phone, tablet]) {
            const small = widgetFaceBox({ w: 2, h: 2 }, m);
            expect(small.width).toBe(small.height);
            expect(widgetFaceBox({ w: 4, h: 2 }, m)).toEqual({ width: small.width + 2 * pitch(m).x, height: small.height });
        }
    });
    it('平板：一行的卡面放得下居中的图标和它的名字', () => {
        // 图标 56 居中，下面是间距 6 和一行 15 的字
        expect(widgetFaceBox({ w: 2, h: 1 }, tablet).height).toBeGreaterThanOrEqual(56 + 2 * (6 + 15));
    });
    it('列比行宽时不窄于图标，行比列高很多时不超出占格', () => {
        expect(widgetFaceBox({ w: 2, h: 2 }, { ...phone, cellH: 76 }).width).toBe(pitch(phone).x + 56);
        expect(widgetFaceBox({ w: 2, h: 2 }, { ...tablet, cellH: 240 }).width).toBe(2 * tablet.cellW + tablet.colGap);
    });
    it('特殊皮肤的组件页没有图标，卡面铺满占格，只有写名字的组件让出那一行', () => {
        expect(widgetFaceBox({ w: 2, h: 2 }, { ...phone, fill: true })).toEqual({ width: 164, height: 198 });
        expect(widgetFaceBox({ w: 2, h: 2 }, { ...phone, fill: true }, true)).toEqual({ width: 164, height: 158 });
    });
});

describe('预览底下的壁纸', () => {
    it('图片地址包 url()，渐变原样用，空值不铺', () => {
        expect(wallpaperBackgroundImage('data:image/png;base64,AA')).toBe('url(data:image/png;base64,AA)');
        expect(wallpaperBackgroundImage('/wallpapers/a.jpg')).toBe('url(/wallpapers/a.jpg)');
        expect(wallpaperBackgroundImage('linear-gradient(#fff, #000)')).toBe('linear-gradient(#fff, #000)');
        expect(wallpaperBackgroundImage('')).toBeUndefined();
    });
});


// —— 面板本身：导航、搜索、添加。组件、两个管理面板换成桩，只看组件库自己的流程 ——
vi.mock('../context/OSContext', () => ({
    isPaperWallpaper: () => false,
    useOS: () => ({ theme: { wallpaper: 'linear-gradient(#fff,#000)', darkMode: true }, customIcons: {} }),
}));
vi.mock('../components/launcher/widgetRegistry', () => ({
    launcherWidgetComponent: () => () => React.createElement('div', null, '预览'),
}));
vi.mock('../components/launcher/CustomWidgetManager', () => ({ CustomWidgetManager: () => React.createElement('div', null, '模板管理桩') }));
vi.mock('../components/launcher/WidgetCustomCss', () => ({ LauncherWidgetCssEditor: () => React.createElement('div', null, '样式编辑桩') }));

describe('组件库面板', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    let container: HTMLDivElement | null = null;
    afterEach(() => { container?.remove(); container = null; });

    const mount = async (onAdd: (kind: string, size: { w: number; h: number }) => void, onClose: () => void) => {
        const { WidgetGallery } = await import('../components/launcher/WidgetGallery');
        container = document.createElement('div');
        document.body.appendChild(container);
        const root = createRoot(container);
        await act(async () => {
            root.render(React.createElement(WidgetGallery, { open: true, kinds: BUILTIN_WIDGET_KINDS, orientation: 'portrait', onAdd, onClose }));
        });
        return container;
    };
    const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find(b => b.textContent?.includes(text) || b.getAttribute('aria-label') === text)!;

    it('点 App 行进详情页，「添加组件」按第一页的种类和尺寸加，再关面板', async () => {
        const onAdd = vi.fn();
        const onClose = vi.fn();
        const el = await mount(onAdd, onClose);
        expect(el.textContent).toContain('系统');
        await act(async () => { button(el, '存钱罐').click(); });
        expect(el.querySelector('h3')?.textContent).toBe('本月收支');
        await act(async () => { button(el, '添加组件').click(); });
        expect(onAdd).toHaveBeenCalledWith('bankMonth', { w: 2, h: 2 });
        expect(onClose).toHaveBeenCalled();
    });

    it('点推荐的预览，详情页停在那个组件；返回回到主页', async () => {
        const el = await mount(vi.fn(), vi.fn());
        await act(async () => { button(el, '存钱罐：今日预算').click(); });
        expect(el.querySelector('h3')?.textContent).toBe('今日预算');
        await act(async () => { button(el, '返回').click(); });
        expect(el.querySelector('h3')).toBeNull();
    });

    it('搜索只留命中的 App 行，管理入口进对应子页', async () => {
        const el = await mount(vi.fn(), vi.fn());
        const input = el.querySelector('input')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '日预算');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        expect(el.textContent).toContain('存钱罐');
        expect(el.textContent).not.toContain('Message');
        expect(el.textContent).not.toContain('管理自制模板');
        expect(el.textContent).not.toContain('搜索组件');
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        await act(async () => { button(el, '组件样式').click(); });
        expect(el.textContent).toContain('样式编辑桩');
    });
});
