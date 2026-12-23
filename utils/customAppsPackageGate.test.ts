// 回归守卫：iOS 包只装、只运行过审的自定义 App（docs/ios-package.md，审核指南 4.7）。
// 没过审的包装不进来、已经在库里的也打不开；协同工作的「App 制作」不出现。
// 从别的设备恢复来的 App 和数据原样留在库里，导回网页版照常可用。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

// TestFlight 构建：带自定义 App，但只认过审的。App Store 构建整套不带，见 customAppsStoreBuild.test.ts
vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, packageHas: (feature: string) => feature === 'customApps' }));

import { INSTALLED_APPS, isAppInPackage } from '../constants';
import { AppID } from '../types';
import { DB } from './db';
import { canOpenCustomApp, customAppOpenButton, installCustomApp } from './customApps/installed';
import { CUSTOM_APP_REVIEW_LIST_KEY, CUSTOM_APP_REVOKE_ACK_KEY, fetchCustomAppReviewList } from './customApps/reviewList';
import { checkCustomAppBeforeLaunch } from './customApps/reviewSync';
import { CustomAppLinkError, fetchReviewedCustomAppPackage, parseCustomAppInstallInput, takeCustomAppInstallParam } from './customApps/installLink';
import { CUSTOM_APP_CATALOG_KEY } from './customApps/catalog';
import CustomAppCatalog from '../components/customApps/CustomAppCatalog';
import { customAppFingerprint, type CustomAppReviewList } from './customApps/review';
import type { CustomAppPackage, InstalledCustomApp } from './customApps/types';
import { COLLABORATION_MAKER_MAP, COLLABORATION_MAKERS, buildInstallablePreviewDocument, validateInstallableArtifact } from '../features/collaboration/makers';
import CustomAppRevokedNotice from '../components/customApps/CustomAppRevokedNotice';

const pkg = (id: string, version: string): CustomAppPackage => ({
    manifest: { id, name: '小明的记账本', version, author: '小明', description: '', api: 1, permissions: [], modelPurposes: [] },
    code: 'sully.storage.get("k");',
    icon: 'data:image/png;base64,iVBORw0KGgo=',
});

const list = (reviewed: string[], revoked: Record<string, string> = {}, restricted: CustomAppReviewList['restricted'] = {}): CustomAppReviewList => ({ v: 1, reviewed, restricted, revoked });
/** 名单接口这次回什么：一份名单，或者 null 表示网络失败。 */
const serveList = (served: CustomAppReviewList | null) =>
    vi.stubGlobal('fetch', vi.fn(async () => {
        if (!served) throw new TypeError('Failed to fetch');
        return new Response(JSON.stringify(served), { status: 200 });
    }));

const restoredApp = async (id: string): Promise<InstalledCustomApp> => {
    const app: InstalledCustomApp = { id, ...pkg(id, '1.0.0'), source: 'reviewed', installedAt: 1, updatedAt: 1, disabled: false };
    await DB.saveCustomApp(app);
    return app;
};

const osContext = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');
const bodyOf = (name: string) => osContext.slice(osContext.indexOf(`const ${name} = `)).split('\n  };')[0];

afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem(CUSTOM_APP_REVIEW_LIST_KEY);
    localStorage.removeItem(CUSTOM_APP_REVOKE_ACK_KEY);
    localStorage.removeItem(CUSTOM_APP_CATALOG_KEY);
});

