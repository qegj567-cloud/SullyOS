import { useEffect } from 'react';

// 悬浮球挂在 App 容器外、层级压过 App 里的弹窗，只能靠根节点上的标记让它们自己让开（见 docs/ui-conventions.md「弹窗」）
export const MODAL_OPEN_ATTR = 'data-sully-modal-open';

let openCount = 0;

/** 登记一个打开的弹窗，返回撤销函数；多个弹窗叠开时全部撤销后才摘掉标记，撤销函数重复调用只算一次。 */
export function markModalOpen(): () => void {
    const root = document.documentElement;
    openCount += 1;
    root.setAttribute(MODAL_OPEN_ATTR, '');
    let released = false;
    return () => {
        if (released) return;
        released = true;
        openCount = Math.max(0, openCount - 1);
        if (openCount === 0) root.removeAttribute(MODAL_OPEN_ATTR);
    };
}

/** 弹窗打开期间在根节点挂 data-sully-modal-open，关闭或卸载时撤掉。 */
export function useModalOpenMarker(open: boolean): void {
    useEffect(() => (open && typeof document !== 'undefined' ? markModalOpen() : undefined), [open]);
}
