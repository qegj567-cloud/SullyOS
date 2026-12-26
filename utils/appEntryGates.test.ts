// @vitest-environment jsdom
/** 真的跑一遍 iOS 包的启动入口：同意隐私政策之前不读商店地区，年龄确认通过之前不挂载应用、不启动收件。 */
import React, { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { acceptLegalConsent } from './legalConsent';

const native = vi.hoisted(() => ({ getIosStoreRegion: vi.fn(), getIosSystemRegion: vi.fn(), requestIosAgeRange: vi.fn() }));
const started = vi.hoisted(() => ({ runtime: vi.fn(), scheduler: vi.fn(), push: vi.fn() }));
vi.mock('./iosAppIdentity', () => native);
vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));
vi.mock('../App', () => ({ default: () => React.createElement('p', null, 'APP') }));
vi.mock('../components/DatabaseGuard', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('./activeMsgRuntime', () => ({ ActiveMsgRuntime: { init: started.runtime } }));
vi.mock('./vrWorld/scheduler', () => ({ VRScheduler: { resume: started.scheduler } }));
vi.mock('./iosNativePush', () => ({ initIosNativePush: started.push }));
vi.mock('./iosHaptics', () => ({ installIosHaptics: () => {} }));
vi.mock('./keepAlive', () => ({ KeepAlive: { init: async () => {} } }));
vi.mock('./db', () => ({ openDB: async () => {} }));
vi.mock('./databaseHealth', () => ({ checkDatabaseReadable: async () => {}, pendingDatabaseLoss: () => null }));
vi.mock('./userSpaceData', () => ({ restoreSpaceCatalog: async () => {} }));
vi.mock('./userSpaces', () => ({ prepareSpaceDocuments: async () => {} }));
vi.mock('./analytics', () => ({ initAnalytics: () => {} }));
vi.mock('./localGenInterruption', () => ({ installLocalGenInterruptionWatch: () => {} }));
vi.mock('./iosStandalone', () => ({ installIOSStandaloneWorkaround: () => {} }));
vi.mock('./iosStatusBarEdge', () => ({ installIOSStatusBarEdge: () => () => {} }));

const text = () => document.getElementById('root')!.textContent;
const start = () => act(async () => { await import('../appEntry'); });
const click = (selector: string) => act(async () => { document.querySelector<HTMLElement>(selector)!.click(); });
const readRegion = () => native.getIosStoreRegion.mock.calls.length + native.getIosSystemRegion.mock.calls.length;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.resetModules();
    localStorage.clear();
    document.body.innerHTML = '<div id="root"></div>';
    native.getIosStoreRegion.mockReset().mockResolvedValue('JPN');
    native.getIosSystemRegion.mockReset().mockResolvedValue('JP');
    native.requestIosAgeRange.mockReset();
    for (const starter of Object.values(started)) starter.mockReset();
});
afterEach(() => { document.body.innerHTML = ''; });

it('首次启动：点同意之前不读地区、不启动收件，点同意之后才读', async () => {
    await start();
    expect(text()).toContain('使用前请确认');
    await act(async () => { await new Promise(resolve => { setTimeout(resolve, 20); }); });
    expect(readRegion()).toBe(0);
    for (const starter of Object.values(started)) expect(starter).not.toHaveBeenCalled();

    await click('[role="checkbox"], input[type="checkbox"]');
    expect(readRegion()).toBe(0);
    await click('button.bg-primary-fill');
    expect(native.getIosStoreRegion).toHaveBeenCalledTimes(1);
    expect(native.requestIosAgeRange).not.toHaveBeenCalled();
    await vi.waitFor(() => { for (const starter of Object.values(started)) expect(starter).toHaveBeenCalledTimes(1); });
    expect(text()).toBe('APP');
});

it('已确认过的设备：入口一加载就读，年龄确认用同一次结果', async () => {
    acceptLegalConsent();
    // 首次渲染之前就已经发起
    const { default: ReactDOM } = await import('react-dom/client');
    const readsAtFirstRender: number[] = [];
    const createRoot = ReactDOM.createRoot;
    vi.spyOn(ReactDOM, 'createRoot').mockImplementation((...args) => { readsAtFirstRender.push(native.getIosStoreRegion.mock.calls.length); return createRoot(...args); });
    await start();
    expect(readsAtFirstRender).toEqual([1]);
    expect(native.getIosStoreRegion).toHaveBeenCalledTimes(1);
    expect(text()).toBe('APP');
});

it('年龄确认没通过：不挂载应用，也不启动收件', async () => {
    acceptLegalConsent();
    native.getIosStoreRegion.mockResolvedValue('AUS');
    native.requestIosAgeRange.mockResolvedValue({ status: 'declined' });
    await start();
    await act(async () => { await new Promise(resolve => { setTimeout(resolve, 20); }); });
    expect(text()).toContain('需要确认年龄');
    for (const starter of Object.values(started)) expect(starter).not.toHaveBeenCalled();
});

it('网址直达协议正文时不读地区', async () => {
    acceptLegalConsent();
    window.history.replaceState(null, '', '/?legal=privacy');
    try {
        await start();
        // 正文是另外加载的，等它显示出来再结束，否则测试环境收掉之后才更新界面
        await vi.waitFor(async () => { await act(async () => {}); expect(text()).toContain('更新日期'); });
        expect(readRegion()).toBe(0);
    } finally { window.history.replaceState(null, '', '/'); }
});
