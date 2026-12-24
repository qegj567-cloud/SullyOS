// @vitest-environment jsdom
/** 真实桌面上的「选择元素」：从组件库的「组件样式」出发，回来时重新进整理模式、打开组件库并停在那一页。 */
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Launcher from '../apps/Launcher';
import ElementPickerSlot from '../components/os/ElementPickerSlot';
import { AppID } from '../types';
import { trackEvent } from './analytics';
import { endElementPick } from './elementPickSession';

const stub = vi.hoisted(() => ({ loadApps: undefined as undefined | (() => void) }));
let state: Record<string, any>;
const listeners = new Set<() => void>();
const set = (patch: object) => { state = { ...state, ...patch }; listeners.forEach(listener => listener()); };
vi.mock('../context/OSContext', () => ({
    useOS: () => React.useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state),
    isPaperWallpaper: () => false,
}));
vi.mock('./customApps/installed', async original => {
    const real = await original<typeof import('./customApps/installed')>();
    return { ...real, useInstalledCustomApps: () => {
        const [loaded, setLoaded] = React.useState(false);
        stub.loadApps = () => setLoaded(true);
        return { apps: [], loaded };
    } };
});
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('../components/os/MobileGameHome', () => ({ default: () => '手游桌面' }));
vi.mock('../components/launcher/widgetRegistry', () => ({ launcherWidgetComponent: () => () => null }));
class FakePointerEvent extends MouseEvent { pointerId = 1; isPrimary = true; }

let root: Root;
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('PointerEvent', FakePointerEvent);
    state = { activeApp: AppID.Launcher, theme: {}, customIcons: {}, unreadMessages: {}, characters: [], groups: [], addToast: vi.fn(), updateTheme: vi.fn(), openApp: (activeApp: string) => set({ activeApp }) };
    vi.mocked(trackEvent).mockClear();
    root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(async () => { await act(async () => { endElementPick(); root.unmount(); }); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

const settle = () => act(async () => { await settleTurns(50); });
const button = (scope: ParentNode, label: string) => [...scope.querySelectorAll('button')].filter(item => item.textContent === label || item.getAttribute('aria-label') === label).pop();
const press = async (scope: ParentNode, label: string) => { const found = button(scope, label); expect(found, label).toBeTruthy(); await act(async () => found!.click()); await settle(); };
const picker = () => document.querySelector('[role=dialog][aria-label="选择元素"]')!.shadowRoot!;
const area = () => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="组件样式 CSS"]');

it.each([['默认桌面', undefined], ['特殊桌面的组件页', 'mobilegame']])('%s', async (_name, skin) => {
    set({ theme: { skin } });
    const Shell = () => React.useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state).activeApp === AppID.Launcher ? React.createElement(Launcher) : null;
    await act(async () => root.render(React.createElement(React.Fragment, null, React.createElement(Shell), React.createElement('b', { id: 'target', className: 'sully-widget' }), React.createElement(ElementPickerSlot))));
    await settle();
    if (skin) {
        await act(async () => { document.querySelector('.special-home-front')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' })); }); await settle();
        await press(document, '添加组件');
    } else {
        const grid = document.querySelector('.launcher-pages')!;
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        await act(async () => { grid.dispatchEvent(new FakePointerEvent('pointerdown', { bubbles: true, clientX: 5, clientY: 5 })); vi.advanceTimersByTime(3000); });
        vi.useRealTimers(); await settle();
        await press(document, '添加组件');
    }
    await press(document, '组件样式');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area(), '.sully-widget-card{}'); area()!.dispatchEvent(new Event('input', { bubbles: true })); });
    await press(document, '选择元素');
    await vi.waitFor(() => expect(picker().textContent).toContain('浏览'));
    expect(area()).toBeNull(); expect(document.querySelector('.launcher-editing')).toBeNull();
    await act(async () => set({ activeApp: AppID.Settings })); await settle();
    await press(picker(), '选择');
    await act(async () => { for (const kind of ['pointerdown', 'pointerup']) document.getElementById('target')!.dispatchEvent(new FakePointerEvent(kind, { bubbles: true, composed: true, cancelable: true })); });
    await press(picker(), '使用');
    expect(state.activeApp).toBe(AppID.Launcher);
    // 自定义 App 的列表没读出来之前不进整理模式：工作布局会漏掉它们
    expect(document.querySelector('.launcher-editing')).toBeNull();
    await act(async () => stub.loadApps!()); await settle();
    expect(document.querySelector('.launcher-editing')).not.toBeNull();
    expect(area()!.value).toBe('.sully-widget-card{}\n\n.sully-widget {\n  \n}');
    // 拾取带来的退出和重新进入不算一次新的整理，点「完成」时才报一次
    const count = (name: string) => vi.mocked(trackEvent).mock.calls.filter(([event]) => event === name).length;
    expect(['进入桌面整理模式', '打开桌面组件库', '完成桌面整理'].map(count)).toEqual([1, 1, 0]);
    await press(document, '完成');
    expect(count('完成桌面整理')).toBe(1);
});
