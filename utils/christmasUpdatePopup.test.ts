// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppID } from '../types';
import { markUpdateNotificationsSeen, shouldShowUpdateNotification } from './updateNoticeQueue';
import { UpdateNotificationController, UPDATE_POPUP_PROGRESS } from '../components/UpdateNotificationEvent';
import { ChristmasUpdatePopup } from '../components/os/ChristmasUpdatePopup';
import { WINTER_LETTER_KEY } from './novemberNotices';
import { CHRISTMAS_MOMENT_LAUNCH_KEY, CHRISTMAS_UPDATE_KEY, PET_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY } from './novemberNotices';
import { appShortcutLaunch } from './appShortcutLaunch';
import { handleLocalBack } from './localBackHandlers';
import { createSpaceStorage } from './userSpaces';
import * as analytics from './analytics';

const openApp = vi.hoisted(() => vi.fn());
const useOS = vi.hoisted(() => vi.fn());
vi.mock('../context/OSContext', () => ({ useOS }));
const version = {版本:'changelog-2026-12-21-christmas'};
let root: Root, host: HTMLElement;
const close = vi.fn();
const mount = async () => act(async () => {
    root.render(React.createElement(StrictMode, {}, React.createElement(UpdateNotificationController, {onClose: close})));
});
const click = (name: string) => act(() => {
    const button = [...host.querySelectorAll('button')].find(el => (el.getAttribute('aria-label') || el.textContent) === name)!;
    button.click();
});
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    useOS.mockReturnValue({ openApp });
    vi.useFakeTimers({toFake:['Date']});
    vi.setSystemTime(new Date(2026,11,21,13));
    vi.spyOn(analytics,'trackEvent').mockImplementation(() => {});
    localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    appShortcutLaunch.consume(AppID.VRWorld);
    host.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
});

it('按设备日期限时展示，错过活动不补弹，首装和切换用户空间不重复弹', () => {
    vi.setSystemTime(new Date(2026,11,19,23,59));
    markUpdateNotificationsSeen();
    localStorage.setItem(SULLY_SUPPORT_NOTICE_KEY,'1');
    expect(shouldShowUpdateNotification()).toBe(false);
    vi.setSystemTime(new Date(2026,11,20));
    expect(shouldShowUpdateNotification()).toBe(true);
    vi.setSystemTime(new Date(2026,11,25,23,59));
    expect(shouldShowUpdateNotification()).toBe(true);
    vi.setSystemTime(new Date(2026,11,26));
    expect(shouldShowUpdateNotification()).toBe(false);
    vi.setSystemTime(new Date(2026,11,24));
    markUpdateNotificationsSeen();
    expect(createSpaceStorage(localStorage,'u_other').getItem(CHRISTMAS_UPDATE_KEY)).toBe('1');
    // 12.24–12.25 的限定时光提醒对新装设备仍保留未读，标完后队列才空。
    expect(localStorage.getItem(CHRISTMAS_MOMENT_LAUNCH_KEY)).toBeNull();
    localStorage.setItem(CHRISTMAS_MOMENT_LAUNCH_KEY,'1');
    expect(shouldShowUpdateNotification()).toBe(false);
});

