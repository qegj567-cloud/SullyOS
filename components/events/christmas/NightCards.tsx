import React, { useEffect, useRef, useState } from 'react';
import { applyChoice, cardAt, chapters, clues, endings, hasClue, leader, meterHints, meterNames, metersFor, ordinary, type ChristmasJourney, type Ending, type Side } from '../../../utils/christmas2026/journey';
import { WinterPrint } from './WinterPrint';
import './NightCards.css';

const symbols = ['M13 2C14 10 6 9 8 15Q5 14 5 11C0 22 20 27 20 14Q20 7 13 2ZM12 20Q8 18 13 13Q17 19 12 20Z',
    'M12 21C10 19 2 14 2 8.5C2 3 8 1 12 6C16 1 22 3 22 8.5C22 14 14 19 12 21Z',
    'M10 4V2H14V4Q19 6 19 13L22 17H2L5 13Q5 6 10 4ZM9 19Q12 25 15 19Z'];
// 透光的拱券、极细金线和三种可辨识的邮戳。每枚都在当前文档内独立绘制。
export function ArchLight() {
    return <svg className="xn-arch" aria-hidden="true" viewBox="0 0 340 182" preserveAspectRatio="none">
        <path d="M0 0H340V182H0Z" fill="#141f40"/>
        <path d="M31 180V85H42C42 44 105 20 170 11C235 20 298 44 298 85H309V180" fill="#374f89" stroke="#ebd59e" strokeWidth="1.1"/>
        <path d="M39 180V91H51C51 49 98 31 170 20C242 31 289 49 289 91H301V180" fill="#899bd3" stroke="#f2dda9"/>
        <path d="M51 180V100H60C60 55 111 37 170 30C229 37 280 55 280 100H289V180" fill="#d7e1f2" stroke="#f1e7cc" strokeWidth="2"/>
        <path d="M53 137L97 89 129 111 196 61 288 130V181H53" fill="#adbde0"/>
        <path d="M50 145L103 115 158 139 222 93 290 135V181H50" fill="#c6d3ed"/>
        <path d="M27 182V80H37C39 40 93 15 170 6C247 15 301 40 303 80H313V182M10 133H23M317 133H330" fill="none" stroke="#bca97b" strokeWidth=".65"/>
        {[0,1].map(i=><g key={i} transform={i?'translate(340) scale(-1 1)':undefined}>
            <path d="M14 170V45Q14 20 52 20H80M18 143V64Q17 28 65 25M24 90Q18 58 40 40Q53 30 64 35Q72 40 65 46Q60 49 57 43Q55 39 61 39M11 67Q2 51 11 41Q15 36 20 40Q24 46 18 48M23 110Q23 99 15 96" fill="none" stroke="#dbbf82" strokeWidth="1"/>
            <path d="M14 110L17 121 14 132 11 121ZM24 29L27 39 24 45 21 39ZM62 14L72 12 82 14 72 16Z" fill="#e3ca91"/>
            <circle cx="14" cy="143" r="2" fill="#edddba"/>
            {[14,27,36,43,51,64,71,76,80,92,97,106].map((x,j)=><circle key={x} cx={x+65} cy={103-Math.sin(j*.28)*49} r={j%3===0?1.6:.8} fill="white"/>)}
        </g>)}
        <path fill="#1c3568" stroke="#ebd59e" d="M170 4L194 20 170 38 146 20Z"/>
        <path fill="#fff1c7" d="M170 6L172 17 178 13 174 19 186 20 174 22 179 27 172 24 170 35 168 24 161 27 166 22 154 20 166 19 162 13 168 17Z"/>
    </svg>;
}
function Stamp({kind, active}:{kind:number;active:boolean}) {
    return <svg className={'xn-stamp'+(active?' is-lit':'')} viewBox="0 0 52 52" aria-hidden="true">
        <circle cx="26" cy="26" r="24" fill="none" stroke="currentColor" strokeWidth=".8" strokeDasharray="1.4 1.6"/>
        <circle cx="26" cy="26" r="21.2" fill="none" stroke="currentColor" strokeWidth=".8"/>
        <path d="M26 6L27 9 30 10 27 11 26 14 25 11 22 10 25 9Z M8 24L10 26 8 28 6 26ZM44 24L46 26 44 28 42 26Z" fill="currentColor"/>
        <path fill="none" stroke="currentColor" strokeWidth="1.4" d={kind===0?'M19 38V25H24V38M28 38V25H33V38M17 38H35M21 22Q17 21 22 15Q26 21 21 22M30 22Q26 21 31 15Q35 21 30 22':kind===1?'M14 25Q24 23 31 26Q34 37 24 37Q15 37 14 25M31 27Q40 25 36 31L30 33M15 38H35M23 23C34 18 17 15 19 21M18 17L21 20':'M15 34C23 28 14 18 26 17C38 18 29 28 37 34ZM23 36Q26 41 29 36M15 20Q10 24 15 28M37 20Q42 24 37 28'}/>
    </svg>;
}

