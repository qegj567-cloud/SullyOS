// @vitest-environment jsdom
import React, { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AmsgRecentUpdatePopup, SullySupportNotice } from '../components/os/NovemberUpdatePopups';
import { UpdateNotificationController } from '../components/UpdateNotificationEvent';
import { isNoticePending, shouldShowUpdateNotification } from './updateNoticeQueue';
import { XHS_LOCAL_NOTICE_KEY, WINTER_LETTER_KEY, CHRISTMAS_MOMENT_LAUNCH_KEY, CHRISTMAS_UPDATE_KEY, AMSG_RECENT_UPDATE_KEY, GAME_NIGHT_UPDATE_KEY, HELP_STICKERS_UPDATE_KEY, PET_UPDATE_KEY, RELEASE_V325_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY } from './novemberNotices';
import { appShortcutLaunch } from './appShortcutLaunch';
import { SULLY_HELP_DESK_ID } from './sullyIdentity';
import * as analytics from './analytics';
import { createSpaceStorage } from './userSpaces';
import { handleLocalBack } from './localBackHandlers';
import { requestSettingsFocus } from './settingsNavigation';
import { AppID } from '../types';

const { openApp } = vi.hoisted(() => ({ openApp: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ openApp }) }));
vi.mock('./settingsNavigation', () => ({ requestSettingsFocus: vi.fn() }));
let root: Root, host: HTMLDivElement;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    // 更新的版本公告排在这几条前面，另有 gameNightUpdatePopup.test.ts 覆盖。
    localStorage.setItem('sullyos_update_20270102_widget_face_seen', '1'); // 组件大小公告另有测试（utils/widgetFace.test.ts）
    localStorage.setItem(GAME_NIGHT_UPDATE_KEY, '1');
    localStorage.setItem(WINTER_LETTER_KEY, '1');
    localStorage.setItem(PET_UPDATE_KEY, '1');
    localStorage.setItem(RELEASE_V325_UPDATE_KEY, '1');
    localStorage.setItem(CHRISTMAS_UPDATE_KEY, '1');
    localStorage.setItem(CHRISTMAS_MOMENT_LAUNCH_KEY, '1');
    vi.clearAllMocks();
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!;
const renderQueue = async (onClose = vi.fn()) => {
    await act(async () => root.render(React.createElement(StrictMode, {}, React.createElement(UpdateNotificationController, { onClose }))));
    return onClose;
};

it.each(['http://localhost:18060/mcp', 'http://localhost:18061/api'])('小红书旧版 %s 只提醒一次，直达设置，不传用户数据或改动配置', async serverUrl => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-03T12:00:00+08:00'));
    const saved = JSON.stringify({ xhsMcpConfig: { enabled: true, serverUrl, loggedInUserId: 'private-id' } });
    localStorage.setItem('os_realtime_config', saved);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const close = await renderQueue();
    expect(host.querySelector('h2')?.textContent).toContain('1 月 9 日');
    expect(host.textContent).toContain('小红书 Lite');
    expect(host.textContent).not.toContain(serverUrl);
    act(() => button('去小红书设置').click());
    expect(requestSettingsFocus).toHaveBeenCalledWith('xhs');
    expect(openApp).toHaveBeenCalledWith(AppID.Settings);
    expect(close).toHaveBeenCalledOnce();
    expect(localStorage.getItem('os_realtime_config')).toBe(saved);
    expect(isNoticePending(XHS_LOCAL_NOTICE_KEY)).toBe(false);
    expect(createSpaceStorage(localStorage, 'u_other').getItem(XHS_LOCAL_NOTICE_KEY)).toBe('1');
    expect(track.mock.calls).toEqual([
        ['弹出版本更新提醒', { 版本: 'changelog-2027-01-02-xhs-local' }],
        ['点立刻体验', { 版本: 'changelog-2027-01-02-xhs-local' }],
    ]);
});

