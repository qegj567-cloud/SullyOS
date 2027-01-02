import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    DOCK_CAPACITY,
    LAUNCHER_GRID,
    LAUNCHER_WIDGET as W,
    addLayoutItem,
    addWidgetPatch,
    availableLauncherWidgets,
    carryCustomAppEntries,
    compactLayoutPages,
    deriveLegacyPortraitLayout,
    dragPreview,
    emptyLauncherEditTally,
    finalizeLayoutForSave,
    flowLayout,
    gridCellFromPoint,
    isLauncherWidgetId,
    itemSize,
    launcherEditAnalytics,
    launcherWidgetAddAnalytics,
    layoutAppOrder,
    layoutPageCount,
    mergeLayoutForSave,
    moveAppFromDock,
    moveAppToDock,
    moveLayoutItem,
    normalizeAppOrder,
    normalizeLauncherLayout,
    pageIndexAfterCompact,
    removeCustomWidgetPatch,
    removeLayoutItem,
    removeWidgetPatch,
    removeCustomAppWidgetsPatch,
    sanitizeHomeWidgetPage,
    withoutCustomAppWidgets,
    resetLayoutsForLegacyOrder,
    resizeLayoutItem,
    resolveDockApps,
    resolveLauncherLayout,
    setWidgetConfigPatch,
    withoutCustomAppEntries,
    type LauncherLayout,
    type LauncherLayoutThemeFields,
    type LauncherOrientation,
} from './launcherLayout';
import { BUILTIN_WIDGET_KINDS, launcherWidgetKinds } from './launcherWidgetKinds';
import type { OSTheme } from '../types';
import { customAppWidgetKinds } from './customApps/widgets';

/** 不重叠、不越界、id 不重复、组件条目都带 w / h、页号从 0 起连续（没有空页）。 */
function expectValid(layout: LauncherLayout, orientation: LauncherOrientation, { allowEmptyPages = false } = {}) {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const cells = new Set<string>();
    const ids = new Set<string>();
    for (const item of layout.items) {
        expect(ids.has(item.id), `重复 id ${item.id}`).toBe(false);
        ids.add(item.id);
        if (isLauncherWidgetId(item.id)) expect(item.w !== undefined && item.h !== undefined, `${item.id} 没带尺寸`).toBe(true);
        else expect(item.w === undefined && item.h === undefined, `${item.id} 是 App 却带了尺寸`).toBe(true);
        const { w, h } = itemSize(item);
        expect(item.col >= 0 && item.row >= 0 && item.page >= 0, `${item.id} 坐标为负`).toBe(true);
        expect(item.col + w <= cols && item.row + h <= rows, `${item.id} 越界`).toBe(true);
        for (let r = item.row; r < item.row + h; r++) for (let c = item.col; c < item.col + w; c++) {
            const key = `${item.page}:${c}:${r}`;
            expect(cells.has(key), `${item.id} 在 ${key} 重叠`).toBe(false);
            cells.add(key);
        }
    }
    if (!allowEmptyPages) {
        const pages = [...new Set(layout.items.map(item => item.page))].sort((a, b) => a - b);
        expect(pages).toEqual(pages.map((_, i) => i));
    }
}

const at = (layout: LauncherLayout, id: string) => {
    const item = layout.items.find(entry => entry.id === id);
    return item ? { page: item.page, col: item.col, row: item.row } : undefined;
};

const apps = (n: number) => Array.from({ length: n }, (_, i) => `app${i}`);
const DEFAULT_WIDGETS = availableLauncherWidgets({});
/** 从方图迁出来的照片实例：只在迁移落盘时传给 deriveLegacyPortraitLayout，占风车的 image 格。 */
const SQ = 'widget:photo#sq001';
const WITH_SQ = [...DEFAULT_WIDGETS, SQ];
const KINDS = launcherWidgetKinds({});
/** 条目的坐标和尺寸，App 不带尺寸。 */
const box = (layout: LauncherLayout, id: string) => {
    const item = layout.items.find(entry => entry.id === id);
    return item && { page: item.page, col: item.col, row: item.row, w: item.w, h: item.h };
};

describe('从旧数据推竖屏布局', () => {
    it('25 个 App、默认风车、音乐可见、方图格放迁出来的照片、没有装饰图', () => {
        const layout = deriveLegacyPortraitLayout(apps(25), undefined, WITH_SQ, SQ);
        expectValid(layout, 'portrait');
        // 第 0 页
        expect(at(layout, W.clock)).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(layout, W.character)).toEqual({ page: 0, col: 0, row: 2 });
        expect(at(layout, 'app0')).toEqual({ page: 0, col: 0, row: 3 });
        expect(at(layout, 'app7')).toEqual({ page: 0, col: 3, row: 4 });
        // 第 1 页：日程 + music / appsA / appsB / image
        expect(at(layout, W.schedule)).toEqual({ page: 1, col: 0, row: 0 });
        expect(at(layout, W.music)).toEqual({ page: 1, col: 0, row: 2 });
        expect(at(layout, 'app8')).toEqual({ page: 1, col: 2, row: 2 });
        expect(at(layout, 'app9')).toEqual({ page: 1, col: 3, row: 2 });
        expect(at(layout, 'app10')).toEqual({ page: 1, col: 2, row: 3 });
        expect(at(layout, 'app11')).toEqual({ page: 1, col: 3, row: 3 });
        expect(at(layout, 'app12')).toEqual({ page: 1, col: 0, row: 4 });
        expect(at(layout, 'app13')).toEqual({ page: 1, col: 1, row: 4 });
        expect(at(layout, 'app14')).toEqual({ page: 1, col: 0, row: 5 });
        expect(at(layout, 'app15')).toEqual({ page: 1, col: 1, row: 5 });
        expect(at(layout, SQ)).toEqual({ page: 1, col: 2, row: 4 });
        expect(box(layout, SQ)).toMatchObject({ w: 2, h: 2 });
        // 第 2 页：没有装饰图，第 3 组从第 0 行起
        expect(at(layout, 'app16')).toEqual({ page: 2, col: 0, row: 0 });
        expect(at(layout, 'app23')).toEqual({ page: 2, col: 3, row: 1 });
        // 第 3 页：第 4 组；日历单独最后一页
        expect(at(layout, 'app24')).toEqual({ page: 3, col: 0, row: 0 });
        expect(at(layout, W.calendar)).toEqual({ page: 4, col: 0, row: 0 });
        expect(layout.items).toHaveLength(25 + 6);
    });

    it('不传迁出来的照片时，方图格不占位、后面的往前补', () => {
        const layout = deriveLegacyPortraitLayout(apps(16), ['image', 'music', 'appsA', 'appsB'], DEFAULT_WIDGETS);
        expectValid(layout, 'portrait');
        expect(at(layout, W.music)).toEqual({ page: 1, col: 0, row: 2 });
        expect(at(layout, 'app8')).toEqual({ page: 1, col: 2, row: 2 });
        expect(at(layout, 'app12')).toEqual({ page: 1, col: 0, row: 4 });
        expect(layout.items.some(item => item.id === 'widget:image')).toBe(false);
    });

    it('关掉音乐后四宫格往前补', () => {
        const widgets = [...availableLauncherWidgets({ launcherMusicVisible: false }), SQ];
        const layout = deriveLegacyPortraitLayout(apps(16), undefined, widgets, SQ);
        expectValid(layout, 'portrait');
        expect(at(layout, W.music)).toBeUndefined();
        expect(at(layout, 'app8')).toEqual({ page: 1, col: 0, row: 2 }); // appsA 到第一个大格
        expect(at(layout, 'app12')).toEqual({ page: 1, col: 2, row: 2 }); // appsB 到第二个
        expect(at(layout, SQ)).toEqual({ page: 1, col: 0, row: 4 });
    });

    it('自定义风车顺序，旧值里的重复和非法值丢掉、缺的补在后面', () => {
        const layout = deriveLegacyPortraitLayout(apps(16), ['image', 'image', 'bogus', 'appsB'], WITH_SQ, SQ);
        expectValid(layout, 'portrait');
        expect(at(layout, SQ)).toEqual({ page: 1, col: 0, row: 2 });
        expect(at(layout, 'app12')).toEqual({ page: 1, col: 2, row: 2 });
        expect(at(layout, W.music)).toEqual({ page: 1, col: 0, row: 4 });
        expect(at(layout, 'app8')).toEqual({ page: 1, col: 2, row: 4 });
    });

    it.each<[Record<string, string>, number]>([
        [{}, 0],
        [{ tl: 'a' }, 2],
        [{ tr: 'a' }, 2],
        [{ tl: 'a', tr: 'b' }, 2],
        [{ wide: 'a' }, 2],
        [{ tl: 'a', wide: 'b' }, 4],
        [{ tl: 'a', tr: 'b', wide: 'c' }, 4],
    ])('装饰图 %o 时第 3 组 App 从第 %i 行起', (slots, startRow) => {
        const widgets = availableLauncherWidgets({ launcherWidgets: slots });
        const layout = deriveLegacyPortraitLayout(apps(24), undefined, widgets);
        expectValid(layout, 'portrait');
        expect(at(layout, 'app16')).toEqual({ page: 2, col: 0, row: startRow });
        expect(at(layout, 'app23')).toEqual({ page: 2, col: 3, row: startRow + 1 });
        if (slots.tl) expect(at(layout, W.imageTL)).toEqual({ page: 2, col: 0, row: 0 });
        if (slots.tr) expect(at(layout, W.imageTR)).toEqual({ page: 2, col: 2, row: 0 });
        if (slots.wide) expect(at(layout, W.imageWide)).toEqual({ page: 2, col: 0, row: slots.tl || slots.tr ? 2 : 0 });
    });

    it('App 少到第 2 页什么都没有时，这页去掉、日历前移', () => {
        const layout = deriveLegacyPortraitLayout(apps(10), undefined, DEFAULT_WIDGETS);
        expectValid(layout, 'portrait');
        expect(at(layout, W.calendar)).toEqual({ page: 2, col: 0, row: 0 });
        // 第 2 组只有 2 个，appsB 的大格空着
        expect(at(layout, 'app9')).toEqual({ page: 1, col: 3, row: 2 });
    });

    it('只有右上图时左上位置留空', () => {
        const layout = deriveLegacyPortraitLayout(apps(17), undefined, availableLauncherWidgets({ launcherWidgets: { tr: 'x' } }));
        expect(at(layout, W.imageTL)).toBeUndefined();
        expect(at(layout, W.imageTR)).toEqual({ page: 2, col: 2, row: 0 });
        expect(at(layout, 'app16')).toEqual({ page: 2, col: 0, row: 2 });
    });
});

