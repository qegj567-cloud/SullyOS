import React,{useLayoutEffect,useRef,useState} from 'react';
import {canVisit,nextStop,type Night} from '../../../../utils/christmas2026/fifthBook';
import type {Exchange,Retort} from '../../../../utils/christmas2026/fifthScript';
import {AsideLine,DialogueLines,Portrait,type Pair} from './CompanyScene';
import type {Place} from './catalog';
import {House,Vista,Charm,type Door} from './Town';
import {placeNames,places} from './catalog';
import './market.css';

export function Pause({pair,chat,onBack}:{pair:Pair;chat?:Exchange;onBack:()=>void}){
    const [current,choose]=useState<Retort>();
    return <div className="fm-idle"><Vista place="portrait"/>
        <svg className="fm-lamp" aria-hidden viewBox="0 0 260 340">
            <defs>
                <radialGradient id="lamp-light"><stop stopColor="#fff7bb"/><stop offset=".2" stopColor="#ffca6e" stopOpacity=".67"/><stop offset="1" stopColor="#ffc877" stopOpacity="0"/></radialGradient>
                <linearGradient id="lamp-glass" x2="0" y2="1"><stop stopColor="#ffa945"/><stop offset=".7" stopColor="#fff9c2"/><stop offset="1" stopColor="#ffbc5a"/></linearGradient>
            </defs>
            <g stroke="#0d1c32" fill="none" strokeLinecap="round">
                <path d="M10 340V49Q10 39 20 39H125Q137 39 134 51" strokeWidth="9"/>
                <path d="M11 121Q16 49 100 41M51 58C39 44 23 61 35 70" strokeWidth="5"/>
                <path d="M10 340V122" strokeWidth="18"/>
                <path d="M6 105V47Q6 35 20 35H119" stroke="#dae4ed" strokeWidth="5"/>
            </g>
            <g className="fm-flame">
                <circle cx="133" cy="113" r="122" fill="url(#lamp-light)"/>
                <g stroke="#302c33" strokeWidth="4" strokeLinejoin="round" fill="#122033">
                    <path d="M134 51V66M92 94L134 61L177 94Z"/>
                    <path d="M97 93H171L161 152H108Z" fill="url(#lamp-glass)"/>
                    <path d="M118 93L124 152M151 93L145 152M134 154V166" fill="none"/>
                    <path d="M96 94L134 62Q152 73 165 85L153 82L136 75L109 94Z" stroke="none" fill="#edf3fc"/>
                </g>
            </g>
            <g fill="#ffeac3">{Array.from({length:20},(_,i)=>
                <circle key={i} className="fm-flake" cx={30+i*79%218} cy={62+i*47%145} r={1+i%3/2} style={{animationDelay:-i*.43+'s'}}/>)}</g>
        </svg>
        <div className="fm-light">✦　路灯下　✦</div>
        <div className="fm-at-lamp">
            <Portrait line={current==='side'?'lamp.playAlong':current?'lamp.comeback':'lamp.whisper'} mood={!chat||!current?'normal':current==='side'?'happy':'shy'}/>
        </div>
        {chat&&<div className="fm-quiet">
            <DialogueLines pair={pair} chat={chat} current={current} pick={choose} lamp/>
        </div>}
        <button type="button" className="fm-walk" data-act="idle-next" onClick={onBack}>继续逛夜市</button>
    </div>;
}

const doors:Door[]=[...places,'cafe'];
const labels:Record<Place,string>={shop:'礼盒',portrait:'白兔',cinema:'胶卷',awards:'金星',theatre:'蝴蝶结'};
type Lights={place:Place;fresh:boolean;all:boolean};
export type SouvenirLight=Lights;
export function LightNotice({glow}:{glow:Lights}){
    return <small className="fm-announce" role="status">{glow.all?'五盏灯都亮了！':glow.fresh?labels[glow.place]+'灯亮了':labels[glow.place]+'灯还在'}</small>;
}