it('小红书预告跳过关闭、Lite、历史公共地址和无法读取的配置，到期不再提醒', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-08T23:59:59+08:00'));
    const pending = () => isNoticePending(XHS_LOCAL_NOTICE_KEY);
    expect(pending()).toBe(false);
    localStorage.setItem('os_realtime_config', '{');
    expect(pending()).toBe(false);
    for (const config of [
        { enabled: false, mode: 'local' },
        { mode: 'lite' },
        { cookie: 'private-cookie' },
        { serverUrl: 'https://proxy.friedsully.com/api' },
        { serverUrl: 'https://sullymeow.ccwu.cc/api' },
    ]) {
        localStorage.setItem('os_realtime_config', JSON.stringify({ xhsMcpConfig: { enabled: true, serverUrl: 'https://custom.example/api', ...config } }));
        expect(pending()).toBe(false);
    }
    localStorage.setItem('os_realtime_config', JSON.stringify({ xhsMcpConfig: { enabled: true, mode: 'local', serverUrl: 'https://custom.example/api' } }));
    expect(pending()).toBe(true);
    now.mockReturnValue(Date.parse('2027-01-09T00:00:00+08:00'));
    expect(pending()).toBe(false);
});

it.each([['知道了', '查看更新说明'], ['返回', '跳过本次更新说明']])('小红书预告点%s不切换接入方式', async (label, event) => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-05T12:00:00+08:00'));
    const saved = JSON.stringify({ xhsMcpConfig: { enabled: true, mode: 'local', serverUrl: 'http://localhost:18060/mcp' } });
    localStorage.setItem('os_realtime_config', saved);
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    await renderQueue();
    act(() => { if (label === '返回') expect(handleLocalBack()).toBe(true); else button(label).click(); });
    expect(track.mock.calls[1]).toEqual([event, { 版本: 'changelog-2027-01-02-xhs-local' }]);
    expect(openApp).not.toHaveBeenCalled();
    expect(localStorage.getItem('os_realtime_config')).toBe(saved);
    expect(isNoticePending(XHS_LOCAL_NOTICE_KEY)).toBe(false);
});

it('shows both features once, opens the help desk, and respects existing support acknowledgements', async () => {
    localStorage.setItem(SULLY_SUPPORT_NOTICE_KEY, '1');
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const close = await renderQueue();
    expect(host.querySelector('h2')?.textContent).toBe('Sully-11 答疑与表情包更新');
    expect(host.textContent).toContain('图床表情只保存链接');
    act(() => button('问 Sully-11').click());
    expect(close).toHaveBeenCalledOnce();
    expect(openApp).toHaveBeenCalledWith(AppID.FAQ);
    expect(appShortcutLaunch.consume(AppID.FAQ)).toEqual({ appId: AppID.FAQ, entryId: SULLY_HELP_DESK_ID });
    expect(track.mock.calls).toEqual([
        ['弹出版本更新提醒', { 版本: 'changelog-2026-11-19-help-stickers' }],
        ['点立刻体验', { 版本: 'changelog-2026-11-19-help-stickers' }],
        ['打开 Sully-11', { 入口: '更新提醒' }],
    ]);
    expect(createSpaceStorage(localStorage, 'u_other').getItem(HELP_STICKERS_UPDATE_KEY)).toBe('1');
    expect(localStorage.getItem(AMSG_RECENT_UPDATE_KEY)).toBeNull();
    await act(async () => root.render(null));
    await renderQueue();
    act(() => button('知道了').click());
    expect(host.querySelector('dialog')).toBeNull();
    expect(shouldShowUpdateNotification()).toBe(false);
});

it('keeps older announcements in order after the report has been read', async () => {
    localStorage.setItem(SULLY_SUPPORT_NOTICE_KEY, '1');
    const track = vi.spyOn(analytics, 'trackEvent').mockImplementation(() => {});
    const firstClose = await renderQueue();
    act(() => button('下一页').click());
    expect(host.querySelector('h2')?.textContent).toBe('新内置白框「银晕」');
    expect(host.querySelector<HTMLImageElement>('img[alt^="银晕聊天实装预览"]')?.getAttribute('src')).toBeTruthy();
    expect(host.textContent).toContain('「聊天装扮」→「白框」');
    expect(localStorage.getItem(HELP_STICKERS_UPDATE_KEY)).toBeNull();
    act(() => button('上一页').click());
    expect(host.textContent).toContain('问 Sully-11');
    act(() => button('下一页').click());
    act(() => button('下一页').click());
    expect(host.querySelector('h2')?.textContent).toBe('点头像，看角色心声');
    expect(host.textContent).toContain('角色消息旁的头像');
    expect(host.textContent).toContain('消息区底部向上拉一次');
    expect(host.textContent).toContain('3 / 3');
    expect(localStorage.getItem(HELP_STICKERS_UPDATE_KEY)).toBeNull();
    act(() => { expect(handleLocalBack()).toBe(true); });
    expect(host.querySelector('h2')?.textContent).toBe('新内置白框「银晕」');
    act(() => button('下一页').click());
    act(() => button('知道了').click());
    expect(firstClose).toHaveBeenCalledOnce();
    expect(track.mock.calls).toEqual([
        ['弹出版本更新提醒', { 版本: 'changelog-2026-11-19-help-stickers' }],
        ['查看更新说明', { 版本: 'changelog-2026-11-19-help-stickers' }],
    ]);
    await act(async () => root.render(null));
    const close = await renderQueue();
    expect(host.querySelector('h2')?.textContent).toBe('最近的主动消息更新');
    expect(localStorage.getItem(AMSG_RECENT_UPDATE_KEY)).toBeNull();
    const done = button('知道了');
    act(() => { done.click(); done.click(); });
    expect(host.querySelector('dialog')).toBeNull();
    expect(close).toHaveBeenCalledOnce();
    for (const key of [AMSG_RECENT_UPDATE_KEY, SULLY_SUPPORT_NOTICE_KEY]) {
        expect(createSpaceStorage(localStorage, 'u_other').getItem(key)).toBe('1');
    }
    expect(localStorage.length).toBe(10);
});

