// @vitest-environment jsdom
import {act,createElement,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import DesktopPetApp from '../../apps/DesktopPetApp';
import {emptyPets,togglePet,type PetState} from './state';
import {changePets} from './store';
import {EAT_MS,JUMP_MS} from './interaction';

const addToast=vi.fn(),play=vi.fn();
const characters=[{id:'a',name:'梨',avatar:'a.png',chibiStudio:{
    vectorPet:{project:{figure:{body:'01'}},updatedAt:1},
}},{id:'b',name:'枣',avatar:'b.png'}];
const userProfile={name:'我',avatar:'mine.png'};
vi.mock('../../context/OSContext',()=>({useOS:()=>({characters,userProfile,addToast})}));
// Leave the real app, raising controls, state mutations and PetFigure in place.
// The player boundary records the commands the live vector would receive.
vi.mock('./runtime',async original=>({
    ...await original<typeof import('./runtime')>(),
    loadPetRuntime:async()=>({mountVectorPet:async()=>({play,setTalking:vi.fn(),dispose:vi.fn()})}),
}));

let state:PetState;
const listeners=new Set<()=>void>();
function subscribe(notify:()=>void){
    listeners.add(notify);
    return ()=>{listeners.delete(notify);};
}
function updatePets(write:(s:PetState)=>void){
    const next=structuredClone(state);
    write(next);
    state=next;
    for(const notify of listeners)notify();
}
vi.mock('./store',()=>({
    usePets:()=>({state:useSyncExternalStore(subscribe,()=>state)}),
    usePetSettlement:vi.fn(),usePetBackdrop:()=>null,
    changePets:vi.fn(async (write:(s:PetState)=>void)=>updatePets(write)),
}));

let host:HTMLElement,root:ReturnType<typeof createRoot>;
beforeEach(async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.useFakeTimers();
    vi.spyOn(performance,'now').mockImplementation(()=>Date.now());
    vi.spyOn(await import('./actions'),'petEvent').mockImplementation(()=>{});
    state=emptyPets();
    togglePet(state,'a');
    state.corpora={a:{pout:['脸扁了'],wake:['我醒啦']}};
    host=document.createElement('div');
    root=createRoot(host);
    await act(async()=>root.render(createElement(DesktopPetApp)));
});
afterEach(()=>{
    act(()=>root.unmount());
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

const lastMotion=()=>play.mock.calls.at(-1)?.[0];
const advance=(ms:number)=>act(()=>{vi.advanceTimersByTime(ms);});
const click=(selector:string,text:string)=>act(async()=>{
    const target=[...host.querySelectorAll<HTMLButtonElement>(selector)].find(b=>b.textContent?.includes(text))!;
    target.click();
});
function delayNextWrite(){
    let resume!:()=>void;
    const gate=new Promise<void>(resolve=>{resume=resolve;});
    vi.mocked(changePets).mockImplementationOnce(async update=>{await gate;updatePets(update);});
    return ()=>act(async()=>resume());
}
async function switchCare(name:string){
    await click('.companion-switch','');
    await click('.companion-list button',name);
}
function press(heldMs=0){
    const actor=host.querySelector<HTMLButtonElement>('.pet-tide-actor')!;
    actor.setPointerCapture=vi.fn();
    const send=(kind:string)=>act(()=>{
        actor.dispatchEvent(new PointerEvent(kind,{pointerId:3,pointerType:'touch',button:0,isPrimary:true,bubbles:true}));
    });
    send('pointerdown');
    if(heldMs)advance(heldMs);
    send('pointerup');
}

it('阵容轻触按次数回应，只有连续三下炸毛，继续戳不重播',()=>{
    press();press();
    expect(lastMotion()).toBe('touch');
    advance(1300);
    press();
    expect(lastMotion()).toBe('touch');
    press();press();
    expect(lastMotion()).toBe('pout');
    expect(addToast).toHaveBeenCalledWith('梨 · 脸扁了','info');
    press();
    expect(lastMotion()).toBe('pout');
    expect(addToast).toHaveBeenCalledOnce();
    advance(3000);
    expect(lastMotion()).toBe('idle');
});

it('长按阵容点播打盹，点醒优先于连戳，睡醒使用自己的台词',async()=>{
    press();press();press(510);
    await click('.pet-tide-tricks button','打盹');
    expect(lastMotion()).toBe('sleepy');
    press();
    expect(lastMotion()).toBe('happy');
    expect(addToast).toHaveBeenCalledWith('梨 · 我醒啦','info');
    press();
    expect(lastMotion()).toBe('touch');
    expect(addToast).toHaveBeenCalledOnce();
});

it('照顾页投喂成功后吃完再跳，收好点心，只记一次喂食',async()=>{
    await click('nav button','照顾');
    await click('.pet-snacks button','口袋饼干');
    expect(lastMotion()).toBe('eat');
    expect(host.querySelector('.pet-care-figure .pet-fx-snack')).toBeTruthy();
    advance(EAT_MS-1);
    expect(lastMotion()).toBe('eat');
    advance(1);
    expect(lastMotion()).toBe('jump');
    expect(host.querySelector('.pet-fx-snack')).toBeNull();
    advance(JUMP_MS);
    expect(lastMotion()).toBe('idle');
    expect(state.journal.map(e=>e.trigger)).toEqual(['snack']);
});

it('保存失败不庆祝，进食中离开照顾页也不会在阵容补跳',async()=>{
    await click('nav button','照顾');
    vi.mocked(changePets).mockRejectedValueOnce(new Error('保存失败'));
    await click('.pet-snacks button','口袋饼干');
    expect(addToast).toHaveBeenCalledWith('保存失败','error');
    expect(lastMotion()).toBe('idle');
    expect(state.journal).toHaveLength(0);
    await click('.pet-snacks button','口袋饼干');
    expect(lastMotion()).toBe('eat');
    await click('nav button','阵容');
    advance(EAT_MS+JUMP_MS);
    expect(play.mock.calls.map(([motion])=>motion)).not.toContain('jump');
});

it.each(['切页','切换伙伴'])('投喂未写完就%s再回来，仍然记账但不补播',async action=>{
    await act(async()=>{await changePets(s=>{togglePet(s,'b');s.primaryId='a';});});
    await click('nav button','照顾');
    const finish=delayNextWrite();
    await click('.pet-snacks button','口袋饼干');
    if(action==='切页'){
        await click('nav button','阵容');
        await click('nav button','照顾');
    }else{
        await switchCare('枣');
        await switchCare('梨');
    }
    await finish();
    expect(state.journal.map(e=>e.trigger)).toEqual(['snack']);
    expect(state.pets.a.satiety).toBe(79);
    expect(state.pets.b.satiety).toBe(75);
    advance(EAT_MS+JUMP_MS);
    expect(play.mock.calls.map(([motion])=>motion)).not.toContain('eat');
    expect(play.mock.calls.map(([motion])=>motion)).not.toContain('jump');
    expect(addToast).not.toHaveBeenCalled();
});

it('快速选回原来的主宠，较早的切换请求不能抢回选择',async()=>{
    await act(async()=>{await changePets(s=>{togglePet(s,'b');s.primaryId='a';});});
    await click('nav button','照顾');
    const finish=delayNextWrite();
    await switchCare('枣');
    await switchCare('梨');
    await finish();
    expect(state.primaryId).toBe('a');
    expect(host.querySelector('[aria-label="梨的状态"]')).toBeTruthy();
});

it.each(['打工','学习'])('照顾页开始%s后两页都敲键，互动结束回到电脑前',async label=>{
    await click('nav button','照顾');
    await click('.tide-care-outing .pet-paper-buttons button',label);
    await click('.tide-care-outing .pet-paper-row',label==='打工'?'便利店打工':'料理与手作课');
    expect(state.pets.a.outing?.kind).toBe(label==='打工'?'work':'study');
    expect(lastMotion()).toBe('study');
    expect(host.querySelector('.pet-care-figure .pet-fx-task-badge')).toBeTruthy();
    await click('.pet-snacks button','口袋饼干');
    advance(EAT_MS);
    expect(lastMotion()).toBe('jump');
    advance(JUMP_MS);
    expect(lastMotion()).toBe('study');
    await click('nav button','阵容');
    expect(lastMotion()).toBe('study');
    expect(host.querySelector('.pet-tide-actor .pet-fx-task-badge')).toBeTruthy();
    press();
    expect(lastMotion()).toBe('touch');
    advance(900);
    expect(lastMotion()).toBe('study');
});

it('旧存档中的打工任务也保留电脑动作',async()=>{
    await act(async()=>{await changePets(s=>{s.pets.a.task={kind:'work',name:characters[0].name,ends:Date.now()+900_000};});});
    expect(lastMotion()).toBe('study');
    await click('nav button','照顾');
    expect(lastMotion()).toBe('study');
});
