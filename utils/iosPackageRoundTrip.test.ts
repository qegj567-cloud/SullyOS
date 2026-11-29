// @vitest-environment jsdom
/**
 * iOS 安装包里看不到的条目，在保存时按存储里的原位置保留（docs/ios-package.md「数据往返无损」）。
 * 用户在 iOS 包里重排桌面、改快捷导航之后再导回网页版，小红书、邮局、网易云这些入口还在原来的位置。
 */
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('./iosPackage', () => ({ IS_IOS_PACKAGE: true, packageHas: () => false }));

import { INSTALLED_APPS } from '../constants';
import { AppID } from '../types';
import { launcherOrderForSave } from './packageHiddenEntries';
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
