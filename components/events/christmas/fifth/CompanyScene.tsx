import React,{useState,useRef} from 'react';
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

type Dialogue={pair:Pair;chat:Exchange;chosen?:Retort;reply:(r:Retort)=>void;place?:Door};
export function Banter({pair,chat,chosen,reply,place='cafe'}:Dialogue){
    const [current,choose]=useState(chosen);
    const area=useRef<HTMLElement>(null);
    const pick=(key?:Retort)=>{
        choose(key);
        if(key)reply(key);
        window.requestAnimationFrame?.(()=>area.current?.scrollIntoView?.({block:'nearest'}));
    };
    const cue=replyCue(current);
    const line=`${place}.${cue}` as FaceLine;
    return <aside className="fm-dialogue" data-dialogue={place} ref={area}>
        <div className="fm-setting">
            <Vista place={place}/>
            <Portrait line={line} mood={current==='tease'?(pair.demo?'盯':'shy'):current?'happy':'normal'}/>
            {current&&<div className="fm-reply" key={current}>{chat[current]}</div>}
        </div>
        <DialogueLines pair={pair} chat={chat} current={current} pick={pick}/>
    </aside>;
}
