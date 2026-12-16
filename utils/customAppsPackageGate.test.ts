// 回归守卫：iOS 包不带自定义 App（docs/ios-package.md）。装进来的是包外代码，iOS 包里没有入口、
// 包导不进去、已经在库里的也打不开。从别的设备恢复来的 App 和数据原样留在库里，导回网页版照常可用。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, packageHas: () => false }));

import { INSTALLED_APPS, isAppInPackage } from '../constants';
import { AppID } from '../types';
import { DB } from './db';
import { installCustomApp } from './customApps/installed';
import { fetchCustomAppReviewList } from './customApps/reviewList';
import { takeCustomAppInstallParam } from './customApps/installLink';
import type { CustomAppPackage, InstalledCustomApp } from './customApps/types';
import { COLLABORATION_MAKER_MAP, COLLABORATION_MAKERS, buildInstallablePreviewDocument, validateInstallableArtifact } from '../features/collaboration/makers';

const pkg = (id: string, version: string): CustomAppPackage => ({
    manifest: { id, name: '小明的记账本', version, author: '小明', description: '', api: 1, permissions: [], modelPurposes: [] },
    code: 'sully.storage.get("k");',
    icon: 'data:image/png;base64,iVBORw0KGgo=',
});

const osContext = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');
const bodyOf = (name: string) => osContext.slice(osContext.indexOf(`const ${name} = `)).split('\n  };')[0];

describe('iOS 包：没有应用管理和自定义 App', () => {
    it('应用管理不在内置 App 清单里', () => {
        expect(INSTALLED_APPS.map(app => app.id)).not.toContain(AppID.AppManager);
    });

    it('应用管理和运行页都进不去，内置 App 照常', () => {
        expect(isAppInPackage(AppID.AppManager)).toBe(false);
        expect(isAppInPackage(AppID.CustomApp)).toBe(false);
        expect(isAppInPackage(AppID.Settings)).toBe(true);
    });

    it('四个打开入口都过闸：openApp 查 isAppInPackage，另外三个在改状态之前先查', () => {
        expect(bodyOf('openApp')).toContain('if (!isAppInPackage(appId)) return;');
        for (const name of ['openCustomApp', 'openAppManager', 'openAppManagerToInstall', 'openAppManagerToInstallLink']) {
            const body = bodyOf(name);
            expect(body.indexOf("if (!packageHas('customApps')) return;")).toBeGreaterThan(-1);
            expect(body.indexOf("if (!packageHas('customApps')) return;")).toBeLessThan(body.indexOf('set'));
        }
    });

    it('装不进去；已经在库里的 App 原样留着', async () => {
        await expect(installCustomApp(pkg('test.ios-gate-new', '1.0.0'))).rejects.toThrow();
        expect(await DB.getCustomApp('test.ios-gate-new')).toBeUndefined();

        // 从网页版备份恢复来的 App：同标识再装也不改它
        const restored: InstalledCustomApp = { id: 'test.ios-gate-restored', ...pkg('test.ios-gate-restored', '1.0.0'), source: 'file', installedAt: 1, updatedAt: 1, disabled: false };
        await DB.saveCustomApp(restored);
        await expect(installCustomApp(pkg('test.ios-gate-restored', '2.0.0'))).rejects.toThrow();
        expect(await DB.getCustomApp('test.ios-gate-restored')).toEqual(restored);
    });

    it('不拉审核名单：一个请求都不发', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        try {
            expect(await fetchCustomAppReviewList()).toBeNull();
            expect(fetchMock).not.toHaveBeenCalled();
        } finally { vi.unstubAllGlobals(); }
    });

    it('带着安装链接打开：参数照样从地址栏去掉，但不进链接安装、一个请求都不发', () => {
        const fetchMock = vi.fn();
        const location = { href: `https://friedsully.com/?install-app=${'a'.repeat(64)}` };
        const replaceState = vi.fn((_state: unknown, _title: string, url: string) => { location.href = url; });
        vi.stubGlobal('fetch', fetchMock);
        vi.stubGlobal('window', { location, history: { state: null, replaceState } });
        try {
            expect(takeCustomAppInstallParam()).toBeNull();
            expect(location.href).toBe('https://friedsully.com/');
            expect(fetchMock).not.toHaveBeenCalled();
        } finally { vi.unstubAllGlobals(); }
    });

    it('协同工作里没有「App 制作」；备份恢复来的 App 作品能预览，安装按钮被校验报错挡住', () => {
        expect(COLLABORATION_MAKERS.map(maker => maker.kind)).not.toContain('custom-app');
        expect(COLLABORATION_MAKER_MAP['custom-app']).toBeDefined();
        const artifact = { kind: 'custom-app' as const, title: '小明的记账本', payload: { manifest: pkg('test.ios-gate-collab', '1.0.0').manifest, code: 'sully.storage.get("k");' } };
        expect(validateInstallableArtifact(artifact)).toEqual(['这个版本不支持安装 App']);
        expect(buildInstallablePreviewDocument(artifact)).toContain('小明的记账本');
    });
});
