// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SARAssemblyCabinetOverlay } from '../../apps/vrWorld/SARAssemblyCabinet';
import { SARSimulationSession } from '../../apps/vrWorld/SARSimulationSession';
import { DB } from '../db';
import { safeFetchJson } from '../safeApi';
import { settleTurns } from '../testSettle';
import { loadSARSimulationMessages, readSARSimulationState, SAR_SIMULATION_STORAGE_KEY } from './sarSimulation';

vi.mock('../safeApi', async original => ({ ...await original<typeof import('../safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('../../apps/vrWorld/SARFacilityGuide', () => ({ SARFacilityGuide: () => null }));
vi.mock('./vrApi', () => ({ getVRApi: async () => null, logVRApiCall: vi.fn() }));

const api = { baseUrl: 'https://model.invalid', model: 'test', apiKey: 'test' } as any;
const card = { id: 'card', charId: 'c', charName: '角色', variantId: 'variant-01', storyId: 'story-01', createdAt: 1, updatedAt: 1, profile: { title: '故事', identity: '旅人', lifePatch: '', relationship: '', steelSeal: '', patchCost: '', behaviorShift: '', openingScene: '开场', openingLine: '你来了' } } as any;
const run = { id: 'ui-run', cardId: card.id, status: 'active', interactionsUsed: 0, maxInteractions: 50, createdAt: 1, updatedAt: 1 } as any;
let host: HTMLElement, root: Root;
const settle = () => act(settleTurns);
const render = async (element: React.ReactElement) => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root.render(element));
    await settle();
};
const mount = () => render(React.createElement(SARSimulationSession, {
    card, run: readSARSimulationState().runs[0], char: { id: 'c', name: '角色' } as any, apiConfig: api, userProfile: { name: '小明' } as any, onRunChange: () => {}, onBack: () => {},
}));
const openCabinet = () => render(React.createElement(SARAssemblyCabinetOverlay, {
    onClose: () => {}, characters: [{ id: 'c', name: '角色', avatar: '' }] as any, apiConfig: api, userProfile: { name: '小明' } as any, groups: [],
}));
const press = async (label: string) => {
    const button = [...document.querySelectorAll('button')].filter(b => (b.getAttribute('aria-label') || b.textContent || '').includes(label)).at(-1);
    expect(button, label).toBeTruthy();
    await act(async () => button!.click());
    await settle();
};
const type = (text: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input(), text);
    input().dispatchEvent(new Event('input', { bubbles: true }));
});
const scene = (text: string) => ({ choices: [{ message: { content: `<SAR_SCENE><character>${text}</character></SAR_SCENE>` } }] });
const leave = () => act(async () => { root.unmount(); host.remove(); });
const input = () => host.querySelector('textarea')!;
const click = async (selector: string) => { await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click()); await settle(); };

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.mocked(safeFetchJson).mockReset();
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    localStorage.setItem(SAR_SIMULATION_STORAGE_KEY, JSON.stringify({ version: 2, cards: [card], runs: [run] }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => { await leave(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('发送后离开又失败，回来时那句话和原因都在；重试只写一份', async () => {
    let fail!: (error: Error) => void;
    vi.mocked(safeFetchJson).mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    await mount();
    await type('一起走吧');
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

    vi.mocked(safeFetchJson).mockResolvedValueOnce(scene('好。'));
    const retry = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('重试'))!;
    await act(async () => { retry.click(); retry.click(); });
    await settle();
    expect(safeFetchJson).toHaveBeenCalledTimes(2);
    expect((await loadSARSimulationMessages(run.id)).map(m => m.content)).toEqual(['一起走吧', '好。']);
    expect(readSARSimulationState().runs[0].interactionsUsed).toBe(1);
    expect(input().value).toBe('');
});

it('发送后离开，后台推演成功：回来时输入框是空的，那句话不会再发一次', async () => {
    let finish!: (value: any) => void;
    vi.mocked(safeFetchJson).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    localStorage.setItem(SAR_SIMULATION_STORAGE_KEY, JSON.stringify({ version: 2, cards: [card], runs: [{ ...run, id: 'left-run' }] }));
    await mount();
    await type('去看海');
    await click('[aria-label=发送]');
    await leave();
    await act(async () => finish(scene('走。')));
    await settle();
    await mount();
    expect(host.textContent).toContain('走。');
    expect(input().value).toBe('');
});

it('推演时退回身份卡，完成后进度跟着更新，再进入能接着发送', async () => {
    let finish!: (value: any) => void;
    vi.mocked(safeFetchJson).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(scene('第二幕。'));
    localStorage.setItem(SAR_SIMULATION_STORAGE_KEY, JSON.stringify({ version: 2, cards: [card], runs: [{ ...run, id: 'cabinet-run' }] }));
    await openCabinet();
    await press('异界中');
    await press('继续');
    await type('去看海');
    await click('[aria-label=发送]');
    await press('返回身份卡');
    await act(async () => finish(scene('第一幕。')));
    await settle();
    expect(host.textContent).toMatch(/1\s*\/\s*50/);
    await press('继续');
    await type('再走一段');
    await click('[aria-label=发送]');
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(host.textContent).toContain('第二幕。');
    expect(readSARSimulationState().runs[0].interactionsUsed).toBe(2);
});

it('重写角色随笔时返回柜子，完成后点开是新随笔', async () => {
    const note = { id: 'note', actorId: 'c', actorName: '角色', targetName: '小明', title: '事故', variantTitle: '旅人', storyTitle: '雪国', highlight: '一句', story: '经过', notes: '旧随笔', createdAt: 1 };
    const id = await DB.saveMessage({ charId: 'c', role: 'assistant', type: 'vr_card', content: '异界经过\n随笔：旧随笔\n高光：一句', metadata: { vrCard: true, room: 'sar', sarCabinetNote: note } } as any);
    let finish!: (value: any) => void;
    vi.mocked(safeFetchJson).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await openCabinet();
    await press('角色的随笔');
    await press('事故');
    await press('重新生成随笔');
    await press('重新生成');
    await press('返回异界史册');
    await act(async () => finish({ choices: [{ message: { content: '新随笔'.repeat(20) } }] }));
    await settle();
    expect((await DB.getMessageById(id))!.metadata.sarCabinetNote.notes).toContain('新随笔');
    await settle(); // 列表的重读在上一轮 act 收尾时才开始
    await press('事故');
    expect(host.textContent).toContain('新随笔');
    expect(host.textContent).not.toContain('旧随笔');
});