describe('组件可用性', () => {
    it('恒可用的四个，加上按开关和槽位决定的几个', () => {
        expect(availableLauncherWidgets({ launcherMusicVisible: false })).toEqual([W.clock, W.character, W.schedule, W.calendar]);
        // dsq 是方图的旧槽位，方图已并入照片组件，有图也不再出默认实例
        expect(availableLauncherWidgets({ launcherWidgets: { tl: 'a', tr: '', wide: 'c', dsq: 'd' } })).toEqual([W.clock, W.character, W.schedule, W.music, W.imageTL, W.imageWide, W.calendar]);
    });
});

describe('流式排布', () => {
    it('横屏 8×4 下按行优先第一个放得下的位置摆', () => {
        const layout = flowLayout([W.clock, W.character, 'a', 'b', 'c', 'd', 'e', W.music, W.calendar].map(id => ({ id })), 'landscape', KINDS);
        expectValid(layout, 'landscape');
        expect(at(layout, W.clock)).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(layout, W.character)).toEqual({ page: 0, col: 4, row: 0 });
        expect(at(layout, 'a')).toEqual({ page: 0, col: 4, row: 1 });
        expect(at(layout, 'd')).toEqual({ page: 0, col: 7, row: 1 });
        expect(at(layout, 'e')).toEqual({ page: 0, col: 0, row: 2 });
        expect(at(layout, W.music)).toEqual({ page: 0, col: 1, row: 2 });
        // 日历横屏 4×4，第 0 页放不下，开新页
        expect(itemSize(layout.items.find(item => item.id === W.calendar)!)).toEqual({ w: 4, h: 4 });
        expect(at(layout, W.calendar)).toEqual({ page: 1, col: 0, row: 0 });
    });

    it('两张日历大小的组件并排占满横屏一页', () => {
        const layout = flowLayout([W.calendar, W.clock, W.schedule].map(id => ({ id })), 'landscape', KINDS);
        expect(at(layout, W.clock)).toEqual({ page: 0, col: 4, row: 0 });
        expect(at(layout, W.schedule)).toEqual({ page: 0, col: 4, row: 2 });
    });
});

describe('归一化', () => {
    const ids = [W.clock, 'a', 'b', 'c'];

    it('新 App 补到第一个空位', () => {
        const layout = normalizeLauncherLayout({ items: [{ id: W.clock, page: 0, col: 0, row: 0 }, { id: 'a', page: 0, col: 1, row: 2 }] }, 'portrait', ids, KINDS);
        expectValid(layout, 'portrait');
        expect(at(layout, 'a')).toEqual({ page: 0, col: 1, row: 2 });
        expect(at(layout, 'b')).toEqual({ page: 0, col: 0, row: 2 });
        expect(at(layout, 'c')).toEqual({ page: 0, col: 2, row: 2 });
    });

    it('重叠、越界、重复 id 的按存储顺序补到空位', () => {
        const layout = normalizeLauncherLayout({
            items: [
                { id: W.clock, page: 0, col: 0, row: 0 },
                { id: 'a', page: 0, col: 1, row: 1 }, // 压在时钟上
                { id: 'b', page: 0, col: 4, row: 0 }, // 越界
                { id: 'c', page: 0, col: 3, row: 5 },
                { id: 'c', page: 0, col: 0, row: 5 }, // 重复
                { id: W.clock, page: 0, col: 0, row: 3 }, // 重复
            ],
        }, 'portrait', ids, KINDS);
        expectValid(layout, 'portrait');
        expect(at(layout, W.clock)).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(layout, 'c')).toEqual({ page: 0, col: 3, row: 5 });
        expect(at(layout, 'a')).toEqual({ page: 0, col: 0, row: 2 });
        expect(at(layout, 'b')).toEqual({ page: 0, col: 1, row: 2 });
        expect(layout.items).toHaveLength(4);
    });

    it('组件在另一方向越界（4×6 日历放进横屏）时重新找位置', () => {
        const layout = normalizeLauncherLayout({ items: [{ id: W.calendar, page: 0, col: 0, row: 0 }, { id: 'a', page: 0, col: 0, row: 0 }] }, 'landscape', [W.calendar, 'a'], KINDS);
        // 日历在横屏是 4×4，原位仍合法；a 压在日历上被挪走
        expect(at(layout, W.calendar)).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(layout, 'a')).toEqual({ page: 0, col: 4, row: 0 });
        expect(box(layout, W.calendar)).toMatchObject({ w: 4, h: 4 });
        const tall = normalizeLauncherLayout({ items: [{ id: W.calendar, page: 0, col: 4, row: 0 }] }, 'portrait', [W.calendar], KINDS);
        expect(box(tall, W.calendar)).toEqual({ page: 0, col: 0, row: 0, w: 4, h: 6 });
    });

    it.each([
        undefined, null, 42, 'x', {}, { items: 'nope' }, { items: null },
        { items: [null, 3, 'a', { id: 5 }, { id: 'a' }, { id: 'a', page: -1, col: 0, row: 0 }, { id: 'b', page: 0, col: '1', row: 0 }, { id: 'c', page: 0.5, col: 0, row: 0 }, { id: 'a', page: NaN, col: 0, row: 0 }] },
        { items: [
            { id: W.clock, page: 0, col: 0, row: 0, w: 99, h: 99 },
            { id: 'a', page: 0, col: 0, row: 3, w: 4, h: 2 },
            { id: 'b', page: 0, col: 1, row: 3, w: '2', h: null },
            { id: 'c', page: 0, col: 2, row: 3, w: -1, h: 1.5 },
            { id: 'widget:constructor', page: 0, col: 3, row: 3, w: 2, h: 2 },
        ] },
    ])('脏数据 %o 不抛异常，所有可用 id 都排出来', stored => {
        const layout = normalizeLauncherLayout(stored, 'portrait', ids, KINDS);
        expectValid(layout, 'portrait');
        expect(layout.items.map(item => item.id).sort()).toEqual([...ids].sort());
    });

    it('不可用的 id 被滤掉，空出来的页去掉', () => {
        const layout = normalizeLauncherLayout({
            items: [
                { id: 'gone', page: 0, col: 0, row: 0 },
                { id: 'a', page: 2, col: 1, row: 1 },
                { id: 'b', page: 5, col: 0, row: 0 },
            ],
        }, 'portrait', ['a', 'b'], KINDS);
        expectValid(layout, 'portrait');
        expect(at(layout, 'gone')).toBeUndefined();
        expect(at(layout, 'a')).toEqual({ page: 0, col: 1, row: 1 });
        expect(at(layout, 'b')).toEqual({ page: 1, col: 0, row: 0 });
    });
});

describe('移动', () => {
    // 第 0 页：时钟 (0,0)，8 个图标占第 2、3 行；第 1 页：音乐 (0,3)
    const base: LauncherLayout = {
        items: [
            { id: W.clock, page: 0, col: 0, row: 0, w: 4, h: 2 },
            ...apps(8).map((id, i) => ({ id, page: 0, col: i % 4, row: 2 + Math.floor(i / 4) })),
            { id: W.music, page: 1, col: 0, row: 3, w: 2, h: 2 },
            { id: 'x', page: 1, col: 3, row: 0 },
        ],
    };

    it('规则 1：越界或页号超过「最大页号 + 1」返回 null', () => {
        expect(moveLayoutItem(base, W.clock, { page: 0, col: 1, row: 0 }, 'portrait')).toBeNull();
        expect(moveLayoutItem(base, 'app0', { page: 0, col: 0, row: 6 }, 'portrait')).toBeNull();
        expect(moveLayoutItem(base, 'app0', { page: -1, col: 0, row: 0 }, 'portrait')).toBeNull();
        expect(moveLayoutItem(base, 'app0', { page: 3, col: 0, row: 0 }, 'portrait')).toBeNull();
        expect(moveLayoutItem(base, 'nobody', { page: 0, col: 0, row: 5 }, 'portrait')).toBeNull();
    });

    it('规则 2：目标空着就直接移过去，拖到末尾新的一页也行，页号不压缩', () => {
        const moved = moveLayoutItem(base, 'app0', { page: 0, col: 2, row: 5 }, 'portrait')!;
        expect(at(moved, 'app0')).toEqual({ page: 0, col: 2, row: 5 });
        expectValid(moved, 'portrait');
        const newPage = moveLayoutItem(base, 'x', { page: 2, col: 0, row: 0 }, 'portrait')!;
        expect(at(newPage, 'x')).toEqual({ page: 2, col: 0, row: 0 });
        expectValid(newPage, 'portrait');
        // 与自己原位相交但没有别的条目，也是直接移
        const shifted = moveLayoutItem(base, W.music, { page: 1, col: 1, row: 4 }, 'portrait')!;
        expect(at(shifted, W.music)).toEqual({ page: 1, col: 1, row: 4 });
        // 页里最后一个条目拖走后，空页留着，退出整理时再去
        const emptied = moveLayoutItem({ items: [{ id: 'a', page: 0, col: 0, row: 0 }, { id: 'b', page: 1, col: 0, row: 0 }] }, 'a', { page: 1, col: 1, row: 0 }, 'portrait')!;
        expect(emptied.items.map(item => item.page)).toEqual([1, 1]);
        expect(compactLayoutPages(emptied).items.map(item => item.page)).toEqual([0, 0]);
    });

    it('规则 3：图标换图标', () => {
        const moved = moveLayoutItem(base, 'app0', { page: 0, col: 3, row: 3 }, 'portrait')!;
        expect(at(moved, 'app0')).toEqual({ page: 0, col: 3, row: 3 });
        expect(at(moved, 'app7')).toEqual({ page: 0, col: 0, row: 2 });
        expectValid(moved, 'portrait');
    });

    it('规则 3：4×2 时钟和 8 个图标互换，图标保持相对位置', () => {
        const moved = moveLayoutItem(base, W.clock, { page: 0, col: 0, row: 2 }, 'portrait')!;
        expectValid(moved, 'portrait');
        expect(at(moved, W.clock)).toEqual({ page: 0, col: 0, row: 2 });
        expect(at(moved, 'app0')).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(moved, 'app7')).toEqual({ page: 0, col: 3, row: 1 });
        expect(box(moved, W.clock)).toMatchObject({ w: 4, h: 2 });
        expect(box(moved, 'app0')).toMatchObject({ w: undefined, h: undefined });
    });

    it('规则 3：互换时双方都带着自己的尺寸走', () => {
        // 换成 2×2 的时钟（非默认尺寸）和一个 2×2 的音乐并排，互换后尺寸不丢
        const layout: LauncherLayout = { items: [
            { id: W.clock, page: 0, col: 0, row: 0, w: 2, h: 2 },
            { id: W.music, page: 0, col: 2, row: 0, w: 2, h: 2 },
        ] };
        const moved = moveLayoutItem(layout, W.clock, { page: 0, col: 2, row: 0 }, 'portrait')!;
        expect(box(moved, W.clock)).toEqual({ page: 0, col: 2, row: 0, w: 2, h: 2 });
        expect(box(moved, W.music)).toEqual({ page: 0, col: 0, row: 0, w: 2, h: 2 });
        // 直接移动也保留尺寸
        expect(box(moveLayoutItem(layout, W.clock, { page: 0, col: 0, row: 2 }, 'portrait')!, W.clock)).toEqual({ page: 0, col: 0, row: 2, w: 2, h: 2 });
    });

    it('规则 3：跨页互换', () => {
        const moved = moveLayoutItem(base, 'x', { page: 0, col: 1, row: 2 }, 'portrait')!;
        expectValid(moved, 'portrait');
        expect(at(moved, 'x')).toEqual({ page: 0, col: 1, row: 2 });
        expect(at(moved, 'app1')).toEqual({ page: 1, col: 3, row: 0 });
    });

    it('规则 4：只压住 2×2 组件的一部分返回 null', () => {
        const layout: LauncherLayout = { items: [{ id: W.clock, page: 0, col: 0, row: 0, w: 4, h: 2 }, { id: W.music, page: 0, col: 0, row: 3, w: 2, h: 2 }] };
        expect(moveLayoutItem(layout, W.clock, { page: 0, col: 0, row: 2 }, 'portrait')).toBeNull();
    });

    it('规则 4：目标与原位相交且压到别的条目返回 null', () => {
        expect(moveLayoutItem(base, W.clock, { page: 0, col: 0, row: 1 }, 'portrait')).toBeNull();
    });
});

