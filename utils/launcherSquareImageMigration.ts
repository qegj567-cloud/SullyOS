/**
 * 方图并入照片组件的迁移（docs/launcher-widgets.md「方图并入照片组件」）。
 *
 * 方图原来是默认实例 `widget:image`，图在 launcherWidgets 的 dsq 槽位，显隐看 launcherImageVisible。
 * 现在桌面上只有照片组件（`widget:photo#…`，图在实例的 config.image）。迁移：
 * - dsq 有图、方图开着：新建一个照片实例，图直接用 dsq 的值（已是令牌就不重压），在存过的布局里原位顶替方图；
 *   竖屏没存过布局时先把推出来的竖屏布局落盘再顶替，横屏没存过的照旧从竖屏推。
 * - dsq 没图，或方图被关掉了：方图直接拿掉，不留占位。
 * - 两种情况都清掉 dsq 槽位、把 launcherImageVisible 写成 false，存储布局里不再留 `widget:image`。
 *
 * 迁移把 dsq 消费掉，所以天然幂等：迁过一次就没有可迁的了；套用带 dsq 的旧外观预设、恢复旧备份后又有 dsq，再迁一次。
 * 只有纯函数，触发点在 context/OSContext.tsx。
 */
import type { LauncherLayout, LauncherWidgetInstance, OSTheme } from '../types';
import {
    availableLauncherWidgets,
    deriveLegacyPortraitLayout,
    isStoredLayout,
    mergeLayoutForSave,
    normalizeAppOrder,
    normalizeLauncherLayout,
    storedLayoutIds,
    type LauncherLayoutThemeFields,
} from './launcherLayout';
import { launcherWidgetKinds, newWidgetInstanceId, widgetKindOf } from './launcherWidgetKinds';

/** 方图原来的组件 id，旧数据的布局里还有它。 */
export const LEGACY_SQUARE_IMAGE_ID = 'widget:image';

export type SquareImageMigrationFields = LauncherLayoutThemeFields & Pick<OSTheme, 'launcherImageVisible'>;

const hasDsqSlot = (theme: SquareImageMigrationFields): boolean =>
    !!theme.launcherWidgets && typeof theme.launcherWidgets === 'object' && Object.prototype.hasOwnProperty.call(theme.launcherWidgets, 'dsq');

/** 还有没有要迁的：dsq 槽位还在、方图开关不是 false，或存储布局里还有方图条目。 */
export function needsSquareImageMigration(theme: SquareImageMigrationFields): boolean {
    return hasDsqSlot(theme) || theme.launcherImageVisible !== false || storedLayoutIds(theme.launcherLayouts).includes(LEGACY_SQUARE_IMAGE_ID);
}

/** 存储布局里的方图条目换成 photoId（保留坐标）；photoId 为 null 时删掉。其余条目原样保留。 */
function replaceSquareImage(stored: { items: unknown[] }, photoId: string | null): LauncherLayout {
    const items = stored.items.flatMap(raw => {
        const isSquare = !!raw && typeof raw === 'object' && (raw as { id?: unknown }).id === LEGACY_SQUARE_IMAGE_ID;
        if (!isSquare) return [raw];
        return photoId ? [{ ...(raw as object), id: photoId }] : [];
    });
    return { ...stored, items } as LauncherLayout;
}

/**
 * 迁移补丁；没有要迁的返回 null。
 * gridAppIds 是桌面网格上的 App（不含底栏），竖屏没存过布局、要落盘推出来的布局时用。random 可注入方便测试。
 */
export function squareImageMigrationPatch(
    theme: SquareImageMigrationFields,
    gridAppIds: readonly string[],
    random?: () => number,
): Partial<OSTheme> | null {
    if (!needsSquareImageMigration(theme)) return null;
    const { dsq, ...otherSlots } = (theme.launcherWidgets || {}) as Record<string, string>;
    const instances: Record<string, LauncherWidgetInstance> = theme.launcherWidgetInstances && typeof theme.launcherWidgetInstances === 'object'
        ? theme.launcherWidgetInstances : {};
    // 方图被关掉时用户已经把它从桌面拿掉了，不再变成照片放回去
    const image = theme.launcherImageVisible !== false && typeof dsq === 'string' ? dsq : '';
    // 同一张图已经有照片实例（比如重复套用同一套外观预设），不再加第二个
    const duplicate = !!image && Object.entries(instances).some(([id, instance]) => widgetKindOf(id) === 'photo' && instance?.config?.image === image);
    const photoId = image && !duplicate
        ? newWidgetInstanceId('photo', [...Object.keys(instances), ...storedLayoutIds(theme.launcherLayouts)], random)
        : null;

    const patch: Partial<OSTheme> = { launcherImageVisible: false };
    if (hasDsqSlot(theme)) patch.launcherWidgets = otherSlots;
    if (photoId) patch.launcherWidgetInstances = { ...instances, [photoId]: { config: { image } } };

    const layouts: NonNullable<OSTheme['launcherLayouts']> = { ...(theme.launcherLayouts || {}) };
    let layoutsChanged = false;
    for (const orientation of ['portrait', 'landscape'] as const) {
        const stored: unknown = layouts[orientation];
        if (!isStoredLayout(stored)) continue;
        layouts[orientation] = replaceSquareImage(stored, photoId);
        layoutsChanged = true;
    }
    // 竖屏没存过：布局是按旧字段实时推的，存储里没有方图的坐标。先把推出来的布局（照片放在方图那一格）落盘。
    // 横屏没存过的不用管，它从竖屏按阅读顺序推，照片自然跟着走。
    if (photoId && !isStoredLayout(layouts.portrait)) {
        const next = { ...theme, ...patch };
        const kinds = launcherWidgetKinds(theme);
        const widgets = availableLauncherWidgets(next);
        const appOrder = normalizeAppOrder(theme.launcherAppOrder, gridAppIds);
        const available = [...widgets, ...appOrder];
        const derived = deriveLegacyPortraitLayout(appOrder, theme.launcherPinwheelOrder, widgets, photoId);
        const portrait = normalizeLauncherLayout(derived, 'portrait', available, kinds);
        layouts.portrait = mergeLayoutForSave(portrait, undefined, available, 'portrait', kinds);
        layoutsChanged = true;
    }
    if (layoutsChanged) patch.launcherLayouts = layouts;
    return patch;
}
