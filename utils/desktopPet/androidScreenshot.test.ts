// @vitest-environment jsdom
import { settleTurns } from '../testSettle';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {AppID} from '../../types';
import Stage from '../../components/desktopPet/DesktopPetStage';
import {emptyPets,togglePet} from './state';
import {SELF_PET_ID} from './self';
import {sharePetScreenshot} from './androidScreenshot';
import {comment} from './commentary';

type Event={screenshot?:'recent'|'pick';directShot?:string;shotController?:AbortController;photo?:boolean;open?:boolean;tab?:string};
const mocks=vi.hoisted(()=>({
    os:{activeApp:'desktopPet',addToast:vi.fn(),isLocked:false,apiConfig:{},apiPresets:[],userProfile:{name:'小乔'},
        characters:[{id:'friend',name:'小绿',avatar:'friend.png'}],openApp:vi.fn(),setActiveCharacterId:vi.fn()},
    receive:undefined as ((id:string,event:Event)=>void)|undefined,
    current:vi.fn(),read:vi.fn(),finish:vi.fn(),saved:vi.fn(),event:vi.fn(),change:vi.fn(),capture:vi.fn(),
}));
vi.mock('../../context/OSContext',()=>({useOS:()=>mocks.os}));
vi.mock('./store',()=>({changePets:mocks.change,usePetSettlement:vi.fn()}));
vi.mock('./view',()=>({capturePetView:mocks.capture}));
vi.mock('../../components/desktopPet/PetFigure',()=>({default:()=>null}));
vi.mock('./androidPet',()=>({
    listenAndroidPet:(fn:typeof mocks.receive)=>{mocks.receive=fn;return ()=>{mocks.receive=undefined;};},
    androidPetIsCurrent:mocks.current,readAndroidPetScreenshot:mocks.read,finishAndroidPetScreenshot:mocks.finish,
}));
vi.mock('./actions',async importOriginal=>({...await importOriginal<typeof import('./actions')>(),
    savePetCard:mocks.saved,petEvent:mocks.event}));
vi.mock('./commentary',async importOriginal=>({...await importOriginal<typeof import('./commentary')>(),comment:vi.fn()}));
const image='data:image/jpeg;base64,QUJD';
const id='friend';
const context=()=>{
    const state=emptyPets();
    state.enabled=true;togglePet(state,id);
    state.muted=[AppID.DesktopPet];
    return {state,os:mocks.os} as unknown as ReturnType<Parameters<typeof sharePetScreenshot>[2]>;
};
beforeEach(()=>{
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('matchMedia',()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()}));
    vi.stubGlobal('ResizeObserver',class {observe(){} unobserve(){} disconnect(){}});
    mocks.os.isLocked=false;
    mocks.os.activeApp='desktopPet';
    mocks.read.mockResolvedValue(image);
    mocks.finish.mockResolvedValue(undefined);
    mocks.current.mockImplementation((key,ticket)=>key===id&&(!ticket||ticket==='approved'));
    vi.mocked(comment).mockImplementation(async()=>[{charId:id,charName:'小绿',text:'是落日呀',motion:'happy'}]);
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
async function mount(){
    const host=document.createElement('div'),root=createRoot(host);
    document.body.append(host);
    const {state}=context();
    mocks.change.mockImplementation(async fn=>fn(state));
    const render=()=>act(async()=>root.render(createElement(Stage,{state})));
    const emit=(event:Event)=>act(async()=>mocks.receive!(id,event));
    const close=()=>{act(()=>root.unmount());host.remove();};
    await render();
    return {host,state,render,emit,close};
}

it('本地预览需逐次确认，取消不发请求，确认后只存短评',async()=>{
    const ui=await mount();
    try{
        await ui.emit({screenshot:'recent'});
        const dialog=()=>document.querySelector<HTMLDialogElement>('.pet-screenshot');
        const click=(text:string)=>act(async()=>Array.from(dialog()!.querySelectorAll('button')).find(el=>el.textContent===text)!.click());
        expect(dialog()?.querySelector('img')?.src).toBe(image);
        expect(dialog()?.hasAttribute('data-pet-private')).toBe(true);
        await click('仅发送此图片');
        await click('取消');
        expect(dialog()).toBeNull();
        expect(comment).not.toHaveBeenCalled();
        await ui.emit({screenshot:'recent'});
        act(()=>{dialog()!.querySelector('img')!.dispatchEvent(new Event('load'));});
        await click('仅发送此图片');
        expect(comment).toHaveBeenCalledOnce();
        expect(vi.mocked(comment).mock.calls[0][4]).toMatchObject({image,screenshot:true});
        expect(mocks.capture).not.toHaveBeenCalled();
        expect(dialog()?.textContent).toContain('是落日呀');
        expect(mocks.saved).toHaveBeenCalledWith(id,'assistant',{title:'手机截图',type:'pet_view_card',text:'是落日呀',mode:'image'});
        expect(ui.state.journal[0]).toMatchObject({appLabel:'手机截图',trigger:'manual'});
        expect(JSON.stringify([ui.state,mocks.saved.mock.calls,mocks.event.mock.calls])).not.toContain(image);
    }finally{ui.close();}
});

