// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import Stage from '../../components/desktopPet/DesktopPetStage';
import {emptyPets,togglePet} from './state';
import {changePets} from './store';
import type {PetPlayer} from './runtime';

const {play,os}=vi.hoisted(()=>({
    play:vi.fn<PetPlayer['play']>(),
    os:{activeApp:'chat',isLocked:false,characters:[{id:'a',name:'a',chibiStudio:{vectorPet:{project:{figure:{body:'01'}}}}}]},
}));
vi.mock('../../context/OSContext',()=>({useOS:()=>os}));
vi.mock('./store',()=>({changePets:vi.fn(async()=>{}),usePetSettlement:vi.fn()}));
vi.mock('./runtime',async original=>({...await original<typeof import('./runtime')>(),
    loadPetRuntime:async()=>({
        listPetActions:async()=>[],
        mountVectorPet:async(host:HTMLElement):Promise<PetPlayer>=>{
            host.innerHTML='<svg data-puppet data-ground=".93"></svg>';
            return {play,setTalking(){},dispose(){}};
        },
    }),
}));

let shell:HTMLElement,root:ReturnType<typeof createRoot>;
const subscribe=vi.fn();
let resize:(width:number,height:number)=>void;
beforeEach(()=>{
    os.activeApp='chat';
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}));
    vi.stubGlobal('ResizeObserver',class {
        constructor(private callback:(entries:unknown[])=>void){}
        observe(target:Element){
            if(!target.matches('.sully-chat-inputbar'))return;
            subscribe();
            resize=(inlineSize,blockSize)=>this.callback([{target,borderBoxSize:[{inlineSize,blockSize}]}]);
        }
        unobserve(){}
        disconnect(){}
    });
    play.mockImplementation(()=>true);
    shell=document.body.appendChild(document.createElement('div'));
    shell.className='sully-phone-shell';
    shell.innerHTML='<div data-app-entered="chat"><div class="sully-chat-inputbar"><textarea></textarea></div></div>';
    root=createRoot(shell.appendChild(document.createElement('div')));
});
afterEach(()=>{
    act(()=>root.unmount());
    shell.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
});

async function stage(){
    const state=emptyPets();
    shell.querySelector<HTMLElement>('[data-app-entered]')!.dataset.appEntered=os.activeApp;
    state.enabled=true;
    state.scalePx=100;
    togglePet(state,'a');
    const bar=shell.querySelector<HTMLElement>('.sully-chat-inputbar')!;
    const barRect=vi.fn(()=>new DOMRect(0,600,405,105));
    bar.getBoundingClientRect=barRect;
    const render=()=>act(async()=>root.render(createElement(Stage,{state:structuredClone(state)})));
    await render();
    act(()=>{vi.advanceTimersByTime(4000);}); // 完成初次问候
    play.mockClear();
    const travel=shell.querySelector<HTMLElement>('.pet-travel')!;
    Object.defineProperties(travel,{clientWidth:{value:405},clientHeight:{value:705}});
    const field=vi.fn(()=>new DOMRect(0,0,405,705));
    travel.getBoundingClientRect=field;
    const actor=travel.querySelector<HTMLElement>('.pet-at')!;
    const button=actor.querySelector<HTMLButtonElement>('button.pet-actor')!;
    button.getBoundingClientRect=actor.getBoundingClientRect=()=>new DOMRect(120,260,80,140);
    button.setPointerCapture=vi.fn();
    const pointer=(type:string,y:number)=>act(()=>{
        button.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1,button:0,isPrimary:true,clientX:160,clientY:y}));
    });
    return {state,render,actor,travel,barRect,field,pointer};
}

