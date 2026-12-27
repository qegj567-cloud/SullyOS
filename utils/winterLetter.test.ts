// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppID } from '../types';
import { WinterLetter } from '../components/os/WinterLetter';
import { FAQ_TARGET_SECTION_KEY, UPDATE_POPUP_PROGRESS, UpdateNotificationController } from '../components/UpdateNotificationEvent';
import { markUpdateNotificationsSeen, UPDATE_QUEUE_KEYS } from './updateNoticeQueue';
import { WINTER_CHANGELOG, WINTER_LETTER_KEY, SULLY_SUPPORT_NOTICE_KEY } from './novemberNotices';
import { createSpaceStorage } from './userSpaces';
import { appShortcutLaunch } from './appShortcutLaunch';
import { handleLocalBack } from './localBackHandlers';
import * as analytics from './analytics';

const openApp = vi.hoisted(() => vi.fn());
vi.mock('../context/OSContext', () => ({ useOS: () => ({ openApp }) }));
const close = vi.fn();
let host: HTMLDivElement, root: Root;
const mount = () => act(async () => root.render(React.createElement(StrictMode, {},
    React.createElement(UpdateNotificationController, { onClose: close }))));
const click = (label: string) => act(() => {
    const btn = [...host.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent) === label)!;
    btn.click();
    btn.click();
});
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 27, 17));
    vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    localStorage.clear();
    sessionStorage.clear();
    for (const key of UPDATE_QUEUE_KEYS) {
        if (key !== WINTER_LETTER_KEY && key !== SULLY_SUPPORT_NOTICE_KEY) localStorage.setItem(key, '1');
    }
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
    appShortcutLaunch.consume(AppID.Date);
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
});

it.each([
    ['去写剧情', '点立刻体验', AppID.Date],
    ['查看更新日志', '查看更新说明', AppID.FAQ],
    ['关闭冬日来信', '跳过本次更新说明', undefined],
    ['返回', '跳过本次更新说明', undefined],
] as const)('冬日来信只计一次展示和操作，保留其他未读公告 · %s', async (label, action, app) => {
    await mount();
    expect(host.querySelector('h2')?.textContent).toBe('雪落，故事未完');
    expect(host.querySelectorAll('li')).toHaveLength(4);
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBe(WINTER_LETTER_KEY);
    expect(localStorage.getItem(WINTER_LETTER_KEY)).toBeNull();
    if (label === '返回') act(() => { handleLocalBack(); });
    else click(label);
    expect(close).toHaveBeenCalledOnce();
    expect(createSpaceStorage(localStorage, 'u_other').getItem(WINTER_LETTER_KEY)).toBe('1');
    expect(localStorage.getItem(SULLY_SUPPORT_NOTICE_KEY)).toBeNull();
    expect(localStorage.getItem(UPDATE_POPUP_PROGRESS)).toBeNull();
    expect(openApp.mock.calls).toEqual(app ? [[app]] : []);
    expect(sessionStorage.getItem(FAQ_TARGET_SECTION_KEY)).toBe(app === AppID.FAQ ? WINTER_CHANGELOG : null);
    expect(appShortcutLaunch.consume(AppID.Date)).toEqual(app === AppID.Date ? { appId: AppID.Date, entryId: 'story' } : null);
    const version = { 版本: 'changelog-2026-12-27-winter' };
    expect(vi.mocked(analytics.trackEvent).mock.calls).toEqual([['弹出版本更新提醒', version], [action, version]]);
});
it('首装跳过冬日来信，历史用途的离线预览不计数也不写入', async () => {
    markUpdateNotificationsSeen();
    expect(localStorage.getItem(WINTER_LETTER_KEY)).toBe('1');
    localStorage.clear();
    await act(async () => root.render(React.createElement(WinterLetter, { preview: true, onDone: close, onRead: close, onVisit: close })));
    click('查看更新日志');
    expect(localStorage.getItem(WINTER_LETTER_KEY)).toBeNull();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
});
it('无法打开弹窗时进入桌面并保持未读', async () => {
    HTMLDialogElement.prototype.showModal = function () {};
    await mount();
    expect(close).toHaveBeenCalledOnce();
    expect(localStorage.getItem(WINTER_LETTER_KEY)).toBeNull();
    expect(analytics.trackEvent).not.toHaveBeenCalled();
});
