import { getLocalDateKey } from '../localDate';

// Keep the launch notice on the same local dates as SAR without importing its
// fishing market, dialogue or media dependencies during startup.
export const isKanataChristmas = (day = getLocalDateKey()) => day >= '2026-12-20' && day <= '2026-12-25';
