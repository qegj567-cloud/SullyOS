// @vitest-environment jsdom
import { act, createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { inks } from '../window/stencils';
import { Duet } from './Duet';
import type { Drawing } from './marks';
import { WindowSound } from './sound';

vi.mock('../window/studio', () => ({ paintPane: vi.fn(), frostBase: vi.fn() }));
vi.mock('./CompanyScene', () => ({ Portrait: () => null }));

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('接着彩笔自动画、应邀点图都只擦雾，重做不改原来的笔触', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.useFakeTimers();
    const host = document.createElement('div');
    const root = createRoot(host);
    const sound = new WindowSound();
    let saved: Drawing = [];
    function Preview() {
        const [drawing, set] = useState<Drawing>([]);
        return h(Duet, {
            name: '小雪', sketches: ['鲸鱼'], drawing, reduced: true, paused: false, sound, count: vi.fn(),
            onDraw: next => { saved = next; set(next); },
        });
    }
    const click = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click());
    try {
        act(() => root.render(h(Preview)));
        click('[data-act=kit]');
        click('[data-act=pen]');
        click('[data-color="' + inks[2] + '"]');
        act(() => { host.querySelector('canvas[data-act=glass]')!
            .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
        act(() => { vi.advanceTimersByTime(1500); });
        expect(saved[0].style).toMatchObject({ kind: 'pen', colors: [inks[2]] });
        expect(saved[0].style?.mist).toBeUndefined();
        expect(saved[1].style).toMatchObject({ motif: '鲸鱼', mist: true });
        click('[data-act=motifs]');
        click('[data-motif=雪人]');
        expect(saved[2].style).toMatchObject({ motif: '雪人', mist: true });
        const original = JSON.parse(JSON.stringify(saved));
        click('[data-act=undo]');
        click('[data-act=redo]');
        expect(saved).toEqual(original);
    } finally {
        act(() => root.unmount());
    }
});
