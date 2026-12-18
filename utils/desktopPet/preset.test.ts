// @vitest-environment jsdom
import {describe,it,expect,vi,afterEach} from 'vitest';
import {DB} from '../db';
import {createSpaceStorage,rawSpaceStorage,SESSION_SPACE_ID,isSharedSpaceKey} from '../userSpaces';
import {isCanaryDeviceStorageKey} from '../releaseChannel';
import {readSlot,saveSlot} from './preset';

const local='sullyos_canary_desktop_pet_secret_v1';
const view=createSpaceStorage(rawSpaceStorage!,SESSION_SPACE_ID);
const config={baseUrl:'https://pet.example/v1',model:'fixture',apiKey:'test-only-key'};
afterEach(()=>{vi.restoreAllMocks();view.removeItem(local);});
describe('桌宠配置与本机密钥',()=>{
    it('密钥不写进旧版可以导出的资源，不跨用户或接口复用',async()=>{
        let row='';
        vi.spyOn(DB,'saveAsset').mockImplementation(async (_id,data)=>{row=data;});
        vi.spyOn(DB,'getAsset').mockImplementation(async ()=>row);
        await saveSlot({config});
        expect(isCanaryDeviceStorageKey(local)).toBe(true);
        expect(isSharedSpaceKey(local)).toBe(false);
        expect(createSpaceStorage(rawSpaceStorage!,'other').getItem(local)).toBeNull();
        expect(row).not.toContain(config.apiKey);
        expect((await readSlot())?.config).toMatchObject(config);
        row=row.replace('pet.example','other.example');
        expect((await readSlot())?.config.apiKey).toBe('');
        await saveSlot(null);
        expect(view.getItem(local)).toBeNull();
        expect(await readSlot()).toBeNull();
    });
    it('切换预设写入失败时仍能使用先前配置',async()=>{
        let row='';
        const write=vi.spyOn(DB,'saveAsset').mockImplementation(async (_id,data)=>{row=data;});
        vi.spyOn(DB,'getAsset').mockImplementation(async ()=>row);
        await saveSlot({presetId:'one',config});
        write.mockRejectedValueOnce(new Error('full'));
        await expect(saveSlot({presetId:'two',config:{...config,apiKey:'another'}})).rejects.toThrow('full');
        expect(await readSlot()).toMatchObject({presetId:'one',config});
        expect(row).not.toContain(config.apiKey);
    });
});

it('同轮只读一次桌宠存档，悬浮层过滤收回的伙伴，阵容和照顾保留全部成员',async()=>{
    const {readPets,changePets}=await import('./store');
    const {readActivePets}=await import('./petSubscription');
    const {emptyPets,PET_STATE_KEY,togglePet,setPetReleased}=await import('./state');
    const s=emptyPets();
    for(const id of ['a','b'])togglePet(s,id);
    s.enabled=true;
    s.primaryId='a';
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(s));
    await changePets(state=>{setPetReleased(state,'a',false);});
    const query=vi.spyOn(DB,'getAsset');
    const [visible,settings]=await Promise.all([readActivePets(),readPets()]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(visible?.active).toEqual(['b']);
    expect(visible?.pets).toBe(settings.pets);
    expect(settings.active).toEqual(['a','b']);
    expect(settings.primaryId).toBe('a');
    await changePets(state=>{setPetReleased(state,'b',false);});
    expect(await readActivePets()).toBeNull();
    await changePets(state=>{setPetReleased(state,'a',true);});
    expect((await readActivePets())?.active).toEqual(['a']);
});

it('自动观察只在本机生效，旧版即使原样搬走数据库也不会自动开启',async()=>{
    const {AppID}=await import('../../types');
    const {readPets,changePets}=await import('./store');
    const {emptyPets,PET_STATE_KEY}=await import('./state');
    const {withoutPetObservation}=await import('../activityBackup');
    const {updateLocalObservation}=await import('./localObservation');
    const consent='sullyos_canary_desktop_pet_consent_v1';
    const spec={mode:'random' as const,minutes:3 as const,charId:'a',apps:[AppID.Launcher]};
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify({...emptyPets(),observation:spec}));
    expect((await readPets()).observation).toBeUndefined();
    await changePets(state=>{state.observation=spec;state.enabled=true;state.active=['a'];state.pets.a={x:.5,y:.5,mood:90,satiety:90,energy:90,tick:Date.now(),lastPat:0};});
    await changePets(state=>{state.coins++;});
    expect((await readPets()).observation).toEqual(spec);
    const {readActivePets}=await import('./petSubscription');
    const query=vi.spyOn(DB,'getAsset');
    const [visible,settings]=await Promise.all([readActivePets(),readPets()]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(visible).toBe(settings);
    expect(visible?.observation).toEqual(spec);
    const row={id:PET_STATE_KEY,data:(await DB.getAsset(PET_STATE_KEY))!};
    expect(JSON.parse(row.data)).not.toHaveProperty('observation');
    expect(JSON.parse(row.data).observationRef).toBeTruthy();
    expect(JSON.parse(withoutPetObservation(row).data)).not.toHaveProperty('observationRef');
    expect(isCanaryDeviceStorageKey(consent)).toBe(true);
    expect(isSharedSpaceKey(consent)).toBe(false);
    const restore=updateLocalObservation(emptyPets());
    expect((await readActivePets())?.observation).toBeUndefined();
    expect((await readPets()).observation).toBeUndefined();
    restore();
    expect((await readPets()).observation).toEqual(spec);
    await changePets(state=>{delete state.observation;});
    expect(view.getItem(consent)).toBeNull();
    await DB.saveAsset(PET_STATE_KEY,row.data);
    expect((await readPets()).observation).toBeUndefined();
});
