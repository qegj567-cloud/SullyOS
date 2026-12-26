// @vitest-environment jsdom
// 电子宠物桌面「偷看此刻」：生成成功后不闪失败提示，日程重读失败也照样播放。
import { settleTurns } from './testSettle';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ os: {} as Record<string, any>, load: vi.fn(), request: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => mocks.os }));
vi.mock('./dailySchedule', async original => ({ ...await original<typeof import('./dailySchedule')>(), getDailyScheduleForChar: mocks.load }));
vi.mock('./memoryPalace/pipeline', async original => ({ ...await original<typeof import('./memoryPalace/pipeline')>(), injectMemoryPalace: vi.fn() }));
vi.mock('./safeApi', async original => ({ ...await original<typeof import('./safeApi')>(), safeFetchJson: mocks.request }));
import TamagotchiHome from '../components/os/TamagotchiHome';
import { DB } from './db';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const char = { id: 'tama-c', name: '小明', avatar: '', scheduleFeatureEnabled: true };

const schedule = { id: 'tama-c_2026-12-23', charId: 'tama-c', date: '2026-12-23', generatedAt: 1, slots: [{ startTime: '00:00', activity: '看书' }] };
let host: HTMLElement, root: Root;
let answer!: (value: unknown) => void;
const performance = { choices: [{ message: { content: '[📖] 翻过一页。\n[☕] 喝口水。' } }] };
const click = (match: (button: HTMLButtonElement) => boolean) => act(async () => { [...document.querySelectorAll('button')].find(match)!.click(); });
const peek = async () => {
    await click(button => button.textContent?.includes('看书') === true);
    await click(button => /^(偷看|重看)$/.test(button.textContent?.trim() ?? ''));
};

beforeEach(async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    Element.prototype.scrollTo = vi.fn() as any;
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await DB.saveDailySchedule(schedule);
    Object.assign(mocks.os, { characters: [char], activeCharacterId: char.id, setActiveCharacterId: vi.fn(), userProfile: { name: '用户' }, apiConfig: { baseUrl: 'https://test.invalid', apiKey: 'k', model: 'm' },
        theme: {}, unreadMessages: {}, virtualTime: { hours: 12, minutes: 0 }, isDataLoaded: true, addToast: vi.fn(), openApp: vi.fn(), updateCharacter: vi.fn(), updateTheme: vi.fn(), registerBackHandler: () => () => {} });
    mocks.request.mockReset().mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('生成成功后直接播放', async () => {
    // 请求发出之后的重读一律失败
    mocks.load.mockImplementation(async () => { if (mocks.request.mock.calls.length) throw new Error('读库失败'); return schedule; });
    let flashed = false;
    const observer = new MutationObserver(() => { flashed ||= !!document.querySelector('[role=alert]'); });
    try {
        await act(async () => root.render(React.createElement(TamagotchiHome)));
        await peek();
        await vi.waitFor(() => expect(mocks.request).toHaveBeenCalled());
        expect(document.body.textContent).toContain('正在窥视');
        observer.observe(document.body, { subtree: true, childList: true });
        answer(performance);
        await vi.waitFor(() => expect(document.body.textContent).toContain('同步仍在进行中'));
        await act(async () => { await settleTurns(50); });
        expect(document.querySelector('[role=alert]')).toBeNull();
        expect(flashed).toBe(false);
    } finally { observer.disconnect(); }
});

it('生成时关掉播放器，完成后再点同一时段直接播放，不再请求', async () => {
    mocks.load.mockImplementation(() => DB.getDailySchedule(schedule.charId, schedule.date));
    await act(async () => root.render(React.createElement(TamagotchiHome)));
    await peek();
    await vi.waitFor(() => expect(mocks.request).toHaveBeenCalledOnce());
    await click(button => button.getAttribute('aria-label') === '关闭' || button.textContent?.trim() === '✕');
    expect(document.body.textContent).not.toContain('正在窥视');
    answer(performance);
    await act(async () => { await settleTurns(50); });
    await peek();
    await act(async () => { await settleTurns(50); });
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain('同步仍在进行中');
});
