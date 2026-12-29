// @vitest-environment jsdom
import {createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {expect,it,vi} from 'vitest';
import DesktopPetApp from '../../apps/DesktopPetApp';
import {emptyPets,togglePet,PET_STATE_KEY} from './state';
import {DB} from '../db';
import {readPets} from './petSubscription';

const {characters}=vi.hoisted(()=>({characters:[{
    id:'stage-a',name:'梨',avatar:'avatar.png',sprites:{chibi:'still.png'},
    chibiStudio:{vectorPet:{img:'vector.png',project:{figure:{body:'01'}},updatedAt:1}},
}]}));
vi.mock('../../context/OSContext',()=>({useOS:()=>({characters,userProfile:{name:'夏',avatar:'',bio:''},addToast:vi.fn()})}));
vi.mock('./runtime',async original=>({...await original<typeof import('./runtime')>(),
    loadPetRuntime:async()=>{throw Error('use thumbnail');}}));

it('阵容的更多菜单切换手办和动态造型，舞台与存档一致',async()=>{
    const state=emptyPets();
    togglePet(state,characters[0].id);
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(state));
    const host=document.createElement('div'),root=createRoot(host);
    const image=()=>host.querySelector('.pet-tide-actor img')?.getAttribute('src');
    const click=(selector:string)=>flushSync(()=>host.querySelector<HTMLButtonElement>(selector)!.click());
    try{
        root.render(createElement(DesktopPetApp));
        await vi.waitFor(()=>expect(image()).toBe('vector.png'));
        click('button[aria-label="更多"]');
        const group='[aria-label="桌宠形象"]';
        expect(host.querySelector(group)?.textContent).toContain('手办形象');
        click(group+' button:first-child');
        await vi.waitFor(()=>expect(image()).toBe('still.png'));
        expect((await readPets())?.stillIds).toEqual(['stage-a']);
        click(group+' button:last-child');
        await vi.waitFor(()=>expect(image()).toBe('vector.png'));
        expect((await readPets())?.stillIds).toBeUndefined();
    }finally{root.unmount();}
});
