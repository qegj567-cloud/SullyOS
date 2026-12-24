// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import type {CharacterProfile} from '../types';
import {handleLocalBack} from './localBackHandlers';
import {invitationLabel,MomentLobby,type MomentView} from '../components/events/MomentLobby';

const characters=Array.from({length:520},(_,i)=>({
    id:'c'+i,name:i===515?'小灯':'成员'+i,avatar:'',description:i===515?'Frost':'',groupId:i%2?'a':undefined,
    specialMomentRecords:i%5?undefined:{winter:{timestamp:i+1,content:''}},
    systemPrompt:'',memories:[],
})) as CharacterProfile[];
const groups=[{id:'a',name:'雪街',createdAt:1}];
const cleanup:Array<()=>void>=[];
afterEach(()=>{cleanup.splice(0).forEach(fn=>fn());vi.useRealTimers();vi.unstubAllGlobals();});
function mount(){
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    const root=document.createElement('div');
    document.body.append(root);
    const app=createRoot(root);
    cleanup.push(()=>{act(()=>app.unmount());root.remove();});
    const pick=vi.fn(),remove=vi.fn(),close=vi.fn(),memory={current:{} as MomentView};
    const events=[{kind:'christmas' as const,caption:'夜市',recordKey:'winter',pick,remove}];
    const render=(blocked=false)=>act(()=>app.render(React.createElement(MomentLobby,{events,groups,characters,close,memory,current:'c7',blocked})));
    render();
    function click(sel:string){act(()=>root.querySelector<HTMLButtonElement>(sel)!.click());}
    function search(value:string){
        const input=root.querySelector('input')!;
        act(()=>{
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
            input.dispatchEvent(new Event('input',{bubbles:true}));
        });
    }
    return {root,pick,remove,close,click,search,render,remount(){act(()=>app.render(null));render();}};
}
it('圣诞 23 至 25 日显示进行中，其余节日按各自日期显示状态，无独立名字时用节日名',()=>{
    const date=(d:number)=>new Date(2026,11,d,23,59,59);
    expect([22,23,24,25,26].map(d=>invitationLabel('christmas',date(d)).status)).toEqual(['预热','进行中','进行中','进行中','往期']);
    expect(invitationLabel('christmas',date(23))).toMatchObject({title:'第五分钟',date:'12.23 – 12.25',occasion:'圣诞节'});
    expect(invitationLabel('qixi',date(24))).toMatchObject({status:'往期',title:'星月梦境童话',date:'08.19'});
    expect(invitationLabel('tiny',date(24))).toMatchObject({status:'往期',date:'05.20'});
    expect(invitationLabel('white',date(24))).toMatchObject({status:'往期',title:'白色情人节',occasion:''});
    expect(invitationLabel('valentine',date(24))).toMatchObject({title:'情人节',occasion:''});
    expect(invitationLabel('christmas',new Date(2027,11,24)).status).toBe('往期');
});
it('跨午夜更新状态，不刷新页面、不新增门禁',()=>{
    vi.useFakeTimers();vi.setSystemTime(new Date(2026,11,25,23,59,59));
    const {root,click}=mount();
    expect(root.querySelector('.sm-state')?.textContent).toBe('进行中');
    act(()=>{vi.advanceTimersByTime(1000);});
    expect(root.querySelector('.sm-state')?.textContent).toBe('往期');
    click('.sm-invite');
    expect(root.querySelector('input')).not.toBeNull();
});
it('520 个角色只渲染可见区。搜索和分组、有记录取交集，返回保留选择',()=>{
    const {root,click,search,pick,remount}=mount();
    const rows=()=>root.querySelectorAll('.sm-row');
    expect(rows()).toHaveLength(0);
    click('.sm-invite');
    expect(rows().length).toBeLessThan(25);
    expect(rows()[0].textContent).toContain('成员7');
    click('.sm-tabs button:last-of-type');
    expect(rows()[0].getAttribute('aria-setsize')).toBe('104');
    act(()=>{const group=root.querySelector('select')!;group.value='a';group.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(rows()[0].getAttribute('aria-setsize')).toBe('52');
    search(' ＦＲＯＳＴ ');
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('小灯');
    click('.sm-row button');
    expect(pick).toHaveBeenCalledWith('c515');
    remount();
    expect(rows()).toHaveLength(1);
    expect(root.querySelector('input')?.value).toBe(' ＦＲＯＳＴ ');
    search('没有这个人');
    expect(rows()).toHaveLength(0);
    click('.sm-none button');
    expect(rows()[0].getAttribute('aria-setsize')).toBe('520');
    act(()=>{root.querySelector('input')!.focus();handleLocalBack();});
    expect(root.querySelector('input')).not.toBeNull();
    act(()=>{handleLocalBack();});
    expect(document.activeElement).toBe(root.querySelector('.sm-invite'));
});
it('滚动取消长按，真正长按有记录角色只触发确认且不会打开活动',()=>{
    vi.useFakeTimers();
    const {root,click,pick,remove}=mount();
    click('.sm-invite');
    const row=root.querySelectorAll('.sm-row button')[1];
    function down(){row.dispatchEvent(Object.assign(new MouseEvent('pointerdown',{bubbles:true}),{isPrimary:true,pointerId:2}));}
    act(()=>{down();root.querySelector('.sm-rows')!.dispatchEvent(new Event('scroll'));vi.advanceTimersByTime(650);});
    expect(remove).not.toHaveBeenCalled();
    act(()=>{down();vi.advanceTimersByTime(650);row.dispatchEvent(new MouseEvent('click',{detail:1,bubbles:true}));});
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('c515');
    expect(pick).not.toHaveBeenCalled();
});
// 键盘一收标题就重新出现、把列表往下推，按下时就收的话抬手选中的是上一个人。
it('开着键盘点角色，按下时不收键盘，点击落定或开始滑动才收',()=>{
    const {root,click,pick,render}=mount();
    click('.sm-invite');
    const input=root.querySelector('input')!;
    const row=()=>root.querySelectorAll<HTMLButtonElement>('.sm-row button')[2];
    const send=(type:string,on:Element=row())=>act(()=>{on.dispatchEvent(new MouseEvent(type,{bubbles:true}));});
    act(()=>input.focus());
    send('pointerdown');
    expect(document.activeElement).toBe(input);
    const id=characters.find(c=>c.name===row().title)!.id;
    send('click');
    expect(pick).toHaveBeenCalledWith(id);
    expect(document.activeElement).not.toBe(input);
    act(()=>input.focus());
    send('pointerdown',input);
    send('click',root.querySelector('.sm-picker')!);
    expect(document.activeElement).toBe(input);
    send('pointerdown');
    send('pointercancel');
    expect(document.activeElement).not.toBe(input);
    // 键盘弹着时只有带这个类名的滚动区能滑，滑不动就等不到 pointercancel。
    expect(root.querySelector('.sm-rows')!.classList.contains('overflow-y-auto')).toBe(true);
    act(()=>input.focus());
    render(true);
    expect(document.activeElement).not.toBe(input);
});
