// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SARSimulationSession } from '../../apps/vrWorld/SARSimulationSession';
import { safeFetchJson } from '../safeApi';
import { loadSARSimulationMessages, readSARSimulationState, SAR_SIMULATION_STORAGE_KEY } from './sarSimulation';

vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('./vrApi', () => ({ getVRApi: async () => null, logVRApiCall: vi.fn() }));

const api = { baseUrl: 'https://model.invalid', model: 'test', apiKey: 'test' } as any;
const card = { id: 'card', charId: 'c', charName: '角色', variantId: 'variant-01', storyId: 'story-01', createdAt: 1, updatedAt: 1, profile: { title: '故事', identity: '旅人', lifePatch: '', relationship: '', steelSeal: '', patchCost: '', behaviorShift: '', openingScene: '开场', openingLine: '你来了' } } as any;
const run = { id: 'ui-run', cardId: card.id, status: 'active', interactionsUsed: 0, maxInteractions: 50, createdAt: 1, updatedAt: 1 } as any;
let host: HTMLElement, root: Root;
const settle = () => act(async () => { for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r)); });
const mount = async () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root.render(React.createElement(SARSimulationSession, {
        card, run: readSARSimulationState().runs[0], char: { id: 'c', name: '角色' } as any, apiConfig: api, userProfile: { name: '小明' } as any, onRunChange: () => {}, onBack: () => {},
    })));
    await settle();
};
const leave = () => act(async () => { root.unmount(); host.remove(); });
const input = () => host.querySelector('textarea')!;
const click = async (selector: string) => { await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click()); await settle(); };

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    localStorage.setItem(SAR_SIMULATION_STORAGE_KEY, JSON.stringify({ version: 2, cards: [card], runs: [run] }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => { await leave(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('发送后离开又失败，回来时那句话和原因都在；重试只写一份', async () => {
    let fail!: (error: Error) => void;
    vi.mocked(safeFetchJson).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    await mount();
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input(), '一起走吧');
        input().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('[aria-label=发送]');
    expect(input().value).toBe('');

    await leave();
    await mount();
    expect(host.querySelector('.is-pending')?.textContent).toContain('一起走吧');
    await leave();
    await act(async () => fail(new TypeError('Failed to fetch')));
    await mount();
    expect(input().value).toBe('一起走吧');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('API 请求失败');
    expect(await loadSARSimulationMessages(run.id)).toEqual([]);

    vi.mocked(safeFetchJson).mockResolvedValueOnce({ choices: [{ message: { content: '<SAR_SCENE><character>好。</character></SAR_SCENE>' } }] });
    const retry = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('重试'))!;
    await act(async () => { retry.click(); retry.click(); });
    await settle();
    expect(safeFetchJson).toHaveBeenCalledTimes(2);
    expect((await loadSARSimulationMessages(run.id)).map(m => m.content)).toEqual(['一起走吧', '好。']);
    expect(readSARSimulationState().runs[0].interactionsUsed).toBe(1);
    expect(input().value).toBe('');
});
