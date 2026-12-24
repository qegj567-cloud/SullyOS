// 回归守卫：App Store 构建（VITE_IOS_STORE=1）整套不带自定义 App（docs/ios-package.md「两份构建」）。
// 从网页版或 TestFlight 版备份带来的 App、授权和桌面位置原样留着，导回去照常可用。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, IS_PACKAGED_APP: true, packageHas: () => false }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ closeApp: () => {}, addToast: () => {}, customIcons: {} }) }));

import AppManagerApp from '../apps/AppManagerApp';
import { INSTALLED_APPS, LAUNCHER_WIDGET_ALLOWED_APPS, isAppInPackage } from '../constants';
import { installableToLauncherWidget, validateInstallableArtifact } from '../features/collaboration/makers';
import { AppID } from '../types';
import { DB } from './db';
import { SAMPLE_CUSTOM_WIDGET } from './launcherWidgetTemplate';
import { launcherOrderForSave } from './packageHiddenEntries';
import { CUSTOM_APP_CATALOG_KEY, fetchCustomAppCatalog } from './customApps/catalog';
import { fetchReviewedCustomAppPackage } from './customApps/installLink';
import { canOpenCustomApp, customAppOpenButton, customAppWidgetState, installCustomApp, loadInstalledCustomApps } from './customApps/installed';
import { prepareCustomAppReport, sendCustomAppReport } from './customApps/report';
import { customAppFingerprint } from './customApps/review';
import { CUSTOM_APP_REVIEW_LIST_KEY } from './customApps/reviewList';
import { checkCustomAppBeforeLaunch, refreshCustomAppReview } from './customApps/reviewSync';
import { CUSTOM_APP_RUNNING_KEY, takeCustomAppRunning } from './customApps/running';
import { checkCustomAppShortcutCall, customAppShortcutCardView, loadCustomAppChatPrompt } from './customApps/shortcuts';
import { CUSTOM_APP_STATUS_DATA_KEY } from './customApps/shortcutText';
import type { CustomAppPackage, InstalledCustomApp } from './customApps/types';

const UNSUPPORTED = '此版本不支持自定义应用';
const APP_ID = 'com.example.mood';
const pkg: CustomAppPackage = {
    manifest: {
        id: APP_ID, name: '心情', version: '1.0.0', author: '小明', description: '', api: 4, permissions: ['status'], modelPurposes: [],
        shortcuts: [{ id: 'log-mood', label: '记心情', description: '记一笔', scenes: ['chat.private', 'group.groupChat'] }],
        widgets: [{ id: 'today', name: '今天', sizes: ['2x2'], html: '<p></p>', css: '' }],
    } as CustomAppPackage['manifest'],
    code: 'sully.storage.get("k");',
    icon: 'data:image/png;base64,iVBORw0KGgo=',
};
/** 过审、开着全部开关的一行，相当于从 TestFlight 版直接换成商店版。 */
const saveInstalled = async (): Promise<InstalledCustomApp> => {
    const app: InstalledCustomApp = {
        ...pkg, id: APP_ID, source: 'reviewed', fingerprint: await customAppFingerprint(pkg), installedAt: 1, updatedAt: 1, disabled: false,
        grants: { characters: ['c1'], shortcutCharacters: ['c1'], shortcutGroups: ['g1'] },
    };
    await DB.saveCustomApp(app);
    return app;
};

afterEach(() => {
    vi.unstubAllGlobals();
    for (const key of [CUSTOM_APP_REVIEW_LIST_KEY, CUSTOM_APP_CATALOG_KEY, CUSTOM_APP_RUNNING_KEY]) localStorage.removeItem(key);
});

