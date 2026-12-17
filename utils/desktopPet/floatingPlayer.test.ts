// @vitest-environment jsdom
import {resolve} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';

const {apply,glance}=vi.hoisted(()=>({apply:vi.fn(),glance:vi.fn()}));
vi.mock('../../public/like520/vector-studio/motions/rig.js',()=>({
    mountPuppet(host:HTMLElement){
        const root=document.createElementNS('http://www.w3.org/2000/svg','svg');
        host.append(root);
        return {root,apply,glance,L:{hip:[235,280],crown:[235,38],chin:[235,190],ground:438,legL:{len2:65}}};
    },
    reach:vi.fn(),paw:vi.fn(),
}));
const load=(name:string)=>import(resolve('public/like520/vector-studio/motions',name+'.js').replaceAll('\\','/'));
const {singlePlayer}=await load('player');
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
    actor.append(host);
    const animate=vi.fn(()=>{
        let start=Date.now();
        return {play:vi.fn(),pause:vi.fn(),cancel:vi.fn(),
            get currentTime(){return Date.now()-start;},
            set currentTime(t:number){start=Date.now()-t;},
        };
    });
    Object.assign(host,{animate});
    const player=singlePlayer(host,{project:{mouthStyle:'mouth_02'}},{stop:vi.fn(),dispose:vi.fn(),play:vi.fn()});
    return {player,host,actor,animate,media,intersect:(visible:boolean)=>intersect(visible),disconnect};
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

it('预览保持完整动作，轻触的爱心原地移动',()=>{
    const {player,actor,animate}=setup();
    actor.className='pet-scroll';
    try{
        expect(player.play('idle')).toBe(true);
        vi.advanceTimersByTime(250);
        expect(apply.mock.calls.length).toBeGreaterThan(2);
        expect(animate).not.toHaveBeenCalled();
        const sol={lm:{chin:[235,190]}};
        const [heart]=touch.at(.3).props(sol);
        const before=heart.getAttribute('transform');
        expect(touch.at(.5).props(sol,null,heart)[0]).toBe(heart);
        expect(heart.getAttribute('transform')).not.toBe(before);
    }finally{player.dispose();}
});
