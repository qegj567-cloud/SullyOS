// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {AppID,type APIConfig,type CharacterProfile,type UserProfile} from '../../types';
import {DB} from '../db';
import {PetObservationSettings} from '../../components/desktopPet/PetObservationSettings';
import Stage from '../../components/desktopPet/DesktopPetStage';
import {openPetChat,petChat,savePetCard} from './actions';
import {comment,screenSummary} from './commentary';
import {SELF_PET_ID,selfPetCharacter} from './self';
import {PET_STATE_KEY} from './petRecord';
import {petHelpSnapshot,petSnapshot} from './snapshot';
import {emptyPets,togglePet,type PetState} from './state';
import {capturePetView} from './view';

const os=vi.hoisted(()=>({
    activeApp:'launcher',isLocked:false,
    userProfile:{name:'小橙',avatar:'mine.png'},
    characters:[{id:'friend',name:'小绿',avatar:'friend.png'}],
    openApp:vi.fn(),setActiveCharacterId:vi.fn(),
}));
vi.mock('../../context/OSContext',()=>({useOS:()=>os}));
vi.mock('./store',()=>({changePets:vi.fn(),usePetSettlement:vi.fn()}));
vi.mock('../../components/desktopPet/PetFigure',()=>({default:()=>null}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

function myPet(){
    const state=emptyPets();
    state.enabled=true;
    togglePet(state,SELF_PET_ID);
    state.primaryId=SELF_PET_ID;
    return state;
}
function mount(){
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
    vi.stubGlobal('ResizeObserver',class { observe(){} unobserve(){} disconnect(){} });
    const host=document.createElement('div'),root=createRoot(host);
    document.body.append(host);
    return {host,root,close:()=>{act(()=>root.unmount());host.remove();}};
}
it('帮助摘要说明只有自己时无法借眼，冷启动统计沿用授权模式且不透出身份',async()=>{
    const state=myPet();
    vi.spyOn(DB,'getAsset').mockImplementation(async key=>key===PET_STATE_KEY?JSON.stringify(state):null);
    expect((await petHelpSnapshot()).桌宠借眼).toContain('无法借眼');
    const snapshot=await petSnapshot();
    expect(snapshot.桌宠借眼).toBe('仅手动');
    expect(JSON.stringify(snapshot)).not.toContain(SELF_PET_ID);
    togglePet(state,'friend');
    expect((await petHelpSnapshot()).桌宠借眼).toBe('仅手动');
});
it('自己的悬浮桌宠能打开手记和出门，借眼锁定，角色仍可分享图文',()=>{
    const state=myPet();
    togglePet(state,'friend');
    const {host,root,close}=mount();
    try{
        act(()=>root.render(createElement(Stage,{state})));
        const actors=host.querySelectorAll<HTMLButtonElement>('.pet-actor');
        expect(actors.length).toBe(2);
        act(()=>actors[0].click());
        const hero=host.querySelector<HTMLButtonElement>('.pm-btn-hero')!;
        expect(hero.disabled).toBe(true);
        expect(host.textContent).toContain('出门');
        expect(host.textContent).toContain('手记');
        expect(host.textContent).not.toMatch(/去私聊|吐槽当前页|只看文字|看图/);
        act(()=>actors[1].click());
        act(()=>host.querySelector<HTMLButtonElement>('.pm-btn-hero')!.click());
        expect(host.textContent).toContain('只看文字');
        expect(host.textContent).toContain('看图');
    }finally{close();}
});
it('自己单独出勤时仍可撤销旧授权，混合出勤时只列角色且不代选',()=>{
    const state=myPet();
    state.observation={charId:'friend',mode:'random',minutes:3,apps:[AppID.Launcher]};
    const {host,root,close}=mount();
    const render=()=>act(()=>root.render(createElement(PetObservationSettings,{
        state,apps:[{id:AppID.Launcher,name:'桌面'}],change:(fn:(s:PetState)=>void)=>fn(state),
    })));
    try{
        render();
        expect(host.querySelector('[aria-label="借眼方式"]')).toBeNull();
        expect(host.textContent).toContain('自己的桌宠不能借眼');
        act(()=>host.querySelector<HTMLButtonElement>('.pet-vision-stop')!.click());
        expect(state.observation).toBeUndefined();
        act(()=>root.render(null));
        togglePet(state,'friend');
        render();
        act(()=>host.querySelectorAll<HTMLButtonElement>('[aria-label="借眼方式"] button')[1].click());
        const options=host.querySelectorAll<HTMLInputElement>('.tide-observer input');
        expect(options).toHaveLength(1);
        expect(options[0].checked).toBe(false);
        act(()=>options[0].click());
        act(()=>host.querySelector<HTMLButtonElement>('.pet-primary')!.click());
        expect(state.observation).toMatchObject({mode:'interval',charId:'friend'});
    }finally{close();}
});
it.each([true,false])('屏幕摘要不重复注入时间或停留时长，聊天时间感知开关 %s',timeAwarenessEnabled=>{
    const char={...os.characters[0],timeAwarenessEnabled} as CharacterProfile;
    const summary=screenSummary(AppID.Chat,emptyPets(),[char],'小绿');
    expect(summary).toContain('私聊对象 小绿');
    expect(summary).not.toMatch(/设备时间|当地|深夜|停留约/);
});
it('无论手动或自动，自己的桌宠在读取屏幕、读取 API 配置、写入私聊之前就停止',async()=>{
    const state=myPet(),user=os.userProfile as UserProfile;
    const mine=selfPetCharacter(user);
    const valid=vi.fn(()=>true);
    const asset=vi.spyOn(DB,'getAsset');
    const write=vi.spyOn(DB,'saveMessage');
    const draft=vi.spyOn(Storage.prototype,'setItem');
    expect(screenSummary(AppID.Launcher,state,[mine],'')).toBeNull();
    for(const mode of ['text','image'] as const){
        await expect(capturePetView(mine.id,mode,AppID.Launcher,state,valid)).rejects.toThrow('停止分享');
    }
    for(const automatic of [false,true]){
        await expect(comment(mine,user,{} as APIConfig,[],{text:'页面文字',image:'截图'},valid,
            new AbortController().signal,undefined,automatic)).rejects.toThrow('不能借眼');
    }
    expect(valid).not.toHaveBeenCalled();
    expect(asset).not.toHaveBeenCalled();
    openPetChat(os,mine.id);
    petChat(os,{charId:mine.id,charName:mine.name,text:'我的手记'});
    await expect(savePetCard(mine.id,'assistant',{})).rejects.toThrow('角色');
    expect(os.setActiveCharacterId).not.toHaveBeenCalled();
    expect(os.openApp).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(draft).not.toHaveBeenCalled();
});
