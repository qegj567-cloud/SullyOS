import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SARModuleCard } from '../../apps/vrWorld/SARGacha';
import { SARCapsule } from '../../apps/vrWorld/SARCapsule';
import { getSARModules, type SARModulePool } from '../../utils/vrWorld/sarGacha';
import './sar-capsules.css';

const styles = [
    { finish: 'dusk', letter: 'A', title: '暮色描金', color: '#d3b88b' },
    { finish: 'aqua', letter: 'B', title: '冰蓝透壳', color: '#53efff' },
    { finish: 'pearl', letter: 'C', title: '柔紫珠光', color: '#dfbeff' },
] as const;
type Phase = 'capsule' | 'opening' | 'revealed';

function Samples() {
    const [pool, setPool] = useState<SARModulePool>('variant');
    const [selected, select] = useState(0);
    const [phases, update] = useState<Phase[]>(['capsule','capsule','capsule']);
    const set = (index: number, state: Phase) => update(prev => prev.map((s, i) => i === index ? state : s));
    const timers = React.useRef<number[]>([]);
    useEffect(() => () => timers.current.forEach(clearTimeout), []);
    const open = (i: number) => {
        set(i,'opening');
        clearTimeout(timers.current[i]);
        timers.current[i] = window.setTimeout(() => set(i,'revealed'), matchMedia('(prefers-reduced-motion: reduce)').matches ? 80 : 920);
    };
    useEffect(() => {
        const api = window as unknown as { render_game_to_text?: () => string; advanceTime?: () => void };
        api.render_game_to_text = () => JSON.stringify({ pool, selected, phases });
        api.advanceTime = () => {
            timers.current.forEach(clearTimeout);
            update(prev => prev.map(s => s === 'opening' ? 'revealed' : s));
        };
        return () => { delete api.render_game_to_text; delete api.advanceTime; };
    }, [selected, pool, phases]);

    return <main className={`sarg-root sarg-root--${pool} samples`}>
        <div className="sarg-sky" aria-hidden/>
        <header><small>彼 方　/　S A R</small><h1>扭蛋试样</h1></header>
        <div className="sarg-pool-switch">
            {(['variant', 'story'] as const).map(p => <button type="button" key={p} className={pool===p?'is-active':''}
                aria-pressed={pool===p} onClick={()=>setPool(p)}><span>{p==='variant'?'异界异格':'异界坐标'}</span></button>)}
        </div>
        <section className="samples-row">
            {styles.map(({finish,letter,title,color}, i) => {
                const phase = phases[i];
                return <article key={letter} className={selected===i?'current':''} style={{'--sar-card-accent':color} as React.CSSProperties}>
                    <div className={`sarg-machine sarg-machine--${phase}`}>
                        {phase==='revealed' ? <button type="button" className="sarg-reveal__card" aria-label={`再看${title}`} onClick={()=>set(i,'capsule')}>
                            <SARModuleCard module={getSARModules(pool)[(pool === 'variant' ? [24,8,21] : [7,8,18])[i]]}/>
                        </button> : <>
                            <div className="sarg-orbit" aria-hidden><i/><i/><i/><i/></div>
                            <button type="button" className="sarg-capsule" aria-label={`试开${title}`} disabled={phase==='opening'}
                                onClick={()=>open(i)}><SARCapsule pool={pool} finish={finish}/></button>
                        </>}
                    </div>
                    <h2><b>{letter}</b>{title}</h2>
                </article>;
            })}
        </section>
        <nav>{styles.map(({finish,title,letter},i) => <button key={letter} type="button" onClick={()=>select(i)} aria-pressed={selected===i}>
            <SARCapsule pool={pool} finish={finish}/><span>{letter} · {title}</span>
        </button>)}</nav>
        <footer>点扭蛋试开，点卡片复原。<span>不消耗次数或鳞币。</span></footer>
    </main>;
}

createRoot(document.getElementById('root')!).render(<Samples/>);
