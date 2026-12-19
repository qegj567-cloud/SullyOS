// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import PetCloset from '../../components/desktopPet/PetCloset';
import type {ClosetRow} from './runtime';

const calls=vi.hoisted(()=>({runtime:vi.fn(),save:vi.fn(),toast:vi.fn(),event:vi.fn(),sync:vi.fn()}));
vi.mock('./runtime',()=>({loadPetRuntime:calls.runtime}));
vi.mock('./saveLook',()=>({saveVectorPet:calls.save,lookSaveMessage:String}));
vi.mock('./androidPet',()=>({waitForAndroidPetLook:calls.sync}));
vi.mock('./actions',()=>({petEvent:calls.event,recordStudioAction:vi.fn()}));
vi.mock('./store',()=>({changePets:vi.fn()}));
vi.mock('../../context/OSContext',()=>({useOS:()=>({addToast:calls.toast})}));
vi.mock('../../hooks/useLocalBackHandler',()=>({useLocalBackHandler:vi.fn()}));

it('手机衣柜只挂载当前可见行，较慢的试穿不能覆盖新选择，点换上才保存并等待当前伙伴刷新',async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('ResizeObserver',class{observe(){} disconnect(){}});
    vi.stubGlobal('requestAnimationFrame',()=>1);
    vi.stubGlobal('cancelAnimationFrame',()=>{});
    const host=document.body.appendChild(document.createElement('div'));
    const root=createRoot(host);
    const proto=HTMLDialogElement.prototype,show=proto.showModal,close=proto.close;
    proto.showModal=function(){this.open=true;};
    proto.close=function(){this.open=false;};
    const rows=Array.from({length:1000},(_,i)=>({id:String(i),name:'收藏'+i,kind:'outfit',category:'日常',slots:['coat']}));
    let finish!:(p:unknown)=>void;
    const first=new Promise(resolve=>{finish=resolve;});
    const session={body:'02',list:vi.fn(async()=>({rows,categories:['日常']})),organize:vi.fn(),filter:(r:ClosetRow[])=>r,
        tryOn:vi.fn(async(row:ClosetRow)=>row.id==='0'?first:{id:row.id})};
    const thumbnail=vi.fn(async(project:{id:string})=>'data:image/png;base64,'+project.id);
    const builtins=vi.fn();
    calls.runtime.mockResolvedValue({petCloset:()=>session,exportPetThumbnail:thumbnail,listQuickVectorLooks:builtins});
    calls.save.mockResolvedValue({updatedAt:2});
    const onClose=vi.fn();
    const click=async(selector:string)=>act(async()=>{host.querySelector<HTMLButtonElement>(selector)!.click();});
    try{
        const char:CharacterProfile={id:'my-id',name:'私人名字',avatar:'',description:'',systemPrompt:'',memories:[],
            chibiStudio:{vectorPet:{updatedAt:1,project:{figure:{body:'02'}}}}};
        await act(async()=>root.render(React.createElement(PetCloset,{char,fromPhone:true,still:false,onClose})));
        expect(calls.event).toHaveBeenCalledWith('悬浮打开衣柜');
        expect(host.querySelectorAll('.pc-entry').length).toBeLessThan(22);
        expect(builtins).not.toHaveBeenCalled();
        session.list.mockRejectedValueOnce(Error('私人分类'));
        await click('.pc-move');
        await click('.pc-edit button:not([disabled])');
        expect(host.textContent).toContain('已保存，衣柜列表暂时无法刷新');
        expect(calls.event).toHaveBeenCalledWith('衣柜读取失败');
        expect(calls.event).not.toHaveBeenCalledWith('衣柜整理失败');
        await click('.pc-empty button');
        expect(session.organize).toHaveBeenCalledOnce();
        expect(calls.event.mock.calls.filter(([action])=>action==='悬浮打开衣柜')).toHaveLength(1);
        await click('[aria-label="试穿收藏0"]');
        await click('[aria-label="试穿收藏1"]');
        await act(async()=>finish({id:'0'}));
        expect(thumbnail).toHaveBeenCalledTimes(1);
        expect(calls.event.mock.calls.filter(([action])=>action==='衣柜试穿成功')).toHaveLength(1);
        expect(host.querySelector('footer')?.textContent).toContain('收藏1');
        expect(calls.save).not.toHaveBeenCalled();
        await click('footer button');
        expect(calls.save).toHaveBeenCalledWith(char.id,{id:'1'},expect.objectContaining({image:'data:image/png;base64,1'}));
        expect(calls.sync).toHaveBeenCalledWith(char.id,{updatedAt:2});
        expect(onClose).toHaveBeenCalledTimes(1);
    }finally{
        await act(async()=>root.unmount());
        host.remove();proto.showModal=show;proto.close=close;
        vi.unstubAllGlobals();
    }
});
