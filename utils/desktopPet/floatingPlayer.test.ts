// @vitest-environment jsdom
import {resolve} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';

const {apply,glance,mount}=vi.hoisted(()=>({apply:vi.fn(),glance:vi.fn(),mount:vi.fn()}));
vi.mock('../../public/like520/vector-studio/motions/rig.js',()=>({
    mountPuppet(host:HTMLElement,_model:unknown,flat:boolean){
        const root=document.createElementNS('http://www.w3.org/2000/svg','svg');
        host.append(root);
        mount(flat,root);
        return {root,apply,glance,prepareEyes:vi.fn(()=>root.dataset.eyesReady="1"),L:{hip:[235,280],head:[110,32,360,190],neck:[235,188],crown:[235,38],chin:[235,190],ground:438,legL:{len2:65}}};
    },
    reach:vi.fn(),paw:vi.fn(),
}));
const load=(name:string)=>import(resolve('public/like520/vector-studio/motions',name+'.js').replaceAll('\\','/'));
const {singlePlayer,groupPlayer}=await load('player');
const {touch}=await load('poses');

function setup(slot=0,staged=false){
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>window.setTimeout(()=>cb(Date.now()),16));
    vi.stubGlobal('cancelAnimationFrame',(id:number)=>window.clearTimeout(id));
    const media=Object.assign(new EventTarget(),{matches:false});
    vi.stubGlobal('matchMedia',()=>media);
    let intersect!:(visible:boolean)=>void;
    const disconnect=vi.fn();
    vi.stubGlobal('IntersectionObserver',class {
        constructor(cb:(entries:{isIntersecting:boolean}[])=>void){
            intersect=visible=>cb([{isIntersecting:visible}]);
        }
        observe(){}
        disconnect=disconnect;
    });
    const actor=document.createElement('div'),host=document.createElement('span');
    actor.className='pet-at';
    if(staged){const stage=document.createElement('div');stage.className='pet-stage';stage.append(actor);}
    actor.dataset.index=String(slot);
    actor.dataset.canvas='236';
    const figure=document.createElement('span'),vector=document.createElement('span');
    figure.className='pet-figure';
    vector.className='pet-vector';
    actor.append(figure);figure.append(vector);vector.append(host);
    const reveal=vi.fn((_frames:Keyframe[],_options:KeyframeAnimationOptions)=>({cancel:vi.fn()}));
    const clip=vi.fn((_frames:Keyframe[],_options:KeyframeAnimationOptions)=>({cancel:vi.fn()}));
    Object.assign(vector,{animate:reveal});
    Object.assign(figure,{animate:clip});
    const animate=vi.fn(()=>{
        let start=Date.now();
        return {play:vi.fn(),pause:vi.fn(),cancel:vi.fn(),
            get currentTime(){return Date.now()-start;},
            set currentTime(t:number){start=Date.now()-t;},
        };
    });
    Object.assign(host,{animate});
    const player=singlePlayer(host,{project:{mouthStyle:'mouth_02',figure:{body:'01'}}},{stop:vi.fn(),dispose:vi.fn(),play:vi.fn()});
    return {player,host,actor,animate,reveal,clip,media,intersect:(visible:boolean)=>intersect(visible),disconnect};
}
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();vi.clearAllMocks();});

it('桌面待机只摆一次全身，浏览器负责呼吸，转头眨眼仅更新头部',()=>{
    const {player,animate,intersect,disconnect,media,host}=setup();
    try{
        expect(player.play('idle')).toBe(true);
        const animation=animate.mock.results[0].value;
        expect(apply).toHaveBeenCalledWith(expect.objectContaining({restMouth:true,mouth:'mouth_02'}));
        vi.advanceTimersByTime(1300);
        expect(glance).not.toHaveBeenCalled();
        vi.advanceTimersByTime(5100);
        expect(apply).toHaveBeenCalledOnce();
        const frames=glance.mock.calls.map(([frame])=>frame);
        expect(frames.some(p=>p.head>5 && p.gaze[0]>4)).toBe(true);
        expect(frames.filter((p,i)=>p.eyes==='soft' && frames[i-1]?.eyes!=='soft')).toHaveLength(2);
        expect(frames.at(-1)).toMatchObject({eyes:'open',head:0,gaze:[0,expect.any(Number)]});
        intersect(false);
        expect(animation.pause).toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
        intersect(true);
        expect(vi.getTimerCount()).toBe(1);
        media.matches=true;
        media.dispatchEvent(new Event('change'));
        expect(vi.getTimerCount()).toBe(0);
        media.matches=false;
        media.dispatchEvent(new Event('change'));
        expect(vi.getTimerCount()).toBe(1);
        player.dispose();
        expect(animation.cancel).toHaveBeenCalledOnce();
        expect(disconnect).toHaveBeenCalledOnce();
        expect(host.style.transformOrigin).toBe('');
        expect(vi.getTimerCount()).toBe(0);
    }finally{if(host.childElementCount)player.dispose();}
});