it.each([['查看感谢名单', 'report'], ['我要打赏', 'payment']])('opens %s first on launch, leaving older notices unread', async (label, target) => {
    localStorage.setItem('sullyos_update_20261201_receipts_seen', '1');
    const close = await renderQueue();
    expect(host.querySelector('h2')?.textContent).toBe('下一站，明年');
    expect(host.textContent).toContain('12 月打赏感谢名单');
    expect(Array.from(host.querySelectorAll('[aria-label="12 月更新与社区答疑"] > div'), item =>
        [item.querySelector('dt')?.textContent, item.querySelector('dd')?.textContent])).toEqual([
        ['代码提交', '1,029'], ['新功能', '30+'], ['优化与修复', '338'], ['完成答疑', '176'],
    ]);
    act(() => button(label).click());
    expect(requestSettingsFocus).toHaveBeenLastCalledWith('support', target);
    expect(openApp).toHaveBeenCalledWith(AppID.Settings);
    expect(close).toHaveBeenCalledOnce();
    expect(localStorage.getItem(SULLY_SUPPORT_NOTICE_KEY)).toBe('1');
    expect(localStorage.getItem(AMSG_RECENT_UPDATE_KEY)).toBeNull();
    expect(localStorage.getItem(HELP_STICKERS_UPDATE_KEY)).toBeNull();
    await act(async () => root.render(null));
    await renderQueue();
    expect(host.querySelector('h2')?.textContent).toBe('Sully-11 答疑与表情包更新');
});

it('does not offer either notice again after acknowledgement, or offer the retired standalone relay notice', async () => {
    localStorage.setItem(HELP_STICKERS_UPDATE_KEY, '1');
    expect(shouldShowUpdateNotification()).toBe(true);
    localStorage.setItem(AMSG_RECENT_UPDATE_KEY, '1');
    expect(shouldShowUpdateNotification()).toBe(true);
    localStorage.setItem(SULLY_SUPPORT_NOTICE_KEY, '1');
    expect(shouldShowUpdateNotification()).toBe(false);
    await renderQueue();
    expect(host.querySelector('dialog')).toBeNull();
});

it.each(['close', 'back', 'cancel'])('supports %s when storage is unavailable', async action => {
    const onDone = vi.fn(), onVisit = vi.fn();
    await act(async () => root.render(React.createElement(SullySupportNotice, { onDone, onVisit, onDonate: vi.fn() })));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('unavailable'); });
    act(() => {
        if (action === 'back') expect(handleLocalBack()).toBe(true);
        else if (action === 'cancel') host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true }));
        else host.querySelector<HTMLButtonElement>('[aria-label="关闭下一站，明年"]')!.click();
    });
    expect(onDone).toHaveBeenCalledOnce(); expect(onVisit).not.toHaveBeenCalled();
});

it.each([['https://friedsully.com/', true], ['https://fork.example.com/', false]] as const)(
    'only includes the relay section when available on %s', async (href, offered) => {
        vi.stubGlobal('location', { href });
        try {
            await act(async () => root.render(React.createElement(AmsgRecentUpdatePopup, { onDone: vi.fn(), onVisit: vi.fn() })));
            expect(host.textContent?.includes('大陆直连中转上线')).toBe(offered);
            expect(host.textContent).toContain('见面可以暂时挂起了');
        } finally { vi.unstubAllGlobals(); }
    },
);
