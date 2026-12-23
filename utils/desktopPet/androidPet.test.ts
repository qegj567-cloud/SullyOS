// @vitest-environment jsdom
import {act,createElement,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import {AndroidPetControl} from '../../components/desktopPet/AndroidPetControl';
import DesktopPetOverlay from '../../components/desktopPet/DesktopPetOverlay';
import {
    finishAndroidPetScreenshot, forgetPetScreenshotFolder, hasAndroidPet, listenAndroidPet, setAndroidPetScreenshots, syncReleasedAndroidPets, startAndroidPet, stopAndroidPet, watchAndroidPet,
    type AndroidPetStatus, waitForAndroidPetLook, watchPetGrips,
} from './androidPet';
import {emptyPets} from './state';
import {createSpaceStorage, isSharedSpaceKey, rawSpaceStorage, SESSION_SPACE_ID} from '../userSpaces';
import {isCanaryDeviceStorageKey} from '../releaseChannel';

const mocks=vi.hoisted(()=>({
    plugin:{getStatus:vi.fn(), start:vi.fn(), changeLook:vi.fn(), stop:vi.fn(), requestPermission:vi.fn(), screenshots:vi.fn(), finishScreenshot:vi.fn(async()=>{}), update:vi.fn(), consumeMenu:vi.fn(),setPetGrips:vi.fn(async()=>{})},
    receive:undefined as undefined|((arg:{kind:string;ticket:string;petId:string})=>Promise<void>),
    platform:vi.fn(), available:vi.fn(), render:vi.fn(), event:vi.fn(), restore:vi.fn(), sync:vi.fn(),
    os:vi.fn(), reader:vi.fn(), overlay:vi.fn(),
}));
vi.mock('../../context/osStatus',()=>({useOSStatus:(select:(state:unknown)=>unknown)=>select(mocks.os())}));
vi.mock('../../context/OSContext',()=>({useOS:mocks.os}));
vi.mock('./petSubscription',()=>({readActivePets:vi.fn(),usePetReader:mocks.reader}));
vi.mock('../../components/desktopPet/DesktopPetStage',()=>({default:function Stage(){
    useEffect(()=>listenAndroidPet(mocks.overlay),[]);
    return createElement('aside',null,'应用内桌宠');
}}));
vi.mock('@capacitor/core',()=>({
    Capacitor:{isNativePlatform:()=>true, getPlatform:mocks.platform, isPluginAvailable:mocks.available},
    registerPlugin:()=>Object.assign(mocks.plugin,{addListener:async(_:string,fn:typeof mocks.receive)=>{
        mocks.receive=fn;
        return {remove:async()=>{}};
    }}),
}));
vi.mock('./androidFrames',()=>({renderAndroidPetFrames:mocks.render, androidPetSizeDp:(_:unknown,px:number)=>Math.round(px*1.05)}));
vi.mock('./actions',()=>({petEvent:mocks.event,recordLookSync:mocks.sync,recordScreenshotRestore:mocks.restore}));

const char={id:'private-id',name:'测试伙伴',avatar:'private.png'} as CharacterProfile;
let status:AndroidPetStatus;
const {plugin}=mocks;
beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.clearAllMocks();
    mocks.available.mockReturnValue(true);
    mocks.platform.mockReturnValue('android');
    status={supported:true,granted:true,activePetId:null};
    plugin.getStatus.mockImplementation(async()=>({...status}));
    plugin.update.mockImplementation(async()=>({...status}));
    plugin.changeLook.mockImplementation(async()=>({...status}));
    plugin.consumeMenu.mockResolvedValue({open:false});
    plugin.requestPermission.mockImplementation(async()=>({...status}));
    plugin.start.mockImplementation(async({petId})=>status={...status,activePetId:petId});
    plugin.stop.mockImplementation(async()=>status={...status,activePetId:null,screenshots:false,canShare:false});
    mocks.render.mockResolvedValue({idle:'png'});
    syncReleasedAndroidPets([char.id]);
});
afterEach(async()=>{
    await stopAndroidPet();
    vi.unstubAllGlobals();
});

