/**
 * 默认桌面（apps/Launcher.tsx）的坐标网格布局模型，只有纯函数。
 *
 * - 每个方向一张网格：竖屏 4 列 × 6 行，横屏 8 列 × 4 行，可以有很多页。
 * - 条目是一个字符串 id：App 用 AppID 的值，组件用 `widget:` 前缀的 id。占几格由 itemSize 按 id 和方向给出，不存进数据。
 * - 存储形状是 OSTheme.launcherLayouts.{portrait,landscape}，每条只存左上角格子。底栏（Dock）不在这里。
 * - 某个方向没存过时每次渲染实时推出来，不写回：竖屏按旧的「图标顺序 + 风车顺序」复现原来的排布，横屏按竖屏的阅读顺序流式排。
 */
import type { LauncherLayout, LauncherLayoutItem, OSTheme } from '../types';

export type { LauncherLayout, LauncherLayoutItem };

export type LauncherOrientation = 'portrait' | 'landscape';

/** 每个方向一页的列数和行数。 */
export const LAUNCHER_GRID: Record<LauncherOrientation, { cols: number; rows: number }> = {
    portrait: { cols: 4, rows: 6 },
    landscape: { cols: 8, rows: 4 },
};

/** 组件 id。image 对应 launcherWidgets 的 dsq 槽位方图，imageTL / imageTR / imageWide 对应 tl / tr / wide 槽位。 */
export const LAUNCHER_WIDGET = {
    clock: 'widget:clock',
    character: 'widget:character',
    schedule: 'widget:schedule',
    music: 'widget:music',
    image: 'widget:image',
    imageTL: 'widget:imageTL',
    imageTR: 'widget:imageTR',
    imageWide: 'widget:imageWide',
    calendar: 'widget:calendar',
} as const;

export type LauncherWidgetId = typeof LAUNCHER_WIDGET[keyof typeof LAUNCHER_WIDGET];

export const isLauncherWidgetId = (id: string): boolean => id.startsWith('widget:');

/** 第二页「风车」四个大格的默认顺序。 */
export const DEFAULT_PINWHEEL_ORDER = ['music', 'appsA', 'appsB', 'image'] as const;
export type LauncherPinwheelCell = typeof DEFAULT_PINWHEEL_ORDER[number];

const WIDGET_SIZE: Record<string, { w: number; h: number }> = {
    [LAUNCHER_WIDGET.clock]: { w: 4, h: 2 },
    [LAUNCHER_WIDGET.character]: { w: 4, h: 1 },
    [LAUNCHER_WIDGET.schedule]: { w: 4, h: 2 },
    [LAUNCHER_WIDGET.music]: { w: 2, h: 2 },
    [LAUNCHER_WIDGET.image]: { w: 2, h: 2 },
    [LAUNCHER_WIDGET.imageTL]: { w: 2, h: 2 },
    [LAUNCHER_WIDGET.imageTR]: { w: 2, h: 2 },
    [LAUNCHER_WIDGET.imageWide]: { w: 4, h: 2 },
};

/** 条目占几格（宽 × 高）。App 和不认识的 id 都是 1 × 1；日历竖屏占满一页（4 × 6），横屏 4 × 4。 */
export function itemSize(id: string, orientation: LauncherOrientation): { w: number; h: number } {
    if (id === LAUNCHER_WIDGET.calendar) return orientation === 'portrait' ? { w: 4, h: 6 } : { w: 4, h: 4 };
    return WIDGET_SIZE[id] || { w: 1, h: 1 };
}

export type LauncherWidgetThemeFields = Pick<OSTheme, 'launcherMusicVisible' | 'launcherImageVisible' | 'launcherWidgets'>;

/** 当前可用的组件 id。时钟、角色、日程、日历恒可用；音乐 / 方图看可见性开关（未设置视为开）；三张装饰图看对应槽位有没有图。 */
export function availableLauncherWidgets(theme: LauncherWidgetThemeFields): LauncherWidgetId[] {
    const slots = theme.launcherWidgets || {};
    const out: LauncherWidgetId[] = [LAUNCHER_WIDGET.clock, LAUNCHER_WIDGET.character, LAUNCHER_WIDGET.schedule];
    if (theme.launcherMusicVisible !== false) out.push(LAUNCHER_WIDGET.music);
    if (theme.launcherImageVisible !== false) out.push(LAUNCHER_WIDGET.image);
    if (slots.tl) out.push(LAUNCHER_WIDGET.imageTL);
    if (slots.tr) out.push(LAUNCHER_WIDGET.imageTR);
    if (slots.wide) out.push(LAUNCHER_WIDGET.imageWide);
    out.push(LAUNCHER_WIDGET.calendar);
    return out;
}

