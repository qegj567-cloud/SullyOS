// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import Stage from '../../components/desktopPet/DesktopPetStage';
import {emptyPets,togglePet} from './state';
import {changePets} from './store';

const os=vi.hoisted(()=>({
    activeApp:'launcher',isLocked:false,
    characters:['a','b','c'].map(id=>({id,name:id,avatar:'static.png'})),
}));
vi.mock('../../context/OSContext',()=>({useOS:()=>os}));
vi.mock('./store',()=>({changePets:vi.fn(),usePetSettlement:vi.fn()}));
vi.mock('../../components/desktopPet/PetFigure',()=>({default:()=>null}));

function mount(docked:boolean,width=405,height=705){
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>window.setTimeout(()=>cb(Date.now()),16));
    vi.stubGlobal('cancelAnimationFrame',(id:number)=>window.clearTimeout(id));
    os.activeApp='launcher';
    let state=emptyPets();
    state.enabled=true;
    state.scalePx=100;
    os.characters.forEach(c=>togglePet(state,c.id));
    if(docked)state.pets.a.y=state.pets.b.y=1;

    const shell=document.createElement('div'),host=document.createElement('div');
    shell.className='sully-phone-shell';
    shell.innerHTML=`<div data-sully-foreground-app="launcher">
        <div data-app-entered="launcher"><div><div data-launcher-kind="dock"></div></div></div>
    </div>`;
    shell.append(host);
    document.body.append(shell);
    const item=shell.querySelector<HTMLElement>('[data-launcher-kind]')!;
    const dock=item.parentElement!,app=dock.parentElement!;
    dock.getBoundingClientRect=()=>new DOMRect(40,615,320,70);
    const original=Object.getOwnPropertyDescriptor(document,'elementsFromPoint');
    Object.defineProperty(document,'elementsFromPoint',{configurable:true,value:()=>item.isConnected?[item]:[]});

    const root=createRoot(host);
    const render=()=>root.render(createElement(Stage,{state}));
    vi.mocked(changePets).mockImplementation(async update=>{
        const next=structuredClone(state);
        update(next);
        state=next;
        render();
    });
    act(render);
    const travel=host.querySelector<HTMLElement>('.pet-travel')!;
    Object.defineProperties(travel,{clientWidth:{value:width},clientHeight:{value:height}});
    travel.getBoundingClientRect=()=>new DOMRect(0,0,width,height);

    return {
        get state(){return state;},travel,app,
        navigate(id:string){
            os.activeApp=id;
            app.parentElement!.dataset.sullyForegroundApp=id;
            delete app.dataset.appEntered;
            dock.remove();
            act(render);
        },
        async settle(){
            // Allow mutation delivery, animation frames and a delayed recheck.
            await act(async()=>{await vi.advanceTimersByTimeAsync(500);});
        },
        dispose(){
            act(()=>root.unmount());
            shell.remove();
            if(original)Object.defineProperty(document,'elementsFromPoint',original);
            else Reflect.deleteProperty(document,'elementsFromPoint');
            vi.useRealTimers();
            vi.unstubAllGlobals();
            vi.mocked(changePets).mockReset();
        },
    };
}

it('等设置页进入后再放出所有底栏伙伴，保留横坐标和自由伙伴的位置',async()=>{
    const stage=mount(true);
    try{
        const before=stage.state.pets;
        await stage.settle();
        expect(stage.travel.querySelectorAll('[data-ledge="bottom"][data-on-surface]')).toHaveLength(2);
        stage.navigate('settings');
        await stage.settle();
        expect(changePets).not.toHaveBeenCalled();
        stage.app.dataset.appEntered='settings';
        await stage.settle();
        for(const id of ['a','b']){
            expect(stage.state.pets[id].y).toBeLessThan(1);
            expect(stage.state.pets[id].x).toBe(before[id].x);
        }
        expect(stage.state.pets.c).toEqual(before.c);
        expect(stage.state.active.some(id=>stage.state.pets[id].peek)).toBe(false);
        expect(stage.travel.querySelector('[data-ledge="bottom"]')).toBeNull();
        expect(changePets).toHaveBeenCalledOnce();
        expect(stage.travel.querySelector('[data-on-surface]')).toBeNull();
    }finally{stage.dispose();}
});

