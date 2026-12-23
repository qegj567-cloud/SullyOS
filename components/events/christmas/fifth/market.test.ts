// @vitest-environment jsdom
import {act,createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import {it,expect,vi,afterEach,beforeEach} from 'vitest';
import {Company,Banter,Portrait,type Pair} from './CompanyScene';
import {Garland,Market,Pause} from './MarketCompany';
import {makeNight} from '../../../../utils/christmas2026/fifthBook';
import type {Exchange} from '../../../../utils/christmas2026/fifthScript';

vi.mock('../../../../utils/blobRef',()=>({
    useBlobRefUrl:(x:string)=>x.startsWith('blobref:')?undefined:x,
    isBlobRef:(x:string)=>x.startsWith('blobref:'),
    getBlobForRef:async()=>null,
}));
const host=document.createElement('div');
let root:ReturnType<typeof createRoot>;
const pair:Pair={name:'冬天',avatar:'avatar.png',sprites:{normal:'neutral.png',窃笑:'smirk.png',happy:'joy.png'},demo:false,
    faces:{'shop.comeback':'窃笑','shop.playAlong':'happy'}};
const chat:Exchange={whisper:'模型开口',tease:'第一种接话',comeback:'第一种回应',side:'第二种接话',playAlong:'第二种回应',outside:'离店后的一句'};
const mood=()=>host.querySelector('[data-mood]')?.getAttribute('data-mood');
beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    root=createRoot(host);
});
afterEach(()=>{
    act(()=>root.unmount());
    vi.useRealTimers();vi.unstubAllGlobals();
});
it.each(['tease','side'] as const)('店里选 %s 后只留角色的接话与相应表情，坏图回到同套其他立绘',choice=>{
    const reply=vi.fn();
    act(()=>root.render(h(Company.Provider,{value:pair},h(Banter,{place:'shop',pair,chat,reply}))));
    expect(mood()).toBe('normal');
    act(()=>host.querySelector<HTMLButtonElement>('[data-act='+choice+']')!.click());
    expect(mood()).toBe(choice==='tease'?'窃笑':'happy');
    expect(host.textContent).toBe(pair.name+(choice==='tease'?chat.comeback:chat.playAlong));
    expect(host.querySelector('button,.fm-reply')).toBeNull();
    act(()=>host.querySelector('img')!.dispatchEvent(new Event('error')));
    expect(mood()).toBe('normal');
    expect(reply.mock.calls).toEqual([[choice]]);
});
it('回到有接话记录的店时仍只显示角色的回答',()=>{
    act(()=>root.render(h(Banter,{pair,chat,place:'shop',chosen:'side',reply:vi.fn()})));
    expect(host.textContent).toBe(pair.name+chat.playAlong);
    expect(host.querySelector('button,.fm-reply')).toBeNull();
});
it.each([false,true])('夜市只显示对应场景的来稿，台词缺失仍能进店和休息（试玩 %s）',demo=>{
    const t=makeNight('lane',true,false);
    const props={pair:{...pair,demo},visit:vi.fn(),rest:vi.fn(),ticket:vi.fn()};
    act(()=>root.render(h(Market,{...props,t})));
    expect(host.querySelector('.fm-remark')).toBeNull();
    expect(host.querySelectorAll('[data-act^="visit-"]')).toHaveLength(5);
    act(()=>host.querySelector<HTMLButtonElement>('[data-act=take-seat]')!.click());
    expect(props.rest).toHaveBeenCalledOnce();
    t.greeting='检票后的问候';
    t.chats={shop:chat};
    act(()=>root.render(h(Market,{...props,t})));
    expect(host.querySelector('.fm-remark p')?.textContent).toBe(t.greeting);
    act(()=>root.render(h(Market,{...props,t,last:'shop'})));
    expect(host.querySelector('.fm-remark p')?.textContent).toBe(chat.outside);
    act(()=>root.render(h(Market,{...props,t,last:'cinema'})));
    expect(host.querySelector('.fm-remark')).toBeNull();
});
it('逐店收好纪念品才亮出下一站，已收可回看，第五件之前不能提前去咖啡馆',()=>{
    const route=['shop','portrait','cinema','awards','theatre'] as const;
    const props={pair,visit:vi.fn(),rest:vi.fn(),ticket:vi.fn()};
    const t=makeNight('lane',true,false);
    for(let i=0;i<=route.length;i++){
        t.visited=route.slice(0,i);
        props.visit.mockClear();
        act(()=>root.render(h(Market,{...props,t})));
        const doors=Array.from(host.querySelectorAll<HTMLButtonElement>('.fm-alley button'));
        expect(doors).toHaveLength(6);
        expect(doors.filter(b=>b.hasAttribute('aria-current'))).toEqual([doors[i]]);
        expect(doors[i].querySelector('.fm-next')!.textContent).toBe(i?'下一站':'第一站');
        expect(doors.map(b=>b.disabled)).toEqual(doors.map((_,index)=>index>i));
        act(()=>doors.forEach(b=>b.click()));
        expect(props.visit.mock.calls.flat()).toEqual([...route,'cafe'].slice(0,i+1));
    }
});
it('旧存档里跳过的第一家是下一站，已收的店、路灯和双人票仍可用',()=>{
    const t=makeNight('lane',true,false);
    t.visited=['theatre','shop','cinema'];
    const props={pair,t,visit:vi.fn(),rest:vi.fn(),ticket:vi.fn()};
    act(()=>root.render(h(Market,props)));
    expect(host.querySelector('[aria-current=step]')?.getAttribute('data-act')).toBe('visit-portrait');
    act(()=>host.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.click()));
    expect(props.visit.mock.calls.flat()).toEqual(['shop','portrait','cinema','theatre']);
    expect(props.rest).toHaveBeenCalledOnce();
    expect(props.ticket).toHaveBeenCalledOnce();
});
it('路灯下没有来稿时保留立绘和返回，不显示空对话或本地台词',()=>{
    const onBack=vi.fn();
    act(()=>root.render(h(Company.Provider,{value:pair},h(Pause,{pair,onBack}))));
    expect(mood()).toBe('normal');
    expect(host.querySelector('.fm-quiet,.fm-reply,[data-act=idle-ask]')).toBeNull();
    act(()=>host.querySelector<HTMLButtonElement>('[data-act=idle-next]')!.click());
    expect(onBack).toHaveBeenCalledOnce();
});
it.each(['idle-ask','idle-side'])('路灯下选 %s 后不重复玩家话语也不留另一个选项',choice=>{
    act(()=>root.render(h(Pause,{pair,chat,onBack:vi.fn()})));
    const line=()=>host.querySelector('.fm-dialogue-line p')?.textContent;
    expect(line()).toBe(chat.whisper);
    act(()=>host.querySelector<HTMLButtonElement>('[data-act='+choice+']')!.click());
    expect(line()).toBe(choice==='idle-ask'?chat.comeback:chat.playAlong);
    expect(host.querySelector('.fm-reply,.fm-quiet button')).toBeNull();
    expect(host.querySelector('[data-act=idle-next]')).not.toBeNull();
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