describe('iOS 包：入口照常，只认过审的 App', () => {
    it('应用管理在内置 App 清单里，应用管理和运行页都进得去', () => {
        expect(INSTALLED_APPS.map(app => app.id)).toContain(AppID.AppManager);
        expect(isAppInPackage(AppID.AppManager)).toBe(true);
        expect(isAppInPackage(AppID.CustomApp)).toBe(true);
    });

    it('打开入口不拦，只有制作器走的那个在改状态之前先查', () => {
        for (const name of ['openCustomApp', 'openAppManager']) {
            expect(bodyOf(name)).not.toContain('packageHas(');
        }
        const body = bodyOf('openAppManagerToInstall');
        expect(body.indexOf("if (!packageHas('customAppMaker')) return;")).toBeGreaterThan(-1);
        expect(body.indexOf("if (!packageHas('customAppMaker')) return;")).toBeLessThan(body.indexOf('set'));
    });

    it('桌面只画过审的 App；没过审的格子由 mergeLayoutForSave 原样写回（iosPackageRoundTrip.test.ts）', () => {
        const launcher = readFileSync(path.resolve(__dirname, '../apps/Launcher.tsx'), 'utf8');
        expect(launcher).toContain('.filter(canOpenCustomApp)');
        expect(canOpenCustomApp({ disabled: false, source: 'reviewed' })).toBe(true);
        expect(canOpenCustomApp({ disabled: false, source: 'file' })).toBe(false);
        expect(canOpenCustomApp({ disabled: true, source: 'reviewed' })).toBe(false);
        // 私聊里的「打开」按钮走同一道闸：没过审的不画
        const app = { id: 'a.b', name: '卡片', disabled: false, writePurposes: [{ id: 'card', label: '发卡片', target: 'chat.html' as const, as: 'user' as const, trigger: 'user' as const, openButton: true as const }] };
        const origin = { appId: 'a.b', purposeId: 'card', writeId: 'w1' };
        expect(customAppOpenButton(origin, [{ ...app, source: 'file' } as never])).toBeNull();
        expect(customAppOpenButton(origin, [{ ...app, source: 'reviewed' } as never])).toEqual({ appId: 'a.b', name: '卡片', writeId: 'w1' });
    });

    it('拉审核名单', async () => {
        serveList(list([]));
        expect(await fetchCustomAppReviewList()).toEqual(list([]));
    });

    it('带着安装链接打开：参数从地址栏去掉，指纹交给链接安装', () => {
        const fingerprint = 'a'.repeat(64);
        const location = { href: `https://friedsully.com/?install-app=${fingerprint}` };
        const replaceState = vi.fn((_state: unknown, _title: string, url: string) => { location.href = url; });
        vi.stubGlobal('window', { location, history: { state: null, replaceState } });
        expect(takeCustomAppInstallParam()).toBe(fingerprint);
        expect(location.href).toBe('https://friedsully.com/');
        // 通用链接拿到的是整条地址，走同一个解析
        expect(parseCustomAppInstallInput(`https://friedsully.com/canary/?install-app=${fingerprint}`)).toBe(fingerprint);
        expect(parseCustomAppInstallInput('https://friedsully.com/?share=abc')).toBeNull();
    });
});

describe('iOS 包：安装只认这次新拉到的名单', () => {
    it('过审的包装得上，记为过审', async () => {
        const p = pkg('test.ios-gate-reviewed', '1.0.0');
        serveList(list([await customAppFingerprint(p)]));
        expect((await installCustomApp(p)).source).toBe('reviewed');
    });

    it('没过审的、撤销的、名单拉不到的都装不上；本机存的旧名单不算数', async () => {
        const p = pkg('test.ios-gate-new', '1.0.0');
        const fingerprint = await customAppFingerprint(p);
        localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify(list([fingerprint])));

        serveList(list([]));
        await expect(installCustomApp(p)).rejects.toThrow('此版本仅支持安装通过审核的应用');
        serveList(list([], { [fingerprint]: '有问题' }));
        await expect(installCustomApp(p)).rejects.toThrow('此版本仅支持安装通过审核的应用');
        serveList(null);
        await expect(installCustomApp(p)).rejects.toThrow('审核名单获取失败');
        expect(await DB.getCustomApp('test.ios-gate-new')).toBeUndefined();
    });

    it('备份恢复来的 App：同标识的未审包装不上，库里那一行原样留着', async () => {
        const restored = await restoredApp('test.ios-gate-restored');
        serveList(list([]));
        await expect(installCustomApp(pkg('test.ios-gate-restored', '2.0.0'))).rejects.toThrow();
        expect(await DB.getCustomApp('test.ios-gate-restored')).toEqual(restored);
    });
});

