import React,{useState,useRef} from 'react';
import {createPortal} from 'react-dom';
import {useLocalBackHandler} from '../../../../hooks/useLocalBackHandler';
import {FifthPresence} from './FifthPresence';
import {chooseFace,type Cast,type Faces,type FaceLine} from '../../../../utils/christmas2026/fifthFaces';
import type {Exchange,Retort} from '../../../../utils/christmas2026/fifthScript';
import {useBlobRefUrl, getBlobForRef, isBlobRef} from '../../../../utils/blobRef';
import {Vista,type Door} from './Town';
import './companyScene.css';

export type Pair=Cast & {faces?:Faces};
export const Company=React.createContext<Pair|undefined>(undefined);
// BlobRef 解析中和文件遗失都会暂时没有 URL。只有确认素材缺失才退回同套其他神情。
function SpriteImage({src,transform,fail}:{src:string;transform?:string;fail:()=>void}){
    const url=useBlobRefUrl(src);
    const onFail=useRef(fail);
    onFail.current=fail;
    React.useEffect(()=>{
        if(url||!isBlobRef(src))return;
        let active=true;
        const check=window.setTimeout(()=>{
            void getBlobForRef(src).catch(()=>null).then(blob=>{if(active&&!blob)onFail.current()});
        },700);
        return ()=>{active=false;window.clearTimeout(check);};
    },[src,url]);
    return <img src={url} alt="" draggable={false} onError={fail} style={{transform}}/>;
}
export function Portrait({line,mood='normal',mini=false}:{line?:FaceLine;mood?:string;mini?:boolean}){
    const pair=React.useContext(Company);
    const [failed,avoid]=useState<string[]>([]);
    if(!pair)return null;
    const chosen=chooseFace(pair,(line&&pair.faces?.[line])||mood,failed);
    const src=chosen?.src||pair.avatar;
    if(!src||failed.includes(src))return null;
    const fit=pair.pose;
    const bound=(n:number|undefined,min:number,max:number,base=0)=>Number.isFinite(n)?Math.min(max,Math.max(min,n!)):base;
    const transform=chosen&&fit&&!mini?
        `translate(${bound(fit.x,-44,44)}%, ${bound(fit.y,-40,55)}%) scale(${bound(fit.scale,.5,2.4,1)})`:undefined;
    return <div className={'fm-actor'+(chosen?'':' fm-avatar')+(mini?' fm-mini':'')} data-mood={chosen?.key||'avatar'} aria-hidden>
        <SpriteImage key={src} src={src} transform={transform}
            fail={()=>avoid(list=>list.includes(src)?list:[...list,src])}/>
    </div>;
}

export function AsideLine({pair,children,line,mood}:{pair:Pair;children:React.ReactNode;line?:FaceLine;mood?:string}){
    if(children==null||typeof children==='string'&&!children.trim())return null;
    return <div className="fm-aside"><Portrait line={line} mood={mood} mini/>
        <div><strong>{pair.name}</strong><p>{children}</p></div>
    </div>;
}

const replyCue=(key?:Retort)=>key==='tease'?'comeback':key==='side'?'playAlong':'whisper';
export function DialogueLines({pair,chat,current,pick,lamp}:{
    pair:Pair;chat:Exchange;current?:Retort;pick:(key?:Retort)=>void;lamp?:boolean;
}){
    const cue=replyCue(current);
    return <>
        <div className="fm-dialogue-line">
            <strong>{pair.name}</strong>
            <p aria-live="polite" key={cue}>{chat[cue]}</p>
        </div>
        <div className="fm-dialogue-answers">
            {current!=='tease'&&<button type="button" data-act={lamp?'idle-ask':'tease'} onClick={()=>pick('tease')}>{chat.tease}</button>}
            {current!=='side'&&<button type="button" data-act={lamp?'idle-side':'side'} onClick={()=>pick('side')}>{chat.side}</button>}
            {current&&<button type="button" data-act="rewind-line" onClick={()=>pick()}>再听一遍</button>}
        </div>
    </>;
}