it('只为露出的侧边桌宠保留拖动，键盘缩放后重算，离开时恢复侧滑返回',()=>{
    let measure!:()=>void;
    vi.stubGlobal('devicePixelRatio',2);
    vi.stubGlobal('ResizeObserver',class {
        constructor(run:()=>void){measure=run;}
        observe(){measure();}
        disconnect(){}
    });
    const area=document.createElement('div');
    area.innerHTML='<div class="pet-at" data-side-grip><button class="pet-actor"></button></div>'+
        '<div class="pet-at" hidden data-side-grip><button class="pet-actor"></button></div>'+
        '<div class="pet-at"><button class="pet-actor"></button></div>';
    let y=110;
    area.querySelector('button')!.getBoundingClientRect=()=>new DOMRect(323,y,84,72);
    const dispose=watchPetGrips(area);
    measure();
    expect(plugin.setPetGrips).toHaveBeenCalledOnce();
    expect(plugin.setPetGrips).toHaveBeenLastCalledWith({grips:[{left:646,top:220,right:814,bottom:364}]});
    y=53;
    measure();
    expect(plugin.setPetGrips).toHaveBeenLastCalledWith({grips:[{left:646,top:106,right:814,bottom:250}]});
    dispose!();
    expect(plugin.setPetGrips).toHaveBeenLastCalledWith({grips:[]});
});

it.each([undefined,false,true])('仅原生明确支持时传递高帧数组，当前支持状态 %s',async denseFrames=>{
    status.denseFrames=denseFrames;
    await startAndroidPet(char,82,()=>true);
    expect(mocks.render).toHaveBeenLastCalledWith(char,denseFrames===true);
});

it('按桌宠实际像素协商高清帧，同时遵守设备上限',async()=>{
    status.frameDensity=3;
    status.frameSideLimit=576;
    status.denseFrames=true;
    await startAndroidPet(char,110,()=>true);
    expect(mocks.render).toHaveBeenLastCalledWith(char,true,348);
    await stopAndroidPet();
    status.frameSideLimit=384;
    status.frameDensity=4;
    await startAndroidPet(char,120,()=>true);
    expect(mocks.render).toHaveBeenLastCalledWith(char,true,384);
});

it('只取消对应的识图任务，同一确认不发两次，收回后终止新任务',async()=>{
    const listener=vi.fn(),off=listenAndroidPet(listener);
    try{
        await startAndroidPet(char,82,()=>true);
        const petId=status.activePetId!;
        const send=(kind:string,ticket:string)=>mocks.receive!({kind,petId,ticket});
        await send('shot','a');
        await send('shot','a');
        expect(listener).toHaveBeenCalledOnce();
        const a=listener.mock.calls[0][1].shotController.signal;
        expect(a.aborted).toBe(false);
        await send('cancel','a');
        expect(a.aborted).toBe(true);
        await send('photo','b');
        const b=listener.mock.calls[1][1].shotController.signal;
        await send('cancel','a');
        await send('shot','a');
        expect(listener).toHaveBeenCalledTimes(2);
        expect(b.aborted).toBe(false);
        await stopAndroidPet();
        expect(b.aborted).toBe(true);
    }finally{off();}
});

it('前后台切换保留原确认，完成后的重复回调不再取图，也不中断下一张',async()=>{
    const listener=vi.fn(),off=listenAndroidPet(listener);
    await startAndroidPet(char,82,()=>true);
    const petId=status.activePetId!;
    const watch=watchAndroidPet();
    const send=(ticket:string)=>mocks.receive!({kind:'photo',petId,ticket});
    try{
        await send('one');
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('focus'));
        await send('one');
        expect(listener).toHaveBeenCalledOnce();
        expect(listener.mock.calls[0][1].shotController.signal.aborted).toBe(false);
        await finishAndroidPetScreenshot(char.id,'one','done');
        await finishAndroidPetScreenshot(char.id,'one','duplicate');
        expect(plugin.finishScreenshot).toHaveBeenCalledOnce();
        await send('one');
        await send('two');
        await send('one');
        expect(listener).toHaveBeenCalledTimes(2);
        expect(listener.mock.calls[1][1].shotController.signal.aborted).toBe(false);
    }finally{watch?.();off();}
});

it('两次串行模型调用等待至 120 秒仍有效，原生超时或 150 秒兜底后终止',async()=>{
    const listener=vi.fn(),off=listenAndroidPet(listener);
    await startAndroidPet(char,82,()=>true);
    const petId=status.activePetId!;
    const send=(kind:string,ticket:string)=>mocks.receive!({kind,petId,ticket});
    vi.useFakeTimers();
    try{
        await send('shot','a');
        const first=listener.mock.calls[0][1].shotController.signal;
        vi.advanceTimersByTime(120_000);
        expect(first.aborted).toBe(false);
        await send('timeout','a');
        expect(first.reason.name).toBe('TimeoutError');
        await send('photo','b');
        const second=listener.mock.calls[1][1].shotController.signal;
        await send('timeout','a');
        vi.advanceTimersByTime(149_999);
        expect(second.aborted).toBe(false);
        vi.advanceTimersByTime(1);
        expect(second.reason.name).toBe('TimeoutError');
    }finally{vi.useRealTimers();off();}
});

