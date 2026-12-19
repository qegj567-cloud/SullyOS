// @vitest-environment jsdom
import {act,createElement,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import {AndroidPetControl} from '../../components/desktopPet/AndroidPetControl';
import DesktopPetOverlay from '../../components/desktopPet/DesktopPetOverlay';
import {
    finishAndroidPetScreenshot, hasAndroidPet, listenAndroidPet, syncReleasedAndroidPets, startAndroidPet, stopAndroidPet, watchAndroidPet,
    type AndroidPetStatus, watchPetGrips,
} from './androidPet';
import {emptyPets} from './state';

const mocks=vi.hoisted(()=>({
    plugin:{getStatus:vi.fn(), start:vi.fn(), stop:vi.fn(), requestPermission:vi.fn(), screenshots:vi.fn(), finishScreenshot:vi.fn(async()=>{}), update:vi.fn(), consumeMenu:vi.fn(),setPetGrips:vi.fn(async()=>{})},
    receive:undefined as undefined|((arg:{kind:string;ticket:string;petId:string})=>Promise<void>),
    platform:vi.fn(), available:vi.fn(), render:vi.fn(), event:vi.fn(),
    os:vi.fn(), reader:vi.fn(), overlay:vi.fn(),
}));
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
vi.mock('./actions',()=>({petEvent:mocks.event}));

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
        expect(host.textContent).toContain('去授权');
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
        expect(host.textContent).toContain('去授权');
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

it('自己的桌宠只显示截图提醒适用范围，不弹目录引导',async()=>{
    const self={...char,id:'__desktop_pet_self__'};
    syncReleasedAndroidPets([self.id]);
    const host=document.createElement('div');
    const root=createRoot(host);
    try {
        await act(async()=>root.render(createElement(AndroidPetControl,{char:self,members:[self],size:94,loading:false})));
        await act(async()=>{host.querySelector('button')!.click();});
        expect(host.textContent).toContain('自己的桌宠不能看图');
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
