import {afterEach, expect, it, vi} from 'vitest';
import {DB} from '../db';
import {AppID} from '../../types';
import {emptyPets, hasActivePets, parsePetRecord, PET_STATE_KEY,releasedPets} from './petRecord';
import {petSnapshot,petHelpSnapshot} from './snapshot';
import {parsePets, togglePet,replacePetSlot,setPetReleased} from './state';
import {SELF_PET_ID} from './self';
import {mayObserve} from './observation';

afterEach(()=>vi.restoreAllMocks());

it('旧档贴边按出勤伙伴拆开，展开一位不改变其他人，后来的伙伴不继承',async()=>{
    const initial=emptyPets();
    initial.enabled=true;
    for(const id of ['a','b'])togglePet(initial,id);
    const state=parsePets(JSON.stringify({...initial,peek:true}));
    expect(state).not.toHaveProperty('peek');
    expect(state.pets.a.peek).toBe(true);
    expect(state.pets.b.peek).toBe(true);
    state.pets.a.peek=false;
    togglePet(state,'c');
    const restored=parsePets(JSON.stringify(state));
    expect(restored.active.filter(id=>restored.pets[id].peek)).toEqual(['b']);
    restored.observation={mode:'interval',minutes:3,charId:'a',charIds:['a','b'],apps:[AppID.Launcher]};
    expect(mayObserve(restored,'a',AppID.Launcher)).toBe(true);
    expect(mayObserve(restored,'b',AppID.Launcher)).toBe(false);
    vi.spyOn(DB,'getAsset').mockImplementation(async id=>id===PET_STATE_KEY?JSON.stringify(restored):null);
    expect(await petHelpSnapshot()).toMatchObject({贴边收纳:'1 位',桌宠已放出:'3'});
});

it('收回只影响所选伙伴的桌面显示和借眼，保留原位、主宠和任务，最后一位也能单独放回',async()=>{
    const s=emptyPets();
    for(const id of ['a','b',SELF_PET_ID])togglePet(s,id);
    s.primaryId='b';
    s.pets.b.task={kind:'work',name:'便利店',ends:1234};
    s.observation={mode:'interval',minutes:3,charId:'b',charIds:['a','b'],apps:[AppID.Launcher]};
    const legacy=parsePets(JSON.stringify(s));
    expect(setPetReleased(legacy,'b',true)).toBe(true);
    expect(releasedPets(legacy)).toEqual(s.active);
    expect(setPetReleased(legacy,'b',false)).toBe(true);
    expect(setPetReleased(legacy,'b',false)).toBe(false);
    expect(setPetReleased(legacy,'missing',false)).toBe(false);
    const saved=parsePets(JSON.stringify(legacy));
    expect(saved).toMatchObject({active:s.active,primaryId:'b',pets:s.pets,recalledIds:['b'],enabled:true});
    expect(releasedPets(saved)).toEqual(['a',SELF_PET_ID]);
    expect(mayObserve(saved,'b',AppID.Launcher)).toBe(false);
    expect(mayObserve(saved,'a',AppID.Launcher)).toBe(true);
    vi.spyOn(DB,'getAsset').mockImplementation(async id=>id===PET_STATE_KEY?JSON.stringify(saved):null);
    for(const read of [petSnapshot,petHelpSnapshot]){
        expect(await read()).toMatchObject({桌宠出勤:'3',桌宠已放出:'2',桌宠启用:'开'});
    }
    setPetReleased(saved,SELF_PET_ID,false);
    setPetReleased(saved,'a',false);
    expect(hasActivePets(saved)).toBe(false);
    expect(saved.enabled).toBe(false);
    const again=parsePets(JSON.stringify(saved));
    setPetReleased(again,'b',true);
    expect(releasedPets(again)).toEqual(['b']);
    expect(mayObserve(again,'b',AppID.Launcher)).toBe(true);
    setPetReleased(again,'a',true);
    setPetReleased(again,SELF_PET_ID,true);
    expect(again.recalledIds).toBeUndefined();
});

it('换人保留该位的放出状态，休息后不残留收回标记，旧记录忽略无效标记',()=>{
    const s=emptyPets();
    for(const id of ['a','b'])togglePet(s,id);
    s.enabled=true;
    const saved=parsePetRecord(JSON.stringify({...s,recalledIds:['b','b','deleted']}));
    expect(saved.recalledIds).toEqual(['b']);
    replacePetSlot(saved,1,'c');
    expect(saved.recalledIds).toEqual(['c']);
    replacePetSlot(saved,0,'d');
    expect(releasedPets(saved)).toEqual(['d']);
    togglePet(saved,'c');
    expect(saved.recalledIds).toBeUndefined();
    togglePet(saved,'c');
    expect(releasedPets(saved)).toEqual(['d','c']);
    expect(parsePetRecord(JSON.stringify({...s,recalledIds:'a'}))).not.toHaveProperty('recalledIds');
});