it('侧边菜单只藏所选伙伴，换页放出底栏伙伴时保留侧边，拖出后各自站好',async()=>{
    const stage=mount(true);
    try{
        await stage.settle();
        const [a,b,c]=stage.travel.querySelectorAll<HTMLElement>('.pet-at');
        const button=c.querySelector<HTMLButtonElement>('button.pet-actor')!;
        act(()=>button.click());
        const hide=stage.travel.parentElement!.querySelector<HTMLButtonElement>('.c2-peek-btn')!;
        expect(hide.textContent).toBe('贴边藏好');
        act(()=>hide.click());
        await stage.settle();
        expect(stage.state.pets.c.peek).toBe(true);
        expect(c.classList.contains('peek')).toBe(true);
        expect(a.dataset.ledge).toBe('bottom');
        expect(b.dataset.ledge).toBe('bottom');
        stage.navigate('settings');
        stage.app.dataset.appEntered='settings';
        await stage.settle();
        expect(stage.travel.querySelector('[data-ledge="bottom"]')).toBeNull();
        expect(stage.travel.querySelectorAll('.pet-at.peek')).toHaveLength(1);
        expect(c.classList.contains('peek')).toBe(true);
        const before=stage.state.pets;
        button.setPointerCapture=vi.fn();
        for(const [kind,x] of [['pointerdown',30],['pointermove',105],['pointerup',150]] as const){
            act(()=>{button.dispatchEvent(new PointerEvent(kind,{pointerId:1,button:0,isPrimary:true,bubbles:true,clientX:x,clientY:320}));});
        }
        await stage.settle();
        expect(stage.state.pets.c.peek).toBe(false);
        expect(stage.state.pets.a).toEqual(before.a);
        expect(stage.state.pets.b).toEqual(before.b);
        expect(stage.travel.querySelector('.pet-at.peek')).toBeNull();
    }finally{stage.dispose();}
});

it('弹窗暂时遮住栏时不改存档，仍能拖出一位伙伴而不影响另一位',async()=>{
    const stage=mount(true);
    try{
        await stage.settle();
        stage.navigate('settings');
        const bar=document.createElement('nav');
        bar.getBoundingClientRect=()=>new DOMRect(0,610,405,70);
        Object.defineProperty(document,'elementsFromPoint',{configurable:true,value:()=>[bar]});
        stage.app.append(bar);
        stage.app.dataset.appEntered='settings';
        await stage.settle();
        Object.defineProperty(document,'elementsFromPoint',{configurable:true,value:()=>[document.body]});
        stage.app.append(document.createElement('aside'));
        await stage.settle();
        const [a,b]=stage.travel.querySelectorAll<HTMLElement>('[data-on-surface]');
        const button=a.querySelector<HTMLButtonElement>('button.pet-actor')!;
        button.setPointerCapture=vi.fn();
        const pointer=(kind:string,y:number)=>act(()=>{button.dispatchEvent(new PointerEvent(kind,{
            pointerId:1,button:0,isPrimary:true,bubbles:true,clientX:120,clientY:y,
        }));});
        pointer('pointerdown',590);
        pointer('pointermove',475);
        await stage.settle();
        expect(a.hasAttribute('data-on-surface')).toBe(false);
        expect(b.hasAttribute('data-on-surface')).toBe(true);
        expect(changePets).not.toHaveBeenCalled();
        pointer('pointercancel',475);
    }finally{stage.dispose();}
});

it('后台标签页不改变其他页面的停靠记录，恢复可见后再判断',async()=>{
    const stage=mount(true);
    const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
    try{
        stage.navigate('settings');
        stage.app.dataset.appEntered='settings';
        await stage.settle();
        expect(changePets).not.toHaveBeenCalled();
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
        await stage.settle();
        expect(changePets).toHaveBeenCalledOnce();
    }finally{hidden.mockRestore();stage.dispose();}
});

