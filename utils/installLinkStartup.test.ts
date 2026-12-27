// @vitest-environment jsdom
// 真的挂载外壳，看启动后几件事的先后：安装链接要等版本公告，但只等本次弹出的那一条（docs/custom-apps.md「启动参数」「通用链接」）；
// 「恢复完成」提示关掉后才轮到公告，否则会被公告盖住。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const FINGERPRINT = 'a'.repeat(64);
const INSTALL_LINK = `/?install-app=${FINGERPRINT}`;
const { os, shell } = vi.hoisted(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    return {
        shell: { iosPackage: false, openUrl: null as null | ((event: { url: string }) => void) },
        os: {
            theme: { bootAnimationEnabled: false, wallpaper: '' }, customIcons: {}, isLocked: false, activeApp: 'launcher', isDataLoaded: true,
            virtualTime: { hours: 9, minutes: 0 }, unreadMessages: {}, characters: [], groups: [], toasts: [],
            suspendedCall: null, suspendedDate: null, activeCharacterId: null, activeCustomAppId: null,
            apiConfig: {}, memoryPalaceConfig: { embedding: {}, lightLLM: {} },
            unlock: vi.fn(), openApp: vi.fn(), closeApp: vi.fn(), handleBack: vi.fn(), openAppManagerToInstallLink: vi.fn(),
        },
    };
});
vi.mock('../context/OSContext', () => ({ useOS: () => os, IMPORT_IN_PROGRESS_KEY: 'import' }));
vi.mock('../apps/Launcher', () => ({ default: () => null }));
vi.mock('../components/os/GlobalMiniPlayer', () => ({ default: () => null }));
vi.mock('../components/sar/SARModuleMonitor', () => ({ SARModuleMonitor: () => null }));
// 一直有未读：相当于积压了多条，关掉弹出的那条后队列仍不为空
vi.mock('./updateNoticeQueue', () => ({ shouldShowUpdateNotification: () => true, markUpdateNotificationsSeen: () => {} }));
vi.mock('../components/UpdateNotificationEvent', async () => {
    const { createElement } = await import('react');
    return { UpdateNotificationController: ({ onClose }: { onClose: () => void }) => createElement('button', { id: 'close-notice', onClick: onClose }) };
});
vi.mock('./iosPackage', async original => {
    const actual = await original<typeof import('./iosPackage')>();
    return { ...actual, get IS_IOS_PACKAGE() { return shell.iosPackage; }, get IS_PACKAGED_APP() { return shell.iosPackage; } };
});
vi.mock('@capacitor/app', () => ({ App: { addListener: async (name: string, listener: any) => {
    if (name === 'appUrlOpen') shell.openUrl = listener;
    return { remove: async () => {} };
} } }));
const { acceptDeploymentNotice } = await import('./deploymentNotice');
const { RESTORE_DAMAGED_ASSETS_KEY, saveRestoreDamagedAssets } = await import('./backupImportPolicy');
const { writeDisabledApps } = await import('./disabledApps');
const { AppID } = await import('../types');
const { default: PhoneShell } = await import('../components/PhoneShell');

let root: Root;
const closeButton = () => document.getElementById('close-notice');
const start = async () => {
    await act(async () => root.render(createElement(PhoneShell)));
    await act(async () => { await vi.waitFor(() => expect(closeButton()).not.toBeNull()); });
};

beforeEach(() => {
    localStorage.clear();
    os.openAppManagerToInstallLink.mockClear();
    shell.iosPackage = false;
    shell.openUrl = null;
    window.history.replaceState(null, '', '/');
    localStorage.setItem('sullyos_disclaimer_accepted', '1');
    acceptDeploymentNotice();
    root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ''; });

it('关掉本次的公告就处理网页的安装链接，不等剩下的未读公告', async () => {
    window.history.replaceState(null, '', INSTALL_LINK);
    await start();
    expect(os.openAppManagerToInstallLink).not.toHaveBeenCalled();
    await act(async () => closeButton()!.click());
    expect(closeButton()).toBeNull();
    expect(os.openAppManagerToInstallLink.mock.calls).toEqual([[FINGERPRINT]]);
    expect(window.location.search).toBe('');
});

