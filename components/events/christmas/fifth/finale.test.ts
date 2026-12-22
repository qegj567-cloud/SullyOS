// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Finale, type Phase } from './Finale';
import { WindowSound } from './sound';

vi.mock('./Duet', () => ({ Duet: () => null }));
vi.mock('./sky', () => ({ Sky: () => null, Coffee: () => null }));
vi.mock('./windowPrint', () => ({ WindowPrint: () => null }));

const host = document.createElement('div');
const narration = ['街灯亮了。', '有人在笑。', '隔着玻璃。'];
const advance = vi.fn();
const mount = (phase:Phase) => act(() => root.render(h(Finale, {
    phase, name:'小雪', narration, wake:'看窗外。', wish:'圣诞快乐。', muted:false, drawing:[],
    onPhase:advance, onDraw:vi.fn(), onExit:vi.fn(), onMute:vi.fn(), onFinish:vi.fn(),
})));
let root: ReturnType<typeof createRoot>;
const pass = (ms:number) => act(() => { vi.advanceTimersByTime(ms); });
const click = (id:string) => act(() => host.querySelector<HTMLButtonElement>('[data-act="'+id+'"]')!.click());

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    advance.mockReset();
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it.each([0,1,2,3,4,5])('黑幕逐页等点击，选项 %i 的回应不会自动退出', i => {
    const knock = vi.spyOn(WindowSound.prototype, 'knock');
    mount('black');
    for (const text of narration) {
        pass(120000);
        expect(host.textContent).toContain(text);
        expect(host.querySelector('.fv5-choices')).toBeNull();
        click('narrate');
    }
    pass(120000);
    const buttons = host.querySelectorAll<HTMLButtonElement>('.fv5-choices button');
    expect(buttons).toHaveLength(6);
    expect(new Set(Array.from(buttons, b => b.style.animationDelay)).size).toBe(6);
    click('answer-'+i);
    const reply = host.textContent;
    pass(120000);
    expect(host.textContent).toBe(reply);
    expect(host.querySelector('.fv5-choices')).toBeNull();
    expect(advance).not.toHaveBeenCalled();
    expect(knock).not.toHaveBeenCalled();
    click('knock');
    pass(510);
    pass(510);
    expect(knock).toHaveBeenCalledTimes(2);
    expect(advance.mock.calls).toEqual([['return']]);
});

it('两段旋律在五和四之间留白，回到窗边读完台词才继续', () => {
    const chime = vi.spyOn(WindowSound.prototype, 'countdown');
    mount('count');
    for (let n=10; n>=5; n--) {
        expect(host.querySelector('.fv5-count')?.getAttribute('data-number')).toBe(String(n));
        pass(n === 5 ? 640 : 1000);
    }
    expect(advance.mock.calls).toEqual([['black']]);
    mount('black');
    pass(120000);
    expect(chime.mock.calls.flat()).toEqual([10,9,8,7,6,5]);
    mount('return');
    expect(host.textContent).toContain('看窗外。');
    pass(2500);
    for (let n=4; n>=1; n--) pass(1000);
    expect(chime.mock.calls.flat()).toEqual([10,9,8,7,6,5,4,3,2,1]);
    expect(advance.mock.calls).toEqual([['black'],['fireworks']]);
});
