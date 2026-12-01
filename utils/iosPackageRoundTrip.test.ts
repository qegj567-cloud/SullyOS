// @vitest-environment jsdom
/**
 * iOS 安装包里看不到的条目，在保存时按存储里的原位置保留（docs/ios-package.md「数据往返无损」）。
 * 用户在 iOS 包里重排桌面、改快捷导航之后再导回网页版，小红书、邮局、网易云这些入口还在原来的位置。
 */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, packageHas: () => false }));

import { DOCK_APPS, INSTALLED_APPS } from '../constants';
import { AppID } from '../types';
import { launcherOrderForSave } from './packageHiddenEntries';
import { availableLauncherWidgets, mergeLayoutForSave, moveLayoutItem, resolveLauncherLayout } from './launcherLayout';
import { launcherWidgetKinds } from './launcherWidgetKinds';
import { setNavigationBallSlot } from './navigationBall';

beforeEach(() => { localStorage.clear(); });

it('桌面重排后保存的顺序里，小红书的两个 App 留在原来的格子上', () => {
    expect(INSTALLED_APPS.map(app => app.id)).not.toContain(AppID.XhsFreeRoam);
    const stored = [AppID.Music, AppID.XhsFreeRoam, AppID.Gallery, AppID.XhsStock, AppID.Settings];
    // iOS 桌面上看到的是去掉小红书的那三个；用户把音乐和设置对调。
    const visible = [AppID.Settings, AppID.Gallery, AppID.Music];
    expect(launcherOrderForSave(visible, stored)).toEqual([AppID.Settings, AppID.XhsFreeRoam, AppID.Gallery, AppID.XhsStock, AppID.Music]);
    // 新出现的 App 接在末尾；从没保存过顺序时就是看到的顺序。
    expect(launcherOrderForSave([...visible, AppID.FAQ], stored).at(-1)).toBe(AppID.FAQ);
    expect(launcherOrderForSave(visible, undefined)).toEqual(visible);
});

it('桌面坐标布局重排后保存，小红书的两个 App 带着原坐标写回', () => {
    const gridAppIds = INSTALLED_APPS.map(app => app.id).filter(id => !DOCK_APPS.includes(id));
    const stored = {
        items: [
            { id: AppID.Music, page: 0, col: 0, row: 3 },
            { id: AppID.XhsFreeRoam, page: 0, col: 1, row: 3 },
            { id: AppID.XhsStock, page: 1, col: 3, row: 5 },
        ],
    };
    const { layout } = resolveLauncherLayout({ launcherLayouts: { portrait: stored } }, 'portrait', gridAppIds);
    // iOS 桌面上看不到小红书；用户把音乐拖到小红书原来那格旁边。
    expect(layout.items.map(item => item.id)).not.toContain(AppID.XhsFreeRoam);
    const edited = moveLayoutItem(layout, AppID.Music, { page: 0, col: 2, row: 3 }, 'portrait')!;
    const saved = mergeLayoutForSave(edited, stored, [...availableLauncherWidgets({}), ...gridAppIds], 'portrait', launcherWidgetKinds({}));
    expect(saved.items).toContainEqual({ id: AppID.XhsFreeRoam, page: 0, col: 1, row: 3 });
    expect(saved.items).toContainEqual({ id: AppID.XhsStock, page: 1, col: 3, row: 5 });
    expect(saved.items).toContainEqual({ id: AppID.Music, page: 0, col: 2, row: 3 });
});

it('应用管理和自定义 App 的格子在 iOS 包里看不见，重排后带着原坐标和原顺序写回', () => {
    expect(INSTALLED_APPS.map(app => app.id)).not.toContain(AppID.AppManager);
    const gridAppIds = INSTALLED_APPS.map(app => app.id).filter(id => !DOCK_APPS.includes(id));
    const customEntry = 'capp:test.ledger';
    const stored = {
        items: [
            { id: AppID.Music, page: 0, col: 0, row: 3 },
            { id: AppID.AppManager, page: 0, col: 1, row: 3 },
            { id: customEntry, page: 1, col: 2, row: 4 },
        ],
    };
    const { layout } = resolveLauncherLayout({ launcherLayouts: { portrait: stored } }, 'portrait', gridAppIds);
    expect(layout.items.map(item => item.id)).not.toContain(customEntry);
    const edited = moveLayoutItem(layout, AppID.Music, { page: 0, col: 2, row: 3 }, 'portrait')!;
    const saved = mergeLayoutForSave(edited, stored, [...availableLauncherWidgets({}), ...gridAppIds], 'portrait', launcherWidgetKinds({}));
    expect(saved.items).toContainEqual({ id: AppID.AppManager, page: 0, col: 1, row: 3 });
    expect(saved.items).toContainEqual({ id: customEntry, page: 1, col: 2, row: 4 });

    const order = [AppID.Music, AppID.AppManager, AppID.Gallery, customEntry];
    expect(launcherOrderForSave([AppID.Gallery, AppID.Music], order)).toEqual([AppID.Gallery, AppID.AppManager, AppID.Music, customEntry]);
});

it('改快捷导航的一格，其余指向 iOS 包没有的入口的格子原样写回', () => {
    const stored = [
        { appId: AppID.XhsFreeRoam, characterId: 'c1', targetName: '小白' },
        { appId: AppID.VRWorld, entryId: 'postoffice' },
        { appId: AppID.Music, entryId: 'search' },
        null,
    ];
    localStorage.setItem('sully_navigation_ball_slots_v1', JSON.stringify(stored));
    setNavigationBallSlot(3, { appId: AppID.Chat });
    expect(JSON.parse(localStorage.getItem('sully_navigation_ball_slots_v1')!)).toEqual([...stored.slice(0, 3), { appId: AppID.Chat }]);
});