it('只有原生本次授权可在后台取图，结果交回同一票据，不读取或切换页面',async()=>{
    vi.spyOn(document,'hidden','get').mockReturnValue(true);
    const ui=await mount();
    try{
        await ui.emit({directShot:'approved'});
        expect(mocks.read).toHaveBeenCalledWith(id,'approved');
        expect(mocks.finish).toHaveBeenCalledWith(id,'approved','是落日呀','happy');
        expect(document.querySelector('.pet-screenshot')).toBeNull();
        expect(mocks.capture).not.toHaveBeenCalled();
        expect(mocks.os.openApp).not.toHaveBeenCalled();
        const control=new AbortController();
        await sharePetScreenshot(id,{ticket:'expired'},context,control.signal);
        await sharePetScreenshot(id,{image},context,control.signal);
        expect(comment).toHaveBeenCalledOnce();
        expect(mocks.read).toHaveBeenCalledOnce();
    }finally{ui.close();}
});

it.each(['read','reply'])('原生确认后在 %s 阶段回到应用切换页面，只取一张并写一次回复',async phase=>{
    const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
    const controller=new AbortController();
    let resolve!:()=>void;
    const hold=new Promise<void>(done=>{resolve=done;});
    if(phase==='read')mocks.read.mockImplementationOnce(async()=>{await hold;return image;});
    else vi.mocked(comment).mockImplementationOnce(async()=>{
        await hold;
        return [{charId:id,charName:'小绿',text:'是落日呀',motion:'happy'}];
    });
    const ui=await mount();
    try{
        await ui.emit({directShot:'approved',shotController:controller});
        expect(mocks.os.addToast).not.toHaveBeenCalled();
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
        mocks.os.activeApp=AppID.Chat;
        await ui.render();
        hidden.mockReturnValue(true);
        document.dispatchEvent(new Event('visibilitychange'));
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
        expect(ui.host.querySelector('.pet-at .pet-reading')?.textContent).toContain('正在识图中');
        mocks.os.activeApp=AppID.DesktopPet;
        await ui.render();
        expect(ui.host.querySelector('.pet-stage > .pet-reading')?.textContent).toContain('正在识图中');
        expect(ui.host.querySelectorAll('.pet-reading')).toHaveLength(1);
        expect(mocks.os.addToast).not.toHaveBeenCalled();
        expect(controller.signal.aborted).toBe(false);
        await act(async()=>{resolve();});
        expect(mocks.read).toHaveBeenCalledOnce();
        expect(comment).toHaveBeenCalledOnce();
        expect(mocks.saved).toHaveBeenCalledOnce();
        expect(ui.state.journal).toHaveLength(1);
        expect(mocks.finish).toHaveBeenCalledOnce();
        expect(mocks.finish).toHaveBeenCalledWith(id,'approved','是落日呀','happy');
        expect(ui.host.querySelector('.pet-reading')).toBeNull();
        expect(mocks.os.addToast).toHaveBeenCalledOnce();
        expect(mocks.os.addToast).toHaveBeenLastCalledWith(expect.stringContaining('私聊'),'success');
        expect(JSON.stringify(mocks.os.addToast.mock.calls)).not.toContain(image);
        expect(JSON.stringify(mocks.os.addToast.mock.calls)).not.toContain('是落日呀');
        expect(mocks.capture).not.toHaveBeenCalled();
        expect(mocks.os.openApp).not.toHaveBeenCalled();
    }finally{resolve();ui.close();}
});

