import {expect,it} from 'vitest';
import {AppID} from '../../types';
import {LANDMARKS} from './islands';
import {emptyPets,parsePets,type Entry} from './state';
import {travelLetter,rememberLetter} from './travelLetter';

const a={id:'a',name:'小葵'},b={id:'b',name:'小桃'};
const card={s:9,c:[a.id,b.id],t:100,v:0,story:'带回来一片雪。',read:true as const};
const line={charId:a.id,charName:a.name,text:'寄了一封信。'};
const trip:Entry={id:'trip',trigger:'task',appId:AppID.DesktopPet,appLabel:LANDMARKS[9].name,timestamp:100,lines:[line]};
it('空白卡不补本地见闻',()=>{
    const s=emptyPets(),blank={...card,story:undefined};
    s.cards=[blank];
    rememberLetter(s,blank,a);
    expect(s.journal).toEqual([]);
    expect(travelLetter(s,blank,a.id).text).toBe('');
});
it('翻过的信还没有故事，旧寄语保留，同一时间的打工记录不受影响',()=>{
    const s=emptyPets();s.cards=[card];
    s.journal=[{...trip,id:'job',appLabel:'街角巡逻',experience:{kind:'afterWork',label:'街角巡逻'}},
        {...trip,lines:[line,{...line,text:'以前写的寄语'}]}];
    expect(travelLetter(s,card,a.id).recorded).toBe(false);
    rememberLetter(s,card,a);rememberLetter(s,card,a);
    expect(s.journal[0].lines).toHaveLength(1);
    expect(s.journal[1].lines.map(l=>l.text)).toEqual([line.text,'以前写的寄语',travelLetter(s,card,a.id).text]);
    expect(travelLetter(parsePets(JSON.stringify(s)),card,a.id).recorded).toBe(true);
    expect(travelLetter(s,card,b.id).recorded).toBe(false);
});
it('同游伙伴各自收录，删掉手记后能重新收录，旧存档可回看',()=>{
    const s=emptyPets();s.cards=[card];
    rememberLetter(s,card,b);rememberLetter(s,card,b);
    expect(s.journal).toHaveLength(1);
    expect(travelLetter(s,card,a.id).recorded).toBe(false);
    expect(travelLetter(s,card,b.id).recorded).toBe(true);
    s.journal[0].id='postcard_100_b';
    expect(travelLetter(s,card,b.id).recorded).toBe(true);
    s.journal=[];
    expect(travelLetter(s,card,b.id).recorded).toBe(false);
    rememberLetter(s,card,b);
    expect(s.journal).toHaveLength(1);
});