it('旧壳和 iOS 不注册悬浮监听或唤起系统设置',()=>{
    mocks.platform.mockReturnValue('ios');
    expect(hasAndroidPet()).toBe(false);
    mocks.platform.mockReturnValue('android');
    mocks.available.mockReturnValue(false);
    expect(watchAndroidPet()).toBeUndefined();
    expect(plugin.getStatus).not.toHaveBeenCalled();
    expect(plugin.requestPermission).not.toHaveBeenCalled();
});

it('授权返回仍需手动开启，通知栏收回后刷新显示，桥只收到随机标识、尺寸、活动方式、本地互动语料与图片',async()=>{
    status.granted=false;
    const host=document.createElement('div');
    const root=createRoot(host);
    const click=()=>act(async()=>{host.querySelector('button')!.click();});
    const focus=()=>act(async()=>{window.dispatchEvent(new Event('focus'));});
    try {
        await act(async()=>root.render(createElement(AndroidPetControl,{char,members:[char],size:94,loading:false})));
        expect(host.textContent).toContain('前往授权');
        await click();
        expect(plugin.requestPermission).toHaveBeenCalledOnce();
        await focus();
        expect(mocks.event).toHaveBeenCalledWith('悬浮窗未授权');
        await click();
        status.granted=true;
        await focus();
        expect(plugin.start).not.toHaveBeenCalled();
        expect(host.querySelector('button')!.textContent).toContain('开启');
        await click();
        await vi.waitFor(()=>expect(plugin.start).toHaveBeenCalledOnce());
        expect(plugin.start).toHaveBeenCalledWith({petId:expect.stringMatching(/^[\da-f-]{36}$/),sizeDp:99,scalePx:94,
            roamMode:'stroll',frames:{idle:'png'},lines:{hello:['我来啦。'],lift:['飞起来了！'],pat:['被摸到了。'],release:['站稳了。'],dizzy:['有点晕……']}});
        expect(host.querySelector('button')!.textContent).toContain('收回');
        status.activePetId=null;
        await focus();
        expect(host.querySelector('button')!.textContent).toContain('开启');
        await click();
        await click();
        expect(plugin.stop).toHaveBeenCalledOnce();
        expect(mocks.event).toHaveBeenCalledWith('收回手机桌宠');
    } finally {act(()=>root.unmount());}
});

it('放出前说明目录授权，放出后可以跳过，取消和失败不算开启，收回后本次提醒结束',async()=>{
    const host=document.createElement('div');
    document.body.append(host);
    const root=createRoot(host);
    const button=(text:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(text));
    const click=async(text:string)=>act(async()=>{button(text)!.click();});
    const focus=async()=>act(async()=>{window.dispatchEvent(new Event('focus'));});
    const shotEvents=()=>mocks.event.mock.calls.map(([event])=>event).filter(s=>s.includes('截图提醒'));
    const choose='选择截图文件夹';
    try {
        status.granted=false;
        await act(async()=>root.render(createElement(AndroidPetControl,{char,members:[char],size:94,loading:false})));
        expect(host.textContent).toContain('前往授权');
        expect(host.textContent).toContain('截图后问我');
        expect(host.textContent).toContain('Screenshots');
        expect(button(choose)).toBeUndefined();
        status.granted=true;
        await focus();
        await click('放到手机桌面');
        expect(document.activeElement).toBe(button(choose));
        expect(host.textContent).toContain('使用此文件夹');
        expect(host.textContent).toContain('未开启');
        expect(plugin.screenshots).not.toHaveBeenCalled();
        await click('暂时跳过');
        expect(button('暂时跳过')).toBeUndefined();
        expect(plugin.screenshots).not.toHaveBeenCalled();
        plugin.screenshots.mockResolvedValueOnce({...status,cancelled:true});
        await click(choose);
        await focus();
        expect(host.textContent).toContain('已取消选择');
        expect(shotEvents()).toEqual([]);
        plugin.screenshots.mockRejectedValueOnce(Error('没有权限 private/path'));
        await click(choose);
        expect(host.textContent).toContain('访问权限');
        expect(host.textContent).not.toContain('private/path');
        expect(host.textContent).not.toContain('本次已开启');
        plugin.screenshots.mockResolvedValueOnce({...status,screenshots:false});
        await click(choose);
        expect(host.textContent).not.toContain('本次已开启');
        expect(shotEvents()).toEqual(['截图提醒失败','截图提醒失败']);
        plugin.screenshots.mockImplementation(async({enabled})=>status={...status,screenshots:enabled});
        await click(choose);
        expect(plugin.screenshots).toHaveBeenLastCalledWith({petId:status.activePetId,enabled:true});
        expect(host.textContent).toContain('本次已开启');
        expect(host.textContent).toContain('发给TA');
        await click('关闭提醒');
        expect(host.textContent).toContain('未开启');
        expect(shotEvents()).toEqual(['截图提醒失败','截图提醒失败','开启截图提醒','关闭截图提醒']);
        await click(choose);
        await click('收回');
        expect(button(choose)).toBeUndefined();
        expect(host.textContent).not.toContain('本次已开启');
        await click('开启');
        expect(button('暂时跳过')).toBeDefined();
    } finally {
        act(()=>root.unmount());
        host.remove();
        plugin.screenshots.mockReset();
    }
});