it('只挂载一个静态页，翻页不计阅读或触发下载，确认后结束本轮、不吞其他公告', async () => {
    const fetch = vi.spyOn(globalThis,'fetch').mockRejectedValue(new Error('unexpected request'));
    await mount();
    expect(host.querySelector('h2')?.textContent).toBe('圣诞预热季');
    expect(host.textContent).toContain('铃铛');
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBe(CHRISTMAS_UPDATE_KEY);
    for (const [tab, text] of [['节日上新','雪夜星铃'],['更多更新','笔友会'],['彼方日程','平安夜']]) {
        click(tab);
        expect(host.textContent).toContain(text);
        expect(host.querySelectorAll('article')).toHaveLength(3);
        expect(host.querySelector('canvas,iframe,video,img,model-viewer')).toBeNull();
        expect(localStorage.getItem(CHRISTMAS_UPDATE_KEY)).toBeNull();
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(openApp).not.toHaveBeenCalled();
    click('知道了');
    expect(close).toHaveBeenCalledOnce();
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBeNull();
    expect(localStorage.getItem(PET_UPDATE_KEY)).toBeNull();
    expect(localStorage.getItem(SULLY_SUPPORT_NOTICE_KEY)).toBeNull();
    expect(localStorage.getItem(CHRISTMAS_UPDATE_KEY)).toBe('1');
    expect(vi.mocked(analytics.trackEvent).mock.calls).toEqual([['弹出版本更新提醒',version],['查看更新说明',version]]);
    act(() => root.render(null));
    localStorage.setItem(WINTER_LETTER_KEY, '1');
    await mount();
    expect(host.textContent).toContain('v3.25');
});

it('点击后先离开公告，再通过快捷入口进入彼方 SAR，重复点击只跳一次', async () => {
    await mount();
    click('去彼方 · SAR');
    click('去彼方 · SAR');
    expect(close).toHaveBeenCalledOnce();
    expect(openApp).toHaveBeenCalledOnce();
    expect(openApp).toHaveBeenCalledWith(AppID.VRWorld);
    expect(close.mock.invocationCallOrder[0]).toBeLessThan(openApp.mock.invocationCallOrder[0]);
    expect(appShortcutLaunch.consume(AppID.VRWorld)).toEqual({appId:AppID.VRWorld,entryId:'sar'});
    expect(vi.mocked(analytics.trackEvent).mock.calls).toEqual([['弹出版本更新提醒',version],['点立刻体验',version]]);
});

it.each(['close','cancel','back'])('任意页面能立即退出，存储写入失败时也一样 %s', async action => {
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(() => { throw Error('quota'); });
    await mount();
    click('节日上新');
    if (action==='close') click('关闭圣诞预热季公告');
    if (action==='cancel') act(() => { host.querySelector('dialog')!.dispatchEvent(new Event('cancel',{cancelable:true})); });
    if (action==='back') act(() => { expect(handleLocalBack()).toBe(true); });
    expect(close).toHaveBeenCalledOnce();
    expect(openApp).not.toHaveBeenCalled();
    expect(analytics.trackEvent).toHaveBeenLastCalledWith('跳过本次更新说明',version);
});

it.each(['throws','silent','older'])('存在 showModal 但弹不出时，释放启动流程，不标已读也不报展示 %s', async mode => {
    if (mode==='older') {
        localStorage.setItem(CHRISTMAS_UPDATE_KEY,'1');
        localStorage.setItem(WINTER_LETTER_KEY,'1');
    }
    HTMLDialogElement.prototype.showModal = function () { if (mode!=='silent') throw Error('InvalidStateError'); };
    await mount();
    expect(close).toHaveBeenCalledOnce();
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBeNull();
    expect(localStorage.getItem(mode==='older'?SULLY_SUPPORT_NOTICE_KEY:CHRISTMAS_UPDATE_KEY)).toBeNull();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
});

it('上次中断跳过一轮，重试时能处理浏览器原生关闭，不让桌面继续等待', async () => {
    localStorage.setItem(UPDATE_POPUP_PROGRESS,CHRISTMAS_UPDATE_KEY);
    await mount();
    expect(close).toHaveBeenCalledOnce();
    expect(host.querySelector('dialog')).toBeNull();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
    expect(localStorage.getItem(CHRISTMAS_UPDATE_KEY)).toBeNull();
    act(() => root.render(null));
    await mount();
    const dialog=host.querySelector('dialog')!;
    act(() => { dialog.dispatchEvent(new Event('close')); });
    expect(close).toHaveBeenCalledOnce();
    act(() => { dialog.close(); dialog.dispatchEvent(new Event('close')); });
    expect(close).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBeNull();
});

it('浏览器没有原生模态框时，不延后桌面挂载', () => {
    vi.stubGlobal('HTMLDialogElement', undefined);
    try {
        expect(shouldShowUpdateNotification()).toBe(false);
    } finally { vi.unstubAllGlobals(); }
});

it('公告组件渲染异常时仍放行桌面、保留未读，不上报展示', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    useOS.mockImplementation(() => { throw Error('broken notice'); });
    await mount();
    expect(close).toHaveBeenCalledOnce();
    expect(host.querySelector('dialog')).toBeNull();
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBeNull();
    expect(localStorage.getItem(CHRISTMAS_UPDATE_KEY)).toBeNull();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
});

it('设计预览不改动已读、不上报', async () => {
    await act(async () => root.render(React.createElement(ChristmasUpdatePopup,{preview:true,onVisit:openApp,onDone:close})));
    click('知道了');
    expect(close).toHaveBeenCalledOnce();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
});