it('聊天角色入场期间等输入栏挂载，再跟随输入栏停靠',async()=>{
    const stage=mount(true);
    try{
        await stage.settle();
        stage.navigate('chat');
        const entry=document.createElement('div');
        entry.dataset.characterEntry='';
        stage.app.append(entry);
        stage.app.dataset.appEntered='chat';
        await stage.settle();
        const composer=document.createElement('div');
        composer.className='sully-chat-inputbar';
        composer.getBoundingClientRect=()=>new DOMRect(0,380,405,325);
        entry.replaceWith(composer);
        await stage.settle();
        expect(changePets).not.toHaveBeenCalled();
        expect(stage.travel.querySelectorAll('[data-ledge="bottom"][data-on-surface]')).toHaveLength(2);
        expect(stage.travel.hasAttribute('data-changing-app')).toBe(false);
        const actor=stage.travel.querySelector<HTMLElement>('[data-ledge="bottom"]')!;
        expect(parseFloat(actor.style.getPropertyValue('--ledge-top'))).toBeLessThan(composer.getBoundingClientRect().top);
    }finally{stage.dispose();}
});

it.each(['默认 Dock','五键底栏','普通元素'])('横屏窄栏只在明确标记的底栏收纳：%s',async kind=>{
    const stage=mount(false,844,390);
    try{
        const item=stage.app.querySelector<HTMLElement>('[data-launcher-kind]')!;
        const bar=item.parentElement!;
        const box=new DOMRect(257,300,330,70);
        bar.getBoundingClientRect=()=>box;
        if(kind!=='默认 Dock')delete item.dataset.launcherKind;
        if(kind==='五键底栏')bar.dataset.petLedge='';
        if(kind==='普通元素')bar.className='bottom-0';
        await stage.settle();
        const actor=stage.travel.querySelectorAll<HTMLElement>('.pet-at')[2];
        const button=actor.querySelector<HTMLButtonElement>('button.pet-actor')!;
        button.setPointerCapture=vi.fn();
        const send=(kind:string,y:number)=>act(()=>{
            button.dispatchEvent(new PointerEvent(kind,{pointerId:1,button:0,isPrimary:true,bubbles:true,clientX:380,clientY:y}));
        });
        send('pointerdown',210);
        send('pointermove',315);
        send('pointerup',355);
        await stage.settle();
        expect(changePets).toHaveBeenCalled();
        if(kind==='普通元素'){
            expect(stage.state.pets.c.y).toBeLessThan(1);
            expect(actor.dataset.ledge).toBeUndefined();
        }else{
            expect(stage.state.pets.c.y).toBe(1);
            expect(actor.dataset.ledge).toBe('bottom');
            expect(parseFloat(actor.style.getPropertyValue('--ledge-top'))).toBeLessThan(box.top);
        }
    }finally{stage.dispose();}
});

it.each(['launcher','settings'])('%s 拖到底边时只在真实有栏处收纳',async app=>{
    const stage=mount(false);
    try{
        if(app==='settings'){
            stage.navigate(app);
            stage.app.dataset.appEntered=app;
        }
        await stage.settle();
        const startY=stage.state.pets.c.y;
        const button=stage.travel.querySelectorAll<HTMLButtonElement>('button.pet-actor')[2];
        button.setPointerCapture=vi.fn();
        const send=(kind:string,y:number)=>act(()=>{
            button.dispatchEvent(new PointerEvent(kind,{pointerId:1,button:0,isPrimary:true,bubbles:true,clientX:180,clientY:y}));
        });
        send('pointerdown',380);
        send('pointermove',630);
        send('pointerup',690);
        await stage.settle();
        expect(changePets).toHaveBeenCalled();
        expect(stage.state.pets.c.peek).toBe(false);
        expect(stage.state.pets.c.y).toBeGreaterThan(startY);
        if(app==='launcher')expect(stage.state.pets.c.y).toBe(1);
        else expect(stage.state.pets.c.y).toBeLessThan(1);
    }finally{stage.dispose();}
});
