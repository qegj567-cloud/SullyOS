// @vitest-environment jsdom
// 点快捷方式卡片：「打开」每次都打开 App，使用统计里同一张卡片只计一次（docs/analytics.md「自定义 App」）；很长的参数点一下展开、再点收起；交给 App 的是发起者的本名。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const { trackEvent, openCustomApp } = vi.hoisted(() => ({ trackEvent: vi.fn(), openCustomApp: vi.fn() }));
vi.mock('./analytics', async (orig) => ({ ...(await orig<object>()), trackEvent }));
vi.mock('../context/OSContext', () => ({ useOptionalOS: () => ({ openCustomApp, characters: [{ id: 'c2', name: '小满' }] }) }));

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
    act(() => root.render(React.createElement(AppShortcutCard, { data, messageId: 7, scene: 'group.groupChat', initiatorId: 'evil-char', initiatorName: 'EVIL' })));
    for (let i = 0; i < 2; i += 1) act(() => host.querySelector('button')!.click());
    expect(openCustomApp).toHaveBeenCalledTimes(2);
    expect(trackEvent.mock.calls).toEqual([['打开自定义 App 快捷方式卡片', { 场合: '群聊', 来源: '文件' }]]);
    act(() => root.unmount());
});

it('很长的参数默认收起，点一下展开、再点收起，各展各的；短的不能点；多选时点不动', () => {
    vi.spyOn(installed, 'useInstalledCustomApps').mockReturnValue({ loaded: true, apps: [] });
    const host = document.createElement('div');
    const root = createRoot(host);
    const long = '字'.repeat(200);
    const data = { appId: 'com.a', shortcutId: 'x', args: { a: long, b: long, c: '短' }, appName: 'A', shortcutLabel: 'X' };
    const draw = (selectionMode: boolean) => act(() => root.render(React.createElement(AppShortcutCard, { data, messageId: 8, scene: 'chat.private', initiatorId: null, initiatorName: '', selectionMode })));
    const toggles = () => [...host.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')];
    const state = () => toggles().map(el => [el.getAttribute('aria-expanded'), !!el.querySelector('.line-clamp-3'), el.textContent === long]);
    draw(false);
    expect(state()).toEqual([['false', true, true], ['false', true, true]]);
    act(() => toggles()[0].click());
    expect(state()).toEqual([['true', false, true], ['false', true, true]]);
    act(() => toggles()[0].click());
    expect(state()[0]).toEqual(['false', true, true]);
    draw(true);
    act(() => toggles()[0].click());
    expect(state()[0]).toEqual(['false', true, true]);
    act(() => root.unmount());
});

it('发起者是角色时给本名，不给聊天里显示的备注；群友按显示的名字给', () => {
    vi.spyOn(installed, 'useInstalledCustomApps').mockReturnValue({
        loaded: true,
        apps: [{ id: 'com.a', name: 'A', icon: '', source: 'file', disabled: false, grants: {}, shortcuts: [{ id: 'x', label: 'X', scenes: ['group.groupChat'] }] }] as unknown as installed.CustomAppSummary[],
    });
    openCustomApp.mockClear();
    const host = document.createElement('div');
    const root = createRoot(host);
    const data = { appId: 'com.a', shortcutId: 'x', args: {}, appName: 'A', shortcutLabel: 'X' };
    for (const [initiatorId, initiatorName] of [['c2', '只给自己看的备注'], ['npc_x', '路过的猫']]) {
        act(() => root.render(React.createElement(AppShortcutCard, { data, messageId: 9, scene: 'group.groupChat', initiatorId, initiatorName })));
        act(() => host.querySelector('button')!.click());
    }
    expect(openCustomApp.mock.calls.map(([, launch]) => launch.initiatorName)).toEqual(['小满', '路过的猫']);
    act(() => root.unmount());
});