describe('保存与反推', () => {
    it('保存时把存储里当前不可用的条目原样带上', () => {
        const stored = { items: [{ id: 'dev', page: 1, col: 2, row: 3 }, { id: 'a', page: 0, col: 0, row: 0 }, { id: 'junk', page: -1, col: 0, row: 0 }] };
        const edited: LauncherLayout = { items: [{ id: 'a', page: 0, col: 1, row: 0 }] };
        expect(mergeLayoutForSave(edited, stored, ['a'], 'portrait', KINDS)).toEqual({
            items: [{ id: 'dev', page: 1, col: 2, row: 3 }, { id: 'a', page: 0, col: 1, row: 0 }],
        });
        expect(mergeLayoutForSave(edited, undefined, ['a'], 'portrait', KINDS)).toEqual(edited);
    });

    it('按阅读顺序反推旧的图标顺序，不含组件', () => {
        const layout: LauncherLayout = {
            items: [
                { id: 'c', page: 1, col: 0, row: 0 },
                { id: W.clock, page: 0, col: 0, row: 0 },
                { id: 'b', page: 0, col: 0, row: 3 },
                { id: 'a', page: 0, col: 2, row: 2 },
            ],
        };
        expect(layoutAppOrder(layout)).toEqual(['a', 'b', 'c']);
    });

    it('旧数据推出的布局反推回来就是原来的图标顺序', () => {
        const order = apps(25);
        expect(layoutAppOrder(deriveLegacyPortraitLayout(order, ['appsB', 'appsA'], DEFAULT_WIDGETS)).length).toBe(25);
        // 第 2 组在风车里按大格摆，阅读顺序不等于原顺序；第 1、3、4 组不受影响
        expect(layoutAppOrder(deriveLegacyPortraitLayout(order, undefined, DEFAULT_WIDGETS)).slice(0, 8)).toEqual(order.slice(0, 8));
    });
});

describe('自定义 App 的条目', () => {
    // 安装列表异步读出、停用或卸载后又装回：这期间保存布局，看不见的 capp: 条目必须原地留着
    it('当前看不见的 capp: 条目保存后还在原位，看得见时按 1 × 1 的图标排', () => {
        const stored = { items: [{ id: 'a', page: 0, col: 0, row: 0 }, { id: 'capp:demo.ledger', page: 1, col: 3, row: 5 }] };
        const edited = normalizeLauncherLayout(stored, 'portrait', ['a'], KINDS);
        expect(at(edited, 'capp:demo.ledger')).toBeUndefined();
        const moved = moveLayoutItem(edited, 'a', { page: 0, col: 2, row: 1 }, 'portrait')!;
        for (const saved of [
            mergeLayoutForSave(moved, stored, ['a'], 'portrait', KINDS),
            finalizeLayoutForSave(moved, stored, ['a'], 'portrait', KINDS),
        ]) {
            expect(saved.items).toContainEqual({ id: 'capp:demo.ledger', page: 1, col: 3, row: 5 });
            const back = normalizeLauncherLayout(saved, 'portrait', ['a', 'capp:demo.ledger'], KINDS);
            expect(box(back, 'capp:demo.ledger')).toEqual({ page: 1, col: 3, row: 5, w: undefined, h: undefined });
        }
    });

    it('导出用的主题去掉两个方向布局和两个顺序字段里的 capp: 条目，别的不动', () => {
        const theme: Partial<OSTheme> = {
            wallpaper: 'w',
            launcherLayouts: {
                portrait: { items: [{ id: 'capp:x', page: 0, col: 0, row: 0 }, { id: 'music', page: 0, col: 1, row: 0 }] },
                landscape: { items: [{ id: 'capp:y', page: 0, col: 0, row: 0 }] },
            },
            launcherAppOrder: ['music', 'capp:x'],
            launcherDockOrder: ['chat', 'capp:y'],
        };
        const original = structuredClone(theme);
        const out = withoutCustomAppEntries(theme);
        expect(JSON.stringify(out)).not.toContain('capp:');
        expect(out.launcherLayouts?.portrait?.items).toEqual([{ id: 'music', page: 0, col: 1, row: 0 }]);
        expect(out.launcherLayouts?.landscape?.items).toEqual([]);
        expect(out.launcherAppOrder).toEqual(['music']);
        expect(out.launcherDockOrder).toEqual(['chat']);
        expect(out.wallpaper).toBe('w');
        expect(theme).toEqual(original);
        expect(withoutCustomAppEntries({ wallpaper: 'w' })).toEqual({ wallpaper: 'w' });
    });

    it('应用预设时本机的 capp: 条目接在预设布局后面：原格空着就回原格，被占了补到空位', () => {
        const incoming = { portrait: { items: [{ id: 'music', page: 0, col: 0, row: 0 }] } };
        const local = {
            portrait: { items: [{ id: 'gallery', page: 0, col: 2, row: 0 }, { id: 'capp:x', page: 0, col: 3, row: 0 }, { id: 'capp:y', page: 0, col: 0, row: 0 }] },
            landscape: { items: [{ id: 'capp:x', page: 0, col: 7, row: 3 }] },
        };
        const merged = carryCustomAppEntries(incoming, local)!;
        expect(merged.portrait?.items).toEqual([...incoming.portrait.items, { id: 'capp:x', page: 0, col: 3, row: 0 }, { id: 'capp:y', page: 0, col: 0, row: 0 }]);
        // 预设没存横屏：横屏跟着竖屏推，不另造一份只有 capp: 的布局
        expect(merged.landscape).toBeUndefined();
        const shown = normalizeLauncherLayout(merged.portrait, 'portrait', ['music', 'capp:x', 'capp:y'], KINDS);
        expect(at(shown, 'music')).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(shown, 'capp:x')).toEqual({ page: 0, col: 3, row: 0 });
        expect(at(shown, 'capp:y')).toEqual({ page: 0, col: 1, row: 0 });
        expect(carryCustomAppEntries(incoming, undefined)).toBe(incoming);
        expect(carryCustomAppEntries(undefined, local)).toBeUndefined();
    });

    describe('App 自带的组件', () => {
        const APP_WIDGETS = customAppWidgetKinds([{ id: 'demo.ledger', source: 'reviewed', widgets: [{ id: 'today', name: '今日', sizes: ['2x2', '4x2'], html: '<p>x</p>', css: '' }] }]);
        const id = 'widget:capp:demo.ledger:today#abcde';
        const theme: LauncherLayoutThemeFields = {
            launcherWidgetInstances: { [id]: {} },
            launcherLayouts: { portrait: { items: [{ id, page: 1, col: 0, row: 2, w: 4, h: 2 }] } },
        };

        it('种类表里有才画；已装列表还没读出来时实例和坐标保存后原样留着', () => {
            expect(availableLauncherWidgets(theme)).not.toContain(id);
            expect(availableLauncherWidgets(theme, APP_WIDGETS)).toContain(id);
            expect(box(resolveLauncherLayout(theme, 'portrait', ['a'], APP_WIDGETS).layout, id)).toEqual({ page: 1, col: 0, row: 2, w: 4, h: 2 });
            const hidden = resolveLauncherLayout(theme, 'portrait', ['a']).layout;
            expect(at(hidden, id)).toBeUndefined();
            const saved = mergeLayoutForSave(hidden, theme.launcherLayouts!.portrait, ['a'], 'portrait', KINDS);
            expect(saved.items).toContainEqual({ id, page: 1, col: 0, row: 2, w: 4, h: 2 });
        });

        it('从组件库加的是 # 实例，移除时连两个方向的坐标一起删；表里没有这种组件时加不上', () => {
            const added = addWidgetPatch({}, 'capp:demo.ledger:today', () => 0, APP_WIDGETS)!;
            expect(added.id).toBe('widget:capp:demo.ledger:today#aaaaa');
            expect(added.patch.launcherWidgetInstances).toEqual({ [added.id]: {} });
            expect(addWidgetPatch({}, 'capp:demo.ledger:today')).toBeNull();
            expect(removeWidgetPatch(theme, id, APP_WIDGETS)).toEqual({ launcherWidgetInstances: {}, launcherLayouts: { portrait: { items: [] } } });
        });

        it('导出用的主题连实例带坐标去掉，组件页里的也去掉', () => {
            const out = withoutCustomAppEntries({
                ...theme,
                launcherWidgetInstances: { [id]: {}, 'widget:clock#k1': {} },
                homeWidgetPage: { launcherWidgetInstances: { [id]: {} }, launcherLayouts: { portrait: { items: [{ id, page: 0, col: 0, row: 0 }] } } },
            });
            expect(JSON.stringify(out)).not.toContain('capp:');
            expect(out.launcherWidgetInstances).toEqual({ 'widget:clock#k1': {} });
        });

        it('停用、打不开的 App 的组件照样认得、原位画，但不能从组件库再加', () => {
            const closed = customAppWidgetKinds([{ id: 'demo.ledger', source: 'file', openable: false, widgets: [{ id: 'today', name: '今日', sizes: ['2x2', '4x2'], html: '<p>x</p>', css: '' }] }]);
            expect(box(resolveLauncherLayout(theme, 'portrait', ['a'], closed).layout, id)).toEqual({ page: 1, col: 0, row: 2, w: 4, h: 2 });
            expect(addWidgetPatch({}, 'capp:demo.ledger:today', () => 0, closed)).toBeNull();
            expect(removeWidgetPatch(theme, id, closed)).not.toBeNull();
        });

        describe('卸载和更新时清掉', () => {
            const other = 'widget:capp:demo.other:today#k2';
            const second = 'widget:capp:demo.ledger:week#k3';
            const full: LauncherLayoutThemeFields & Pick<OSTheme, 'homeWidgetPage'> = {
                launcherWidgetInstances: { 'widget:clock#k1': { config: { a: '1' } }, [id]: {}, [other]: {}, [second]: {}, 'widget:custom:t#k4': {} },
                launcherLayouts: {
                    portrait: { items: [{ id: 'chat', page: 0, col: 0, row: 0 }, { id, page: 1, col: 0, row: 2, w: 4, h: 2 }, { id: 'capp:demo.ledger', page: 0, col: 1, row: 0 }, { id: other, page: 0, col: 0, row: 1 }, { id: second, page: 2, col: 0, row: 0 }] },
                    landscape: { items: [{ id, page: 0, col: 4, row: 0 }, { id: 'widget:custom:t#k4', page: 0, col: 0, row: 0 }] },
                },
                homeWidgetPage: {
                    launcherMusicVisible: false,
                    launcherWidgetInstances: { [id]: {}, 'widget:photo#p': { config: { image: 'blobref:x' } } },
                    launcherLayouts: { portrait: { items: [{ id: 'widget:photo#p', page: 0, col: 0, row: 0 }, { id, page: 0, col: 2, row: 0 }] } },
                },
            };

            it('卸载：两份布局和组件页里这个 App 的组件都删掉，别的条目原样、顺序不变', () => {
                const patch = removeCustomAppWidgetsPatch(full, 'demo.ledger')!;
                expect(patch.launcherWidgetInstances).toEqual({ 'widget:clock#k1': { config: { a: '1' } }, [other]: {}, 'widget:custom:t#k4': {} });
                expect(Object.keys(patch.launcherWidgetInstances!)).toEqual(['widget:clock#k1', other, 'widget:custom:t#k4']);
                expect(patch.launcherLayouts!.portrait!.items).toEqual([{ id: 'chat', page: 0, col: 0, row: 0 }, { id: 'capp:demo.ledger', page: 0, col: 1, row: 0 }, { id: other, page: 0, col: 0, row: 1 }]);
                expect(patch.launcherLayouts!.landscape!.items).toEqual([{ id: 'widget:custom:t#k4', page: 0, col: 0, row: 0 }]);
                expect(patch.homeWidgetPage).toEqual({
                    launcherMusicVisible: false,
                    launcherWidgetInstances: { 'widget:photo#p': { config: { image: 'blobref:x' } } },
                    launcherLayouts: { portrait: { items: [{ id: 'widget:photo#p', page: 0, col: 0, row: 0 }] } },
                });
                expect(removeCustomAppWidgetsPatch(full, 'demo.none')).toBeNull();
            });

            it('更新：只删新包不再登记的组件，还登记着的留在原位', () => {
                const patch = removeCustomAppWidgetsPatch(full, 'demo.ledger', ['today'])!;
                expect(Object.keys(patch.launcherWidgetInstances!)).toEqual(['widget:clock#k1', id, other, 'widget:custom:t#k4']);
                expect(patch.launcherLayouts!.portrait!.items.map(item => item.id)).toEqual(['chat', id, 'capp:demo.ledger', other]);
                expect(patch.homeWidgetPage).toBeUndefined();
                expect(removeCustomAppWidgetsPatch(full, 'demo.ledger', ['today', 'week'])).toBeNull();
            });

            it('只留判中的：没主人的 App 组件去掉，有主人的和别的条目原样', () => {
                const out = withoutCustomAppWidgets(full, entry => entry === other);
                expect(Object.keys(out.launcherWidgetInstances!)).toEqual(['widget:clock#k1', other, 'widget:custom:t#k4']);
                expect(JSON.stringify(out.homeWidgetPage)).not.toContain('capp:');
                expect(withoutCustomAppWidgets({ wallpaper: 'w' })).toEqual({ wallpaper: 'w' });
            });

            it('组件页的清洗认得 App 组件，要不要带出去另由 withoutCustomAppWidgets 决定', () => {
                expect(sanitizeHomeWidgetPage(full.homeWidgetPage)!.launcherWidgetInstances).toHaveProperty([id]);
            });
        });

        it('「添加桌面组件」一律报「自定义 App」，不带 App 和组件的 id、名字', () => {
            expect(launcherWidgetAddAnalytics('capp:com.private.app:secret', { w: 2, h: 2 })).toEqual({ 种类: '自定义 App', 尺寸: '2x2' });
        });
    });
});

