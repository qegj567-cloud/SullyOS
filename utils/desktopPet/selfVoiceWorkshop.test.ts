// @vitest-environment jsdom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {expect,it,vi} from 'vitest';
import type {UserProfile} from '../../types';
import {DB} from '../db';
import {emptyPets,PET_STATE_KEY} from './state';
import {readPets} from './petSubscription';
import {localReaction} from './localReactions';
import {selfPetCharacter} from './self';
import VoiceWorkshop from '../../components/desktopPet/VoiceWorkshop';

const userProfile={name:'小清'} as UserProfile;
vi.mock('../../context/OSContext',()=>({useOS:()=>({userProfile,characters:[],addToast:vi.fn()})}));
vi.mock('./scanCorpus',()=>({scanCorpus:async()=>({hello:['新草稿'],pat:['摸摸头。']})}));
vi.mock('./actions',()=>({petEvent:vi.fn()}));
vi.mock('../../components/desktopPet/PetFigure',()=>({default:()=>null}));

it('自己没有私聊也可生成预览、手改台词并保存，重读后只用自己的语料',async()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    vi.stubGlobal('matchMedia',()=>({matches:true}));
    HTMLDialogElement.prototype.showModal??=function(){this.open=true;};
    const host=document.createElement('div'),root=createRoot(host),close=vi.fn();
    const char=selfPetCharacter(userProfile),state=emptyPets();
    state.corpora={other:{hello:['同伴的问候']}};
    await DB.saveAsset(PET_STATE_KEY,JSON.stringify(state));
    try{
        await act(async()=>root.render(createElement(VoiceWorkshop,{char,state,close})));
        expect(host.querySelector('.pv-consent')?.textContent).toContain('不读取私聊');
        const generate=host.querySelector<HTMLButtonElement>('.pv-scan')!;
        expect(generate.textContent).toBe('生成整包');
        await act(async()=>{generate.click();await vi.dynamicImportSettled();});
        const textarea=host.querySelector('textarea')!;
        expect(textarea.value).toBe('新草稿');
        expect((await readPets()).corpora?.[char.id]).toBeUndefined();
        act(()=>{
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(textarea,'自己的问候');
            textarea.dispatchEvent(new Event('input',{bubbles:true}));
        });
        await act(async()=>{
            host.querySelector<HTMLButtonElement>('.pv-actions .primary')!.click();
            await vi.waitFor(()=>expect(close).toHaveBeenCalledOnce());
        });
        const saved=await readPets();
        expect(localReaction(saved,char.id,'hello')).toBe('自己的问候');
        expect(localReaction(saved,char.id,'pat')).toBe('摸摸头。');
        expect(localReaction(saved,'other','hello')).toBe('同伴的问候');
    }finally{act(()=>root.unmount());vi.unstubAllGlobals();}
});
