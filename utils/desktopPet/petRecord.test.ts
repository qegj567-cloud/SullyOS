import {afterEach, expect, it, vi} from 'vitest';
import {DB} from '../db';
import {AppID} from '../../types';
import {emptyPets, hasActivePets, parsePetRecord, PET_STATE_KEY} from './petRecord';
import {petSnapshot,petHelpSnapshot} from './snapshot';
import {parsePets, togglePet} from './state';

afterEach(()=>vi.restoreAllMocks());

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
        桌宠语料包:'无',桌宠借眼:'仅手动',桌宠启用:'关',桌宠出勤:'1',桌宠独立API:'未设置'
    });
    s.corpora.one.hello=['私人台词'];
    expect((await petSnapshot()).桌宠语料包).toBe('有');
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
