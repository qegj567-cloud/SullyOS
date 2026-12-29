// @vitest-environment jsdom
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import {DB} from '../db';
import {startAndroidPet,stopAndroidPet,syncReleasedAndroidPets} from './androidPet';
import {emptyPets,parsePets,PET_STATE_KEY,snacks,togglePet} from './state';

type Feed={petId:string;ticket:string;kind:'care'};
const bridge=vi.hoisted(()=>({
    receive:undefined as undefined|((event:Feed)=>Promise<void>),
    claim:vi.fn(),finishCare:vi.fn(),event:vi.fn(),
}));
vi.mock('@capacitor/core',()=>({
    Capacitor:{isNativePlatform:()=>true,getPlatform:()=>'android',isPluginAvailable:()=>true},
    registerPlugin:()=>({
        getStatus:async()=>({}),start:async({petId}:Feed)=>({activePetId:petId}),stop:async()=>({}),
        addListener:async(_:string,fn:typeof bridge.receive)=>{bridge.receive=fn;},
        claim:bridge.claim,finishCare:bridge.finishCare,care:async()=>{},
    }),
}));
vi.mock('./androidFrames',()=>({renderAndroidPetFrames:async()=>({idle:'png'}),androidPetSizeDp:()=>80}));
vi.mock('./actions',()=>({petEvent:bridge.event}));

const char={id:'feed-test',name:'私人名字'} as CharacterProfile;
const food={kind:'feed',index:0,price:snacks[0].cost};
const stored=async()=>parsePets(await DB.getAsset(PET_STATE_KEY));
let request:Feed;
beforeEach(async()=>{
    const state=emptyPets();
    togglePet(state,char.id);
    state.enabled=true;
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(state));
    syncReleasedAndroidPets([char.id]);
    const result=await startAndroidPet(char,80,()=>true,state);
    request={kind:'care',petId:result!.activePetId!,ticket:'once'};
    bridge.finishCare.mockResolvedValue(undefined);
    vi.spyOn(document,'hidden','get').mockReturnValue(true);
});
afterEach(async()=>{
    await stopAndroidPet();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

it('退到桌面后投喂，回执丢失只补发结果，重复通知不再扣币或记手记',async()=>{
    const before=await stored();
    vi.spyOn(Date,'now').mockReturnValue(before.pets[char.id].tick+24*60_000);
    bridge.claim.mockResolvedValueOnce({...food,expiresAt:Date.now()+8000}).mockResolvedValueOnce({});
    bridge.finishCare.mockRejectedValueOnce(Error('lost'));
    await bridge.receive!(request);
    await bridge.receive!(request);
    const after=await stored();
    expect(after.coins).toBe(before.coins-food.price);
    expect(after.pets[char.id].satiety).toBe(before.pets[char.id].satiety+snacks[0].food);
    // Two missed recovery intervals and one snack, despite two deliveries.
    expect(after.pets[char.id].energy).toBe(before.pets[char.id].energy+2+5);
    expect(after.journal).toHaveLength(1);
    expect(after.journal[0].trigger).toBe('snack');
    expect(bridge.event.mock.calls).toEqual([['投喂']]);
    expect(bridge.finishCare).toHaveBeenCalledTimes(2);
    const [[first],[retry]]=bridge.finishCare.mock.calls;
    expect(first).toEqual(retry);
    expect(retry).toMatchObject({petId:request.petId,ticket:request.ticket,state:{coins:after.coins,energy:after.pets[char.id].energy}});
    expect(JSON.stringify(retry)).not.toMatch(/私人名字|feed-test|journal|lost/);
});

it.each([
    [{...food,expiresAt:Date.now()-1000},'操作已失效'],
    [{...food,price:999,expiresAt:Number.MAX_SAFE_INTEGER},'点心已变，请重新选择'],
])('过期或变价时不扣币，回传固定提示',async(cmd,error)=>{
    const before=await stored();
    bridge.claim.mockResolvedValueOnce(cmd);
    await bridge.receive!(request);
    expect(await stored()).toEqual(before);
    expect(bridge.finishCare).toHaveBeenCalledWith({petId:request.petId,ticket:request.ticket,error});
    expect(bridge.event.mock.calls).toEqual([['桌面养成失败']]);
});
