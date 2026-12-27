import React, {useRef, useState} from 'react';
import {ArrowArcRight, BookOpenText, CaretLeft, CaretRight, ChatTeardropDots, Check, EnvelopeSimple, DotsThree, DownloadSimple, MapPin, PaperPlaneTilt, Trash, X} from '@phosphor-icons/react';
import {LetterMark} from './JourneyArt';
import type {CharacterProfile} from '../../types';
import {linelessGlyph} from './mapArt';
import {LANDMARKS,REGIONS} from '../../utils/desktopPet/islands';
import {cardKey,type Card} from '../../utils/desktopPet/raising';
import {travelIntro} from '../../utils/desktopPet/travelIntro';
import type {LetterPart} from '../../utils/desktopPet/returnNote';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {TideSheet} from './PetTide';
import PetFigure from './PetFigure';

export type AlbumControls={
    owner:CharacterProfile;
    letters:Card[];
    filter:number|null;
    select:(n:number|null)=>void;
    page:number;
    total:number;
    recorded:boolean;readOnly?:boolean;
    teller:CharacterProfile;
    writing:boolean;notice:string;failedPart:LetterPart|null;
    compose:(part:LetterPart,retry?:boolean)=>void;
    cancel:()=>void;
    direction?:'left'|'right';
    turn:(page:number,direction:'left'|'right')=>void;
    onTell:()=>void;
    onShare?:()=>void;
    onRemove:()=>void;
};
type LeafProps=AlbumControls & {
    card:Card; note:string; names:string; date:string;
    flipped:boolean; flip:()=>void;
    ready:boolean; exporting:boolean; download:()=>void;
    children:React.ReactNode;
};

const destinations=REGIONS.map(region=>({
    ...region,
    stops:LANDMARKS.map((place,i)=>({...place,i})).filter(place=>place.region===region.id),
}));

function DestinationSheet({letters,filter,select,close}:Pick<AlbumControls,'letters'|'filter'|'select'>&{close:()=>void}){
    const list=useRef<HTMLDivElement>(null);
    const counts=new Map<number,number>();
    for(const letter of letters)counts.set(letter.s,(counts.get(letter.s)??0)+1);
    useLocalBackHandler(()=>{close();return true;},90,true);
    React.useEffect(()=>{
        list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:'center'});
    },[]);
    function row(i:number|null){
        const place=i===null?null:LANDMARKS[i];
        const count=i===null?letters.length:counts.get(i);
        return <button key={i} type="button" value={i??''} aria-current={filter===i} onClick={()=>{close();select(i);}}>
            {place?<svg viewBox="-12 -12 24 24" aria-hidden="true" dangerouslySetInnerHTML={{__html:linelessGlyph(place.icon)}}/>:
                <EnvelopeSimple weight="duotone" aria-hidden="true"/>}
            <span>{place?.name??'所有地点'}</span>
            {!!count&&<small>{count} 张</small>}
            {i===filter&&<Check weight="bold" aria-hidden="true"/>}
        </button>;
    }
    return <TideSheet className="ta-destinations" label="按地点找信" close={close}>
        <div className="pet-tide-sheet-head">
            <h2>按地点找信</h2>
            <button type="button" aria-label="关闭地点选择" onClick={close}><X size={19}/></button>
        </div>
        {row(null)}
        <div className="ta-destination-list" ref={list}>
            {destinations.map(region=><section key={region.id}>
                <h3>{region.name}</h3>
                {region.stops.map(place=>row(place.i))}
            </section>)}
        </div>
    </TideSheet>;
}

export function AlbumHeading({owner,letters,filter,select,menu}:Pick<AlbumControls,'letters'|'filter'|'select'>&{
    owner:string;menu?:()=>void;
}){
    const [open,setOpen]=useState(false);
    return <><header className="ta-filter">
        <button type="button" className="ta-lookup" title="按地点找信" aria-label="选地标" value={filter??''}
            aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}>
            <MapPin size={21} weight="duotone" aria-hidden="true"/>
        </button>
        {filter===null?<h3 title={owner+'的旅行册'}><span>{owner}</span>的旅行册</h3>:
            <button className="ta-scope" title="取消地标筛选" aria-label="取消地标筛选" onClick={()=>select(null)}>
                <span>{LANDMARKS[filter].name}</span><X size={15} weight="bold"/>
            </button>}
        {menu?<button aria-label="明信片选项" aria-haspopup="dialog" onClick={menu}><DotsThree size={24} weight="bold"/></button>:<span/>}
    </header>
    {open&&<DestinationSheet letters={letters} filter={filter} select={select} close={()=>setOpen(false)}/>}
    </>;
}

