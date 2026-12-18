import {useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {SongClockContext} from '../../context/MusicContext';
import {createSongScore} from '../../utils/desktopPet/singAlong';
import {petEvent} from '../../utils/desktopPet/actions';

export function usePetConcert(candidates: string[]) {
    const clock = useContext(SongClockContext);
    const track = clock?.track;
    const [choice, setChoice] = useState<{track:number; id:string}>();
    const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const ink = useRef<HTMLSpanElement | null>(null);
    const overflow = useRef(0);
    const observer = useRef<ResizeObserver>();
    const fit = useCallback(() => {
        const node = ink.current, viewport = node?.parentElement;
        const strip = viewport?.parentElement, actor = strip?.closest<HTMLElement>('.pet-at');
        const stage = actor?.parentElement;
        if (!viewport || !strip || !node || !actor || !stage) return;
        overflow.current = Math.max(0, node.scrollWidth + 4 - viewport.clientWidth);
        const half = strip.offsetWidth / 2;
        const center = actor.offsetLeft + actor.offsetWidth / 2;
        const offset = Math.max(half - center, Math.min(0,stage.clientWidth - half - center));
        strip.style.setProperty('--lyric-offset', offset + 'px');
    }, []);
    const lyric = useCallback((node: HTMLSpanElement | null) => {
        observer.current?.disconnect();
        ink.current = node;
        const actor = node?.closest('.pet-at');
        if (!node || !actor?.parentElement) return;
        const resize = observer.current = new ResizeObserver(fit);
        resize.observe(actor);
        resize.observe(actor.parentElement);
        resize.observe(node);
    }, [fit]);
    const logged = useRef<{track: number; ok: boolean}>();
    useEffect(() => {
        const media = window.matchMedia('(prefers-reduced-motion: reduce)');
        const update = () => setReduced(media.matches);
        media.addEventListener('change', update);
        return () => media.removeEventListener('change', update);
    }, []);
    useEffect(() => { setChoice(undefined); }, [track]);
    const started = useCallback((ok:boolean) => {
        if (track === undefined || (logged.current?.track === track && logged.current.ok === ok)) return;
        logged.current = {track,ok};
        petEvent(ok ? '跟唱开始' : '跟唱失败');
    }, [track]);
    const score = useMemo(() => {
        if (!clock) return null;
        return createSongScore(clock.lyric, clock.duration);
    }, [clock?.lyric, clock?.duration]);
    const sample = useMemo(() => {
        if (!clock || !score) return undefined;
        let last: HTMLSpanElement | null = null, index = -1, rtl = false;
        // The puppet owns the only animation loop. Sample the player even
        // after a seek, buffer stall or time spent in the background.
        return () => {
            const frame = score(clock.time());
            const node = ink.current;
            if (node && (node !== last || index !== frame.line || node.textContent !== frame.text)) {
                node.textContent = frame.text;
                node.dataset.lyric = frame.text;
                rtl = node.dir === 'auto' && getComputedStyle(node).direction === 'rtl';
                last = node;
                index = frame.line;
                fit();
            }
            if (node && frame.text) {
                const distance = Math.max(0, Math.min(1, (frame.progress - .12) / .76));
                node.style.transform = 'translateX(' + (-overflow.current * (rtl ? 1-distance : distance)) + 'px)';
                node.style.setProperty('--sung', (frame.progress * 100).toFixed(1) + '%');
            }
            return frame;
        };
    }, [clock, score, fit]);
    const available = Boolean(clock?.playing && !reduced && sample);
    const picked = choice && choice.track === track ? choice.id : undefined;
    const lead = picked === '' ? '' : candidates.find(id => id === picked)
        ?? candidates.find(id => clock?.partners.includes(id)) ?? candidates[0];
    function choose(id:string) {
        if (track === undefined) return;
        setChoice({track,id});
        petEvent(id ? '指定主唱' : '这首休息');
    }
    return {lead: available ? lead : undefined, available, choose, lyric, sample, started};
}
