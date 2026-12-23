// @vitest-environment jsdom
import {act,createElement,Fragment} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import Stage from '../../components/desktopPet/DesktopPetStage';
import {emptyPets,togglePet} from './state';
import {changePets} from './store';
import type {PetPlayer} from './runtime';
import {notifyPetChatReply,usePetChatView} from './chatActivity';

const {play,os}=vi.hoisted(()=>({
    play:vi.fn<PetPlayer['play']>(),
    os:{activeApp:'chat',activeCharacterId:'a',isLocked:false,characters:[{id:'a',name:'a',chibiStudio:{vectorPet:{project:{figure:{body:'01'}}}}}]},
}));
vi.mock('../../context/OSContext',()=>({useOS:()=>os}));
vi.mock('./store',()=>({changePets:vi.fn(async()=>{}),usePetSettlement:vi.fn()}));
vi.mock('./runtime',async original=>({...await original<typeof import('./runtime')>(),
    loadPetRuntime:async()=>({
        listPetActions:async()=>[{id:'wave',label:'打招呼',count:1,duration:2.25},{id:'doze',label:'打盹',count:1,duration:4}],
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
    os.activeCharacterId='a';
    vi.useFakeTimers();
    vi.spyOn(window.performance,'now').mockImplementation(()=>Date.now());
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
    os.characters.splice(1);
    shell.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.restoreAllMocks();
});

function ChatView({id,waiting,messageId}:{id:string;waiting:boolean;messageId?:number}){
    usePetChatView(id,waiting,messageId);
    return null;
}

async function stage(x?:number){
    const state=emptyPets();
    shell.querySelector<HTMLElement>('[data-app-entered]')!.dataset.appEntered=os.activeApp;
    state.enabled=true;
    state.scalePx=100;
    togglePet(state,'a');
    if(x!=null)state.pets.a.x=x;
    const bar=shell.querySelector<HTMLElement>('.sully-chat-inputbar')!;
    const barRect=vi.fn(()=>new DOMRect(0,600,405,105));
    bar.getBoundingClientRect=barRect;
    const render=(waiting=false,messageId?:number)=>act(async()=>root.render(createElement(Fragment,null,
        createElement(ChatView,{id:os.activeCharacterId,waiting,messageId}),
        createElement(Stage,{state:structuredClone(state)}))));
    await render();
    expect(play.mock.calls.map(call=>call[0])).not.toContain('wave');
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

it.each([false,true])('私聊本人等待 → 指向本轮气泡 → 趴着看 → 复位，停靠 %s',async dock=>{
    const {state,render,actor}=await stage();
    if(dock)state.pets.a.y=1;
    const y=state.pets.a.y;
    const list=shell.appendChild(document.createElement('div'));
    list.className='sully-chat-messages';
    list.innerHTML='<div id="chat-msg-42"><div class="sully-chat-message-ai"><span class="sully-chat-message-content"></span></div></div>';
    list.getBoundingClientRect=()=>new DOMRect(0,0,405,600);
    list.querySelector('span')!.getBoundingClientRect=()=>new DOMRect(15,400,100,50);
    await render(true);
    expect(play.mock.calls.at(-1)?.[0]).toBe(dock?'dock:think':'waiting');
    expect(actor.dataset.ledge).toBe(dock?'bottom':undefined);
    act(()=>notifyPetChatReply('a',42));
    await render(false,42);
    expect(play.mock.calls.at(-1)?.slice(0,2)).toEqual([dock?'dock:point':'point',-1]);
    act(()=>{vi.advanceTimersByTime(1900);});
    expect(play.mock.calls.at(-1)?.[0]).toBe('lieBubble');
    expect(actor.dataset.ledge).toBe('lieBubble');
    expect(actor.hasAttribute('data-on-surface')).toBe(true);
    act(()=>{vi.advanceTimersByTime(2900);});
    expect(play.mock.calls.at(-1)?.[0]).toBe(dock?'hideChat':'idle');
    expect(state.pets.a.y).toBe(y);
    expect(changePets).not.toHaveBeenCalled();
});

it('切人、群聊或取消不触发，旧消息不会代替新气泡',async()=>{
    const {render}=await stage();
    os.activeCharacterId='b';
    await render(true);
    act(()=>notifyPetChatReply('b',22));
    await render(false,22);
    os.activeCharacterId='a';
    os.activeApp='group_chat';
    await render(true);
    expect(play).not.toHaveBeenCalled();
    os.activeApp='chat';
    await render(true);
    await render(false);
    act(()=>notifyPetChatReply('a',23));
    await render(false,23);
    expect(play.mock.calls.map(call=>call[0])).toEqual(['waiting','idle']);
});

it('等待接管底栏打盹，滚动到本轮气泡后再指向；拖动会取消趴气泡',async()=>{
    vi.spyOn(Math,'random').mockReturnValue(0);
    const {state,render,pointer}=await stage();
    state.pets.a.y=1;
    state.corpora={a:{sleepy:['困了']}};
    await render();
    act(()=>{vi.advanceTimersByTime(20_000);});
    expect(play.mock.calls.at(-1)?.[0]).toBe('dock:doze');
    const list=shell.appendChild(document.createElement('div'));
    list.className='sully-chat-messages';
    list.innerHTML='<div id="chat-msg-77"><div class="sully-chat-message-ai"><span class="sully-chat-message-content"></span></div></div>';
    list.getBoundingClientRect=()=>new DOMRect(0,0,405,600);
    let top=610;
    list.querySelector('span')!.getBoundingClientRect=()=>new DOMRect(15,top,100,50);
    await render(true);
    expect(play.mock.calls.at(-1)?.[0]).toBe('dock:think');
    expect(shell.textContent).not.toContain('困了');
    act(()=>notifyPetChatReply('a',77));
    await render(false,77);
    top=400;
    act(()=>{vi.advanceTimersByTime(500);});
    expect(play.mock.calls.at(-1)?.[0]).toBe('dock:point');
    pointer('pointerdown',310);pointer('pointermove',230);
    expect(play.mock.calls.at(-1)?.[0]).toBe('lift');
    act(()=>{vi.advanceTimersByTime(4000);});
    expect(play.mock.calls.some(([motion])=>motion==='lieBubble')).toBe(false);
    pointer('pointercancel',230);
});

it('连续三次短按炸毛，隔开不累计，语料来自这只伙伴',async()=>{
    const {state,render,pointer}=await stage();
    state.corpora={a:{pout:['手拿开啦']}};
    await render();
    const tap=()=>{pointer('pointerdown',310);pointer('pointerup',310);};
    tap();tap();
    act(()=>{vi.advanceTimersByTime(1201);});
    tap();
    expect(play.mock.calls.at(-1)?.[0]).toBe('touch');
    tap();tap();tap();
    expect(play.mock.calls.filter(call=>call[0]==='pout')).toHaveLength(1);
    expect(shell.textContent).toContain('手拿开啦');
});

it.each([false,true])('低元气犯困和轻点唤醒能说自己的台词，停靠 %s',async dock=>{
    vi.spyOn(Math,'random').mockReturnValue(0);
    const {state,render,pointer,actor}=await stage();
    if(dock)state.pets.a.y=1;
    state.pets.a.energy=36;
    state.corpora={a:{sleepy:['有点困了'],wake:['我醒啦']}};
    await render();
    act(()=>{vi.advanceTimersByTime(20_000);});
    expect(play.mock.calls.at(-1)?.[0]).toBe(dock?'dock:doze':'doze');
    expect(shell.textContent).toContain('有点困了');
    pointer('pointerdown',310);pointer('pointerup',310);
    expect(shell.textContent).toContain('我醒啦');
    expect(play.mock.calls.at(-1)?.[0]).toBe(dock?'hideChat':'happy');
    expect(actor.hasAttribute('data-peeking')).toBe(dock);
});

it('工作时敲电脑，工作完成后回到桌面伸腰，切回前台可再次触发',async()=>{
    const {state,render}=await stage();
    state.pets.a.task={kind:'work',ends:Date.now()+10_000,name:'a'};
    await render();
    expect(play.mock.calls.at(-1)?.[0]).toBe('study');
    delete state.pets.a.task;
    os.activeApp='launcher';
    await render();
    act(()=>{vi.advanceTimersByTime(50);});
    const stretch=play.mock.calls.at(-1)!;
    expect(stretch[0]).toBe('stretch');
    act(()=>stretch[3]!());
    act(()=>{document.dispatchEvent(new Event('visibilitychange'));vi.advanceTimersByTime(50);});
    expect(play.mock.calls.filter(call=>call[0]==='stretch')).toHaveLength(2);
});

it.each(['mood','satiety'] as const)('动态伙伴 %s 低时也能叹气',async key=>{
    vi.spyOn(Math,'random').mockReturnValue(0);
    const {state,render}=await stage();
    state.pets.a[key]=34;
    await render();
    act(()=>{vi.advanceTimersByTime(20_000);});
    expect(play.mock.calls.at(-1)?.[0]).toBe('sigh');
});

it('没有操作满 90 秒才会在下一轮犯困，期间的点击重新计时',async()=>{
    vi.spyOn(Math,'random').mockReturnValue(0);
    const {state,render}=await stage();
    state.roamMode='stay';
    await render();
    const roll=(ms:number)=>act(()=>{vi.advanceTimersByTime(ms);});
    // The fixture has only the single standing wave. With the previous act
    // excluded, subsequent floor turns retry without a second random choice.
    roll(20_000);
    expect(play.mock.calls.at(-1)?.[0]).toBe('wave');
    roll(2300);
    roll(60_000);
    document.dispatchEvent(new Event('pointerdown'));
    roll(89_000);
    expect(play.mock.calls.some(([m])=>m==='doze')).toBe(false);
    roll(2000);
    expect(play.mock.calls.at(-1)?.[0]).toBe('doze');
});

it.each([false,true])('随机挥手或走近后，面向左边伙伴招呼并用相遇语料，走路 %s',async walk=>{
    vi.spyOn(Math,'random').mockReturnValue(0);
    os.characters.push({...os.characters[0],id:'b',name:'b'});
    const {state,render}=await stage(.6);
    togglePet(state,'b');
    state.roamMode=walk?'stroll':'stay';
    state.corpora={a:{duoGreet:['来这边']}};
    Object.assign(state.pets.a,{x:.6,y:.65});
    Object.assign(state.pets.b,{x:.35,y:.65});
    await render();
    expect(play.mock.calls.some(([m])=>m==='wave')).toBe(false);
    act(()=>{vi.advanceTimersByTime(20_000);});
    if(walk){
        const stride=play.mock.calls.find(([m])=>m==='travel');
        expect(stride?.[2]).toBeTypeOf('function');
        act(()=>stride![2]!(-.1));
    }
    const wave=play.mock.calls.find(([m])=>m==='wave');
    expect(wave?.[1]).toBe(-1);
    expect(shell.textContent).toContain('来这边');
});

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