/** 旧的图标顺序归一化：存储顺序里可用且不重复的在前，没出现过的可用 id 按 available 顺序接在后面。 */
export function normalizeAppOrder(saved: readonly unknown[] | undefined, available: readonly string[]): string[] {
    const valid = new Set(available);
    const list = Array.isArray(saved) ? saved : [];
    const kept = list.filter((id, index): id is string => typeof id === 'string' && valid.has(id) && list.indexOf(id) === index);
    const seen = new Set(kept);
    return [...kept, ...available.filter(id => !seen.has(id))];
}

/** 风车顺序归一化：丢掉重复和非法值，缺的按默认顺序补在后面。 */
export function normalizePinwheelOrder(saved: unknown): LauncherPinwheelCell[] {
    const list = Array.isArray(saved) ? saved : [];
    const valid = new Set<string>(DEFAULT_PINWHEEL_ORDER);
    const kept = list.filter((cell, index): cell is LauncherPinwheelCell => typeof cell === 'string' && valid.has(cell) && list.indexOf(cell) === index);
    return [...kept, ...DEFAULT_PINWHEEL_ORDER.filter(cell => !kept.includes(cell))];
}

// ---- 占格工具 ----

type Occupancy = Set<string>;
const cellKey = (page: number, col: number, row: number) => `${page}:${col}:${row}`;

function rectCells(item: LauncherLayoutItem, orientation: LauncherOrientation): string[] {
    const { w, h } = itemSize(item.id, orientation);
    const cells: string[] = [];
    for (let r = item.row; r < item.row + h; r++) for (let c = item.col; c < item.col + w; c++) cells.push(cellKey(item.page, c, r));
    return cells;
}

function inBounds(item: LauncherLayoutItem, orientation: LauncherOrientation): boolean {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const { w, h } = itemSize(item.id, orientation);
    return item.page >= 0 && item.col >= 0 && item.row >= 0 && item.col + w <= cols && item.row + h <= rows;
}

const isFree = (occ: Occupancy, cells: string[]) => cells.every(cell => !occ.has(cell));

/** 从第 0 页起、行优先，找第一个放得下 id 的左上角；页不够就落到新的一页。 */
function firstFit(occ: Occupancy, id: string, orientation: LauncherOrientation): LauncherLayoutItem {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const { w, h } = itemSize(id, orientation);
    for (let page = 0; ; page++) {
        for (let row = 0; row + h <= rows; row++) {
            for (let col = 0; col + w <= cols; col++) {
                const item = { id, page, col, row };
                if (isFree(occ, rectCells(item, orientation))) return item;
            }
        }
    }
}

function place(occ: Occupancy, out: LauncherLayoutItem[], item: LauncherLayoutItem, orientation: LauncherOrientation) {
    for (const cell of rectCells(item, orientation)) occ.add(cell);
    out.push(item);
}

/** 按阅读顺序（页 → 行 → 列）排序后的副本。 */
function readingOrder(items: readonly LauncherLayoutItem[]): LauncherLayoutItem[] {
    return [...items].sort((a, b) => a.page - b.page || a.row - b.row || a.col - b.col);
}

/** 去掉没有任何条目的页，后面的页号前移。条目顺序不变。退出整理模式时调用。 */
export function compactLayoutPages(layout: LauncherLayout): LauncherLayout {
    const pages = [...new Set(layout.items.map(item => item.page))].sort((a, b) => a - b);
    const index = new Map(pages.map((page, i) => [page, i]));
    return { items: layout.items.map(item => ({ ...item, page: index.get(item.page)! })) };
}

/** 整个布局一共几页（最大页号 + 1；空布局为 0）。 */
export function layoutPageCount(layout: LauncherLayout): number {
    return layout.items.reduce((max, item) => Math.max(max, item.page + 1), 0);
}

