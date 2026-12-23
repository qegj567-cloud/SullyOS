// @vitest-environment jsdom
import React,{act,useState,createElement as h} from 'react';
import {createRoot} from 'react-dom/client';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import type {APIConfig,SpecialMomentRecord} from '../../../../types';
import {makeNight,saveAlbum,type Night} from '../../../../utils/christmas2026/fifthBook';
import type {WriterHost,WriterInput} from '../../../../utils/christmas2026/fifthWriter';
import {setApiRequestCaptureArmed} from '../../../../utils/apiCallLog';
import {handleLocalBack} from '../../../../utils/localBackHandlers';
import {FifthSession} from './FifthSession';
import {FifthSlot,FifthRibbon,useFifthTrip} from './FifthPresence';

const enter=vi.fn(),stop=vi.fn(),save=vi.fn(),retry=vi.fn();
let job:WriterHost;
let input:WriterInput;
vi.mock('../../../../utils/christmas2026/fifthWriter',()=>({
    readyForNight:()=>true,
    NightWriter:class {
        constructor(args:WriterInput,host:WriterHost){input=args;job=host;}
        enter(){enter();job.report('开场与双人百货');}
        missing(slot:number){return job.current()?.failed.includes(slot)??false;}
        retry(slot:number){retry(slot);job.update({failed:job.current()!.failed.filter(s=>s!==slot)});return true;}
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
        trip.keep&&h(FifthSlot,{foreground:inApp,report:trip.report,leave,retryRef:trip.retryRef,children:
            h(FifthSession,{char:{id:'s',name:'甲',avatar:'',description:'',systemPrompt:'',memories:[]},
                user:{name:'乙',avatar:'',bio:''},lane:'one',globalApi:{} as APIConfig,record,
                confirm:async()=>true,onClose:leave,onSave:save})}),
        trip.visible&&h(FifthRibbon,{state:trip.state,foreground:inApp,leave,retryRef:trip.retryRef,
            resume:()=>open(true),dismiss:()=>trip.report('idle')})
    );
}
beforeEach(()=>{
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
    root=createRoot(host);
});
afterEach(()=>{act(()=>root.unmount());vi.unstubAllGlobals();setApiRequestCaptureArmed(false);});

function mount(active?:Night){
    const record=active&&saveAlbum(undefined,'one',{version:1,past:[],active});
    act(()=>root.render(h(Phone,{record})));
}
async function startTrip(){
    mount();
    await act(async()=>{action('start')!.click();});
}
const dialog=()=>host.querySelector('[role=dialog]')!.textContent!.replace(/\s/g,'');

it('调试抓取未关闭时先解释原因，不覆盖进度也不启动生成',()=>{
    setApiRequestCaptureArmed(true);
    mount();click('start');
    expect(dialog()).toContain('本次发送统计');
    expect(save).not.toHaveBeenCalled();
    expect(enter).not.toHaveBeenCalled();
});

it('慢存储写入后才回读，写库失败不能放行',async()=>{
    await startTrip();
    let done!:()=>void;
    save.mockReturnValueOnce(new Promise<void>(r=>{done=r;}));
    act(()=>job.update({attempted:[1]}));
    let complete=false;
    const reserved=input.confirm(job.current()!.id,1,0).finally(()=>{complete=true;});
    await new Promise(r=>setTimeout(r,0));
    expect(complete).toBe(false);
    done();expect(await reserved).toBe(true);
    save.mockRejectedValueOnce(Error('quota'));
    act(()=>job.update({attempted:[1,2]}));
    expect(await input.confirm(job.current()!.id,2,0)).toBe(false);
});

it('开场失败的票面与顶部重试均可见原因，复制摘要不收费且不带身份',async()=>{
    const writeText=vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator',{clipboard:{writeText}});
    await startTrip();
    act(()=>{job.update({attempted:[1],failed:[1],issues:{1:{code:'auth',status:401}}});job.report('');});
    expect(host.querySelector('.fv-ticket')?.textContent).toContain('HTTP 401');
    click('retry-fifth');
    expect(dialog()).toContain('接口拒绝访问');
    await act(async()=>{action('copy-issue')!.click();});
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText.mock.calls[0][0]).toContain('第五分钟 · 开场与百货、研究所 [auth]');
    expect(writeText.mock.calls[0][0]).not.toMatch(/甲|乙/);
    expect(retry).not.toHaveBeenCalled();
});

it('新局只在邀请函旁提示四次调用，点一下就沿用角色记忆，双人票按批次列出重试项',()=>{
    mount();
    expect(host.textContent).toContain('约 4 次模型调用');
    expect(host.querySelector('input[type=checkbox],[role=dialog]')).toBeNull();
    expect(enter).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    click('start');
    expect(job.current()).toMatchObject({schedule:4,memory:true,sharedContext:true});
    act(()=>job.update({plan:{shop:[],portrait:[],cinema:[],awards:[],theatre:[],letter:[]},attempted:[1,2,3,4],failed:[1,2,3,4]}));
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
    expect(dialog()).toContain('本场共'+limit+'步');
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

it('旧票重新开始先提示新局四次调用，未确认覆盖前保留原进度',()=>{
    const old=makeNight('one',true,false);
    delete old.schedule;
    old.attempted=[2,3,5];
    mount(old);
    click('new');
    expect(dialog()).toContain('约4次模型调用');
    expect(enter).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    click('replace');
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
it('另一条仍在加载时前台立即显示失败，可直接打开单步确认，取消不扣费',async()=>{
    await startTrip();
    act(()=>{job.update({attempted:[2,3],failed:[2]});job.report('私人回信');});
    expect(host.querySelector('[data-fifth-ribbon=failed]')).toBeTruthy();
    click('retry-fifth');
    expect(dialog()).toContain('电影院、颁奖台与木偶戏');
    click('dismiss');
    expect(retry).not.toHaveBeenCalled();
    click('retry-fifth');click('confirm-retry');
    expect(retry.mock.calls).toEqual([[2]]);
    expect(host.querySelector('[data-fifth-ribbon=loading]')).toBeTruthy();
    expect(stop).not.toHaveBeenCalled();
});
it('返回键暂离，后台多步失败从横幅返回并选择一项，保留其他待补项',async()=>{
    await startTrip();
    act(()=>{expect(handleLocalBack()).toBe(true);});
    click('deer');
    expect(enter).toHaveBeenCalledOnce();
    click('leave-fifth');
    act(()=>{job.update({attempted:[2,3],failed:[2,3]});job.report('');});
    expect(host.querySelector('[data-fifth-ribbon=failed]')).toBeTruthy();
    expect(action('dismiss-fifth')).toBeNull();
    click('retry-fifth');
    expect(host.querySelector('[data-fifth-slot=active]')).toBeTruthy();
    expect(dialog()).toContain('选择要重试的部分');
    click('retry-3');click('confirm-retry');
    expect(retry.mock.calls).toEqual([[3]]);
    expect(job.current()?.failed).toEqual([2]);
    expect(action('retry-fifth')).toBeTruthy();
    expect(enter).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();
});
it('已停止的场次不显示收费重试，后台中断提示可以收起',async()=>{
    await startTrip();
    click('leave-fifth');
    act(()=>{job.update({stopped:true});job.report('');});
    expect(host.querySelector('[data-fifth-ribbon=interrupted]')).toBeTruthy();
    expect(action('retry-fifth')).toBeNull();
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
