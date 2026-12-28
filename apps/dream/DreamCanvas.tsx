import React, { useEffect, useMemo, useRef } from 'react';
import { CaretDown, X } from '@phosphor-icons/react';
import type { DreamFragment, DreamScript } from '../../types';
import { Afterlight } from './StationPrint';
import { Snips } from './DreamType';
import { planScenes, typeset, type Printing } from './dreamLayout';
import { Glass } from './Glass';
import { DreamScenes } from './DreamScenes';

type Scrap = ReturnType<typeof typeset>[number];

// 只用视线已经扫过的字做残影。正文有单独的无障碍名称，回声不会被读屏重复朗读。
function Afterimage({piece}: {piece: Scrap}) {
    const {text, trace, figure, seed} = piece;
    const fragment = Array.from(trace || text).slice(0,12).join('');
    const letters = Array.from(text);
    const letter = letters[seed % letters.length];
    switch (figure) {
        case 'orbit':
            return <svg className="dp-orbit" viewBox="0 0 340 172" fill="currentColor">
                <ellipse cx="170" cy="86" rx="154" ry="38" fill="none" stroke="currentColor" strokeWidth=".7" opacity=".6"/>
                <path d="M300 59Q300 66 306 66Q300 66 300 74Q300 66 294 66Q300 66 300 59"/>
                <text x="95" y="130" fontSize="10" letterSpacing="4">{fragment}</text>
            </svg>;
        case 'scatter':
        case 'rain':
            return <span className="dp-dust">
                {Array.from(fragment).map((t,i)=><i key={i} style={{
                    left:((seed+i*43)%96)+'%', top:((seed+i*29)%89)+'%',
                    fontSize:(9+(seed+i*3)%9)+'px', rotate:((seed+i*37)%53-26)+'deg',
                }}>{t}</i>)}
            </span>;
        case 'pass':
        case 'spiral':
            return <span className="dp-copies">{[1,2,3,4].map(n=>
                <i key={n} style={{'--n':n} as React.CSSProperties}>{text}</i>)}</span>;
        case 'margin':
        case 'slip':
            return <span className="dp-margin">{fragment}</span>;
        case 'fold':
        case 'double':
            return <><span className="dp-ghost">{text}</span><span className="dp-ghost">{text}</span></>;
        case 'oversize':
        case 'hollow':
            return <span className="dp-ghost">{letter}</span>;
        case 'mirror':
            return <span className="dp-ghost">{text}</span>;
    }
}

const Fragment = React.memo(function Fragment({ piece }: {piece: Scrap}) {
    const {frag, text, seed, figure, align, form} = piece;
    const style = {
        '--angle': piece.tilt + 'deg', '--gap': piece.gap + 'px',
        '--drift': piece.drift + '%', '--stretch': piece.stretch,
    } as React.CSSProperties;
    if (frag.kind === 'silence') return <div className="dp-gap" aria-hidden="true" style={style}/>;
    const letters = <Snips text={text} seed={seed} hero={!!figure || frag.kind==='word'}/>;
    if (figure) {
        return <div style={style} className={'dream-panel dream-' + figure} data-align={align}
            data-entrance={piece.entrance} data-form={form} data-voice={frag.emphasis} aria-label={text} role="group">
            <span className="dp-scene" aria-hidden="true">
                <span className="dream-focus" data-length={Array.from(text).length}>
                    <Afterimage piece={piece}/>
                    {letters}
                </span>
            </span>
        </div>;
    }
    let body: React.ReactNode;
    switch (frag.kind) {
        case 'dialogue':
        case 'list':
        case 'screenplay':
            body = frag.lines?.map((line,i)=><span key={i}><Snips text={line} seed={seed+i}/></span>);
            break;
        case 'repeat':
            body = Array.from({length:Math.max(2,Math.min(frag.count || 3,6))},(_,i)=>
                <span key={i} style={{fontSize:(1.22-i*.1)+'em', opacity:1-i*.145}}>
                    <Snips text={text} seed={seed+i}/>
                </span>);
            break;
        case 'diary':
        case 'message':
            body = <>{frag.date && <small>{frag.date}</small>}{letters}
                {frag.kind==='message' && <small>未送达</small>}</>;
            break;
        case 'stage':
            body = <>〔 {text} 〕</>;
            break;
        case 'image':
            body = <><i style={{backgroundColor:frag.tint}}/>{letters}</>;
            break;
        default:
            body = letters;
    }
    return <div className="dp-scrap" style={style} data-entrance={piece.entrance} data-align={align} data-form={form} data-kind={frag.kind}
        data-voice={frag.emphasis} data-short={text.length<=9 || undefined}>{body}</div>;
});

