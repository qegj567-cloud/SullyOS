import React, { createContext, lazy, Suspense, useLayoutEffect, useState } from 'react';

export type TripState = 'idle' | 'loading' | 'ready' | 'failed';
type Presence = { foreground:boolean; report?:(value:TripState)=>void; leave?:()=>void };
export const FifthPresence = createContext<Presence>({foreground:true});

// The phone shell owns only a visibility flag. The selected character, API and
// in-flight writer stay in their original, identity-keyed FifthSession.
export function useFifthTrip(foreground:boolean,blocked:boolean){
    const [state,report]=useState<TripState>('idle');
    const visible=!blocked && (state==='loading'||(!foreground && state!=='idle'));
    useLayoutEffect(()=>{if(blocked)report('idle');},[blocked]);
    return {state,report,visible,keep:!blocked&&(foreground||state!=='idle')};
}

export function FifthSlot({foreground,report,leave,children}:Presence & {children:React.ReactNode}) {
    const value=React.useMemo(()=>({foreground,report,leave}),[foreground,report,leave]);
    return <div className="absolute inset-0" hidden={!foreground} style={foreground?undefined:{display:'none'}} data-fifth-slot={foreground?'active':'away'}>
        <FifthPresence.Provider value={value}>{children}</FifthPresence.Provider>
    </div>;
}

const Deer=lazy(()=>import('./RunningReindeer').then(m=>({default:m.RunningReindeer})));
export const TRIP_HEIGHT=48;
export function FifthRibbon({state,foreground,leave,resume,dismiss}:{
    state:TripState; foreground:boolean; leave:()=>void; resume:()=>void; dismiss:()=>void;
}){
    const done=state!=='loading';
    return <div data-fifth-ribbon={state} style={{position:'absolute',zIndex:56,left:0,right:0,
        top:'calc(var(--chrome-top, 24px) - '+TRIP_HEIGHT+'px)',height:TRIP_HEIGHT,display:'flex',
        justifyContent:'center',alignItems:'center',padding:'0 8px',gap:6,pointerEvents:'none'}}>
        <Suspense fallback={null}>
            <Deer done={done} failed={state==='failed'} onClick={foreground?undefined:resume}/>
        </Suspense>
        {(foreground||done)&&<button type="button" data-act={foreground?'leave-fifth':'dismiss-fifth'}
            aria-label={foreground?'暂离，回到桌面继续加载':'收起特别时光提示'}
            onClick={foreground?leave:dismiss} style={{flex:'none',height:36,minWidth:38,padding:'0 11px',borderRadius:18,
                background:'#8e3644',color:'#fff8df',border:'1px solid #fff1d1',fontSize:foreground?13:19,
                fontWeight:600,pointerEvents:'auto',boxShadow:'0 2px 6px #481f3238'}}>
            {foreground?'暂离':'×'}
        </button>}
    </div>;
}