it('多人错开待机，拎起不改指针位移，换成行走后清除摆动并只回报一次落点',()=>{
    const {player,actor,host,animate}=setup(2);
    try{
        player.play('idle');
        vi.advanceTimersByTime(4000);
        expect(glance).not.toHaveBeenCalled();
        actor.style.transform='translate3d(14px, 9px, 0)';
        expect(player.play('lift')).toBe(true);
        expect(animate.mock.results[0].value.cancel).toHaveBeenCalledOnce();
        apply.mockClear();
        vi.advanceTimersByTime(1000);
        expect(apply.mock.calls.length).toBeGreaterThanOrEqual(60);
        expect(apply.mock.calls.some(([p])=>p.legL[1]!==0)).toBe(true);
        expect(actor.style.transform).toBe('translate3d(14px, 9px, 0)');
        const stride=vi.fn();
        expect(player.play('travel',-1,stride)).toBe(true);
        expect(animate.mock.results[1].value.cancel).toHaveBeenCalledOnce();
        expect(host.style.transformOrigin).toBe('');
        vi.advanceTimersByTime(4000);
        expect(stride).toHaveBeenCalledOnce();
        expect(stride.mock.calls[0][0]).toBeLessThan(0);
    }finally{player.dispose();}
});

it.each(['travel','touch','wave','pet','hideChat'])('%s 在 90Hz 聊天页逐帧更新，收回停止计时',motion=>{
    const {player,actor}=setup();
    vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>window.setTimeout(()=>cb(performance.now()),11));
    if(motion==='hideChat'){actor.dataset.ledge='bottom';actor.dataset.peeking='true';}
    try{
        player.play(motion);
        apply.mockClear();
        vi.advanceTimersByTime(11*30);
        expect(apply).toHaveBeenCalledTimes(30);
    }finally{player.dispose();}
    expect(vi.getTimerCount()).toBe(0);
});

it('只有转头期间逐帧更新头部，遮挡或离场时取消尚未绘制的帧',()=>{
    const {player,intersect}=setup();
    try{
        player.play('idle');
        vi.advanceTimersByTime(1410);
        glance.mockClear();
        vi.advanceTimersByTime(160);
        expect(glance).toHaveBeenCalledTimes(10);
        intersect(false);
        vi.advanceTimersByTime(160);
        expect(glance).toHaveBeenCalledTimes(10);
        expect(vi.getTimerCount()).toBe(0);
        intersect(true);
        expect(vi.getTimerCount()).toBe(1);
    }finally{player.dispose();}
    expect(vi.getTimerCount()).toBe(0);
});

it('实际拖动只合成整个桌宠，手脚按同一时钟摆动，不重写指针位移',()=>{
    const {player,actor,animate,media,intersect}=setup();
    try{
        actor.classList.add('dragging');
        actor.style.transform='translate3d(15px, 2px, 0)';
        expect(player.play('lift')).toBe(true);
        vi.advanceTimersByTime(1000);
        expect(animate).toHaveBeenCalledOnce();
        expect(apply.mock.calls.length).toBeGreaterThanOrEqual(60);
        expect(apply.mock.calls.some(([p])=>p.legL[1]!==0)).toBe(true);
        expect(apply.mock.calls.every(([p])=>!p.root)).toBe(true);
        expect(actor.style.transform).toBe('translate3d(15px, 2px, 0)');
        intersect(false);
        expect(vi.getTimerCount()).toBe(0);
        intersect(true);
        expect(vi.getTimerCount()).toBe(1);
        media.matches=true;
        media.dispatchEvent(new Event('change'));
        expect(apply.mock.calls.at(-1)![0].armL).toEqual(apply.mock.calls[0][0].armL);
        expect(vi.getTimerCount()).toBe(0);
    }finally{player.dispose();}
});