const folderKey='sullyos_canary_desktop_pet_screenshots_v1';
const space=createSpaceStorage(rawSpaceStorage!,SESSION_SPACE_ID);
it('只在首次选目录时记住随机标记，收回后放出自动恢复，暂停时也可以彻底关闭',async()=>{
    status.persistentScreenshots=true;
    plugin.screenshots.mockImplementation(async({enabled})=>{
        status={...status,screenshots:enabled};
        return {...status,folderSaved:enabled};
    });
    const host=document.createElement('div');
    document.body.append(host);
    const root=createRoot(host);
    const click=async(text:string)=>act(async()=>{Array.from(host.querySelectorAll('button')).find(b=>b.textContent?.includes(text))!.click();});
    try {
        await act(async()=>root.render(createElement(AndroidPetControl,{char,members:[char],size:94,loading:false})));
        await click('放到手机桌面');
        plugin.screenshots.mockResolvedValueOnce({...status,cancelled:true});
        await click('选择截图文件夹');
        expect(space.getItem(folderKey)).toBeNull();
        await click('选择截图文件夹');
        const scope=space.getItem(folderKey);
        expect(scope).toMatch(/^[0-9a-f-]{36}$/);
        const {petSnapshot,petHelpSnapshot}=await import('./snapshot');
        const {DB}=await import('../db');
        const get=vi.spyOn(DB,'getAsset').mockResolvedValue(null);
        try{
            const stats=await petSnapshot();
            expect(stats).toMatchObject({桌宠记住截图提醒:'开'});
            expect(JSON.stringify(stats)).not.toContain(scope);
            expect(await petHelpSnapshot()).toMatchObject({截图后问我:'已开启，已记住'});
        }finally{get.mockRestore();}
        const first=status.activePetId;
        expect(plugin.screenshots).toHaveBeenLastCalledWith({petId:first,enabled:true,scope});
        await click('收回');
        expect(host.textContent).toContain('已暂停');
        await click('放到手机桌面');
        expect(status.activePetId).not.toBe(first);
        expect(plugin.screenshots).toHaveBeenLastCalledWith({petId:status.activePetId,enabled:true,scope,restore:true});
        expect(host.textContent).not.toContain('暂时跳过');
        expect(host.textContent).toContain('已开启');
        expect(mocks.event.mock.calls.filter(([name])=>name==='开启截图提醒')).toHaveLength(1);
        await click('收回');
        await click('关闭提醒');
        expect(plugin.screenshots).toHaveBeenLastCalledWith({petId:undefined,enabled:false,scope});
        expect(space.getItem(folderKey)).toBeNull();
        await click('放到手机桌面');
        expect(plugin.screenshots).toHaveBeenCalledTimes(4);
        expect(host.textContent).toContain('暂时跳过');
    } finally {
        act(()=>root.unmount());
        host.remove();
        space.removeItem(folderKey);
        plugin.screenshots.mockReset();
    }
});

it('删除另一个用户仅忘记那个用户的截图授权，不干扰正在陪伴的角色',async()=>{
    const other=createSpaceStorage(rawSpaceStorage!,'u_delete');
    const foreign=crypto.randomUUID(),mine=crypto.randomUUID();
    other.setItem(folderKey,foreign);
    try{
        await startAndroidPet(char,82,()=>true);
        space.setItem(folderKey,mine);
        plugin.screenshots.mockResolvedValue(status);
        await forgetPetScreenshotFolder('u_delete');
        expect(plugin.screenshots).toHaveBeenCalledWith({scope:foreign,enabled:false,forgetOnly:true});
        expect(plugin.stop).not.toHaveBeenCalled();
        expect(space.getItem(folderKey)).toBe(mine);
        await forgetPetScreenshotFolder(SESSION_SPACE_ID);
        expect(plugin.stop).toHaveBeenCalledTimes(1);
        expect(plugin.screenshots).toHaveBeenLastCalledWith({scope:mine,enabled:false,forgetOnly:true});
    }finally{
        space.removeItem(folderKey);other.removeItem(folderKey);plugin.screenshots.mockReset();
    }
});

