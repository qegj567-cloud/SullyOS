import { useLayoutEffect, useState } from 'react';
import { openModals } from '../../utils/elementPickSession';
import { minUsableViewportHeight } from '../../utils/iosStandalone';

/**
 * 不受用户自定义 CSS 影响的最上层宿主，「选择元素」和系统样式的确认条共用。
 * 界面画在它的 Shadow DOM 里，宿主样式全部内联 !important：用户的 CSS 再坏也藏不掉它。
 */
const HOST_STYLE = 'all:initial!important;position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;z-index:2147483647!important;';

/**
 * 模态 <dialog> 会让自己以外的整个页面 inert，连顶层的 popover 也点不了，只有它的后代例外。
 * 所以有弹窗时把宿主搬进最上层的弹窗，关掉后再搬出来；宿主同时是 popover，位置按视口算，不受弹窗的 transform 和 overflow 影响。
 *
 * role 传 dialog 的理由：聊天的加号面板点到外面会收起，它把 role=dialog 里的点按当作面板内操作。
 */
export function useOverlayHost(role: 'dialog' | 'region', label: string) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  // 观察器回调里的错误到不了错误边界，转到渲染里抛
  if (failure) throw failure.error;
  useLayoutEffect(() => {
    const element = document.createElement('div');
    element.style.cssText = HOST_STYLE;
    element.setAttribute('role', role);
    element.setAttribute('aria-label', label);
    const popover = typeof element.showPopover === 'function';
    if (popover) element.setAttribute('popover', 'manual');
    element.attachShadow({ mode: 'open' });
    // 自己的点按不能冒泡给所在的弹窗，很多弹窗点到就关
    const swallow = (event: Event) => event.stopPropagation();
    const kinds = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchmove', 'touchend', 'keydown', 'keyup', 'wheel'];
    kinds.forEach(kind => element.addEventListener(kind, swallow));

    let order: HTMLDialogElement[] = [];
    const place = () => {
      const opened = openModals();
      // 打开顺序就是层叠顺序，DOM 顺序不是；新出现的排在最后
      order = [...order.filter(dialog => opened.includes(dialog)), ...opened.filter(dialog => !order.includes(dialog))];
      const parent = order[order.length - 1] ?? document.documentElement;
      if (element.parentNode !== parent) parent.append(element);
      if (popover && !element.matches(':popover-open')) element.showPopover();
    };
    try { place(); } catch (error) { element.remove(); /* 这里抛出后 React 不会执行清理 */ throw error; }
    // 键盘不改变 fixed 的范围：iOS Safari 有时把整页往上推，有时直接盖住下半屏。键盘开着时把宿主收到看得见的那一块，
    // 里面的界面照常按宿主的上下边定位。低于 minUsableViewportHeight 的是键盘动画期间的错误读数。
    const viewport = window.visualViewport;
    const fit = () => {
      element.style.setProperty('top', '0', 'important');
      element.style.removeProperty('height');
      const full = element.getBoundingClientRect();
      if (!viewport || viewport.height <= minUsableViewportHeight() || viewport.height >= full.height - 100) return;
      element.style.setProperty('top', `${viewport.pageTop - window.scrollY - full.top}px`, 'important');
      // 定高度而不是定下边距：iOS 安装包里随后整个网页也会变矮，下边距会被扣两遍
      element.style.setProperty('height', `${viewport.height}px`, 'important');
    };
    fit();
    window.addEventListener('resize', fit); viewport?.addEventListener('resize', fit); viewport?.addEventListener('scroll', fit);
    const observer = new MutationObserver(() => { try { place(); } catch (error) { setFailure({ error }); } });
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    setHost(element);
    return () => {
      observer.disconnect(); element.remove();
      window.removeEventListener('resize', fit); viewport?.removeEventListener('resize', fit); viewport?.removeEventListener('scroll', fit);
    };
  }, [role, label]);
  return host;
}

/** Shadow DOM 里进不来 Tailwind，浮条、按钮这些两边都用的样式写在这里。 */
export const OVERLAY_BAR_STYLE = `
  * { box-sizing:border-box; }
  .bar, .panel { position:absolute; pointer-events:auto; background:#fff; color:#1e293b; border:1px solid #e2e8f0; border-radius:16px;
    box-shadow:0 6px 24px #0f172a33; font:14px/1.45 system-ui,sans-serif; color-scheme:light; user-select:none; -webkit-user-select:none; -webkit-tap-highlight-color:transparent; }
  /* 宽度不能随 left 收缩：居中和拖到右侧时可用宽度变小，按钮文字会被挤成竖排 */
  .bar { display:flex; align-items:center; padding:4px; width:max-content; }
  .bar.home { left:50%; transform:translateX(-50%); bottom:min(calc(var(--safe-bottom, 0px) + 96px), calc(100% - 62px)); }
  button { font:inherit; font-weight:600; min-height:44px; min-width:44px; padding:0 14px; border:0; border-radius:12px; background:#f1f5f9; color:#475569; touch-action:manipulation; cursor:pointer; }
  button:disabled { opacity:.4; cursor:default; }
  button:focus-visible { outline:2px solid var(--primary-text, #626e53); outline-offset:1px; }
  .primary { background:var(--primary-fill, #6c7a5c); color:var(--on-primary, #fff); }
  .plain { background:transparent; }
`;
