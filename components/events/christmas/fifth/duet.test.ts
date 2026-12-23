// @vitest-environment jsdom
import { act, createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { paintPane } from '../window/studio';
import { Duet } from './Duet';
import { drawings } from './handDrawings.json';
import type { Drawing } from './marks';
import { WindowSound } from './sound';

vi.mock('../window/studio', () => ({ paintPane: vi.fn(), frostBase: vi.fn() }));
vi.mock('./CompanyScene', () => ({ Portrait: () => null }));

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('全屏窗面没有选图、图章和画具，玩家落笔和撤回都不会打断角色', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout','requestAnimationFrame','cancelAnimationFrame','performance'] });
    const host = document.createElement('div');
    const root = createRoot(host);
    const sound = new WindowSound();
    let saved: Drawing = [];
    function Preview({ paused }: { paused: boolean }) {
        const [drawing, set] = useState<Drawing>([]);
        return h(Duet, {
            name: '小雪', sketches: ['鲸鱼','雪人'], drawing, reduced: false, paused, sound, count: vi.fn(),
            onDraw: next => { saved = next; set(next); },
        });
    }
    const mount = (paused: boolean) => act(() => root.render(h(Preview, { paused })));
    const click = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click());
    const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
    const tap = () => act(() => { host.querySelector('canvas[data-act=glass]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    const time = () => vi.mocked(paintPane).mock.calls.at(-1)![3];
    try {
        mount(false);
        expect(host.querySelector('[data-act=complete],[data-act=motifs],[data-act=auto],[data-act=partner]')).toBeNull();
        pass(1000);
        tap();
        expect(host.querySelector('[data-act=kit],[data-act=stamp],[data-act=pen],[data-act=clear]')).toBeNull();
        pass(800);
        expect(saved.map(m => m.by)).toEqual(['me', 'partner']);
        expect(saved[1].style).toMatchObject({ motif: '鲸鱼', mist: true });
        expect(saved[1].paths.map(p => p.length)).toEqual(drawings.鲸鱼.paths.map(p => p.length));
        pass(2400);
        tap();
        expect(saved[2].style).toMatchObject({ kind: 'pen', mist: true });
        const [, , events, t] = vi.mocked(paintPane).mock.calls.at(-1)!;
        expect(t).toBeGreaterThan(2000);
        expect(events[1].paths.at(-1)!.points.at(-1)!.t).toBeGreaterThan(t);
        expect(events[2].at).toBeLessThanOrEqual(t);
        mount(true);
        const elapsed = time();
        pass(10000);
        mount(false);
        expect(time()).toBeCloseTo(elapsed, -1);
        const before = saved;
        click('[data-act=undo]');
        click('[data-act=undo]');
        expect(saved).toEqual([before[1]]);
        expect(time()).toBeLessThan(3000);
        pass(4000);
        pass(4000);
        expect(saved.map(m => m.style?.motif)).toEqual(['鲸鱼', '雪人']);
        tap();
        expect(saved[2].by).toBe('me');
        click('[data-act=undo]');
        pass(60000);
        expect(saved.map(m => m.style?.motif)).toEqual(['鲸鱼', '雪人']);
    } finally {
        act(() => root.unmount());
    }
});
