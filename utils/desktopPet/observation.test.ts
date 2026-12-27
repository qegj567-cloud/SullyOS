import {describe,expect,it} from 'vitest';
import {AppID} from '../../types';
import { withoutPetObservation } from '../activityBackup';
import {emptyPets,parsePets} from './state';
import {mayObserve,observationDelay,observerIds,parseObservation,type Observation} from './observation';
import {SELF_PET_ID} from './self';
import { exportActivityTextAsset } from '../../test/fixtures/legacyBackupWriter';

const legacy:Observation={mode:'random',minutes:3,charId:'a',apps:[AppID.Launcher]};
const team={...legacy,charIds:['a','b','c']};
describe('借眼伙伴',()=>{
    it('自己的桌宠不能获得旧授权，混合队伍只允许已授权的角色借眼',()=>{
        const mine={...legacy,charId:SELF_PET_ID};
        const mixed={...mine,charIds:[SELF_PET_ID,'a']};
        expect(parseObservation(mine)).toBeUndefined();
        expect(parseObservation({...legacy,charIds:[SELF_PET_ID]})).toBeUndefined();
        expect(parseObservation(mixed)).toEqual(legacy);
        const state={enabled:true,active:[SELF_PET_ID,'b','a'],muted:[],observation:mixed};
        expect(state.active.filter(id=>mayObserve(state,id,AppID.Launcher))).toEqual(['a']);
        expect(mayObserve({...state,observation:mine},SELF_PET_ID,AppID.Launcher)).toBe(false);
    });
    it('旧的单人授权不扩展给出勤队友',()=>{
        expect(parseObservation(legacy)).toEqual(legacy);
        expect(observerIds(legacy)).toEqual(['a']);
        expect(observerIds(undefined)).toEqual([]);
        const state={enabled:true,active:['a','b'],muted:[],observation:legacy};
        expect(mayObserve(state,'a',AppID.Launcher)).toBe(true);
        expect(mayObserve(state,'b',AppID.Launcher)).toBe(false);
        expect(observationDelay(legacy,()=>0)).toBe(180000);
        expect(observationDelay(legacy,()=>1)).toBe(360000);
    });
    it('至多三人并去重，空选择不会回退到旧角色或当前主宠',()=>{
        expect(parseObservation({...legacy,charIds:['a','b','b','c','d']})).toEqual(team);
        expect(parseObservation({...legacy,charIds:['b']})).toEqual({...legacy,charId:'b'});
        expect(parseObservation({...legacy,charIds:[]})).toBeUndefined();
        expect(parseObservation({...legacy,charIds:null as never})).toBeUndefined();
        expect(parseObservation({...team,apps:[AppID.Settings,AppID.DesktopPet]})).toBeUndefined();
    });
    it('每位伙伴单独核对出勤、允许范围和回避列表',()=>{
        const state={enabled:true,active:['a','c','d'],muted:[],observation:team};
        expect(state.active.filter(id=>mayObserve(state,id,AppID.Launcher))).toEqual(['a','c']);
        expect(mayObserve(state,'b',AppID.Launcher)).toBe(false);
        expect(mayObserve(state,'c',AppID.Chat)).toBe(false);
        expect(mayObserve({...state,muted:[AppID.Launcher]},'c',AppID.Launcher)).toBe(false);
        expect(mayObserve({...state,enabled:false},'c',AppID.Launcher)).toBe(false);
    });
    it('本地重开保留三位伙伴，导出的桌宠档不带授权',()=>{
        const row={id:'desktop_pet_v1',data:JSON.stringify({...emptyPets(),observation:team})};
        expect(parsePets(row.data).observation).toEqual(team);
        expect(parsePets(withoutPetObservation(row).data).observation).toBeUndefined();
        expect(parsePets(exportActivityTextAsset(row)?.data).observation).toBeUndefined();
    });
});