export default function AlbumLeaf({
    card,owner,letters,page,total,turn,direction,note,names,date,flipped,flip,ready,exporting,download,
    onTell,onShare,onRemove,children,filter,select,recorded,readOnly,teller,writing,notice,failedPart,compose,cancel,
}:LeafProps) {
    const [panel,setPanel]=useState<'more'|'story'|null>(null);
    const captionId=React.useId(),noteId=React.useId();
    const start=useRef<{x:number;y:number;pointer:number}|null>(null);
    const skipClick=useRef(false);
    const spot=LANDMARKS[card.s];
    const close=()=>setPanel(null);
    const editable=!readOnly&&!card.arrival;
    const missing=!note&&!card.story?'both':!note?'note':!card.story?'story':null;
    useLocalBackHandler(()=>{close();return true;},90,!!panel);
    function step(n:number) {
        if(total>1)turn((page+n+total)%total,n<0?'left':'right');
    }
    return <article className="pet-postcard ta-folio" data-card={cardKey(card)} data-ready={ready}>
        <AlbumHeading owner={owner.name} letters={letters} filter={filter} select={select} menu={()=>setPanel('more')}/>
        <div className="ta-stack">
            <div className="ta-page" role="button" tabIndex={0} aria-label={flipped?'看正面':'翻面'}
                data-turn={direction} aria-describedby={flipped?captionId+' '+noteId:captionId} aria-keyshortcuts="ArrowLeft ArrowRight Enter Space"
                onPointerDown={e=>{
                    if(!e.isPrimary||e.button!==0)return;
                    skipClick.current=false;
                    start.current={x:e.clientX,y:e.clientY,pointer:e.pointerId};
                    e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerUp={e=>{
                    const down=start.current;
                    if(!down||down.pointer!==e.pointerId)return;
                    start.current=null;
                    const dx=e.clientX-down.x,dy=e.clientY-down.y;
                    const moved=Math.abs(dx)>10||Math.abs(dy)>10;
                    // A touch browser may suppress the first click after a flick.
                    // Handle taps here and consume the optional synthetic click once.
                    skipClick.current=moved||e.pointerType==='touch';
                    if(Math.abs(dx)>38&&Math.abs(dx)>Math.abs(dy)*1.4)step(dx<0?1:-1);
                    else if(!moved&&e.pointerType==='touch')flip();
                }}
                onPointerCancel={()=>{start.current=null;skipClick.current=true}}
                onClick={e=>{if(e.detail===0||!skipClick.current)flip();skipClick.current=false}}
                onKeyDown={e=>{
                    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowLeft'?-1:1)}
                    if(e.key==='Enter'||e.key===' '){e.preventDefault();flip()}
                }}>
                <div className="ta-face" data-back={flipped}>
                    <div className="ta-landscape" hidden={flipped}>{children}</div>
                    {flipped&&<div className="ta-verso" id={noteId}>
                        <div><time>{date}</time><LetterMark/></div>
                        <section className="ta-imprint"><strong>{spot.name}</strong>{travelIntro[spot.id]}</section>
                        {note?<p>{note}</p>:<small>尚未写寄语</small>}
                        <b>{names}</b>
                    </div>}
                </div>
                <div className="ta-caption" id={captionId}>
                    <span>
                        <strong>{flipped?'随信附上 · '+spot.souvenir:spot.name}</strong>
                        {!flipped&&<small>{date}　{card.v?'档案特印':'风景版'}</small>}
                    </span>
                    <i><ArrowArcRight size={18} weight="bold"/>{flipped?'正面':'翻面'}</i>
                </div>
            </div>
        </div>
        {total>1&&<div className="ta-pagination">
            <button type="button" aria-label="上一张" onClick={()=>step(-1)}><CaretLeft weight="bold"/></button>
            <span aria-live="polite">{page+1} <i>/</i> {total}</span>
            <button type="button" aria-label="下一张" onClick={()=>step(1)}><CaretRight weight="bold"/></button>
        </div>}
        {editable&&writing&&<button type="button" className="ta-narrate" onClick={cancel}>正在写信 · 停止</button>}
        {editable&&!writing&&missing&&<button type="button" className="ta-narrate" onClick={()=>compose(missing)}>
            <EnvelopeSimple weight="duotone" size={19}/>{missing==='both'?'补写寄语和见闻':missing==='note'?'补写寄语':'补写见闻'}
        </button>}
        {notice&&<p role={failedPart?'alert':'status'} className="ta-writing-status">{notice}</p>}
        {editable&&!writing&&failedPart&&<button type="button" className="ta-narrate" onClick={()=>compose(failedPart,true)}>重试</button>}
        {card.story&&<button type="button" className="ta-narrate" aria-haspopup="dialog"
            onClick={()=>{setPanel('story');if(!readOnly&&!recorded)onTell()}}>
            {recorded?<><BookOpenText weight="fill" size={19} aria-hidden="true"/>重温见闻</>
                :<><ChatTeardropDots weight="fill" size={19} aria-hidden="true"/>听 TA 讲见闻</>}
        </button>}
        {panel==='more'&&<TideSheet label="明信片选项" close={close}>
            <div className="pet-tide-sheet-head"><h2>明信片选项</h2><button onClick={close} aria-label="关闭选项"><X size={20}/></button></div>
            {editable&&(['note','story'] as const).map(part=><button type="button" className="pet-tide-row" key={part} disabled={writing}
                onClick={()=>{close();compose(part)}}>
                {(part==='note'?note:card.story)?'重写':'补写'}{part==='note'?'寄语':'见闻'}<EnvelopeSimple size={20}/>
            </button>)}
            <button type="button" className="pet-tide-row" disabled={!ready||exporting} onClick={()=>{close();download()}}>
                导出 PNG<DownloadSimple size={20}/>
            </button>
            {!readOnly&&onShare&&<button type="button" className="pet-tide-row" onClick={()=>{close();onShare()}}>
                <b>分享给{owner.name}</b><PaperPlaneTilt size={20}/>
            </button>}
            {!readOnly&&<button type="button" className="pet-tide-row" onClick={()=>{close();onRemove()}}>整理这张<Trash size={20}/></button>}
        </TideSheet>}
        {panel==='story'&&<TideSheet className="ta-story-sheet" label="旅行见闻" close={close}>
            <div className="ta-teller" aria-hidden="true"><PetFigure char={teller} motion="happy" showEffects={false}/></div>
            <section className="ta-story">
                <button type="button" aria-label="关闭见闻" onClick={close}><X size={18}/></button>
                <h2><b>{teller.name}</b><span>{spot.name}</span></h2>
                <p>{card.story}</p>
                {recorded&&<small role="status"><BookOpenText weight="duotone" size={16} aria-hidden="true"/>已记入手记</small>}
            </section>
        </TideSheet>}
    </article>;
}
