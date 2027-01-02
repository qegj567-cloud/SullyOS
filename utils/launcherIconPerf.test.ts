// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppID } from '../types';
import { appShortcutLaunch } from './appShortcutLaunch';
import Launcher from '../apps/Launcher';
import * as os from '../context/OSContext';
import { setReducedBlurPreference } from './blurPolicy';
import { handleLocalBack } from './localBackHandlers';
import { trackEvent } from './analytics';
import { stepSpring } from '../components/launcher/dragGhost';

const stub = vi.hoisted(() => ({
    platform: 'web', customApps: true,
    getCustomApps: vi.fn(async () => []),
    installed: null as null | { apps: unknown[] },
    icon: vi.fn((value?: string) => value),
    preload: vi.fn(),
}));
vi.mock('../context/OSContext', async () => {
    const react = await import('react');
    const context = react.createContext({});
    return { context, useOS: () => react.useContext(context), isPaperWallpaper: (wp: string) => wp === 'paper' };
});
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => stub.platform, isNativePlatform: () => stub.platform !== 'web' } }));
vi.mock('./db', () => ({ DB: { getCustomApps: stub.getCustomApps } }));
vi.mock('./customApps/installed', async original => {
    const real = await original<typeof import('./customApps/installed')>();
    return { ...real, useInstalledCustomApps: (enabled?: boolean) => stub.installed ?? real.useInstalledCustomApps(enabled) };
});
vi.mock('./iosPackage', () => ({ packageHas: (feature: string) => feature === 'customApps' || stub.customApps, IS_IOS_PACKAGE: false, IS_PACKAGED_APP: false }));
vi.mock('./blobRef', () => ({ useBlobRefUrl: stub.icon }));
vi.mock('./devDebug', () => ({ isDevDebugAvailable: () => false, subscribeDevDebugAvailability: () => {} }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({}) }));
vi.mock('../components/os/appPreload', async original => ({
    ...await original<typeof import('../components/os/appPreload')>(), preloadApp: stub.preload,
}));
vi.mock('../components/os/MobileGameHome', () => ({ default: () => '手游桌面' }));
vi.mock('../components/os/TamagotchiHome', () => ({ default: () => '电子宠物桌面' }));
vi.mock('../components/launcher/widgetRegistry', () => {
    const placeholder = () => null;
    return { launcherWidgetComponent: () => placeholder };
});
vi.mock('../components/launcher/WidgetGallery', () => ({ WidgetGallery: () => null }));
vi.mock('../components/launcher/WidgetCustomCss', () => ({ LauncherWidgetCssStyle: () => null }));
vi.mock('../components/launcher/WidgetInstanceSheet', () => ({ WidgetInstanceSheet: () => null }));

const { context } = os as unknown as { context: React.Context<Record<string, unknown>> };
let host: HTMLDivElement;
let root: Root;
const render = async (overrides = {}, staticPreview = false) => {
    const value = { theme: {}, customIcons: {}, unreadMessages: {}, openApp: vi.fn(), ...overrides };
    await act(async () => root.render(React.createElement(context.Provider, { value },
        React.createElement(Launcher, { staticPreview }))));
    return value;
};
const button = (id: string) => host.querySelector<HTMLButtonElement>(`[data-launcher-item="${id}"] button`)!;
const fire = (el: Element, event: string, clientX = 100) => {
    act(() => { el.dispatchEvent(new MouseEvent(event, { bubbles: true, cancelable: true, clientX })); });
};
const swipe=(el:Element,from:number,to:number,move?:()=>void,dy=0)=>{
    const touch=(clientX:number,clientY=120)=>({clientX,clientY,identifier:1});
    act(()=>{
        el.dispatchEvent(Object.assign(new Event('touchstart',{bubbles:true}),{touches:[touch(from)]}));
        move?.();
        el.dispatchEvent(Object.assign(new Event('touchend',{bubbles:true}),{changedTouches:[touch(to,120+dy)]}));
    });
};
const press=(el:Element,key:string)=>act(()=>{el.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key}));});

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    stub.platform = 'web';
    stub.customApps = true;
    stub.installed = null;
    host = document.createElement('div');
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    setReducedBlurPreference(false);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

