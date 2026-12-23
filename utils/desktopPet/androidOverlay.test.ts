// @vitest-environment jsdom
import {resolve} from 'node:path';
import {expect,it,vi} from 'vitest';

const play=vi.hoisted(()=>vi.fn((name:string,_dir:number,_stride:unknown,_done:()=>void)=>
    ['sigh','pout','dizzy'].includes(name)?undefined:true));
vi.mock('../../public/like520/vector-studio/petRuntime.js',()=>({
    mountVectorPet(host:HTMLElement){
        host.innerHTML='<svg data-puppet="01" data-ledge="0.68"></svg>';
        return {play};
    },
}));

it('安卓底栏敲敲与探头走不同时间轴，炸毛和叹气播完才回执，打断后旧计时器作废',async()=>{
    vi.useFakeTimers();
    vi.stubGlobal('fetch',async()=>({json:async()=>({})}));
    const overlay=window as Window & {playPet?:(cue:number,name:string,edge:number,dir:number,x:number,y:number)=>void;pausePet?:()=>void};
    const cue=(id:number,name:string,edge=0)=>overlay.playPet!(id,name,edge,1,236,90);
    try {
        await import(resolve('public/like520/vector-studio/androidOverlay.js').replaceAll('\\','/'));
        await vi.advanceTimersByTimeAsync(100);
        expect(document.title).toBe('ready');
        cue(1,'peek',2);
        expect(play.mock.lastCall?.[0]).toBe('hideChat');
        cue(2,'hideTap',2);
        expect(play.mock.lastCall?.[0]).toBe('dock:tableTap');
        vi.advanceTimersByTime(2600);
        expect(document.title).toBe('ready');
        play.mock.lastCall![3]();
        expect(document.title).toBe('done:2:0');
        cue(3,'doze',2);
        expect(play.mock.lastCall?.[0]).toBe('dock:doze');
        cue(31,'doze');
        expect(play.mock.lastCall?.[0]).toBe('doze');
        cue(4,'pout');
        vi.advanceTimersByTime(800);
        expect(document.title).toBe('done:4:0');
        cue(5,'sigh');
        vi.advanceTimersByTime(900);
        expect(document.title).toBe('done:5:0');
        cue(6,'pout');
        cue(7,'idle');
        vi.advanceTimersByTime(2000);
        expect(document.title).toBe('done:5:0');
    } finally {
        delete overlay.playPet;
        delete overlay.pausePet;
        vi.useRealTimers();
        vi.unstubAllGlobals();
    }
});
