// @vitest-environment jsdom
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect, it, vi} from 'vitest';
import DesktopPetApp from '../../apps/DesktopPetApp';
import {PetRaising} from '../../components/desktopPet/PetRaising';
import {emptyPets, togglePet} from './state';
import {BUILTIN_SULLY_ID} from '../sullyIdentity';

const runtime = vi.hoisted(() => ({
    createSullyProject: vi.fn(() => ({figure: {body: '01'}})),
    exportPetThumbnail: vi.fn(),
    mountVectorPet: vi.fn(async () => ({play: vi.fn(), setTalking: vi.fn(), dispose: vi.fn()})),
}));
const people = [
    {id: 'a', name: '梨', avatar: 'avatar.png', description: '', systemPrompt: '', memories: []},
    {id: BUILTIN_SULLY_ID, name: 'Sully', avatar: 'fallback.png', description: '', systemPrompt: '', memories: []},
    {get id() { return 'off-duty'; }, name: '花', avatar: '', description: '', systemPrompt: '', memories: []},
];
let state = emptyPets();
vi.mock('../../context/OSContext', () => ({useOS: () => ({characters: people, addToast: vi.fn()})}));
vi.mock('./store', () => ({
    usePets: () => ({state}), usePetSettlement: vi.fn(), usePetBackdrop: () => null,
}));
vi.mock('./runtime', async original => ({...await original<typeof import('./runtime')>(), loadPetRuntime: async () => runtime}));

it('阵容和照顾不等默认缩略图出图，缩略图就绪也不重装正在播放的角色', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div'), root = createRoot(host);
    let finish!: (src: string) => void;
    runtime.exportPetThumbnail.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const render = () => act(async () => root.render(createElement(DesktopPetApp)));
    try {
        togglePet(state, 'a');
        await render();
        expect(host.querySelector('.pet-tide-actor')).toBeTruthy();
        expect(runtime.createSullyProject).not.toHaveBeenCalled();
        expect(runtime.exportPetThumbnail).not.toHaveBeenCalled();
        state = emptyPets();
        togglePet(state, BUILTIN_SULLY_ID);
        await render();
        expect(runtime.exportPetThumbnail).toHaveBeenCalledOnce();
        expect(runtime.mountVectorPet).toHaveBeenCalledOnce();
        await act(async () => host.querySelectorAll<HTMLButtonElement>('nav button')[1].click());
        expect(host.querySelector('.pet-care-figure')).toBeTruthy();
        expect(runtime.mountVectorPet).toHaveBeenCalledTimes(2);
        await act(async () => finish('preview.png'));
        expect(host.querySelector('.companion-face img')?.getAttribute('src')).toBe('preview.png');
        expect(runtime.mountVectorPet).toHaveBeenCalledTimes(2);
        await act(async () => host.querySelectorAll<HTMLButtonElement>('nav button')[0].click());
        expect(host.querySelector('.pet-tide-slot img')?.getAttribute('src')).toBe('preview.png');
        expect(runtime.exportPetThumbnail).toHaveBeenCalledOnce();
    } finally {
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});

it('照顾页只在挑选旅伴时查找其他出勤角色', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div'), root = createRoot(host);
    const outing = emptyPets();
    togglePet(outing, people[0].id);
    togglePet(outing, people[1].id);
    const offDuty = vi.spyOn(people[2], 'id', 'get');
    try {
        const props = {state: outing, char: people[0]};
        act(() => root.render(createElement('div', {},
            createElement(PetRaising, {...props, section: 'growth'}),
            createElement(PetRaising, {...props, section: 'outing'}),
        )));
        expect(offDuty).not.toHaveBeenCalled();
        act(() => [...host.querySelectorAll('button')].find(b => b.textContent === '旅行')!.click());
        expect(offDuty).toHaveBeenCalled();
        offDuty.mockClear();
        act(() => host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
        expect(offDuty).not.toHaveBeenCalled();
    } finally {
        offDuty.mockRestore();
        act(() => root.unmount());
        vi.unstubAllGlobals();
    }
});
