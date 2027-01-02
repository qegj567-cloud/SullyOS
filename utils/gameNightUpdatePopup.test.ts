// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UpdateNotificationController, UPDATE_POPUP_PROGRESS } from '../components/UpdateNotificationEvent';
import { markUpdateNotificationsSeen } from './updateNoticeQueue';
import { WINTER_LETTER_KEY } from './novemberNotices';
import { appShortcutLaunch } from './appShortcutLaunch';
import { handleLocalBack } from './localBackHandlers';
import { createSpaceStorage } from './userSpaces';
import { CHRISTMAS_MOMENT_LAUNCH_KEY, CHRISTMAS_UPDATE_KEY, GAME_NIGHT_UPDATE_KEY, HELP_STICKERS_UPDATE_KEY, PET_UPDATE_KEY, RELEASE_V325_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY } from './novemberNotices';
import * as analytics from './analytics';
import { AppID } from '../types';

const { openApp } = vi.hoisted(() => ({ openApp: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ openApp }) }));
let root: Root, host: HTMLDivElement;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    localStorage.setItem(CHRISTMAS_MOMENT_LAUNCH_KEY, '1');
    localStorage.setItem('sullyos_update_20270102_widget_face_seen', '1'); // 组件大小公告另有测试（utils/widgetFace.test.ts）
    localStorage.setItem(CHRISTMAS_UPDATE_KEY, '1');
    localStorage.setItem(SULLY_SUPPORT_NOTICE_KEY, '1');
    localStorage.setItem(RELEASE_V325_UPDATE_KEY, '1');
    localStorage.setItem(PET_UPDATE_KEY, '1');
    localStorage.setItem(WINTER_LETTER_KEY, '1');
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!;
const title = () => host.querySelector('h2')?.textContent;
const renderQueue = async (onClose = vi.fn()) => {
    await act(async () => root.render(React.createElement(StrictMode, {}, React.createElement(UpdateNotificationController, { onClose }))));
    return onClose;
};

it('comes before older notices, pages through, and hands over to the next one after reading', async () => {
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const close = await renderQueue();
    expect(title()).toBe('群聊小游戏来了');
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBe(GAME_NIGHT_UPDATE_KEY);
    expect(host.textContent).toContain('1 / 5');
    for (const next of ['桌面可以自由摆了', '同行与生活记录', 'TA 可以管你的糯米机了', '还有这些']) {
        act(() => button('下一页').click());
        expect(title()).toBe(next);
    }
    expect(localStorage.getItem(GAME_NIGHT_UPDATE_KEY)).toBeNull();
    act(() => button('知道了').click());
    expect(localStorage.getItem(GAME_NIGHT_UPDATE_KEY)).toBe('1');
    expect(close).not.toHaveBeenCalled();
    expect(title()).toBe('Sully-11 答疑与表情包更新');
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBe(HELP_STICKERS_UPDATE_KEY);
    expect(track.mock.calls.slice(0, 2)).toEqual([
        ['弹出版本更新提醒', { 版本: 'changelog-2026-12-04-game-night' }],
        ['查看更新说明', { 版本: 'changelog-2026-12-04-game-night' }],
    ]);
});

it('opens group chat from the first page and leaves older notices for next launch', async () => {
    vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const close = await renderQueue();
    act(() => button('去群聊玩').click());
    expect(openApp).toHaveBeenCalledWith(AppID.GroupChat);
    expect(close).toHaveBeenCalledOnce();
    expect(localStorage.getItem(GAME_NIGHT_UPDATE_KEY)).toBe('1');
    expect(localStorage.getItem(HELP_STICKERS_UPDATE_KEY)).toBeNull();
});

it('is not shown to a fresh install', () => {
    localStorage.clear();
    markUpdateNotificationsSeen();
    expect(localStorage.getItem(GAME_NIGHT_UPDATE_KEY)).toBe('1');
    expect(localStorage.getItem(PET_UPDATE_KEY)).toBe('1');
});

it('opens the roster without enabling pets or advancing other notices', async () => {
    localStorage.removeItem(PET_UPDATE_KEY);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const close = await renderQueue();
    expect(title()).toBe('随行桌宠来了');
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBe(PET_UPDATE_KEY);
    for (const name of ['换装', '旅行', '陪伴']) {
        act(() => button(name).click());
        expect(button(name).getAttribute('aria-pressed')).toBe('true');
        expect(localStorage.getItem(PET_UPDATE_KEY)).toBeNull();
    }
    act(() => button('去选伙伴').click());
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBeNull();
    expect(openApp).toHaveBeenCalledWith(AppID.DesktopPet);
    expect(appShortcutLaunch.consume(AppID.DesktopPet)).toEqual({appId: AppID.DesktopPet, entryId: 'stage'});
    expect(close).toHaveBeenCalledOnce();
    expect(createSpaceStorage(localStorage, 'u_other').getItem(PET_UPDATE_KEY)).toBe('1');
    expect(localStorage.getItem(GAME_NIGHT_UPDATE_KEY)).toBeNull();
    expect(track.mock.calls).toEqual([
        ['弹出版本更新提醒', { 版本: 'changelog-2026-12-16-desktop-pet' }],
        ['点立刻体验', { 版本: 'changelog-2026-12-16-desktop-pet' }],
    ]);
});

it('dismisses the pet notice once on system back and shows the next notice only on a later launch', async () => {
    localStorage.removeItem(PET_UPDATE_KEY);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const close = await renderQueue();
    act(() => { expect(handleLocalBack()).toBe(true); });
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBeNull();
    expect(close).toHaveBeenCalledOnce();
    expect(openApp).not.toHaveBeenCalled();
    expect(track).toHaveBeenLastCalledWith('跳过本次更新说明', { 版本: 'changelog-2026-12-16-desktop-pet' });
    act(() => root.render(null));
    await renderQueue();
    expect(title()).toBe('群聊小游戏来了');
});

it('lets the desktop start after an interrupted notice without marking it read or advancing the queue', async () => {
    localStorage.removeItem(PET_UPDATE_KEY);
    localStorage.setItem(UPDATE_POPUP_PROGRESS, PET_UPDATE_KEY);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const close = await renderQueue();
    expect(close).toHaveBeenCalled();
    expect(host.querySelector('dialog')).toBeNull();
    expect(track).not.toHaveBeenCalled();
    expect(localStorage.getItem(PET_UPDATE_KEY)).toBeNull();
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBeNull();
    act(() => root.render(null));
    await renderQueue();
    expect(title()).toBe('随行桌宠来了');
});

it('leaves the launcher usable when the browser cannot open modal dialogs', async () => {
    vi.stubGlobal('HTMLDialogElement', class {});
    try {
        const close = await renderQueue();
        expect(close).toHaveBeenCalled();
        expect(host.querySelector('dialog')).toBeNull();
        expect(localStorage.getItem(GAME_NIGHT_UPDATE_KEY)).toBeNull();
    } finally { vi.unstubAllGlobals(); }
});
