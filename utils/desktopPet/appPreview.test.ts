// @vitest-environment jsdom
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect, it, vi} from 'vitest';
import DesktopPetApp from '../../apps/DesktopPetApp';
import {PetRaising} from '../../components/desktopPet/PetRaising';
import {emptyPets, togglePet} from './state';
import {BUILTIN_SULLY_ID} from '../sullyIdentity';
import {SELF_PET_ID,withSelfPet} from './self';
import {filterPetRoster} from './rosterFilter';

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
const userProfile={name:'小橙',avatar:'mine.png',bio:''};
vi.mock('../../context/OSContext', () => ({useOS: () => ({characters: people, userProfile, addToast: vi.fn()})}));
vi.mock('./store', () => ({
    usePets: () => ({state}), usePetSettlement: vi.fn(), usePetBackdrop: () => null,
    changePets: async (fn:(s:typeof state)=>void) => {fn(state);state={...state};},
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

it('自己只出现在桌宠名册，可与现有角色同台，选中后直接捏人，不借用其他角色的资料', async () => {
    const profile={...userProfile,bio:'私人简介',perCharAvatars:{a:'private-avatar.png'}};
    state=emptyPets();
    togglePet(state,'a');
    const cast=withSelfPet(people,profile);
    expect(cast[0]).toBe(people[0]);
    const me=filterPetRoster(cast,[],state)[0];
    expect(me).toMatchObject({id:SELF_PET_ID,name:profile.name,avatar:'mine.png',description:'',systemPrompt:''});
    expect(filterPetRoster(cast,[],state,{query:'自己 小橙'})).toEqual([me]);
    expect(withSelfPet([],profile)).toEqual([me]);
    expect(people.some(c=>c.id===SELF_PET_ID)).toBe(false);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    const host=document.createElement('div'), root=createRoot(host);
    const render=()=>act(async()=>root.render(createElement(DesktopPetApp)));
    try {
        await render();
        await act(async()=>host.querySelectorAll<HTMLButtonElement>('.pet-tide-slot')[1].click());
        const row=host.querySelector('.pet-row')!;
        expect(row.textContent).toContain('自己 · 小橙');
        await act(async()=>row.querySelector('button')!.click());
        await render();
        expect(state.active).toEqual(['a',SELF_PET_ID]);
        expect(state.primaryId).toBe(SELF_PET_ID);
        expect(host.querySelector('.pet-tide-panel')?.textContent).toContain('小橙 · 自己');
        expect(host.querySelector('[aria-label="造型室"]')).toBeTruthy();
        await act(async()=>host.querySelectorAll<HTMLButtonElement>('nav button')[1].click());
        expect(host.querySelector('[aria-label="小橙的状态"]')).toBeTruthy();
    } finally {
        act(()=>root.unmount());
        vi.unstubAllGlobals();
    }
});
