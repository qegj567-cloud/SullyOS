// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSegmentMenuGesture } from '../components/novel/useSegmentMenuGesture';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const onOpen = vi.fn();
const onMenuClick = vi.fn();

const Probe: React.FC = () => {
    const gesture = useSegmentMenuGesture<string>(onOpen);
    return React.createElement(React.Fragment, null,
        React.createElement('div', { id: 'seg', ...gesture('seg-1') }, '正文'),
        // 代表长按后弹出的菜单按钮：抬手那一下的 click 会落在它上面
        React.createElement('button', { id: 'menu', onClick: onMenuClick }, '编辑'));
};

const click = (selector: string) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    act(() => { host.querySelector(selector)!.dispatchEvent(event); });
    return event;
};

const pointer = (type: string, init: { x?: number; y?: number; pointerType?: string }) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.x ?? 0, clientY: init.y ?? 0 });
    Object.defineProperties(event, {
        pointerType: { value: init.pointerType ?? 'touch' },
        pointerId: { value: 1 },
        isPrimary: { value: true },
    });
    act(() => { host.querySelector('#seg')!.dispatchEvent(event); });
};

beforeEach(() => {
    vi.useFakeTimers();
    onOpen.mockReset();
    onMenuClick.mockReset();
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    act(() => root.render(React.createElement(Probe)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); });

describe('段落菜单手势', () => {
    it('触屏按住够久才打开菜单', () => {
        pointer('pointerdown', {});
        act(() => { vi.advanceTimersByTime(599); });
        expect(onOpen).not.toHaveBeenCalled();
        act(() => { vi.advanceTimersByTime(1); });
        expect(onOpen).toHaveBeenCalledWith('seg-1');
    });

    it('短按或滑动（滚动）都不打开', () => {
        pointer('pointerdown', {});
        pointer('pointerup', {});
        pointer('pointerdown', {});
        pointer('pointermove', { y: 20 });
        act(() => { vi.advanceTimersByTime(1000); });
        expect(onOpen).not.toHaveBeenCalled();
    });

    it('长按打开后，抬手带出的第一个 click 被吞掉，之后的点击照常', () => {
        pointer('pointerdown', {});
        act(() => { vi.advanceTimersByTime(600); });
        expect(onOpen).toHaveBeenCalledTimes(1);
        pointer('pointerup', {});
        expect(click('#menu').defaultPrevented).toBe(true);
        expect(onMenuClick).not.toHaveBeenCalled();
        click('#menu');
        expect(onMenuClick).toHaveBeenCalledTimes(1);
    });

    it('抬手后过了 400ms 没有 click，就不再拦截', () => {
        pointer('pointerdown', {});
        act(() => { vi.advanceTimersByTime(600); });
        pointer('pointerup', {});
        act(() => { vi.advanceTimersByTime(400); });
        click('#menu');
        expect(onMenuClick).toHaveBeenCalledTimes(1);
    });

    it('普通轻点和右键都不吞点击', () => {
        pointer('pointerdown', {});
        pointer('pointerup', {});
        click('#menu');
        const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        act(() => { host.querySelector('#seg')!.dispatchEvent(menu); });
        click('#menu');
        expect(onMenuClick).toHaveBeenCalledTimes(2);
    });

    it('鼠标按住不计时（留给拖选），右键打开同一个菜单', () => {
        pointer('pointerdown', { pointerType: 'mouse' });
        act(() => { vi.advanceTimersByTime(1000); });
        expect(onOpen).not.toHaveBeenCalled();
        const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        act(() => { host.querySelector('#seg')!.dispatchEvent(event); });
        expect(onOpen).toHaveBeenCalledWith('seg-1');
        expect(event.defaultPrevented).toBe(true);
    });
});