it.each([true,false])('拎起、松手、下蹲、回正连续衔接，应用内舞台 %s',staged=>{
    const {player,actor}=setup(0,staged);
    const start=Date.now();
    vi.spyOn(performance,'now').mockImplementation(()=>Date.now()-start);
    vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>window.setTimeout(()=>cb(performance.now()),16));
    const latest=()=>apply.mock.calls.at(-1)![0];
    try{
        player.play('idle');
        actor.classList.add('dragging');
        player.play('lift');
        expect(latest().armL).toEqual([0,0]);
        expect(latest().legL).toEqual([0,0,1,1]);
        vi.advanceTimersByTime(256);
        const held=latest();
        actor.classList.remove('dragging');
        player.play('release');
        const catchFrame=latest();
        for(const key of ['armL','armR','legL','legR','head','eyes'])expect(catchFrame[key]).toEqual(held[key]);
        expect(held.pawLift).toBe(1);
        expect(catchFrame.pawLift).toBe(held.pawLift);
        expect(catchFrame.grip).toBe(held.grip);
        for(let i=0;i<14;i++){
            const previous=latest();
            vi.advanceTimersByTime(16);
            expect(latest().root.y).toBe(0);
            expect(previous.pawLift-latest().pawLift).toBeGreaterThan(0);
            expect(previous.pawLift-latest().pawLift).toBeLessThan(.08);
        }
        expect(latest().pawLift).toBeGreaterThan(0);
        vi.advanceTimersByTime(80);
        expect(latest().legL[2]).toBeCloseTo(.83);
        vi.advanceTimersByTime(560);
        expect(latest().pawLift).toBe(0);
        expect(latest().armL).toEqual([0,0]);
        expect(latest().legR).toEqual([0,expect.closeTo(0),1,1]);
        expect(latest().mouth).toBe('mouth_02');
        expect(latest().restMouth).toBe(true);
        vi.advanceTimersByTime(192);
        expect(actor.querySelector('[data-motion]')?.getAttribute('data-motion')).toBe('idle');
    }finally{player.dispose();}
});

it.each([0,32,80,112,400])('拎起 %d 毫秒就松手，从当前高度落手，不补抬手',heldMs=>{
    const {player,actor}=setup();
    const start=Date.now();
    vi.spyOn(performance,'now').mockImplementation(()=>Date.now()-start);
    vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>window.setTimeout(()=>cb(performance.now()),16));
    const latest=()=>apply.mock.calls.at(-1)![0];
    try{
        player.play('idle');
        actor.classList.add('dragging');
        player.play('lift');
        vi.advanceTimersByTime(heldMs);
        const held=latest().pawLift;
        if(!heldMs)expect(held).toBe(0);
        else if(heldMs<110)expect(held).toBeGreaterThan(0);
        else expect(held).toBe(1);
        actor.classList.remove('dragging');
        player.play('release');
        expect(latest().pawLift).toBe(held);
        for(let i=0;i<20;i++){
            const previous=latest().pawLift;
            vi.advanceTimersByTime(16);
            expect(latest().pawLift).toBeLessThanOrEqual(previous);
        }
        expect(latest().pawLift).toBe(0);
    }finally{player.dispose();}
});

it('落地跳过拥挤帧但不放慢，隐藏期间暂停，不影响其他动作的步长',()=>{
    const {player,actor}=setup();
    let now=0,hidden=false;
    vi.spyOn(performance,'now').mockImplementation(()=>now);
    vi.spyOn(document,'hidden','get').mockImplementation(()=>hidden);
    const jobs=new Map<number,FrameRequestCallback>();
    let id=0;
    vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{jobs.set(++id,cb);return id;});
    vi.stubGlobal('cancelAnimationFrame',(id:number)=>jobs.delete(id));
    const advance=(dt:number)=>{
        now+=dt;
        for(const [id,cb] of [...jobs]){
            jobs.delete(id);cb(now);
        }
    };
    try{
        actor.classList.add('dragging');
        player.play('lift');
        actor.classList.remove('dragging');
        const done=vi.fn();
        player.play('release',1,undefined,done);
        advance(300);
        expect(apply.mock.calls.at(-1)![0].legL[2]).toBeCloseTo(.83);
        hidden=true;
        document.dispatchEvent(new Event('visibilitychange'));
        advance(2000);
        hidden=false;
        document.dispatchEvent(new Event('visibilitychange'));
        advance(700);
        expect(done).not.toHaveBeenCalled();
        advance(30);
        expect(done).toHaveBeenCalledOnce();
        player.play('wave',1,undefined,done);
        advance(2500);
        expect(done).toHaveBeenCalledOnce();
    }finally{player.dispose();}
});