it('静态预览和独立皮肤都跳过安装列表，切回网格后正常订阅', async () => {
    await render({}, true);
    fire(button(AppID.SpaceManager), 'pointerdown');
    expect(stub.preload).not.toHaveBeenCalled();
    await render({ theme: { skin: 'mobilegame' } });
    expect(host.textContent).toContain('手游桌面');
    expect(host.querySelector('.launcher-grid')).toBeNull();
    expect(stub.getCustomApps).not.toHaveBeenCalled();
    await render();
    expect(stub.getCustomApps).toHaveBeenCalledTimes(1);
    expect(button(AppID.SpaceManager)).toBeTruthy();
});

it('空白处左右划进入和返回组件页，手势不会抢占场景、抽屉和整理模式', async () => {
    await render({theme:{skin:'mobilegame'}});
    const front = host.querySelector('.special-home-front')!;
    const camera = front.appendChild(document.createElement('canvas'));
    expect(host.querySelector('.special-widget-tab')).toBeNull();
    swipe(camera, 250, 100);
    swipe(front, 30, 170, undefined, 125);
    swipe(front, 30, 53);
    swipe(front.appendChild(document.createElement('input')), 10, 140);
    expect(host.querySelector('.launcher-pages')).toBeNull();
    const modal = front.appendChild(document.createElement('section'));
    modal.setAttribute('role','dialog');
    swipe(front, 250, 100);
    expect(host.querySelector('.launcher-pages')).toBeNull();
    modal.remove();
    swipe(front, 250, 100);
    expect(front.hasAttribute('inert')).toBe(true);
    expect(host.querySelector('.special-widget-board')?.getAttribute('data-entry')).toBe('left');
    swipe(host.querySelector('.launcher-pages')!, 100, 250);
    expect(front.hasAttribute('inert')).toBe(false);
    swipe(front, 250, 100);
    fire(host.querySelector('.special-board-tools button:nth-child(2)')!, 'click');
    swipe(host.querySelector('.launcher-pages')!, 100, 250);
    expect(host.querySelector('.launcher-editing')).toBeTruthy();
    act(()=>{expect(handleLocalBack()).toBe(true);});
    expect(host.querySelector('.launcher-editing')).toBeNull();
    expect(host.querySelector('.launcher-pages')).toBeTruthy();
    act(()=>{expect(handleLocalBack()).toBe(true);});
    expect(host.querySelector('.launcher-pages')).toBeNull();
});

it('首页向右划可从全屏场景和图标进入，单页向左划返回，保留键盘入口和静态预览边界',async()=>{
    const theme={skin:'mobilegame'};
    await render({theme},true);
    const front=host.querySelector('.special-home-front')!;
    swipe(front,30,180);
    press(front,'ArrowRight');
    expect(host.querySelector('.launcher-pages')).toBeNull();
    await render({theme});
    const stage=front.appendChild(document.createElement('div'));
    stage.className='homely-scene';
    const scene=stage.appendChild(document.createElement('canvas'));
    stage.setAttribute('data-photo-active','true');
    swipe(scene,30,180);
    expect(host.querySelector('.launcher-pages')).toBeNull();
    stage.removeAttribute('data-photo-active');
    swipe(scene,30,180);
    expect(host.querySelector('.special-widget-board')?.getAttribute('data-entry')).toBe('right');
    swipe(host.querySelector('.launcher-widget-face')!,180,30);
    expect(host.querySelector('.launcher-pages')).toBeNull();
    const icon=front.appendChild(document.createElement('button'));
    press(icon,'ArrowRight');
    expect(host.querySelector('.launcher-pages')).toBeNull();
    swipe(icon,30,180);
    expect(host.querySelector('.launcher-pages')).toBeTruthy();
    press(host.querySelector('.special-widget-board')!,'Escape');
    expect(host.querySelector('.launcher-pages')).toBeNull();
    press(front,'ArrowRight');
    expect(host.querySelector('.launcher-pages')).toBeTruthy();
    expect(vi.mocked(trackEvent).mock.calls.filter(([name])=>name==='打开特殊桌面组件页')).toEqual([
        ['打开特殊桌面组件页',{皮肤:'手游',方式:'滑动'}],
        ['打开特殊桌面组件页',{皮肤:'手游',方式:'滑动'}],
        ['打开特殊桌面组件页',{皮肤:'手游',方式:'键盘'}],
    ]);
});

