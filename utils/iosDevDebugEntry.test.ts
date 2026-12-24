// @vitest-environment jsdom
/**
 * iOS 安装包的调试面板入口：不认「连点版本号 5 下」这种隐藏手势（审核指南 2.3.1(a)），
 * 只能从设置「关于 → 调试工具」打开。见 docs/ios-package.md「调试工具」。
 */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
// 组件放在顶层导入：在用例里动态导入时，加载大组件的时间会算进 5 秒超时，并发跑全量时容易超时。
import { isDevDebugAvailable } from './devDebug';
import VersionInfo from '../components/settings/VersionInfo';
import DevDebugAboutRow from '../components/settings/DevDebugAboutRow';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));
// 版本信息下面那几块诊断要 OSProvider，跟这里无关
vi.mock('../components/SystemErrorDiagnosticDetails', () => ({ default: () => null }));
vi.mock('../components/DatabaseDiagnosticDetails', () => ({ default: () => null }));
vi.mock('../components/StartupDiagnosticDetails', () => ({ default: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mount = async (component: React.FC) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => { root.render(createElement(component)); });
    return { host, unmount: () => act(() => root.unmount()) };
};

describe('iOS 安装包的调试面板入口', () => {
    it('连点版本号不解锁，「关于 → 调试工具」才打开', async () => {
        expect(isDevDebugAvailable()).toBe(false);

        const version = await mount(VersionInfo);
        const versionButton = version.host.querySelector('button')!;
        await act(async () => { for (let i = 0; i < 6; i++) versionButton.click(); });
        expect(isDevDebugAvailable()).toBe(false);
        await version.unmount();

        const row = await mount(DevDebugAboutRow);
        const rowButton = row.host.querySelector('button')!;
        expect(rowButton.textContent).toContain('打开');
        await act(async () => { rowButton.click(); });
        expect(isDevDebugAvailable()).toBe(true);
        expect(rowButton.textContent).toContain('已打开');
        await row.unmount();
    });
});