// 日食和文字同速。日轮从缺口移到金环，再从另一侧露出来，不计时、不拦触摸。
function Eclipse({ seed, progress, opening }: {seed: number; progress: number; opening?: DreamFragment['align']}) {
    const angle = seed % 150 - 75;
    const crossing = (.44 + .14 * ((seed%17)/16));
    const phase = progress - crossing;
    return <div className="dp-eclipse" aria-hidden="true" style={{
        '--transit': angle+'deg', '--shadow': Math.sign(phase)*Math.max(0,Math.abs(phase)-.06)*86+'%',
        '--hand': (progress*180+angle)+'deg',
        '--sun-x': (opening === 'left' || (opening !== 'right' && seed%2) ? 68 : 32)+'%',
    } as React.CSSProperties}>
        <div className="dp-corona">
            <span className="dp-disc"><i/></span>
            <svg viewBox="0 0 180 180" fill="none" stroke="currentColor">
                <circle cx="90" cy="90" r="73" strokeDasharray="1 5" opacity=".76"/>
                <path d="M90 17A73 73 0 0 1 163 90" strokeWidth=".55"/>
                <path d="M26 79Q26 90 17 90Q26 90 26 101Q26 90 35 90Q26 90 26 79Z" fill="currentColor"/>
                <g className="dp-hands" strokeLinecap="round">
                    <path d="M90 13V100M90 90L132 108" strokeWidth="1.3"/>
                    <circle cx="90" cy="90" r="2.6" fill="currentColor"/>
                </g>
            </svg>
        </div>
    </div>;
}

export function DreamCanvas({ script, printing, revealed, onAdvance, onWake, onExit }: {
    script: DreamScript; printing: Printing; revealed: number;
    onAdvance: () => void; onWake: () => void; onExit: () => void;
}) {
    const scroll = useRef<HTMLDivElement>(null);
    const pieces = useMemo(() => typeset(script.fragments, printing), [script, printing]);
    const cues = useMemo(() => planScenes(script.fragments, printing), [script, printing]);
    const done = revealed >= pieces.length;
    useEffect(() => {
        const el = scroll.current;
        if (!el || revealed === 1) return;
        const frame = requestAnimationFrame(() => {
            const top = el.scrollHeight - el.clientHeight;
            if (top <= 0 || top <= el.scrollTop + 1) return;
            el.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        });
        return () => cancelAnimationFrame(frame);
    }, [revealed]);

    const { world, seed, eclipse } = printing;
    const progress = pieces.length > 1 ? (revealed-1)/(pieces.length-1) : .5;
    return <section className="dream-stage" data-tw-static="" data-world={world} data-eclipse={eclipse || undefined}
        data-opening={pieces[0]?.align} data-theme={printing.theme} data-paper={seed%3} style={{
            '--sky-x': 19 + seed%63 + '%',
            '--incline': (seed%43-21) + 'deg',
        } as React.CSSProperties}>
        <div className="dream-backdrop" aria-hidden="true">
            <Afterlight seed={seed}/>
            <DreamScenes cues={cues} seed={seed} revealed={revealed}
                totality={eclipse ? Math.max(0,1-Math.abs(progress-.5)*4) : undefined}/>
            <Glass seed={seed}/>
        </div>
        {eclipse && <Eclipse seed={seed} progress={progress} opening={pieces[0]?.align}/>}
        <header>
            <button aria-label="离开梦境" onClick={onExit}><X size={18}/></button>
            {!done && <button onClick={onWake}>醒来</button>}
        </header>
        <div className="dream-paper" ref={scroll} onClick={onAdvance}>
            <div className="dream-compose" aria-live="polite" aria-relevant="additions">
                {pieces.slice(0,revealed).map((piece,index) =>
                    <Fragment key={index} piece={piece}/>)}
            </div>
        </div>
        <footer>
            <button onClick={onAdvance} aria-label={done ? '醒来' : '下一片'}>
                {done ? '醒来' : <>{revealed === 1 && '轻触，继续'}<CaretDown size={15}/></>}
            </button>
        </footer>
    </section>;
}
