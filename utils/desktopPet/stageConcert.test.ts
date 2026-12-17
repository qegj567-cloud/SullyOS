// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import Stage from '../../components/desktopPet/DesktopPetStage';
import {SongClockContext} from '../../context/MusicContext';
import {depart,settleOuting} from './raising';
import {emptyPets,togglePet} from './state';
import type {PetPlayer} from './runtime';

const os=vi.hoisted(()=>({
    activeApp:'chat',isLocked:false,
    characters:['a','b','c'].map(id=>({id,name:id,chibiStudio:{vectorPet:{project:{figure:{body:'01'}}}}})),
}));
vi.mock('../../context/OSContext',()=>({useOS:()=>os}));
vi.mock('./store',()=>({changePets:vi.fn(),usePetSettlement:vi.fn()}));
vi.mock('./runtime',async original=>({...await original<typeof import('./runtime')>(),
    loadPetRuntime:async()=>({
        listPetActions:async()=>[{id:'wave',label:'打招呼',count:1,duration:1}],
        mountVectorPet:async(host:HTMLElement):Promise<PetPlayer>=>({
            play(motion,_dir,_stride,_end,song){
                host.dataset.motion=motion;
                song?.();
                return true;
            },
            setTalking(){},dispose(){},
        }),
    }),
}));

const [a,b,c]=os.characters;
let host:HTMLElement,root:ReturnType<typeof createRoot>;
beforeEach(()=>{
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener(){},removeEventListener(){}}));
    vi.stubGlobal('ResizeObserver',class {observe(){} unobserve(){} disconnect(){}});
    os.isLocked=false;
    host=document.body.appendChild(document.createElement('div'));
    root=createRoot(host);
});
afterEach(()=>{
    act(()=>root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

function stage(...ids:string[]){
    const state=emptyPets();
    state.enabled=true;
    ids.forEach(id=>togglePet(state,id));
    const clock={track:1,playing:true,time:()=>1,duration:20,lyric:[{t:0,text:'海风吹过'}],partners:['c']};
    async function render(){
        const mounting=!host.firstChild;
        await act(async()=>root.render(createElement(SongClockContext.Provider,{value:{...clock}},
            createElement(Stage,{state:structuredClone(state)}))));
        if(mounting)act(()=>{vi.advanceTimersByTime(4000);}); // 等出勤问候结束
    }
    return {state,clock,render};
}

const actor=(id:string)=>host.querySelector('[aria-label="'+id+'的桌宠菜单"]')!.closest('.pet-at')!;
function expectLead(id?:string){
    for(const selector of ['[data-motion="sing"]','.pet-lyric']){
        const nodes=host.querySelectorAll(selector);
        expect(nodes).toHaveLength(id?1:0);
        if(id)expect(nodes[0].closest('.pet-at')).toBe(actor(id));
    }
    if(id)expect(actor(id).querySelector('.pet-lyric')?.textContent).toBe('海风吹过');
}
function growth(id:string){
    act(()=>actor(id).querySelector<HTMLButtonElement>('.pet-actor')!.click());
    const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(el=>el.textContent===text);
    act(()=>button('成长')!.click());
    return button;
}

it('唯一主唱出发后仍坐在纸船上跟唱，锁屏和打字暂停，归队后收船继续唱',async()=>{
    const {state,render}=stage('a');
    await render();
    expectLead('a');
    depart(state,a,'travel');
    await render();
    expectLead('a');
    expect(actor('a').querySelector('.skiff-sail')).not.toBeNull();
    expect(actor('a').querySelector('.skiff-bow')).not.toBeNull();
    os.isLocked=true;
    await render();
    expectLead();
    os.isLocked=false;
    await render();
    expectLead('a');
    const input=host.appendChild(document.createElement('textarea'));
    act(()=>input.focus());
    expectLead();
    await act(async()=>input.blur());
    expectLead('a');
    settleOuting(state,a.id,state.pets.a.outing!.ends);
    await render();
    expectLead('a');
    expect(host.querySelector('.skiff-sail,.skiff-bow')).toBeNull();
});

it('结伴旅行可在成长里指定旅伴主唱，单独贴边后由未旅行的伙伴接唱，切歌恢复自动选择',async()=>{
    const {state,clock,render}=stage('a','b','c');
    depart(state,a,'travel',0,b);
    await render();
    expectLead('c');
    const button=growth('b');
    act(()=>button('让 TA 主唱')!.click());
    expectLead('b');
    expect(actor('b').querySelector('.skiff-bow')).not.toBeNull();
    state.pets.b.peek=true;
    await render();
    expectLead('c');
    delete state.pets.b.peek;
    clock.track++;
    clock.partners=['a'];
    await render();
    expectLead('a');
});

it('打工和进修仍不可指定主唱，旧任务也不参与自动跟唱',async()=>{
    const {state,render}=stage('a','b','c');
    depart(state,a,'work');
    depart(state,b,'study');
    state.pets.c.task={kind:'stroll',name:c.name,ends:state.pets.a.outing!.ends};
    await render();
    expectLead();
    for(const id of ['a','b']){
        const button=growth(id);
        expect(button('让 TA 主唱')).toBeUndefined();
        act(()=>host.querySelector<HTMLButtonElement>('[aria-label="收起快捷操作"]')!.click());
    }
});