it('从身体拎起时用指尖位置做摇摆支点，落地首帧沿用该支点',()=>{
    const {player,actor,host}=setup();
    try{
        actor.classList.add('dragging');
        actor.dataset.petGrip='118,354';
        player.play('lift');
        expect(host.style.transformOrigin).toBe('25% 75%');
        vi.advanceTimersByTime(262);
        actor.classList.remove('dragging');
        delete actor.dataset.petGrip;
        player.play('release');
        const {root}=apply.mock.calls.at(-1)![0];
        expect(root.rot).toBeCloseTo(7,1);
        expect(root.pivot).toEqual([118,354]);
        expect(host.style.transformOrigin).toBe('');
    }finally{player.dispose();}
});

it('快速划出直达落地也会保留上一帧探头，正常松手沿用手中的摇摆角度',()=>{
    const {player,actor,reveal}=setup();
    try{
        actor.dataset.ledge='bottom';
        player.play('hideChat');
        delete actor.dataset.ledge;
        player.play('release');
        expect(reveal).toHaveBeenCalledOnce();
        expect(apply.mock.calls.at(-1)![0].root.y).toBeCloseTo(0);
        actor.classList.add('dragging');
        player.play('lift');
        vi.advanceTimersByTime(260);
        actor.classList.remove('dragging');
        player.play('release');
        const {root}=apply.mock.calls.at(-1)![0];
        expect(root.y).toBeCloseTo(0);
        expect(root.rot).toBeCloseTo(7,1);
        expect(root.pivot).toBe('crown');
        actor.className='pet-scroll';
        player.play('release');
        expect(apply.mock.calls.at(-1)![0].root.y).toBe(-58);
    }finally{player.dispose();}
});

it.each(['bottom','left','right'])('%s 探头途中拎起沿用最后一帧的位移和倾角，取消时收回过渡',side=>{
    const {player,actor,reveal,clip}=setup();
    try{
        const bottom=side==='bottom';
        if(bottom)actor.dataset.ledge='bottom';
        else actor.classList.add('peek');
        actor.dataset.peeking='true';
        player.play(bottom?'hideChat':'peek',side==='right'?-1:1);
        const initial=apply.mock.calls.at(-1)![0];
        if(!bottom)expect(initial.screenEdge.tilt).toBe(side==='right'?-12:12);
        vi.advanceTimersByTime(1120);
        const last=apply.mock.calls.at(-1)![0];
        expect(bottom?last.y:last.x).not.toBe(bottom?initial.y:initial.x);
        delete actor.dataset.peeking;delete actor.dataset.ledge;
        actor.className='pet-at dragging';
        expect(player.play('lift')).toBe(true);
        const [[start,end],timing]=reveal.mock.calls[0];
        const angle=bottom?last.head:last.screenEdge.tilt;
        expect(start.transform).toBe(`translate(${last.x/472*100}%, ${last.y/472*100}%) rotate(${angle}deg)`);
        expect(end.transform).toBe('none');
        expect(timing).toMatchObject({duration:135,easing:'ease-out'});
        if(bottom)expect(clip.mock.calls[0][0][0].clipPath).toContain((1-last.edge/472)*100+'%');
        else expect(clip).not.toHaveBeenCalled();
        player.play('idle');
        expect(reveal.mock.results[0].value.cancel).toHaveBeenCalledOnce();
        if(bottom)expect(clip.mock.results[0].value.cancel).toHaveBeenCalledOnce();
    }finally{player.dispose();}
});

