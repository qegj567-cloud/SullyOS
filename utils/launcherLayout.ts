/**
 * 默认桌面（apps/Launcher.tsx）的坐标网格布局模型，只有纯函数。
 *
 * - 每个方向一张网格：竖屏 4 列 × 6 行，横屏 8 列 × 4 行，可以有很多页。
 * - 条目是一个字符串 id：App 用 AppID 的值，组件用 `widget:` 前缀的 id（种类和尺寸表在 launcherWidgetKinds.ts）。
 * - 存储形状是 OSTheme.launcherLayouts.{portrait,landscape}，每条存左上角格子；组件选了非默认尺寸时另存 w / h。底栏（Dock）不在这里。
 * - resolveLauncherLayout 给出的布局是自描述的：每个组件条目都带 w / h，拖动、互换、找空位只看条目自己。
 * - 某个方向没存过时每次渲染实时推出来，不写回：竖屏按旧的「图标顺序 + 风车顺序」复现原来的排布，横屏按竖屏的阅读顺序流式排。
 */
import type { LauncherLayout, LauncherLayoutItem, LauncherWidgetInstance, OSTheme } from '../types';
import {
    BUILTIN_WIDGET_KINDS,
    LAUNCHER_GRID,
    isDefaultWidgetInstance,
    launcherWidgetKinds,
    newWidgetInstanceId,
    widgetKindDef,
    widgetKindOf,
    widgetSizesFor,
    type AppWidgetKindTable,
    type LauncherOrientation,
    type LauncherWidgetKind,
    type WidgetField,
    type WidgetSize,
} from './launcherWidgetKinds';
import { parseCustomAppWidgetKind } from './customApps/widgets';
import { isInWidgetGallery, widgetReservesCaption } from './launcherWidgetGallery';

export type { LauncherLayout, LauncherLayoutItem, LauncherOrientation };
export { LAUNCHER_GRID };

/** 组件种类表（launcherWidgetKinds 的结果），归一化、流式排布和保存时按它查每种组件的可选尺寸。 */
export type LauncherWidgetKindTable = Readonly<Record<string, LauncherWidgetKind>>;

/** 默认实例的组件 id。imageTL / imageTR / imageWide 对应 launcherWidgets 的 tl / tr / wide 槽位。 */
export const LAUNCHER_WIDGET = {
    clock: 'widget:clock',
    character: 'widget:character',
    schedule: 'widget:schedule',
    music: 'widget:music',
    imageTL: 'widget:imageTL',
    imageTR: 'widget:imageTR',
    imageWide: 'widget:imageWide',
    calendar: 'widget:calendar',
} as const;

/** 有「默认实例」的组件：只有这八个 id 会按开关、槽位自动出现在桌面上，其余种类只以 `#` 实例存在。 */
const DEFAULT_INSTANCE_IDS: ReadonlySet<string> = new Set(Object.values(LAUNCHER_WIDGET));

export const isLauncherWidgetId = (id: string): boolean => id.startsWith('widget:');

/** 自定义 App 的条目 id 是这个前缀加包标识（docs/custom-apps.md「桌面图标」），布局里按 1 × 1 的 App 图标处理。 */
export const CUSTOM_APP_ENTRY_PREFIX = 'capp:';
export const isCustomAppEntryId = (id: unknown): boolean => typeof id === 'string' && id.startsWith(CUSTOM_APP_ENTRY_PREFIX);
/** 自定义 App 自带的组件实例：`widget:capp:<包标识>:<组件 id>#<后缀>`（docs/custom-apps.md「桌面组件」）。 */
export const isCustomAppWidgetEntryId = (id: unknown): boolean => typeof id === 'string' && id.startsWith(`widget:${CUSTOM_APP_ENTRY_PREFIX}`);

/**
 * 第二页「风车」四个大格的默认顺序。image 格原来放方图，方图并入照片组件后只在迁移落盘时放迁出来的照片实例
 * （deriveLegacyPortraitLayout 的 squareImageId），平时这一格不占位。
 */
export const DEFAULT_PINWHEEL_ORDER = ['music', 'appsA', 'appsB', 'image'] as const;
export type LauncherPinwheelCell = typeof DEFAULT_PINWHEEL_ORDER[number];

// ---- 尺寸 ----

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

/** 条目占几格（宽 × 高）：带合法 w / h 就用它，否则 1 × 1（App 和不认识的 id）。resolveLauncherLayout 的结果里组件都带 w / h。 */
export function itemSize(item: { w?: number; h?: number }): WidgetSize {
    return isPositiveInt(item.w) && isPositiveInt(item.h) ? { w: item.w, h: item.h } : { w: 1, h: 1 };
}

/** id 在这个方向下可选的尺寸（第一个是默认）；不是组件或种类不认识时返回 null，按 1 × 1 的图标处理。 */
function sizesForId(id: string, orientation: LauncherOrientation, kinds: LauncherWidgetKindTable): WidgetSize[] | null {
    const def = widgetKindDef(kinds, id);
    const sizes = def ? widgetSizesFor(def, orientation) : [];
    return sizes.length ? sizes : null;
}

/** 只带坐标、w / h 两个都合法时才带上尺寸的条目副本。字段顺序固定为 id、page、col、row，存出去的 JSON 才跟没有尺寸字段时逐字节一致。 */
function positioned(item: { id: string; w?: number; h?: number }, page: number, col: number, row: number): LauncherLayoutItem {
    return isPositiveInt(item.w) && isPositiveInt(item.h) ? { id: item.id, page, col, row, w: item.w, h: item.h } : { id: item.id, page, col, row };
}

/** 按种类表定尺寸：组件的 w / h 在这个方向的可选列表里就保留，否则用默认尺寸；App 和不认识的组件不带 w / h。 */
function sizedItem(item: LauncherLayoutItem, orientation: LauncherOrientation, kinds: LauncherWidgetKindTable): LauncherLayoutItem {
    const { id, page, col, row } = item;
    const options = sizesForId(id, orientation, kinds);
    if (!options) return { id, page, col, row };
    const chosen = options.find(size => size.w === item.w && size.h === item.h) || options[0];
    return { id, page, col, row, w: chosen.w, h: chosen.h };
}

// ---- 可用性 ----

export type LauncherWidgetThemeFields = Pick<OSTheme,
    'launcherMusicVisible' | 'launcherWidgets'
    | 'launcherRemovedWidgets' | 'launcherWidgetInstances' | 'launcherCustomWidgets'>;

/** 主题里的实例表；不是普通对象时当作空表。 */
const instancesOf = (value: unknown): Record<string, LauncherWidgetInstance> =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, LauncherWidgetInstance> : {};

const stringList = (value: unknown): string[] => Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