it('空间间不共享目录，自己的桌宠不恢复，已撤销的授权不再重试',async()=>{
    expect(isCanaryDeviceStorageKey(folderKey)).toBe(true);
    expect(isSharedSpaceKey(folderKey)).toBe(false);
    const other=createSpaceStorage(rawSpaceStorage!,'u_other');
    const scope=crypto.randomUUID();
    status.persistentScreenshots=true;
    other.setItem(folderKey,crypto.randomUUID());
    try {
        await startAndroidPet(char,82,()=>true);
        await stopAndroidPet();
        space.setItem(folderKey,scope);
        const self={...char,id:'__desktop_pet_self__'};
        syncReleasedAndroidPets([self.id]);
        await startAndroidPet(self,82,()=>true);
        await stopAndroidPet();
        expect(plugin.screenshots).not.toHaveBeenCalled();
        syncReleasedAndroidPets([char.id]);
        plugin.screenshots.mockImplementationOnce(async()=>({...status,screenshots:false,folderMissing:true}));
        expect((await startAndroidPet(char,82,()=>true))?.screenshots).toBe(false);
        expect(plugin.screenshots).toHaveBeenLastCalledWith({petId:status.activePetId,enabled:true,scope,restore:true});
        expect(space.getItem(folderKey)).toBeNull();
        expect(other.getItem(folderKey)).toBeTruthy();
        expect(mocks.restore.mock.calls).toEqual([['missing']]);
        await stopAndroidPet();
        await startAndroidPet(char,82,()=>true);
        expect(plugin.screenshots).toHaveBeenCalledTimes(1);
    } finally {
        space.removeItem(folderKey);
        other.removeItem(folderKey);
        plugin.screenshots.mockReset();
    }
});

it('提供方暂时不可用时保留设置，手动关闭或仅获一次授权时不自动恢复',async()=>{
    status.persistentScreenshots=true;
    const scope=crypto.randomUUID();
    space.setItem(folderKey,scope);
    try {
        plugin.screenshots.mockRejectedValueOnce(Error('provider unavailable'));
        await startAndroidPet(char,82,()=>true);
        expect(status.activePetId).toBeTruthy();
        expect(space.getItem(folderKey)).toBe(scope);
        await stopAndroidPet();
        plugin.screenshots.mockImplementationOnce(async()=>({...status,screenshots:true}));
        await startAndroidPet(char,82,()=>true);
        expect(status.screenshots).toBe(true);
        expect(mocks.restore.mock.calls).toEqual([['bridge'],['restored']]);
        plugin.screenshots.mockResolvedValueOnce({...status,screenshots:false});
        await setAndroidPetScreenshots(status,false);
        expect(space.getItem(folderKey)).toBeNull();
        plugin.screenshots.mockResolvedValueOnce({...status,screenshots:true,folderSaved:false});
        expect((await setAndroidPetScreenshots(status,true)).screenshots).toBe(true);
        expect(space.getItem(folderKey)).toBeNull();
        await stopAndroidPet();
        await startAndroidPet(char,82,()=>true);
        expect(plugin.screenshots).toHaveBeenCalledTimes(4);
    } finally {
        space.removeItem(folderKey);
        plugin.screenshots.mockReset();
    }
});

it('自己的桌宠只显示截图提醒适用范围，不弹目录引导',async()=>{
    const self={...char,id:'__desktop_pet_self__'};
    syncReleasedAndroidPets([self.id]);
    const host=document.createElement('div');
    const root=createRoot(host);
    try {
        await act(async()=>root.render(createElement(AndroidPetControl,{char:self,members:[self],size:94,loading:false})));
        await act(async()=>{host.querySelector('button')!.click();});
        expect(host.textContent).toContain('自己的桌宠无法识图');
        expect(host.textContent).not.toContain('选择截图文件夹');
        expect(host.textContent).not.toContain('暂时跳过');
        expect(plugin.screenshots).not.toHaveBeenCalled();
    } finally {act(()=>root.unmount());}
});

