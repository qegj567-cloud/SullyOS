/**
 * 组件库（整理模式里的「添加组件」面板）用到的纯函数：按 App 分组排序、挑推荐、搜索、算预览尺寸。
 * 界面在 components/launcher/WidgetGallery.tsx。
 */
import {
    WIDGET_CUSTOM_APP,
    WIDGET_SYSTEM_APP,
    widgetSizesFor,
    type LauncherOrientation,
    type LauncherWidgetKind,
    type WidgetSize,
} from './launcherWidgetKinds';
import { packageHas } from './iosPackage';
import { matchesSearch } from './textSearch';
import { APP_ICON_SIZE_REM, LOW_WIDGET_HEIGHT_REM, ROOT_FONT_PX } from './appIconMetrics';

/** 组件库里列不列这种组件，能不能从组件库加到桌面。已经摆在桌面上的不受影响。 */
export const isInWidgetGallery = (def: LauncherWidgetKind): boolean => def.inGallery !== false && (!def.feature || packageHas(def.feature));

/** 组件库里的一种组件，连同它在当前方向下能选的尺寸（至少一个）。 */
export interface GalleryWidget {
    def: LauncherWidgetKind;
    sizes: WidgetSize[];
}

/** 组件库里的一个 App 分区。 */
export interface GalleryApp {
    app: string;
    name: string;
    widgets: GalleryWidget[];
}

/** 详情页的一页：某种组件的某个尺寸。 */
export interface GalleryPage {
    def: LauncherWidgetKind;
    size: WidgetSize;
}

export const GALLERY_SYSTEM_NAME = '系统';
export const GALLERY_CUSTOM_NAME = '自制';

/**
 * 按 App 分好组的组件库清单。
 * appNames 的先后就是 App 的先后（调用方按 INSTALLED_APPS、隐藏 App、已装的自定义 App 的顺序传）；系统分区排最前，自制模板排最后。
 * 不进组件库的、这个方向一个尺寸都没有的种类不出现；名字查不到的 App 整个跳过；没有组件的 App 不出现。
 * 同一个 App 下的组件按种类表的先后排。
 */
export function galleryApps(
    kinds: Readonly<Record<string, LauncherWidgetKind>>,
    orientation: LauncherOrientation,
    appNames: ReadonlyMap<string, string>,
): GalleryApp[] {
    const byApp = new Map<string, GalleryWidget[]>();
    for (const def of Object.values(kinds)) {
        if (!isInWidgetGallery(def)) continue;
        const sizes = widgetSizesFor(def, orientation);
        if (!sizes.length) continue;
        const list = byApp.get(def.app);
        if (list) list.push({ def, sizes });
        else byApp.set(def.app, [{ def, sizes }]);
    }
    const order: Array<[string, string]> = [
        [WIDGET_SYSTEM_APP, GALLERY_SYSTEM_NAME],
        ...[...appNames].filter(([app]) => app !== WIDGET_SYSTEM_APP && app !== WIDGET_CUSTOM_APP),
        [WIDGET_CUSTOM_APP, GALLERY_CUSTOM_NAME],
    ];
    return order.flatMap(([app, name]) => {
        const widgets = byApp.get(app);
        return widgets ? [{ app, name, widgets }] : [];
    });
}

/** 详情页的分页：这个 App 每种组件的每个可选尺寸各一页。 */
export const galleryPages = (app: GalleryApp): GalleryPage[] =>
    app.widgets.flatMap(({ def, sizes }) => sizes.map(size => ({ def, size })));

/** 推荐区优先放的几个：数据多半现成、一眼能看出是什么。 */
const RECOMMENDED_PREFERENCE: readonly string[] = [
    'chatPreview', 'music', 'hotNews', 'bankToday', 'clock', 'anniversary', 'bankMonth', 'charStatus',
];

const sizeKey = ({ w, h }: WidgetSize) => `${w}x${h}`;

/**
 * 主页推荐区要放的组件（最多 count 个，推荐区排两列，所以都挑 2x2）。
 * 先按上面的偏好表挑，偏好表里的不在组件库里或这个方向没有 2x2 就跳过；不够再按清单顺序补别的 2x2 内置组件。
 */
export function recommendedGalleryPages(apps: readonly GalleryApp[], count = 4): GalleryPage[] {
    const all = apps.flatMap(app => app.widgets);
    const has2x2 = (entry: GalleryWidget) => entry.sizes.some(size => sizeKey(size) === '2x2');
    const picked: GalleryWidget[] = [];
    for (const kind of RECOMMENDED_PREFERENCE) {
        const entry = all.find(item => item.def.kind === kind);
        if (entry && has2x2(entry)) picked.push(entry);
    }
    for (const entry of all) {
        // 只补内置组件：自制模板和自定义 App 的组件不进推荐
        if (!picked.includes(entry) && has2x2(entry) && entry.def.app !== WIDGET_CUSTOM_APP && !entry.def.app.startsWith('capp:')) picked.push(entry);
    }
    return picked.slice(0, count).map(({ def }) => ({ def, size: { w: 2, h: 2 } }));
}

