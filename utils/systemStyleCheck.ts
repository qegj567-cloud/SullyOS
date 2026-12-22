// 系统样式的桌面自检：桌面看不见或点不到时，由 SystemStyleLayer 重新给出「还原」。见 docs/system-style.md。
import { openModals } from './elementPickSession';
import { MODAL_OPEN_ATTR } from './modalOpenMarker';

/** 各种桌面形态的根。特殊桌面是一层套一层，最里面的才是用户看到的那一屏。 */
export const DESKTOP_ROOTS = ['launcher-desktop', 'special-home-pages', 'special-home-front', 'special-widget-board',
    'homely-desktop', 'sully-launcher-companion', 'sully-launcher-mobilegame', 'sully-launcher-tamagotchi'].map(name => `.${name}`).join();

export interface DesktopProbe {
    /** 桌面根和外面每层桌面根都没有被 display、visibility、opacity 藏掉。 */
    shown: boolean;
    width: number;
    height: number;
    /** 每个采样点点到的是不是桌面里的内容。 */
    hits: boolean[];
}
/** 看不见、缩得没有大小，或所有采样点都点不到桌面里的内容，都算无法使用。 */
export const isDesktopUnusable = ({ shown, width, height, hits }: DesktopProbe) => !shown || width < 40 || height < 40 || !hits.some(Boolean);

const COLUMNS = [0.1, 0.3, 0.5, 0.7, 0.9], ROWS = [0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.93];
/** 桌面还没渲染出来时返回 null。 */
export function probeDesktop(): DesktopProbe | null {
    // 组件页打开时首页还在底下，但带着 inert
    const roots = [...document.querySelectorAll<HTMLElement>('[data-sully-foreground-app]')].flatMap(app => [...app.querySelectorAll<HTMLElement>(DESKTOP_ROOTS)]).filter(root => !root.closest('[inert]'));
    const desktop = roots[roots.length - 1];
    if (!desktop) return null;
    const shown = getComputedStyle(desktop).visibility === 'visible' && roots.filter(root => root.contains(desktop)).every(root => {
        const style = getComputedStyle(root);
        return style.display !== 'none' && Number(style.opacity || 1) > 0.05;
    });
    const rect = desktop.getBoundingClientRect();
    const hits = ROWS.flatMap(y => COLUMNS.map(x => {
        const hit = document.elementFromPoint(rect.left + rect.width * x, rect.top + rect.height * y);
        return !!hit && hit !== desktop && desktop.contains(hit);
    }));
    return { shown, width: rect.width, height: rect.height, hits };
}

/**
 * 桌面无法使用、并且拿掉这份样式就恢复，才算是它造成的：教程、更新公告这类全屏浮层同样会挡住采样点。
 * 停用和恢复在同一段同步代码里完成，不会画出来。
 */
export function isDesktopBrokenBy(sheet: CSSStyleSheet): boolean {
    const now = probeDesktop();
    if (!now || !isDesktopUnusable(now)) return false;
    sheet.disabled = true;
    try {
        const without = probeDesktop();
        return !!without && !isDesktopUnusable(without);
    } finally { sheet.disabled = false; }
}
export const isModalOpen = () => openModals().length > 0 || document.documentElement.hasAttribute(MODAL_OPEN_ATTR);
