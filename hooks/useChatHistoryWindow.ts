import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';
import { createChatHistoryWindow, expandChatHistoryWindow, type ChatHistoryWindowRange } from '../utils/chatHistoryWindow';

const WINDOW_RADIUS = 25;
const WINDOW_BATCH_SIZE = 30;
const EDGE_DISTANCE = 96;

/** 能跳到原消息的页面（查找聊天记录、收藏）：away 是已经跳走、隐藏着等返回。 */
export type JumpSourcePage = 'closed' | 'open' | 'away';

/**
 * 跳到旧消息后的浏览窗口，私聊和群聊共用：只挂目标前后一小段，滑到边缘再按批次续载。
 * 整段历史一次挂上去，几千条气泡会卡住甚至闪退。列表和总数由聊天页提供，range 为 null 表示停在最新处。
 */
export function useChatHistoryWindow(scrollRef: React.RefObject<HTMLElement>) {
    const [range, setRange] = useState<ChatHistoryWindowRange | null>(null);
    const [flashMsgId, setFlashMsgId] = useState<number | null>(null);
    const rangeRef = useRef<ChatHistoryWindowRange | null>(null);
    const totalRef = useRef(0);
    const loadingRef = useRef(false);
    const prependAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
    const scrollEnabledRef = useRef(false);
    const unlockTimerRef = useRef<number | undefined>(undefined);
    const flashTimerRef = useRef<number | undefined>(undefined);

    const reset = useCallback((next: ChatHistoryWindowRange | null, total: number, flashId: number | null) => {
        window.clearTimeout(unlockTimerRef.current);
        window.clearTimeout(flashTimerRef.current);
        rangeRef.current = next;
        totalRef.current = total;
        loadingRef.current = false;
        prependAnchorRef.current = null;
        scrollEnabledRef.current = false;
        setRange(next);
        setFlashMsgId(flashId);
    }, []);

    const close = useCallback(() => reset(null, 0, null), [reset]);
    useEffect(() => () => {
        window.clearTimeout(unlockTimerRef.current);
        window.clearTimeout(flashTimerRef.current);
    }, []);

    /** 列表已经换成整段记录之后调用；find 返回目标消息的节点。 */
    const open = useCallback((messageId: number, targetIndex: number, total: number, find: () => Element | null | undefined) => {
        reset(createChatHistoryWindow(total, targetIndex, WINDOW_RADIUS), total, messageId);
        // 等窗口节点挂上 DOM 再定位；定位动画结束后才开放边缘续载，避免滚动动画
        // 自己触发 onScroll，提前改动窗口。
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if (!rangeRef.current) return;
            find()?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            window.clearTimeout(unlockTimerRef.current);
            unlockTimerRef.current = window.setTimeout(() => { scrollEnabledRef.current = true; }, 450);
        }));
        flashTimerRef.current = window.setTimeout(() => setFlashMsgId(null), 2200);
    }, [reset]);

    const extend = useCallback((direction: 'older' | 'newer') => {
        const scroller = scrollRef.current;
        const current = rangeRef.current;
        if (!scroller || !current || loadingRef.current) return;
        const next = expandChatHistoryWindow(current, totalRef.current, direction, WINDOW_BATCH_SIZE);
        if (next.start === current.start && next.end === current.end) return;
        loadingRef.current = true;
        if (direction === 'older') {
            // 前插消息会把当前内容整体向下顶；记录原高度，提交 DOM 后补偿差值，
            // 用户看到的位置就不会突然跳走。
            prependAnchorRef.current = { scrollHeight: scroller.scrollHeight, scrollTop: scroller.scrollTop };
        }
        rangeRef.current = next;
        setRange(next);
    }, [scrollRef]);

    useLayoutEffect(() => {
        if (!range) return;
        const anchor = prependAnchorRef.current;
        const scroller = scrollRef.current;
        if (anchor && scroller) scroller.scrollTop = anchor.scrollTop + (scroller.scrollHeight - anchor.scrollHeight);
        prependAnchorRef.current = null;
        loadingRef.current = false;
    }, [range, scrollRef]);

    /** 接在消息列表的 onScroll 上。 */
    const handleScroll = useCallback(() => {
        const scroller = scrollRef.current;
        if (!scroller || !scrollEnabledRef.current || !rangeRef.current) return;
        if (scroller.scrollTop <= EDGE_DISTANCE) extend('older');
        else if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= EDGE_DISTANCE) extend('newer');
    }, [extend, scrollRef]);

    /** 浏览期间来了新消息或删了消息，续载要按新的总数算。 */
    const syncTotal = useCallback((total: number) => { if (rangeRef.current) totalRef.current = total; }, []);
    /** 异步回调里判断此刻是否在翻旧消息，不受闭包里旧 range 影响。 */
    const isOpen = useCallback(() => rangeRef.current !== null, []);

    return { range, flashMsgId, open, close, extend, handleScroll, syncTotal, isOpen };
}
