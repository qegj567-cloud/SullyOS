// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RunningReindeer } from './RunningReindeer';

const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
});

it('只提示时使用无操作的状态栏，不显示返回箭头', () => {
    act(() => root.render(h(RunningReindeer)));
    expect(host.querySelector('[role=status]')?.textContent).toBe('特别时光加载中……');
    expect(host.querySelector('button, [tabindex], .f5r-arrow')).toBeNull();
    expect(host.querySelector('.f5r-art')?.getAttribute('aria-hidden')).toBe('true');
});

it('加载、完成和中断都能从按钮返回，状态改变不会自行触发', () => {
    const onClick = vi.fn();
    for (const [state, text] of [['loading', '特别时光加载中……'], ['done', '返回特别时光'], ['failed', '继续处理']]) {
        act(() => root.render(h(RunningReindeer, { onClick, done: state === 'done', failed: state === 'failed' })));
        const button = host.querySelector('button')!;
        expect(button.dataset.state).toBe(state);
        expect(button.type).toBe('button');
        expect(button.textContent).toContain(text);
        expect(button.querySelector('.f5r-arrow')).not.toBeNull();
        expect(onClick).not.toHaveBeenCalled();
        act(() => button.click());
        expect(onClick).toHaveBeenCalledOnce();
        onClick.mockClear();
    }
});