export function NightCardView({path, line, name, onPick, replay}: {
    path: Side[]; line?: string; name: string; onPick: (s: Side, text: string) => void; replay?: Side;
}) {
    const meters = metersFor(path);
    const card = cardAt(path, meters);
    // 牌亮相后，背景任务不能改动玩家正在看的那句话。
    const [voice] = useState(line || card.voice);
    const [offset, move] = useState(0);
    const [flying, fly] = useState<Side>();
    const [hover, setHover] = useState<Side>();
    const drag = useRef<{ x: number; id: number }>();
    const lock = useRef(false);
    const timer = useRef<number>();
    const chapter = Math.min(2, Math.floor(path.length/3));
    const side = flying ?? (Math.abs(offset) > 12 ? (offset > 0 ? 1 : 0) : hover);
    const after = side === undefined ? meters : applyChoice(meters, card.choices[side]);
    const choose = (s: Side) => {
        if (lock.current || (replay !== undefined && s !== replay)) return;
        lock.current = true;
        fly(s);
        timer.current = window.setTimeout(() => onPick(s,voice), window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 215);
    };
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.repeat || e.altKey || e.metaKey || e.ctrlKey || e.defaultPrevented) return;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                choose(e.key === 'ArrowLeft' ? 0 : 1);
            }
        };
        window.addEventListener('keydown',key);
        return () => window.removeEventListener('keydown',key);
    });
    useEffect(() => () => window.clearTimeout(timer.current), []);
    const cancel = () => { drag.current = undefined; move(0); };
    const shift = flying === undefined ? offset : flying === 1 ? 540 : -540;
    return <section className="xn-play" aria-label="雪夜邮路">
        <div className="xn-head"><span>{path.length === 9 ? '隐藏章' : chapters[chapter]}</span><span>{path.length+1} / {path.length === 9 ? 10 : 9}</span></div>
        <div className="xn-meters" aria-live="polite">{meters.map((value,i) =>
            <div key={i}><svg viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d={symbols[i]}/></svg>
                <span>{meterNames[i]} <b>{value}</b></span><em>{after[i] !== value ? (after[i]>value?'+':'')+(after[i]-value) : ''}</em>
                <i><span style={{width:(100*after[i]/9)+'%'}}/></i>
            </div>)}</div>
        <div className="xn-deck">
            <article className="xn-paper" key={card.id} data-card={card.id}
                style={{transform:'translateX('+shift+'px) rotate('+shift/12+'deg)', transition: offset && flying===undefined ? 'none' : undefined, opacity: flying === undefined ? 1 : 0}}
                onPointerDown={e => {
                    if (!e.isPrimary || e.button !== 0 || lock.current) return;
                    drag.current = {x:e.clientX, id:e.pointerId};
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                }}
                onPointerMove={e => {
                    const d = drag.current;
                    if (d && d.id === e.pointerId) move(Math.max(-170, Math.min(170, e.clientX - d.x)));
                }}
                onPointerUp={e => {
                    const d = drag.current;
                    if (!d || d.id !== e.pointerId) return;
                    const dx = e.clientX-d.x;
                    cancel();
                    if (Math.abs(dx) >= Math.min(60, e.currentTarget.clientWidth * 0.18)) choose(dx > 0 ? 1 : 0);
                }}
                onLostPointerCapture={cancel} onPointerCancel={cancel}>
                <div className="xn-print"><ArchLight/><WinterPrint art={card.art}/></div>
                <h2>{card.title}</h2>
                <p>{card.scene}</p>
                <blockquote><strong>{name}</strong>「{voice}」</blockquote>
                {side !== undefined && <div className="xn-choice">{card.choices[side][0]}</div>}
            </article>
        </div>
        <div className="xn-actions">{card.choices.map(([label],i) =>
            <button type="button" data-pick={i} key={i} disabled={replay !== undefined && replay!==i}
                className={side===i?'is-active':''}
                onFocus={()=>setHover(i as Side)} onBlur={()=>setHover(undefined)}
                onPointerEnter={e=>{if(e.pointerType==='mouse')setHover(i as Side)}} onPointerLeave={()=>setHover(undefined)}
                onClick={()=>choose(i as Side)}>{i===0?'← ':''}{label}{i===1?' →':''}</button>
        )}</div>
        <small>{replay !== undefined ? '重温那晚的选择' : path.length===8 ? meterNames[leader(meters,path)]+'主导了这段邮路' : path.length===9 ? '想想那三枚邮戳' : '左右划卡或点选 · 最高的一项决定故事走向'}</small>
    </section>;
}