describe('总入口', () => {
    const gridAppIds = apps(12);

    it('旧图标顺序先归一化再推竖屏，没存过不算亲手存过', () => {
        const { layout, customized } = resolveLauncherLayout({ launcherAppOrder: ['app11', 'gone', 'app11'] }, 'portrait', gridAppIds);
        expect(customized).toBe(false);
        expectValid(layout, 'portrait');
        expect(at(layout, 'app11')).toEqual({ page: 0, col: 0, row: 3 });
        expect(normalizeAppOrder(['app11', 'gone', 'app11'], gridAppIds)[1]).toBe('app0');
    });

    it('横屏没存过时跟着竖屏走，存过后独立', () => {
        const portraitStored = normalizeLauncherLayout({ items: [{ id: 'app5', page: 0, col: 0, row: 0 }] }, 'portrait', ['app5'], KINDS);
        const theme = { launcherLayouts: { portrait: portraitStored } };
        const portrait = resolveLauncherLayout(theme, 'portrait', gridAppIds);
        expect(portrait.customized).toBe(true);
        expectValid(portrait.layout, 'portrait');
        expect(at(portrait.layout, 'app5')).toEqual({ page: 0, col: 0, row: 0 });

        const followed = resolveLauncherLayout(theme, 'landscape', gridAppIds);
        expect(followed.customized).toBe(false);
        expectValid(followed.layout, 'landscape');
        const portraitIds = layoutAppOrder(portrait.layout);
        expect(layoutAppOrder(followed.layout)[0]).toBe('app5');
        expect(new Set(layoutAppOrder(followed.layout))).toEqual(new Set(portraitIds));

        const own = resolveLauncherLayout({ ...theme, launcherLayouts: { ...theme.launcherLayouts, landscape: { items: [{ id: 'app9', page: 0, col: 7, row: 3 }] } } }, 'landscape', gridAppIds);
        expect(own.customized).toBe(true);
        expectValid(own.layout, 'landscape');
        expect(at(own.layout, 'app9')).toEqual({ page: 0, col: 7, row: 3 });
        // 竖屏不受横屏存储影响
        expect(resolveLauncherLayout({ ...theme, launcherLayouts: { ...theme.launcherLayouts, landscape: { items: [] } } }, 'portrait', gridAppIds).layout).toEqual(portrait.layout);
    });

    it('两个方向都没存过时横屏 = 旧竖屏布局按阅读顺序流式排布', () => {
        const theme = { launcherMusicVisible: false };
        const portrait = resolveLauncherLayout(theme, 'portrait', gridAppIds).layout;
        const landscape = resolveLauncherLayout(theme, 'landscape', gridAppIds).layout;
        expectValid(landscape, 'landscape');
        expect(landscape).toEqual(flowLayout([...portrait.items].sort((a, b) => a.page - b.page || a.row - b.row || a.col - b.col), 'landscape', KINDS));
    });

    it('存储里的竖屏 items 不是数组时当作没存过', () => {
        const { customized, layout } = resolveLauncherLayout({ launcherLayouts: { portrait: { items: 'bad' } as never } }, 'portrait', gridAppIds);
        expect(customized).toBe(false);
        expect(layout).toEqual(resolveLauncherLayout({}, 'portrait', gridAppIds).layout);
    });

    it('随机输入下结果都合法', () => {
        let seed = 7;
        const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
        const instances = ['widget:clock#a1', 'widget:photo#b2', 'widget:chatShortcut#c3', 'widget:custom:t1#d4', 'widget:nope#e5'];
        const pool = [...Object.values(W), ...instances, ...apps(30)];
        const dirtySizes: unknown[] = [undefined, 0, -1, 1.5, 1, 2, 4, 6, 9, '2', NaN, null];
        for (let round = 0; round < 200; round++) {
            const items = Array.from({ length: rand(40) }, () => ({
                id: pool[rand(pool.length)], page: rand(4) - 1, col: rand(9) - 1, row: rand(7) - 1,
                w: dirtySizes[rand(dirtySizes.length)], h: dirtySizes[rand(dirtySizes.length)],
            }));
            const orientation: LauncherOrientation = rand(2) ? 'portrait' : 'landscape';
            const widgets: Record<string, string> = rand(2) ? { tl: 'a', wide: 'b' } : {};
            const theme = {
                launcherLayouts: { [orientation]: { items } } as LauncherLayoutThemeFields['launcherLayouts'],
                launcherMusicVisible: !!rand(2), launcherWidgets: widgets,
                launcherWidgetInstances: Object.fromEntries(instances.filter(() => rand(2)).map(id => [id, {}])),
                launcherRemovedWidgets: rand(2) ? [W.clock, W.calendar] : undefined,
                launcherCustomWidgets: rand(2) ? [{ id: 't1', name: '自制', sizes: ['2x6', '9x9', '1x1'], html: '', css: '' }] : undefined,
            };
            const gridAppIds = apps(rand(30));
            const { layout } = resolveLauncherLayout(theme, orientation, gridAppIds);
            expectValid(layout, orientation);
            // 存回去再读一遍仍然合法
            const saved = finalizeLayoutForSave(layout, items, [...availableLauncherWidgets(theme), ...gridAppIds], orientation, launcherWidgetKinds(theme));
            expectValid(resolveLauncherLayout({ ...theme, launcherLayouts: { [orientation]: saved } }, orientation, gridAppIds).layout, orientation);
            const legacy = resolveLauncherLayout({ ...theme, launcherLayouts: undefined }, orientation, apps(rand(30)));
            expectValid(legacy.layout, orientation);
        }
    });
});

