import { afterEach, expect, it, vi } from 'vitest';
import { getLocalDateKey } from '../localDate';
import { artificialWeather, changeFishingClimate, remainingClimateChanges, unlockFishingClimate } from './fishingClimate';
import * as M from './fishingMarket';
import { prepareMarketNPCs } from './marketNPCs';
import { familiarityGreeting } from './sarFamiliarity/state';

const fetchWeather = vi.hoisted(() => vi.fn());
vi.mock('../realtimeContext', () => ({ RealtimeContextManager: { fetchWeather } }));
const friday = new Date(2027, 0, 1, 12).getTime();
const saturday = new Date(2027, 0, 2).getTime();
const monday = new Date(2027, 0, 4).getTime();
const fresh = () => M.createFishingMarketState(77);
const expected = (at: number, remaining: number) => ({ day: getLocalDateKey(new Date(at)), remaining });
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it('首场降雪免费且幂等，跨年同周共两次，周一恢复且不结转', () => {
    const thursday = new Date(2026, 11, 31, 23, 59).getTime();
    const before = fresh();
    expect(() => changeFishingClimate(before, 'fog', expected(thursday, 2), thursday)).toThrow(/雪喷雾/);
    const free = unlockFishingClimate(before, thursday);
    expect(free.fishingClimate).toEqual({ day: '2026-12-31', kind: 'snow', used: 0 });
    expect(() => changeFishingClimate(free, 'snow', expected(thursday, 2), thursday)).toThrow(/已经/);
    const first = changeFishingClimate(free, 'storm', expected(thursday, 2), thursday);
    expect(unlockFishingClimate(first, friday)).toBe(first);
    expect(artificialWeather(first.fishingClimate, friday)).toBeUndefined();
    expect(remainingClimateChanges(first.fishingClimate!, friday)).toBe(1);
    expect(() => changeFishingClimate(first, 'rain', expected(thursday, 1), friday)).toThrow(/日期/);
    const second = changeFishingClimate(first, 'rain', expected(friday, 1), friday);
    expect(() => changeFishingClimate(second, 'clear', expected(saturday, 0), saturday)).toThrow(/用完/);
    expect(remainingClimateChanges(second.fishingClimate!, monday - 1)).toBe(0);
    expect(remainingClimateChanges(second.fishingClimate!, monday)).toBe(2);
    expect(changeFishingClimate(second, 'fog', expected(monday, 2), monday).fishingClimate?.used).toBe(1);
});

it('人造气候覆盖真实天气和路人新货，已暂存的鱼获不跟着变，次日恢复真实天气', async () => {
    vi.useFakeTimers().setSystemTime(friday);
    const state = unlockFishingClimate(fresh());
    const config = { weatherEnabled: true } as Parameters<typeof M.resolveFishingWeather>[0];
    const snow = await M.resolveFishingWeather(config, state.seed, state.fishingClimate);
    expect(snow).toMatchObject({ source: 'artificial', kind: 'snow' });
    expect(fetchWeather).not.toHaveBeenCalled();
    expect(familiarityGreeting('aiven', state).join('')).toContain('雪');
    const stock = prepareMarketNPCs(state).stock;
    expect(stock.length).toBeGreaterThan(0);
    expect(stock.every(c => c.weatherSource === 'artificial' && c.weather === 'snow')).toBe(true);
    const actor = { id: 'a', name: '小雨', kind: 'character' as const };
    const changed = changeFishingClimate(state, 'storm', expected(friday, 2));
    const pending = M.beginFishingTrip(changed, actor, snow);
    expect(M.pendingFishingTrip(pending, actor.id)?.catch).toMatchObject({ weather: 'storm', weatherSource: 'artificial' });
    const last = changeFishingClimate(pending, 'fog', expected(friday, 1));
    expect(M.beginFishingTrip(last, actor, snow)).toBe(last);
    vi.setSystemTime(saturday);
    fetchWeather.mockResolvedValueOnce({ description: '晴', temp: 20 });
    expect(await M.resolveFishingWeather(config, last.seed, last.fishingClimate)).toMatchObject({ source: 'real', kind: 'clear' });
    expect(M.fishingWeatherAtCast(last, snow)).toEqual(M.simulatedFishingWeather(last.seed));
});

it('旧存档缺省未解锁，非法天气、日期和次数拒绝结算', () => {
    const read = (climate?: unknown) => M.readFishingMarketState({ getItem: () => JSON.stringify({ ...fresh(), fishingClimate: climate }) });
    expect(read().fishingClimate).toBeUndefined();
    for (const invalid of [{ kind: '__proto__' }, { day: '2027-02-29' }, { used: -1 }, { used: 3 }, { used: .5 }]) {
        expect(() => read({ day: '2027-01-01', kind: 'snow', used: 0, ...invalid })).toThrow(/人造气候/);
    }
});
