import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import './FullscreenLayer.css';

// 从聊天消息里打开时，React 事件会沿组件树冒泡到消息上，触发长按、多选
const stop = (event: React.SyntheticEvent) => event.stopPropagation();

// 旧 WebView 没有 showModal，退回固定定位
const show = (element: HTMLDialogElement) => { if (element.showModal) element.showModal(); else element.setAttribute('open', ''); };

/**
 * 看大图、裁剪这类黑底全屏层。用原生 <dialog> 的 showModal 进浏览器顶层：
 * 从别的 <dialog> 里打开时，只挂到 body 会被压在下面、点不到。返回键和 Esc 都先关这一层。
 */
export default function FullscreenLayer({ label, onClose, onKeyDown, children }: {
    label: string; onClose: () => void; onKeyDown?: (event: React.KeyboardEvent) => void; children: React.ReactNode;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useLocalBackHandler(() => { onClose(); return true; }, 130);
    useModalOpenMarker(true);
    // layout effect：清理要赶在节点移除之前，close() 才能把焦点还给原来的按钮
    useLayoutEffect(() => {
        const element = ref.current!;
        show(element);
        return () => { if (element.close) element.close(); else element.removeAttribute('open'); };
    }, []);
    return createPortal(<dialog ref={ref} className="fullscreen-layer" aria-label={label}
        onCancel={event => { event.stopPropagation(); if (event.target !== event.currentTarget) return; event.preventDefault(); onClose(); }}
        // 安卓的返回手势可能跳过 cancel 直接关掉；自己清理时也会触发 close，那时已经重新打开或卸载
        onClose={event => {
            event.stopPropagation();
            if (event.target !== event.currentTarget || event.currentTarget.open) return;
            onClose();
            // 正在保存时调用方不让关，把被系统关掉的这层重新打开
            setTimeout(() => { if (ref.current && !ref.current.open) show(ref.current); });
        }}
        onKeyDown={event => { event.stopPropagation(); onKeyDown?.(event); }}
        onPointerDown={stop} onPointerMove={stop} onPointerUp={stop} onPointerCancel={stop}
        onTouchStart={stop} onTouchMove={stop} onTouchEnd={stop} onMouseDown={stop} onMouseUp={stop}
        onContextMenu={stop} onClick={stop}>{children}</dialog>, document.body);
}
