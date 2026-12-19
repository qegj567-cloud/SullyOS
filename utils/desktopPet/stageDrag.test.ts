// @vitest-environment jsdom
import {act,createElement, Profiler} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import Stage from '../../components/desktopPet/DesktopPetStage';
import {emptyPets,togglePet} from './state';
import {changePets} from './store';

const {characters}=vi.hoisted(()=>({characters:['a','b','c'].map(id=>({id,name:id,avatar:'static.png'}))}));
vi.mock('../../context/OSContext',()=>({useOS:()=>({characters,activeApp:'launcher',isLocked:false})}));
vi.mock('./store',()=>({changePets:vi.fn(async()=>{}),usePetSettlement:vi.fn()}));
vi.mock('../../components/desktopPet/PetFigure',()=>({default:()=>null}));

it('拖动只更新目标伙伴，连续移动不重绘舞台，松手用最终坐标，取消不写入',async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
    vi.stubGlobal('onpointerrawupdate',null);
    const frames=new Map<number,FrameRequestCallback>();
    let ticket=0;
    vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{frames.set(++ticket,cb);return ticket;});
    vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id));
    const paint=()=>act(()=>{
        for(const [id,cb] of [...frames]){frames.delete(id);cb(performance.now());}
    });
    const state=emptyPets();
    state.enabled=true;
    state.scalePx=100;
    characters.forEach(c=>togglePet(state,c.id));
    const host=document.createElement('div'),root=createRoot(host);
    const keyboard=document.createElement('input');
    const commits=vi.fn();
    try{
        act(()=>root.render(createElement(Profiler,{id:'stage',onRender:commits},createElement(Stage,{state}))));
        const travel=host.querySelector<HTMLElement>('.pet-travel')!;
        // At 1/2 screen scale the 105px actors have 400 x 600 local pixels to travel.
        Object.defineProperties(travel,{clientWidth:{value:505},clientHeight:{value:705}});
        travel.getBoundingClientRect=()=>new DOMRect(0,0,252.5,352.5);
        const [actor,other]=host.querySelectorAll<HTMLElement>('.pet-at');
        const button=actor.querySelector('button.pet-actor') as HTMLButtonElement;
        button.setPointerCapture=vi.fn();
        const send=(kind:string,x:number,y:number)=>act(()=>{
            button.dispatchEvent(new PointerEvent(kind,{pointerId:1,pointerType:'touch',button:0,isPrimary:true,bubbles:true,clientX:x,clientY:y}));
        });
        send('pointerdown',50,245);
        send('pointermove',60,235);
        expect(actor.classList.contains('dragging')).toBe(true);
        commits.mockClear();
        for(let i=1;i<=50;i++)send('pointermove',60+i,235-i);
        expect(commits.mock.calls.length).toBe(0);
        const displacement=actor.style.transform.match(/-?[\d.]+(?=px)/g)!.map(Number);
        expect(displacement[0]).toBeCloseTo(100);
        expect(displacement[1]).toBeCloseTo(-100);
        expect(other.style.transform).toBe('');
        send('pointermove',145,90);
        expect(actor.querySelector('.pet-balloon.from-right.below')).toBeTruthy();
        send('pointermove',15,160);
        expect(host.querySelector('.pet-edge-hint')).toBeTruthy();
        expect(commits).not.toHaveBeenCalled();
        send('pointerup',140,185);
        expect(actor.style.transform).toBe('');
        // Several raw samples crossing the edge before one paint should
        // compare to the visible position, not the penultimate sample.
        send('pointerdown',140,185);
        send('pointerrawupdate',120,165);
        paint();
        const before=actor.style.transform;
        send('pointerrawupdate',16,176);
        send('pointerrawupdate',9,176);
        expect(frames.size).toBe(1);
        expect(actor.style.transform).toBe(before);
        paint();
        expect(host.querySelector('.pet-edge-hint')).toBeTruthy();
        send('pointerrawupdate',110,160);
        send('pointercancel',110,160);
        expect(frames.size).toBe(0);
        expect(actor.style.transform).toBe('');
        expect(host.querySelector('.pet-edge-hint')).toBeNull();
        expect(changePets).toHaveBeenCalledTimes(1);
        vi.mocked(changePets).mock.calls[0][0](state);
        expect(state.pets.a.x).toBeCloseTo(.59);
        expect(state.pets.a.y).toBeCloseTo(.52);
        expect(state.pets.a.peek).toBe(false);
        send('pointerdown',140,185);
        send('pointermove',115,165);
        send('pointermove',110,160);
        send('pointercancel',110,160);
        expect(actor.style.transform).toBe('');
        send('pointerdown',140,185);
        send('pointerup',140,185);
        document.body.append(keyboard);
        act(()=>keyboard.focus());
        send('pointerdown',140,185);
        send('pointermove',110,160);
        send('pointerup',110,160);
        expect(actor.style.transform).toBe('');
        expect(changePets).toHaveBeenCalledTimes(1);
        await act(async()=>{keyboard.blur();});
        send('pointerdown',140,185);
        send('pointermove',120,165);
        send('pointerup',7,150);
        expect(changePets).toHaveBeenCalledTimes(2);
        vi.mocked(changePets).mock.calls[1][0](state);
        expect(state.pets.a.peek).toBe(true);
        expect(actor.classList.contains('peek')).toBe(true);
        expect(other.classList.contains('peek')).toBe(false);
        expect(host.querySelectorAll('.pet-at.peek')).toHaveLength(1);
        expect(state.pets.a.x).toBe(0);
    }finally{
        act(()=>root.unmount());keyboard.remove();vi.unstubAllGlobals();vi.clearAllMocks();
    }
});