it('旧存档保留碎碎念开关，移除旧间隔，不改变自动借眼的授权或频率',async()=>{
    const s=emptyPets();
    expect(s).not.toHaveProperty('cooldown');
    togglePet(s,'one');
    const observation={mode:'interval',charId:'one',minutes:15,apps:[AppID.Launcher]};
    for(const cooldown of [3,8,15]){
        const raw=JSON.stringify({...s,cooldown,auto:true,observation});
        const saved=parsePets(raw);
        expect(saved).toMatchObject({auto:true,observation});
        expect(saved).not.toHaveProperty('cooldown');
    }
    expect(parsePets(JSON.stringify({...s,cooldown:3,auto:true})).observation).toBeUndefined();
    vi.spyOn(DB,'getAsset').mockImplementation(async id=>id===PET_STATE_KEY?JSON.stringify({...s,cooldown:8}):null);
    expect((await petHelpSnapshot()).本地碎碎念).toBe('关');
    s.auto=true;
    expect((await petHelpSnapshot()).本地碎碎念).toBe('约每1分钟');
});

it('only starts the stage for enabled, existing members and keeps the v1 roster rules',()=>{
    const s=emptyPets();
    expect(hasActivePets(parsePetRecord(null))).toBe(false);
    togglePet(s,'one');
    expect(hasActivePets(s)).toBe(false);
    s.enabled=true;
    s.active=['missing'];
    expect(hasActivePets(parsePetRecord(JSON.stringify(s)))).toBe(false);
    s.active.push('one','one');
    const raw=JSON.stringify(s);
    expect(parsePetRecord(raw).active).toEqual(parsePets(raw).active);
    expect(hasActivePets(parsePetRecord(raw))).toBe(true);
    expect(()=>parsePetRecord('{"version":2}')).toThrow();
});

it('reports the same fixed startup flags without exposing invalid or private lines',async()=>{
    const s=emptyPets();
    togglePet(s,'one');
    s.corpora={one:{hello:['<script>']}};
    vi.spyOn(DB,'getAsset').mockImplementation(async id=>id===PET_STATE_KEY?JSON.stringify(s):null);
    expect(await petSnapshot()).toEqual({
        桌宠明暗:'亮版',桌宠光点:'开',桌宠背景:'默认',桌宠切回手办:'无',
        桌宠语料包:'无',桌宠借眼:'仅手动',桌宠启用:'关',桌宠出勤:'1',桌宠已放出:'0',桌宠独立API:'未设置'
    });
    s.corpora.one.hello=['私人台词'];
    expect((await petSnapshot()).桌宠语料包).toBe('有');
});

it.each([['mint','原三色'],['#edc560','新增预设'],['#987abc','自定义'],['私人文字','原三色']])('桌宠主题色只提供固定档位 %s',async(theme,kind)=>{
    const raw=JSON.stringify({...emptyPets(),theme});
    vi.spyOn(DB,'getAsset').mockImplementation(async id=>id===PET_STATE_KEY?raw:null);
    const stats=await petSnapshot();
    const help=await petHelpSnapshot();
    expect(stats.桌宠背景).toBe(kind==='原三色'?'默认':`默认·${kind}色`);
    expect(help.桌宠主题色).toBe(kind);
    expect(JSON.stringify([stats,help])).not.toContain(theme);
});

it('只上报固定舞台选项，冷启动不读背景，也不传图片标识或存档原文',async()=>{
    const s = {...emptyPets(),stillIds:['private-char'],tide:'night',glints:false,backdropId:'desktop_pet_bg_967f322c-41c0-4d74-8894-fc6ad3d8ab09'};
    const get=vi.spyOn(DB,'getAsset').mockImplementation(async id=>id===PET_STATE_KEY?JSON.stringify(s):null);
    for(const snapshot of [petSnapshot,petHelpSnapshot]){
        const flags=await snapshot();
        expect(flags).toMatchObject({桌宠明暗:'暗版',桌宠光点:'关',桌宠背景:'自定义'});
        expect(JSON.stringify(flags)).not.toContain(s.backdropId);
        expect(flags.桌宠切回手办).toBe('有');
        expect(JSON.stringify(flags)).not.toContain('private-char');
    }
    expect(get).not.toHaveBeenCalledWith(s.backdropId);
    Object.assign(s,{tide:'private-theme',glints:'private-lights',backdropId:'private-asset',stillIds:'private-char'});
    const safe=await petSnapshot();
    expect(safe.桌宠切回手办).toBe('无');
    expect(safe).toMatchObject({桌宠明暗:'亮版',桌宠光点:'开',桌宠背景:'默认'});
    expect(JSON.stringify(safe)).not.toContain('private-');
});
