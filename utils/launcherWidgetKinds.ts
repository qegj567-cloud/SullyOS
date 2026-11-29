/**
 * 默认桌面的组件种类表，只有纯数据和纯函数。
 *
 * - 组件条目 id 形如 `widget:<kind>`（每种组件的默认实例）或 `widget:<kind>#<后缀>`（从组件库加出来的实例）。
 *   kind 里可以有冒号，用户自带模板的 kind 是 `custom:<模板 id>`；解析时去掉 `widget:`，第一个 `#` 之前就是 kind。
 * - 布局模型（launcherLayout.ts）从这里查尺寸，这个文件不反过来依赖它。
 */
import type { OSTheme } from '../types';

export type LauncherOrientation = 'portrait' | 'landscape';

/** 每个方向一页的列数和行数。 */
export const LAUNCHER_GRID: Record<LauncherOrientation, { cols: number; rows: number }> = {
    portrait: { cols: 4, rows: 6 },
    landscape: { cols: 8, rows: 4 },
};

export interface WidgetSize { w: number; h: number }

/** 每个实例可以单独设置的项：character = 指定角色，image = 指定图片。 */
export type WidgetField = 'character' | 'image';

export interface LauncherWidgetKind {
    kind: string;
    /** 组件库里显示的名字 */
    name: string;
    group: '基础' | '聊天' | '角色' | '生活' | '自制';
    /** 可选尺寸，第一个是默认 */
    sizes: WidgetSize[];
    /** 横屏另有一套尺寸时填 */
    landscapeSizes?: WidgetSize[];
    /** 每个实例可以单独设置的项 */
    fields?: WidgetField[];
    /** false = 不出现在组件库里（默认 true） */
    inGallery?: boolean;
    /** false = 整理模式里不能移除（默认 true） */
    removable?: boolean;
}

/** 组件尺寸的上限：竖屏一页的列数和行数。 */
const MAX_WIDGET_W = LAUNCHER_GRID.portrait.cols;
const MAX_WIDGET_H = LAUNCHER_GRID.portrait.rows;

/** "2x2" → { w: 2, h: 2 }。只认正整数，宽不超过 4、高不超过 6，其余返回 null。 */
export function parseWidgetSize(text: unknown): WidgetSize | null {
    if (typeof text !== 'string') return null;
    const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(text);
    if (!match) return null;
    const w = Number(match[1]);
    const h = Number(match[2]);
    return w <= MAX_WIDGET_W && h <= MAX_WIDGET_H ? { w, h } : null;
}

export const formatWidgetSize = ({ w, h }: WidgetSize): string => `${w}x${h}`;

const sizes = (...list: string[]): WidgetSize[] => list.map(text => parseWidgetSize(text)!);

/** 内置组件种类。前九种的默认实例就是原来那九个 `widget:` id；后六种只以 `#` 实例的形式存在。 */
export const BUILTIN_WIDGET_KINDS: Readonly<Record<string, LauncherWidgetKind>> = Object.fromEntries(([
    { kind: 'clock', name: '时钟', group: '基础', sizes: sizes('4x2', '2x2') },
    { kind: 'character', name: '角色卡', group: '角色', sizes: sizes('4x1'), fields: ['character'] },
    { kind: 'schedule', name: '今日日程', group: '角色', sizes: sizes('4x2'), fields: ['character'] },
    { kind: 'music', name: '正在播放', group: '基础', sizes: sizes('2x2') },
    { kind: 'image', name: '方图', group: '基础', sizes: sizes('2x2'), inGallery: false },
    { kind: 'imageTL', name: '左上装饰图', group: '基础', sizes: sizes('2x2'), inGallery: false, removable: false },
    { kind: 'imageTR', name: '右上装饰图', group: '基础', sizes: sizes('2x2'), inGallery: false, removable: false },
    { kind: 'imageWide', name: '宽图', group: '基础', sizes: sizes('4x2'), inGallery: false, removable: false },
    { kind: 'calendar', name: '时光契约月历', group: '生活', sizes: sizes('4x6'), landscapeSizes: sizes('4x4') },
    { kind: 'chatShortcut', name: '聊天快捷入口', group: '聊天', sizes: sizes('1x1', '2x1'), fields: ['character'] },
    { kind: 'chatPreview', name: '最近消息', group: '聊天', sizes: sizes('2x2', '4x2'), fields: ['character'] },
    { kind: 'charStatus', name: '角色此刻', group: '角色', sizes: sizes('2x2', '4x1'), fields: ['character'] },
    { kind: 'bankMonth', name: '本月收支', group: '生活', sizes: sizes('2x2', '2x1') },
    { kind: 'anniversary', name: '纪念日', group: '生活', sizes: sizes('2x2', '2x1') },
    { kind: 'photo', name: '照片', group: '基础', sizes: sizes('2x2', '1x1', '2x1', '4x2', '4x4'), fields: ['image'] },
] as LauncherWidgetKind[]).map(def => [def.kind, def]));

