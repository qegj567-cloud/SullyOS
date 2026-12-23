import React, { createContext, lazy, Suspense, useLayoutEffect, useState } from 'react';

export type TripState = 'idle' | 'loading' | 'ready' | 'failed' | 'interrupted';
type RetryRef = React.MutableRefObject<(() => void) | undefined>;
type Presence = { foreground:boolean; report?:(value:TripState)=>void; leave?:()=>void; retryRef?:RetryRef };
export const FifthPresence = createContext<Presence>({foreground:true});

// 顶栏只负责打开原场次的重试确认，角色、待补内容和请求仍归 FifthSession。
export function useFifthTrip(foreground:boolean,blocked:boolean){
    const [state,report]=useState<TripState>('idle');
    const retryRef=React.useRef<(() => void) | undefined>(undefined);
    const visible=!blocked && (state==='loading'||state==='failed'||(!foreground && state!=='idle'));
    useLayoutEffect(()=>{
        if(blocked){retryRef.current=undefined;report('idle');}
    },[blocked]);
    return {state,report,retryRef,visible,keep:!blocked&&(foreground||state!=='idle')};
}

export function FifthSlot({foreground,report,leave,retryRef,children}:Presence & {children:React.ReactNode}) {
    const value=React.useMemo(()=>({foreground,report,leave,retryRef}),[foreground,report,leave,retryRef]);
    return <div className="absolute inset-0" hidden={!foreground} style={foreground?undefined:{display:'none'}} data-fifth-slot={foreground?'active':'away'}>
        <FifthPresence.Provider value={value}>{children}</FifthPresence.Provider>
    </div>;
}

const Deer=lazy(()=>import('./RunningReindeer').then(m=>({default:m.RunningReindeer})));
export const TRIP_HEIGHT=48;
export function FifthRibbon({state,foreground,leave,resume,dismiss,retryRef}:{
    state:TripState; foreground:boolean; leave:()=>void; resume:()=>void; dismiss:()=>void; retryRef?:RetryRef;
}){
    const failed=state==='failed';
    const dismissible=state==='ready'||state==='interrupted';
    const action:React.CSSProperties={flex:'none',height:40,minWidth:44,padding:'0 11px',borderRadius:20,
        background:'#8e3644',color:'#fff8df',border:'1px solid #fff1d1',fontSize:13,fontWeight:600,
        cursor:'pointer',pointerEvents:'auto',touchAction:'manipulation',boxShadow:'0 2px 6px #481f3238'};
    function askRetry(){
        if(!foreground)resume();
        retryRef?.current?.();
    }
    return <div data-fifth-ribbon={state} style={{position:'absolute',zIndex:56,left:0,right:0,
        top:'calc(var(--chrome-top, 24px) - '+TRIP_HEIGHT+'px)',height:TRIP_HEIGHT,display:'flex',
        justifyContent:'center',alignItems:'center',padding:'0 8px',gap:6,pointerEvents:'none'}}>
        <Suspense fallback={null}>
            <Deer done={state==='ready'} failed={failed} interrupted={state==='interrupted'} onClick={foreground?undefined:resume}/>
        </Suspense>
        {failed&&<button type="button" data-act="retry-fifth" aria-haspopup="dialog"
            aria-label="重试特别时光生成" onClick={askRetry} style={action}>重试</button>}
        {(foreground||dismissible)&&<button type="button" data-act={foreground?'leave-fifth':'dismiss-fifth'}
            aria-label={foreground?'暂离特别时光，回到桌面':'收起特别时光提示'}
            onClick={foreground?leave:dismiss} style={{...action,fontSize:foreground?13:19,
                ...(failed?{background:'#fff3da',color:'#714036'}:{})}}>
            {foreground?'暂离':'×'}
        </button>}
    </div>;
}