it('多页横滑优先，翻到边界后继续向外划才能回首页',async()=>{
    await render({theme:{skin:'mobilegame'}});
    const front=host.querySelector('.special-home-front')!;
    swipe(front,30,180);
    const pages=host.querySelector('.launcher-pages')!;
    Object.defineProperties(pages,{scrollWidth:{value:900},clientWidth:{value:300}});
    swipe(pages,260,80,()=>{pages.scrollLeft=300;});
    swipe(pages,260,80,()=>{pages.scrollLeft=600;});
    expect(host.querySelector('.launcher-pages')).toBe(pages);
    swipe(pages,80,260,()=>{pages.scrollLeft=300;});
    swipe(pages,80,260,()=>{pages.scrollLeft=0;});
    expect(host.querySelector('.launcher-pages')).toBe(pages);
    swipe(pages,80,260);
    expect(host.querySelector('.launcher-pages')).toBeNull();
});

it('组件页仅对边界外划阻止浏览器历史导航，页内翻动、纵向滚动和轻点交给浏览器',async()=>{
    await render({theme:{skin:'mobilegame'}});
    swipe(host.querySelector('.special-home-front')!,30,180);
    const pages=host.querySelector('.launcher-pages')!;
    Object.defineProperties(pages,{scrollWidth:{value:900},clientWidth:{value:300}});
    const prevented=(dx:number,dy=0)=>{
        const move=Object.assign(new Event('touchmove',{bubbles:true,cancelable:true}),
            {touches:[{clientX:100+dx,clientY:120+dy,identifier:1}]});
        swipe(pages,100,100+dx,()=>pages.dispatchEvent(move),dy);
        return move.defaultPrevented;
    };
    expect(prevented(20)).toBe(true);
    expect(prevented(-20)).toBe(false);
    expect(prevented(2)).toBe(false);
    expect(prevented(20,60)).toBe(false);
    pages.scrollLeft=300;
    expect(prevented(20)).toBe(false);
    expect(prevented(-20)).toBe(false);
    pages.scrollLeft=600;
    expect(prevented(-20)).toBe(true);
    expect(prevented(20)).toBe(false);
    expect(host.querySelector('.launcher-pages')).toBe(pages);
});

it('局部滚动和取消手势不翻页，鼠标拖动后抑制同一次释放引发的点击',async()=>{
    await render({theme:{skin:'mobilegame'}});
    const front=host.querySelector('.special-home-front')!;
    const list=front.appendChild(document.createElement('div'));
    list.style.overflowX='auto';
    Object.defineProperties(list,{scrollWidth:{value:600},clientWidth:{value:300}});
    swipe(list,240,80);
    swipe(front,240,80,()=>front.dispatchEvent(new Event('touchcancel',{bubbles:true})));
    expect(host.querySelector('.launcher-pages')).toBeNull();
    const target=front.appendChild(document.createElement('button'));
    const click=vi.fn();
    target.addEventListener('click',click);
    fire(target,'pointerdown',50);
    fire(target,'pointerup',200);
    expect(host.querySelector('.launcher-pages')).toBeTruthy();
    act(()=>{target.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1}));});
    expect(click).not.toHaveBeenCalled();
});

it.each(['mobilegame','tamagotchi'])('%s 翻到第二页才挂载组件，整理只改组件页，返回后释放组件',async skin=>{
    const theme={skin,launcherLayouts:{portrait:{items:[{id:'music',page:0,col:2,row:3}]}},
        launcherWidgetInstances:{'widget:photo#normal':{config:{image:'private-image'}}}};
    const updateTheme=vi.fn();
    await render({theme,updateTheme});
    expect(host.querySelector('.launcher-grid')).toBeNull();
    swipe(host.querySelector('.special-home-front')!,50,220);
    expect(host.querySelectorAll('[data-launcher-kind="widget"]')).toHaveLength(4);
    expect(host.querySelector('[data-launcher-item="widget:photo#normal"],[data-launcher-kind="app"]')).toBeNull();
    expect(stub.getCustomApps).not.toHaveBeenCalled();
    expect(updateTheme).not.toHaveBeenCalled();
    fire(host.querySelectorAll('.special-board-tools button')[1],'click');
    expect(host.querySelector('.launcher-editing')).toBeTruthy();
    await act(async()=>{host.querySelector<HTMLButtonElement>('[data-launcher-item="widget:clock"] .launcher-widget-remove')!.click();});
    const patch=updateTheme.mock.calls[0][0];
    expect(Object.keys(patch)).toEqual(['homeWidgetPage']);
    expect(patch.homeWidgetPage.launcherRemovedWidgets).toContain('widget:clock');
    expect(JSON.stringify(patch)).not.toContain('private-image');
    await render({theme:{...theme,...patch},updateTheme});
    fire(host.querySelector('.special-board-tools button')!,'click');
    expect(host.querySelector('.launcher-grid')).toBeNull();
    swipe(host.querySelector('.special-home-front')!,50,220);
    expect(host.querySelector('[data-launcher-item="widget:clock"]')).toBeNull();
    expect(host.querySelectorAll('[data-launcher-kind="widget"]')).toHaveLength(3);
});

