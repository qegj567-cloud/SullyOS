import React, { useEffect, useRef, useState } from 'react';
import type { Drawing } from './marks';
import type { Motif } from '../window/stencils';
import { Duet } from './Duet';
import { WindowPrint } from './windowPrint';
import { Coffee, Sky } from './sky';
import { WindowSound } from './sound';
import { Starlight } from './Starlight';
import { AsideLine, Company, Portrait } from './CompanyScene';
import './finale.css';

export { isDrawing, type Drawing } from './marks';
export { WindowPrint };
export type Phase = 'draw' | 'count' | 'black' | 'return' | 'fireworks';
type Props = {
    name: string; narration: string[]; wake: string; wish: string; banter?: string[];
    question?: string; choices?: string[]; sketches?: Motif[];
    waitingForMidnight?: boolean; onRetryMidnight?: () => void;
    muted: boolean; onMute: () => void;
    drawing: Drawing; onDraw: (d: Drawing) => void;
    phase: Phase; onPhase: (p: Phase) => void;
    onExit: () => void; onFinish: () => void;
};

function useDelay(ms: number | undefined, callback: () => void, step: string | number) {
    const next = useRef(callback);
    next.current = callback;
    useEffect(() => {
        if (ms === undefined) return;
        const id = window.setTimeout(() => next.current(), ms);
        return () => window.clearTimeout(id);
    }, [ms, step]);
}


function Between({ narration, question, choices, resume, paused, knock }: Pick<Props, 'narration' | 'question' | 'choices'> &
    { resume: () => void; paused: boolean; knock: () => void }) {
    // This answer lives only in this component and is discarded when time resumes.
    const [page, read] = useState(0);
    const [answer, choose] = useState<string>();
    const [taps, tap] = useState(0);
    const line = narration[page];
    // readMidnight validates new prompts. Older saves can go straight from the last line to the knocks.
    const hasQuestion = !!question && !!choices?.length;
    const anotherPage = !!line && (hasQuestion || page + 1 < narration.length);
    // Every line waits for an explicit press. Only animate the two knocks after the final press.
    useDelay(!paused && taps ? 510 : undefined, () => {
        if (taps === 1) { knock(); tap(2); }
        else resume();
    }, taps);
    if (!line && answer === undefined && hasQuestion) return <div className="fv5-question" role="group" aria-labelledby="fv5-ask">
        <svg className="fv5-night-star" viewBox="0 0 100 36" aria-hidden>
            <path d="M50 0Q52 16 64 18Q52 20 50 36Q48 20 36 18Q48 16 50 0" fill="#ffdfa0"/>
            <path d="M9 19H31M69 19H91" stroke="#e5b67f" opacity=".5"/>
            <circle cx="6" cy="19" r="1.5" fill="#f1cf9c"/><circle cx="94" cy="19" r="1.5" fill="#f1cf9c"/>
        </svg>
        <p id="fv5-ask">{question}</p>
        <div className="fv5-choices">
            {choices.map((text, i) => <button type="button" key={i} data-act={'answer-' + i}
                style={{animationDelay: (.56+i*.16)+'s'}} onClick={() => choose(text)}>
                <span>{text}</span>
            </button>)}
        </div>
    </div>;
    return <button type="button" className="fv5-page" data-act={anotherPage ? 'narrate' : 'knock'} disabled={!!taps}
        onClick={() => {
            if (anotherPage) read(page + 1);
            else { knock(); tap(1); }
        }}>
        {taps ? <span key={taps} className="fv5-tap">{taps === 1 ? '叩。' : '叩、叩。'}</span> :
            <><span key={page} aria-live="polite">{line || answer}</span>
                <small key={'next-'+page}>轻触继续</small></>}
    </button>;
}

