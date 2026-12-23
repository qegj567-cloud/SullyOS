// @vitest-environment jsdom
import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RunningReindeer } from './RunningReindeer';
import { FifthRibbon, useFifthTrip } from './FifthPresence';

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

it('加载、完成、失败和暂停都能从按钮返回，状态改变不会自行触发', () => {
    const onClick = vi.fn();
    for (const [state, text] of [['loading', '特别时光加载中……'], ['done', '返回特别时光'],
        ['failed', '特别时光 · 生成失败'], ['interrupted', '特别时光已暂停']]) {
        act(() => root.render(h(RunningReindeer, { onClick, done: state === 'done', failed: state === 'failed', interrupted: state === 'interrupted' })));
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

const action = (name: string) => host.querySelector<HTMLButtonElement>('[data-act="'+name+'"]');
it('前台失败可重试或暂离，后台重试先返回再打开确认，暂停只允许返回或收起', async () => {
    const calls: string[] = [];
    const props = {leave:()=>calls.push('leave'), resume:()=>calls.push('resume'), dismiss:()=>calls.push('dismiss'),
        retryRef:{current:()=>calls.push('confirm')}};
    await act(async()=>root.render(h(FifthRibbon,{...props,state:'failed',foreground:true})));
    expect(host.querySelector('[role=status]')?.textContent).toContain('生成失败');
    expect(action('retry-fifth')?.getAttribute('aria-haspopup')).toBe('dialog');
    expect(action('dismiss-fifth')).toBeNull();
    expect(calls).toEqual([]);
    act(()=>action('retry-fifth')!.click());
    act(()=>action('leave-fifth')!.click());
    expect(calls).toEqual(['confirm','leave']);
    act(()=>root.render(h(FifthRibbon,{...props,state:'failed',foreground:false})));
    expect(action('dismiss-fifth')).toBeNull();
    expect(action('leave-fifth')).toBeNull();
    act(()=>host.querySelector<HTMLButtonElement>('button.f5-reindeer')!.click());
    expect(calls).toEqual(['confirm','leave','resume']);
    act(()=>action('retry-fifth')!.click());
    expect(calls.slice(-2)).toEqual(['resume','confirm']);
    act(()=>root.render(h(FifthRibbon,{...props,state:'interrupted',foreground:false})));
    expect(action('retry-fifth')).toBeNull();
    act(()=>action('dismiss-fifth')!.click());
    expect(calls.at(-1)).toBe('dismiss');
});

it('前后台切换保留同一重试入口，上锁即移除，解锁后不恢复旧回调',()=>{
    let trip!:ReturnType<typeof useFifthTrip>;
    function Probe({foreground,blocked}:{foreground:boolean;blocked:boolean}){
        trip=useFifthTrip(foreground,blocked);
        return null;
    }
    const render=(foreground:boolean,blocked=false)=>act(()=>root.render(h(Probe,{foreground,blocked})));
    render(true);
    const ref=trip.retryRef;
    ref.current=vi.fn();
    act(()=>trip.report('interrupted'));
    expect(trip.visible).toBe(false);
    act(()=>trip.report('failed'));
    expect(trip.visible).toBe(true);
    render(false);
    expect(trip.visible).toBe(true);
    expect(trip.retryRef).toBe(ref);
    render(false,true);
    expect(trip.keep||trip.visible).toBe(false);
    expect(ref.current).toBeUndefined();
    render(false);
    expect(trip.state).toBe('idle');
    expect(trip.visible).toBe(false);
});