/** 组件条目 id 里的 kind；不是 `widget:` 开头返回 null。 */
export function widgetKindOf(id: string): string | null {
    if (!id.startsWith('widget:')) return null;
    const rest = id.slice('widget:'.length);
    const hash = rest.indexOf('#');
    return hash < 0 ? rest : rest.slice(0, hash);
}

/** 按条目 id 查种类定义；不是组件、或种类不在表里时返回 undefined。只认表自己的键，`widget:constructor` 这类脏 id 查不到原型上的东西。 */
export function widgetKindDef(kinds: Readonly<Record<string, LauncherWidgetKind>>, id: string): LauncherWidgetKind | undefined {
    const kind = widgetKindOf(id);
    return kind !== null && Object.prototype.hasOwnProperty.call(kinds, kind) ? kinds[kind] : undefined;
}

/** 是不是某种组件的默认实例（id 里没有 `#`）。 */
export const isDefaultWidgetInstance = (id: string): boolean => !id.includes('#');

/** 模板 html 里用到这几类占位符时，实例要能指定角色。 */
const CHARACTER_PLACEHOLDER = /\{\{\s*(char|chat|schedule|mood)\./;

/**
 * 内置表 + 用户自带模板（kind = `custom:<模板 id>`）。
 * 模板来自主题，可能是预设或美化分享带进来的任意数据：形状不对的条目、没有一个合法尺寸的条目、重复 id 都跳过，不抛错。
 */
export function launcherWidgetKinds(theme: Pick<OSTheme, 'launcherCustomWidgets'>): Record<string, LauncherWidgetKind> {
    const out: Record<string, LauncherWidgetKind> = { ...BUILTIN_WIDGET_KINDS };
    const list: unknown = theme.launcherCustomWidgets;
    if (!Array.isArray(list)) return out;
    for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue;
        const { id, name, sizes: sizeTexts, html, css } = raw as Record<string, unknown>;
        // 模板 id 里有 `#` 会让条目 id 的解析错位
        if (typeof id !== 'string' || !id || id.includes('#') || typeof name !== 'string'
            || typeof html !== 'string' || typeof css !== 'string' || !Array.isArray(sizeTexts)) continue;
        const kind = `custom:${id}`;
        if (out[kind]) continue;
        const parsed = sizeTexts.map(parseWidgetSize).filter((size): size is WidgetSize => !!size);
        if (!parsed.length) continue;
        out[kind] = {
            kind, name, group: '自制', sizes: parsed,
            ...(CHARACTER_PLACEHOLDER.test(html) ? { fields: ['character'] as WidgetField[] } : {}),
        };
    }
    return out;
}

/**
 * 某个方向下可选的尺寸，第一个是默认。横屏有 landscapeSizes 用它，否则用 sizes；再滤掉这个方向的网格放不下的。
 * 一个都放不下时（自带模板选了比横屏 4 行还高的尺寸）把第一个尺寸压到网格里，保证每种组件在两个方向都有位置。
 */
export function widgetSizesFor(def: LauncherWidgetKind, orientation: LauncherOrientation): WidgetSize[] {
    const { cols, rows } = LAUNCHER_GRID[orientation];
    const base = orientation === 'landscape' && def.landscapeSizes?.length ? def.landscapeSizes : def.sizes;
    const fit = base.filter(size => size.w <= cols && size.h <= rows);
    if (fit.length || !base.length) return fit;
    return [{ w: Math.min(base[0].w, cols), h: Math.min(base[0].h, rows) }];
}

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** 新实例的 id：`widget:<kind>#<5 位 [a-z0-9]>`，避开 existingIds。撞上了就多加一位，保证一定能结束。random 可注入方便测试。 */
export function newWidgetInstanceId(kind: string, existingIds: Iterable<string>, random: () => number = Math.random): string {
    const taken = new Set(existingIds);
    for (let length = 5; ; length++) {
        let suffix = '';
        for (let i = 0; i < length; i++) suffix += ID_ALPHABET[Math.floor(random() * ID_ALPHABET.length) % ID_ALPHABET.length];
        const id = `widget:${kind}#${suffix}`;
        if (!taken.has(id)) return id;
    }
}
