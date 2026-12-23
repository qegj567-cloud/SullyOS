// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import type {CharacterProfile} from '../types';
import {handleLocalBack} from './localBackHandlers';
import {MomentLobby,type MomentView} from '../components/events/MomentLobby';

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
    const events=[{kind:'christmas' as const,title:'第五分钟',date:'平安夜',caption:'夜市',recordKey:'winter',pick,remove}];
    const screen=React.createElement(MomentLobby,{events,groups,characters,close,memory,current:'c7',blocked:false});
    const render=()=>act(()=>app.render(screen));
    render();
    function click(sel:string){act(()=>root.querySelector<HTMLButtonElement>(sel)!.click());}
    function search(value:string){
        const input=root.querySelector('input')!;
        act(()=>{
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
            input.dispatchEvent(new Event('input',{bubbles:true}));
        });
    }
    return {root,pick,remove,close,click,search,remount(){act(()=>app.render(null));render();}};
}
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
