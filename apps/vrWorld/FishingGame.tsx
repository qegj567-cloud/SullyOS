import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { FishingCatch, FishingWeather } from '../../utils/vrWorld/fishingMarket';
import { speciesById } from '../../utils/vrWorld/fishingMarket';
import { createSimpleFishingGame, castSimpleFishingGame, simpleFishingShadow, createFishingGame, fishingArcWidth, stepFishingGame, type FishingPhase } from '../../utils/vrWorld/fishingGame';
import { FishArt } from './FishArt';
import { fishingWeatherIcons } from './fishingWeatherIcons';
import { drawLakeMotion, paintLandscape, SHORE } from './fishingLandscape';
import { drawTackle } from './fishingTackle';

const SIMPLE_MODE_KEY='vr_fishing_simple_mode';
export const FishingGame: React.FC<{
    weather: FishingWeather; onCast: () => FishingCatch; onCaught: (caught: FishingCatch) => Promise<void>; onOpenCollection?:()=>void;
    catalog?: React.ReactNode;
}> = ({ weather, onCast, onCaught, onOpenCollection, catalog }) => {
    const WeatherIcon = fishingWeatherIcons[weather.kind];
    const canvas=useRef<HTMLCanvasElement>(null),frame=useRef(createFishingGame()),pending=useRef<FishingCatch|null>(null);
    // A cast resets the game clock. Keep the lake and the sky moving on their own time.
    const scenery = useRef<HTMLCanvasElement | null>(null);
    const pixelRatio = useRef(1);
    const seconds = useRef(0);
    const [reducedMotion]=useState(()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const callback=useRef(onCaught);callback.current=onCaught;
    const notified=useRef(false),savingRef=useRef(false),manualClock=useRef(false);
    const [phase,setPhase]=useState<FishingPhase>('idle');
    const [simple,setSimple]=useState(()=>{try{return localStorage.getItem(SIMPLE_MODE_KEY)==='true';}catch{return false;}});
    const simpleRef=useRef(simple);simpleRef.current=simple;
    const initialMode=useRef(false);if(!initialMode.current){initialMode.current=true;if(simple)frame.current=createSimpleFishingGame();}
    const [saving,setSaving]=useState(false),[error,setError]=useState('');
    const deliver=useCallback(async()=>{
        if(!pending.current||notified.current||savingRef.current)return;
        notified.current=true;savingRef.current=true;setSaving(true);setError('');
        try{await callback.current(pending.current);}
        catch(e){setError(e instanceof Error?e.message:'存档失败，请重试收鱼');}
        finally{savingRef.current=false;setSaving(false);}
    },[]);
    const draw = useCallback(() => {
        const c = canvas.current, ctx = c?.getContext('2d');
        if (!c || !ctx) return;
        const dpr = pixelRatio.current, w = c.width / dpr, h = c.height / dpr;
        if (!scenery.current) {
            const layer = document.createElement('canvas');
            layer.width = c.width; layer.height = c.height;
            const pen = layer.getContext('2d');
            if (!pen) return;
            pen.scale(dpr, dpr);
            paintLandscape(pen, w, h, weather.kind);
            scenery.current = layer;
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(scenery.current, 0, 0);
        ctx.scale(dpr, dpr);
        drawLakeMotion(ctx, w, h, weather.kind, seconds.current);
        ctx.save();
        ctx.translate(0, h * SHORE);
        drawTackle(ctx, w, h * (1 - SHORE), frame.current, seconds.current);
        ctx.restore();
    },[weather.kind]);
    const advance=useCallback((ms:number)=>{
        let remaining=Math.max(0,Math.min(ms,60000));
        if(!reducedMotion)seconds.current+=remaining/1000;
        const previous=frame.current.phase;
        while(remaining>0){const n=Math.min(1000/120,remaining);stepFishingGame(frame.current,n/1000);remaining-=n;}
        if(previous!==frame.current.phase)setPhase(frame.current.phase);
        if(frame.current.phase==='caught')void deliver();draw();
    },[deliver,draw,reducedMotion]);
    React.useLayoutEffect(()=>{
        const c=canvas.current;if(!c)return;
        const resize=()=>{
            const r=c.getBoundingClientRect();
            if (!r.width || !r.height) return;
            // Bound the combined size of the scene cache and the visible canvas on large displays.
            const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(3_000_000 / (r.width * r.height)));
            const w=Math.max(1,Math.round(r.width*dpr)),h=Math.max(1,Math.round(r.height*dpr));
            if(scenery.current && c.width===w && c.height===h)return;
            pixelRatio.current=dpr;scenery.current=null;c.width=w;c.height=h;draw();
        };
        const observer=new ResizeObserver(resize);observer.observe(c);resize();
        return()=>{observer.disconnect();scenery.current=null;};
    },[draw]);
    useEffect(()=>{
        let raf=0,last=0;
        const tick=(now:number)=>{
            if (!manualClock.current && document.visibilityState !== 'hidden') {
                const idle = frame.current.phase === 'idle' && !simpleRef.current;
                // Static in reduced motion. On fast screens save full-rate updates for actual play.
                if (!idle || (!reducedMotion && now-last>=16)) {
                    advance(last?Math.min(50,now-last):0);
                    last=now;
                } else if (reducedMotion) last=now;
            } else last=now;
            raf=requestAnimationFrame(tick);
        };
        raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf);
    },[advance,reducedMotion]);
    useEffect(()=>{
        const release=()=>{frame.current.held=false;};
        const down=(e:KeyboardEvent)=>{
            if((e.target as HTMLElement)?.closest('input,textarea,select,button'))return;
            if(e.code==='Space'){e.preventDefault();if(!simpleRef.current)frame.current.held=true;}
            if(e.key.toLowerCase()==='f'){const promise=document.fullscreenElement?document.exitFullscreen?.():canvas.current?.closest('.fishing-shell')?.requestFullscreen?.();void promise?.catch(()=>{});}
        };
        const up=(e:KeyboardEvent)=>{if(e.code==='Space')release();};
        window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',release);document.addEventListener('visibilitychange',release);
        return()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',release);document.removeEventListener('visibilitychange',release);};
    },[]);
    useEffect(()=>{
        const target=window as Window&{render_game_to_text?:()=>string;advanceTime?:(ms:number)=>void};
        const render=()=>{
            const shadow=simpleFishingShadow(frame.current.elapsed);
            return JSON.stringify({mode:'tide-resonance-fishing',simple,saving,error,coordinates:simple?'shadow on normalized canvas, cast on normalized lake below shore; x right, y down':'angles: radians; zero right; positive clockwise',shore:SHORE,...(simple?{shadow:{...shadow,y:SHORE+shadow.y*(1-SHORE)}}:{}),...frame.current,arcHalfWidth:fishingArcWidth(frame.current),weather:weather.kind,weatherSource:weather.source,catch:phase==='caught'&&!saving&&!error?pending.current?.speciesId:undefined});
        };
        const step=(ms:number)=>{manualClock.current=true;advance(ms);};target.render_game_to_text=render;target.advanceTime=step;
        return()=>{if(target.render_game_to_text===render)delete target.render_game_to_text;if(target.advanceTime===step)delete target.advanceTime;};
    },[advance,weather,simple,saving,error,phase]);
    const cast=(aim?:{x:number;y:number})=>{
        if(savingRef.current||frame.current.phase==='waiting'||frame.current.phase==='hooked'||(error&&pending.current))return;
        setError('');notified.current=false;
        try{pending.current=onCast();}catch(e){pending.current=null;setError(e instanceof Error?e.message:'没能抛竿，请再试一次');return;}
        frame.current=simple?castSimpleFishingGame(frame.current,Math.random(),aim):{...createFishingGame(speciesById(pending.current.speciesId)?.difficulty),phase:'waiting'};
        setPhase(frame.current.phase);canvas.current?.focus();draw();
    };
    const active=phase==='waiting'||phase==='hooked';
    const switchMode=(value:boolean)=>{if(active||savingRef.current||error)return;setSimple(value);simpleRef.current=value;frame.current=value?createSimpleFishingGame():createFishingGame();setPhase('idle');pending.current=null;try{localStorage.setItem(SIMPLE_MODE_KEY,String(value));}catch{}draw();};
    const release=()=>{frame.current.held=false;};
    return <section className="fishing-game" data-simple={simple} onContextMenu={e=>e.preventDefault()} onDragStart={e=>e.preventDefault()}>
        <div className="fishing-game-toolbar">
            <span className="fishing-weather" title={weather.detail}><WeatherIcon aria-hidden size={21} weight="duotone"/>{weather.label}<small>{weather.source==='real'?'真实':weather.source==='artificial'?'人造气候':'模拟'}</small></span>
            <div className="fishing-mode" role="group" aria-label="钓鱼方式">{[[false,'手动'],[true,'简单']].map(([value,label])=><button type="button" key={String(label)} disabled={active||saving||!!error} aria-pressed={simple===value} onClick={()=>switchMode(value as boolean)}>{label}</button>)}</div>
        </div>
        <div className="fishing-water">
            <canvas ref={canvas} tabIndex={0} aria-label={simple?'钓鱼水面，看到鱼影后点附近抛竿':'钓鱼水面，按住空格或水面控制光弧'}
                onPointerDown={e=>{
                    if(e.button!==0)return;
                    e.preventDefault();
                    const rect=e.currentTarget.getBoundingClientRect(),y=(e.clientY-rect.top)/rect.height;
                    if(simple && y<SHORE)return;
                    e.currentTarget.focus({preventScroll:true});e.currentTarget.setPointerCapture(e.pointerId);
                    if(!simple)frame.current.held=true;
                    else cast({x:(e.clientX-rect.left)/rect.width,y:(y-SHORE)/(1-SHORE)});
                }}
                onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}/>
            {phase==='caught'&&!saving&&!error&&pending.current&&<div className="fishing-catch fish-reveal" role="status">
                <FishArt speciesId={pending.current.speciesId} halloweenHat={pending.current.halloweenHat} christmasHat={pending.current.christmasHat} size={168} animated/>
                <strong>{speciesById(pending.current.speciesId)?.name}</strong><span>{pending.current.sizeCm} cm · {'✦'.repeat(pending.current.quality)}</span>
                {onOpenCollection&&<button type="button" onClick={onOpenCollection}>查看收藏 →</button>}
            </div>}
            {phase==='idle'&&simple&&<div className="fishing-simple-hint">看到鱼影，点附近抛竿</div>}
            {phase==='hooked'&&!simple&&<div className="fishing-simple-hint">按住顺时针，松开往回走</div>}
            {phase==='escaped'&&<div className="fishing-water-status" role="status">{simple?'空军了，鱼影溜走了':'鱼影游远了'}</div>}
            {saving&&<div className="fishing-water-status" role="status">收进水箱…</div>}
        </div>
        {error&&<div className="fishing-error" role="alert">{error}{pending.current&&<button type="button" className="fish-action" disabled={saving} onClick={()=>{notified.current=false;void deliver();}}>重试收鱼</button>}</div>}
        <div className="fishing-deck">
            {catalog}
            <div className="fishing-game-controls">
                <button type="button" className="fish-action primary" disabled={saving||active||!!(error&&pending.current)} onClick={()=>cast()}>
                    {!active&&<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="17" cy="4" r="2.2"/><path d="M17 6.2V15a6.5 6.5 0 0 1-13 0v-5l4.5 4M15 9h4"/>
                    </svg>}
                    {saving?'收进水箱…':active?(simple?(phase==='waiting'?'等鱼靠近…':'收线…'):'正在钓鱼'):phase==='idle'?'抛竿':'再钓一次'}
                </button>
                {active&&<button type="button" className="fish-action" onClick={()=>{frame.current.phase='escaped';release();setPhase('escaped');draw();}}>收竿</button>}
            </div>
        </div>
    </section>;
};
