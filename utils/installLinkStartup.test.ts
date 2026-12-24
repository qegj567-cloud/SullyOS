// @vitest-environment jsdom
// 真的挂载外壳：安装链接要等版本公告，但只等本次弹出的那一条（docs/custom-apps.md「启动参数」「通用链接」）。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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
