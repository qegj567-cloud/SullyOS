import React, { useCallback, useEffect, useRef } from 'react';

/**
 * 为横向滚动条（活页书签栏、日历图层筛选条、常吃/快捷条）提供桌面端鼠标左键按住拖拽滑动，
 * 同时兼容鼠标滚轮横向滚动，并在发生拖拽位移后自动拦截松手误触点击。
 * 触屏设备保持原生惯性滑动，互不干扰。
 */
export function useHorizontalDragScroll<T extends HTMLElement = HTMLDivElement>() {
    const ref = useRef<T | null>(null);
    const stateRef = useRef({
        down: false,
        moved: false,
        startX: 0,
        startScrollLeft: 0,
        suppressClickUntil: 0,
    });

    useEffect(() => {
        const handleMove = (e: MouseEvent) => {
            const st = stateRef.current;
            const el = ref.current;
            if (!st.down || !el) return;
            const dx = e.clientX - st.startX;
            if (!st.moved && Math.abs(dx) > 5) {
                st.moved = true;
                el.dataset.dragging = 'true';
            }
            if (st.moved) {
                e.preventDefault();
                el.scrollLeft = st.startScrollLeft - dx;
            }
        };

        const handleUp = () => {
            const st = stateRef.current;
            const el = ref.current;
            if (!st.down) return;
            st.down = false;
            if (el) {
                delete el.dataset.dragging;
            }
            if (st.moved) {
                st.suppressClickUntil = Date.now() + 120;
                st.moved = false;
            }
        };

        window.addEventListener('mousemove', handleMove, { passive: false });
        window.addEventListener('mouseup', handleUp);
        window.addEventListener('blur', handleUp);
        return () => {
            window.removeEventListener('mousemove', handleMove);
            window.removeEventListener('mouseup', handleUp);
            window.removeEventListener('blur', handleUp);
        };
    }, []);

    const onMouseDown = useCallback((e: React.MouseEvent<T>) => {
        if (e.button !== 0) return;
        const el = ref.current;
        if (!el) return;
        stateRef.current.down = true;
        stateRef.current.moved = false;
        stateRef.current.startX = e.clientX;
        stateRef.current.startScrollLeft = el.scrollLeft;
    }, []);

    const onClickCapture = useCallback((e: React.MouseEvent<T>) => {
        if (Date.now() < stateRef.current.suppressClickUntil) {
            e.preventDefault();
            e.stopPropagation();
            stateRef.current.suppressClickUntil = 0;
        }
    }, []);

    const onDragStart = useCallback((e: React.DragEvent<T>) => {
        e.preventDefault();
    }, []);

    const onWheel = useCallback((e: React.WheelEvent<T>) => {
        const el = ref.current;
        if (!el || el.scrollWidth <= el.clientWidth) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
            el.scrollLeft += e.deltaY;
        }
    }, []);

    return {
        ref,
        dragScrollProps: {
            ref,
            onMouseDown,
            onClickCapture,
            onDragStart,
            onWheel,
        },
    };
}
