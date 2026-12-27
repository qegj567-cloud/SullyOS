// @vitest-environment jsdom
/**
 * 设置页底部版本卡的 iOS 包守卫：iOS 包没有 Service Worker，不能去查 SW 版本、也不能上报
 * 「查询 Service Worker 版本」（只会得到无应答，冲淡这项统计的分母）；要显示平台和苹果构建号。
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const querySwVersion = vi.fn(async () => '2.3.0');
const trackEvent = vi.fn();

vi.mock('../iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } }));
vi.mock('@capacitor/app', () => ({ App: { getInfo: async () => ({ version: '1.0', build: '7' }) } }));
vi.mock('../swVersion', () => ({ querySwVersion }));
vi.mock('../analytics', () => ({ trackEvent }));
vi.mock('../buildInfo', () => ({
    APP_VERSION: 'v3.17 (Mainland Relay)',
    BUILD_LABEL: 'dev@abc1234',
    BUILD_TIME_LABEL: '2026-12-01 11:00',
}));
vi.mock('../devDebug', () => ({
    isDevDebugAvailable: () => false,
    subscribeDevDebugAvailability: () => () => {},
    unlockDevDebug: () => {},
}));
vi.mock('../../components/settings/AndroidUpdateControl', () => ({ default: () => null }));
vi.mock('../../components/settings/CanaryChannelControl', () => ({ default: () => null }));
vi.mock('../../components/DatabaseDiagnosticDetails', () => ({ default: () => null }));
vi.mock('../../components/StartupDiagnosticDetails', () => ({ default: () => null }));
vi.mock('../../components/SystemErrorDiagnosticDetails', () => ({ default: () => null }));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
});

it('iOS 包显示平台与构建号，不查也不上报 Service Worker 版本', async () => {
    const { default: VersionInfo } = await import('../../components/settings/VersionInfo');
    await act(async () => root.render(React.createElement(VersionInfo)));

    const text = host.textContent ?? '';
    expect(text).toContain('iOS TF');
    expect(text).toContain('1.0 (7)');
    expect(text).toContain('v3.17 · Mainland Relay');
    expect(text).not.toContain('离线缓存');
    expect(querySwVersion).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalled();
});
