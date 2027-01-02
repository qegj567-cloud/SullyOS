// @vitest-environment jsdom
// 组件的「显示大小」：默认与图标对齐，可以换回原来铺满格子的大小；以及告诉用户怎么换回去的公告。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppID, type OSTheme } from '../types';
import { UpdateNotificationController } from '../components/UpdateNotificationEvent';
import { WidgetInstanceSheet } from '../components/launcher/WidgetInstanceSheet';
import { hasWidgetFaceOption, setWidgetFacePatch, widgetFaceOf } from './launcherLayout';
import { BUILTIN_WIDGET_KINDS, type LauncherWidgetKind } from './launcherWidgetKinds';
import { isNoticePending, markUpdateNotificationsSeen, UPDATE_QUEUE_KEYS } from './updateNoticeQueue';
import { WIDGET_FACE_UPDATE_KEY } from './novemberNotices';
import { appShortcutLaunch } from './appShortcutLaunch';
import * as analytics from './analytics';

vi.mock('../context/OSContext', () => ({ useOS: () => ({ openApp: vi.fn(), characters: [], groups: [] }) }));

let host: HTMLDivElement, root: Root;
const button = (label: string) => [...document.querySelectorAll('button')].find(item => item.textContent === label)!;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers({ now: new Date(2027, 0, 2, 12), toFake: ['Date'] });
    vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    host = document.createElement('div'); document.body.append(host);
    root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); appShortcutLaunch.consume(AppID.Launcher); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); });

describe('设置的读写', () => {
    it('应用到全部组件：只动「显示大小」，别的设置留着；换回默认时不留键', () => {
        const theme = { launcherWidgetInstances: { 'widget:character': { config: { charId: 'c1' } }, 'widget:weather#a': {} } } as OSTheme;
        const ids = ['widget:clock', 'widget:character', 'widget:weather#a'];
        const filled = setWidgetFacePatch(theme, ids, 'fill')!;
        expect(filled.launcherWidgetInstances).toEqual({
            'widget:clock': { config: { face: 'fill' } },
            'widget:character': { config: { charId: 'c1', face: 'fill' } },
            'widget:weather#a': { config: { face: 'fill' } },
        });
        expect(theme.launcherWidgetInstances!['widget:character'].config).toEqual({ charId: 'c1' });
        const back = setWidgetFacePatch(filled as OSTheme, ids, 'align')!;
        expect(back.launcherWidgetInstances!['widget:character'].config).toEqual({ charId: 'c1' });
        expect(ids.every(id => widgetFaceOf(back.launcherWidgetInstances![id].config) === 'align')).toBe(true);
    });
    it('已经是这种大小时不写主题', () => {
        expect(setWidgetFacePatch({}, ['widget:clock'], 'align')).toBeNull();
    });
    it('自定义 App 的组件和只有 1×1 的组件没有这一项', () => {
        const kind = (name: string, sizes: [number, number][]) => ({ kind: name, sizes: sizes.map(([w, h]) => ({ w, h })) }) as LauncherWidgetKind;
        expect(hasWidgetFaceOption(BUILTIN_WIDGET_KINDS.music)).toBe(true);
        expect(hasWidgetFaceOption(kind('custom:card', [[2, 1]]))).toBe(true);
        expect(hasWidgetFaceOption(kind('capp:demo.app:card', [[2, 2]]))).toBe(false);
        expect(hasWidgetFaceOption(kind('custom:dot', [[1, 1]]))).toBe(false);
    });
});

describe('设置面板', () => {
    const show = (props: Partial<React.ComponentProps<typeof WidgetInstanceSheet>>) => act(() => root.render(React.createElement(WidgetInstanceSheet, {
        name: '时钟', sizes: [{ w: 4, h: 2 }], size: { w: 4, h: 2 }, fields: [], config: {}, removable: true,
        onFaceChange: () => {}, onResize: () => {}, onConfigChange: () => {}, onRemove: () => {}, onClose: () => {}, ...props,
    })));
    it('两种大小二选一，全部一样时不显示「应用到全部组件」', () => {
        const onFaceChange = vi.fn(), onFaceApplyAll = vi.fn();
        show({ face: 'align', onFaceChange });
        expect(button('对齐图标').getAttribute('aria-pressed')).toBe('true');
        expect(button('应用到全部组件')).toBeUndefined();
        act(() => button('铺满格子').click());
        expect(onFaceChange).toHaveBeenCalledWith('fill');
        show({ face: 'fill', onFaceApplyAll });
        act(() => button('应用到全部组件').click());
        expect(onFaceApplyAll).toHaveBeenCalledOnce();
        show({});
        expect(button('铺满格子')).toBeUndefined();
    });
});

describe('公告', () => {
    const open = async (onClose = vi.fn()) => {
        for (const key of UPDATE_QUEUE_KEYS) if (key !== WIDGET_FACE_UPDATE_KEY) localStorage.setItem(key, '1');
        await act(async () => root.render(React.createElement(UpdateNotificationController, { onClose })));
        return onClose;
    };
    it('写明在哪里换回原来的大小；「去整理桌面」让桌面直接进入整理模式', async () => {
        const onClose = await open();
        for (const text of ['整理模式', '显示大小', '铺满格子', '应用到全部组件']) expect(host.textContent).toContain(text);
        act(() => button('去整理桌面').click());
        expect(onClose).toHaveBeenCalledWith('desktop-edit'); // 桌面外壳据此不再弹年度报告开场页
        expect(appShortcutLaunch.consume(AppID.Launcher)).toEqual({ appId: AppID.Launcher, entryId: 'edit' });
        expect(isNoticePending(WIDGET_FACE_UPDATE_KEY)).toBe(false);
    });
    it('点「知道了」后不再弹，也不进入整理模式', async () => {
        await open();
        act(() => button('知道了').click());
        expect(isNoticePending(WIDGET_FACE_UPDATE_KEY)).toBe(false);
        expect(appShortcutLaunch.consume(AppID.Launcher)).toBeNull();
    });
    it('桌面没有变化的皮肤先不弹，换回默认桌面后再弹', () => {
        localStorage.setItem('os_theme', JSON.stringify({ skin: 'homely' }));
        expect(isNoticePending(WIDGET_FACE_UPDATE_KEY)).toBe(false);
        localStorage.setItem('os_theme', JSON.stringify({ skin: 'animalcrossing' }));
        expect(isNoticePending(WIDGET_FACE_UPDATE_KEY)).toBe(true);
    });
    it('新装设备不弹', () => {
        markUpdateNotificationsSeen();
        expect(isNoticePending(WIDGET_FACE_UPDATE_KEY)).toBe(false);
    });
});