// ---- 存储值解析 ----

const isGridNumber = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** 存储里是否真有这个方向的布局（items 是数组）。不是的话当作没存过。 */
function isStoredLayout(stored: unknown): stored is { items: unknown[] } {
    return !!stored && typeof stored === 'object' && Array.isArray((stored as { items?: unknown }).items);
}

/** 把存储值里形状合法的条目挑出来（id 是字符串、坐标是非负整数），其余丢弃。不判断越界和重叠。 */
function parseStoredItems(stored: unknown): LauncherLayoutItem[] {
    if (!isStoredLayout(stored)) return [];
    const out: LauncherLayoutItem[] = [];
    for (const raw of stored.items) {
        if (!raw || typeof raw !== 'object') continue;
        const { id, page, col, row } = raw as Record<string, unknown>;
        if (typeof id !== 'string' || !id || !isGridNumber(page) || !isGridNumber(col) || !isGridNumber(row)) continue;
        out.push({ id, page, col, row });
    }
    return out;
}

// ---- 推出 / 排布 / 归一化 ----

/**
 * 没存过竖屏布局时，按旧字段推出跟原来版式一样的排布。
 *
 * appOrder 是已归一化的非底栏 App 顺序（normalizeAppOrder 的结果），每 8 个一组对应原来的第 1、2、3… 页；
 * widgets 是当前可用的组件（availableLauncherWidgets 的结果）。没有条目的页会被去掉。
 */
export function deriveLegacyPortraitLayout(appOrder: readonly string[], pinwheelOrder: unknown, widgets: Iterable<string>): LauncherLayout {
    const has = new Set(widgets);
    const groups: string[][] = [];
    for (let i = 0; i < appOrder.length; i += 8) groups.push(appOrder.slice(i, i + 8));
    const items: LauncherLayoutItem[] = [];
    const add = (id: string, page: number, col: number, row: number) => { if (isLauncherWidgetId(id) ? has.has(id) : true) items.push({ id, page, col, row }); };
    // 一组 App 从 startRow 起铺满 4 列
    const addGroup = (apps: readonly string[] | undefined, page: number, startRow: number) => {
        (apps || []).forEach((id, i) => add(id, page, i % 4, startRow + Math.floor(i / 4)));
    };

    // 第 0 页：时钟、角色卡、第 1 组 App（第 3、4 行），第 5 行空着
    add(LAUNCHER_WIDGET.clock, 0, 0, 0);
    add(LAUNCHER_WIDGET.character, 0, 0, 2);
    addGroup(groups[0], 0, 3);

    // 第 1 页：日程卡 + 四个 2×2 大格；不可用的音乐 / 方图不占位，后面的往前补
    add(LAUNCHER_WIDGET.schedule, 1, 0, 0);
    const bigCells = [[0, 2], [2, 2], [0, 4], [2, 4]];
    const group2 = groups[1] || [];
    const cells = normalizePinwheelOrder(pinwheelOrder).filter(cell =>
        cell === 'music' ? has.has(LAUNCHER_WIDGET.music) : cell === 'image' ? has.has(LAUNCHER_WIDGET.image) : true);
    cells.forEach((cell, i) => {
        const [col, row] = bigCells[i];
        if (cell === 'music') add(LAUNCHER_WIDGET.music, 1, col, row);
        else if (cell === 'image') add(LAUNCHER_WIDGET.image, 1, col, row);
        else (cell === 'appsA' ? group2.slice(0, 4) : group2.slice(4, 8)).forEach((id, j) => add(id, 1, col + (j % 2), row + Math.floor(j / 2)));
    });

    // 第 2 页：左上 / 右上方图，下面宽图，再下面第 3 组 App
    const hasTop = has.has(LAUNCHER_WIDGET.imageTL) || has.has(LAUNCHER_WIDGET.imageTR);
    add(LAUNCHER_WIDGET.imageTL, 2, 0, 0);
    add(LAUNCHER_WIDGET.imageTR, 2, 2, 0);
    const wideRow = hasTop ? 2 : 0;
    add(LAUNCHER_WIDGET.imageWide, 2, 0, wideRow);
    addGroup(groups[2], 2, wideRow + (has.has(LAUNCHER_WIDGET.imageWide) ? 2 : 0));

    // 第 3 页起：每组 8 个占第 0、1 行
    const plainGroups = groups.slice(3);
    plainGroups.forEach((apps, i) => addGroup(apps, 3 + i, 0));

    // 最后单独一页：日历
    add(LAUNCHER_WIDGET.calendar, 3 + plainGroups.length, 0, 0);
    return compactLayoutPages({ items });
}