it('iOS 包的通用链接同样只等本次的公告', async () => {
    shell.iosPackage = true;
    await start();
    await act(async () => shell.openUrl!({ url: `https://friedsully.com${INSTALL_LINK}` }));
    expect(os.openAppManagerToInstallLink).not.toHaveBeenCalled();
    await act(async () => closeButton()!.click());
    expect(os.openAppManagerToInstallLink.mock.calls).toEqual([[FINGERPRINT]]);
});

it('有「恢复完成」提示时先弹它，关掉后公告照常弹出', async () => {
    saveRestoreDamagedAssets([], localStorage, [], { characters: 1, users: 0 });
    await act(async () => root.render(createElement(PhoneShell)));
    const confirm = () => Array.from(document.querySelectorAll('button')).find(node => node.textContent === '知道了');
    await act(async () => { await vi.waitFor(() => expect(confirm()).toBeTruthy()); });
    expect(document.body.textContent).toContain('1 个角色与本机角色不对应');
    expect(closeButton()).toBeNull();
    await act(async () => confirm()!.click());
    await act(async () => { await vi.waitFor(() => expect(closeButton()).not.toBeNull()); });
    expect(document.body.textContent).not.toContain('个角色与本机角色不对应');
});

it('另一个标签页先弹出并清掉恢复提示时，本页照样能关掉提示、轮到公告', async () => {
    saveRestoreDamagedAssets([], localStorage, [], { characters: 1, users: 0 });
    os.isDataLoaded = false;
    await act(async () => root.render(createElement(PhoneShell)));
    localStorage.removeItem(RESTORE_DAMAGED_ASSETS_KEY);
    os.isDataLoaded = true;
    await act(async () => root.render(createElement(PhoneShell, { again: true } as any)));
    const confirm = () => Array.from(document.querySelectorAll('button')).find(node => node.textContent === '知道了');
    await act(async () => { await vi.waitFor(() => expect(confirm() ?? closeButton()).toBeTruthy()); });
    await act(async () => confirm()?.click());
    await act(async () => { await vi.waitFor(() => expect(closeButton()).not.toBeNull()); });
});

// 年度报告开场页（docs/year-review.md「入口和开放时间」）：上面的公告队列一直不为空，正好钉住「只等本次那条」。
describe('年度报告开场页', () => {
    const intro = () => document.getElementById('year-review-intro-title');
    // 开场页是懒加载的，每一轮 act 结束才会提交加载好的内容，所以分多轮等
    const introShown = async (rounds = 100) => {
        for (let i = 0; i < rounds && !intro(); i++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
        return !!intro();
    };
    const rerender = async () => act(async () => root.render(createElement(PhoneShell, { at: Date.now() + Math.random() } as any)));
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 10) }); });
    afterEach(() => { vi.useRealTimers(); os.activeApp = 'launcher'; writeDisabledApps([]); });

    it('关掉本次的公告就出，不等剩下的未读公告', async () => {
        await start();
        expect(intro()).toBeNull();
        await act(async () => closeButton()!.click());
        expect(await introShown()).toBe(true);
    });

    it('带着安装链接打开时先处理链接，回到桌面再出', async () => {
        window.history.replaceState(null, '', INSTALL_LINK);
        os.openAppManagerToInstallLink.mockImplementationOnce(() => { os.activeApp = 'app_manager'; });
        await start();
        await act(async () => closeButton()!.click());
        expect(os.openAppManagerToInstallLink.mock.calls).toEqual([[FINGERPRINT]]);
        await rerender();
        expect(intro()).toBeNull();
        os.activeApp = 'launcher';
        await rerender();
        expect(await introShown()).toBe(true);
    });

    it('停用了特别时光时不出', async () => {
        writeDisabledApps([AppID.SpecialMoments]);
        await start();
        await act(async () => closeButton()!.click());
        expect(await introShown(5)).toBe(false);
    });
});
