import { packageHas } from './iosPackage';

/**
 * 保存列表时把这份构建看不到的条目原位放回去（docs/ios-package.md「数据往返无损」）。
 *
 * stored 是存储里的原列表，visible 是界面上看到并改过的列表（已去掉看不到的条目）。
 * stored 里 isHidden 为真的条目留在原来的位置上，其余位置按顺序填 visible，visible 多出来的接在末尾。
 */
export function keepHiddenEntries<T>(stored: readonly T[] | undefined, visible: readonly T[], isHidden: (item: T) => boolean): T[] {
    const rest = [...visible];
    const out: T[] = [];
    for (const item of stored || []) {
        if (isHidden(item)) out.push(item);
        else if (rest.length) out.push(rest.shift()!);
    }
    return [...out, ...rest];
}

/**
 * 桌面图标顺序的保存值。iOS 包桌面上没有小红书的两个 App，重排后的顺序里也就没有它们；
 * 以存储里的顺序为底放回原位，回到网页版它们还在原来的格子上。网页版和安卓包原样返回。
 */
export function launcherOrderForSave(visibleOrder: string[], storedOrder: string[] | undefined): string[] {
    if (packageHas('xiaohongshu')) return visibleOrder;
    const shown = new Set(visibleOrder);
    return keepHiddenEntries(storedOrder, visibleOrder, id => !shown.has(id));
}