describe('App Store 构建不带自定义 App', () => {
    it('没有应用市场，运行页打不开；桌面上的位置原样写回', () => {
        expect(INSTALLED_APPS.map(app => app.id)).not.toContain(AppID.AppMarket);
        expect(isAppInPackage(AppID.AppMarket)).toBe(false);
        expect(isAppInPackage(AppID.CustomApp)).toBe(false);
        const stored = [AppID.Music, `capp:${APP_ID}`, AppID.AppMarket, AppID.Gallery];
        expect(launcherOrderForSave([AppID.Gallery, AppID.Music], stored)).toEqual([AppID.Gallery, `capp:${APP_ID}`, AppID.AppMarket, AppID.Music]);
    });

    // 分享来的模板 open 填着别的构建才有的 App 时，不能因为这一项整份装不上
    it('点击打开应用市场或小红书的模板组件照常安装，open 原样留着；写错的 id 仍报错', () => {
        const template = (open: string) => ({ kind: 'launcher-widget' as const, title: '入口', payload: { ...SAMPLE_CUSTOM_WIDGET, open } });
        for (const id of [AppID.AppMarket, AppID.XhsStock, AppID.XhsFreeRoam]) {
            expect(LAUNCHER_WIDGET_ALLOWED_APPS).not.toContain(id);
            expect(validateInstallableArtifact(template(id))).toEqual([]);
            expect(installableToLauncherWidget(template(id)).open).toBe(id);
        }
        const [error] = validateInstallableArtifact(template('no_such_app'));
        expect(error).toContain('不是可打开的 App');
        expect(error).not.toMatch(/app_market|xhs/);
        // 组件库的导入面板用同一份名单
        expect(readFileSync(path.resolve(__dirname, '../components/launcher/CustomWidgetManager.tsx'), 'utf8')).toContain('omittedApps: LAUNCHER_WIDGET_OMITTED_APPS');
    });

    it('应用管理照常进得去，只剩内置应用的开关', () => {
        expect(INSTALLED_APPS.map(app => app.id)).toContain(AppID.AppManager);
        expect(isAppInPackage(AppID.AppManager)).toBe(true);
        const html = renderToStaticMarkup(createElement(AppManagerApp));
        expect(html).toContain('启用哔哔');
        expect(html).not.toMatch(/应用市场|链接安装|导入 App 包|开发文档|未经审核|暂无已安装/);
    });

    it('点安装链接只提示，不进应用管理', () => {
        const osContext = readFileSync(path.resolve(__dirname, '../context/OSContext.tsx'), 'utf8');
        const body = osContext.slice(osContext.indexOf('const openAppManagerToInstallLink = ')).split('\n  };')[0];
        expect(body).toContain("if (!packageHas('customApps')) { addToast(CUSTOM_APP_UNSUPPORTED_MESSAGE, 'info'); return; }");
        expect(body.indexOf('packageHas(')).toBeLessThan(body.indexOf('setAppManagerInstallLink'));
    });

    it('安装、链接安装、名单、目录、举报都不联网；安装给出说明，库里不留', async () => {
        const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);
        await expect(installCustomApp(pkg)).rejects.toThrow(UNSUPPORTED);
        expect(await DB.getCustomApp(APP_ID)).toBeUndefined();
        await expect(fetchReviewedCustomAppPackage('a'.repeat(64))).rejects.toThrow(UNSUPPORTED);
        await refreshCustomAppReview();
        expect(await fetchCustomAppCatalog()).toBeNull();
        const report = await prepareCustomAppReport({ id: APP_ID, source: 'file', code: pkg.code, manifest: pkg.manifest });
        expect(await sendCustomAppReport(report, { reason: '', attachContent: false, attachPackage: false })).toBe('failed');
        expect(fetchMock).not.toHaveBeenCalled();
        expect(validateInstallableArtifact({ kind: 'custom-app', title: '心情', payload: { manifest: pkg.manifest, code: pkg.code } })).toContain(UNSUPPORTED);
    });

    it('装着的过审 App 打不开、不画图标，组件画占位；本机存的旧名单不会改写这一行', async () => {
        const app = await saveInstalled();
        localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify({ v: 1, reviewed: [], restricted: {}, revoked: { [app.fingerprint!]: '有问题' } }));
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        expect(await checkCustomAppBeforeLaunch(app)).toMatchObject({ blocked: true });
        expect(fetchMock).not.toHaveBeenCalled();
        expect(await DB.getCustomApp(APP_ID)).toEqual(app);

        const [summary] = await loadInstalledCustomApps();
        expect(canOpenCustomApp(summary)).toBe(false);
        expect(customAppWidgetState(summary, 'today')).toBe('unavailable');
        const purpose = { id: 'card', label: '发卡片', target: 'chat.html', as: 'user', trigger: 'user', openButton: true };
        expect(customAppOpenButton({ appId: APP_ID, purposeId: 'card', writeId: 'w1' }, [{ ...summary, writePurposes: [purpose] } as never])).toBeNull();
    });

    it('开着供角色使用也不进私聊和群聊的提示词，角色发起的不通过，旧卡片点不开', async () => {
        await saveInstalled();
        await DB.putCustomAppData({ appId: APP_ID, key: CUSTOM_APP_STATUS_DATA_KEY, value: JSON.stringify({ all: '今天很开心' }), size: 1, updatedAt: 1 } as never);
        const chat = { scene: 'chat.private', characterId: 'c1' } as const;
        expect(await loadCustomAppChatPrompt(chat)).toEqual({ shortcuts: '', status: '' });
        expect(await loadCustomAppChatPrompt({ scene: 'group.groupChat', groupId: 'g1' })).toEqual({ shortcuts: '', status: '' });
        const apps = await loadInstalledCustomApps();
        const call = { appId: APP_ID, shortcutId: 'log-mood', args: {} };
        expect(checkCustomAppShortcutCall(call, apps, chat)).toMatchObject({ ok: false, code: 'cannot-open' });
        expect(customAppShortcutCardView({ ...call, appName: '心情', shortcutLabel: '记心情' }, apps)?.canOpen).toBe(false);
    });

    it('启动时不提示上次没有正常退出', async () => {
        localStorage.setItem(CUSTOM_APP_RUNNING_KEY, JSON.stringify({ id: APP_ID, name: '心情' }));
        expect(await takeCustomAppRunning()).toBeNull();
    });
});
