import { useEffect, useMemo, useState } from 'react';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import type { RealtimeConfig } from '../../types';
import { artificialWeather, type FishingWeather } from '../../utils/vrWorld/fishingClimate';
import { resolveFishingWeather, simulatedFishingWeather, type FishingMarketState } from '../../utils/vrWorld/fishingMarket';

/** Keep the fishing game mounted at midnight. A late real-weather response cannot replace an override. */
export function useFishingWeather(market: Pick<FishingMarketState, 'seed' | 'fishingClimate'> | undefined, config?: RealtimeConfig) {
    const day = useLocalDateKey();
    const seed = market?.seed;
    const climate = market?.fishingClimate;
    const override = useMemo(() => artificialWeather(climate), [day, climate?.day, climate?.kind]);
    const [resolved, setResolved] = useState<{ day: string; seed: number; weather: FishingWeather }>();
    useEffect(() => {
        if (seed === undefined) return;
        let alive = true;
        void resolveFishingWeather(config, seed, climate).then(weather => {
            if (alive) setResolved({ day, seed, weather });
        });
        return () => { alive = false; };
    }, [seed, day, climate?.day, climate?.kind, config]);
    const weather = useMemo(() => {
        if (seed === undefined) return;
        if (override) return override;
        if (!resolved) return;
        if (resolved.day === day && resolved.seed === seed && resolved.weather.source !== 'artificial') return resolved.weather;
        return simulatedFishingWeather(seed);
    }, [seed, day, override, resolved]);
    return { weather, day };
}
