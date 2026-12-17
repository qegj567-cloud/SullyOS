import { describe, expect, it, vi } from 'vitest';
import type { OSTheme } from '../types';
import { addWidgetPatch, layoutPageCount, resolveLauncherLayout } from './launcherLayout';
import { homeWidgetPatch, homeWidgetTheme, isSpecialHome } from './homeWidgetPage';
import { trackHomeShortcut, trackWidgetPage } from './homeShortcutAnalytics';
import { trackEvent } from './analytics';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

describe('特殊主题组件页', () => {
    it('普通桌面和动森继续走原来的图标网格', () => {
        expect([undefined, 'default', 'animalcrossing'].map(skin => isSpecialHome(skin as OSTheme['skin']))).toEqual([false, false, false]);
    });

    it('默认页只含四个组件，横竖屏都可展示，不写入普通桌面', () => {
        const source = {skin: 'homely', launcherMusicVisible: false, launcherWidgets: {tl: 'normal-photo'}} as unknown as OSTheme;
        const page = homeWidgetTheme(source);
        for (const orientation of ['portrait', 'landscape'] as const) {
            const {layout} = resolveLauncherLayout(page, orientation, []);
            expect(layout.items.map(item => item.id).sort()).toEqual(['widget:character','widget:clock','widget:music','widget:schedule']);
            expect(layoutPageCount(layout)).toBe(1);
        }
        expect(source).not.toHaveProperty('homeWidgetPage');
        expect(source.launcherMusicVisible).toBe(false);
    });

    it('可以补回月历，切换特殊皮肤保留修改，不带入主屏内容', () => {
        const source = {skin:'homely',launcherAppOrder:['normal'],launcherRemovedWidgets:['widget:character']} as OSTheme;
        const added = addWidgetPatch(homeWidgetTheme(source), 'calendar')!;
        const patch = homeWidgetPatch(source, {...added.patch,launcherAppOrder:[],launcherDockOrder:[]});
        expect(Object.keys(patch)).toEqual(['homeWidgetPage']);
        expect(patch.homeWidgetPage).not.toHaveProperty('launcherDockOrder');
        expect(patch.homeWidgetPage).not.toHaveProperty('launcherAppOrder');
        for (const skin of ['mobilegame','tamagotchi','companion','homely'] as const) {
            expect(isSpecialHome(skin)).toBe(true);
            const restored = homeWidgetTheme({...source, ...patch, skin});
            expect(resolveLauncherLayout(restored,'portrait',[]).layout.items.map(item=>item.id)).toContain('widget:calendar');
        }
    });

    it('统计过滤未知的皮肤和动作，固定枚举不传用户输入', () => {
        trackWidgetPage('private theme' as OSTheme['skin'],true);
        trackHomeShortcut('私人应用' as '打开','companion');
        expect(trackEvent).not.toHaveBeenCalled();
        trackWidgetPage('homely',true);
        trackHomeShortcut('保存失败','tamagotchi');
        expect(vi.mocked(trackEvent).mock.calls).toEqual([
            ['打开特殊桌面组件页',{皮肤:'居家',方式:'滑动'}],
            ['特殊桌面常用应用',{皮肤:'电子宠物',动作:'保存失败'}],
        ]);
    });
});