it.each(['lock','user'])('识图中回到前台后发生 %s 仍取消，恢复也不重发',async reason=>{
    const controller=new AbortController();
    let resolve!:()=>void;
    const hold=new Promise<void>(done=>{resolve=done;});
    mocks.read.mockImplementationOnce(async()=>{await hold;return image;});
    const ui=await mount();
    try{
        await ui.emit({directShot:'approved',shotController:controller});
        if(reason==='lock')mocks.os.isLocked=true;
        else mocks.os.userProfile={...mocks.os.userProfile};
        await ui.render();
        expect(controller.signal.aborted).toBe(true);
        mocks.os.isLocked=false;
        await ui.render();
        await act(async()=>{resolve();});
        expect(comment).not.toHaveBeenCalled();
        expect(mocks.saved).not.toHaveBeenCalled();
        expect(mocks.finish).toHaveBeenCalledWith(id,'approved',undefined,undefined);
        expect(ui.host.querySelector('.pet-reading')).toBeNull();
        expect(mocks.os.addToast).not.toHaveBeenCalled();
    }finally{resolve();ui.close();}
});

it('原生超时立即移除识图标记并提示原因，不等迟到的回复也不写入私聊',async()=>{
    const controller=new AbortController();
    let resolve!:()=>void;
    const hold=new Promise<void>(done=>{resolve=done;});
    vi.mocked(comment).mockImplementationOnce(async()=>{
        await hold;
        return [{charId:id,charName:'小绿',text:'迟到的回复'}];
    });
    const ui=await mount();
    try{
        await ui.emit({directShot:'approved',shotController:controller});
        expect(ui.host.querySelector('.pet-reading')).toBeTruthy();
        act(()=>controller.abort(new DOMException('识图超时','TimeoutError')));
        expect(ui.host.querySelector('.pet-reading')).toBeNull();
        expect(mocks.os.addToast).toHaveBeenCalledWith(expect.stringContaining('超时'),'error');
        await act(async()=>{resolve();});
        expect(mocks.os.addToast).toHaveBeenCalledOnce();
        expect(mocks.saved).not.toHaveBeenCalled();
    }finally{resolve();ui.close();}
});

it('桌面选图只分享选中的图片，回执不误标为手机截图',async()=>{
    vi.spyOn(document,'hidden','get').mockReturnValue(true);
    const ui=await mount();
    try{
        await ui.emit({directShot:'approved',photo:true});
        expect(vi.mocked(comment).mock.calls[0][4]).toMatchObject({image,photo:true});
        expect(mocks.saved).toHaveBeenCalledWith(id,'assistant',expect.objectContaining({title:'手机图片'}));
        expect(mocks.os.openApp).not.toHaveBeenCalled();
    }finally{ui.close();}
});

it('锁屏等解锁再打开，锁回后清除预览，手选不读相册',async()=>{
    mocks.os.isLocked=true;
    const ui=await mount();
    try{
        await ui.emit({screenshot:'pick'});
        expect(document.querySelector('.pet-screenshot')).toBeNull();
        mocks.os.isLocked=false;
        await ui.render();
        expect(document.querySelector('.pet-screenshot')?.textContent).toContain('从手机选择');
        mocks.os.isLocked=true;
        await ui.render();
        mocks.os.isLocked=false;
        await ui.render();
        expect(document.querySelector('.pet-screenshot')).toBeNull();
        expect(mocks.read).not.toHaveBeenCalled();
        expect(comment).not.toHaveBeenCalled();
    }finally{ui.close();}
});

it('失效、锁定、收回、自己与非本地图片不调用模型',async()=>{
    const current=context();
    const signal=new AbortController().signal;
    const send=(key=id)=>sharePetScreenshot(key,{ticket:'approved'},()=>current,signal);
    current.os.isLocked=true;
    await send();
    current.os.isLocked=false;
    current.state.recalledIds=[id];
    await send();
    current.state.recalledIds=[];
    await send(SELF_PET_ID);
    expect(mocks.read).not.toHaveBeenCalled();
    mocks.read.mockResolvedValueOnce('https://fixture.invalid/image');
    await send();
    mocks.read.mockImplementationOnce(async()=>{mocks.current.mockReturnValue(false);return image;});
    await send();
    expect(comment).not.toHaveBeenCalled();
    expect(mocks.saved).not.toHaveBeenCalled();
});

it('原生菜单回到对应手记或私聊',async()=>{
    const ui=await mount();
    try{
        await ui.emit({open:true,tab:'journal'});
        expect(ui.host.textContent).toContain('还没有手记');
        await ui.emit({open:true,tab:'chat'});
        expect(mocks.os.setActiveCharacterId).toHaveBeenCalledWith(id);
        expect(mocks.os.openApp).toHaveBeenCalledWith(AppID.Chat);
    }finally{ui.close();}
});

