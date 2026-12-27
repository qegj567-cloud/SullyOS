import { useLayoutEffect, useRef, type RefObject } from 'react';
import { watchChatDecorations } from './chatDecorationViewport';
import '../components/chat/ChatDecorationViewport.css';

/** Install before the first scrollHeight read, including async history loads. */
export function useChatDecorationViewport(
    scrollRef: RefObject<HTMLElement>,
    conversationId: string | undefined,
    enabled: boolean,
) {
    const watcher = useRef<ReturnType<typeof watchChatDecorations>>();
    useLayoutEffect(() => {
        if (!enabled || !scrollRef.current) return;
        watcher.current = watchChatDecorations(scrollRef.current);
        return () => {
            watcher.current?.disconnect();
            watcher.current = undefined;
        };
    }, [scrollRef, conversationId, enabled]);
    // MutationObserver runs after React layout effects. Drain only new rows
    // now so scrolling to the tail never starts every off-screen animation.
    useLayoutEffect(() => { watcher.current?.flush(); });
}

// iOS 上列表高度和滚动位置在同一帧里改，WebKit 约 30ms 后会把旧的滚动位置写回来：
// 贴底的会话被弹离底部，或者停在超出范围的位置、底下空一块。这段时间里逐帧改回去。
const HOLD_MS = 400;

/** 键盘、输入框、工具栏和求助卡片改变列表高度时，原本在末尾的会话继续露出最新消息。 */
export function useChatViewportAnchor(
    scrollRef: RefObject<HTMLElement>,
    conversationId: string | undefined,
    enabled: boolean,
) {
    useLayoutEffect(() => {
        const element = scrollRef.current;
        if (!enabled || !element) return;
        let height = element.clientHeight;
        const atBottom = () => element.scrollHeight - element.scrollTop - element.clientHeight <= 96;
        let followBottom = atBottom();
        let holdUntil = 0;
        let holdFrame = 0;
        const settle = () => {
            const max = element.scrollHeight - element.clientHeight;
            if (followBottom ? Math.abs(element.scrollTop - max) > 1 : element.scrollTop > max + 1) element.scrollTop = max;
            if (performance.now() < holdUntil) holdFrame = requestAnimationFrame(settle);
            else holdUntil = 0;
        };
        // 用户自己开始滚动就立刻放手
        const release = () => {
            cancelAnimationFrame(holdFrame);
            holdUntil = 0;
        };
        const onScroll = () => {
            // WebKit 可先派发尺寸变化引起的 scroll，再通知 ResizeObserver。
            // 此时不能把原本贴底的用户误判为正在上翻历史；上面说的回写也会派发 scroll，同样不算。
            if (!holdUntil && element.clientHeight === height) followBottom = atBottom();
        };
        const onResize = () => {
            const nextHeight = element.clientHeight;
            if (!nextHeight || nextHeight === height) return;
            // 同一帧里刚发了消息、已经滚到底，但 scroll 事件还没派发：按变化前的高度再看一次
            followBottom ||= element.scrollHeight - element.scrollTop - height <= 96;
            height = nextHeight;
            cancelAnimationFrame(holdFrame);
            holdUntil = performance.now() + HOLD_MS;
            settle();
        };
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize);
        observer?.observe(element);
        // 老 WebView 没有 ResizeObserver 时，等视口事件后的布局完成再取尺寸。
        let frame = 0;
        const onViewportResize = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(onResize);
        };
        if (!observer) {
            window.addEventListener('resize', onViewportResize);
            window.visualViewport?.addEventListener('resize', onViewportResize);
        }
        element.addEventListener('scroll', onScroll, { passive: true });
        const gestures = ['touchstart', 'pointerdown', 'wheel'] as const;
        gestures.forEach(type => element.addEventListener(type, release, { passive: true }));
        return () => {
            observer?.disconnect();
            element.removeEventListener('scroll', onScroll);
            gestures.forEach(type => element.removeEventListener(type, release));
            release();
            window.removeEventListener('resize', onViewportResize);
            window.visualViewport?.removeEventListener('resize', onViewportResize);
            cancelAnimationFrame(frame);
        };
    }, [scrollRef, conversationId, enabled]);
}
