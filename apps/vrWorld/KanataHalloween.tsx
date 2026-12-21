import React, { useEffect, useRef, useState } from 'react';
import { mutateFishingMarket } from '../../utils/vrWorld/fishingMarket';
import { assignHalloweenCostume, giveHalloweenCandy, HALLOWEEN_CANDIES } from '../../utils/vrWorld/kanataHalloween';
import { useKanataHalloween } from './KanataSeason';
import './kanata-halloween.css';
import { trackHalloweenFeature } from '../../utils/octoberAnalytics';

export function HalloweenCandyArt({ id, size = 64 }: { id: string; size?: number }) {
    const candy = HALLOWEEN_CANDIES.find(c => c.id === id);
    return <svg width={size} height={size} viewBox="0 0 80 80" role="img" aria-label={candy?.name || '糖果'}>
        <g transform="rotate(-18 40 40)" stroke="#403842" strokeWidth="2.5" strokeLinejoin="round">
            <path d="m23 30-17-9 4 18-4 18 17-9m34-18 17-9-4 18 4 18-17-9" fill={candy?.color || '#ed9849'}/>
            <rect x="21" y="23" width="38" height="34" rx="13" fill={candy?.color || '#ed9849'}/>
            <path d="M32 28q-6 4-6 11" stroke="white" opacity=".7" fill="none"/>
            <path d="m34 36 4 2m8-2-4 2m-6 8q4 3 8 0" fill="none" strokeLinecap="round"/>
        </g>
    </svg>;
}
export function HalloweenPumpkins() {
    const { active } = useKanataHalloween();
    if (!active) return null;
    return <div className="kanata-pumpkins" aria-hidden="true">{[0, 1, 2].map(i => <svg key={i} viewBox="0 0 80 74">
        <path d="m38 18 2-14 9-2-4 17" fill="#738456"/><ellipse cx="40" cy="43" rx="35" ry="27" fill="#d77e39"/>
        <ellipse cx="40" cy="43" rx="22" ry="27" fill="#f0a052"/><path d="m18 38 13-10 3 13zm28 3 3-13 13 10zM20 49l11 6 9-4 9 4 11-6-7 15H28z" fill="#493642"/>
    </svg>)}</div>;
}
export function HalloweenActions({ actorId, name }: { actorId: string; name: string }) {
    const { state, active, error: readError } = useKanataHalloween();
    const [busy, setBusy] = useState(false), lock = useRef(false), [error, setError] = useState(''), [reward, setReward] = useState<string | null>(null);
    if (!active) return readError ? <p role="alert">{readError}</p> : null;
    const run = async (mode: 'change' | 'remove' | 'candy') => {
        if (lock.current) return; lock.current = true; setBusy(true); setError('');
        try {
            let candyId = '', changed = false;
            await mutateFishingMarket(s => {
                if (mode !== 'candy') { const nextState = assignHalloweenCostume(s, actorId, mode); changed = nextState !== s; return nextState; }
                const result = giveHalloweenCandy(s); candyId = result.candyId; changed = result.state !== s; return result.state;
            });
            if (candyId) setReward(candyId);
            if (changed) trackHalloweenFeature(mode);
        } catch (e) { setError((e as Error).message); }
        finally { lock.current = false; setBusy(false); }
    };
    return <section className="kanata-halloween-actions" aria-label={`${name}的万圣节活动`}>
        <div><button disabled={busy} onClick={() => void run('change')}>更换万圣节装扮</button>
            {state.costumes[actorId] && <button disabled={busy} onClick={() => void run('remove')}>去除万圣节装扮</button>}</div>
        {actorId !== 'user' && <button className="kanata-trick-or-treat" disabled={busy} onClick={() => void run('candy')}>不给糖就捣蛋！！</button>}
        {reward && <div className="kanata-candy-reward" role="status"><HalloweenCandyArt id={reward}/><span>{name}递给你一颗<strong>{HALLOWEEN_CANDIES.find(c => c.id === reward)?.name}</strong><small>已收入收藏册 · 万圣节</small></span><button onClick={() => setReward(null)} aria-label="收好糖果">收好</button></div>}
        {error && <p role="alert">{error}</p>}
    </section>;
}
