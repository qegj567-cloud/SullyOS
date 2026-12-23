import { getLocalDateKey } from '../localDate';

// Keep launch notices on the same local dates without importing heavy
// event, fishing market, dialogue or media dependencies during startup.
export const isKanataChristmas = (day = getLocalDateKey()) => day >= '2026-12-20' && day <= '2026-12-25';
export const isChristmasMomentLaunchWindow = (day = getLocalDateKey()) => day >= '2026-12-24' && day <= '2026-12-25';
