// 系统样式的自检：桌面或锁屏看不见、点不到时，由 SystemStyleLayer 给出「还原」。见 docs/system-style.md。
import { openModals } from './elementPickSession';
import { MODAL_OPEN_ATTR } from './modalOpenMarker';

const classes = (...names: string[]) => names.map(name => `.${name}`).join();
/** 各种桌面形态里用户真正看到的那一屏。新增桌面形态时一起加。 */
export const DESKTOP_SCREENS = classes('launcher-desktop', 'homely-desktop', 'sully-launcher-companion', 'sully-launcher-mobilegame', 'sully-launcher-tamagotchi');
/** 特殊桌面套在外面的几层。里面还没有上面那些时，说明桌面还在加载。 */
const DESKTOP_WRAPPERS = classes('special-home-pages', 'special-home-front', 'special-widget-board');

/** 元素有大小，自己和外面每一层都没有被 visibility、opacity 藏掉。display:none 时没有大小。 */
function isSeen(element: Element): boolean {
    const rect = element.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8 || getComputedStyle(element).visibility !== 'visible') return false;
    let opacity = 1;
    for (let node: Element | null = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity || 1);
    return opacity > 0.05;
}
/** 入口看得见，中心点也点得到。应用图标的底板和名称全被藏掉时，按钮虽然还占着位置，也算看不见。 */
function isReachable(entry: Element): boolean {
    if (!isSeen(entry)) return false;
    const { left, top, width, height } = entry.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    if (!hit || !entry.contains(hit)) return false;
    const parts = [...entry.querySelectorAll('.sully-app-icon-tile,.sully-app-icon-label')];
    return !parts.length || parts.some(isSeen);
}
/**
 * 桌面上至少有一个入口可用；桌面还没渲染出来时返回 null。
 * 有应用图标的桌面只看图标：时钟、音乐这些组件点得到，也进不了设置。居家、陪伴等桌面没有应用图标，看按钮。
 */
export function isDesktopUsable(): boolean | null {
    // 组件页打开时首页还在底下，但带着 inert
    const roots = [...document.querySelectorAll<HTMLElement>('[data-sully-foreground-app]')]
        .flatMap(app => [...app.querySelectorAll<HTMLElement>(`${DESKTOP_SCREENS},${DESKTOP_WRAPPERS}`)]).filter(root => !root.closest('[inert]'));
    const desktop = roots[roots.length - 1];
    if (!desktop?.matches(DESKTOP_SCREENS)) return null;
    const icons = [...desktop.querySelectorAll('.sully-app-icon')];
    return (icons.length ? icons : [...desktop.querySelectorAll('button,a[href],[role="button"]')]).some(isReachable);
}

const COLUMNS = [0.1, 0.3, 0.5, 0.7, 0.9], ROWS = [0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.93];
/** 锁屏点哪里都能解锁，所以看屏幕上够不够地方点到它。范围按外面那层算：锁屏自己可能被缩小或移走。 */
export function isLockScreenUsable(): boolean | null {
    const lock = document.querySelector('.sully-lockscreen'), area = lock?.parentElement?.getBoundingClientRect();
    if (!lock || !area) return null;
    const hits = ROWS.flatMap(y => COLUMNS.map(x => lock.contains(document.elementFromPoint(area.left + area.width * x, area.top + area.height * y))));
    return hits.filter(Boolean).length >= hits.length / 4;
}

// 停用再测时元素自带的过渡会让样式慢慢变回去，读到的还是停用前的值。放进级联层，压过系统样式里的 !important
const STILL_CSS = '@layer sully-system-guard{*,*::before,*::after{transition:none!important}}';
/**
 * 无法使用、并且拿掉这份样式就恢复，才算是它造成的：教程、更新公告这类全屏浮层同样会挡住桌面。
 * unknown 表示还得不出结论：界面没渲染出来，或拿掉样式也不能用。停用和恢复在同一段同步代码里完成，不会画出来。
 */
export function checkSystemStyle(sheet: CSSStyleSheet, usable: () => boolean | null): 'ok' | 'broken' | 'unknown' {
    const now = usable();
    if (now !== false) return now ? 'ok' : 'unknown';
    const still = document.head.appendChild(document.createElement('style'));
    still.textContent = STILL_CSS;
    sheet.disabled = true;
    try { return usable() ? 'broken' : 'unknown'; }
    finally {
        sheet.disabled = false;
        void document.body.offsetWidth; // 先算完样式再放开过渡
        still.remove();
    }
}
export const isModalOpen = () => openModals().length > 0 || document.documentElement.hasAttribute(MODAL_OPEN_ATTR);
