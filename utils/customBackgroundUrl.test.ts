// @vitest-environment jsdom
// 背景地址可以带空格和括号（自己填的外链、旧数据）。写进 url() 时不加引号，整条背景会被浏览器丢掉。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const os = vi.hoisted(() => ({} as Record<string, any>));
vi.mock('../context/OSContext', () => ({ useOS: () => os }));
import DateSession from '../components/date/DateSession';
import VRMVideoCallStage from '../components/call/VRMVideoCallStage';
import CompanionHome from '../components/os/CompanionHome';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const URL_WITH_BRACKETS = 'https://img.example.com/a (1).png';
const char = { id: 'c1', name: '角色', avatar: '', dateBackground: URL_WITH_BRACKETS, companionBackground: URL_WITH_BRACKETS };

async function backgroundsOf(node: React.ReactElement) {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    try {
        await act(async () => root.render(node));
        return [...host.querySelectorAll<HTMLElement>('[style]')].map(el => el.style.backgroundImage).filter(value => value.includes('example.com'));
    } finally { await act(async () => root.unmount()); host.remove(); }
}

it.each([
    ['见面', () => React.createElement(DateSession, { char, userProfile: { name: '用户' }, messages: [], onSendMessage: vi.fn(), onReroll: vi.fn(), onExit: vi.fn(), onSettings: vi.fn() } as any)],
    ['视频通话', () => React.createElement(VRMVideoCallStage, { characterName: '角色', motionState: 'idle', accentColor: '#112233', backgroundUrl: URL_WITH_BRACKETS } as any)],
    ['陪伴桌面', () => React.createElement(CompanionHome)],
])('%s的背景地址带空格和括号时照常显示', async (_name, node) => {
    Object.assign(os, {
        characters: [char], activeCharacterId: 'c1', userProfile: { name: '用户' }, apiConfig: {}, theme: {}, unreadMessages: {}, virtualTime: { hours: 12, minutes: 0 },
        updateCharacter: vi.fn(), updateTheme: vi.fn(), addToast: vi.fn(), openApp: vi.fn(), registerBackHandler: () => () => {},
    });
    expect(await backgroundsOf(node())).toEqual([`url("${URL_WITH_BRACKETS}")`]);
});