/** 流式排布：按 ids 顺序逐个放到「从第 0 页起、行优先、第一个放得下」的位置，页不够就加页。重复 id 只放第一次。 */
export function flowLayout(ids: readonly string[], orientation: LauncherOrientation): LauncherLayout {
    const occ: Occupancy = new Set();
    const items: LauncherLayoutItem[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        place(occ, items, firstFit(occ, id, orientation), orientation);
    }
    return { items };
}

/**
 * 把存储值变成可渲染的布局。
 *
 * 按存储顺序，可用、不越界、不与已放下条目重叠的保留原位；其余可用 id（越界、重叠、重复、形状不对被丢掉的，
 * 以及存储里没有的）依次补到第一个放得下的位置：先按存储顺序，再按 availableIds 顺序。
 * 当前不可用的 id 不出现在结果里（保存时由 mergeLayoutForSave 放回去）。结果没有空页。
 */
export function normalizeLauncherLayout(stored: unknown, orientation: LauncherOrientation, availableIds: readonly string[]): LauncherLayout {
    const available = new Set(availableIds);
    const parsed = parseStoredItems(stored);
    const occ: Occupancy = new Set();
    const items: LauncherLayoutItem[] = [];
    const placed = new Set<string>();
    for (const item of parsed) {
        if (!available.has(item.id) || placed.has(item.id) || !inBounds(item, orientation)) continue;
        const cells = rectCells(item, orientation);
        if (!isFree(occ, cells)) continue;
        place(occ, items, item, orientation);
        placed.add(item.id);
    }
    for (const id of [...parsed.map(item => item.id), ...availableIds]) {
        if (!available.has(id) || placed.has(id)) continue;
        place(occ, items, firstFit(occ, id, orientation), orientation);
        placed.add(id);
    }
    return compactLayoutPages({ items });
}

/**
 * 整理模式里把 id 拖到 target（左上角格子）。放不下返回 null，界面据此弹回。不去空页，整理过程中页号保持稳定。
 *
 * 1. 越界返回 null；目标页号最多是「当前最大页号 + 1」（拖到末尾新的一页）。
 * 2. 目标位置除了自己没有别的条目：直接移过去。
 * 3. 被压到的条目全部完整落在目标矩形里，且目标矩形与自己原来的矩形不相交（或不在同一页）：互换，
 *    那些条目保持相对位置整体平移到自己原来的矩形里。图标换图标、4×2 卡换 8 个图标都走这条。
 * 4. 其余情况返回 null。
 */
export function moveLayoutItem(
    layout: LauncherLayout,
    id: string,
    target: { page: number; col: number; row: number },
    orientation: LauncherOrientation,
): LauncherLayout | null {
    const source = layout.items.find(item => item.id === id);
    if (!source) return null;
    const moved: LauncherLayoutItem = { id, page: target.page, col: target.col, row: target.row };
    if (![moved.page, moved.col, moved.row].every(Number.isInteger) || !inBounds(moved, orientation)) return null;
    if (moved.page > layoutPageCount(layout)) return null;

    const targetCells = new Set(rectCells(moved, orientation));
    const sourceCells = new Set(rectCells(source, orientation));
    const others = layout.items.filter(item => item.id !== id);
    const hit = others.filter(item => rectCells(item, orientation).some(cell => targetCells.has(cell)));
    const replace = (changes: Map<string, LauncherLayoutItem>) => ({ items: layout.items.map(item => changes.get(item.id) || item) });

    if (!hit.length) return replace(new Map([[id, moved]]));

    const allInside = hit.every(item => rectCells(item, orientation).every(cell => targetCells.has(cell)));
    const overlapsSource = [...targetCells].some(cell => sourceCells.has(cell));
    if (!allInside || overlapsSource) return null;

    const changes = new Map<string, LauncherLayoutItem>([[id, moved]]);
    for (const item of hit) {
        changes.set(item.id, {
            id: item.id,
            page: source.page,
            col: item.col - moved.col + source.col,
            row: item.row - moved.row + source.row,
        });
    }
    return replace(changes);
}