it('停靠后轻点只探头一轮，停稳后不再画也不切换骨架',()=>{
    const {player,actor,host,media}=setup();
    actor.dataset.ledge='bottom';
    actor.dataset.peeking='true';
    try{
        for(let i=0;i<2;i++){
            apply.mockClear();
            player.play('hideChat');
            const first=apply.mock.calls[0][0];
            vi.advanceTimersByTime(3300);
            expect(apply.mock.calls.some(([p])=>p.y<first.y)).toBe(true);
            expect(apply.mock.calls.at(-1)![0]).toEqual(first);
            expect(first.head).toBe(0);
            expect(first.eyes).toBe('open');
            expect(first.hands[0][0]).toBeGreaterThan(50);
            expect(first.hands[1][0]).toBeLessThan(-50);
            expect(vi.getTimerCount()).toBe(0);
        }
        expect(mount.mock.calls.map(([flat])=>flat)).toEqual([true]);
        expect(host.querySelector('[data-motion="hideChat"]')).toBeTruthy();
        media.matches=true;
        player.play('hideChat');
        vi.advanceTimersByTime(3000);
        expect(vi.getTimerCount()).toBe(0);
    }finally{player.dispose();}
});

it('底栏休息时直接拎起也能衔接，减少动态效果和销毁都会终止过渡',()=>{
    const {player,actor,reveal,clip,media}=setup();
    function pull(){
        actor.className='pet-at';actor.dataset.ledge='bottom';
        player.play('hideChat');
        actor.className='pet-at dragging';delete actor.dataset.ledge;
        player.play('lift');
    }
    try{
        pull();
        expect(reveal).toHaveBeenCalledOnce();
        media.matches=true;
        media.dispatchEvent(new Event('change'));
        expect(reveal.mock.results[0].value.cancel).toHaveBeenCalledOnce();
        pull();
        expect(reveal).toHaveBeenCalledOnce();
        media.matches=false;
        pull();
        expect(reveal).toHaveBeenCalledTimes(2);
    }finally{player.dispose();}
    expect(reveal.mock.results[1].value.cancel).toHaveBeenCalledOnce();
    expect(clip.mock.results[1].value.cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
});

it('从底栏拎起保留两个已布局的骨架，只允许当前画面提供位置和命中信息',()=>{
    const {player,actor,host}=setup(0,true);
    const request=vi.fn((_callback:IdleRequestCallback)=>1);
    vi.stubGlobal('requestIdleCallback',request);
    vi.stubGlobal('cancelIdleCallback',vi.fn());
    try{
        actor.dataset.ledge='bottom';
        player.play('hideChat');
        const rail=mount.mock.calls[0][1];
        player.prepareDrag();
        request.mock.calls[0][0]({didTimeout:false,timeRemaining:()=>30});
        const floor=mount.mock.calls[1][1];
        expect(rail.dataset.eyesReady).toBe("1");
        expect(floor.dataset.eyesReady).toBe("1");
        expect(floor.style.opacity).toBe('0');
        expect(host.children).toHaveLength(2);
        expect(host.querySelector('svg[data-puppet]')).toBe(rail);
        const replace=vi.spyOn(host,'replaceChildren');
        for(let i=0;i<2;i++){
            actor.dataset.ledge='bottom';
            player.play('hideChat');
            expect(host.querySelectorAll('svg[data-puppet]')).toHaveLength(1);
            expect(host.querySelector('svg[data-ground]')).toBe(rail);
            expect(host.querySelector('svg[data-ledge]')).toBe(rail);
            expect(rail.style.opacity).toBe('');
            expect(floor?.getAttribute('data-motion')).toBeNull();
            delete actor.dataset.ledge;
            player.play('idle');
            expect(host.querySelector('svg[data-ground]')).toBe(floor);
            expect(host.querySelector('svg[data-ledge]')).toBeNull();
            expect(rail.style.opacity).toBe('0');
        }
        expect(replace).not.toHaveBeenCalled();
        expect(mount).toHaveBeenCalledTimes(2);
    }finally{player.dispose();}
    expect(host.childElementCount).toBe(0);
});

it('聊天里先在空闲时准备拖动，首拖复用骨架，晚到的回调不会替换正在拖动的小人',()=>{
    const {player,actor,host}=setup();
    const request=vi.fn((_callback:IdleRequestCallback)=>7);
    const cancel=vi.fn();
    vi.stubGlobal('requestIdleCallback',request);
    vi.stubGlobal('cancelIdleCallback',cancel);
    try{
        actor.dataset.ledge='bottom';
        player.play('hideChat');
        const resting=host.firstElementChild;
        const cleanup=player.prepareDrag();
        request.mock.calls[0][0]({didTimeout:false,timeRemaining:()=>3});
        expect(mount).toHaveBeenCalledTimes(1);
        request.mock.calls[1][0]({didTimeout:false,timeRemaining:()=>30});
        expect(mount.mock.calls.map(([flat])=>flat)).toEqual([true,false]);
        expect(host.firstElementChild).toBe(resting);
        cleanup();
        expect(cancel).toHaveBeenCalledWith(7);
        delete actor.dataset.ledge;
        actor.classList.add('dragging');
        player.play('lift');
        request.mock.calls[1][0]({didTimeout:false,timeRemaining:()=>30});
        expect(host.firstElementChild).toBe(mount.mock.calls[1][1]);
        expect(mount).toHaveBeenCalledTimes(2);
    }finally{player.dispose();}
});

it('轻点后利用空闲时间预备首次拎起，预备期间保留探头画面，快速放下仍接着露出',()=>{
    const {player,actor,host,reveal}=setup();
    const request=vi.fn((_callback:IdleRequestCallback)=>1);
    const cancel=vi.fn();
    vi.stubGlobal('requestIdleCallback',request);
    vi.stubGlobal('cancelIdleCallback',cancel);
    try{
        actor.dataset.ledge='bottom';
        player.play('hideChat');
        expect(request).not.toHaveBeenCalled();
        const tucked=host.firstElementChild;
        actor.dataset.peeking='true';
        player.play('hideChat');
        request.mock.calls[0][0]({didTimeout:false,timeRemaining:()=>12});
        expect(mount.mock.calls.map(([flat])=>flat)).toEqual([true,false]);
        expect(host.firstElementChild).toBe(tucked);
        delete actor.dataset.peeking;delete actor.dataset.ledge;
        actor.className='pet-at dragging';
        player.play('lift');
        expect(host.firstElementChild).toBe(mount.mock.calls[1][1]);
        expect(mount).toHaveBeenCalledTimes(2);
        player.play('release');
        expect(reveal.mock.results[0].value.cancel).not.toHaveBeenCalled();
    }finally{player.dispose();}
    expect(reveal.mock.results[0].value.cancel).toHaveBeenCalledOnce();
});

it('忙碌帧跳过预备，销毁后不再组装骨架',()=>{
    const {player,actor}=setup();
    const request=vi.fn((_callback:IdleRequestCallback)=>7);
    const cancel=vi.fn();
    vi.stubGlobal('requestIdleCallback',request);
    vi.stubGlobal('cancelIdleCallback',cancel);
    try{
        actor.classList.add('peek');
        actor.dataset.peeking='true';
        player.play('peek');
        request.mock.calls[0][0]({didTimeout:false,timeRemaining:()=>1});
        expect(request).toHaveBeenCalledTimes(2);
        request.mock.calls[1][0]({didTimeout:false,timeRemaining:()=>2});
        expect(request).toHaveBeenCalledTimes(2);
        expect(mount).toHaveBeenCalledOnce();
        player.play('peek');
        cancel.mockClear();
    }finally{player.dispose();}
    expect(cancel).toHaveBeenCalledWith(7);
    expect(vi.getTimerCount()).toBe(0);
});

it.each(['pet-tide-actor','pet-care-figure'])('App 的 %s 只在待机时合成呼吸，离屏暂停，拎起预览保持逐帧动作',kind=>{
    const tide=kind==='pet-tide-actor';
    const {player,actor,animate,intersect}=setup(tide?1:0);
    const scroll=document.createElement('div');
    scroll.className='pet-scroll';
    scroll.append(actor);
    actor.className=kind;
    try{
        expect(player.play('idle')).toBe(true);
        vi.advanceTimersByTime(2200);
        expect(animate).toHaveBeenCalledOnce();
        expect(apply).toHaveBeenCalledOnce();
        expect(glance.mock.calls.length>0).toBe(!tide);
        vi.advanceTimersByTime(2000);
        expect(glance).toHaveBeenCalled();
        intersect(false);
        expect(animate.mock.results[0].value.pause).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
        apply.mockClear();
        expect(player.play('lift')).toBe(true);
        vi.advanceTimersByTime(250);
        expect(apply.mock.calls.some(([p])=>p.legL[1]!==0)).toBe(true);
        expect(animate).toHaveBeenCalledOnce();
    }finally{player.dispose();}
});

it('阵容点播偷看只探一次，离屏暂停，结束后回到合成待机',()=>{
    const {player,actor,host,animate,intersect}=setup();
    const scroll=document.createElement('div');
    scroll.className='pet-scroll';
    scroll.append(actor);
    actor.className='pet-tide-actor';
    const motion=()=>host.firstElementChild?.getAttribute('data-motion');
    try{
        expect(player.play('observe')).toBe(true);
        expect(motion()).toBe('peek');
        vi.advanceTimersByTime(1200);
        expect(apply.mock.calls.length).toBeGreaterThan(2);
        intersect(false);
        vi.advanceTimersByTime(3000);
        expect(motion()).toBe('peek');
        expect(vi.getTimerCount()).toBe(0);
        intersect(true);
        vi.advanceTimersByTime(1500);
        expect(motion()).toBe('idle');
        expect(animate).toHaveBeenCalledOnce();
        apply.mockClear();
        vi.advanceTimersByTime(6400);
        expect(apply).not.toHaveBeenCalled();
    }finally{player.dispose();}
});

it.each(['pet-at','pet-scroll','pet-tide-actor'])('%s 的桌面点播、预览与显式循环保留原有偷看节奏',kind=>{
    const {player,actor,host,animate}=setup();
    actor.className=kind;
    if(kind==='pet-tide-actor')host.setAttribute('data-motion-loop','');
    try{
        expect(player.play('observe')).toBe(true);
        vi.advanceTimersByTime(3000);
        expect(host.firstElementChild?.getAttribute('data-motion')).toBe('peek');
        expect(animate).not.toHaveBeenCalled();
        apply.mockClear();
        vi.advanceTimersByTime(200);
        expect(apply).toHaveBeenCalled();
    }finally{player.dispose();}
});

it('预览保持完整动作，轻触的爱心原地移动',()=>{
    const {player,actor,animate}=setup();
    actor.className='pet-scroll';
    try{
        expect(player.play('idle')).toBe(true);
        vi.advanceTimersByTime(250);
        expect(apply.mock.calls.length).toBeGreaterThan(2);
        expect(animate).not.toHaveBeenCalled();
        apply.mockClear();
        expect(player.play('lift')).toBe(true);
        vi.advanceTimersByTime(250);
        expect(apply.mock.calls.some(([p])=>p.legL[1]!==0)).toBe(true);
        expect(animate).not.toHaveBeenCalled();
        const sol={lm:{chin:[235,190]}};
        const [heart]=touch.at(.3).props(sol);
        const before=heart.getAttribute('transform');
        expect(touch.at(.5).props(sol,null,heart)[0]).toBe(heart);
        expect(heart.getAttribute('transform')).not.toBe(before);
    }finally{player.dispose();}
});

it('年报合影共用时钟，先后看向对方，一起笑，离开时停播',()=>{
    const {host,player,intersect,disconnect}=setup();
    const models=[{project:{mouthStyle:'mouth_01'}},{project:{mouthStyle:'mouth_03'}}];
    const stop=groupPlayer(host,models,'yearPhoto',vi.fn());
    const pair=()=>apply.mock.calls.slice(-2).map(([pose])=>pose);
    try{
        expect(host.querySelectorAll('svg')).toHaveLength(2);
        vi.advanceTimersByTime(600);
        expect(pair()[0].gaze[0]).toBeGreaterThan(0);
        expect(Math.abs(pair()[1].gaze[0])).toBe(0);
        vi.advanceTimersByTime(1600);
        const [left,right]=pair();
        expect(left.head).toBeGreaterThan(0);
        expect(right.head).toBeLessThan(0);
        expect([left.eyes,right.eyes]).toEqual(['happy','happy']);
        intersect(false);
        expect(vi.getTimerCount()).toBe(0);
        intersect(true);
        vi.advanceTimersByTime(2600);
        expect(pair().every(p=>p.restMouth)).toBe(true);
    }finally{
        stop();
        player.dispose();
    }
    expect(disconnect).toHaveBeenCalled();
    expect(host.childElementCount).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
});
