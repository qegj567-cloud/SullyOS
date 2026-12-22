// @vitest-environment jsdom
import React,{act,useState,createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import type {APIConfig} from '../../../../types';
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
        missing(){return false;}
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
function Phone({locked=false}:{locked?:boolean}){
    const [inApp,open]=useState(true);
    const trip=useFifthTrip(inApp,locked);
    const leave=()=>open(false);
    return h(React.Fragment,null,
        trip.keep&&h(FifthSlot,{foreground:inApp,report:trip.report,leave,children:
            h(FifthSession,{char:{id:'s',name:'甲',avatar:'',description:'',systemPrompt:'',memories:[]},
                user:{name:'乙',avatar:'',bio:''},lane:'one',globalApi:{} as APIConfig,
                confirm:async()=>true,onClose:leave,onSave:save})}),
        trip.visible&&h(FifthRibbon,{state:trip.state,foreground:inApp,leave,
            resume:()=>open(true),dismiss:()=>trip.report('idle')})
    );
}
beforeEach(async()=>{
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    root=createRoot(host);
    act(()=>root.render(h(Phone,{})));
    click('start');
    await act(async()=>{action('online')!.click();});
});
afterEach(()=>{act(()=>root.unmount());vi.unstubAllGlobals();});

it('切走后不拦截返回，后台写完仍能回到原场，返回不重发',()=>{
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
it('返回键暂离，加载途中返回再切走，中断有提示，收起后销毁会话',()=>{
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
it('锁定会注销活动并销毁等待中的请求，解除后不自动重发',()=>{
    click('leave-fifth');
    act(()=>root.render(h(Phone,{locked:true})));
    expect(host.querySelector('[data-fifth-slot], [data-fifth-ribbon]')).toBeNull();
    expect(stop).toHaveBeenCalledOnce();
    act(()=>root.render(h(Phone,{})));
    expect(enter).toHaveBeenCalledOnce();
    expect(host.querySelector('[data-fifth-slot]')).toBeNull();
});
