// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useChatHistoryWindow } from '../hooks/useChatHistoryWindow';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('跳到旧消息后的浏览窗口（私聊、群聊共用）', () => {
    let root: Root;
    let api: ReturnType<typeof useChatHistoryWindow>;
    const scroller = { scrollTop: 0, scrollHeight: 1000, clientHeight: 500 };
    const Probe = () => { api = useChatHistoryWindow({ current: scroller as unknown as HTMLElement }); return null; };

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
        Object.assign(scroller, { scrollTop: 0, scrollHeight: 1000 });
        root = createRoot(document.createElement('div'));
        act(() => root.render(React.createElement(Probe)));
    });
    afterEach(() => { act(() => root.unmount()); vi.useRealTimers(); });

    it('只取目标前后一段并滚过去，描边两秒后消失', () => {
        const target = document.createElement('div');
        target.scrollIntoView = vi.fn();
        act(() => api.open(9001, 4000, 10000, () => target));
        expect(api.range).toEqual({ start: 3975, end: 4026 });
        expect(api.flashMsgId).toBe(9001);
        act(() => { vi.advanceTimersByTime(100); });
        expect(target.scrollIntoView).toHaveBeenCalledTimes(1);
        act(() => { vi.advanceTimersByTime(2200); });
        expect(api.flashMsgId).toBeNull();
        expect(api.isOpen()).toBe(true);
    });

    it('定位动画期间不续载，之后滑到上缘接着载并保持看到的位置', () => {
        act(() => api.open(1, 4000, 10000, () => null));
        act(() => { vi.advanceTimersByTime(100); });
        act(() => api.handleScroll());
        expect(api.range!.start).toBe(3975);
        act(() => { vi.advanceTimersByTime(500); });
        scroller.scrollTop = 40;
        act(() => { api.handleScroll(); scroller.scrollHeight = 1600; });
        expect(api.range).toEqual({ start: 3945, end: 4026 });
        expect(scroller.scrollTop).toBe(640);
    });

    it('停在最新处时来了新消息，还能继续向下载；离开后不再续载', () => {
        act(() => api.open(1, 49, 50, () => null));
        expect(api.range!.end).toBe(50);
        act(() => { api.syncTotal(53); api.extend('newer'); });
        expect(api.range!.end).toBe(53);
        act(() => api.close());
        expect(api.isOpen()).toBe(false);
        act(() => api.extend('newer'));
        expect(api.range).toBeNull();
    });
});
