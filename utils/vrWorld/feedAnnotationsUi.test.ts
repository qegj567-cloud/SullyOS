// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VRFeedAnnotations } from '../../apps/vrWorld/VRFeedAnnotations';
import type { VRCardMeta } from '../../types';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onJump = vi.fn();
function session(start: number): VRCardMeta {
    return { vrCard: true, room: 'library', activity: '', novelId: '同一本书',
        annotationRefs: Array.from({ length: 6 }, (_, i) => ({ segIdx: start + i, text: `批注${start + i}` })) };
}
beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
    onJump.mockClear();
});
afterEach(() => act(() => root.unmount()));

it('两轮阅读各自折叠，展开上一轮可从第六条跳回当轮原文', () => {
    act(() => root.render(createElement(React.Fragment, null, ...[20, 10].map(start =>
        createElement(VRFeedAnnotations, { key: start, meta: session(start), onJump })))));
    const [latest, older] = Array.from(container.children);
    const toggle = older.querySelector<HTMLButtonElement>('[aria-expanded]')!;
    expect(toggle.textContent).toBe('展开其余 3 条批注');
    expect(older.textContent).not.toContain('批注13');
    act(() => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(older.querySelectorAll('button')).toHaveLength(7);
    expect(latest.textContent).not.toContain('批注23');
    act(() => older.querySelectorAll('button')[5].click());
    expect(onJump).toHaveBeenCalledWith('同一本书', 15);
    act(() => toggle.click());
    expect(older.textContent).not.toContain('批注15');
});

it('仅存摘要的旧动态可展开，少于四条时直接显示全部', () => {
    const meta = { ...session(0), annotationRefs: [], annotationExcerpts: ['一', '二', '三', '四'] };
    act(() => root.render(createElement(VRFeedAnnotations, { meta, onJump })));
    act(() => container.querySelector('button')!.click());
    expect(container.textContent).toContain('四');
    expect(container.querySelectorAll('button')).toHaveLength(1);
    act(() => root.render(createElement(VRFeedAnnotations, { meta: { ...meta, annotationExcerpts: ['一', '二', '三'] }, onJump })));
    expect(container.textContent).toBe('一二三');
    expect(container.querySelector('button')).toBeNull();
});
