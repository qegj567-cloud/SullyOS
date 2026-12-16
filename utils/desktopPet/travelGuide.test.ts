import {describe,it,expect} from 'vitest';
import {emptyPets,parsePets,togglePet,settle} from './state';
import {LANDMARKS} from './islands';
import {travelIntro} from './travelIntro';
import {travelStories} from './travelStories';
import {collectedPrints,depart,postcardNote,printId,removePostcard} from './raising';

describe('本地群岛图鉴',()=>{
    it('每一站都有独立的风景和特印故事',()=>{
        expect(Object.keys(travelIntro).sort()).toEqual(LANDMARKS.map(l=>l.id).sort());
        expect(new Set(Object.values(travelIntro)).size).toBe(LANDMARKS.length);
        for(const line of Object.values(travelIntro))expect(Array.from(line).length).toBeLessThanOrEqual(60);
        expect(Object.keys(travelStories).sort()).toEqual(LANDMARKS.map(l=>l.id).sort());
        const lines=Object.values(travelStories).flat();
        expect(new Set(lines).size).toBe(LANDMARKS.length*2);
        for(const line of lines)expect(line).toMatch(/^[^\n\r]{1,64}$/);
    });

    it('双人重复来信按版别分别盖章，整理相册和重载不会丢进度',()=>{
        const s=emptyPets();
        for(const id of ['a','b','c'])togglePet(s,id,0);
        let now=1;
        for(const chance of [.5,.1,.1]){
            let draw=0;
            depart(s,{id:'a',name:'梨'},'travel',0,{id:'b',name:'桃'},now,()=>draw++===0?0:chance);
            now=s.pets.a.outing!.ends;
            settle(s,now);
        }
        const first=travelStories[LANDMARKS[0].id];
        expect(s.cards!.map(c=>c.v)).toEqual([0,1,1]);
        expect(s.cards!.map(postcardNote)).toEqual(['','','']);
        expect(postcardNote({...s.cards![0],note:first[0]})).toBe('');
        expect(postcardNote({...s.cards![0],note:'已生成的寄语'})).toBe('已生成的寄语');
        expect(s.pets.a.prints).toEqual([0,1]);
        expect(s.pets.b.prints).toEqual([0,1]);
        for(const c of [...s.cards!])removePostcard(s,c);
        const saved=parsePets(JSON.stringify(s));
        expect(saved.cards).toEqual([]);
        for(const id of ['a','b'])expect(collectedPrints(saved,id)).toEqual(new Set([0,1]));
        expect(collectedPrints(saved,'c').size).toBe(0);
    });

    it('旧信可补录，单独的到访章无法推测版别',()=>{
        const s=emptyPets();
        togglePet(s,'a',0);togglePet(s,'b',0);
        s.pets.a.visited=[3,5];
        s.pets.b.visited=[3];
        const card={s:3,c:['a','b'],v:1,t:123};
        s.cards=[card];
        expect(postcardNote(card)).toBe('');
        const expected=new Set([printId(3,1)]);
        expect(collectedPrints(s,'a')).toEqual(expected);
        removePostcard(s,card);
        expect(collectedPrints(s,'a')).toEqual(expected);
        expect(collectedPrints(s,'b')).toEqual(expected);
        expect(s.pets.a.visited).toEqual([3,5]);
    });
});