describe('iOS 包：打开之前核对，只放行过审的', () => {
    it('这次拉到的名单里过审：照常启动', async () => {
        const app = await restoredApp('test.ios-launch-ok');
        serveList(list([await customAppFingerprint(app)]));
        const checked = await checkCustomAppBeforeLaunch(app);
        expect(checked.blocked).toBeUndefined();
        expect(checked.revoked).toBeUndefined();
    });

    it('网络不通时用本机存的名单', async () => {
        const app = await restoredApp('test.ios-launch-stored');
        localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify(list([await customAppFingerprint(app)])));
        serveList(null);
        expect((await checkCustomAppBeforeLaunch(app)).blocked).toBeUndefined();
    });

    it('没过审的不启动', async () => {
        const app = await restoredApp('test.ios-launch-unreviewed');
        serveList(list([]));
        expect((await checkCustomAppBeforeLaunch(app)).blocked).toBe(true);
    });

    it('一份名单都没有（拉不到、本机也没存）不启动', async () => {
        const app = await restoredApp('test.ios-launch-nolist');
        serveList(null);
        expect((await checkCustomAppBeforeLaunch(app)).blocked).toBe(true);
    });

    it('撤销的：在网页版点过「继续使用」也照样弹撤销提示', async () => {
        const app = await restoredApp('test.ios-launch-revoked');
        const fingerprint = await customAppFingerprint(app);
        localStorage.setItem(CUSTOM_APP_REVOKE_ACK_KEY, JSON.stringify([fingerprint]));
        serveList(list([], { [fingerprint]: '有问题' }));
        expect((await checkCustomAppBeforeLaunch(app)).revoked).toEqual({ fingerprint, reason: '有问题' });
    });

    it('撤销提示里没有「继续作为未审 App 使用」，只有导出停用和返回', () => {
        const noop = () => {};
        const html = renderToStaticMarkup(React.createElement(CustomAppRevokedNotice, {
            app: { id: 'test.x', ...pkg('test.x', '1.0.0'), source: 'file', installedAt: 1, updatedAt: 1, disabled: false },
            fingerprint: 'b'.repeat(64), reason: '有问题', onContinue: noop, onStopped: noop, onBack: noop,
        }));
        expect(html).not.toContain('继续作为未审 App 使用');
        expect(html).toContain('导出数据并停用');
        expect(html).toContain('返回');
    });
});