export function Postmarks({found, close}: {found: Ending[]; close: () => void}) {
    const [peek, setPeek] = useState<Ending>();
    return <div className="xmas-vigil__modal-backdrop">
        <section className="xmas-vigil__confirm-card xn-album" role="dialog" aria-modal="true" aria-label="邮戳册">
            <h2>雪夜邮戳册 <small>{found.length} / 7</small></h2>
            <p>最高的一项决定邮戳，同分看最后一次升高的项。最后选送给小镇或留给两人，会收到不同的结局。</p>
            {clues.map((c,i)=><div key={i}><h3><Stamp kind={i} active={hasClue(found,i)}/>{meterNames[i]} · {hasClue(found,i) ? c : meterHints[i]+'，找到这枚邮戳'}</h3>
                {ordinary.slice(2*i,2*i+2).map((ending,j)=>
                    <button type="button" key={ending} disabled={!found.includes(ending)} onClick={()=>setPeek(ending)}>
                        {found.includes(ending) ? endings[ending][0] : (j?'留给两人':'送给小镇')+' · 未收录'}
                    </button>)}</div>)}
            {found.includes('window') ? <button type="button" onClick={()=>setPeek('window')}>第十二扇窗</button> :
                <p>集齐三枚不同的邮戳，下一趟还有第十张牌。钟声响完，别急着走。</p>}
            {peek && <p aria-live="polite">{endings[peek][1]}</p>}
            <button type="button" className="xmas-vigil__primary-btn" onClick={close}>合上邮戳册</button>
        </section>
    </div>;
}

export function NightEnding({run, onNext, onAgain, onBook}: {
    run: ChristmasJourney; onNext: () => void; onAgain?: () => void; onBook: () => void;
}) {
    const index = ordinary.findIndex(v=>v===run.ending);
    const clue = Math.floor(index/2);
    const [title, story] = endings[run.ending];
    return <section className="xn-end">
        <div className="xn-paper">
            <div className="xn-print"><ArchLight/><WinterPrint art={index<0?'window':(['lamp','cup','bell'] as const)[clue]}/></div>
            <small>{index<0?'真结局':'雪夜来信  ·  '+(index+1).toString().padStart(2,'0')}</small>
            <h2>{title}</h2><p>{story}</p>
            <blockquote>{index < 0 ? '两个人，各自点着一盏灯。' : '邮戳线索 · '+clues[clue]}</blockquote>
        </div>
        <button type="button" data-night="finish" className="xmas-vigil__primary-btn" onClick={onNext}>带着信回到窗边</button>
        <div className="xn-actions">
            <button type="button" onClick={onBook}>邮戳册 {run.found.length} / 7</button>
            {onAgain && <button type="button" data-night="again" onClick={onAgain}>再走一条路 · 离线</button>}
        </div>
    </section>;
}
