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

async function mountLineup(){
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    runtime.exportPetThumbnail.mockResolvedValue('preview.png');
    state=emptyPets();
    for(const id of ['a',SELF_PET_ID,'off-duty'])togglePet(state,id);
    state.enabled=true;
    const host=document.createElement('div'),root=createRoot(host);
    const render=()=>act(async()=>root.render(createElement(DesktopPetApp)));
    const slot=(i:number)=>host.querySelectorAll<HTMLButtonElement>('.pet-tide-slot')[i];
    const click=(button:HTMLButtonElement|HTMLInputElement)=>act(async()=>button.click());
    const confirm=(label='挑选伙伴')=>click([...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(b=>b.textContent===label)!);
    const row=(name:string)=>[...host.querySelectorAll('.pet-row')].find(r=>r.textContent?.includes(name))!.querySelector('button')!;
    const event=vi.spyOn(await import('./actions'),'petEvent').mockImplementation(()=>{});
    await render();
    return {host,render,slot,click,confirm,row,event,close(){
        act(()=>root.unmount());
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    }};
}

it('点头像先切主宠，再点询问替换，取消和关名册不换人，换上只改选中位',async()=>{
    const {host,render,slot,click,confirm,row,event,close}=await mountLineup();
    try{
        await click(slot(2));
        await render();
        expect(state.primaryId).toBe('off-duty');
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        const before=structuredClone(state);
        await click(slot(2));
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain('花');
        await confirm('取消');
        expect(state).toEqual(before);
        expect(host.querySelector('.pet-sheet')).toBeNull();
        expect(event).not.toHaveBeenCalled();
        await click(slot(2));
        await confirm();
        expect(host.querySelector('[aria-label="为 3 号位挑选伙伴"]')).toBeTruthy();
        expect(row('花').textContent).toBe('休息');
        expect(row('梨').disabled).toBe(true);
        await click(host.querySelector<HTMLButtonElement>('[aria-label="关闭伙伴名册"]')!);
        expect(state).toEqual(before);
        const swapAt=before.pets['off-duty'].tick+6*60_000;
        vi.spyOn(Date,'now').mockReturnValue(swapAt);
        await click(slot(2));
        await confirm();
        await click(row('Sully'));
        await render();
        expect(state.active).toEqual(['a',SELF_PET_ID,BUILTIN_SULLY_ID]);
        expect(state.primaryId).toBe(BUILTIN_SULLY_ID);
        expect(slot(2).getAttribute('aria-current')).toBe('true');
        expect(state.pets['off-duty']).toEqual({...before.pets['off-duty'],energyClock:{remaining:4*60_000}});
        expect(state.pets[BUILTIN_SULLY_ID].energyClock).toEqual({nextAt:swapAt+10*60_000});
        expect(event.mock.calls).toEqual([['头像换宠'],['头像换宠'],['出勤']]);
    }finally{close();}
});

it('拖动和取消不触发替换，长按未选头像只询问该位，松手不切主宠',async()=>{
    const {slot,confirm,row,click,event,close}=await mountLineup();
    try{
        vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
        const button=slot(0);
        const pointer=(type:string,x=10)=>act(()=>{
            button.dispatchEvent(new PointerEvent(type,{pointerId:1,isPrimary:true,button:0,clientX:x,bubbles:true}));
        });
        const release=()=>act(()=>{
            button.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,isPrimary:true,bubbles:true}));
            button.dispatchEvent(new MouseEvent('click',{detail:1,bubbles:true}));
        });
        for(const kind of ['pointermove','pointercancel','lostpointercapture']){
            pointer('pointerdown');
            pointer(kind,25);
            act(()=>{vi.advanceTimersByTime(600);});
            release();
            expect(document.querySelector('[role="dialog"]')).toBeNull();
            expect(state.primaryId).toBeUndefined();
        }
        pointer('pointerdown');
        expect(button.dispatchEvent(new MouseEvent('contextmenu',{cancelable:true,bubbles:true}))).toBe(false);
        act(()=>{vi.advanceTimersByTime(500);});
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain('梨');
        release();
        expect(state.primaryId).toBeUndefined();
        await confirm();
        expect(row('梨').textContent).toBe('休息');
        await click(row('Sully'));
        expect(state.active).toEqual([BUILTIN_SULLY_ID,SELF_PET_ID,'off-duty']);
        expect(state.primaryId).toBe(BUILTIN_SULLY_ID);
        expect(event.mock.calls).toEqual([['头像换宠'],['出勤']]);
    }finally{close();}
});

it('确认前后阵容发生变化时不换错人，不会让新成员休息，保存失败不计出勤',async()=>{
    const {host,render,slot,click,confirm,row,event,close}=await mountLineup();
    try{
        await click(slot(1));
        state={...state,active:[SELF_PET_ID,'a','off-duty']};
        await render();
        await confirm();
        expect(host.querySelector('.pet-sheet')).toBeNull();
        expect(event).not.toHaveBeenCalled();
        for(const name of ['梨','Sully']){
            await click(slot(1));
            await confirm();
            // IndexedDB has a newer lineup than the open picker.
            const original=state;
            state={...state,active:['a',SELF_PET_ID,'off-duty']};
            await click(row(name));
            expect(state.active).toEqual(['a',SELF_PET_ID,'off-duty']);
            state=original;
            await render();
        }
        await click(slot(1));
        await confirm();
        vi.spyOn(await import('./store'),'changePets').mockRejectedValueOnce(Error('write failed'));
        await click(row('Sully'));
        expect(state.active).toEqual([SELF_PET_ID,'a','off-duty']);
        expect(event.mock.calls).toEqual([['头像换宠'],['头像换宠'],['头像换宠'],['阵容写入失败']]);
    }finally{close();}
});

it('收回与放出只看当前选中的伙伴，写入失败保留原状并只记失败',async()=>{
    const {host,slot,click,render,event,close}=await mountLineup();
    const release=(label:string)=>host.querySelector<HTMLInputElement>(`.pet-tide-release input[aria-label="${label}"]`)!;
    try{
        await click(release('收回桌宠'));
        await render();
        expect(state).toMatchObject({enabled:true,active:['a',SELF_PET_ID,'off-duty'],recalledIds:[SELF_PET_ID]});
        expect(release('放出桌宠').checked).toBe(false);
        expect(host.querySelectorAll('.pet-tide-recalled')).toHaveLength(1);
        expect(slot(1).getAttribute('aria-description')).toContain('已从屏幕收回');
        await click(slot(0));
        await render();
        expect(release('收回桌宠').checked).toBe(true);
        await click(slot(1));
        await render();
        await click(release('放出桌宠'));
        await render();
        expect(state.recalledIds).toBeUndefined();
        expect(host.querySelector('.pet-tide-recalled')).toBeNull();
        vi.spyOn(await import('./store'),'changePets').mockRejectedValueOnce(Error('write failed'));
        await click(release('收回桌宠'));
        await render();
        expect(release('收回桌宠').checked).toBe(true);
        expect(state.recalledIds).toBeUndefined();
        expect(event.mock.calls).toEqual([['收回桌宠'],['启用'],['阵容写入失败']]);
    }finally{close();}
});