/**
 * 保存时的布局：编辑后看得见的条目 + 存储里当前不可用的条目（原样保留坐标）。
 * 用于 iOS 包里没有的小红书两个 App、开发模式外看不见的开发 App：保存后回到能看见它们的环境，还在原来的格子上。
 * 不可用的条目排在前面，回到能看见它们的环境时优先占回原位，被它们压到的条目由 normalizeLauncherLayout 补到空位。
 */
export function mergeLayoutForSave(edited: LauncherLayout, stored: unknown, availableIds: readonly string[]): LauncherLayout {
    const available = new Set(availableIds);
    const editedIds = new Set(edited.items.map(item => item.id));
    const seen = new Set<string>();
    const hidden = parseStoredItems(stored).filter(item => {
        if (available.has(item.id) || editedIds.has(item.id) || seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
    });
    return { items: [...hidden, ...edited.items.map(item => ({ ...item }))] };
}

/**
 * 退出整理模式时的保存值：先合并看不见的条目，再对合并结果整体去空页。
 * 顺序不能反过来：先只对看得见的条目去空页的话，看不见的条目还带着旧页号，跟原来的邻居错开一页。
 * 只含看不见条目的页会留在存储里，读取时 normalizeLauncherLayout 会再去一次空页。
 */
export function finalizeLayoutForSave(edited: LauncherLayout, stored: unknown, availableIds: readonly string[]): LauncherLayout {
    return compactLayoutPages(mergeLayoutForSave(edited, stored, availableIds));
}

/**
 * 去空页之后，原来停在 page 这一页的人应该落到第几页：page 之前有几个非空页就是几，
 * 再夹到最后一页（page 本身为空时，比如整理模式末尾那页空页，也落在这个范围里）。
 */
export function pageIndexAfterCompact(layout: LauncherLayout, page: number): number {
    const pages = new Set(layout.items.map(item => item.page));
    const before = [...pages].filter(p => p < page).length;
    return Math.max(0, Math.min(before, pages.size - 1));
}

/** 布局里的 App（不含 widget:）按阅读顺序列出，用来同步旧字段 launcherAppOrder。 */
export function layoutAppOrder(layout: LauncherLayout): string[] {
    return readingOrder(layout.items).map(item => item.id).filter(id => !isLauncherWidgetId(id));
}

/** 网格在屏幕上的位置和尺寸（getBoundingClientRect + 计算后的 column-gap / row-gap）。 */
export interface LauncherGridRect {
    left: number;
    top: number;
    width: number;
    height: number;
    cols: number;
    rows: number;
    colGap: number;
    rowGap: number;
}

/**
 * 拖动时把「被拖条目的左上角」（指针位置减去抓取偏移）换算成最近的左上角格子。
 * 结果夹在网格内，保证 size 大小的条目放得下；放不放得下（有没有被占）由 moveLayoutItem 判断。
 */
export function gridCellFromPoint(point: { x: number; y: number }, grid: LauncherGridRect, size: { w: number; h: number }): { col: number; row: number } {
    const pitchX = (grid.width - grid.colGap * (grid.cols - 1)) / grid.cols + grid.colGap;
    const pitchY = (grid.height - grid.rowGap * (grid.rows - 1)) / grid.rows + grid.rowGap;
    const clamp = (value: number, max: number) => Math.max(0, Math.min(max, value));
    return {
        col: clamp(Math.round((point.x - grid.left) / pitchX), grid.cols - size.w),
        row: clamp(Math.round((point.y - grid.top) / pitchY), grid.rows - size.h),
    };
}

/**
 * 写主题前调用：updates 带 launcherAppOrder 却不带 launcherLayouts 时，把 launcherLayouts 清掉。
 * 恢复不含坐标布局的旧备份走 updateTheme(data.theme)，这时应让备份里的图标顺序生效，
 * 而不是被本机已有的坐标布局盖住；桌面自己保存竖屏布局时两个键总是一起传，不受影响。
 */
export function resetLayoutsForLegacyOrder<T extends Partial<OSTheme>>(updates: T): T {
    if (!('launcherAppOrder' in updates) || 'launcherLayouts' in updates) return updates;
    return { ...updates, launcherLayouts: undefined };
}

/**
 * 一次整理模式里发生过什么，只记「有没有」，不记次数、id 和坐标。
 * 进入整理时清零，点「完成」时交给 launcherEditAnalytics 汇总成一条使用统计（docs/analytics.md「桌面」）。
 */
export interface LauncherEditTally {
    movedApp: boolean;
    movedWidget: boolean;
    movedDock: boolean;
    /** 在竖屏 / 横屏下成功放下过网格条目 */
    movedPortrait: boolean;
    movedLandscape: boolean;
    /** 拖动后松手，落点放不下（虚线框是红的） */
    blocked: boolean;
    /** 拖动后松手在分页区以外（比如底栏上） */
    outside: boolean;
}

export const emptyLauncherEditTally = (): LauncherEditTally => ({
    movedApp: false, movedWidget: false, movedDock: false,
    movedPortrait: false, movedLandscape: false, blocked: false, outside: false,
});

/** 「完成桌面整理」的属性：每个值都是这里写死的字面量。 */
export function launcherEditAnalytics(tally: LauncherEditTally, orientation: LauncherOrientation): Record<string, string> {
    const moved = tally.movedApp || tally.movedWidget || tally.movedDock;
    const content = tally.movedApp && tally.movedWidget ? '图标和组件' : tally.movedApp ? '图标' : tally.movedWidget ? '组件' : '无';
    // 方向看网格条目是在哪个方向下放下的；没放下过网格条目时报点「完成」那一刻的方向
    const direction = tally.movedPortrait && tally.movedLandscape ? '两个方向'
        : tally.movedLandscape ? '横屏'
        : tally.movedPortrait ? '竖屏'
        : orientation === 'landscape' ? '横屏' : '竖屏';
    return {
        结果: moved ? '挪过' : '没挪',
        内容: content,
        底栏: tally.movedDock ? '动过' : '没动',
        方向: direction,
        // 两种都遇到过时报「放不下」：那是摆放规则本身拦下的，网格外松手多半是用户自己放弃
        弹回: tally.blocked ? '放不下' : tally.outside ? '落在网格外' : '无',
    };
}

export type LauncherLayoutThemeFields = LauncherWidgetThemeFields & Pick<OSTheme, 'launcherLayouts' | 'launcherAppOrder' | 'launcherPinwheelOrder'>;

/**
 * 总入口：给出某个方向的可渲染布局，以及这个方向是不是用户亲手存过的（customized）。
 *
 * gridAppIds 是当前可用的非底栏 App id（顺序同 INSTALLED_APPS）。
 * 竖屏：存过就归一化存储值，没存过就从旧字段推。横屏：存过就归一化，没存过就把竖屏结果按阅读顺序流式排布。
 */
export function resolveLauncherLayout(
    theme: LauncherLayoutThemeFields,
    orientation: LauncherOrientation,
    gridAppIds: readonly string[],
): { layout: LauncherLayout; customized: boolean } {
    const widgets = availableLauncherWidgets(theme);
    const appOrder = normalizeAppOrder(theme.launcherAppOrder, gridAppIds);
    // 组件排在 App 前面：一次补进多个缺失条目时，大块先占位，图标再填缝
    const availableIds = [...widgets, ...appOrder];
    const stored = theme.launcherLayouts?.[orientation];
    if (isStoredLayout(stored)) return { layout: normalizeLauncherLayout(stored, orientation, availableIds), customized: true };

    const portrait = orientation === 'landscape' && isStoredLayout(theme.launcherLayouts?.portrait)
        ? normalizeLauncherLayout(theme.launcherLayouts!.portrait, 'portrait', availableIds)
        : deriveLegacyPortraitLayout(appOrder, theme.launcherPinwheelOrder, widgets);
    if (orientation === 'portrait') return { layout: portrait, customized: false };
    return { layout: flowLayout(readingOrder(portrait.items).map(item => item.id), 'landscape'), customized: false };
}