it('未读变化只更新角标，换图只更新目标，点击使用最新回调，动森不加载被遮住的图', async () => {
    const first = await render();
    const count = host.querySelectorAll('[data-launcher-item] button').length;
    expect(count).toBeGreaterThan(10);
    stub.icon.mockClear();
    const next = await render({ unreadMessages: { alice: 3 } });
    expect(button(AppID.Chat).parentElement?.textContent).toContain('3');
    expect(stub.icon).not.toHaveBeenCalled();
    fire(button(AppID.Chat), 'click');
    expect(next.openApp).toHaveBeenCalledWith(AppID.Chat);
    expect(first.openApp).not.toHaveBeenCalled();

    const customIcons = { [AppID.SpaceManager]: 'blob:folder' };
    await render({ customIcons });
    expect(stub.icon).toHaveBeenCalledTimes(1);
    expect(button(AppID.SpaceManager).querySelector('img')?.src).toBe('blob:folder');
    stub.icon.mockClear();
    await render({ customIcons, theme: { skin: 'animalcrossing' } });
    expect(stub.icon).not.toHaveBeenCalledWith('blob:folder');
    expect(button(AppID.SpaceManager).querySelector('img')).toBeNull();
    await render({ customIcons, theme: { preserveCustomIconOutlines: true } });
    expect(button(AppID.SpaceManager).querySelector('img')?.className).toContain('object-contain');
});

it('减弱模糊和壁纸变化及时更新图标，网页按下时仍然预取', async () => {
    await render();
    const icon = button(AppID.Gallery);
    expect(icon.innerHTML).toContain('drop-shadow-');
    act(() => setReducedBlurPreference(true));
    expect(icon.innerHTML).not.toContain('drop-shadow-');
    await render({ theme: { wallpaper: 'paper', contentColor: '#123456' } });
    expect(icon.querySelector('span')?.style.color).toBe('rgb(18, 52, 86)');
    expect(icon.innerHTML).toContain('tracking-[0.08em]');
    fire(icon, 'pointerdown');
    fire(icon, 'pointercancel');
    expect(stub.preload).toHaveBeenCalledWith(AppID.Gallery);
});

it.each([
    ['default', 'android', ''], ['animalcrossing', 'android', ''],
    ['default', 'web', 'Android'], ['animalcrossing', 'web', 'HarmonyOS'],
])('%s 桌面 %s %s 取消、横滑不预取，点按只加载一次', async (skin, platform, ua) => {
    stub.platform = platform;
    if (ua) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
    const { openApp } = await render({ theme: { skin } });
    const icon = button(AppID.SpaceManager);
    const pages = host.querySelector<HTMLElement>('.launcher-pages')!;
    const offset = vi.spyOn(pages, 'offsetLeft', 'get').mockReturnValue(40);
    fire(icon, 'pointerdown');
    fire(icon, 'pointercancel');
    fire(icon, 'mousedown');
    fire(icon, 'mousemove', 60);
    fire(icon, 'mouseup', 60);
    fire(icon, 'click', 60);
    expect(pages.scrollLeft).toBe(40);
    expect(offset).not.toHaveBeenCalled();
    expect(stub.preload).not.toHaveBeenCalled();
    expect(openApp).not.toHaveBeenCalled();
    fire(icon, 'pointerdown');
    fire(icon, 'mousedown');
    fire(icon, 'pointerup');
    fire(icon, 'mouseup');
    expect(stub.preload).not.toHaveBeenCalled();
    fire(icon, 'click');
    expect(stub.preload.mock.calls).toEqual([[AppID.SpaceManager]]);
    expect(openApp.mock.calls).toEqual([[AppID.SpaceManager]]);
});

