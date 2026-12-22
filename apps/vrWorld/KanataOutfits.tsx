import React, { useEffect, useRef, useState } from 'react';
import TokenImg from '../../components/os/TokenImg';
import { trackChristmasFeature } from '../../utils/sarAnalytics';
import { mutateFishingMarket } from '../../utils/vrWorld/fishingMarket';
import { assignChristmasCostume, CHRISTMAS_COSTUMES, type ChristmasCostume } from '../../utils/vrWorld/kanataChristmas';
import { assignHalloweenCostume, HALLOWEEN_COSTUMES } from '../../utils/vrWorld/kanataHalloween';
import { useKanataSeason } from './KanataSeason';
import './kanata-halloween.css';
import './kanata-christmas.css';

// The four SVG parts retain the original 472px frame and can be combined without
// duplicating either the artwork or the base character in a save.
export function ChristmasOutfit({ costume }: { costume: ChristmasCostume }) {
    return <span className="kanata-christmas-costume" data-costume={costume.id} role="img" aria-label={costume.name}>
        {costume.parts.map(part => <img key={part} src={`${import.meta.env.BASE_URL}kanata-christmas/${part}.svg`} alt="" draggable={false}/>)}
    </span>;
}

type ChibiProps = { actorId: string; img: string; name: string; className?: string; style?: React.CSSProperties };
export function HolidayChibi({ actorId, img, name, className, style }: ChibiProps) {
    const { state, holiday, christmas } = useKanataSeason();
    const [error, setError] = useState(false);
    const costumes = holiday === 'christmas' ? christmas?.costumes : state.costumes;
    const assigned = !!costumes && Object.prototype.hasOwnProperty.call(costumes, actorId);
    useEffect(() => {
        setError(false);
        if (!holiday || assigned) return;
        let mounted = true;
        const assign = holiday === 'christmas' ? assignChristmasCostume : assignHalloweenCostume;
        void mutateFishingMarket(s => assign(s, actorId, 'initial')).catch(error => { console.warn('[彼方节日] 装扮分配失败', error); if (mounted) setError(true); });
        return () => { mounted = false; };
    }, [holiday, assigned, actorId]);
    const id = costumes?.[actorId];
    const costume = holiday === 'christmas' ? CHRISTMAS_COSTUMES.find(c => c.id === id)
        : holiday === 'halloween' ? HALLOWEEN_COSTUMES.find(c => c.id === id) : undefined;
    if (!costume && !error) return <TokenImg value={img} alt={name} draggable={false} className={className} style={style}/>;
    return <span className={`kanata-holiday-chibi kanata-${holiday}-chibi ${className || ''}`} style={style}>
        <TokenImg value={img} alt={name} draggable={false} style={{ clipPath: costume && 'clip' in costume ? costume.clip : undefined }}/>
        {costume && ('parts' in costume ? <ChristmasOutfit costume={costume}/>
            : <img className="kanata-halloween-costume" src={`${import.meta.env.BASE_URL}kanata-halloween/${costume.file}`} alt={costume.name} draggable={false}/>)}
        {error && <span role="alert" className="kanata-halloween-save-error">装扮未保存</span>}
    </span>;
}

type ActionsProps = { actorId: string; name: string; children?: React.ReactNode; compact?: boolean; disabled?: boolean };
export function ChristmasActions({ actorId, name, children, compact, disabled }: ActionsProps) {
    const { christmas, holiday } = useKanataSeason();
    const lock = useRef(false);
    const [busy, setBusy] = useState(false), [error, setError] = useState(false);
    if (holiday !== 'christmas') return null;
    const costume = CHRISTMAS_COSTUMES.find(c => c.id === christmas?.costumes?.[actorId]);
    const change = async (mode: 'change' | 'remove') => {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        setError(false);
        try {
            let changed = false;
            await mutateFishingMarket(state => {
                const next = assignChristmasCostume(state, actorId, mode);
                changed = next !== state;
                return next;
            });
            if (changed) trackChristmasFeature(mode);
        } catch (error) {
            console.warn('[彼方节日] 装扮保存失败', error);
            setError(true);
            trackChristmasFeature('outfit-failed');
        } finally { lock.current = false; setBusy(false); }
    };
    return <section aria-label={name + '的圣诞装扮'} className={compact ? 'kanata-xmas-inline' : 'kanata-xmas-actions'}>
        {!compact && <div className="kanata-xmas-preview">{children}<strong aria-live="polite">{costume?.name || '日常装扮'}</strong></div>}
        <button type="button" aria-label="更换圣诞装扮" disabled={disabled || busy} onClick={() => void change('change')}>
            {compact ? <>{children}换装</> : '更换圣诞装扮'}
        </button>
        {costume && <button type="button" aria-label="去除圣诞装扮" disabled={disabled || busy} onClick={() => void change('remove')}>{compact ? '脱下' : '去除圣诞装扮'}</button>}
        {error && <small role="alert">装扮未保存，请重试</small>}
    </section>;
}
