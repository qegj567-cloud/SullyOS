// @vitest-environment jsdom
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';

// Exercise the real flat rig, including its clip and hand layers. jsdom lacks
// the SVG path APIs for the standing rig, so capture its solved pose inputs.
const standing=vi.hoisted(()=>vi.fn());
vi.mock('../../public/like520/vector-studio/motions/rig.js',async load=>{
    const rig=await load<{
        mountPuppet:(host:Element,model:unknown,flat:boolean)=>unknown;
        measureBody:(figures:unknown,body:string)=>unknown;
    }>();
    return {...rig,mountPuppet(host:Element,model:{figures:unknown;project:{figure:{body:string}}},flat:boolean){
        if(flat)return rig.mountPuppet(host,model,true);
        const root=document.createElementNS('http://www.w3.org/2000/svg','svg');
        host.append(root);
        return {root,L:rig.measureBody(model.figures,model.project.figure.body),apply:standing};
    }};
});

const studio=resolve('public/like520/vector-studio');
const figures={bodies:JSON.parse(readFileSync(resolve(studio,'pieces/bodies.json'),'utf8'))};
const {singlePlayer,catalogue}=await import(resolve(studio,'motions/player.js').replaceAll('\\','/'));

function setup(body='01',surface='pet-at'){
    vi.useFakeTimers();
    vi.spyOn(performance,'now').mockImplementation(()=>Date.now());
    vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>window.setTimeout(()=>cb(performance.now()),50));
    vi.stubGlobal('cancelAnimationFrame',(id:number)=>window.clearTimeout(id));
    vi.stubGlobal('matchMedia',()=>Object.assign(new EventTarget(),{matches:false}));
    const actor=document.createElement('div'),host=document.createElement('span');
    actor.className=surface;
    if(surface==='pet-at')actor.dataset.ledge='bottom';
    actor.append(host);
    const template=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const part=body+':head';
    template.innerHTML='<g data-preview-character><g data-figure="body"><g data-figure-part="'+part+'"><path fill="#fed"/></g></g></g>';
    const model={project:{figure:{body}},template,figures,parts:new Map([[part,{key:'head'}]])};
    const player=singlePlayer(host,model,{stop:vi.fn(),play:vi.fn(),dispose:vi.fn()});
    return {host,player};
}
afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();});

it.each(['01','02'])('素体 %s 敲字和打盹时道具落在地台，悬浮舞台仍由栏沿定位',body=>{
    for(const surface of ['pet-tide-actor','pet-care-figure','pet-at']){
        const {host,player}=setup(body,surface);
        try{
            for(const pose of ['study','sleepy']){
                expect(player.play(pose)).toBe(true);
                const svg=host.querySelector('svg')!;
                const [left,top,w,h]=svg.getAttribute('viewBox')!.split(' ').map(Number);
                expect([left,w,h]).toEqual([0,472,472]);
                if(surface==='pet-at')expect(top).toBe(0);
                else {
                    const edge=Number(svg.dataset.ledge)*472;
                    const bottom=pose==='study'?edge+68:edge+(body==='01'?69:61);
                    expect((bottom-top)/h).toBeCloseTo(.92,1);
                }
            }
        }finally{player.dispose();}
    }
});

it.each(['01','02'])('素体 %s 等回复时只在原处歪头，指向气泡仅抬对应的手',body=>{
    const {host,player}=setup(body);
    const done=vi.fn();
    try{
        expect(player.play('hideChat')).toBe(true);
        const svg=host.querySelector('svg')!;
        const hands=()=>[...svg.querySelectorAll('[data-resting-hands] > g')].map(el=>el.getAttribute('transform'));
        const head=svg.querySelector('[data-figure-part]')!;
        const rail=()=>[svg.dataset.ledge,svg.querySelector('[data-preview-character]')!.getAttribute('transform'),
            svg.querySelector('[data-hand-plane]')!.getAttribute('opacity')];
        const rest=rail(),grip=hands();
        expect(grip).toHaveLength(2);
        expect(player.play('dock:think',1,undefined,done)).toBe(true);
        vi.advanceTimersByTime(900);
        expect(head.getAttribute('transform')).toMatch(/^rotate\([1-9]/);
        expect(svg.querySelector('[data-motion-text]')?.textContent).toBe('?');
        vi.advanceTimersByTime(8000);
        expect(done).not.toHaveBeenCalled();
        expect(host.querySelector('svg')).toBe(svg);
        expect(rail()).toEqual(rest);
        expect(hands()).toEqual(grip);
        for(const dir of [-1,1]){
            expect(player.play('dock:point',dir,undefined,done)).toBe(true);
            vi.advanceTimersByTime(750);
            const moving=dir<0?1:0;
            expect(svg.querySelector('[data-motion-text]')).toBeNull();
            expect(rail()).toEqual(rest);
            expect(hands()[moving]).not.toEqual(grip[moving]);
            expect(hands()[1-moving]).toEqual(grip[1-moving]);
            vi.advanceTimersByTime(1250);
            expect(done).toHaveBeenCalledOnce();
            done.mockClear();
            expect(hands()).toEqual(grip);
        }
    }finally{player.dispose();}
});

it('等回复可以持续托腮，收到点播动作立即让位，正常歪头仍只播放一次',()=>{
    const {player}=setup(),waiting=vi.fn(),done=vi.fn();
    try{
        expect(catalogue).toHaveLength(61);
        expect(player.play('waiting',1,undefined,waiting)).toBe(true);
        vi.advanceTimersByTime(9000);
        expect(standing.mock.calls.at(-1)?.[0].pawLift).toBe(1);
        expect(waiting).not.toHaveBeenCalled();
        expect(player.play('think',1,undefined,done)).toBe(true);
        vi.advanceTimersByTime(2700);
        expect(done).toHaveBeenCalledOnce();
        expect(waiting).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    }finally{player.dispose();}
});

it('底栏敲敲被等回复打断时恢复双手和原有栏沿，不再回调敲敲结束',()=>{
    const {host,player}=setup(),tapEnd=vi.fn();
    try{
        player.play('hideChat');
        const svg=host.querySelector('svg')!,hands=svg.querySelector('[data-hand-plane]')!;
        const grip=hands.innerHTML,ledge=svg.dataset.ledge;
        expect(player.play('dock:tableTap',1,undefined,tapEnd)).toBe(true);
        vi.advanceTimersByTime(300);
        expect(Number(hands.getAttribute('opacity'))).toBeLessThan(1);
        expect(player.play('dock:think')).toBe(true);
        vi.advanceTimersByTime(5000);
        expect(tapEnd).not.toHaveBeenCalled();
        expect(svg.dataset.ledge).toBe(ledge);
        expect(hands.hasAttribute('opacity')).toBe(false);
        expect(hands.innerHTML).toEqual(grip);
    }finally{player.dispose();}
});

it.each(['wave','point'])('%s 向伙伴或气泡一侧挥手并看向目标，默认仍朝右',motion=>{
    const {player}=setup();
    const sample=(dir?:number)=>{
        expect(player.play(motion,dir)).toBe(true);
        vi.advanceTimersByTime(500);
        return standing.mock.calls.at(-1)?.[0];
    };
    try{
        const left=sample(-1),right=sample(1);
        expect(sample()).toEqual(right);
        expect(left.raised).toEqual(['armL']);
        expect(right.raised).toEqual(['armR']);
        expect(left.armL).toEqual(right.armR);
        expect(left.armR).toEqual(right.armL);
        expect(left.gaze[0]).toBeLessThan(0);
        expect(right.gaze[0]).toBeGreaterThan(0);
    }finally{player.dispose();}
});