type Speech={line:FaceLine;text:string;mood?:string};
type Performance={pair:Pair;place:Door;onClose:()=>void};
const stop=(event:React.SyntheticEvent)=>event.stopPropagation();

// The reader stays mounted. The stage is a sibling of the scrolling surface, not a child of the letter or shop.
function Stage({pair,place,onClose,line,mood,onNext,children}:Performance & {
    line:FaceLine;mood?:string;onNext?:()=>void;children:React.ReactNode;
}){
    const scene=useRef<HTMLDivElement>(null);
    const pane=useRef<HTMLDivElement>(null);
    const {foreground}=React.useContext(FifthPresence);
    useLocalBackHandler(()=>{onClose();return true;},50,foreground);
    React.useLayoutEffect(()=>{
        if(!foreground)return;
        const root=scene.current!;
        const frame=root.closest('.fv-frame');
        const reader=frame?.querySelector<HTMLElement>('.fv-scroll');
        const scroll=reader?.scrollTop;
        const before=document.activeElement instanceof HTMLElement?document.activeElement:null;
        const background=Array.from(frame?.querySelectorAll<HTMLElement>(':scope > .fv-nav, :scope > .fv-scroll')??[])
            .filter(node=>!node.contains(root)&&!node.hasAttribute('inert'));
        for(const node of background)node.setAttribute('inert','');
        root.focus({preventScroll:true});
        return ()=>{
            for(const node of background)node.removeAttribute('inert');
            if(before?.isConnected&&before!==document.body)before.focus({preventScroll:true});
            if(reader&&scroll!==undefined)reader.scrollTop=scroll;
        };
    },[foreground]);
    React.useLayoutEffect(()=>{
        if(pane.current)pane.current.scrollTop=0;
        if(foreground&&document.activeElement===document.body)scene.current?.focus({preventScroll:true});
    },[line,foreground]);
    function handleKey(event:React.KeyboardEvent<HTMLDivElement>){
        event.stopPropagation();
        if(event.key==='Escape'){
            event.preventDefault();
            onClose();
        }else if(event.key==='Tab'){
            const buttons=scene.current!.querySelectorAll('button');
            const last=buttons[buttons.length-1], first=buttons[0];
            if(event.shiftKey&&(event.target===first||event.target===scene.current)){
                event.preventDefault(); last?.focus();
            }else if(!event.shiftKey&&event.target===last){
                event.preventDefault(); first?.focus();
            }
        }else if(onNext&&event.target===scene.current&&(event.key==='Enter'||event.key===' ')){
            event.preventDefault();
            if(!event.repeat)onNext();
        }
    }
    return <Company.Provider value={pair}>
        <div ref={scene} className="fm-stage" data-dialogue={place} role="dialog" aria-modal="true"
            aria-label={'和'+pair.name+'说话'} tabIndex={-1} onKeyDown={handleKey}
            onPointerDown={stop} onPointerUp={stop} onTouchStart={stop} onTouchEnd={stop}
            onClick={event=>{
                event.stopPropagation();
                if(onNext&&!(event.target as Element).closest('button'))onNext();
            }}>
            <Vista place={place}/>
            <div className="fm-stage-view">
                <Portrait line={line} mood={mood}/>
            </div>
            <button type="button" className="fm-stage-close" data-act="talk-close" onClick={onClose} aria-label="关闭对话">
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden><path d="M5 5L15 15M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
            </button>
            <div className="fm-stage-pane" ref={pane}>{children}</div>
        </div>
    </Company.Provider>;
}

