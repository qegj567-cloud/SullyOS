// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UpdateNotificationController, markUpdateNotificationsSeen } from '../components/UpdateNotificationEvent';
import { GAME_NIGHT_UPDATE_KEY } from '../components/os/GameNightUpdatePopup';
import { HELP_STICKERS_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY } from './novemberNotices';
import * as analytics from './analytics';
import { AppID } from '../types';

const { openApp } = vi.hoisted(() => ({ openApp: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ openApp }) }));
let root: Root, host: HTMLDivElement;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    localStorage.setItem(SULLY_SUPPORT_NOTICE_KEY, '1');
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
});