export function Garland({visited,glow}:{visited:Place[];glow?:Lights}){
    return <div className="fm-wire" aria-label={'夜市灯串，已点亮'+visited.length+'盏'}>
        <svg viewBox="0 0 400 48" aria-hidden preserveAspectRatio="none">
            <path d="M-3 0Q200 44 403 0" fill="none" stroke="#f3cf9e" strokeWidth="2"/>
            {Array.from({length:16},(_,i)=><circle key={i} cx={12.5+i*25} cy={2+21*Math.sin(Math.PI*(i+.5)/16)} r="2.3" fill={visited.length===5?'#fff5a5':'#ffd8cc'}/>)}
        </svg>
        {places.map((p,i)=><span key={p} role="img" data-bulb={p} data-on={visited.includes(p)} aria-label={labels[p]+'灯'+(visited.includes(p)?'已亮':'未亮')}
            className={glow?.place===p&&glow.fresh?'fm-lit-up':''} style={{top:[4,14,18,14,4][i]}}>
            <Charm place={p}/>
        </span>)}
    </div>;
}

export function Market({pair,t,last,glow,visit,rest,ticket}:{pair:Pair;t:Night;last?:Place;glow?:Lights;visit:(p:Door)=>void;rest:()=>void;ticket:()=>void}){
    const frame=useRef<HTMLElement>(null);
    const flying=useRef<HTMLDivElement>(null);
    useLayoutEffect(()=>{
        const el=frame.current;
        if(!el||!glow)return;
        const source=el.querySelector('[data-act="visit-'+glow.place+'"] .fv-house')?.getBoundingClientRect();
        const dest=el.querySelector('[data-bulb="'+glow.place+'"]')?.getBoundingClientRect();
        if(!source||!dest||!flying.current)return;
        const fly=flying.current,root=el.getBoundingClientRect();
        fly.style.left=(dest.left+dest.width/2-root.left)+'px';
        fly.style.top=(dest.top+dest.height/2-root.top)+'px';
        fly.style.setProperty('--from-x',(source.left+source.width/2-dest.left-dest.width/2)+'px');
        fly.style.setProperty('--from-y',(source.top+source.height*.38-dest.top-dest.height/2)+'px');
    },[glow]);
    const quote=(last?t.chats?.[last]?.outside:t.greeting)?.trim();
    const next=nextStop(t.visited);
    return <section ref={frame} className="fm-market" data-complete={next==='cafe'} data-festival={glow?.all||false}>
        <div className="fm-city"><Vista place="cafe"/></div>
        <header><h2>怪奇圣诞夜市</h2></header>
        <Garland visited={t.visited} glow={glow}/>
        {quote&&<div className="fm-remark"><AsideLine pair={pair} line={last?`${last}.outside`:'greeting'} mood={last?'happy':'normal'}>{quote}</AsideLine></div>}
        <div className="fm-alley">
            <svg className="fm-trail" aria-hidden viewBox="0 0 100 600" preserveAspectRatio="none">
                <path d="M38 608C91 520 11 464 47 411S80 309 42 246S38 128 48 114Q72 69 50-4" strokeLinecap="round" fill="none" stroke="#f4dfd7" strokeWidth="33"/>
                {Array.from({length:31},(_,i)=>{
                    const y=i*19+12,x=48+12*Math.sin(.019*y)+ (i%2?5:-5);
                    return <ellipse key={i} cx={x} cy={y} rx="2.4" ry="5.2" transform={`rotate(${(i%2?12:-12)+Math.sin(i)*26} ${x} ${y})`} fill="#c39085" opacity=".51"/>;
                })}
            </svg>
            {doors.map(p=>{
                const coffee=p==='cafe',seen=!coffee&&t.visited.includes(p);
                return <button key={p} type="button" data-act={coffee?'cafe':'visit-'+p} onClick={()=>visit(p)}
                    disabled={!canVisit(t.visited,p)} aria-current={next===p?'step':undefined}
                    className={glow?.place===p?'fm-depart':''} data-visited={seen} data-coffee={coffee}>
                    <House place={p}/>
                    <b>{coffee?'街角咖啡馆':placeNames[p]}</b>
                    {next===p&&<span className="fm-next">{t.visited.length?'下一站':'第一站'}</span>}
                    {seen&&<span className="fm-pin" aria-label="纪念品已收藏"><Charm place={p}/></span>}
                </button>;
            })}
        </div>
        <div className="fm-bench"><button type="button" data-act="take-seat" onClick={rest}>在路灯下站一会儿</button>
            <button data-act="ticket" onClick={ticket}>再读一遍票背的字</button></div>
        {glow&&<div ref={flying} className="fm-flying" aria-hidden><Charm place={glow.place}/></div>}
    </section>;
}