describe('gridCellFromPoint', () => {
    // 4 列 × 6 行，每格 80 × 100，列间距 12、行间距 6，网格左上角在 (20, 50)
    const grid = { left: 20, top: 50, width: 4 * 80 + 3 * 12, height: 6 * 100 + 5 * 6, cols: 4, rows: 6, colGap: 12, rowGap: 6 };
    const one = { w: 1, h: 1 };

    it('左上角落在格子起点上就是那一格', () => {
        expect(gridCellFromPoint({ x: 20, y: 50 }, grid, one)).toEqual({ col: 0, row: 0 });
        expect(gridCellFromPoint({ x: 20 + 2 * 92, y: 50 + 3 * 106 }, grid, one)).toEqual({ col: 2, row: 3 });
    });

    it('取最近的格子：过半格进到下一格，不到半格留在原格', () => {
        expect(gridCellFromPoint({ x: 20 + 92 * 0.49, y: 50 + 106 * 0.51 }, grid, one)).toEqual({ col: 0, row: 1 });
    });

    it('夹在网格内，大块条目也放得下', () => {
        expect(gridCellFromPoint({ x: -500, y: -500 }, grid, one)).toEqual({ col: 0, row: 0 });
        expect(gridCellFromPoint({ x: 2000, y: 2000 }, grid, one)).toEqual({ col: 3, row: 5 });
        expect(gridCellFromPoint({ x: 2000, y: 2000 }, grid, { w: 4, h: 2 })).toEqual({ col: 0, row: 4 });
        expect(gridCellFromPoint({ x: 20 + 3 * 92, y: 50 }, grid, { w: 2, h: 2 })).toEqual({ col: 2, row: 0 });
    });
});

describe('resetLayoutsForLegacyOrder', () => {
    it('只带旧图标顺序（恢复旧备份）时清掉坐标布局', () => {
        const next = resetLayoutsForLegacyOrder<LauncherLayoutThemeFields>({ launcherAppOrder: ['a'] });
        expect('launcherLayouts' in next).toBe(true);
        expect(next.launcherLayouts).toBeUndefined();
        expect(next.launcherAppOrder).toEqual(['a']);
    });

    it('同时带两个键（桌面自己保存、新备份）时原样保留', () => {
        const layouts = { portrait: { items: [{ id: 'a', page: 0, col: 0, row: 0 }] } };
        const updates = { launcherAppOrder: ['a'], launcherLayouts: layouts };
        expect(resetLayoutsForLegacyOrder(updates)).toBe(updates);
    });

    it('不带旧图标顺序时不动', () => {
        const updates = { launcherDockOrder: ['chat'] };
        expect(resetLayoutsForLegacyOrder(updates)).toBe(updates);
    });
});

describe('finalizeLayoutForSave', () => {
    it('看不见的条目跟看得见的邻居走同一张页号映射', () => {
        // 存储：页 1 有 app1，页 2 有 app2 和看不见的 hidden；整理时把 app1 拖到页 0，页 1 被拖空
        const stored = { items: [
            { id: 'app0', page: 0, col: 0, row: 0 },
            { id: 'app1', page: 1, col: 0, row: 0 },
            { id: 'app2', page: 2, col: 0, row: 0 },
            { id: 'hidden', page: 2, col: 1, row: 0 },
        ] };
        const edited = { items: [
            { id: 'app0', page: 0, col: 0, row: 0 },
            { id: 'app1', page: 0, col: 1, row: 0 },
            { id: 'app2', page: 2, col: 0, row: 0 },
        ] };
        const saved = finalizeLayoutForSave(edited, stored, ['app0', 'app1', 'app2'], 'portrait', KINDS);
        const pageOf = (id: string) => saved.items.find(item => item.id === id)!.page;
        expect(pageOf('app2')).toBe(1);
        expect(pageOf('hidden')).toBe(1);
        expect(pageOf('app1')).toBe(0);
    });

    it('只含看不见条目的页留在存储里', () => {
        const stored = { items: [{ id: 'hidden', page: 3, col: 0, row: 0 }] };
        const saved = finalizeLayoutForSave({ items: [{ id: 'a', page: 0, col: 0, row: 0 }] }, stored, ['a'], 'portrait', KINDS);
        expect(saved.items).toEqual([{ id: 'hidden', page: 1, col: 0, row: 0 }, { id: 'a', page: 0, col: 0, row: 0 }]);
    });
});

describe('pageIndexAfterCompact', () => {
    const layout = { items: [
        { id: 'a', page: 0, col: 0, row: 0 },
        { id: 'b', page: 2, col: 0, row: 0 },
        { id: 'c', page: 3, col: 0, row: 0 },
    ] };

    it('按当前页之前有几个非空页前移', () => {
        expect(pageIndexAfterCompact(layout, 0)).toBe(0);
        expect(pageIndexAfterCompact(layout, 2)).toBe(1);
        expect(pageIndexAfterCompact(layout, 3)).toBe(2);
    });

    it('当前页为空时夹在范围内（末尾空页落到最后一页）', () => {
        expect(pageIndexAfterCompact(layout, 1)).toBe(1);
        expect(pageIndexAfterCompact(layout, 4)).toBe(2);
        expect(pageIndexAfterCompact({ items: [] }, 2)).toBe(0);
    });
});

