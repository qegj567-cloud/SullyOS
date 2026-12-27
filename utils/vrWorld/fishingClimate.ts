import { getLocalDateKey, parseLocalDateKey } from '../localDate';
import type { FishingMarketState } from './fishingMarket';

export const WEATHER_LABELS = {
    clear: '晴朗', cloudy: '多云', rain: '有雨', storm: '雷暴', fog: '起雾', snow: '降雪',
} as const;
export type FishingWeatherKind = keyof typeof WEATHER_LABELS;
export interface FishingWeather {
    kind: FishingWeatherKind;
    label: string;
    detail: string;
    source: 'real' | 'simulated' | 'artificial';
}

export const WEEKLY_CLIMATE_LIMIT = 2;
// The last change doubles as the unlock receipt. The introductory snow is free.
export interface FishingClimate {
    day: string;
    kind: FishingWeatherKind;
    used: number;
}

export function validateFishingClimate(value: FishingClimate) {
    if (!value || typeof value.day !== 'string' || !parseLocalDateKey(value.day)
        || typeof value.kind !== 'string' || !Object.prototype.hasOwnProperty.call(WEATHER_LABELS, value.kind)
        || !Number.isInteger(value.used) || value.used < 0 || value.used > WEEKLY_CLIMATE_LIMIT) {
        throw new Error('人造气候存档异常，请先备份；没有覆盖原存档');
    }
}

export function remainingClimateChanges(climate: FishingClimate, now = Date.now()) {
    const monday = new Date(now);
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    return WEEKLY_CLIMATE_LIMIT - (climate.day >= getLocalDateKey(monday) ? climate.used : 0);
}

export function artificialWeather(climate?: FishingClimate, now = Date.now()): FishingWeather | undefined {
    if (!climate || climate.day !== getLocalDateKey(new Date(now))) return;
    return { kind: climate.kind, label: WEATHER_LABELS[climate.kind], source: 'artificial', detail: '人造气候 · 持续到今天结束' };
}

export function unlockFishingClimate(state: FishingMarketState, now = Date.now()): FishingMarketState {
    if (state.fishingClimate) return state;
    return { ...state, fishingClimate: { day: getLocalDateKey(new Date(now)), kind: 'snow', used: 0 } };
}

/** Recheck the displayed allowance inside the market transaction, including across tabs and midnight. */
export class ClimateChoiceError extends Error {}
export function changeFishingClimate(state: FishingMarketState, kind: FishingWeatherKind,
    expected: { day: string; remaining: number }, now = Date.now()): FishingMarketState {
    const climate = state.fishingClimate;
    if (!climate) throw new ClimateChoiceError('请先读完艾文的雪喷雾故事。');
    const day = getLocalDateKey(new Date(now));
    const remaining = remainingClimateChanges(climate, now);
    if (!remaining) throw new ClimateChoiceError('本周的次数已用完，周一再来吧。');
    if (day !== expected.day || remaining !== expected.remaining)
        throw new ClimateChoiceError('日期或剩余次数变了，请重新选择。');
    if (day === climate.day && climate.kind === kind) throw new ClimateChoiceError('水域已经是这个天气了。');
    const next = { day, kind, used: WEEKLY_CLIMATE_LIMIT - remaining + 1 };
    validateFishingClimate(next);
    return { ...state, fishingClimate: next };
}

export function fishingWeatherFact(source: FishingWeather['source']) {
    if (source === 'artificial') return '彼方水域的人造气候，不代表现实';
    return source === 'real' ? '同步用户真实天气' : '彼方模拟天气，不代表现实';
}
