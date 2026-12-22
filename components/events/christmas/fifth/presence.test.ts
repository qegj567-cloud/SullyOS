// @vitest-environment jsdom
import React,{act,useState,createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import type {APIConfig,SpecialMomentRecord} from '../../../../types';
import {makeNight,saveAlbum,type Night} from '../../../../utils/christmas2026/fifthBook';
import type {WriterHost} from '../../../../utils/christmas2026/fifthWriter';
import {handleLocalBack} from '../../../../utils/localBackHandlers';
import {FifthSession} from './FifthSession';
import {FifthSlot,FifthRibbon,useFifthTrip} from './FifthPresence';

const enter=vi.fn(),stop=vi.fn(),save=vi.fn();
let job:WriterHost;
vi.mock('../../../../utils/christmas2026/fifthWriter',()=>({
    readyForNight:()=>true,
    NightWriter:class {
        constructor(_:unknown,host:WriterHost){job=host;}
        enter(){enter();job.report('开场与双人百货');}
        missing(slot:number){return job.current()?.failed.includes(slot)??false;}
        stop(){stop();}
    },
}));
vi.mock('../ChristmasSoundscape',()=>({useChristmasSoundscape:()=>({unlock:vi.fn(),triggerKeepsakeGlow:vi.fn()})}));
vi.mock('../../../../utils/analytics',()=>({trackEvent:vi.fn()}));
vi.mock('./RunningReindeer',()=>({RunningReindeer:({onClick}:{onClick?:()=>void})=>
    h('button',{'data-act':'deer',onClick})}));

const host=document.createElement('div');
let root:ReturnType<typeof createRoot>;
const action=(name:string)=>host.querySelector<HTMLButtonElement>('[data-act="'+name+'"]');
const click=(name:string)=>act(()=>action(name)!.click());
function Phone({locked=false,record}:{locked?:boolean;record?:SpecialMomentRecord}){
    const [inApp,open]=useState(true);
    const trip=useFifthTrip(inApp,locked);
    const leave=()=>open(false);
    return h(React.Fragment,null,
        trip.keep&&h(FifthSlot,{foreground:inApp,report:trip.report,leave,children:
            h(FifthSession,{char:{id:'s',name:'甲',avatar:'',description:'',systemPrompt:'',memories:[]},
                user:{name:'乙',avatar:'',bio:''},lane:'one',globalApi:{} as APIConfig,record,
                confirm:async()=>true,onClose:leave,onSave:save})}),
        trip.visible&&h(FifthRibbon,{state:trip.state,foreground:inApp,leave,
            resume:()=>open(true),dismiss:()=>trip.report('idle')})
    );
}
beforeEach(()=>{
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    root=createRoot(host);
});
afterEach(()=>{act(()=>root.unmount());vi.unstubAllGlobals();});

function mount(active?:Night){
    const record=active&&saveAlbum(undefined,'one',{version:1,past:[],active});
    act(()=>root.render(h(Phone,{record})));
}
async function startTrip(){
    mount();
    click('start');
    await act(async()=>{action('online')!.click();});
}
const dialog=()=>host.querySelector('[role=dialog]')!.textContent!.replace(/\s/g,'');

it('新局先说明四次上限，确认后才开票，双人票按新批次列出进度和重试项',()=>{
    mount();
    click('start');
    expect(dialog()).toContain('首次最多4次');
    expect(enter).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    click('online');
    expect(job.current()?.schedule).toBe(4);
    act(()=>job.update({attempted:[1,2,3,4],failed:[1,2,3,4]}));
    click('menu');
    expect(dialog()).toContain('已预留4/4步');
    const retry=host.querySelectorAll('[role=dialog] [data-act^=retry-]');
    expect(Array.from(retry,button=>button.getAttribute('data-act'))).toEqual(['retry-1','retry-2','retry-3','retry-4']);
    ['开场与百货、研究所','电影院、颁奖台与木偶戏','私人回信','礼物与窗边闲话'].forEach((title,i)=>{
        expect(retry[i].textContent).toContain(title);
    });
});

it.each([4,6])('续玩沿用原来的 %i 次上限、已预留的步骤和重试编号',limit=>{
    const active=makeNight('one',true,false);
    if(limit===6)delete active.schedule;
    active.attempted=limit===4?[1,2,3]:[2,3,5];
    active.failed=limit===4?[3]:[5];
    active.retryCount=1;
    mount(active);
    click('resume');
    expect(dialog()).toContain('首次最多'+limit+'次');
    expect(enter).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    click('resume-online');
    expect(enter).toHaveBeenCalledOnce();
    expect(job.current()).toEqual(active);
    click('menu');
    expect(dialog()).toContain('已预留3/'+limit+'步');
    expect(dialog()).toContain('重试1次');
    expect(action('retry-'+active.failed[0])?.textContent).toContain('私人回信');
});

it('六次旧票重新开始时展示四次新授权，未同意前保留原进度',()=>{
    const old=makeNight('one',true,false);
    delete old.schedule;
    old.attempted=[2,3,5];
    mount(old);
    click('new');
    click('replace');
    expect(dialog()).toContain('首次最多4次');
    expect(dialog()).not.toContain('首次最多6次');
    expect(enter).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    click('online');
    expect(job.current()).toMatchObject({schedule:4,attempted:[]});
    expect(job.current()?.id).not.toBe(old.id);
});

it('切走后不拦截返回，后台写完仍能回到原场，返回不重发',async()=>{
    await startTrip();
    const id=job.current()!.id;
    click('leave-fifth');
    expect(host.querySelector('[data-fifth-slot=away]')).toBeTruthy();
    expect(host.querySelector('[data-statusbar-tone]')).toBeNull();
    expect(handleLocalBack()).toBe(false);
    expect(stop).not.toHaveBeenCalled();
    act(()=>{job.update({opening:'本局唯一来稿'});job.report('');});
    expect(host.querySelector('[data-fifth-ribbon=ready]')).toBeTruthy();
    click('deer');
    expect(job.current()?.id).toBe(id);
    expect(host.textContent).toContain('本局唯一来稿');
    expect(host.querySelector('[data-fifth-ribbon]')).toBeNull();
    expect(enter).toHaveBeenCalledOnce();
    expect(save.mock.calls.at(-1)?.[0].active.opening).toBe('本局唯一来稿');
});
it('返回键暂离，加载途中返回再切走，中断有提示，收起后销毁会话',async()=>{
    await startTrip();
    act(()=>{expect(handleLocalBack()).toBe(true);});
    click('deer');
    expect(enter).toHaveBeenCalledOnce();
    click('leave-fifth');
    act(()=>{job.update({attempted:[2],failed:[2]});job.report('');});
    expect(host.querySelector('[data-fifth-ribbon=failed]')).toBeTruthy();
    click('dismiss-fifth');
    expect(stop).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-fifth-slot]')).toBeNull();
});
it('锁定会注销活动并销毁等待中的请求，解除后不自动重发',async()=>{
    await startTrip();
    click('leave-fifth');
    act(()=>root.render(h(Phone,{locked:true})));
    expect(host.querySelector('[data-fifth-slot], [data-fifth-ribbon]')).toBeNull();
    expect(stop).toHaveBeenCalledOnce();
    act(()=>root.render(h(Phone,{})));
    expect(enter).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-fifth-slot]')).toBeNull();
});