it.each(['chat','group_chat'])('%s 只手动停靠，输入、收起、重新聚焦都不会挪走伙伴或中断落地',async app=>{
    os.activeApp=app;
    const {state,render,actor,travel,field,barRect,pointer}=await stage();
    expect(travel.getAttribute('data-tw-static')).toBe('');
    expect(travel.parentElement?.getAttribute('data-tw-static')).toBe('self');
    const input=shell.querySelector('textarea')!;
    input.value='草稿';
    const origin=actor.style.top;
    act(()=>input.focus());
    expect(actor.dataset.ledge).toBeUndefined();
    expect(actor.style.top).toBe(origin);
    expect(play).not.toHaveBeenCalled();
    expect(field).not.toHaveBeenCalled();
    expect(barRect).not.toHaveBeenCalled();
    pointer('pointerdown',310);
    pointer('pointermove',540);
    pointer('pointerup',620);
    expect(actor.dataset.ledge).toBe('bottom');
    vi.mocked(changePets).mock.calls[0][0](state);
    await render();
    await act(async()=>input.blur());
    expect(actor.dataset.ledge).toBe('bottom');
    act(()=>input.focus());
    expect(actor.dataset.ledge).toBe('bottom');
    field.mockClear();
    barRect.mockClear();
    const top=()=>parseFloat(actor.style.getPropertyValue('--ledge-top'));
    const initial=top();
    act(()=>resize(405,105)); // 首次 observe 会回报已经同步读过的尺寸
    await render();
    await act(async()=>{await vi.advanceTimersByTimeAsync(50);});
    expect(subscribe).toHaveBeenCalledOnce();
    expect(field).not.toHaveBeenCalled();
    expect(barRect).not.toHaveBeenCalled();
    barRect.mockReturnValue(new DOMRect(0,500,405,205));
    act(()=>resize(405,205));
    expect(top()).toBeCloseTo(initial-100);
    actor.querySelector('svg[data-puppet]')!.setAttribute('data-ledge','.45');
    await act(async()=>{await vi.advanceTimersByTimeAsync(50);});
    expect(top()).toBeGreaterThan(initial-100);
    // A replay calls onPoseReady before the pending SVG mutations are delivered.
    play.mockImplementationOnce(()=>{
        actor.querySelector('svg[data-puppet]')!.setAttribute('data-ledge','.55');
        return true;
    });
    barRect.mockClear();
    pointer('pointerdown',310);
    pointer('pointerup',310);
    await act(async()=>{await vi.advanceTimersByTimeAsync(50);});
    expect(barRect).toHaveBeenCalledOnce();
    pointer('pointerdown',310);
    pointer('pointermove',240);
    pointer('pointerup',200);
    expect(actor.dataset.ledge).toBeUndefined();
    expect(actor.hasAttribute('data-on-surface')).toBe(false);
    expect(input).toBe(document.activeElement);
    expect(input.value).toBe('草稿');
    vi.mocked(changePets).mock.calls[1][0](state);
    expect(state.pets.a.y).toBeLessThan(1);
    await render();
    const placed=actor.style.top;
    await act(async()=>input.blur());
    act(()=>input.focus());
    expect(play.mock.calls.at(-1)?.[0]).toBe('release');
    expect(actor.dataset.ledge).toBeUndefined();
    expect(actor.style.top).toBe(placed);
    expect(changePets).toHaveBeenCalledTimes(2);
});

it('拖到底栏后存档回读不重新订阅输入栏，重复落库也不重测',async()=>{
    const {actor,state,barRect,render,pointer}=await stage();
    pointer('pointerdown',310);
    pointer('pointermove',540);
    pointer('pointerup',620);
    expect(actor.dataset.ledge).toBe('bottom');
    expect(subscribe).toHaveBeenCalledOnce();
    barRect.mockClear();
    vi.mocked(changePets).mock.calls[0][0](state);
    await render();
    await render();
    await act(async()=>{await vi.advanceTimersByTimeAsync(50);});
    expect(barRect).not.toHaveBeenCalled();
    expect(subscribe).toHaveBeenCalledOnce();
});

it.each([false,true])('拎起和放下时只在松手检查一次底栏，落地由播放器结束一次，快速甩放及回退 %s',async quick=>{
    const {field,barRect,render,pointer,state}=await stage();
    if(quick)play.mockImplementation(motion=>motion!=='release');
    pointer('pointerdown',310);
    field.mockClear();
    if(!quick)pointer('pointermove',275);
    expect(field).not.toHaveBeenCalled();
    expect(barRect).not.toHaveBeenCalled();
    pointer('pointerup',345);
    vi.mocked(changePets).mock.calls[0][0](state);
    await render();
    const landing=play.mock.calls.find(([motion])=>motion==='release');
    expect(landing?.[3]).toBeTypeOf('function');
    if(!quick)act(()=>landing![3]!());
    act(()=>{vi.advanceTimersByTime(4000);});
    expect(play.mock.calls.map(([motion])=>motion)).toEqual(quick?['release','idle']:['lift','release','idle']);
    expect(barRect).toHaveBeenCalledOnce();
    expect(field).toHaveBeenCalledOnce();
    expect(subscribe).not.toHaveBeenCalled();
});