it('关闭面板或移出阵容会取消迟到的造型，收回已放出的伙伴时结束服务',async()=>{
    await startAndroidPet(char,90,()=>false);
    const rendering=startAndroidPet(char,90,()=>true);
    syncReleasedAndroidPets([]);
    await rendering;
    expect(plugin.start).not.toHaveBeenCalled();
    syncReleasedAndroidPets([char.id]);
    await startAndroidPet(char,90,()=>true);
    syncReleasedAndroidPets(['another']);
    expect(plugin.stop).toHaveBeenCalledOnce();
});

it.each([undefined,false,true])('启动与更新均按安卓壳能力传递互动短句，兼容旧白名单 %s',async extended=>{
    status.extendedReactions=extended;
    const state=emptyPets();
    state.auto=false;
    state.corpora={[char.id]:{
        pout:[' 不许再戳了 ','<script>'],sleepy:['困了'],wake:['几点啦？'],snack:['甜的！'],
        duoGreet:['秘密同伴'],afterSnack:['秘密{名称}'],observe:['秘密闲聊'],
    }, other:{pout:['秘密语料']}};
    await startAndroidPet(char,82,()=>true,state);
    const first=plugin.start.mock.calls[0][0];
    const old=['hello','lift','pat','release','dizzy'];
    const keys=extended?[...old,'pout','sleepy','wake','snack']:old;
    expect(Object.keys(first.lines).sort()).toEqual(keys.sort());
    if(extended)expect(first.lines).toMatchObject({pout:['不许再戳了'],sleepy:['困了'],wake:['几点啦？'],snack:['甜的！']});
    state.corpora[char.id].wake=['早安'];
    state.scalePx=116;
    syncReleasedAndroidPets([char.id],state);
    const next=plugin.update.mock.calls[0][0];
    expect(Object.keys(next.lines).sort()).toEqual(keys);
    if(extended)expect(next.lines.wake).toEqual(['早安']);
    expect(JSON.stringify([first,next])).not.toMatch(/private|秘密|测试伙伴|script/);
});

it('按伙伴筛选语料，关闭碎碎念不带闲聊文本，修改大小、活动方式和开关后仅更新配置',async()=>{
    const state=emptyPets();
    state.auto=false;
    state.roamMode='stay';
    state.scalePx=82;
    state.corpora={[char.id]:{pat:[' 摸摸头！ ','<script>'],observe:['云朵。'],afterTrip:['秘密{名称}']},other:{pat:['秘密']}};
    await startAndroidPet(char,82,()=>true,state);
    const first=plugin.start.mock.calls[0][0];
    expect(first.lines.pat).toEqual(['摸摸头！']);
    expect(first.lines.observe).toBeUndefined();
    expect(first.roamMode).toBe('stay');
    expect(JSON.stringify(first)).not.toMatch(/private|秘密|测试伙伴|script/);
    syncReleasedAndroidPets([char.id],state);
    expect(plugin.update).not.toHaveBeenCalled();
    state.auto=true;
    state.roamMode='edge';
    state.scalePx=116;
    syncReleasedAndroidPets([char.id],state);
    const next=plugin.update.mock.calls[0][0];
    expect(next).toMatchObject({petId:first.petId,scalePx:116,sizeDp:122,roamMode:'edge',lines:{observe:['云朵。']}});
    expect(next.frames).toBeUndefined();
    expect(JSON.stringify(next)).not.toMatch(/private|秘密|测试伙伴|script/);
});

function saveCostume(id:string,updatedAt:number){
    const slot={project:{figure:{body:'02'}},updatedAt};
    window.dispatchEvent(new CustomEvent('desktop-pet-costume',{detail:{id,slot}}));
    return slot;
}

it.each([char.id,'__desktop_pet_self__'])('衣柜只刷新当前托管伙伴，沿用会话且不传身份和用户资料 %s',async id=>{
    status.canChangeLook=true;
    status.livePuppet=true;
    const events=vi.fn(), off=listenAndroidPet(events);
    syncReleasedAndroidPets([id]);
    await startAndroidPet({...char,id},82,()=>true);
    const petId=status.activePetId;
    plugin.consumeMenu.mockResolvedValueOnce({open:true,tab:'closet'});
    const cleanup=watchAndroidPet();
    try {
        await vi.waitFor(()=>expect(events).toHaveBeenCalledWith(id,{open:true,tab:'closet'}));
        saveCostume('other',1);
        const frames={idle:'still',lift:'lift'};
        mocks.render.mockImplementationOnce(async(_char,_dense,_side,send)=>{send('safe-look');return frames;});
        const slot=saveCostume(id,2);
        expect(await waitForAndroidPetLook(id,slot)).toBe(true);
        expect(mocks.sync.mock.calls).toEqual([['applied']]);
        expect(plugin.changeLook).toHaveBeenCalledOnce();
        expect(mocks.render).toHaveBeenCalledTimes(2);
        expect(mocks.render.mock.calls[1][0].chibiStudio.vectorPet).toEqual(slot);
        expect(plugin.changeLook.mock.calls[0][0]).toEqual({petId,look:'safe-look',sizeDp:86,scalePx:82,frames});
        expect(plugin.start).toHaveBeenCalledOnce();
        expect(plugin.stop).not.toHaveBeenCalled();
    } finally {off();cleanup?.();}
});

