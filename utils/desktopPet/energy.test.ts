import {describe,expect,it} from 'vitest';
import {depart} from './raising';
import {emptyPets,feed,parsePets,replacePetSlot,setPetReleased,settle,snacks,togglePet,type PetState} from './state';
import { exportActivityTextAsset } from '../../test/fixtures/legacyBackupWriter';

const minute=60_000, a={id:'a',name:'阿梨'}, b={id:'b',name:'小和'};
const reload=(s:PetState)=>parsePets(JSON.stringify(s));
function roster(...ids:string[]){
    const s=emptyPets();
    for(const id of ids)togglePet(s,id,0);
    setPetReleased(s,ids[0],true,0);
    return s;
}

describe('桌宠元气',()=>{
    it('放出后每休息十分钟回一点，收回和换位暂停，进度跟随本人',()=>{
        const s=roster('a');
        setPetReleased(s,'a',false,6*minute);
        const saved=parsePets(exportActivityTextAsset({id:'desktop_pet_v1',data:JSON.stringify(s)})!.data);
        settle(saved,120*minute);
        expect(saved.pets.a.energy).toBe(90);
        setPetReleased(saved,'a',true,120*minute);
        replacePetSlot(saved,0,'b',122*minute);
        settle(saved,132*minute);
        expect([saved.pets.a.energy,saved.pets.b.energy]).toEqual([90,91]);
        replacePetSlot(saved,0,'a',132*minute);
        settle(saved,134*minute-1);
        expect(saved.pets.a.energy).toBe(90);
        settle(saved,134*minute);
        expect(saved.pets.a.energy).toBe(91);
    });

    it('余额不足不补元气，免费饼干也补五点，最高一百',()=>{
        const s=roster('a');
        s.coins=0;
        expect(()=>feed(s,'a',0)).toThrow('团子币不够');
        expect(s.pets.a.energy).toBe(90);
        const free=snacks.findIndex(snack=>snack.cost===0);
        feed(s,'a',free);
        expect(s.pets.a.energy).toBe(95);
        settle(s,10*minute);
        feed(s,'a',free);
        expect(s.pets.a.energy).toBe(100);
        expect(s.coins).toBe(0);
    });

    it('打工扣五点，归来不返还，满值休息不预存恢复时间',()=>{
        const s=roster('a');
        settle(s,365*minute);
        expect(s.pets.a.energy).toBe(100);
        depart(s,a,'work',0,undefined,365*minute,()=>.1);
        expect(s.pets.a.energy).toBe(95);
        const end=s.pets.a.outing!.ends;
        settle(s,end);
        settle(s,end+10*minute-1);
        expect(s.pets.a.energy).toBe(95);
        settle(s,end+10*minute);
        expect(s.pets.a.energy).toBe(96);
    });

    it('进修不扣元气，学习时间也不计入休息',()=>{
        const s=roster('a');
        depart(s,a,'study',0,undefined,0,()=>.1);
        expect(s.pets.a.energy).toBe(90);
        settle(s,s.pets.a.outing!.ends);
        expect(s.pets.a.energy).toBe(90);
    });

    it('元气保底仍能出行，失败不扣，旅途中收回再放出不重复恢复',()=>{
        const s=roster('a','b');
        s.pets.a.energy=22;
        s.pets.b.energy=20;
        expect(()=>depart(s,a,'travel',0,a,minute)).toThrow();
        expect(s.pets.a.energy).toBe(22);
        depart(s,a,'travel',0,b,minute,()=>.1);
        const end=s.pets.a.outing!.ends;
        expect([s.pets.a.energy,s.pets.b.energy]).toEqual([20,20]);
        setPetReleased(s,'a',false,2*minute);
        setPetReleased(s,'a',true,3*minute);
        setPetReleased(s,'b',false,4*minute);
        settle(s,end+9*minute);
        expect([s.pets.a.energy,s.pets.b.energy]).toEqual([21,20]);
        setPetReleased(s,'b',true,end+60*minute);
        settle(s,end+69*minute);
        expect(s.pets.b.energy).toBe(21);
    });

    it.each(['a','b'])('双人同游每人扣五点，离线恢复与先结算归来一致，先读取 %s',first=>{
        const s=roster(first,first==='a'?'b':'a');
        setPetReleased(s,'b',false,3*minute);
        setPetReleased(s,'b',true,5*minute);
        depart(s,a,'travel',0,b,8*minute,()=>.1);
        const end=s.pets.a.outing!.ends,offline=reload(s);
        const values=(state:PetState)=>[state.pets.a.energy,state.pets.b.energy];
        expect(values(s)).toEqual([85,85]);
        settle(s,end);
        expect(values(s)).toEqual([85,85]);
        // 出门前已分别休息 8 分钟和 6 分钟，回来后各自续算。
        for(const state of [s,offline]){
            settle(state,end+13*minute);
            settle(state,end+13*minute);
            expect(values(state)).toEqual([87,86]);
            expect(state.cards).toHaveLength(1);
        }
    });

    it('旧版旅行只返还领队五点，重复结算不把在途时间算作休息',()=>{
        const s=roster('a','b');
        const trip={kind:'travel' as const,index:0,start:0,ends:15*minute,roll:.1,score:0,fallback:0,mate:'b'};
        s.pets.a.outing={...trip,name:a.name};
        s.pets.b.outing={...trip,name:b.name,lead:'a'};
        s.pets.a.energy=85;
        for(const pet of Object.values(s.pets))delete pet.energyClock;
        const saved=reload(s);
        settle(saved,trip.ends);
        settle(saved,trip.ends);
        expect([saved.pets.a.energy,saved.pets.b.energy]).toEqual([90,90]);
        settle(saved,trip.ends+10*minute);
        expect([saved.pets.a.energy,saved.pets.b.energy]).toEqual([91,91]);
        expect(saved.cards).toHaveLength(1);
    });

    it('旧 task 仍返还五点并只付一次工钱',()=>{
        const s=roster('a');
        delete s.pets.a.energyClock;
        s.pets.a.energy=85;
        s.pets.a.task={kind:'work',name:a.name,ends:15*minute};
        const saved=reload(s);
        settle(saved,15*minute);
        settle(saved,15*minute);
        expect(saved.pets.a.energy).toBe(90);
        expect(saved.coins).toBe(s.coins+18);
        settle(saved,25*minute);
        expect(saved.pets.a.energy).toBe(91);
    });
});
