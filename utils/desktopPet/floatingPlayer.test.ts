// @vitest-environment jsdom
import {resolve} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';

const {apply,glance,mount}=vi.hoisted(()=>({apply:vi.fn(),glance:vi.fn(),mount:vi.fn()}));
vi.mock('../../public/like520/vector-studio/motions/rig.js',()=>({
    mountPuppet(host:HTMLElement,_model:unknown,flat:boolean){
        const root=document.createElementNS('http://www.w3.org/2000/svg','svg');
        host.append(root);
        mount(flat,root);
        return {root,apply,glance,L:{hip:[235,280],head:[110,32,360,190],neck:[235,188],crown:[235,38],chin:[235,190],ground:438,legL:{len2:65}}};
    },
    reach:vi.fn(),paw:vi.fn(),
}));
const load=(name:string)=>import(resolve('public/like520/vector-studio/motions',name+'.js').replaceAll('\\','/'));
const {singlePlayer,groupPlayer}=await load('player');
const {touch}=await load('poses');

function setup(slot=0){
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
    const player=singlePlayer(host,{project:{mouthStyle:'mouth_02'}},{stop:vi.fn(),dispose:vi.fn(),play:vi.fn()});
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
        expect(apply.mock.calls.length).toBeLessThanOrEqual(13);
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

it('实际拖动只摆一次全身，保留浏览器摇摆和外层跟手位移',()=>{
    const {player,actor,animate}=setup();
    try{
        actor.classList.add('dragging');
        actor.style.transform='translate3d(15px, 2px, 0)';
        expect(player.play('lift')).toBe(true);
        vi.advanceTimersByTime(1000);
        expect(apply).toHaveBeenCalledOnce();
        expect(animate.mock.results[0].value.play).toHaveBeenCalledOnce();
        expect(vi.getTimerCount()).toBe(0);
        expect(actor.style.transform).toBe('translate3d(15px, 2px, 0)');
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

it('仅在轻点后利用空闲时间预备首次拎起，预备期间保留探头画面，快速放下仍接着露出',()=>{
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
