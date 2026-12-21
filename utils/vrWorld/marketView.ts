import type { FishingMarketState } from './fishingMarket';

// One decoded snapshot shared only while Kanata is mounted. Keep this module
// independent of the parser so the chip and module readers can reuse it too.
let users = 0;
let cache: { raw: string; state: FishingMarketState } | undefined;

export function retainFishingMarketView() {
    users++;
    return () => { if (--users === 0) cache = undefined; };
}

export function peekMarketView(raw: string): Readonly<FishingMarketState> | undefined {
    return cache?.raw === raw ? cache.state : undefined;
}

export function marketView(raw: string | null, parse: (source: string | null) => FishingMarketState): Readonly<FishingMarketState> {
    if (cache?.raw === raw) return cache.state;
    cache = undefined;
    const state = parse(raw);
    if (users && raw !== null) cache = { raw, state };
    return state;
}