describe('iOS 包：带敏感标签的过审包全链路不收', () => {
    const RESTRICTED = '此应用包含敏感内容，仅支持网页版与安卓版';

    it('链接安装和通用链接：不下载，提示只在网页版与安卓版可用', async () => {
        const fingerprint = 'c'.repeat(64);
        const fetchMock = vi.fn(async () => new Response(JSON.stringify(list([], {}, { [fingerprint]: ['adult'] })), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        const error = await fetchReviewedCustomAppPackage(fingerprint).catch((caught) => caught);
        expect(error).toBeInstanceOf(CustomAppLinkError);
        expect(error.reason).toBe('platform-restricted');
        expect(error.message).toBe(RESTRICTED);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('安装：拒装，库里不留', async () => {
        const p = pkg('test.ios-gate-restricted', '1.0.0');
        serveList(list([], {}, { [await customAppFingerprint(p)]: ['gore'] }));
        await expect(installCustomApp(p)).rejects.toThrow(RESTRICTED);
        expect(await DB.getCustomApp('test.ios-gate-restricted')).toBeUndefined();
    });

    it('打开：拦下并说明原因；从网页版带来的那一行记作未审，数据原样留着', async () => {
        const app = await restoredApp('test.ios-launch-restricted');
        await DB.saveCustomApp({ ...app, grants: { characters: ['c1'] } });
        const fingerprint = await customAppFingerprint(app);
        serveList(list([], {}, { [fingerprint]: ['adult'] }));
        const checked = await checkCustomAppBeforeLaunch(app);
        expect(checked.blocked).toBe(true);
        expect(checked.blockedReason).toBe('restricted');
        expect(await DB.getCustomApp(app.id)).toEqual({ ...app, grants: { characters: ['c1'] }, source: 'file', fingerprint });
    });

    it('没过审的打开时原因是 unreviewed', async () => {
        const app = await restoredApp('test.ios-launch-unreviewed-reason');
        serveList(list([]));
        expect((await checkCustomAppBeforeLaunch(app)).blockedReason).toBe('unreviewed');
    });

    it('运行页按原因选提示', () => {
        const runner = readFileSync(path.resolve(__dirname, '../apps/CustomAppRunner.tsx'), 'utf8');
        expect(runner).toContain("blocked === 'restricted' ? CUSTOM_APP_RESTRICTED_MESSAGE : '此版本仅支持运行通过审核的应用'");
    });

    it('浏览页：带标的不列，也没有展开行', () => {
        const entry = (fingerprint: string, appId: string, name: string, extra = {}) => ({ fingerprint, appId, name, version: '1.0.0', author: '小明', description: '', zipBytes: 1, approvedAt: 1, screenshots: [], ...extra });
        localStorage.setItem(CUSTOM_APP_CATALOG_KEY, JSON.stringify({ v: 1, apps: [entry('a'.repeat(64), 'com.example.diary', '日记')], restrictedApps: [entry('b'.repeat(64), 'com.example.night', '夜话', { contentFlags: ['adult'] })] }));
        const html = renderToStaticMarkup(React.createElement(CustomAppCatalog, { installed: [], onSelect: () => {}, onPackage: () => {} }));
        expect(html).toContain('日记');
        expect(html).not.toContain('夜话');
        expect(html).not.toContain('敏感内容');
    });
});

describe('iOS 包：没有「App 制作」', () => {
    it('协同工作里没有这个制作器；备份恢复来的作品能预览，安装按钮被校验报错挡住', () => {
        expect(COLLABORATION_MAKERS.map(maker => maker.kind)).not.toContain('custom-app');
        expect(COLLABORATION_MAKER_MAP['custom-app']).toBeDefined();
        const artifact = { kind: 'custom-app' as const, title: '小明的记账本', payload: { manifest: pkg('test.ios-gate-collab', '1.0.0').manifest, code: 'sully.storage.get("k");' } };
        expect(validateInstallableArtifact(artifact)).toEqual(['此版本仅支持安装通过审核的应用']);
        expect(buildInstallablePreviewDocument(artifact)).toContain('小明的记账本');
    });
});

describe('通用链接', () => {
    const root = path.resolve(__dirname, '..');
    const aasa = JSON.parse(readFileSync(path.join(root, 'public/.well-known/apple-app-site-association'), 'utf8'));

    it('关联文件是合法 JSON，只认安装链接', () => {
        const [detail, ...rest] = aasa.applinks.details;
        expect(rest).toEqual([]);
        // 应用标识的前缀要和登记的官方团队编号一致
        const teamId = /OFFICIAL_IOS_TEAM_IDS[^[]*\['([A-Z0-9]{10})'\]/.exec(readFileSync(path.join(root, 'utils/deploymentSource.ts'), 'utf8'))![1];
        expect(detail.appIDs).toEqual([`${teamId}.com.friedsully.os`]);
        expect(detail.components).toHaveLength(2);
        for (const component of detail.components) {
            expect(['/', '/canary/']).toContain(component['/']);
            expect(component['?']).toEqual({ 'install-app': '*' });
            expect(component.exclude).toBeUndefined();
        }
        expect(Object.keys(aasa)).toEqual(['applinks']);
    });

    it('主 App 声明了关联域名，站点按 JSON 返回这个文件', () => {
        expect(readFileSync(path.join(root, 'ios/App/App/App.entitlements'), 'utf8')).toMatch(/com\.apple\.developer\.associated-domains<\/key>\s*<array>\s*<string>applinks:friedsully\.com<\/string>\s*<\/array>/);
        expect(readFileSync(path.join(root, 'public/_headers'), 'utf8')).toMatch(/^\/\.well-known\/apple-app-site-association\n\s+Content-Type: application\/json$/m);
    });
});
