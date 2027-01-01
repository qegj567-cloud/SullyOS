// 顶部可点的横幅：点开直达，上滑、点关闭或几秒后收起。什么时候出由调用处决定。
// 一次只显示一条：后到的等前一条收起再出，从看得见的时候开始计时。排队放在这里，各调用处不用知道还有谁。
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { X } from '@phosphor-icons/react';
import './topNotice.css';

/** 上滑多少像素算收起。 */
const SWIPE_UP_PX = 16;
const SHOW_MS = 8_000;

let queue: readonly symbol[] = [];
const listeners = new Set<() => void>();
const setQueue = (next: readonly symbol[]) => { queue = next; listeners.forEach(listener => listener()); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

const TopNotice: React.FC<{
    icon: React.ReactNode; title: string; message: string;
    /** 读屏用的名称，如「哔哔新互动提醒」。 */
    label: string;
    className?: string; onOpen: () => void; onClose: () => void;
}> = ({ icon, title, message, label, className = '', onOpen, onClose }) => {
    const [id] = useState(() => Symbol(label));
    const shown = useSyncExternalStore(subscribe, () => queue[0] === id, () => false);
    useLayoutEffect(() => {
        setQueue([...queue, id]);
        return () => setQueue(queue.filter(item => item !== id));
    }, [id]);
    const close = useRef(onClose);
    close.current = onClose;
    // 内容变了（又来了新的）重新计时
    useEffect(() => {
        if (!shown) return;
        const timer = setTimeout(() => close.current(), SHOW_MS);
        return () => clearTimeout(timer);
    }, [shown, message]);
    const startY = useRef<number | null>(null);
    if (!shown) return null;
    return <aside className={`top-notice animate-fade-in ${className}`} role="status" aria-label={label}
        onPointerDown={event => { startY.current = event.clientY; }}
        // 触屏按下后移动事件一直发给按下的元素，滑出横幅也收得到
        onPointerMove={event => { if (startY.current !== null && startY.current - event.clientY > SWIPE_UP_PX) { startY.current = null; onClose(); } }}
        onPointerUp={() => { startY.current = null; }} onPointerCancel={() => { startY.current = null; }}>
        {icon}
        <button type="button" className="top-notice-open" onClick={onOpen}><strong>{title}</strong><span>{message}</span><small>查看</small></button>
        <button type="button" className="top-notice-close" aria-label={`收起${label}`} onClick={onClose}><X size={17} /></button>
    </aside>;
};

export default TopNotice;