// The portal target is local to each session, including when several previews share a document.
function useFrame(place:Door,enabled=true){
    const marker=useRef<HTMLSpanElement>(null);
    const [target,setTarget]=useState<{frame:HTMLElement;bar?:HTMLElement}|null>();
    React.useLayoutEffect(()=>{
        const node=marker.current;
        const frame=node?.closest<HTMLElement>('.fv-frame');
        if(!enabled||!frame){setTarget(null);return;}
        const bar=node?.closest('.fifth-store')?.querySelector<HTMLElement>('.fs-top') ??
            frame.querySelector<HTMLElement>('.fv-nav');
        setTarget({frame,bar:bar??undefined});
    },[enabled,place]);
    return {marker,target};
}

export function SpokenScene({pair,place,lines,onClose}:Performance & {lines:readonly Speech[]}){
    const [at,show]=useState(0);
    const {marker,target}=useFrame(place);
    const dialogue=lines.filter(s=>s.text?.trim());
    const current=dialogue[at];
    const last=at+1>=dialogue.length;
    React.useEffect(()=>{if(!current)onClose();},[current,onClose]);
    if(!current)return null;
    const next=()=>last?onClose():show(at+1);
    const panel=<Stage pair={pair} place={place} line={current.line} mood={current.mood} onNext={next} onClose={onClose}>
        <div className="fm-dialogue-line">
            <strong>{pair.name}</strong>
            <p key={at} aria-live="polite">{current.text}</p>
        </div>
        <button type="button" className="fm-stage-next" data-act="talk-next" onClick={next}>
            {last?'轻触继续':'下一句'} <span aria-hidden>▾</span>
        </button>
    </Stage>;
    return <><span hidden ref={marker}/>{target?createPortal(panel,target.frame):target===null&&panel}</>;
}

type Dialogue={pair:Pair;chat:Exchange;chosen?:Retort;reply:(r:Retort)=>void;place?:Door};
export function Banter({pair,chat,chosen,reply,place='cafe'}:Dialogue){
    const [current,choose]=useState(chosen);
    const [open,setOpen]=useState(false);
    const area=useRef<HTMLElement>(null);
    const hasPortrait=!!chooseFace(pair,'normal')?.src;
    const {marker,target}=useFrame(place,hasPortrait);
    const pick=(key?:Retort)=>{
        choose(key);
        if(key)reply(key);
        if(!hasPortrait)window.requestAnimationFrame?.(()=>area.current?.scrollIntoView?.({block:'nearest'}));
    };
    const cue=replyCue(current);
    const line=`${place}.${cue}` as FaceLine;
    const mood=current==='tease'?(pair.demo?'盯':'shy'):current?'happy':'normal';
    const lines=<DialogueLines pair={pair} chat={chat} current={current} pick={pick}/>;
    if(hasPortrait){
        const entry=<button type="button" className="fm-talk-open" data-act="talk-open"
            aria-haspopup="dialog" aria-expanded={open} onClick={event=>{event.stopPropagation();setOpen(true);}}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
                <path d="M12 3C5 3 2 7 2 12C2 14 3 16 5 17L4 22L10 19C17 20 22 17 22 11C22 6 18 3 12 3Z" fill="currentColor"/>
                {[8,12,16].map(x=><circle key={x} cx={x} cy="11.5" r="1.3"/>)}
            </svg>
            和<span>{pair.name}</span>说话
        </button>;
        const stage=open&&<Stage pair={pair} place={place} line={line} mood={mood} onClose={()=>setOpen(false)}>
            {current&&<div className="fm-stage-answer" key={current}>{chat[current]}</div>}
            {lines}
        </Stage>;
        return <>
            <span ref={marker} hidden/>
            {target?.bar?createPortal(entry,target.bar):target!==undefined&&entry}
            {target?createPortal(stage,target.frame):stage}
        </>;
    }
    return <aside className="fm-dialogue" data-dialogue={place} ref={area}>
        <div className="fm-setting">
            <Vista place={place}/>
            <Portrait line={line} mood={mood}/>
            {current&&<div className="fm-reply" key={current}>{chat[current]}</div>}
        </div>
        {lines}
    </aside>;
}