/**
 * 当前可用的组件 id。
 *
 * 默认实例：时钟、角色、日程、日历恒可用；音乐看可见性开关（未设置视为开）；三张装饰图看对应槽位有没有图；
 * 再去掉 launcherRemovedWidgets 里列出的。之后接上 launcherWidgetInstances 里带 `#`、种类认识的实例，按对象键顺序。
 * 种类不认识的实例（别的构建带来的）不算可用，照「看不见的条目」处理：不渲染，保存时原样带回。
 * appWidgets 是已装、能打开的自定义 App 的组件种类；没传时这类实例同样按种类不认识处理。
 */
export function availableLauncherWidgets(theme: LauncherWidgetThemeFields, appWidgets?: AppWidgetKindTable): string[] {
    const slots = theme.launcherWidgets || {};
    const defaults: string[] = [LAUNCHER_WIDGET.clock, LAUNCHER_WIDGET.character, LAUNCHER_WIDGET.schedule];
    if (theme.launcherMusicVisible !== false) defaults.push(LAUNCHER_WIDGET.music);
    if (slots.tl) defaults.push(LAUNCHER_WIDGET.imageTL);
    if (slots.tr) defaults.push(LAUNCHER_WIDGET.imageTR);
    if (slots.wide) defaults.push(LAUNCHER_WIDGET.imageWide);
    defaults.push(LAUNCHER_WIDGET.calendar);
    const removed = new Set(stringList(theme.launcherRemovedWidgets));
    const kinds = launcherWidgetKinds(theme, appWidgets);
    const instances = Object.keys(instancesOf(theme.launcherWidgetInstances))
        .filter(id => !isDefaultWidgetInstance(id) && !!widgetKindDef(kinds, id));
    return [...defaults.filter(id => !removed.has(id)), ...instances];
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

function rectCells(item: LauncherLayoutItem): string[] {
    const { w, h } = itemSize(item);
    const cells: string[] = [];
    for (let r = item.row; r < item.row + h; r++) for (let c = item.col; c < item.col + w; c++) cells.push(cellKey(item.page, c, r));
    return cells;
}

function inBounds(item: LauncherLayoutItem, orientation: LauncherOrientation): boolean {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const { w, h } = itemSize(item);
    return item.page >= 0 && item.col >= 0 && item.row >= 0 && item.col + w <= cols && item.row + h <= rows;
}

const isFree = (occ: Occupancy, cells: string[]) => cells.every(cell => !occ.has(cell));

const occupancyOf = (items: readonly LauncherLayoutItem[]): Occupancy => new Set(items.flatMap(rectCells));

/**
 * 从 startPage 页起、行优先，找第一个放得下 item 的左上角；页不够就落到新的一页。
 * 调用方保证 item 的尺寸不超过这个方向的一页（否则永远找不到位置）。
 */
function firstFit(occ: Occupancy, item: { id: string; w?: number; h?: number }, orientation: LauncherOrientation, startPage = 0): LauncherLayoutItem {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const { w, h } = itemSize(item);
    for (let page = startPage; ; page++) {
        for (let row = 0; row + h <= rows; row++) {
            for (let col = 0; col + w <= cols; col++) {
                const candidate = positioned(item, page, col, row);
                if (isFree(occ, rectCells(candidate))) return candidate;
            }
        }
    }
}

function place(occ: Occupancy, out: LauncherLayoutItem[], item: LauncherLayoutItem) {
    for (const cell of rectCells(item)) occ.add(cell);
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
export function isStoredLayout(stored: unknown): stored is { items: unknown[] } {
    return !!stored && typeof stored === 'object' && Array.isArray((stored as { items?: unknown }).items);
}

/**
 * 把存储值里形状合法的条目挑出来（id 是字符串、坐标是非负整数），其余丢弃；w / h 两个都是正整数时一起读进来。
 * 不判断越界、重叠，也不判断尺寸是否可选。
 */
function parseStoredItems(stored: unknown): LauncherLayoutItem[] {
    if (!isStoredLayout(stored)) return [];
    const out: LauncherLayoutItem[] = [];
    for (const raw of stored.items) {
        if (!raw || typeof raw !== 'object') continue;
        const { id, page, col, row, w, h } = raw as Record<string, unknown>;
        if (typeof id !== 'string' || !id || !isGridNumber(page) || !isGridNumber(col) || !isGridNumber(row)) continue;
        out.push(positioned({ id, w: w as number, h: h as number }, page, col, row));
    }
    return out;
}

// ---- 推出 / 排布 / 归一化 ----

/**
 * 没存过竖屏布局时，按旧字段推出跟原来版式一样的排布。只摆内置的默认实例，组件带内置表里的默认尺寸。
 *
 * appOrder 是已归一化的非底栏 App 顺序（normalizeAppOrder 的结果），每 8 个一组对应原来的第 1、2、3… 页；
 * widgets 是当前可用的组件（availableLauncherWidgets 的结果）。没有条目的页会被去掉。
 * squareImageId 是从方图迁出来的照片实例，只在迁移落盘时传，放在风车的 image 格；不传时这一格不占位。
 */
export function deriveLegacyPortraitLayout(appOrder: readonly string[], pinwheelOrder: unknown, widgets: Iterable<string>, squareImageId?: string): LauncherLayout {
    const has = new Set(widgets);
    const groups: string[][] = [];
    for (let i = 0; i < appOrder.length; i += 8) groups.push(appOrder.slice(i, i + 8));
    const items: LauncherLayoutItem[] = [];
    const add = (id: string, page: number, col: number, row: number) => {
        if (isLauncherWidgetId(id) ? has.has(id) : true) items.push(sizedItem({ id, page, col, row }, 'portrait', BUILTIN_WIDGET_KINDS));
    };
    // 一组 App 从 startRow 起铺满 4 列
    const addGroup = (apps: readonly string[] | undefined, page: number, startRow: number) => {
        (apps || []).forEach((id, i) => add(id, page, i % 4, startRow + Math.floor(i / 4)));
    };

    // 第 0 页：时钟、角色卡、第 1 组 App（第 3、4 行），第 5 行空着
    add(LAUNCHER_WIDGET.clock, 0, 0, 0);
    add(LAUNCHER_WIDGET.character, 0, 0, 2);
    addGroup(groups[0], 0, 3);

    // 第 1 页：日程卡 + 四个 2×2 大格；不可用的音乐 / 方图格不占位，后面的往前补
    add(LAUNCHER_WIDGET.schedule, 1, 0, 0);
    const bigCells = [[0, 2], [2, 2], [0, 4], [2, 4]];
    const group2 = groups[1] || [];
    const cells = normalizePinwheelOrder(pinwheelOrder).filter(cell =>
        cell === 'music' ? has.has(LAUNCHER_WIDGET.music) : cell === 'image' ? !!squareImageId && has.has(squareImageId) : true);
    cells.forEach((cell, i) => {
        const [col, row] = bigCells[i];
        if (cell === 'music') add(LAUNCHER_WIDGET.music, 1, col, row);
        else if (cell === 'image') add(squareImageId!, 1, col, row);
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

/**
 * 流式排布：按 items 顺序逐个放到「从第 0 页起、行优先、第一个放得下」的位置，页不够就加页。重复 id 只放第一次。
 * 条目自带的尺寸在这个方向可选就沿用，否则用这个方向的默认尺寸（竖屏 4×6 的月历到横屏变 4×4）；坐标被忽略。
 */
export function flowLayout(
    items: readonly { id: string; w?: number; h?: number }[],
    orientation: LauncherOrientation,
    kinds: LauncherWidgetKindTable,
): LauncherLayout {
    const occ: Occupancy = new Set();
    const out: LauncherLayoutItem[] = [];
    const seen = new Set<string>();
    for (const item of items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        place(occ, out, firstFit(occ, sizedItem(positioned(item, 0, 0, 0), orientation, kinds), orientation));
    }
    return { items: out };
}

/**
 * 把存储值变成可渲染的布局。
 *
 * 按存储顺序，可用、不越界、不与已放下条目重叠的保留原位；其余可用 id（越界、重叠、重复、形状不对被丢掉的，
 * 以及存储里没有的）依次补到第一个放得下的位置：先按存储顺序，再按 availableIds 顺序。
 * 组件条目的 w / h 不在这个方向的可选尺寸里（或没写）时按默认尺寸；结果里每个组件条目都带 w / h，App 条目不带。
 * 当前不可用的 id 不出现在结果里（保存时由 mergeLayoutForSave 放回去）。结果没有空页。
 */
export function normalizeLauncherLayout(
    stored: unknown,
    orientation: LauncherOrientation,
    availableIds: readonly string[],
    kinds: LauncherWidgetKindTable,
): LauncherLayout {
    const available = new Set(availableIds);
    const parsed = parseStoredItems(stored).map(item => sizedItem(item, orientation, kinds));
    const occ: Occupancy = new Set();
    const items: LauncherLayoutItem[] = [];
    const placed = new Set<string>();
    for (const item of parsed) {
        if (!available.has(item.id) || placed.has(item.id) || !inBounds(item, orientation)) continue;
        if (!isFree(occ, rectCells(item))) continue;
        place(occ, items, item);
        placed.add(item.id);
    }
    const missing = availableIds.map(id => sizedItem({ id, page: 0, col: 0, row: 0 }, orientation, kinds));
    for (const item of [...parsed, ...missing]) {
        if (!available.has(item.id) || placed.has(item.id)) continue;
        place(occ, items, firstFit(occ, item, orientation));
        placed.add(item.id);
    }
    return compactLayoutPages({ items });
}

/**
 * 整理模式里把 id 拖到 target（左上角格子）。放不下返回 null，界面据此弹回。不去空页，整理过程中页号保持稳定。
 * 被拖的条目和被换位的条目都带着自己的 w / h 走。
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
    if (![target.page, target.col, target.row].every(Number.isInteger)) return null;
    const moved = positioned(source, target.page, target.col, target.row);
    if (!inBounds(moved, orientation) || moved.page > layoutPageCount(layout)) return null;

    const targetCells = new Set(rectCells(moved));
    const sourceCells = new Set(rectCells(source));
    const others = layout.items.filter(item => item.id !== id);
    const hit = others.filter(item => rectCells(item).some(cell => targetCells.has(cell)));
    const replace = (changes: Map<string, LauncherLayoutItem>) => ({ items: layout.items.map(item => changes.get(item.id) || item) });

    if (!hit.length) return replace(new Map([[id, moved]]));

    const allInside = hit.every(item => rectCells(item).every(cell => targetCells.has(cell)));
    const overlapsSource = [...targetCells].some(cell => sourceCells.has(cell));
    if (!allInside || overlapsSource) return null;

    const changes = new Map<string, LauncherLayoutItem>([[id, moved]]);
    for (const item of hit) {
        changes.set(item.id, positioned(item, source.page, item.col - moved.col + source.col, item.row - moved.row + source.row));
    }
    return replace(changes);
}

/**
 * 把一个还没有坐标的条目加进布局：从 preferPage 页起、行优先找第一个放得下的位置，本页放不下就往后找，都没有就开新页。
 * id 已经在布局里，或者尺寸比一页还大时，原样返回。
 */
export function addLayoutItem(
    layout: LauncherLayout,
    item: { id: string; w: number; h: number },
    orientation: LauncherOrientation,
    preferPage: number,
): LauncherLayout {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const { w, h } = itemSize(item);
    if (w > cols || h > rows || layout.items.some(other => other.id === item.id)) return layout;
    // 起始页夹在「已有页 + 末尾新开的一页」之内，不跳着开页
    const start = Number.isInteger(preferPage) ? Math.max(0, Math.min(preferPage, layoutPageCount(layout))) : 0;
    return { items: [...layout.items, firstFit(occupancyOf(layout.items), item, orientation, start)] };
}

/**
 * 给条目换尺寸。左上角不动能放下（不越界、不压别人）就原地变；否则在同一页里行优先找第一个放得下的位置；
 * 同一页放不下、条目不存在或尺寸不是正整数时返回 null。是否是该组件的可选尺寸由调用方保证。
 */
export function resizeLayoutItem(
    layout: LauncherLayout,
    id: string,
    size: WidgetSize,
    orientation: LauncherOrientation,
): LauncherLayout | null {
    const source = layout.items.find(item => item.id === id);
    if (!source || !isPositiveInt(size.w) || !isPositiveInt(size.h)) return null;
    const occ = occupancyOf(layout.items.filter(item => item.id !== id));
    const fits = (item: LauncherLayoutItem) => inBounds(item, orientation) && isFree(occ, rectCells(item));
    const at = (col: number, row: number): LauncherLayoutItem => ({ id, page: source.page, col, row, w: size.w, h: size.h });
    const replace = (next: LauncherLayoutItem) => ({ items: layout.items.map(item => item.id === id ? next : item) });

    const inPlace = at(source.col, source.row);
    if (fits(inPlace)) return replace(inPlace);
    const { cols, rows } = LAUNCHER_GRID[orientation];
    for (let row = 0; row + size.h <= rows; row++) {
        for (let col = 0; col + size.w <= cols; col++) {
            const candidate = at(col, row);
            if (fits(candidate)) return replace(candidate);
        }
    }
    return null;
}

/** 从布局里拿掉一个条目。 */
export function removeLayoutItem(layout: LauncherLayout, id: string): LauncherLayout {
    return { items: layout.items.filter(item => item.id !== id) };
}

/** 底栏最多放几个 App。 */
export const DOCK_CAPACITY = 4;

/**
 * 底栏上显示的 App。存过 launcherDockOrder 就照存的来：可以少于 4 个甚至一个不剩；存着的 App 在这里看不见时
 * 不显示也不占位，但留在存储里（保存时由 keepHiddenEntries 放回原位）。没存过用默认的几个。
 * 超出容量的只显示前几个，多出来的回到网格。
 */
export function resolveDockApps(saved: unknown, defaults: readonly string[], availableApps: readonly string[]): string[] {
    const available = new Set(availableApps);
    const list: readonly unknown[] = Array.isArray(saved) ? saved : defaults;
    return list
        .filter((id, index): id is string => typeof id === 'string' && available.has(id) && list.indexOf(id) === index)
        .slice(0, DOCK_CAPACITY);
}

/**
 * 网格上的 App 拖进底栏。底栏没满时插到 index；满了要指定 swapWith，被换下来的 App 回到被拖 App 原来的格子。
 * 拖的不是网格里的 App、或者满了却没指定能换的底栏图标时返回 null。
 */
export function moveAppToDock(
    layout: LauncherLayout,
    dock: readonly string[],
    id: string,
    drop: { index: number } | { swapWith: string },
): { layout: LauncherLayout; dock: string[] } | null {
    const source = layout.items.find(item => item.id === id);
    if (!source || isLauncherWidgetId(id) || dock.includes(id)) return null;
    if ('swapWith' in drop) {
        const at = dock.indexOf(drop.swapWith);
        if (at < 0) return null;
        const back = positioned({ id: drop.swapWith }, source.page, source.col, source.row);
        return {
            layout: { items: layout.items.map(item => item.id === id ? back : item) },
            dock: dock.map(other => other === drop.swapWith ? id : other),
        };
    }
    if (dock.length >= DOCK_CAPACITY || !Number.isInteger(drop.index)) return null;
    const next = [...dock];
    next.splice(Math.max(0, Math.min(drop.index, dock.length)), 0, id);
    return { layout: removeLayoutItem(layout, id), dock: next };
}

/**
 * 底栏的 App 拖到网格 target。目标格空着就放下；压着一个 App 图标就互换，那个图标进底栏、顶替被拖 App 的位置。
 * 压到组件、越界、跳着开页（页号超过「最大页号 + 1」）时返回 null。
 */
export function moveAppFromDock(
    layout: LauncherLayout,
    dock: readonly string[],
    id: string,
    target: { page: number; col: number; row: number },
    orientation: LauncherOrientation,
): { layout: LauncherLayout; dock: string[] } | null {
    if (!dock.includes(id) || layout.items.some(item => item.id === id)) return null;
    if (![target.page, target.col, target.row].every(Number.isInteger)) return null;
    const placed = positioned({ id }, target.page, target.col, target.row);
    if (!inBounds(placed, orientation) || placed.page > layoutPageCount(layout)) return null;
    const [cell] = rectCells(placed);
    const hit = layout.items.find(item => rectCells(item).includes(cell));
    if (!hit) return { layout: { items: [...layout.items, placed] }, dock: dock.filter(other => other !== id) };
    if (isLauncherWidgetId(hit.id)) return null;
    return {
        layout: { items: layout.items.map(item => item === hit ? placed : item) },
        dock: dock.map(other => other === id ? hit.id : other),
    };
}

/** 拖动途中预演时画什么。slot 是在底栏里的先后，-1 是正被拖出底栏；gap 是给拖进来的 App 留的空位，-1 是没有。 */
export type DragPreview = { layout: LauncherLayout; dock: { id: string; slot: number }[]; gap: number };

/**
 * 把「现在松手会变成的样子」换成拖动途中画的样子：其他条目让到新位置，手里那一项留在原处（桌面上它是隐藏的）。
 * 两边都保持 base 里的先后，新来的排在末尾：手指按着的元素一旦被移出或挪动 DOM，触屏会丢掉这次拖动。
 */
export function dragPreview(
    base: LauncherLayout,
    baseDock: readonly string[],
    id: string,
    next: { layout: LauncherLayout; dock: readonly string[] },
): DragPreview {
    const moved = new Map(next.layout.items.map(item => [item.id, item]));
    const known = new Set(base.items.map(item => item.id));
    return {
        layout: { items: [
            ...base.items.flatMap(item => item.id === id ? [item] : moved.get(item.id) ?? []),
            ...next.layout.items.filter(item => item.id !== id && !known.has(item.id)),
        ] },
        dock: [
            ...baseDock.filter(other => other === id || next.dock.includes(other)),
            ...next.dock.filter(other => other !== id && !baseDock.includes(other)),
        ].map(other => ({ id: other, slot: next.dock.indexOf(other) })),
        gap: baseDock.includes(id) ? -1 : next.dock.indexOf(id),
    };
}

/** 写进存储的条目形状：组件尺寸等于这个方向的默认尺寸时不写 w / h，调默认大小不需要迁移存量数据。 */
function storedForm(item: LauncherLayoutItem, orientation: LauncherOrientation, kinds: LauncherWidgetKindTable): LauncherLayoutItem {
    const base = positioned({ id: item.id }, item.page, item.col, item.row);
    const options = sizesForId(item.id, orientation, kinds);
    if (!options || !isPositiveInt(item.w) || !isPositiveInt(item.h)) return base;
    if (item.w === options[0].w && item.h === options[0].h) return base;
    return { ...base, w: item.w, h: item.h };
}

/**
 * 保存时的布局：编辑后看得见的条目 + 存储里当前不可用的条目（原样保留坐标和存着的 w / h）。
 * 用于 iOS 包里没有的小红书两个 App、开发模式外看不见的开发 App、别的构建带来的组件：保存后回到能看见它们的环境，还在原来的格子上。
 * 不可用的条目排在前面，回到能看见它们的环境时优先占回原位，被它们压到的条目由 normalizeLauncherLayout 补到空位。
 * 看得见的组件条目尺寸等于默认时不写 w / h。
 */
export function mergeLayoutForSave(
    edited: LauncherLayout,
    stored: unknown,
    availableIds: readonly string[],
    orientation: LauncherOrientation,
    kinds: LauncherWidgetKindTable,
): LauncherLayout {
    const available = new Set(availableIds);
    const editedIds = new Set(edited.items.map(item => item.id));
    const seen = new Set<string>();
    const hidden = parseStoredItems(stored).filter(item => {
        if (available.has(item.id) || editedIds.has(item.id) || seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
    });
    return { items: [...hidden, ...edited.items.map(item => storedForm(item, orientation, kinds))] };
}

/**
 * 保存时合并看不见的条目用的底稿。存过布局就用存的；没存过时存储里没有停用应用的坐标，
 * 按它们都启用推一份，否则第一次整理桌面就把原来的位置丢了（docs/builtin-app-toggle.md）。
 */
export function layoutBaseForSave(
    theme: LauncherLayoutThemeFields,
    orientation: LauncherOrientation,
    gridAppIdsWithDisabled: readonly string[],
    appWidgets?: AppWidgetKindTable,
): unknown {
    const stored = theme.launcherLayouts?.[orientation];
    return isStoredLayout(stored) ? stored : resolveLauncherLayout(theme, orientation, gridAppIdsWithDisabled, appWidgets).layout;
}

/**
 * 退出整理模式时的保存值：先合并看不见的条目，再对合并结果整体去空页。
 * 顺序不能反过来：先只对看得见的条目去空页的话，看不见的条目还带着旧页号，跟原来的邻居错开一页。
 * 只含看不见条目的页会留在存储里，读取时 normalizeLauncherLayout 会再去一次空页。
 */
export function finalizeLayoutForSave(
    edited: LauncherLayout,
    stored: unknown,
    availableIds: readonly string[],
    orientation: LauncherOrientation,
    kinds: LauncherWidgetKindTable,
): LauncherLayout {
    return compactLayoutPages(mergeLayoutForSave(edited, stored, availableIds, orientation, kinds));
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

// ---- 组件库的主题补丁 ----

export type LauncherWidgetPatchFields = LauncherWidgetThemeFields & Pick<OSTheme, 'launcherLayouts'>;

/** 两个方向存储布局里出现过的 id（形状不对的条目跳过）。 */
export function storedLayoutIds(layouts: OSTheme['launcherLayouts']): string[] {
    return (['portrait', 'landscape'] as const).flatMap(orientation => parseStoredItems(layouts?.[orientation]).map(item => item.id));
}

/** 从两个方向的存储布局里删掉 drop 判中的条目，其余条目原样保留。没有存储布局时补丁里不带这个键。 */
function layoutsPatchWithout(layouts: OSTheme['launcherLayouts'], drop: (id: string) => boolean): Pick<OSTheme, 'launcherLayouts'> | Record<string, never> {
    if (!layouts || typeof layouts !== 'object') return {};
    const next = { ...layouts };
    for (const orientation of ['portrait', 'landscape'] as const) {
        const stored: unknown = layouts[orientation];
        if (!isStoredLayout(stored)) continue;
        const items = stored.items.filter(raw => {
            const id = raw && typeof raw === 'object' ? (raw as { id?: unknown }).id : undefined;
            return !(typeof id === 'string' && drop(id));
        });
        next[orientation] = { ...stored, items } as LauncherLayout;
    }
    return { launcherLayouts: next };
}

// ---- 外观预设与自定义 App ----

const widgetConfigKeys: Record<WidgetField, readonly string[]> = {
    character: ['charId'], group: ['groupId'], image: ['image'], calendarScope: ['scope'],
    anniversary: ['anniversaryId'], anniversaryStyle: ['style', 'showAvatars'],
    sparkRefresh: ['sparkRefresh', 'sparkInterval'],
};

/**
 * 第二页只容纳组件。预设里逐层挑字段，不能把一份主题或自定义 App 清单夹在组件页里带出去。
 * 自定义 App 自带的组件也是组件，这里照样留着；往外带的时候由 withoutCustomAppWidgets 去掉。
 */
export function sanitizeHomeWidgetPage(value: unknown): OSTheme['homeWidgetPage'] {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const source = value as NonNullable<OSTheme['homeWidgetPage']>;
    const page: NonNullable<OSTheme['homeWidgetPage']> = {};
    const validId = (id: string) => /^widget:(?:[a-zA-Z0-9_-]+|custom:[a-z0-9_-]+|capp:[a-z0-9][a-z0-9.-]*:[a-z0-9_-]+)(?:#[a-zA-Z0-9_-]+)?$/.test(id);
    if (typeof source.launcherMusicVisible === 'boolean') page.launcherMusicVisible = source.launcherMusicVisible;
    if (Array.isArray(source.launcherRemovedWidgets)) {
        page.launcherRemovedWidgets = stringList(source.launcherRemovedWidgets).filter(validId);
    }
    for (const direction of ['portrait', 'landscape'] as const) {
        const stored = source.launcherLayouts?.[direction];
        if (!isStoredLayout(stored)) continue;
        page.launcherLayouts ??= {};
        page.launcherLayouts[direction] = { items: parseStoredItems(stored).filter(item => validId(item.id)) };
    }
    if (source.launcherWidgetInstances) {
        const instances: Record<string, LauncherWidgetInstance> = {};
        for (const [id, instance] of Object.entries(instancesOf(source.launcherWidgetInstances))) {
            if (!validId(id) || !instance || typeof instance !== 'object' || Array.isArray(instance)) continue;
            instances[id] = {};
            const config = instance.config;
            if (!config || typeof config !== 'object' || Array.isArray(config)) continue;
            const fields: WidgetField[] = id.startsWith('widget:custom:') ? ['character'] :
                widgetKindDef(BUILTIN_WIDGET_KINDS, id)?.fields ?? [];
            const clean: Record<string, string> = {};
            for (const key of fields.flatMap(field => widgetConfigKeys[field])) {
                const item = config[key];
                if (typeof item === 'string' && (key === 'image' || !/^(?:data|blob|blobref):/i.test(item))) clean[key] = item;
            }
            instances[id].config = clean;
        }
        page.launcherWidgetInstances = instances;
    }
    return page;
}

/**
 * 删掉 drop 判中的组件：实例表和两个方向的存储布局里的坐标，特殊皮肤组件页（homeWidgetPage）同样。
 * 别的条目原样留着、顺序不变。一个都没判中时返回 null，调用方不用写主题。
 * 「保存时原样带回看不见的条目」只管当前看不见的条目；这里删的是确定不要了的（App 卸载、包更新后不再登记、预设和备份里没主人的），所以直接从存储里删掉。
 */
export function removeWidgetEntriesPatch(
    theme: Pick<OSTheme, 'launcherWidgetInstances' | 'launcherLayouts' | 'homeWidgetPage'>,
    drop: (id: string) => boolean,
): Partial<OSTheme> | null {
    const pagePatch = (page: Pick<OSTheme, 'launcherWidgetInstances' | 'launcherLayouts'>) => {
        const instances: unknown = page.launcherWidgetInstances;
        if (!Object.keys(instancesOf(instances)).some(drop) && !storedLayoutIds(page.launcherLayouts).some(drop)) return null;
        return {
            ...(instances && typeof instances === 'object' && !Array.isArray(instances)
                ? { launcherWidgetInstances: Object.fromEntries(Object.entries(instancesOf(instances)).filter(([id]) => !drop(id))) }
                : {}),
            ...layoutsPatchWithout(page.launcherLayouts, drop),
        };
    };
    const main = pagePatch(theme);
    const board = theme.homeWidgetPage && typeof theme.homeWidgetPage === 'object' ? pagePatch(theme.homeWidgetPage) : null;
    if (!main && !board) return null;
    return { ...main, ...(board ? { homeWidgetPage: { ...theme.homeWidgetPage, ...board } } : {}) };
}

/** 删掉某个 App 自带的组件（卸载时全删；包更新后只删 keepWidgetIds 以外的、不再登记的那些）。没有要删的返回 null。 */
export function removeCustomAppWidgetsPatch(
    theme: Pick<OSTheme, 'launcherWidgetInstances' | 'launcherLayouts' | 'homeWidgetPage'>,
    appId: string,
    keepWidgetIds: readonly string[] = [],
): Partial<OSTheme> | null {
    return removeWidgetEntriesPatch(theme, id => {
        const target = isCustomAppWidgetEntryId(id) ? parseCustomAppWidgetKind(widgetKindOf(id) ?? '') : null;
        return !!target && target.appId === appId && !keepWidgetIds.includes(target.widgetId);
    });
}

/**
 * 去掉自定义 App 自带的组件，连实例带两个方向的坐标，组件页里的也一样；keep 判中的留下。
 * 往外导出、分享时全去（withoutCustomAppEntries）；外来的预设进本机时全去；套用预设、恢复备份时只留本机装着、还登记着的。
 */
export function withoutCustomAppWidgets<T extends Partial<OSTheme>>(theme: T, keep: (id: string) => boolean = () => false): T {
    const patch = removeWidgetEntriesPatch(theme, id => isCustomAppWidgetEntryId(id) && !keep(id));
    return { ...theme, ...patch } as T;
}

/**
 * 去掉自定义 App 的图标条目（`capp:`）：两个方向的布局和两个旧的顺序字段；组件页只留组件字段。App 自带的组件不动。
 * 往外带时图标不带（等于告诉别人装了哪些 App）；套用别人的预设时对方夹带的也不认，本机的由 carryCustomAppEntries 接回。
 */
export function withoutCustomAppIcons<T extends Partial<OSTheme>>(theme: T): T {
    const next: T = { ...theme, ...layoutsPatchWithout(theme.launcherLayouts, isCustomAppEntryId) };
    if ('homeWidgetPage' in theme) next.homeWidgetPage = sanitizeHomeWidgetPage(theme.homeWidgetPage);
    for (const field of ['launcherAppOrder', 'launcherDockOrder'] as const) {
        const list: unknown = theme[field];
        if (Array.isArray(list)) next[field] = list.filter(id => !isCustomAppEntryId(id)) as T[typeof field];
    }
    return next;
}

/**
 * 外观预设往外导出、分享、投稿时去掉自定义 App 的全部条目：布局存在主题里，原样分享出去等于告诉别人自己装了哪些 App。
 * 图标条目和 App 自带的组件（实例和坐标，组件页里的也算）都去；其余字段原样。返回新对象，不改传进来的主题。
 */
export function withoutCustomAppEntries<T extends Partial<OSTheme>>(theme: T): T {
    return withoutCustomAppWidgets(withoutCustomAppIcons(theme));
}

/**
 * 应用别人的外观预设时，把本机布局里自定义 App 的条目接在预设布局后面，不因为换了预设就丢掉自己装的 App 的位置。
 * 预设的条目排在前面先占位，自定义 App 原来的格子空着就回去，被占了由 normalizeLauncherLayout 补到第一个空位。
 * 预设在某个方向没存布局时那个方向跟着预设推出来，自定义 App 按图标顺序补在末尾，原来的坐标不留。
 */
export function carryCustomAppEntries(incoming: OSTheme['launcherLayouts'], local: unknown): OSTheme['launcherLayouts'] {
    if (!incoming || typeof incoming !== 'object' || !local || typeof local !== 'object') return incoming;
    let next = incoming;
    for (const orientation of ['portrait', 'landscape'] as const) {
        const stored: unknown = incoming[orientation];
        const own = parseStoredItems((local as Record<string, unknown>)[orientation]).filter(item => isCustomAppEntryId(item.id));
        if (!own.length || !isStoredLayout(stored)) continue;
        next = { ...next, [orientation]: { ...stored, items: [...stored.items, ...own] } as LauncherLayout };
    }
    return next;
}

/**
 * 从组件库加一个 kind 的组件。
 * 这个 kind 的默认实例当前是被移除的状态（音乐的开关为 false，或 id 在 launcherRemovedWidgets 里）就恢复它，
 * 布局里留着的坐标让它回到原位；否则新建一个 `#` 实例。
 * kind 不存在返回 null；不在组件库里的 kind（装饰图）没有被移除时也返回 null，它们跟着各自的槽位走，不另开实例。
 * appWidgets 同 availableLauncherWidgets。
 */
export function addWidgetPatch(
    theme: LauncherWidgetPatchFields,
    kind: string,
    random?: () => number,
    appWidgets?: AppWidgetKindTable,
): { id: string; patch: Partial<OSTheme> } | null {
    if (kind.includes('#')) return null;
    const defaultId = `widget:${kind}`;
    const def = widgetKindDef(launcherWidgetKinds(theme, appWidgets), defaultId);
    if (!def) return null;
    if (DEFAULT_INSTANCE_IDS.has(defaultId)) {
        const patch: Partial<OSTheme> = {};
        if (defaultId === LAUNCHER_WIDGET.music && theme.launcherMusicVisible === false) patch.launcherMusicVisible = true;
        const removed = stringList(theme.launcherRemovedWidgets);
        if (removed.includes(defaultId)) patch.launcherRemovedWidgets = removed.filter(id => id !== defaultId);
        if (Object.keys(patch).length) return { id: defaultId, patch };
    }
    if (!isInWidgetGallery(def)) return null;
    const instances = instancesOf(theme.launcherWidgetInstances);
    const id = newWidgetInstanceId(kind, [...Object.keys(instances), ...storedLayoutIds(theme.launcherLayouts)], random);
    return { id, patch: { launcherWidgetInstances: { ...instances, [id]: {} } } };
}

/**
 * 从桌面移除一个组件。
 * 默认实例：音乐写 launcherMusicVisible: false（还没有组件库的旧版本代码也读这个开关），
 * 其他加进 launcherRemovedWidgets；布局里的坐标留着，加回时回到原位。
 * `#` 实例：从实例表删掉，并从两个方向的存储布局里删掉，不然它会作为「看不见的条目」一直留在存储里。
 * 种类不认识、不可移除（装饰图）、或者是没有默认实例的种类的默认 id 时返回 null。
 */
export function removeWidgetPatch(theme: LauncherWidgetPatchFields, id: string, appWidgets?: AppWidgetKindTable): Partial<OSTheme> | null {
    const def = widgetKindDef(launcherWidgetKinds(theme, appWidgets), id);
    if (!def || def.removable === false) return null;
    if (isDefaultWidgetInstance(id)) {
        if (!DEFAULT_INSTANCE_IDS.has(id)) return null;
        if (id === LAUNCHER_WIDGET.music) return { launcherMusicVisible: false };
        const removed = stringList(theme.launcherRemovedWidgets);
        return { launcherRemovedWidgets: removed.includes(id) ? removed : [...removed, id] };
    }
    const instances = { ...instancesOf(theme.launcherWidgetInstances) };
    delete instances[id];
    return { launcherWidgetInstances: instances, ...layoutsPatchWithout(theme.launcherLayouts, other => other === id) };
}

/** 写一个组件实例的设置（整份替换 config）。默认实例也可以有设置，比如默认角色卡指定角色。 */
export function setWidgetConfigPatch(
    theme: Pick<OSTheme, 'launcherWidgetInstances'>,
    id: string,
    config: Record<string, string>,
): Partial<OSTheme> {
    const instances = instancesOf(theme.launcherWidgetInstances);
    const current: unknown = instances[id];
    const base = current && typeof current === 'object' && !Array.isArray(current) ? current as LauncherWidgetInstance : {};
    return { launcherWidgetInstances: { ...instances, [id]: { ...base, config: { ...config } } } };
}

/**
 * 组件的「显示大小」：align = 与图标对齐（默认），fill = 按所选宽高比铺满占格。存在 config.face，默认值不写。
 * 只换外框，里面的排版是同一套（docs/launcher-widgets.md「显示大小」）。
 */
export type WidgetFace = 'align' | 'fill';
export const widgetFaceOf = (config: Readonly<Record<string, string>> | undefined): WidgetFace => (config?.face === 'fill' ? 'fill' : 'align');

/** 这种组件有没有「显示大小」可选。自定义 App 自带的要在下面写名字，只有 1×1 的两种画法没有区别，都不给。 */
export const hasWidgetFaceOption = (def: LauncherWidgetKind): boolean =>
    !widgetReservesCaption(def.kind) && [...def.sizes, ...(def.landscapeSizes ?? [])].some(size => size.w > 1);

/** 把 ids 里这些组件的「显示大小」都换成 face，别的设置不动。没有要改的返回 null。 */
export function setWidgetFacePatch(theme: Pick<OSTheme, 'launcherWidgetInstances'>, ids: readonly string[], face: WidgetFace): Partial<OSTheme> | null {
    let next = theme;
    for (const id of ids) {
        const config = instancesOf(next.launcherWidgetInstances)[id]?.config;
        if (widgetFaceOf(config) === face) continue;
        const { face: _drop, ...rest } = config ?? {};
        next = setWidgetConfigPatch(next, id, face === 'fill' ? { ...rest, face } : rest);
    }
    return next === theme ? null : next;
}

/** 删一个自带模板，连同它的所有实例（实例表 + 两个方向的存储布局）。 */
export function removeCustomWidgetPatch(
    theme: Pick<OSTheme, 'launcherCustomWidgets' | 'launcherWidgetInstances' | 'launcherLayouts' | 'homeWidgetPage'>,
    templateId: string,
): Partial<OSTheme> {
    const kind = `custom:${templateId}`;
    const ofKind = (id: string) => widgetKindOf(id) === kind;
    const templates: unknown[] = Array.isArray(theme.launcherCustomWidgets) ? theme.launcherCustomWidgets : [];
    const removeInstances = (page: Pick<OSTheme, 'launcherWidgetInstances' | 'launcherLayouts'>) => ({
        launcherWidgetInstances: Object.fromEntries(Object.entries(instancesOf(page.launcherWidgetInstances)).filter(([id]) => !ofKind(id))),
        ...layoutsPatchWithout(page.launcherLayouts, ofKind),
    });
    return {
        launcherCustomWidgets: templates.filter(raw => !(raw && typeof raw === 'object' && (raw as { id?: unknown }).id === templateId)) as OSTheme['launcherCustomWidgets'],
        ...removeInstances(theme),
        ...(theme.homeWidgetPage && { homeWidgetPage: { ...theme.homeWidgetPage, ...removeInstances(theme.homeWidgetPage) } }),
    };
}

// ---- 使用统计 ----

/**
 * 一次整理模式里发生过什么，只记「有没有」，不记次数、id 和坐标。
 * 进入整理时清零，点「完成」时交给 launcherEditAnalytics 汇总成一条使用统计（docs/analytics.md「桌面」）。
 */
export interface LauncherEditTally {
    movedApp: boolean;
    movedWidget: boolean;
    movedDock: boolean;
    /** App 在底栏和网格之间拖进拖出过 */
    crossedDock: boolean;
    /** 在竖屏 / 横屏下成功放下过网格条目 */
    movedPortrait: boolean;
    movedLandscape: boolean;
    /** 拖动后松手，落点放不下（虚线框是红的） */
    blocked: boolean;
    /** 拖动后松手在分页区以外（比如底栏上） */
    outside: boolean;
    /** 从组件库加过组件 */
    addedWidget: boolean;
    /** 移除过组件（格子上的「删除」或设置面板里的「删除」） */
    removedWidget: boolean;
    /** 在设置面板里成功换过尺寸 */
    resizedWidget: boolean;
    /** 换尺寸时遇到过「这一页放不下」 */
    resizeBlocked: boolean;
    /** 在设置面板里改过指定角色或图片 */
    configuredWidget: boolean;
    /** 在设置面板里换过「显示大小」，记最后一次换成的 */
    face: WidgetFace | null;
}

export const emptyLauncherEditTally = (): LauncherEditTally => ({
    movedApp: false, movedWidget: false, movedDock: false, crossedDock: false,
    movedPortrait: false, movedLandscape: false, blocked: false, outside: false,
    addedWidget: false, removedWidget: false, resizedWidget: false, resizeBlocked: false, configuredWidget: false, face: null,
});

/** 「完成桌面整理」的属性：每个值都是这里写死的字面量。 */
export function launcherEditAnalytics(tally: LauncherEditTally, orientation: LauncherOrientation): Record<string, string> {
    const moved = tally.movedApp || tally.movedWidget || tally.movedDock || tally.crossedDock;
    const content = tally.movedApp && tally.movedWidget ? '图标和组件' : tally.movedApp ? '图标' : tally.movedWidget ? '组件' : '无';
    // 方向看网格条目是在哪个方向下放下的；没放下过网格条目时报点「完成」那一刻的方向
    const direction = tally.movedPortrait && tally.movedLandscape ? '两个方向'
        : tally.movedLandscape ? '横屏'
        : tally.movedPortrait ? '竖屏'
        : orientation === 'landscape' ? '横屏' : '竖屏';
    return {
        结果: moved ? '挪过' : '没挪',
        内容: content,
        // 进出过包含了底栏里的排序：要看的是底栏换成别的 App 有没有人用
        底栏: tally.crossedDock ? '进出过' : tally.movedDock ? '动过' : '没动',
        方向: direction,
        // 两种都遇到过时报「放不下」：那是摆放规则本身拦下的，网格外松手多半是用户自己放弃
        弹回: tally.blocked ? '放不下' : tally.outside ? '落在网格外' : '无',
        加组件: tally.addedWidget ? '加过' : '没加',
        移除组件: tally.removedWidget ? '移除过' : '没移除',
        // 遇到过放不下就报「放不下」，哪怕后来换成了：要看的是尺寸选项会不会让人碰壁
        换尺寸: tally.resizeBlocked ? '放不下' : tally.resizedWidget ? '换过' : '没换',
        改设置: tally.configuredWidget ? '改过' : '没改',
        显示大小: tally.face === 'fill' ? '铺满格子' : tally.face === 'align' ? '对齐图标' : '没改',
    };
}

/**
 * 「添加桌面组件」里报的种类名。显式白名单：以后新加的内置种类不会自动进上报，要在这里登记一行（有测试对照组件库里的种类）。
 * 名字和组件库里显示的一致；自制模板一律报「自制」，自定义 App 的组件一律报「自定义 App」，绝不带模板、App 或组件的 id 和名字。
 */
const WIDGET_ADD_KIND_LABELS: Readonly<Record<string, string>> = {
    clock: '时钟',
    character: '角色卡',
    schedule: '今日日程',
    music: '正在播放',
    calendar: '时光契约月历',
    chatShortcut: '聊天快捷入口',
    chatPreview: '最近消息',
    charStatus: '角色此刻',
    bankMonth: '本月收支',
    anniversary: '纪念日',
    photo: '照片',
    charImpression: 'TA 眼中的你',
    palaceAnticipation: 'TA 在期待',
    memoryNote: '记忆便利贴',
    chatDays: '相识天数',
    unreadSummary: '未读消息',
    lastCall: '最近通话',
    groupLatest: '群聊最新',
    phoneSnoop: 'TA 的手机动态',
    friendFeedLatest: '哔哔新动态',
    dateResume: '继续见面',
    userCard: '我的名片',
    bankToday: '今日预算',
    bankGoals: '存钱目标',
    journalLatest: '交换日记',
    studyProgress: '学习进度',
    trpgProgress: '冒险进度',
    novelLatest: '正在写的书',
    songLatest: '我们的歌',
    vrRecent: 'TA 刚才在彼方',
    vrMusicRoom: '听歌房',
    vrGuestbook: '留言簿',
    taskList: '待办清单',
    hotNews: '热点榜',
    askSully: '问 Sully',
    charGallery: 'TA 的相册',
    apiUsage: 'API 用量',
    storage: '存储空间',
    guidebookProgress: '攻略进度',
    charListening: 'TA 在听',
    roomTodo: 'TA 的今日待办',
    roomNote: 'TA 的小纸条',
    battery: '电量',
    weather: '天气',
    sparkHot: 'Spark 热帖',
    todaySpecial: '今天是什么日子',
};

/** 「添加桌面组件」里报的尺寸；不在这里的（自制模板自己声明的 3x3 这类）报「其他」。 */
const WIDGET_ADD_SIZE_LABELS = ['1x1', '2x1', '2x2', '4x1', '4x2', '4x4', '4x6'] as const;

/** 「添加桌面组件」的属性：命中白名单后取白名单里的字面量，入参原样不出去。 */
export function launcherWidgetAddAnalytics(kind: string, size: WidgetSize): Record<string, string> {
    const sizeText = `${size.w}x${size.h}`;
    return {
        种类: Object.prototype.hasOwnProperty.call(WIDGET_ADD_KIND_LABELS, kind) ? WIDGET_ADD_KIND_LABELS[kind]
            : kind.startsWith('custom:') ? '自制' : kind.startsWith(CUSTOM_APP_ENTRY_PREFIX) ? '自定义 App' : '其他',
        尺寸: WIDGET_ADD_SIZE_LABELS.find(label => label === sizeText) ?? '其他',
    };
}

export type LauncherLayoutThemeFields = LauncherWidgetThemeFields & Pick<OSTheme, 'launcherLayouts' | 'launcherAppOrder' | 'launcherPinwheelOrder'>;

/**
 * 总入口：给出某个方向的可渲染布局，以及这个方向是不是用户亲手存过的（customized）。
 *
 * gridAppIds 是当前可用的非底栏 App id（顺序同 INSTALLED_APPS）。
 * 竖屏：存过就归一化存储值；没存过就从旧字段推，再归一化一遍，把用户从组件库加的 `#` 实例补到空位
 * （只有默认实例时这一步不改任何东西）。横屏：存过就归一化，没存过就把竖屏结果按阅读顺序流式排布。
 * appWidgets 同 availableLauncherWidgets。
 */
export function resolveLauncherLayout(
    theme: LauncherLayoutThemeFields,
    orientation: LauncherOrientation,
    gridAppIds: readonly string[],
    appWidgets?: AppWidgetKindTable,
): { layout: LauncherLayout; customized: boolean } {
    const kinds = launcherWidgetKinds(theme, appWidgets);
    const widgets = availableLauncherWidgets(theme, appWidgets);
    const appOrder = normalizeAppOrder(theme.launcherAppOrder, gridAppIds);
    // 组件排在 App 前面：一次补进多个缺失条目时，大块先占位，图标再填缝
    const availableIds = [...widgets, ...appOrder];
    const stored = theme.launcherLayouts?.[orientation];
    if (isStoredLayout(stored)) return { layout: normalizeLauncherLayout(stored, orientation, availableIds, kinds), customized: true };

    const storedPortrait = theme.launcherLayouts?.portrait;
    const portrait = orientation === 'landscape' && isStoredLayout(storedPortrait)
        ? normalizeLauncherLayout(storedPortrait, 'portrait', availableIds, kinds)
        : normalizeLauncherLayout(deriveLegacyPortraitLayout(appOrder, theme.launcherPinwheelOrder, widgets), 'portrait', availableIds, kinds);
    if (orientation === 'portrait') return { layout: portrait, customized: false };
    return { layout: flowLayout(readingOrder(portrait.items), 'landscape', kinds), customized: false };
}
