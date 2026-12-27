import React, { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import type { FishingClimate } from '../../utils/vrWorld/fishingClimate';
import { FISHING_MARKET_STORAGE_KEY, readFishingMarketView, retainFishingMarketView } from '../../utils/vrWorld/fishingMarket';
import { freshHalloween } from '../../utils/vrWorld/kanataHalloween';
import { isKanataHalloween } from '../../utils/vrWorld/halloweenCalendar';
import { CHRISTMAS_EVE, christmasCompleted, christmasPhase, isKanataChristmas, type ChristmasPhase, type KanataChristmasState } from '../../utils/vrWorld/kanataChristmas';
import type { KanataHoliday } from '../../utils/vrWorld/kanataHolidayScenes';
import type { SARDialogueSpeaker } from '../../utils/vrWorld/sarClub';

function readSeason() {
    try {
        const { kanataHalloween, kanataChristmas, fishingClimate, seed } = readFishingMarketView();
        return { halloween: kanataHalloween || freshHalloween(), christmas: kanataChristmas, fishingClimate, seed, error: '' };
    } catch (e) {
        return { halloween: freshHalloween(), christmas: undefined, fishingClimate: undefined, seed: 0, error: (e as Error).message };
    }
}

const SeasonContext = createContext({
    fishingClimate: undefined as FishingClimate | undefined, seed: 0,
    state: freshHalloween(), christmas: undefined as KanataChristmasState | undefined,
    error: '', holiday: null as KanataHoliday | null, dialogueHoliday: null as KanataHoliday | null,
    phase: null as ChristmasPhase | null, completed: [] as readonly SARDialogueSpeaker[],
});

export const useKanataSeason = () => useContext(SeasonContext);
export function useKanataHalloween() {
    const { state, holiday, error } = useKanataSeason();
    return { state, active: holiday === 'halloween', error };
}

// The shared date hook handles midnight. Only Christmas Eve has an extra boundary.
function watchNoon(refresh: () => void) {
    let timer: ReturnType<typeof setTimeout>;
    const sync = () => {
        clearTimeout(timer);
        const now = new Date();
        const noon = new Date(now).setHours(12, 0, 0, 0);
        if (noon > now.getTime()) timer = setTimeout(sync, noon - now.getTime());
        refresh();
    };
    sync();
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
        clearTimeout(timer);
        window.removeEventListener('focus', sync);
        document.removeEventListener('visibilitychange', sync);
    };
}
const noWatch = () => () => {};

/** One local calendar and one market subscription for the room, avatars and dialogue. */
export function KanataSeasonProvider({ children }: { children: React.ReactNode }) {
    const [{ halloween, christmas, fishingClimate, seed, error }, setSeason] = useState(readSeason);
    const day = useLocalDateKey();
    const phase = useSyncExternalStore(day === CHRISTMAS_EVE ? watchNoon : noWatch, christmasPhase, christmasPhase);
    useEffect(() => {
        const release = retainFishingMarketView();
        const sync = () => setSeason(readSeason());
        const storage = (e: StorageEvent) => { if (!e.key || e.key === FISHING_MARKET_STORAGE_KEY) sync(); };
        window.addEventListener('vr-fishing-market-updated', sync);
        window.addEventListener('storage', storage);
        return () => {
            window.removeEventListener('vr-fishing-market-updated', sync);
            window.removeEventListener('storage', storage);
            release();
        };
    }, []);
    const holiday = error ? null : isKanataChristmas(day) ? 'christmas' : isKanataHalloween(day) && !halloween.disabled ? 'halloween' : null;
    const dialogueHoliday = holiday === 'christmas' && !phase ? null : holiday;
    const completed = holiday === 'christmas' && phase ? christmasCompleted(christmas, phase) : halloween.completed;
    return <SeasonContext.Provider value={{ state: halloween, christmas, fishingClimate, seed, error, holiday, dialogueHoliday, phase, completed }}>{children}</SeasonContext.Provider>;
}