/** 搜索：组件名、App 名、说明里命中关键词的 App 行。空关键词返回全部。 */
export function searchGalleryApps(apps: readonly GalleryApp[], query: string): GalleryApp[] {
    return apps.filter(app => matchesSearch([app.name, ...app.widgets.flatMap(({ def }) => [def.name, def.description])].join(' '), query));
}

/** 桌面一格的大小和格子间距（px）。 */
export interface LauncherCellMetrics {
    cellW: number;
    cellH: number;
    colGap: number;
    rowGap: number;
    /** 特殊皮肤的组件页没有图标可对齐，卡面铺满占格 */
    fill?: boolean;
}

/** 量不到桌面网格时用的近似值：常见手机竖屏 / 平板横屏下一格的大小。 */
export const DEFAULT_CELL_METRICS: Record<LauncherOrientation, LauncherCellMetrics> = {
    portrait: { cellW: 76, cellH: 96, colGap: 12, rowGap: 6 },
    landscape: { cellW: 112, cellH: 140, colGap: 16, rowGap: 8 },
};

/** 由网格的宽高、行列数和间距算出一格多大；量出来不合理（网格还没布局、被隐藏）时返回 null。 */
export function launcherCellMetrics(
    rect: { width: number; height: number },
    grid: { cols: number; rows: number },
    colGap: number,
    rowGap: number,
): LauncherCellMetrics | null {
    const cellW = (rect.width - (grid.cols - 1) * colGap) / grid.cols;
    const cellH = (rect.height - (grid.rows - 1) * rowGap) / grid.rows;
    if (!(cellW > 0) || !(cellH > 0)) return null;
    return { cellW, cellH, colGap, rowGap };
}

/** 一行「图标带」最少多高才装得下居中的图标和它的名字，以及带与带之间留多少（px）。 */
const ROOMY_BAND_MIN = 98;
const ROOMY_BAND_GAP = 32;
const ICON_PX = APP_ICON_SIZE_REM.md * ROOT_FONT_PX;

/** 一行高、两格以上的组件（2×1、4×1）比图标高一点，画到图标名字的下沿；下面要写 App 名字的不加高。 */
export const isLowWidget = ({ w, h }: WidgetSize, caption: boolean): boolean => w > 1 && h === 1 && !caption;

/**
 * 一个 w×h 的组件在桌面上卡面的像素宽高，和 Launcher.tsx 样式表里 --launcher-band 那一段同一个算法
 * （说明在 docs/launcher-layout.md「组件和图标对齐」）：每行有一条图标带，卡面从第一行的带顶到最后一行的带底。
 * caption = 下面要写一行名字：特殊皮肤的组件页上卡面铺满占格，只有这种组件让出那一行。
 */
export function widgetFaceBox({ w, h }: WidgetSize, m: LauncherCellMetrics, caption = false): { width: number; height: number } {
    const pitchX = m.cellW + m.colGap;
    const pitchY = m.cellH + m.rowGap;
    let band = caption ? ICON_PX : m.cellH;
    let bandW = m.cellW;
    if (!m.fill) {
        const roomy = pitchY > ROOMY_BAND_MIN + ROOMY_BAND_GAP;
        band = roomy ? Math.min(pitchY - ROOMY_BAND_GAP, Math.max(ROOMY_BAND_MIN, m.cellW - (pitchY - pitchX))) : ICON_PX;
        bandW = Math.max(ICON_PX, Math.min(m.cellW, band + pitchY - pitchX));
    }
    if (isLowWidget({ w, h }, caption)) band = Math.min(m.cellH, Math.max(band, LOW_WIDGET_HEIGHT_REM * ROOT_FONT_PX));
    return { width: (w - 1) * pitchX + (w === 1 ? Math.min(m.cellW, band) : bandW), height: (h - 1) * pitchY + band };
}

/** 这种组件下面要不要写一行 App 的名字：只有自定义 App 自带的组件（种类 `capp:` 开头）要。内置组件和自制模板不加。 */
export const widgetReservesCaption = (kind: string): boolean => kind.startsWith('capp:');

/** 放进 maxWidth × maxHeight 要缩多少；放得下就不放大（1）。 */
export function fitScale(box: { width: number; height: number }, maxWidth: number, maxHeight: number): number {
    if (!(maxWidth > 0) || !(maxHeight > 0) || !(box.width > 0) || !(box.height > 0)) return 1;
    return Math.min(1, maxWidth / box.width, maxHeight / box.height);
}

/** 壁纸取值转成 background-image：图片地址包一层 url()，渐变等 CSS 值原样用。和 PhoneShell 铺桌面壁纸的写法一致。 */
export function wallpaperBackgroundImage(wallpaper: string | undefined): string | undefined {
    if (!wallpaper) return undefined;
    const isUrl = /^(https?:|data:|blob:|\.\/|\/)/.test(wallpaper);
    return isUrl ? `url(${wallpaper})` : wallpaper;
}
