import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    LAUNCHER_GRID,
    LAUNCHER_WIDGET as W,
    availableLauncherWidgets,
    compactLayoutPages,
    deriveLegacyPortraitLayout,
    emptyLauncherEditTally,
    finalizeLayoutForSave,
    flowLayout,
    gridCellFromPoint,
    itemSize,
    launcherEditAnalytics,
    layoutAppOrder,
    mergeLayoutForSave,
    moveLayoutItem,
    normalizeAppOrder,
    normalizeLauncherLayout,
    pageIndexAfterCompact,
    resetLayoutsForLegacyOrder,
    resolveLauncherLayout,
    type LauncherLayout,
    type LauncherLayoutThemeFields,
    type LauncherOrientation,
} from './launcherLayout';

/** 不重叠、不越界、id 不重复、页号从 0 起连续（没有空页）。 */
function expectValid(layout: LauncherLayout, orientation: LauncherOrientation, { allowEmptyPages = false } = {}) {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const cells = new Set<string>();
    const ids = new Set<string>();
    for (const item of layout.items) {
        expect(ids.has(item.id), `重复 id ${item.id}`).toBe(false);
        ids.add(item.id);
        const { w, h } = itemSize(item.id, orientation);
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

describe('从旧数据推竖屏布局', () => {
    it('25 个 App、默认风车、音乐和方图可见、没有装饰图', () => {
        const layout = deriveLegacyPortraitLayout(apps(25), undefined, DEFAULT_WIDGETS);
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
        expect(at(layout, W.image)).toEqual({ page: 1, col: 2, row: 4 });
        // 第 2 页：没有装饰图，第 3 组从第 0 行起
        expect(at(layout, 'app16')).toEqual({ page: 2, col: 0, row: 0 });
        expect(at(layout, 'app23')).toEqual({ page: 2, col: 3, row: 1 });
        // 第 3 页：第 4 组；日历单独最后一页
        expect(at(layout, 'app24')).toEqual({ page: 3, col: 0, row: 0 });
        expect(at(layout, W.calendar)).toEqual({ page: 4, col: 0, row: 0 });
        expect(layout.items).toHaveLength(25 + 6);
    });

    it('关掉音乐后四宫格往前补', () => {
        const widgets = availableLauncherWidgets({ launcherMusicVisible: false });
        const layout = deriveLegacyPortraitLayout(apps(16), undefined, widgets);
        expectValid(layout, 'portrait');
        expect(at(layout, W.music)).toBeUndefined();
        expect(at(layout, 'app8')).toEqual({ page: 1, col: 0, row: 2 }); // appsA 到第一个大格
        expect(at(layout, 'app12')).toEqual({ page: 1, col: 2, row: 2 }); // appsB 到第二个
        expect(at(layout, W.image)).toEqual({ page: 1, col: 0, row: 4 });
    });

    it('自定义风车顺序，旧值里的重复和非法值丢掉、缺的补在后面', () => {
        const layout = deriveLegacyPortraitLayout(apps(16), ['image', 'image', 'bogus', 'appsB'], DEFAULT_WIDGETS);
        expectValid(layout, 'portrait');
        expect(at(layout, W.image)).toEqual({ page: 1, col: 0, row: 2 });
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
        expect(availableLauncherWidgets({ launcherMusicVisible: false, launcherImageVisible: false })).toEqual([W.clock, W.character, W.schedule, W.calendar]);
        expect(availableLauncherWidgets({ launcherWidgets: { tl: 'a', tr: '', wide: 'c', dsq: 'd' } })).toEqual([W.clock, W.character, W.schedule, W.music, W.image, W.imageTL, W.imageWide, W.calendar]);
    });
});

describe('流式排布', () => {
    it('横屏 8×4 下按行优先第一个放得下的位置摆', () => {
        const layout = flowLayout([W.clock, W.character, 'a', 'b', 'c', 'd', 'e', W.music, W.calendar], 'landscape');
        expectValid(layout, 'landscape');
        expect(at(layout, W.clock)).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(layout, W.character)).toEqual({ page: 0, col: 4, row: 0 });
        expect(at(layout, 'a')).toEqual({ page: 0, col: 4, row: 1 });
        expect(at(layout, 'd')).toEqual({ page: 0, col: 7, row: 1 });
        expect(at(layout, 'e')).toEqual({ page: 0, col: 0, row: 2 });
        expect(at(layout, W.music)).toEqual({ page: 0, col: 1, row: 2 });
        // 日历横屏 4×4，第 0 页放不下，开新页
        expect(itemSize(W.calendar, 'landscape')).toEqual({ w: 4, h: 4 });
        expect(at(layout, W.calendar)).toEqual({ page: 1, col: 0, row: 0 });
    });

    it('两张日历大小的组件并排占满横屏一页', () => {
        const layout = flowLayout([W.calendar, W.clock, W.schedule], 'landscape');
        expect(at(layout, W.clock)).toEqual({ page: 0, col: 4, row: 0 });
        expect(at(layout, W.schedule)).toEqual({ page: 0, col: 4, row: 2 });
    });
});

describe('归一化', () => {
    const ids = [W.clock, 'a', 'b', 'c'];

    it('新 App 补到第一个空位', () => {
        const layout = normalizeLauncherLayout({ items: [{ id: W.clock, page: 0, col: 0, row: 0 }, { id: 'a', page: 0, col: 1, row: 2 }] }, 'portrait', ids);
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
        }, 'portrait', ids);
        expectValid(layout, 'portrait');
        expect(at(layout, W.clock)).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(layout, 'c')).toEqual({ page: 0, col: 3, row: 5 });
        expect(at(layout, 'a')).toEqual({ page: 0, col: 0, row: 2 });
        expect(at(layout, 'b')).toEqual({ page: 0, col: 1, row: 2 });
        expect(layout.items).toHaveLength(4);
    });

    it('组件在另一方向越界（4×6 日历放进横屏）时重新找位置', () => {
        const layout = normalizeLauncherLayout({ items: [{ id: W.calendar, page: 0, col: 0, row: 0 }, { id: 'a', page: 0, col: 0, row: 0 }] }, 'landscape', [W.calendar, 'a']);
        // 日历在横屏是 4×4，原位仍合法；a 压在日历上被挪走
        expect(at(layout, W.calendar)).toEqual({ page: 0, col: 0, row: 0 });
        expect(at(layout, 'a')).toEqual({ page: 0, col: 4, row: 0 });
        const tall = normalizeLauncherLayout({ items: [{ id: W.calendar, page: 0, col: 4, row: 0 }] }, 'portrait', [W.calendar]);
        expect(at(tall, W.calendar)).toEqual({ page: 0, col: 0, row: 0 });
    });

    it.each([
        undefined, null, 42, 'x', {}, { items: 'nope' }, { items: null },
        { items: [null, 3, 'a', { id: 5 }, { id: 'a' }, { id: 'a', page: -1, col: 0, row: 0 }, { id: 'b', page: 0, col: '1', row: 0 }, { id: 'c', page: 0.5, col: 0, row: 0 }, { id: 'a', page: NaN, col: 0, row: 0 }] },
    ])('脏数据 %o 不抛异常，所有可用 id 都排出来', stored => {
        const layout = normalizeLauncherLayout(stored, 'portrait', ids);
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
        }, 'portrait', ['a', 'b']);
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
            { id: W.clock, page: 0, col: 0, row: 0 },
            ...apps(8).map((id, i) => ({ id, page: 0, col: i % 4, row: 2 + Math.floor(i / 4) })),
            { id: W.music, page: 1, col: 0, row: 3 },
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
    });

    it('规则 3：跨页互换', () => {
        const moved = moveLayoutItem(base, 'x', { page: 0, col: 1, row: 2 }, 'portrait')!;
        expectValid(moved, 'portrait');
        expect(at(moved, 'x')).toEqual({ page: 0, col: 1, row: 2 });
        expect(at(moved, 'app1')).toEqual({ page: 1, col: 3, row: 0 });
    });

    it('规则 4：只压住 2×2 组件的一部分返回 null', () => {
        const layout: LauncherLayout = { items: [{ id: W.clock, page: 0, col: 0, row: 0 }, { id: W.music, page: 0, col: 0, row: 3 }] };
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
        expect(mergeLayoutForSave(edited, stored, ['a'])).toEqual({
            items: [{ id: 'dev', page: 1, col: 2, row: 3 }, { id: 'a', page: 0, col: 1, row: 0 }],
        });
        expect(mergeLayoutForSave(edited, undefined, ['a'])).toEqual(edited);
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
        const portraitStored = normalizeLauncherLayout({ items: [{ id: 'app5', page: 0, col: 0, row: 0 }] }, 'portrait', ['app5']);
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
        expect(landscape).toEqual(flowLayout([...portrait.items].sort((a, b) => a.page - b.page || a.row - b.row || a.col - b.col).map(item => item.id), 'landscape'));
    });

    it('存储里的竖屏 items 不是数组时当作没存过', () => {
        const { customized, layout } = resolveLauncherLayout({ launcherLayouts: { portrait: { items: 'bad' } as never } }, 'portrait', gridAppIds);
        expect(customized).toBe(false);
        expect(layout).toEqual(resolveLauncherLayout({}, 'portrait', gridAppIds).layout);
    });

    it('随机输入下结果都合法', () => {
        let seed = 7;
        const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
        const pool = [...Object.values(W), ...apps(30)];
        for (let round = 0; round < 200; round++) {
            const items = Array.from({ length: rand(40) }, () => ({ id: pool[rand(pool.length)], page: rand(4) - 1, col: rand(9) - 1, row: rand(7) - 1 }));
            const orientation: LauncherOrientation = rand(2) ? 'portrait' : 'landscape';
            const widgets: Record<string, string> = rand(2) ? { tl: 'a', wide: 'b' } : {};
            const theme = { launcherLayouts: { [orientation]: { items } } as LauncherLayoutThemeFields['launcherLayouts'], launcherMusicVisible: !!rand(2), launcherWidgets: widgets };
            const { layout } = resolveLauncherLayout(theme, orientation, apps(rand(30)));
            expectValid(layout, orientation);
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
        const saved = finalizeLayoutForSave(edited, stored, ['app0', 'app1', 'app2']);
        const pageOf = (id: string) => saved.items.find(item => item.id === id)!.page;
        expect(pageOf('app2')).toBe(1);
        expect(pageOf('hidden')).toBe(1);
        expect(pageOf('app1')).toBe(0);
    });

    it('只含看不见条目的页留在存储里', () => {
        const stored = { items: [{ id: 'hidden', page: 3, col: 0, row: 0 }] };
        const saved = finalizeLayoutForSave({ items: [{ id: 'a', page: 0, col: 0, row: 0 }] }, stored, ['a']);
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
        });
    });

    it('挪过图标和组件、动过底栏：内容合并成一格，方向按放下时的方向', () => {
        expect(launcherEditAnalytics(tally({ movedApp: true, movedWidget: true, movedDock: true, movedPortrait: true }), 'landscape')).toEqual({
            结果: '挪过', 内容: '图标和组件', 底栏: '动过', 方向: '竖屏', 弹回: '无',
        });
        expect(launcherEditAnalytics(tally({ movedWidget: true, movedPortrait: true, movedLandscape: true }), 'portrait').方向).toBe('两个方向');
    });

    it('只动底栏也算挪过，内容为无', () => {
        expect(launcherEditAnalytics(tally({ movedDock: true }), 'portrait')).toMatchObject({ 结果: '挪过', 内容: '无', 底栏: '动过' });
    });

    it('弹回：放不下优先于落在网格外', () => {
        expect(launcherEditAnalytics(tally({ outside: true }), 'portrait').弹回).toBe('落在网格外');
        expect(launcherEditAnalytics(tally({ outside: true, blocked: true }), 'portrait').弹回).toBe('放不下');
    });

    it('取值只来自写死的枚举，脏输入也不会把原值带出去', () => {
        const allowed: Record<string, string[]> = {
            结果: ['挪过', '没挪'],
            内容: ['图标', '组件', '图标和组件', '无'],
            底栏: ['动过', '没动'],
            方向: ['竖屏', '横屏', '两个方向'],
            弹回: ['无', '放不下', '落在网格外'],
        };
        const poison = 'PRIVATE_APP_ID' as unknown as boolean;
        const dirty = { movedApp: poison, movedWidget: poison, movedDock: poison, movedPortrait: false, movedLandscape: false, blocked: poison, outside: poison };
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
    });
});
