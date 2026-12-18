// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,expect,it,vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import {BUILTIN_SULLY_ID} from '../sullyIdentity';
import {usePetLooks,withPetLook} from './usePetLooks';

const runtime=vi.hoisted(()=>({
    createSullyProject:vi.fn(()=>({figure:{body:'01'}})),
    exportPetThumbnail:vi.fn(async()=>'thumb'),
}));
vi.mock('./runtime',()=>({loadPetRuntime:vi.fn(async()=>runtime)}));

describe('随行桌宠 · Sully 的默认造型',()=>{
    const look={project:{figure:{body:'01'}},img:'builtin',updatedAt:0};
    const c={id:BUILTIN_SULLY_ID,name:'改过昵称',sprites:{chibi:'room'},chibiStudio:{like520:{img:'old'}}} as unknown as CharacterProfile;
    it('仅为内置角色提供默认值，保留其他手办与原记录',()=>{
        const dressed=withPetLook(c,look);
        expect(dressed.chibiStudio?.vectorPet).toBe(look);
        expect(dressed.chibiStudio?.like520).toBe(c.chibiStudio?.like520);
        expect(c.chibiStudio?.vectorPet).toBeUndefined();
        expect(dressed.sprites?.chibi).toBe('room');
        const other={...c,id:'other',name:'Sully'};
        expect(withPetLook(other,look)).toBe(other);
    });
    it('保留用户已保存的穿搭、发型与眼睛',()=>{
        const saved={...c,chibiStudio:{vectorPet:{project:{hairColor:'#932211'},updatedAt:123}}};
        expect(withPetLook(saved,look)).toBe(saved);
    });
    it('常驻舞台跳过手办与缩略图，其他入口共用预览且不替换正在播放的造型',async()=>{
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
        const root=createRoot(document.createElement('div'));
        let stage!:ReturnType<typeof usePetLooks>,preview!:ReturnType<typeof usePetLooks>;
        function Overlay({still}:{still:boolean}){
            stage=usePetLooks([c],{liveOnly:true,stillIds:still?[c.id]:undefined});
            return null;
        }
        function Preview(){
            preview=usePetLooks([c]);
            return null;
        }
        const render=async(still:boolean,show=false)=>act(async()=>{
            root.render(createElement('div',{},createElement(Overlay,{still}),show && createElement(Preview),show && createElement(Preview)));
        });
        try{
            await render(true);
            expect(stage.loading).toBe(false);
            expect(stage.characters[0]).toBe(c);
            expect(runtime.createSullyProject).not.toHaveBeenCalled();
            runtime.createSullyProject.mockImplementationOnce(()=>{throw Error('造型加载失败');});
            await render(false);
            expect(stage.loading).toBe(false);
            expect(stage.characters[0]).toBe(c);
            await render(true);
            await render(false);
            const live=stage.characters[0].chibiStudio?.vectorPet;
            expect(live?.project).toMatchObject({figure:{body:'01'}});
            expect(runtime.exportPetThumbnail).not.toHaveBeenCalled();
            await render(false,true);
            expect(runtime.exportPetThumbnail).toHaveBeenCalledOnce();
            expect(preview.characters[0].chibiStudio?.vectorPet).toEqual({...live,img:'thumb'});
            await render(false);
            expect(stage.characters[0].chibiStudio?.vectorPet).toBe(live);
            expect(live?.img).toBeUndefined();
            expect(c.chibiStudio?.vectorPet).toBeUndefined();
        }finally{
            act(()=>root.unmount());
            vi.unstubAllGlobals();
        }
    });
});
