// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import {BUILTIN_SULLY_ID} from '../sullyIdentity';
import {travelIntro} from './travelIntro';
import {LANDMARKS} from './islands';
import PostcardView from '../../components/desktopPet/PostcardView';

const {pose,load}=vi.hoisted(()=>{
    const pose=vi.fn(async(host:Element)=>host.appendChild(document.createElementNS('http://www.w3.org/2000/svg','svg')));
    return {pose,load:vi.fn(async()=>({postcardPose:pose}))};
});
vi.mock('./runtime',async original=>({...await original<object>(),loadPetRuntime:load}));
vi.mock('../../components/desktopPet/AlbumLeaf',()=>({default:()=>null}));

it('同游明信片只依赖两位旅伴的展示内容，其他角色和无关资料变更不会重画或翻回正面',async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    const host=document.createElement('div'),root=createRoot(host);
    const b:CharacterProfile={id:'b',name:'桃',avatar:'',description:'',systemPrompt:'',memories:[]};
    const a:CharacterProfile={...b,id:'a',name:'梨',chibiStudio:{vectorPet:{project:{figure:{body:'01'}},updatedAt:0}}};
    const card={t:10,s:LANDMARKS.findIndex(s=>s.id==='localhost_onsen'),c:['a','b'],v:0};
    const show=(first:CharacterProfile,second:CharacterProfile,t=card.t)=>act(async()=>{
        root.render(createElement(PostcardView,{card:{...card,t},characters:[second,first,{...b,id:BUILTIN_SULLY_ID}],notify:()=>{}}));
    });
    try{
        await show(a,b);
        const art=host.querySelector('svg');
        expect(art?.textContent).toContain('梨 & 桃');
        expect(art?.textContent).toContain(travelIntro.localhost_onsen);
        expect(art?.textContent).not.toContain('本地回环的泉水暖呼呼');
        act(()=>host.querySelector('button')!.click());
        await show({...a,description:'更新了资料'},{...b});
        expect(host.querySelector('svg')).toBe(art);
        expect(pose).toHaveBeenCalledTimes(1);
        expect(load).toHaveBeenCalledTimes(1);
        expect(host.querySelector('button')?.textContent).toBe('看正面');
        await show(a,{...b,name:'柚'});
        expect(host.querySelector('svg')?.textContent).toContain('梨 & 柚');
        expect(host.querySelector('button')?.textContent).toBe('看正面');
        await show(a,b,11);
        expect(host.querySelector('button')?.textContent).toBe('翻面');
    }finally{act(()=>root.unmount());vi.unstubAllGlobals();}
});
