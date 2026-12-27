// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SARAssemblyCabinetOverlay } from '../../apps/vrWorld/SARAssemblyCabinet';
import * as documents from '../localDocuments';
import * as simulation from './sarSimulation';

const fullStorage = vi.hoisted(() => ({ on: true }));
vi.mock('./sarSimulation', async original => {
    const actual = await original<typeof simulation>();
    return { ...actual, forgeSARIdentityCard: vi.fn(), saveSARIdentityCard: vi.fn((card: any) => {
        if (fullStorage.on) throw new Error('存储空间不足');
        return actual.saveSARIdentityCard(card);
    }) };
});
vi.mock('./sarGacha', async original => {
    const actual = await original<typeof import('./sarGacha')>();
    return { ...actual, readSARGachaState: () => ({ collection: { [actual.getSARModules('variant')[0].id]: 1, [actual.getSARModules('story')[0].id]: 1 } }) };
});
vi.mock('../../apps/vrWorld/SARFacilityGuide', () => ({ SARFacilityGuide: () => null }));

const text = (value: string) => value;
const card = { id: 'forged', charId: 'c', charName: '角色', variantId: 'variant-01', storyId: 'story-01', createdAt: 1, updatedAt: 1, profile: { title: '雪国来信', logline: '', identity: text('旅人'), lifePatch: '', relationship: '', steelSeal: '', patchCost: '', behaviorShift: '', openingScene: '开场', openingLine: '你来了' } } as any;
let host: HTMLElement, root: Root;
const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r)); });
const mount = async () => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    await act(async () => root.render(React.createElement(SARAssemblyCabinetOverlay, {
        onClose: () => {}, characters: [{ id: 'c', name: '角色', avatar: '' }] as any, apiConfig: {} as any, userProfile: { name: '小明' } as any, groups: [],
    })));
    await settle();
};
const leave = () => act(async () => { root.unmount(); host.remove(); });
const click = async (label: string) => {
    const button = [...host.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent || '').includes(label));
    expect(button, label).toBeTruthy();
    await act(async () => button!.click());
    await settle();
};

beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.spyOn(documents, 'flushLocalDocuments').mockResolvedValue(undefined as any); });
afterEach(async () => { await leave(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('离开后铸造成功却没存上：回来能看到这张身份卡和原因，存储恢复后收进史册', async () => {
    let fail!: () => void;
    vi.mocked(simulation.forgeSARIdentityCard).mockImplementation(() => new Promise((_, reject) => {
        fail = () => reject(new simulation.SARIdentitySaveError(card, new Error('存储空间不足')));
    }));
    await mount();
    await click('铸造');
    for (const pool of ['VARIANT SLOT', 'STORY SLOT']) {
        await act(async () => [...host.querySelectorAll<HTMLButtonElement>('.sarc-socket')].find(b => b.textContent!.includes(pool.split(' ')[0]) || b === host.querySelectorAll('.sarc-socket')[pool.startsWith('V') ? 0 : 1])!.click());
        await settle();
        await act(async () => host.querySelector<HTMLButtonElement>('.sarc-picker__list button')!.click());
        await settle();
    }
    await click('铸造异世界异格');
    expect(simulation.forgeSARIdentityCard).toHaveBeenCalledTimes(1);
    await leave();
    await act(async () => fail());
    await settle();

    await mount();
    expect(host.textContent).toContain('雪国来信');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('存储空间不足');
    await leave();

    fullStorage.on = false;
    await mount();
    expect(simulation.readSARSimulationState().cards.map(c => c.id)).toEqual(['forged']);
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(simulation.forgeSARIdentityCard).toHaveBeenCalledTimes(1);
});