describe('launcherEditAnalytics（完成桌面整理的使用统计）', () => {
    const tally = (patch: Partial<ReturnType<typeof emptyLauncherEditTally>>) => ({ ...emptyLauncherEditTally(), ...patch });

    it('什么都没动：没挪，方向报当前方向', () => {
        expect(launcherEditAnalytics(emptyLauncherEditTally(), 'landscape')).toEqual({
            结果: '没挪', 内容: '无', 底栏: '没动', 方向: '横屏', 弹回: '无',
            加组件: '没加', 移除组件: '没移除', 换尺寸: '没换', 改设置: '没改', 显示大小: '没改',
        });
    });

    it('换过「显示大小」时报最后换成的那种', () => {
        expect(launcherEditAnalytics(tally({ face: 'fill' }), 'portrait').显示大小).toBe('铺满格子');
        expect(launcherEditAnalytics(tally({ face: 'align' }), 'portrait').显示大小).toBe('对齐图标');
    });

    it('挪过图标和组件、动过底栏：内容合并成一格，方向按放下时的方向', () => {
        expect(launcherEditAnalytics(tally({ movedApp: true, movedWidget: true, movedDock: true, movedPortrait: true }), 'landscape')).toMatchObject({
            结果: '挪过', 内容: '图标和组件', 底栏: '动过', 方向: '竖屏', 弹回: '无',
        });
        expect(launcherEditAnalytics(tally({ movedWidget: true, movedPortrait: true, movedLandscape: true }), 'portrait').方向).toBe('两个方向');
    });

    it('只动底栏也算挪过，内容为无', () => {
        expect(launcherEditAnalytics(tally({ movedDock: true }), 'portrait')).toMatchObject({ 结果: '挪过', 内容: '无', 底栏: '动过' });
    });

    it('App 进出过底栏：报进出过，盖过底栏里的排序', () => {
        expect(launcherEditAnalytics(tally({ crossedDock: true, movedDock: true }), 'portrait')).toMatchObject({ 结果: '挪过', 底栏: '进出过' });
    });

    it('弹回：放不下优先于落在网格外', () => {
        expect(launcherEditAnalytics(tally({ outside: true }), 'portrait').弹回).toBe('落在网格外');
        expect(launcherEditAnalytics(tally({ outside: true, blocked: true }), 'portrait').弹回).toBe('放不下');
    });

    it('组件库的操作：加、移除、换尺寸、改设置各记有没有；换尺寸碰过壁就报放不下', () => {
        expect(launcherEditAnalytics(tally({ addedWidget: true, removedWidget: true, resizedWidget: true, configuredWidget: true }), 'portrait')).toMatchObject({
            结果: '没挪', 加组件: '加过', 移除组件: '移除过', 换尺寸: '换过', 改设置: '改过',
        });
        expect(launcherEditAnalytics(tally({ resizedWidget: true, resizeBlocked: true }), 'portrait').换尺寸).toBe('放不下');
        expect(launcherEditAnalytics(tally({ resizeBlocked: true }), 'portrait').换尺寸).toBe('放不下');
    });

    it('取值只来自写死的枚举，脏输入也不会把原值带出去', () => {
        const allowed: Record<string, string[]> = {
            结果: ['挪过', '没挪'],
            内容: ['图标', '组件', '图标和组件', '无'],
            底栏: ['进出过', '动过', '没动'],
            方向: ['竖屏', '横屏', '两个方向'],
            弹回: ['无', '放不下', '落在网格外'],
            加组件: ['加过', '没加'],
            移除组件: ['移除过', '没移除'],
            换尺寸: ['换过', '放不下', '没换'],
            改设置: ['改过', '没改'],
            显示大小: ['铺满格子', '对齐图标', '没改'],
        };
        const poison = 'PRIVATE_APP_ID' as unknown as boolean;
        const dirty = {
            movedApp: poison, movedWidget: poison, movedDock: poison, crossedDock: poison, movedPortrait: false, movedLandscape: false, blocked: poison, outside: poison,
            addedWidget: poison, removedWidget: poison, resizedWidget: poison, resizeBlocked: poison, configuredWidget: poison,
            face: 'PRIVATE_FACE' as 'fill',
        };
        for (const props of [
            launcherEditAnalytics(dirty, 'PRIVATE_ORIENTATION' as LauncherOrientation),
            launcherEditAnalytics(emptyLauncherEditTally(), 'portrait'),
        ]) {
            expect(Object.keys(props).sort()).toEqual(Object.keys(allowed).sort());
            for (const [key, value] of Object.entries(props)) expect(allowed[key]).toContain(value);
        }
    });

    it('桌面只在点「完成」时上报，属性经 launcherEditAnalytics 收敛', () => {
        const launcher = readFileSync(path.resolve(__dirname, '../apps/Launcher.tsx'), 'utf8');
        const calls = launcher.match(/trackEvent\('完成桌面整理'[^;]*;/g) ?? [];
        expect(calls).toEqual(["trackEvent('完成桌面整理', launcherEditAnalytics(layoutEditTally.current, orientation));"]);
        const start = launcher.indexOf('const finishLayoutEditing');
        const finish = launcher.slice(start, launcher.indexOf('\n  };', start));
        expect(finish).toContain(calls[0]);
        // 桌面组件（components/launcher/）里不另报这个事件
        const widgetDir = path.resolve(__dirname, '../components/launcher');
        for (const file of readdirSync(widgetDir, { recursive: true, encoding: 'utf8' }).filter(name => /\.tsx?$/.test(name))) {
            expect(readFileSync(path.join(widgetDir, file), 'utf8')).not.toContain("'完成桌面整理'");
        }
    });
});

describe('组件库的使用统计', () => {
    it('添加桌面组件：内置种类报白名单里的名字，自制模板报「自制」，尺寸只报白名单', () => {
        expect(launcherWidgetAddAnalytics('chatPreview', { w: 4, h: 2 })).toEqual({ 种类: '最近消息', 尺寸: '4x2' });
        expect(launcherWidgetAddAnalytics('custom:PRIVATE_TEMPLATE_ID', { w: 3, h: 3 })).toEqual({ 种类: '自制', 尺寸: '其他' });
        expect(launcherWidgetAddAnalytics('PRIVATE_KIND', { w: 'PRIVATE' as unknown as number, h: 1 })).toEqual({ 种类: '其他', 尺寸: '其他' });
        expect(launcherWidgetAddAnalytics('constructor', { w: 1, h: 1 }).种类).toBe('其他');
    });

    it('组件库里能加的每种内置组件都登记了种类名，名字和组件库里显示的一致', () => {
        for (const def of Object.values(BUILTIN_WIDGET_KINDS).filter(def => def.inGallery !== false)) {
            expect(launcherWidgetAddAnalytics(def.kind, def.sizes[0]).种类, def.kind).toBe(def.name);
            for (const size of [...def.sizes, ...(def.landscapeSizes || [])]) {
                expect(launcherWidgetAddAnalytics(def.kind, size).尺寸, `${def.kind} ${size.w}x${size.h}`).toBe(`${size.w}x${size.h}`);
            }
        }
    });

    it('桌面和组件库里的每一处上报都是写死的事件名和字面量属性，或经上面的汇总函数收敛', () => {
        const widgetDir = path.resolve(__dirname, '../components/launcher');
        const files = [
            path.resolve(__dirname, '../apps/Launcher.tsx'),
            ...readdirSync(widgetDir, { recursive: true, encoding: 'utf8' }).filter(name => /\.tsx?$/.test(name)).map(name => path.join(widgetDir, name)),
        ];
        const calls = files.flatMap(file => readFileSync(file, 'utf8').match(/trackEvent\([^;]*\);/g) ?? []).sort();
        expect(calls).toEqual([
            "trackEvent('完成桌面整理', launcherEditAnalytics(layoutEditTally.current, orientation));",
            "trackEvent('导入桌面组件模板', { 结果: '取消替换' });",
            "trackEvent('导入桌面组件模板', { 结果: '失败', 原因: '不是JSON' });",
            "trackEvent('导入桌面组件模板', { 结果: '失败', 原因: '校验没过' });",
            "trackEvent('导入桌面组件模板', { 结果: '失败', 原因: '读不了文件' });",
            "trackEvent('导入桌面组件模板', { 结果: '失败', 原因: '保存失败' });",
            "trackEvent('导入桌面组件模板', { 结果: exists ? '替换' : '新增' });",
            "trackEvent('打开 Sully-11', { 入口: '桌面组件' });",
            "trackEvent('打开桌面组件库');",
            "trackEvent('打开角色日程面板');",
            "trackEvent('添加桌面组件', launcherWidgetAddAnalytics(kind, size));",
            "trackEvent('保存桌面组件样式', { 结果: '保存' });",
            "trackEvent('保存桌面组件样式', { 结果: '渲染检查没过' });",
            "trackEvent('保存桌面组件样式', { 结果: '清空' });",
            "trackEvent('进入桌面整理模式');",
        ].sort());
    });
});

/** 布局压成一行「id@页,列,行[,宽x高]」，用来钉住整份坐标。 */
const flat = (layout: LauncherLayout) => layout.items.map(item => `${item.id}@${item.page},${item.col},${item.row}${item.w ? `,${item.w}x${item.h}` : ''}`).join(' ');
const visibleIds = (theme: LauncherLayoutThemeFields, gridAppIds: readonly string[]) =>
    [...availableLauncherWidgets(theme), ...normalizeAppOrder(theme.launcherAppOrder, gridAppIds)];

describe('只有默认实例、没换过尺寸的用户', () => {
    const gridAppIds = apps(12);

    it('没整理过时两个方向的坐标保持原样，组件带上默认尺寸', () => {
        expect(flat(resolveLauncherLayout({}, 'portrait', gridAppIds).layout)).toBe(
            'widget:clock@0,0,0,4x2 widget:character@0,0,2,4x1 app0@0,0,3 app1@0,1,3 app2@0,2,3 app3@0,3,3 app4@0,0,4 app5@0,1,4 app6@0,2,4 app7@0,3,4 '
            + 'widget:schedule@1,0,0,4x2 widget:music@1,0,2,2x2 app8@1,2,2 app9@1,3,2 app10@1,2,3 app11@1,3,3 widget:calendar@2,0,0,4x6');
        expect(flat(resolveLauncherLayout({}, 'landscape', gridAppIds).layout)).toBe(
            'widget:clock@0,0,0,4x2 widget:character@0,4,0,4x1 app0@0,4,1 app1@0,5,1 app2@0,6,1 app3@0,7,1 app4@0,0,2 app5@0,1,2 app6@0,2,2 app7@0,3,2 '
            + 'widget:schedule@0,4,2,4x2 widget:music@1,0,0,2x2 app8@0,0,3 app9@0,1,3 app10@0,2,3 app11@0,3,3 widget:calendar@1,2,0,4x4');
    });

    it.each<LauncherLayoutThemeFields>([
        {},
        { launcherMusicVisible: false },
        { launcherWidgets: { tl: 'a', wide: 'b' } },
        { launcherPinwheelOrder: ['image', 'appsB'], launcherAppOrder: ['app9', 'app3'], launcherWidgets: { tr: 'x' } },
        { launcherRemovedWidgets: [W.clock, W.calendar] },
    ])('竖屏推出来之后再归一化一遍是无操作：%o', theme => {
        for (const count of [0, 5, 12, 30]) {
            const ids = apps(count);
            const derived = deriveLegacyPortraitLayout(normalizeAppOrder(theme.launcherAppOrder, ids), theme.launcherPinwheelOrder, availableLauncherWidgets(theme));
            expect(resolveLauncherLayout(theme, 'portrait', ids).layout).toEqual(derived);
        }
    });

    it('保存出去的数据不含 w / h', () => {
        for (const orientation of ['portrait', 'landscape'] as const) {
            const { layout } = resolveLauncherLayout({}, orientation, gridAppIds);
            const moved = moveLayoutItem(layout, W.clock, { page: layoutPageCount(layout), col: 0, row: 0 }, orientation)!;
            const saved = finalizeLayoutForSave(moved, undefined, visibleIds({}, gridAppIds), orientation, KINDS);
            expect(JSON.stringify(saved)).not.toMatch(/"[wh]"/);
            expect(saved.items.every(item => Object.keys(item).join() === 'id,page,col,row')).toBe(true);
        }
    });

    it('非默认尺寸才写 w / h；月历在横屏的 4×4 是横屏默认，不写', () => {
        const edited: LauncherLayout = { items: [
            { id: W.clock, page: 0, col: 0, row: 0, w: 2, h: 2 },
            { id: W.calendar, page: 1, col: 0, row: 0, w: 4, h: 4 },
            { id: 'a', page: 0, col: 2, row: 0 },
        ] };
        expect(mergeLayoutForSave(edited, undefined, [W.clock, W.calendar, 'a'], 'landscape', KINDS).items).toEqual([
            { id: W.clock, page: 0, col: 0, row: 0, w: 2, h: 2 },
            { id: W.calendar, page: 1, col: 0, row: 0 },
            { id: 'a', page: 0, col: 2, row: 0 },
        ]);
        // 同样的 4×4 在竖屏不是默认（竖屏只有 4×6），会被写出去；读回来时又落回 4×6
        expect(mergeLayoutForSave(edited, undefined, [W.calendar], 'portrait', KINDS).items[1]).toEqual({ id: W.calendar, page: 1, col: 0, row: 0, w: 4, h: 4 });
    });
});

describe('# 实例', () => {
    const gridAppIds = apps(12);
    const chat = 'widget:chatShortcut#k3f9a';
    const photo = 'widget:photo#p1';

    it('种类认识的 # 实例按对象键顺序接在默认实例后面；不认识的、不带 # 的键不算', () => {
        const theme = { launcherWidgetInstances: {
            [photo]: {}, 'widget:nope#x': {}, [chat]: {}, 'widget:chatShortcut': { config: { charId: 'c1' } }, 'widget:character': {}, junk: {},
        } };
        expect(availableLauncherWidgets(theme)).toEqual([...DEFAULT_WIDGETS, photo, chat]);
        // 六种新组件没有恒可用的默认实例
        expect(DEFAULT_WIDGETS.some(id => id.startsWith('widget:chatShortcut'))).toBe(false);
        expect(availableLauncherWidgets({ launcherWidgetInstances: 'bad' as never })).toEqual(DEFAULT_WIDGETS);
    });

    it('没整理过的竖屏把 # 实例补到空位，其余条目不动', () => {
        const theme = { launcherWidgetInstances: { [chat]: {}, [photo]: {} } };
        const plain = resolveLauncherLayout({}, 'portrait', gridAppIds).layout;
        const { layout, customized } = resolveLauncherLayout(theme, 'portrait', gridAppIds);
        expect(customized).toBe(false);
        expectValid(layout, 'portrait');
        expect(layout.items.slice(0, plain.items.length)).toEqual(plain.items);
        // 2×2 的照片先补（availableIds 里的顺序），1×1 的聊天入口填第 0 页空着的第 5 行
        expect(box(layout, photo)).toEqual({ page: 1, col: 0, row: 4, w: 2, h: 2 });
        expect(box(layout, chat)).toEqual({ page: 0, col: 0, row: 5, w: 1, h: 1 });
    });

    it('横屏从竖屏流式推出时带上 # 实例和它在竖屏选的尺寸', () => {
        const theme = {
            launcherWidgetInstances: { [chat]: {} },
            launcherLayouts: { portrait: { items: [{ id: chat, page: 0, col: 0, row: 0, w: 2, h: 1 }] } },
        };
        const { layout } = resolveLauncherLayout(theme, 'landscape', gridAppIds);
        expectValid(layout, 'landscape');
        expect(box(layout, chat)).toMatchObject({ w: 2, h: 1 });
    });

    it('种类不认识的 # 实例不渲染，保存时带着存着的 w / h 原样写回', () => {
        const stranger = { id: 'widget:fromFuture#zz', page: 0, col: 2, row: 5, w: 2, h: 1 };
        const theme = {
            launcherWidgetInstances: { [stranger.id]: {} },
            launcherLayouts: { portrait: { items: [stranger, { id: 'app0', page: 0, col: 0, row: 0 }] } },
        };
        const { layout } = resolveLauncherLayout(theme, 'portrait', gridAppIds);
        expect(at(layout, stranger.id)).toBeUndefined();
        const saved = finalizeLayoutForSave(layout, theme.launcherLayouts.portrait, visibleIds(theme, gridAppIds), 'portrait', KINDS);
        expect(saved.items[0]).toEqual(stranger);
    });
});

describe('存储里的尺寸', () => {
    const read = (item: Record<string, unknown>, orientation: LauncherOrientation = 'portrait') =>
        box(normalizeLauncherLayout({ items: [item] }, orientation, [item.id as string], KINDS), item.id as string);

    it('可选列表里的尺寸保留，其余（不在列表、非整数、超大、只写一边）回落到默认', () => {
        expect(read({ id: W.clock, page: 0, col: 0, row: 0, w: 2, h: 2 })).toEqual({ page: 0, col: 0, row: 0, w: 2, h: 2 });
        for (const [w, h] of [[2, 1], [4, 4], [1.5, 2], [40, 60], ['2', '2'], [2, undefined], [0, 0], [-2, 2]]) {
            expect(read({ id: W.clock, page: 0, col: 0, row: 0, w, h })).toEqual({ page: 0, col: 0, row: 0, w: 4, h: 2 });
        }
        // App 写了尺寸也按 1×1，结果里不带
        expect(read({ id: 'app0', page: 0, col: 3, row: 5, w: 2, h: 2 })).toEqual({ page: 0, col: 3, row: 5, w: undefined, h: undefined });
    });

    it('月历竖屏只有 4×6、横屏只有 4×4', () => {
        expect(read({ id: W.calendar, page: 0, col: 0, row: 0, w: 4, h: 4 }, 'portrait')).toMatchObject({ w: 4, h: 6 });
        expect(read({ id: W.calendar, page: 0, col: 0, row: 0, w: 4, h: 6 }, 'landscape')).toMatchObject({ w: 4, h: 4 });
        expect(read({ id: W.calendar, page: 0, col: 4, row: 0 }, 'landscape')).toEqual({ page: 0, col: 4, row: 0, w: 4, h: 4 });
    });

    it('换了尺寸后原位越界或压到别人的，补到空位', () => {
        const layout = normalizeLauncherLayout({ items: [
            { id: 'a', page: 0, col: 1, row: 0 },
            { id: W.clock, page: 0, col: 0, row: 0, w: 2, h: 2 },
        ] }, 'portrait', [W.clock, 'a'], KINDS);
        expectValid(layout, 'portrait');
        expect(box(layout, W.clock)).toEqual({ page: 0, col: 2, row: 0, w: 2, h: 2 });
    });
});

describe('加入、换尺寸、移除条目', () => {
    // 第 0 页：时钟 (0,0) 4×2，1×1 的照片 p (0,2)、图标 b (1,2)；第 1 页：图标 c (0,0)
    const p = 'widget:photo#p';
    const base: LauncherLayout = { items: [
        { id: W.clock, page: 0, col: 0, row: 0, w: 4, h: 2 },
        { id: p, page: 0, col: 0, row: 2, w: 1, h: 1 },
        { id: 'b', page: 0, col: 1, row: 2 },
        { id: 'c', page: 1, col: 0, row: 0 },
    ] };

    it('addLayoutItem 从指定页起找第一个放得下的位置，放不下往后找，都没有开新页', () => {
        const chat = 'widget:chatShortcut#x';
        expect(box(addLayoutItem(base, { id: chat, w: 2, h: 1 }, 'portrait', 0), chat)).toEqual({ page: 0, col: 2, row: 2, w: 2, h: 1 });
        expect(box(addLayoutItem(base, { id: chat, w: 2, h: 1 }, 'portrait', 1), chat)).toEqual({ page: 1, col: 1, row: 0, w: 2, h: 1 });
        // 第 0 页剩 4×4 的空，放不下 4×6，第 1 页也不行，开第 2 页
        const tall = addLayoutItem(base, { id: 'widget:photo#t', w: 4, h: 6 }, 'portrait', 0);
        expect(box(tall, 'widget:photo#t')).toEqual({ page: 2, col: 0, row: 0, w: 4, h: 6 });
        expectValid(tall, 'portrait');
        // 起始页超出范围时夹到末尾新开的一页，不跳着开页
        expect(at(addLayoutItem(base, { id: 'z', w: 1, h: 1 }, 'portrait', 9), 'z')).toEqual({ page: 2, col: 0, row: 0 });
        // 已经在布局里、或尺寸比一页大：原样返回
        expect(addLayoutItem(base, { id: p, w: 1, h: 1 }, 'portrait', 0)).toBe(base);
        expect(addLayoutItem(base, { id: 'big', w: 4, h: 6 }, 'landscape', 0)).toBe(base);
    });

    it('resizeLayoutItem：左上角不动放得下就原地变', () => {
        const next = resizeLayoutItem(base, W.clock, { w: 2, h: 2 }, 'portrait')!;
        expect(box(next, W.clock)).toEqual({ page: 0, col: 0, row: 0, w: 2, h: 2 });
        expectValid(next, 'portrait');
    });

    it('resizeLayoutItem：原地放不下就在同一页里找第一个放得下的位置', () => {
        const next = resizeLayoutItem(base, 'c', { w: 2, h: 2 }, 'portrait')!;
        expect(box(next, 'c')).toEqual({ page: 1, col: 0, row: 0, w: 2, h: 2 });
        // p 变 2×2 会压到 b，挪到同页第一个空的 2×2
        const moved = resizeLayoutItem(base, p, { w: 2, h: 2 }, 'portrait')!;
        expect(box(moved, p)).toEqual({ page: 0, col: 2, row: 2, w: 2, h: 2 });
        expectValid(moved, 'portrait');
    });

    it('resizeLayoutItem：同一页放不下、条目不存在或尺寸不合法返回 null', () => {
        expect(resizeLayoutItem(base, p, { w: 4, h: 6 }, 'portrait')).toBeNull();
        expect(resizeLayoutItem(base, 'nobody', { w: 1, h: 1 }, 'portrait')).toBeNull();
        expect(resizeLayoutItem(base, p, { w: 0, h: 1 }, 'portrait')).toBeNull();
        expect(resizeLayoutItem(base, p, { w: 1.5, h: 1 }, 'portrait')).toBeNull();
    });

    it('removeLayoutItem 只拿掉这一个', () => {
        expect(removeLayoutItem(base, 'b').items.map(item => item.id)).toEqual([W.clock, p, 'c']);
    });
});

describe('组件的移除与加回', () => {
    const gridAppIds = apps(12);
    const apply = <T extends object>(theme: T, patch: Partial<OSTheme> | null | undefined): T => ({ ...theme, ...patch });

    it('音乐沿用旧的可见性开关', () => {
        expect(removeWidgetPatch({}, W.music)).toEqual({ launcherMusicVisible: false });
        expect(addWidgetPatch({ launcherMusicVisible: false }, 'music')).toEqual({ id: W.music, patch: { launcherMusicVisible: true } });
    });

    it('方图已并入照片组件：旧 id 既移除不了也加不回', () => {
        expect(removeWidgetPatch({}, 'widget:image')).toBeNull();
        expect(addWidgetPatch({}, 'image')).toBeNull();
    });

    it('时钟走 launcherRemovedWidgets，加回后回到原来的格子', () => {
        const stored = { items: [{ id: W.clock, page: 1, col: 0, row: 2 }, { id: 'app0', page: 0, col: 0, row: 0 }] };
        const theme: LauncherLayoutThemeFields = { launcherLayouts: { portrait: stored } };
        const removedPatch = removeWidgetPatch(theme, W.clock)!;
        expect(removedPatch).toEqual({ launcherRemovedWidgets: [W.clock] });
        // 重复移除不重复登记
        expect(removeWidgetPatch(apply(theme, removedPatch), W.clock)).toEqual({ launcherRemovedWidgets: [W.clock] });

        const removed = apply(theme, removedPatch);
        const { layout } = resolveLauncherLayout(removed, 'portrait', gridAppIds);
        expect(at(layout, W.clock)).toBeUndefined();
        // 用户整理一次，时钟作为看不见的条目原样留在存储里
        const saved = finalizeLayoutForSave(layout, stored, visibleIds(removed, gridAppIds), 'portrait', KINDS);
        expect(saved.items).toContainEqual({ id: W.clock, page: 1, col: 0, row: 2 });

        const added = addWidgetPatch({ ...removed, launcherLayouts: { portrait: saved } }, 'clock')!;
        expect(added).toEqual({ id: W.clock, patch: { launcherRemovedWidgets: [] } });
        const back = resolveLauncherLayout({ ...removed, launcherLayouts: { portrait: saved }, ...added.patch }, 'portrait', gridAppIds).layout;
        expect(box(back, W.clock)).toEqual({ page: 1, col: 0, row: 2, w: 4, h: 2 });
    });

    it('没被移除时加一个就新建 # 实例，id 避开实例表和存储布局里已有的', () => {
        const random = () => 0; // 后缀全是 a
        const theme = {
            launcherWidgetInstances: { 'widget:clock#aaaaa': {} },
            launcherLayouts: { landscape: { items: [{ id: 'widget:clock#aaaaaa', page: 0, col: 0, row: 0 }] } },
        };
        const added = addWidgetPatch(theme, 'clock', random)!;
        expect(added.id).toBe('widget:clock#aaaaaaa');
        expect(added.patch).toEqual({ launcherWidgetInstances: { 'widget:clock#aaaaa': {}, 'widget:clock#aaaaaaa': {} } });
        expect(availableLauncherWidgets(apply(theme, added.patch))).toContain(added.id);
        expect(addWidgetPatch({}, 'nope')).toBeNull();
        expect(addWidgetPatch({}, 'clock#x')).toBeNull();
    });

    it('# 实例移除后实例表和两个方向的存储都不再含它，其他条目原样', () => {
        const id = 'widget:photo#p1';
        const junk = { id: 5 };
        const theme = {
            launcherWidgetInstances: { [id]: { config: { image: 'x' } }, 'widget:photo#p2': {} },
            launcherLayouts: {
                portrait: { items: [{ id, page: 0, col: 0, row: 0, w: 4, h: 4 }, { id: 'app0', page: 0, col: 0, row: 5 }, junk] as never },
                landscape: { items: [{ id, page: 0, col: 0, row: 0 }] },
            },
        };
        const patch = removeWidgetPatch(theme, id)!;
        expect(patch.launcherWidgetInstances).toEqual({ 'widget:photo#p2': {} });
        expect(patch.launcherLayouts!.portrait!.items).toEqual([{ id: 'app0', page: 0, col: 0, row: 5 }, junk]);
        expect(patch.launcherLayouts!.landscape!.items).toEqual([]);
        // 没有存储布局时补丁里不带 launcherLayouts
        expect('launcherLayouts' in removeWidgetPatch({ launcherWidgetInstances: { [id]: {} } }, id)!).toBe(false);
    });

    it('不可移除、不认识的、没有默认实例的种类的默认 id：返回 null', () => {
        expect(removeWidgetPatch({}, W.imageTL)).toBeNull();
        expect(removeWidgetPatch({}, W.imageWide)).toBeNull();
        expect(removeWidgetPatch({}, 'widget:nope#x')).toBeNull();
        expect(removeWidgetPatch({}, 'widget:chatShortcut')).toBeNull();
        expect(removeWidgetPatch({}, 'app0')).toBeNull();
    });

    it('setWidgetConfigPatch 整份替换 config，默认实例也能有设置', () => {
        const theme = { launcherWidgetInstances: { 'widget:chatShortcut#a': { config: { charId: 'c1' } }, 'widget:character': 'junk' as never } };
        expect(setWidgetConfigPatch(theme, 'widget:character', { charId: 'c2' }).launcherWidgetInstances).toEqual({
            'widget:chatShortcut#a': { config: { charId: 'c1' } },
            'widget:character': { config: { charId: 'c2' } },
        });
        expect(setWidgetConfigPatch(theme, 'widget:chatShortcut#a', {}).launcherWidgetInstances!['widget:chatShortcut#a']).toEqual({ config: {} });
    });

    it('删自带模板时连同它的实例一起删', () => {
        const template = { id: 't1', name: '便签', sizes: ['2x2'], html: '<b>hi</b>', css: '' };
        const other = { id: 't2', name: '另一个', sizes: ['1x1'], html: '', css: '' };
        const mine = 'widget:custom:t1#a';
        const theme = {
            launcherCustomWidgets: [template, other],
            launcherWidgetInstances: { [mine]: {}, 'widget:custom:t2#b': {}, 'widget:custom:t10#c': {} },
            launcherLayouts: { portrait: { items: [{ id: mine, page: 0, col: 0, row: 0 }, { id: 'widget:custom:t2#b', page: 0, col: 2, row: 0 }] } },
        };
        expect(availableLauncherWidgets(theme)).toContain(mine);
        const patch = removeCustomWidgetPatch(theme, 't1');
        expect(patch.launcherCustomWidgets).toEqual([other]);
        expect(Object.keys(patch.launcherWidgetInstances!)).toEqual(['widget:custom:t2#b', 'widget:custom:t10#c']);
        expect(patch.launcherLayouts!.portrait!.items.map(item => item.id)).toEqual(['widget:custom:t2#b']);
        expect(availableLauncherWidgets(apply(theme, patch))).not.toContain(mine);
        // 脏数据不抛错
        expect(() => removeCustomWidgetPatch({ launcherCustomWidgets: 'bad' as never, launcherWidgetInstances: null as never }, 't1')).not.toThrow();
    });
});

describe('底栏和网格之间拖进拖出', () => {
    const DEFAULT_DOCK = ['chat', 'groupchat', 'social', 'settings'];
    const ALL = ['chat', 'groupchat', 'social', 'settings', 'music', 'gallery', 'capp:demo'];

    it('没存过用默认四个；存过就照存的，可以少于四个，看不见的不显示，超出容量的回网格', () => {
        expect(resolveDockApps(undefined, DEFAULT_DOCK, ALL)).toEqual(DEFAULT_DOCK);
        expect(resolveDockApps([], DEFAULT_DOCK, ALL)).toEqual([]);
        expect(resolveDockApps(['music', 'capp:gone', 'chat', 'chat', 7], DEFAULT_DOCK, ALL)).toEqual(['music', 'chat']);
        expect(resolveDockApps(['chat', 'groupchat', 'social', 'settings', 'music'], DEFAULT_DOCK, ALL)).toHaveLength(DOCK_CAPACITY);
    });

    const layout: LauncherLayout = { items: [
        { id: W.clock, page: 0, col: 0, row: 0, w: 4, h: 2 },
        { id: 'music', page: 0, col: 0, row: 2 },
        { id: 'gallery', page: 0, col: 1, row: 2 },
    ] };

    it('底栏没满：网格 App 插到指定位置，网格里拿掉它', () => {
        const result = moveAppToDock(layout, ['chat', 'settings'], 'music', { index: 1 });
        expect(result?.dock).toEqual(['chat', 'music', 'settings']);
        expect(result?.layout.items.map(item => item.id)).toEqual([W.clock, 'gallery']);
    });

    it('底栏满了：只能和底栏图标互换，换下来的回到原来的格子', () => {
        expect(moveAppToDock(layout, DEFAULT_DOCK, 'music', { index: 0 })).toBeNull();
        const result = moveAppToDock(layout, DEFAULT_DOCK, 'music', { swapWith: 'social' });
        expect(result?.dock).toEqual(['chat', 'groupchat', 'music', 'settings']);
        expect(result?.layout.items).toContainEqual({ id: 'social', page: 0, col: 0, row: 2 });
        expect(result?.layout.items.some(item => item.id === 'music')).toBe(false);
    });

    it('组件不进底栏', () => {
        expect(moveAppToDock(layout, [], W.clock, { index: 0 })).toBeNull();
    });

    it('底栏 App 拖到空格子：放下，底栏少一个', () => {
        const result = moveAppFromDock(layout, DEFAULT_DOCK, 'settings', { page: 0, col: 3, row: 5 }, 'portrait');
        expect(result?.dock).toEqual(['chat', 'groupchat', 'social']);
        expect(result?.layout.items).toContainEqual({ id: 'settings', page: 0, col: 3, row: 5 });
    });

    it('底栏 App 压在网格图标上：互换，那个图标顶替它在底栏里的位置', () => {
        const result = moveAppFromDock(layout, DEFAULT_DOCK, 'groupchat', { page: 0, col: 1, row: 2 }, 'portrait');
        expect(result?.dock).toEqual(['chat', 'gallery', 'social', 'settings']);
        expect(result?.layout.items).toContainEqual({ id: 'groupchat', page: 0, col: 1, row: 2 });
        expect(result?.layout.items.some(item => item.id === 'gallery')).toBe(false);
    });

    it('压到组件、越界或跳着开页：放不下', () => {
        expect(moveAppFromDock(layout, DEFAULT_DOCK, 'chat', { page: 0, col: 2, row: 1 }, 'portrait')).toBeNull();
        expect(moveAppFromDock(layout, DEFAULT_DOCK, 'chat', { page: 0, col: 4, row: 0 }, 'portrait')).toBeNull();
        expect(moveAppFromDock(layout, DEFAULT_DOCK, 'chat', { page: 2, col: 0, row: 0 }, 'portrait')).toBeNull();
        // 末尾新开的一页可以
        expect(moveAppFromDock(layout, DEFAULT_DOCK, 'chat', { page: 1, col: 0, row: 0 }, 'portrait')).not.toBeNull();
    });
});

describe('拖动途中的让位预演', () => {
    const base: LauncherLayout = { items: [
        { id: 'music', page: 0, col: 0, row: 0 },
        { id: 'date', page: 0, col: 1, row: 0 },
        { id: 'bank', page: 1, col: 0, row: 0 },
    ] };
    const cells = (layout: LauncherLayout) => layout.items.map(item => `${item.id}@${item.page},${item.col},${item.row}`);

    it('互换时对方先让到新位置，手里那一项留在原处，先后不变', () => {
        const next = moveLayoutItem(base, 'date', { page: 1, col: 0, row: 0 }, 'portrait')!;
        const preview = dragPreview(base, ['chat'], 'date', { layout: next, dock: ['chat'] });
        expect(cells(preview.layout)).toEqual(['music@0,0,0', 'date@0,1,0', 'bank@0,1,0']);
        expect(preview).toMatchObject({ dock: [{ id: 'chat', slot: 0 }], gap: -1 });
    });

    it('拖进底栏时留出空位，手里那一项不离开网格', () => {
        const preview = dragPreview(base, ['chat', 'social'], 'date', moveAppToDock(base, ['chat', 'social'], 'date', { index: 1 })!);
        expect(cells(preview.layout)).toEqual(cells(base));
        expect(preview.dock).toEqual([{ id: 'chat', slot: 0 }, { id: 'social', slot: 2 }]);
        expect(preview.gap).toBe(1);
    });

    it('底栏和网格互换时，手里那一项仍排在底栏原来的先后里', () => {
        const dock = ['chat', 'social', 'settings'];
        const preview = dragPreview(base, dock, 'social', moveAppFromDock(base, dock, 'social', { page: 0, col: 0, row: 0 }, 'portrait')!);
        expect(cells(preview.layout)).toEqual(['date@0,1,0', 'bank@1,0,0']);
        expect(preview.dock).toEqual([{ id: 'chat', slot: 0 }, { id: 'social', slot: -1 }, { id: 'settings', slot: 2 }, { id: 'music', slot: 1 }]);
        expect(preview.gap).toBe(-1);
    });
});
