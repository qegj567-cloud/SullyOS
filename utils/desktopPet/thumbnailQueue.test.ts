import {resolve} from 'node:path';
import {afterEach,expect,it,vi} from 'vitest';

const {thumbnailQueue}=await import(resolve('public/like520/vector-studio/thumbnailQueue.js').replaceAll('\\','/'));
afterEach(()=>vi.unstubAllGlobals());

it('预览分批绘制，滑出屏幕时暂停，切换分类时取消，回到缓存卡片后继续',()=>{
    let now=0;
    vi.stubGlobal('performance',{now:()=>now});
    const frames=new Map<number,()=>void>();
    vi.stubGlobal('requestAnimationFrame',(fn:()=>void)=>{frames.set(1,fn);return 1;});
    vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id));
    let notify!:(entries:unknown[])=>void;
    vi.stubGlobal('IntersectionObserver',class {
        constructor(cb:typeof notify){notify=cb;}
        observe(){}
        unobserve(){}
        disconnect(){}
        takeRecords(){return [];}
    });
    const queue=thumbnailQueue(),painted:number[]=[];
    const cards=Array.from({length:5},(_,index)=>{
        const card={isConnected:true};
        queue.prepare(card,()=>{painted.push(index);now+=5;});
        queue.watch(card,index===0);
        return card;
    });
    const show=(...indices:number[])=>notify(indices.map(i=>({target:cards[i],isIntersecting:true})));
    expect(painted).toEqual([0]);
    show(1,2,3,4);
    expect(painted).toEqual([0,1]);
    notify([{target:cards[2],isIntersecting:false}]);
    frames.get(1)!();
    expect(painted).toEqual([0,1,3]);
    queue.reset();
    expect(frames.size).toBe(0);
    for(const card of cards)queue.watch(card,false);
    show(0,1,2,3);
    expect(painted).toEqual([0,1,3,2]);
});

it('不支持可见性观察的浏览器立即绘制预览',()=>{
    vi.stubGlobal('IntersectionObserver',undefined);
    const queue=thumbnailQueue(),card={},draw=vi.fn();
    queue.prepare(card,draw);
    queue.watch(card,false);
    queue.watch(card,true);
    expect(draw).toHaveBeenCalledOnce();
});
