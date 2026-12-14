import {useLayoutEffect, useRef} from 'react';
import {AppID} from '../../types';
import type {PetState} from './state';

// Crossing between ordinary pages must not restart the minute or keep a stale speaker.
export function useLocalChatter(
    state: Pick<PetState,'enabled'|'auto'|'muted'>,
    app: AppID,
    hasSpeaker: boolean,
    say: () => void,
) {
    const enabled = state.enabled && state.auto && hasSpeaker && app !== AppID.DesktopPet && !state.muted.includes(app);
    const latest = useRef(say);
    useLayoutEffect(() => { latest.current = say; }, [say]);
    useLayoutEffect(() => {
        if (!enabled) return;
        let timer: number | undefined;
        const schedule = () => {
            window.clearInterval(timer);
            if (!document.hidden) timer = window.setInterval(function tickLocalChatter() { latest.current(); }, 60_000);
        };
        schedule();
        document.addEventListener('visibilitychange', schedule);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', schedule);
        };
    }, [enabled]);
}
