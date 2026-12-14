import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {APIConfig,CharacterProfile} from '../../types';
import {withoutPetObservation} from '../activityBackup';
import {depart,dismissArrival,cardKey} from './raising';
import {emptyPets,parsePets,settle,togglePet,type PetState} from './state';
import {parseReturnNote,writeReturnNote} from './returnNote';
import {safeFetchJson} from '../safeApi';

let state:PetState;
vi.mock('./store',()=>({changePets:async(update:(s:PetState)=>void)=>update(state)}));
vi.mock('./commentary',()=>({readSlot:async()=>null,effectivePetApi:(_:unknown,__:unknown,api:APIConfig)=>api}));
vi.mock('../safeApi',async original=>({...await original<object>(),safeFetchJson:vi.fn()}));
const api={baseUrl:'https://example.invalid',model:'mock'} as APIConfig;
const author={id:'a',name:'小梨',systemPrompt:'不应发送的人设'} as CharacterProfile;
const respond=(content:string)=>({choices:[{message:{content}}]});
const backup=()=>parsePets(withoutPetObservation({id:'desktop_pet_v1',data:JSON.stringify(state)}).data);
function trip(write=true){
    depart(state,author,'travel',0,{id:'b',name:'桃'},0,()=>0,write);
    expect(backup().pets.a.outing?.writeNote).toBeUndefined();
    const end=state.pets.a.outing!.ends;
    settle(state,end);
    state=parsePets(JSON.stringify(state));
    return state.cards![0];
}
const request=(controller=new AbortController(),config=api)=>writeReturnNote({...state.cards![0]},author,config,[],controller.signal);
describe('旅行归来',()=>{
    beforeEach(()=>{
        vi.resetAllMocks();
        state=emptyPets();togglePet(state,'a',0);togglePet(state,'b',0);
        state.corpora={a:{hello:['你好呀'],afterSnack:['保密{名称}']},b:{hello:['同伴的日常']}};
    });
    it('只给本次返回的合影写一句，跨页面重复打开也只请求一次',async()=>{
        const card=trip();
        expect(card.pendingNote).toBe(true);
        expect(backup().cards![0].pendingNote).toBeUndefined();
        expect(safeFetchJson).not.toHaveBeenCalled();
        vi.mocked(safeFetchJson).mockResolvedValue(respond('<think>起草</think>新寄语'));
        const stale={...card};
        await Promise.all([request(),writeReturnNote(stale,author,api,[],new AbortController().signal)]);
        expect(safeFetchJson).toHaveBeenCalledTimes(1);
        const body=JSON.stringify(vi.mocked(safeFetchJson).mock.calls[0][1]?.body);
        expect(body).toContain('你好呀');
        expect(body).not.toMatch(/保密|同伴的日常|不应发送的人设/);
        expect(state.cards).toHaveLength(1);
        expect(card.c).toEqual(['a','b']);
        expect(backup().cards![0].note).toBe('新寄语');
    });
    it('离线、原有行程与未勾选均不请求，关闭后没有待写标志',async()=>{
        const local=trip(false);
        await request();
        local.pendingNote=true;
        await request(undefined,{} as APIConfig);
        expect(safeFetchJson).not.toHaveBeenCalled();
        local.pendingNote=true;
        dismissArrival(state,cardKey(local));
        expect(local.pendingNote).toBeUndefined();
    });
    it('中途跳过、失败或删卡都不回写旧数据',async()=>{
        const card=trip(),fallback=card.note;
        const ctl=new AbortController();
        vi.mocked(safeFetchJson).mockImplementationOnce(async()=>{ctl.abort();return respond('过期');});
        await request(ctl);
        expect(card.note).toBe(fallback);
        card.pendingNote=true;
        vi.mocked(safeFetchJson).mockRejectedValueOnce(Error('断网'));
        await expect(request()).rejects.toThrow('断网');
        expect(card.note).toBe(fallback);
        card.pendingNote=true;
        vi.mocked(safeFetchJson).mockImplementationOnce(async()=>{state.cards=[];return respond('过期');});
        await request();
        expect(state.cards).toEqual([]);
    });
    it('拒收长文、空白、指令标签和多段内容',()=>{
        for(const input of ['字'.repeat(65),' ', '<think>只有构思','<script>1</script>','甲\n乙','{"text":"未完成'])expect(()=>parseReturnNote(input)).toThrow();
    });
});
