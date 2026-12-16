import {describe,expect,it} from 'vitest';
import {nextIdleTurn,type IdleSlot,chooseIdleAct,dockTricks,idleDelay,standingTricks} from './idleMotion';
const all=[...standingTricks,...dockTricks,'idle','snack','hang','hideChat','peek','walkStride','study','lift','point','land','pat','lieBubble','unknown'];
const catalogue=all.map(id=>({id,label:id,duration:2,count:1}));
describe('桌宠按停靠位置挑选动作',()=>{
    it('底栏各自有首轮时间，普通伙伴、输入框和其他伙伴不会重置它',()=>{
        const due=new Map<IdleSlot,number>();
        const first=nextIdleTurn(due,['a','b'],true,0,()=>.99);
        expect(first).toEqual({slot:'a',at:29900});
        expect(nextIdleTurn(due,['a','b'],false,10000)).toEqual(first);
        due.set('a',0);
        expect(nextIdleTurn(due,['a','b'],true,35000,()=>.5)).toEqual({slot:'b',at:29900});
        expect(due.get('a')).toBe(75000);
        expect(nextIdleTurn(due,['a'],true,41000)?.slot).toBe('a');
        expect(due.has('b')).toBe(false);
    });
    it('只在 20～60 秒区间重新抽取',()=>{
        expect(idleDelay(()=>0)).toBe(20_000);
        expect(idleDelay(()=>.999999)).toBe(60_000);
    });
    it('侧边不自行表演，底栏和站立的候选动作不重叠',()=>{
        expect(chooseIdleAct(catalogue,'side')).toBeUndefined();
        for(const [place,ids] of [['dock',dockTricks],['floor',standingTricks]] as const){
            const found=ids.map((_,i)=>chooseIdleAct(catalogue,place,undefined,()=>(i+.5)/ids.length)?.id);
            expect(found).toEqual(ids);
            for(const id of ids)expect(chooseIdleAct(catalogue,place,id,()=>0)?.id).not.toBe(id);
        }
        expect(dockTricks.some(id=>(standingTricks as readonly string[]).includes(id))).toBe(false);
    });
    it('多人节目和未知动作不混入单人随机动作',()=>{
        expect(chooseIdleAct([{...catalogue[0],count:2},catalogue.at(-1)!],'floor')).toBeUndefined();
    });
});