it('连续保存合并为最新造型，旧合成结果不会覆盖桌宠',async()=>{
    status.canChangeLook=true;
    await startAndroidPet(char,82,()=>true);
    const off=listenAndroidPet(vi.fn()), cleanup=watchAndroidPet();
    try {
        let finish!:()=>void;
        mocks.render.mockImplementationOnce(()=>new Promise(resolve=>{finish=()=>resolve({idle:'stale'});}));
        saveCostume(char.id,1);
        await vi.waitFor(()=>expect(finish).toBeDefined());
        saveCostume(char.id,2);
        const latest=saveCostume(char.id,3);
        finish();
        expect(await waitForAndroidPetLook(char.id,latest)).toBe(true);
        expect(mocks.sync.mock.calls).toEqual([['superseded'],['superseded'],['applied']]);
        expect(plugin.changeLook).toHaveBeenCalledOnce();
        expect(plugin.changeLook.mock.calls[0][0].frames).toEqual({idle:'png'});
        expect(mocks.render).toHaveBeenCalledTimes(3);
        expect(mocks.render.mock.calls[2][0].chibiStudio.vectorPet).toEqual(latest);
    } finally {off();cleanup?.();}
});

it('衣柜已关闭也记录同步失败阶段，错误消息不进入统计',async()=>{
    status.canChangeLook=true;
    await startAndroidPet(char,82,()=>true);
    const cleanup=watchAndroidPet();
    try{
        mocks.render.mockRejectedValueOnce(Error('private-png'));
        expect(await waitForAndroidPetLook(char.id,saveCostume(char.id,1))).toBe(false);
        plugin.changeLook.mockRejectedValueOnce(Error('private-uri'));
        expect(await waitForAndroidPetLook(char.id,saveCostume(char.id,2))).toBe(false);
        expect(mocks.sync.mock.calls).toEqual([['prepare'],['apply']]);
    }finally{cleanup?.();}
});

it('旧包无法原地换装时提示重新放出，保留原窗口',async()=>{
    await startAndroidPet(char,82,()=>true);
    const events=vi.fn(), off=listenAndroidPet(events), cleanup=watchAndroidPet();
    try {
        const slot=saveCostume(char.id,1);
        expect(await waitForAndroidPetLook(char.id,slot)).toBe(false);
        expect(events).toHaveBeenCalledWith(char.id,{lookFailed:true});
        expect(mocks.sync.mock.calls).toEqual([['unsupported']]);
        expect(plugin.changeLook).not.toHaveBeenCalled();
        expect(plugin.stop).not.toHaveBeenCalled();
        expect(mocks.render).toHaveBeenCalledOnce();
    } finally {off();cleanup?.();}
});

it('等待换装有上限，收回后迟到的结果不会重启悬浮服务',async()=>{
    status.canChangeLook=true;
    await startAndroidPet(char,82,()=>true);
    const off=listenAndroidPet(vi.fn()), cleanup=watchAndroidPet();
    try {
        let finish!:()=>void;
        mocks.render.mockImplementationOnce(()=>new Promise(resolve=>{finish=()=>resolve({idle:'late'});}));
        const slot=saveCostume(char.id,1);
        await vi.waitFor(()=>expect(finish).toBeDefined());
        vi.useFakeTimers();
        expect(await waitForAndroidPetLook('other',slot)).toBe(false);
        const waiting=waitForAndroidPetLook(char.id,slot);
        await vi.advanceTimersByTimeAsync(6000);
        expect(await waiting).toBe(false);
        await stopAndroidPet();
        finish();
        await vi.advanceTimersByTimeAsync(0);
        expect(mocks.sync.mock.calls).toEqual([['stale']]);
        expect(plugin.changeLook).not.toHaveBeenCalled();
        expect(plugin.start).toHaveBeenCalledOnce();
    } finally {vi.useRealTimers();off();cleanup?.();}
});

