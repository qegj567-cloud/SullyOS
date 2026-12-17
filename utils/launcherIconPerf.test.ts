// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppID } from '../types';
import Launcher from '../apps/Launcher';
import * as os from '../context/OSContext';
import { setReducedBlurPreference } from './blurPolicy';

const stub = vi.hoisted(() => ({
    platform: 'web', customApps: true,
    getCustomApps: vi.fn(async () => []),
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
vi.mock('./iosPackage', () => ({ packageHas: () => stub.customApps, IS_IOS_PACKAGE: false }));
vi.mock('./blobRef', () => ({ useBlobRefUrl: stub.icon }));
vi.mock('./devDebug', () => ({ isDevDebugAvailable: () => false, subscribeDevDebugAvailability: () => {} }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../hooks/useConfirmDialog', () => ({ useConfirmDialog: () => ({}) }));
vi.mock('../hooks/useLocalBackHandler', () => ({ useLocalBackHandler: () => {} }));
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

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    stub.platform = 'web';
    stub.customApps = true;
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
    const swipe = (el: Element, from: number, to: number) => {
        const touch = (clientX: number) => ({clientX, clientY: 120, identifier: 1});
        act(() => {
            el.dispatchEvent(Object.assign(new Event('touchstart', {bubbles:true}), {touches:[touch(from)]}));
            el.dispatchEvent(Object.assign(new Event('touchend', {bubbles:true}), {changedTouches:[touch(to)]}));
        });
    };
    swipe(camera, 250, 100);
    expect(host.querySelector('.launcher-pages')).toBeNull();
    const modal = front.appendChild(document.createElement('section'));
    modal.setAttribute('role','dialog');
    swipe(front, 250, 100);
    expect(host.querySelector('.launcher-pages')).toBeNull();
    modal.remove();
    swipe(front, 250, 100);
    expect(front.hasAttribute('inert')).toBe(true);
    swipe(host.querySelector('.launcher-pages')!, 100, 250);
    expect(front.hasAttribute('inert')).toBe(false);
    swipe(front, 250, 100);
    fire(host.querySelector('.special-board-tools button:nth-child(2)')!, 'click');
    swipe(host.querySelector('.launcher-pages')!, 100, 250);
    expect(host.querySelector('.launcher-editing')).toBeTruthy();
});

it.each(['mobilegame','tamagotchi'])('%s 翻到第二页才挂载组件，整理只改组件页，返回后释放组件',async skin=>{
    const theme={skin,launcherLayouts:{portrait:{items:[{id:'music',page:0,col:2,row:3}]}},
        launcherWidgetInstances:{'widget:photo#normal':{config:{image:'private-image'}}}};
    const updateTheme=vi.fn();
    await render({theme,updateTheme});
    expect(host.querySelector('.launcher-grid')).toBeNull();
    fire(host.querySelector('.special-widget-tab')!,'click');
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
    fire(host.querySelector('.special-widget-tab')!,'click');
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

it('Android 长按整理时移动副本且不加载 App，松手移除副本', async () => {
    stub.platform = 'android';
    const { openApp } = await render();
    vi.useFakeTimers();
    const surface = host.querySelector<HTMLElement>('.launcher-desktop')!;
    surface.setPointerCapture = vi.fn();
    const icon = button(AppID.SpaceManager);
    fire(icon, 'pointerdown');
    act(() => vi.advanceTimersByTime(550));
    const ghost = document.querySelector<HTMLElement>('.launcher-drag-ghost')!;
    expect(surface.classList.contains('launcher-editing')).toBe(true);
    const left = ghost.style.left;
    fire(icon, 'pointermove', 124);
    expect(ghost.style.left).toBe(left);
    expect(ghost.style.transform).toContain('translate3d(24px, 0px, 0)');
    fire(icon, 'pointerup', 124);
    fire(button(AppID.Chat), 'click');
    expect(document.querySelector('.launcher-drag-ghost')).toBeNull();
    expect(openApp).not.toHaveBeenCalled();
    expect(stub.preload).not.toHaveBeenCalled();
});
