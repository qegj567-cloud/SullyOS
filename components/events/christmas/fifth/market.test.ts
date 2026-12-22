// @vitest-environment jsdom
import {act,createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi,afterEach,beforeEach} from 'vitest';
import {Company,Banter,Portrait,type Pair} from './CompanyScene';
import {Garland,chatter} from './MarketCompany';
import {makeNight} from '../../../../utils/christmas2026/fifthBook';

vi.mock('../../../../utils/blobRef',()=>({
    useBlobRefUrl:(x:string)=>x.startsWith('blobref:')?undefined:x,
    isBlobRef:(x:string)=>x.startsWith('blobref:'),
    getBlobForRef:async()=>null,
}));
const host=document.createElement('div');
let root:ReturnType<typeof createRoot>;
const pair:Pair={name:'冬天',avatar:'avatar.png',sprites:{normal:'neutral.png',窃笑:'smirk.png',happy:'joy.png'},demo:false,
    faces:{'shop.comeback':'窃笑','shop.playAlong':'happy'}};
const mood=()=>host.querySelector('[data-mood]')?.getAttribute('data-mood');
beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    root=createRoot(host);
});
afterEach(()=>{
    act(()=>root.unmount());
    vi.useRealTimers();vi.unstubAllGlobals();
});
it('两种接话分别选用自定义和常规立绘，坏图回到同套其他立绘',()=>{
    const chat=chatter(makeNight('lane',false,false),'shop',false);
    const reply=vi.fn();
    act(()=>root.render(h(Company.Provider,{value:pair},h(Banter,{place:'shop',pair,chat,reply}))));
    expect(mood()).toBe('normal');
    act(()=>host.querySelector<HTMLButtonElement>('[data-act=tease]')!.click());
    expect(mood()).toBe('窃笑');
    expect(host.textContent).toContain(chat.comeback);
    act(()=>host.querySelector('img')!.dispatchEvent(new Event('error')));
    expect(mood()).toBe('normal');
    act(()=>host.querySelector<HTMLButtonElement>('[data-act=side]')!.click());
    expect(mood()).toBe('happy');
    expect(host.textContent).toContain(chat.playAlong);
    expect(reply.mock.calls).toEqual([['tease'],['side']]);
});
it('本地立绘令牌丢失、头像不可用时仍能显示对话',async()=>{
    vi.useFakeTimers();
    act(()=>root.render(h(Company.Provider,{value:{...pair,sprites:{normal:'blobref:missing'}}},
        h(Portrait,{}),h('span',null,'等你一下'))));
    await act(async()=>{await vi.advanceTimersByTimeAsync(750);});
    expect(mood()).toBe('avatar');
    act(()=>host.querySelector('img')!.dispatchEvent(new Event('error')));
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('等你一下');
});
it('灯串只对应收藏过的店，乱序回店仍是每家一盏',()=>{
    act(()=>root.render(h(Garland,{visited:['theatre','cinema']})));
    const candles=Array.from(host.querySelectorAll<HTMLElement>('[data-bulb][data-on=true]'),el=>el.dataset.bulb);
    expect(candles).toEqual(['cinema','theatre']);
    expect(host.querySelectorAll('[data-bulb]')).toHaveLength(5);
});