it('Android 长按拖动时副本跟手且不加载 App，松手落稳后换回真条目并退出整理', async () => {
    stub.platform = 'android';
    const { openApp } = await render();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    const surface = host.querySelector<HTMLElement>('.launcher-desktop')!;
    surface.setPointerCapture = vi.fn();
    const icon = button(AppID.SpaceManager);
    fire(icon, 'pointerdown');
    act(() => vi.advanceTimersByTime(550));
    const ghost = document.querySelector<HTMLElement>('.launcher-drag-ghost')!;
    expect(surface.classList.contains('launcher-editing')).toBe(true);
    const item = icon.parentElement!;
    const left = ghost.style.left;
    expect(item.style.visibility).toBe('hidden');
    fire(icon, 'pointermove', 124);
    expect(ghost.style.left).toBe(left);
    act(() => vi.advanceTimersByTime(400));
    expect(parseFloat(ghost.style.transform.slice('translate3d('.length))).toBeCloseTo(24, 0);
    fire(icon, 'pointerup', 124);
    // 松手后跟着的那次 click 不打开被拖的 App
    fire(icon, 'click', 124);
    // 副本飞向落点期间真条目不能露出来，否则会看到两个
    act(() => vi.advanceTimersByTime(32));
    expect(document.querySelector('.launcher-drag-ghost')).toBe(ghost);
    expect(item.style.visibility).toBe('hidden');
    act(() => vi.advanceTimersByTime(1100));
    expect(document.querySelector('.launcher-drag-ghost')).toBeNull();
    expect(item.style.visibility).toBe('');
    expect(surface.classList.contains('launcher-editing')).toBe(false);
    expect(openApp).not.toHaveBeenCalled();
    expect(stub.preload).not.toHaveBeenCalled();
});

it('自定义 App 在底栏里显示自己的图标，没有图标时显示名字首字', async () => {
    const icon = 'data:image/png;base64,iVBORw0KGgo=';
    const app = { source: 'unreviewed', disabled: false, fingerprint: 'x', widgets: [] };
    stub.installed = { apps: [{ ...app, id: 'demo.a', name: '账本', icon }, { ...app, id: 'demo.b', name: '日历', icon: '' }] };
    await render({ theme: { launcherDockOrder: ['capp:demo.a', 'capp:demo.b'] } });
    const dockItem = (id: string) => host.querySelector(`[data-launcher-kind="dock"][data-launcher-item="${id}"]`)!;
    expect(dockItem('capp:demo.a').querySelector('img')?.getAttribute('src')).toBe(icon);
    expect(dockItem('capp:demo.b').querySelector('button > div')?.textContent).toBe('日');
});

it('拖动弹簧在不同刷新率下走得一样，最后停在目标上', () => {
    const run = (fps: number, frames: number) => {
        const spring = { at: 0, velocity: 0 };
        for (let i = 0; i < frames; i++) stepSpring(spring, 100, { response: 0.38, damping: 0.82 }, 1 / fps);
        return spring.at;
    };
    expect(Math.abs(run(60, 6) - run(120, 12))).toBeLessThan(2);
    expect(run(60, 90)).toBeCloseTo(100, 1);
});

it('触屏保留分页位置，只挂当前和相邻页，键盘遍历能进入全部页面', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', addEventListener() {}, removeEventListener() {} }));
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320);
    await render();
    const pages = host.querySelector<HTMLElement>('.launcher-pages')!;
    const content = () => Array.from(pages.children, page => !!page.querySelector('[data-launcher-item]'));
    expect(pages.children.length).toBeGreaterThan(2);
    expect(content().slice(0, 3)).toEqual([true, true, false]);
    pages.scrollLeft = 640;
    fire(pages, 'scroll');
    expect(content().slice(0, 3)).toEqual([false, true, true]);
    press(pages, 'Tab');
    expect(content().every(Boolean)).toBe(true);
    pages.scrollLeft = 0;
    fire(pages, 'scroll');
    width.mockRestore();
});

it('组件选了「铺满格子」时换成按宽高比铺满的形状；一格宽的和自定义 App 的组件不受影响', async () => {
    const fill = { config: { face: 'fill' } };
    await render({ theme: { launcherWidgetInstances: { 'widget:clock': fill, 'widget:chatShortcut#a': fill } } });
    const shape = (id: string) => host.querySelector(`[data-launcher-item="${id}"]`)?.getAttribute('data-widget-shape');
    expect(shape('widget:clock')).toBe('fill');
    expect(shape('widget:character')).toBe('low');
    expect(shape('widget:chatShortcut#a')).toBe('narrow');
});

it('公告里点「去整理桌面」后，桌面挂载时直接进入整理模式，只进一次', async () => {
    appShortcutLaunch.request({ appId: AppID.Launcher, entryId: 'edit' });
    await render();
    expect(host.querySelector('.launcher-editing')).toBeTruthy();
    act(() => [...host.querySelectorAll('button')].find(item => item.textContent === '完成')!.click());
    await render({ customIcons: {} });
    expect(host.querySelector('.launcher-editing')).toBeNull();
});
