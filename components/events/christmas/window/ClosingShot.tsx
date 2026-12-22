import React,{useLayoutEffect,useMemo,useRef,useState} from 'react';
import {startSize} from './ink';
import {paintPane,frostBase} from './studio';
import {windowLightSvg} from './WindowLight';
import {framing,printForFilm,project,timings} from './reelPlan';
import type {Trip} from './trip';
import './closingShot.css';

function subtitles(text:string){
    const cuts=Array.from(text.matchAll(/[。？！…]/gu),m=>m.index!+1)
        .filter(i=>i>=5&&text.length-i>=5)
        .sort((a,b)=>Math.abs(a-text.length/2)-Math.abs(b-text.length/2));
    if(!cuts.length)return text;
    return <>{text.slice(0,cuts[0])}<br/>{text.slice(cuts[0])}</>;
}
const ramp=(n:number)=>Math.max(0,Math.min(1,n));
type Props={t:Trip;name:string;lines:string[];paused:boolean;muted:boolean;mute:()=>void;next:()=>void};
export function ClosingShot({t,name,lines,paused,muted,mute,next}:Props){
    const reel=useMemo(()=>project(printForFilm(t)),[t]);
    const plan=useMemo(()=>timings(lines),[lines]);
    const frame=useRef<HTMLDivElement>(null),glass=useRef<HTMLCanvasElement>(null);
    const scene=useRef<HTMLDivElement>(null);
    const word=useRef<HTMLDivElement>(null),plate=useRef<HTMLDivElement>(null);
    const cursor=useRef(0),done=useRef(false),callback=useRef(next);
    callback.current=next;
    const [index,cut]=useState(-1),[held,hold]=useState(false);
    const [reduced]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const stop=paused||held;
    const finish=()=>{if(!done.current){done.current=true;callback.current()}};
    useLayoutEffect(()=>{
        const fit=()=>{
            const {width,height}=frame.current!.getBoundingClientRect();
            const {size,top,left}=framing(reel,width,height);
            Object.assign(plate.current!.style,{width:size+'px',height:size+'px',top:top+'px',left:left+'px'});
        };
        fit();
        const observer=new ResizeObserver(fit);
        observer.observe(frame.current!);
        return ()=>observer.disconnect();
    },[reel]);
    useLayoutEffect(()=>{
        const veil=frostBase(false);
        let id=0,prev=performance.now(),lastPaint=-Infinity,lastIndex=-2;
        const draw=(stamp:number)=>{
            if(done.current)return;
            if(!stop&&!document.hidden)cursor.current+=Math.max(0,stamp-prev);
            prev=stamp;
            const ms=cursor.current;
            const progress=reduced||reel.still?1:ramp((ms-600)/6700);
            if(lastPaint!==1&&(progress>=1||progress-lastPaint>=.004)){
                paintPane(glass.current!,veil,reel.sheet,progress>=1?Infinity:reel.duration*progress);
                lastPaint=progress;
            }
            const phase=ms>=plan.black?'black':ms>=plan.fade?'fade':'picture';
            const i=plan.cues.findIndex(c=>ms>=c.start&&ms<c.end);
            const cue=plan.cues[i];
            if(i!==lastIndex){lastIndex=i;cut(i)}
            const opacity=cue?(reduced?1:Math.min(ramp((ms-cue.start)/540),ramp((cue.end-ms)/510))):0;
            word.current!.style.opacity=String(opacity);
            scene.current!.style.opacity=String(reduced?Number(ms<plan.black):Math.min(ramp(ms/940),ramp((plan.black-ms)/(plan.black-plan.fade))));
            if(frame.current!.dataset.phase!==phase)frame.current!.dataset.phase=phase;
            if(ms>=plan.end){finish();return}
            if(!stop)id=requestAnimationFrame(draw);
        };
        draw(prev);
        return ()=>cancelAnimationFrame(id);
    },[plan,reel,stop,reduced]);
    return <div className="pv-screen" ref={frame} data-held={stop} onKeyDown={e=>{
        if(e.key==='Escape'){e.stopPropagation();e.preventDefault();hold(!held)}
    }}>
        <div className="pv-picture" ref={scene}>
            <img className="pv-back" alt="" draggable={false} src={windowLightSvg()} aria-hidden/>
            <div className="pv-plate" ref={plate}>
                <img width={startSize} height={startSize} alt="" draggable={false} src={windowLightSvg()} aria-hidden/>
                <div aria-hidden className="wn-flurry">{Array.from({length:36},(_,i)=>
                    <i key={i} style={{left:(i*41%97+2)+'%',top:(i*i*23%89+1)+'%',animationDelay:'-'+(i*.71)+'s',animationDuration:(6+i%5)+'s'}}/>)}</div>
                <canvas ref={glass} width={startSize} height={startSize} role="img" aria-label="今晚留在雾窗上的画"/>
            </div>
            <div className="pv-night" aria-hidden/>
            <div className="pv-snow" aria-hidden>{Array.from({length:27},(_,i)=><i key={i} style={{left:i*59%100+'%',animationDelay:'-'+i*1.71+'s',animationDuration:10+i%7+'s'}}/>)}</div>
            <div className="pv-voice" ref={word} data-cue={index}>
                <bdi>{name}</bdi>
                <p aria-live="polite" aria-atomic="true">{subtitles(lines[index]||'')}</p>
            </div>
        </div>
        <button className="pv-hold" type="button" data-act="hold" aria-label={held?'继续播放':'暂停播放'} aria-pressed={held} onClick={()=>hold(v=>!v)}/>
        {held&&<div className="pv-bar">
            <button type="button" onClick={mute}>{muted?'开启声音':'静音'}</button>
            <button type="button" data-act="play-film" onClick={()=>hold(false)}>继续播放</button>
            <button type="button" data-act="to-credits" onClick={finish}>跳到字幕</button>
        </div>}
    </div>;
}