function Countdown({ second, wake, onPhase, sound, paused }: Pick<Props, 'wake'|'onPhase'> &
    { second: boolean; sound: WindowSound; paused: boolean }) {
    const [n, set] = useState(second ? 0 : 10);
    const last = second ? 1 : 5;
    const delay = n ? n === 5 ? 640 : 1000 : Math.max(2500, Math.min(6000, wake.length * 160));
    useDelay(paused ? undefined : delay, () => {
        if (n === last) onPhase(second ? 'fireworks' : 'black');
        else set(n ? n - 1 : 4);
    }, n);
    useEffect(() => { if (n) sound.countdown(n); }, [n, sound]);
    return n ? <Starlight n={n}/> :
        <div className="fv5-wake"><Portrait line="wake" mood="normal"/><span>{wake.split(/([，。！？])/).map((part, i, parts) =>
            i % 2 ? null : <span key={i}>{part}{parts[i + 1]}</span>)}</span></div>;
}

export function Finale({ phase, onPhase, name, narration, question, choices, drawing, onDraw, wake, wish, muted, onMute, onExit, onFinish,
    banter, sketches, waitingForMidnight, onRetryMidnight }: Props) {
    const [paused, pause] = useState(document.hidden);
    const [reduced, reduce] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    const [remain, stay] = useState(false);
    const [sound] = useState(() => new WindowSound());
    const pair=React.useContext(Company);
    useEffect(() => {
        const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
        const motion = () => reduce(!!preference?.matches);
        const visible = () => pause(document.hidden);
        preference?.addEventListener?.('change', motion);
        document.addEventListener('visibilitychange', visible);
        return () => {
            preference?.removeEventListener?.('change', motion);
            document.removeEventListener('visibilitychange', visible);
            sound.close();
        };
    }, [sound]);
    useEffect(() => { if (muted) sound.close(); }, [muted, sound]);
    function unlock() { if (!muted) sound.unlock(); }
    const black = phase === 'black', show = phase === 'fireworks';
    return <section className="fv5-scene" data-phase={phase} onPointerDownCapture={unlock}>
        {!black && <>
            {phase === 'draw' ? <Duet name={name} banter={banter} sketches={sketches} drawing={drawing} onDraw={onDraw}
                waitingForMidnight={waitingForMidnight} onRetryMidnight={onRetryMidnight}
                reduced={reduced} paused={paused} sound={sound} count={() => { unlock(); onPhase('count'); }}/> :
                <><Sky show={show} paused={paused} reduced={reduced} drawing={drawing} boom={() => sound.bloom()} />
                    <Coffee/>{!show && <WindowPrint drawing={drawing} countdown/>}</>}
            {(phase === 'count' || phase === 'return') && <Countdown second={phase === 'return'} wake={wake}
                onPhase={onPhase} paused={paused} sound={sound}/>}
            {show && <div className={'fv5-foot fv5-last' + (remain ? ' fv5-stay' : '')}>
                {!remain && (pair?<AsideLine pair={pair} line="wish" mood="happy">{wish}</AsideLine>:<p>{wish}</p>)}
                <div className="fv5-actions">
                    {!remain && <button type="button" data-act="stay" onClick={() => stay(true)}>再看一会儿</button>}
                    <button type="button" data-act="finish" className={remain ? '' : 'fv5-main'} onClick={onFinish}>收好今晚</button>
                </div>
            </div>}
            <header className="fv5-head">
                <button type="button" data-act="exit" aria-label={phase === 'draw' ? '回到咖啡馆' : '回到首页'} onClick={onExit}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 8 12l7 7"/></svg>
                </button>
                {(phase === 'draw' || show) && <span>{show ? '00:00' : '23:59'}</span>}
                <button type="button" data-act="mute" aria-label={muted ? '打开声音' : '静音'}
                    onClick={() => { if (muted) sound.unlock(); onMute(); }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M3 9h4l5-4v14l-5-4H3Z"/><path d={muted ? 'm16 10 5 5m0-5-5 5' : 'M16 9q2 3 0 6m3-9q5 6 0 12'}/>
                    </svg>
                </button>
            </header>
        </>}
        {black && <Between narration={narration} question={question} choices={choices} paused={paused} resume={() => onPhase('return')}
            knock={() => { unlock(); sound.knock(); }}/>}
    </section>;
}