it('回答前用户切换、收回或取消，都不写卡片或回显原生台词',async()=>{
    for(const stop of ['user','recall','abort']){
        const pair=context(),signal=new AbortController();
        const original=pair.os;
        vi.mocked(comment).mockImplementationOnce(async()=>{
            if(stop==='user')pair.os={...original,userProfile:{...original.userProfile}};
            if(stop==='recall')pair.state.recalledIds=[id];
            if(stop==='abort')signal.abort();
            return [{charId:id,charName:'小绿',text:'不再回显的台词'}];
        });
        await sharePetScreenshot(id,{ticket:'approved'},()=>pair,signal.signal);
        expect(mocks.finish).toHaveBeenLastCalledWith(id,'approved',undefined,undefined);
    }
    expect(comment).toHaveBeenCalledTimes(3);
    expect(mocks.saved).not.toHaveBeenCalled();
    expect(mocks.change).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.event.mock.calls)).not.toContain('不再回显的台词');
});

it('最近的截图不可用时留在本机手选，不传空图或当前页',async()=>{
    mocks.read.mockResolvedValueOnce(undefined);
    const ui=await mount();
    try{
        await ui.emit({screenshot:'recent'});
        const dialog=document.querySelector('.pet-screenshot');
        expect(dialog?.textContent).toContain('从手机选择');
        expect(dialog?.textContent).not.toContain('仅发送此图片');
        expect(mocks.capture).not.toHaveBeenCalled();
        expect(comment).not.toHaveBeenCalled();
    }finally{ui.close();}
});

it('分享截图失败后图片留在预览里，写明原因，可重新发送',async()=>{
    const ui=await mount();
    const press=(text:string)=>act(async()=>{[...document.querySelectorAll<HTMLButtonElement>('.pet-screenshot button')].find(b=>b.textContent===text)!.click();});
    try{
        vi.mocked(comment).mockRejectedValueOnce(Error('API Error 401: secret detail'));
        await ui.emit({screenshot:'recent'});
        await act(async()=>document.querySelector('.pet-screenshot img')!.dispatchEvent(new Event('load')));
        await press('仅发送此图片');
        expect(document.querySelector('.pet-screenshot [role=alert]')?.textContent).toContain('API 请求失败');
        expect(document.querySelector('.pet-screenshot')?.textContent).not.toContain('secret detail');
        const preview=document.querySelector('.pet-screenshot img')!;
        expect(preview.getAttribute('src')).toBe(image);
        await act(async()=>preview.dispatchEvent(new Event('load')));
        await press('重新发送');
        expect(comment).toHaveBeenCalledTimes(2);
        expect(document.querySelector('.pet-screenshot-reply')?.textContent).toBe('是落日呀');
        expect(mocks.saved).toHaveBeenCalledOnce();
    }finally{ui.close();}
});

it('吐槽当前页时气泡里能停止；失败写明原因，点重试再发一次',async()=>{
    mocks.os.activeApp=AppID.Chat;
    mocks.capture.mockResolvedValue({text:'这一页'});
    const ui=await mount();
    ui.state.muted=[];
    const press=(text:string)=>act(async()=>{[...ui.host.querySelectorAll('button')].find(b=>b.textContent===text)!.click();await settleTurns(60);});
    try{
        await ui.emit({open:true});
        await press('吐槽当前页');
        vi.mocked(comment).mockImplementationOnce((...args)=>new Promise((_done,fail)=>args[6].addEventListener('abort',()=>fail(args[6].reason))));
        await press('只看文字');
        expect(ui.host.querySelector('.pet-looking')?.textContent).toContain('正在看这一页');
        await press('停止');
        expect(vi.mocked(comment).mock.calls[0][6].aborted).toBe(true);
        expect(ui.host.querySelector('.pet-looking')).toBeNull();

        await ui.emit({open:true});
        await press('吐槽当前页');
        vi.mocked(comment).mockRejectedValueOnce(Error('API Error 429: raw'));
        await press('只看文字');
        expect(ui.host.querySelector('.pet-looking[role=alert]')?.textContent).toContain('API 请求失败');
        expect(mocks.os.addToast).not.toHaveBeenCalled();
        await press('重试');
        expect(comment).toHaveBeenCalledTimes(3);
        expect(mocks.saved).toHaveBeenCalledOnce();
        expect(ui.host.querySelector('.pet-looking')).toBeNull();
    }finally{ui.close();}
});
