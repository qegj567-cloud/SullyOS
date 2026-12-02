import type React from 'react';
import { useEffect, useRef } from 'react';

/**
 * 长按到点时手指还按着，菜单或确认框已经弹出；抬手带出的那一下 click 会落到刚弹出的按钮或遮罩上
 * （中间的段落直接点中「编辑」，靠上的点中遮罩把菜单关掉）。这里在长按触发时挂一个捕获阶段的拦截，
 * 吞掉同一次抬手后 400ms 内的第一个 click；手势被取消就直接撤掉。返回撤销函数。
 * 只在长按计时触发时调用，鼠标右键和普通轻点都不经过这里。
 */
export const swallowLiftClick = (pointerId?: number): (() => void) => {
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    // 兜底：一直收不到抬手（比如事件被别处吞了），5 秒后自动撤掉，免得误吞之后的正常点击
    const safetyTimer = setTimeout(() => stop(), 5000);
    const onClick = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); stop(); };
    const onUp = (e: PointerEvent) => {
        if (pointerId !== undefined && e.pointerId !== pointerId) return;
        window.removeEventListener('pointerup', onUp, true);
        graceTimer = setTimeout(stop, 400);
    };
    const stop = () => {
        window.removeEventListener('click', onClick, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', stop, true);
        clearTimeout(safetyTimer);
        if (graceTimer) clearTimeout(graceTimer);
    };
    window.addEventListener('click', onClick, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', stop, true);
    return stop;
};

/**
 * 段落的操作菜单手势：触屏长按、鼠标右键都打开同一个菜单。
 * 门槛照聊天气泡的长按：按住 600ms 才算，手指移动超过 10px（滚动）或被浏览器接管（pointercancel）就作废，短按不触发。
 * 仓库里的长按都写在各自组件里（聊天气泡、攻略本、生活记录），没有可导入的公共 hook，这里单独成文件方便测试。
 * 鼠标不走长按计时，免得按住拖选正文时弹菜单；已经选中了这一段里的文字时，右键交还给浏览器（方便复制）。
 * 长按打开后会吞掉抬手那一下的 click，见 swallowLiftClick。
 */
export const useSegmentMenuGesture = <T,>(onOpen: (item: T) => void) => {
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const startRef = useRef({ x: 0, y: 0, pointerId: -1 });
    const stopSwallowRef = useRef<(() => void) | null>(null);
    const clear = () => {
        if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    };
    useEffect(() => () => { clear(); stopSwallowRef.current?.(); }, []);

    return (item: T) => ({
        onPointerDown: (e: React.PointerEvent) => {
            if (e.pointerType === 'mouse' || !e.isPrimary) return;
            startRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
            clear();
            const { pointerId } = e;
            timerRef.current = setTimeout(() => {
                timerRef.current = null;
                stopSwallowRef.current?.();
                stopSwallowRef.current = swallowLiftClick(pointerId);
                onOpen(item);
            }, 600);
        },
        onPointerMove: (e: React.PointerEvent) => {
            if (e.pointerId !== startRef.current.pointerId) return;
            if (Math.abs(e.clientX - startRef.current.x) > 10 || Math.abs(e.clientY - startRef.current.y) > 10) clear();
        },
        onPointerUp: clear,
        onPointerCancel: clear,
        onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
            const selection = window.getSelection();
            if (selection && !selection.isCollapsed && selection.anchorNode && e.currentTarget.contains(selection.anchorNode)) return;
            e.preventDefault();
            clear();
            onOpen(item);
        },
    });
};
