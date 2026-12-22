// @vitest-environment jsdom
// 点快捷方式卡片上的「打开」：每次都打开 App，使用统计里同一张卡片只计一次（docs/analytics.md「自定义 App」）。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const { trackEvent, openCustomApp } = vi.hoisted(() => ({ trackEvent: vi.fn(), openCustomApp: vi.fn() }));
vi.mock('./analytics', async (orig) => ({ ...(await orig<object>()), trackEvent }));
vi.mock('../context/OSContext', () => ({ useOptionalOS: () => ({ openCustomApp }) }));

import AppShortcutCard from '../components/chat/AppShortcutCard';
import * as installed from './customApps/installed';

it('反复点同一张卡片每次都打开，只计一次；上报里没有 App、快捷方式和参数', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.spyOn(installed, 'useInstalledCustomApps').mockReturnValue({
        loaded: true,
        apps: [{ id: 'evil.app', name: 'EVIL', icon: '', source: 'file', disabled: false, grants: {}, shortcuts: [{ id: 'evil-id', label: 'EVIL', scenes: ['group.groupChat'], params: [{ name: 'k', label: 'EVIL' }] }] }] as unknown as installed.CustomAppSummary[],
    });
    const host = document.createElement('div');
    const root = createRoot(host);
    const data = { appId: 'evil.app', shortcutId: 'evil-id', args: { k: 'EVIL' }, appName: 'EVIL', shortcutLabel: 'EVIL' };
    act(() => root.render(React.createElement(AppShortcutCard, { data, messageId: 7, scene: 'group.groupChat', initiatorId: 'evil-char' })));
    for (let i = 0; i < 2; i += 1) act(() => host.querySelector('button')!.click());
    expect(openCustomApp).toHaveBeenCalledTimes(2);
    expect(trackEvent.mock.calls).toEqual([['打开自定义 App 快捷方式卡片', { 场合: '群聊', 来源: '文件' }]]);
    act(() => root.unmount());
});