it('返回前台只接收当前会话的长按菜单和桌宠尺寸',async()=>{
    const events=vi.fn(), off=listenAndroidPet(events);
    await startAndroidPet(char,82,()=>true);
    status.scalePx=90;
    plugin.consumeMenu.mockResolvedValueOnce({open:true});
    const cleanup=watchAndroidPet();
    try {
        await vi.waitFor(()=>expect(events).toHaveBeenCalledWith(char.id,{open:true}));
        expect(events).toHaveBeenCalledWith(char.id,{scale:90});
        expect(plugin.consumeMenu).toHaveBeenCalledWith({petId:status.activePetId});
        status.activePetId='other-session';
        status.scalePx=54;
        window.dispatchEvent(new Event('focus'));
        await vi.waitFor(()=>expect(plugin.stop).toHaveBeenCalledOnce());
        expect(events).toHaveBeenCalledTimes(2);
    } finally {off();cleanup?.();}
});

it('新用户空间不沿用旧会话的悬浮服务',async()=>{
    status.activePetId='previous-session';
    const off=watchAndroidPet();
    try {await vi.waitFor(()=>expect(plugin.stop).toHaveBeenCalledOnce());}
    finally {off?.();}
});

it.each(['收回','删除','退出页面'])('后台报错和系统操作只遮住应用内桌宠，%s仍会结束原生会话',async end=>{
    const host=document.createElement('div');
    const root=createRoot(host);
    const state={...emptyPets(),enabled:true,active:[char.id]};
    mocks.reader.mockReturnValue({state});
    const render=async(error:boolean,busy:boolean,characters=[char])=>{
        mocks.os.mockReturnValue({characters,errorDialog:error?{}:null,sysOperation:{status:busy?'processing':'idle'}});
        await act(async()=>root.render(createElement(DesktopPetOverlay)));
    };
    try {
        await render(false,false);
        expect(host.textContent).toBe('应用内桌宠');
        await startAndroidPet(char,82,()=>true,state);
        const token=status.activePetId;
        expect(token).toBeTruthy();
        await render(true,false);
        expect(host.textContent).toBe('');
        await render(false,true);
        expect(host.textContent).toBe('');
        status.scalePx=106;
        plugin.consumeMenu.mockResolvedValueOnce({open:true});
        await act(async()=>{window.dispatchEvent(new Event('focus'));});
        expect(plugin.consumeMenu).not.toHaveBeenCalled();
        await render(false,false);
        expect(status.activePetId).toBe(token);
        expect(plugin.stop).not.toHaveBeenCalled();
        expect(plugin.start).toHaveBeenCalledOnce();
        expect(mocks.overlay.mock.calls).toEqual([[char.id,{scale:106}],[char.id,{open:true}]]);
        await render(true,false);
        if(end==='收回'){
            mocks.reader.mockReturnValue({state:null});
            await render(true,false);
        }else if(end==='删除'){
            await render(true,false,[]);
        }else{
            await act(async()=>{window.dispatchEvent(new Event('pagehide'));});
        }
        expect(plugin.stop).toHaveBeenCalledOnce();
        expect(status.activePetId).toBeNull();
    } finally {act(()=>root.unmount());}
});

it('实时悬浮只接收渲染器输出的造型，不直接传角色或原文件，超限使用完整图片组',async()=>{
    const pet={...char,chibiStudio:{vectorPet:{project:{figure:{body:'01'},name:'原文件'}}}} as unknown as CharacterProfile;
    status.livePuppet=true;
    status.denseFrames=true;
    const look='{"figure":{"body":"01"}}';
    mocks.render.mockImplementationOnce(async (_char,_dense,_side,send)=>{
        send(look);
        return {idle:'a',lift:'b'};
    });
    await startAndroidPet(pet,82,()=>true);
    const options=plugin.start.mock.calls[0][0];
    expect(options.look).toBe(look);
    expect(JSON.stringify(options)).not.toMatch(/原文件|private-id|private.png|测试伙伴/);
    await stopAndroidPet();
    mocks.render.mockImplementationOnce(async (_char,_dense,_side,send)=>{
        send('a'.repeat(2*1024*1024+1));
        return {idle:'a',lift:'b'};
    });
    await startAndroidPet(pet,82,()=>true);
    expect(mocks.render).toHaveBeenLastCalledWith(pet,true);
    expect(plugin.start.mock.calls[1][0].look).toBeUndefined();
});
