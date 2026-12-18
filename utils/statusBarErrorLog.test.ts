// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import StatusBar from '../components/os/StatusBar';
import * as logExport from './networkRequestSource';
import * as diagnostics from './networkFailureDiagnosis';
import * as errorCheck from './errorSelfCheck';

const state = vi.hoisted(() => ({
    virtualTime: { hours: 9, minutes: 0 }, theme: {},
    systemLogs: [] as { id: string; message: string }[], clearLogs: vi.fn(),
}));
vi.mock('../context/OSContext', () => ({ useOS: () => state }));
vi.mock('../context/osStatus', () => ({ useOSStatus: (select: (status: typeof state) => unknown) => select(state) }));
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
const render = () => act(() => root.render(React.createElement(StatusBar)));
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label);
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    state.theme = {};
    state.virtualTime = { hours: 9, minutes: 0 };
    state.systemLogs = [{ id: 'a', message: 'first error' }];
    host = document.createElement('div'); document.body.appendChild(host);
    root = createRoot(host); render();
});
afterEach(() => {
    act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});
it('does not inspect log contents or serialize them on ordinary status bar renders', () => {
    const readMessage = vi.fn(() => 'backing store');
    const selfCheck = vi.spyOn(errorCheck, 'selfCheck');
    const network = vi.spyOn(diagnostics, 'shouldShowNetworkSelfCheck');
    const serialize = vi.spyOn(logExport, 'serializeSystemLogsExport');
    state.systemLogs = [{ id: 'b', get message() { return readMessage(); } }];
    state.virtualTime = { hours: 9, minutes: 1 };
    render();
    expect(host.textContent).toContain('09:01');
    expect(readMessage).not.toHaveBeenCalled();
    expect(selfCheck).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    act(() => button('查看报错')!.click());
    expect(selfCheck).toHaveBeenCalled();
    expect(network).toHaveBeenCalled();
    expect(serialize).not.toHaveBeenCalled();
    expect(host.textContent).toContain('backing store');
    act(() => button('关闭')!.click());
    readMessage.mockClear();
    render();
    expect(readMessage).not.toHaveBeenCalled();
    expect(button('查看报错')).toBeUndefined();
});

it('updates the battery only while the clock is visible, independently of error alerts', async () => {
    const battery = Object.assign(new EventTarget(), { level: 0.58, charging: false });
    const getBattery = vi.fn(async () => battery);
    const remove = vi.spyOn(battery, 'removeEventListener');
    vi.stubGlobal('navigator', { getBattery });
    state.theme = { statusBarMode: 'hidden' };
    render();
    expect(host.textContent).not.toContain('09:00');
    expect(button('查看报错')).toBeTruthy();
    expect(getBattery).not.toHaveBeenCalled();
    state.theme = { statusBarMode: 'compact' };
    await act(async () => { root.render(React.createElement(StatusBar)); });
    expect(host.textContent).toContain('58%');
    battery.level = 0.61;
    battery.charging = true;
    act(() => { battery.dispatchEvent(new Event('chargingchange')); });
    expect(host.textContent).toContain('61%');
    state.theme = { statusBarMode: 'standard' };
    render();
    expect(getBattery).toHaveBeenCalledTimes(1);
    state.theme = { statusBarMode: 'hidden' };
    render();
    expect(remove.mock.calls.map(([name]) => name)).toEqual(['levelchange', 'chargingchange']);
    state.theme = { statusBarMode: 'standard' };
    await act(async () => { root.render(React.createElement(StatusBar)); });
    act(() => root.render(null));
    expect(remove).toHaveBeenCalledTimes(4);
});

it('does not attach a late battery listener after unmount', async () => {
    const battery = new EventTarget();
    const add = vi.spyOn(battery, 'addEventListener');
    let resolve!: (value: EventTarget) => void;
    const pending = new Promise<EventTarget>(done => { resolve = done; });
    const getBattery = vi.fn(() => pending);
    vi.stubGlobal('navigator', { getBattery });
    state.theme = { statusBarMode: 'hidden' };
    render();
    state.theme = { statusBarMode: 'standard' };
    render();
    expect(getBattery).toHaveBeenCalledOnce();
    act(() => root.render(null));
    await act(async () => { resolve(battery); await pending; });
    expect(add).not.toHaveBeenCalled();
});

it('acknowledges viewed logs without clearing them and alerts again on a new error', () => {
    act(() => button('查看报错')!.click());
    state.systemLogs.unshift({ id: 'b', message: 'arrived while reading' }); render();
    act(() => button('关闭')!.click());
    expect(button('查看报错')).toBeUndefined();
    expect(state.clearLogs).not.toHaveBeenCalled();
    state.systemLogs.unshift({ id: 'c', message: 'new error' }); render();
    act(() => button('查看报错')!.click());
    expect(host.textContent).toContain('first error');
    expect(host.textContent).toContain('new error');
});
it.each([true, false])('shows the actual clipboard outcome (success=%s)', async success => {
    const writeText = vi.fn(async (_text: string) => { if (!success) throw new Error('denied'); });
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    act(() => button('查看报错')!.click());
    await act(async () => button('复制全部')!.click());
    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedObj = JSON.parse(writeText.mock.calls[0][0]);
    expect(copiedObj.count).toBe(1);
    expect(copiedObj.build?.appVersion).toBeTruthy();
    expect(copiedObj.environment).toBeTruthy();
    expect(copiedObj.logs).toEqual(state.systemLogs);
    expect(host.querySelector('[role="status"]')?.textContent).toContain(success ? '已复制全部日志' : '自动复制失败');
    if (!success) expect(host.querySelector('textarea')?.value).toContain('first error');
});

it('keeps silent background logs in exportable list without triggering the red alert pill', () => {
    state.systemLogs = [{ id: 'silent-1', message: 'weather 502', silent: true } as any];
    render();
    expect(button('查看报错')).toBeUndefined();
    state.systemLogs = [{ id: 'loud-1', message: 'chat 500' }, ...state.systemLogs];
    render();
    expect(button('查看报错')).toBeTruthy();
    act(() => button('查看报错')!.click());
    expect(host.textContent).toContain('weather 502');
    expect(host.textContent).toContain('chat 500');

    // 即使数组首条随后又插入了新的 silent 日志，点关闭后红条也必须正常收起
    state.systemLogs = [{ id: 'silent-2', message: 'dialog mirror', silent: true } as any, ...state.systemLogs];
    render();
    act(() => button('关闭')!.click());
    expect(button('查看报错')).toBeUndefined();
});

it('报错胶囊亮着时让自定义 App 的顶部胶囊往下让一格，看过之后收回', () => {
    const space = () => document.documentElement.style.getPropertyValue('--sully-error-pill-space');
    expect(button('查看报错')).toBeTruthy();
    expect(space()).toBe('3rem');
    act(() => button('查看报错')!.click());
    act(() => button('关闭')!.click());
    expect(button('查看报错')).toBeUndefined();
    expect(space()).toBe('');
});
