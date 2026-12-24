// @vitest-environment jsdom
// 电子宠物桌面「偷看此刻」：生成成功后不闪失败提示，日程重读失败也照样播放。
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ os: {} as Record<string, any>, load: vi.fn(), request: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => mocks.os }));
vi.mock('./dailySchedule', async original => ({ ...await original<typeof import('./dailySchedule')>(), getDailyScheduleForChar: mocks.load }));
vi.mock('./memoryPalace/pipeline', async original => ({ ...await original<typeof import('./memoryPalace/pipeline')>(), injectMemoryPalace: vi.fn() }));
vi.mock('./safeApi', async original => ({ ...await original<typeof import('./safeApi')>(), safeFetchJson: mocks.request }));
import TamagotchiHome from '../components/os/TamagotchiHome';
import { DB } from './db';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const char = { id: 'tama-c', name: '小明', avatar: '', scheduleFeatureEnabled: true };

it('生成成功后直接播放', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    Element.prototype.scrollTo = vi.fn() as any;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const schedule = { id: 'tama-c_2026-12-23', charId: 'tama-c', date: '2026-12-23', generatedAt: 1, slots: [{ startTime: '00:00', activity: '看书' }] };
    await DB.saveDailySchedule(schedule);
    Object.assign(mocks.os, { characters: [char], activeCharacterId: char.id, setActiveCharacterId: vi.fn(), userProfile: { name: '用户' }, apiConfig: { baseUrl: 'https://test.invalid', apiKey: 'k', model: 'm' },
        theme: {}, unreadMessages: {}, virtualTime: { hours: 12, minutes: 0 }, isDataLoaded: true, addToast: vi.fn(), openApp: vi.fn(), updateCharacter: vi.fn(), updateTheme: vi.fn(), registerBackHandler: () => () => {} });
    // 请求发出之后的重读一律失败
    mocks.load.mockImplementation(async () => { if (mocks.request.mock.calls.length) throw new Error('读库失败'); return schedule; });
    let answer!: (value: unknown) => void;
    mocks.request.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const buttons = () => [...document.querySelectorAll('button')];
    const click = (match: (button: HTMLButtonElement) => boolean) => act(async () => { buttons().find(match)!.click(); });
    let flashed = false;
    const observer = new MutationObserver(() => { flashed ||= !!document.querySelector('[role=alert]'); });
    try {
        await act(async () => root.render(React.createElement(TamagotchiHome)));
        await click(button => button.textContent?.includes('看书') === true);
        await click(button => button.textContent?.trim() === '偷看');
        await vi.waitFor(() => expect(mocks.request).toHaveBeenCalled());
        expect(document.body.textContent).toContain('正在窥视');
        observer.observe(document.body, { subtree: true, childList: true });
        answer({ choices: [{ message: { content: '[📖] 翻过一页。\n[☕] 喝口水。' } }] });
        await vi.waitFor(() => expect(document.body.textContent).toContain('同步仍在进行中'));
        await act(async () => { await settleTurns(50); });
        expect(document.querySelector('[role=alert]')).toBeNull();
        expect(flashed).toBe(false);
    } finally { observer.disconnect(); await act(async () => root.unmount()); host.remove(); warn.mockRestore(); vi.unstubAllGlobals(); }
});
