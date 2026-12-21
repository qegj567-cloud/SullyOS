import { afterEach, describe, expect, it, vi } from 'vitest';
import * as M from './fishingMarket';
import { sarWarehouseItems } from './sarWarehouse';
import { prepareMarketNPCs } from './marketNPCs';
import { sarCollectionEntries, sarCollectionProgress } from './sarCollection';

const user: M.MarketActor = { id: 'user', name: '我', kind: 'user' };
const actor: M.MarketActor = { id: 'visitor', name: '访客', kind: 'character' };
const snow: M.FishingWeather = { kind: 'snow', label: '降雪', detail: '', source: 'simulated' };
const winter = ['winterberry', 'frost-jelly', 'aurora-sail', 'snow-bunny', 'polar-penguin', 'cocoa-ray', 'lantern-angler', 'ribbon-oarfish', 'ice-narwhal'];
const perennial = ['pine-puffer', 'stardust-seahorse', 'mint-clown', 'peach-axolotl', 'grape-octopus', 'honey-koi'];
const opening = new Date(2027, 11, 1).getTime();
const closing = new Date(2028, 2, 1).getTime();
const fresh = () => M.ensureActorAccounts(M.createFishingMarketState(42), [user, actor]);

// Sweep the weighted wheel deterministically, retaining a reproducible draw for each species.
function catches(at: number) {
    const result = new Map<string, { draw: number; caught: M.FishingCatch }>();
    for (let i = 0; i < 1024; i++) {
        const draw = i / 1024;
        const caught = M.rollFishingCatch(user, snow, () => draw, at);
        if (!result.has(caught.speciesId)) result.set(caught.speciesId, { draw, caught });
    }
    return result;
}

afterEach(() => { vi.useRealTimers(); });

describe('彼方水域 · 冬季鱼', () => {
    it('dresses all 24 fish, never a clay toy, only for the six local event days', () => {
        const start = new Date(2026, 11, 20).getTime(), end = new Date(2026, 11, 26).getTime();
        for (const at of [start - 1, start, end - 1, end, new Date(2027, 11, 24).getTime()]) {
            const pool = [...catches(at).values()].map(v => v.caught);
            expect(pool.filter(c => c.christmasHat)).toHaveLength(at >= start && at < end ? 24 : 0);
            for (const c of pool) {
                if (M.speciesById(c.speciesId)?.category !== 'fish') expect(c.christmasHat).toBeFalsy();
                expect(c.halloweenHat).toBeFalsy();
            }
        }
    });

    it('keeps both editions of the same species separate through a sale, including the board snapshot', () => {
        const at = new Date(2026, 11, 26).getTime();
        const [old, santa, plain] = [new Date(2026, 9, 30).getTime(), at - 1, at].map(time => M.rollFishingCatch(user, snow, () => 0, time));
        const state = [old, santa, plain].reduce(M.addCatchToState, fresh());
        const entry = (s: M.FishingMarketState, owner: string) => sarCollectionEntries(s, owner).find(e => e.id === old.speciesId)!;
        expect(entry(state, user.id)).toMatchObject({ owned: 3, halloweenHat: true, christmasHat: true });
        expect(sarWarehouseItems(state, user.id, at).filter(i => i.christmasHat).map(i => i.id)).toEqual([santa.id]);
        const listed = M.createListing(state, user, santa, 1, '', at);
        expect(listed.listings[0].catchSnapshot?.christmasHat).toBe(true);
        const sold = M.buyListing(listed, listed.listings[0].id, actor, at);
        const restored = M.readFishingMarketState({ getItem: () => JSON.stringify(sold) });
        expect(entry(restored, actor.id)).toMatchObject({ owned: 1, christmasHat: true });
        expect(entry(restored, user.id).christmasHat).toBeFalsy();
        expect(entry(restored, user.id).halloweenHat).toBe(true);
        expect(restored.inventory.find(c => c.id === plain.id)?.christmasHat).toBeFalsy();
    });

    it.each<[number, boolean]>([
        [opening - 1, false], [opening, true], [new Date(2028, 0, 1).getTime(), true],
        [new Date(2028, 1, 29).getTime(), true], [closing - 1, true], [closing, false],
        [new Date(2029, 1, 28, 23, 59, 59).getTime(), true], [new Date(2029, 2, 1).getTime(), false],
    ])('uses local month boundaries at %s, including leap day', (at, open) => {
        for (const id of winter) expect(M.inFishingSeason(M.speciesById(id)!, at)).toBe(open);
        for (const id of [...perennial, 'snow-lantern']) expect(M.inFishingSeason(M.speciesById(id)!, at)).toBe(true);
    });

    it('keeps the perennial additions and the original snow fish in the pool even during a spring snowfall', () => {
        const open = catches(opening);
        const closed = catches(closing);
        expect([...perennial, ...winter].map(id => M.speciesById(id)?.rarity))
            .toEqual(['common', 'rare', 'common', 'uncommon', 'rare', 'epic', 'uncommon', 'rare', 'epic', 'common', 'uncommon', 'uncommon', 'rare', 'epic', 'epic']);
        for (const id of [...perennial, ...winter, 'snow-lantern']) {
            expect(open.has(id)).toBe(true);
            expect(closed.has(id)).toBe(!winter.includes(id));
        }
        for (const id of ['dinosaur-egg', ...M.STORY_CATCH_CATALOG.map(f => f.id)]) {
            expect(open.has(id) || closed.has(id)).toBe(false);
        }
    });

    it('resumes character catches after midnight, but excludes winter species from the next cast', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const open = catches(closing - 1);
        for (const id of winter) {
            const roll = () => open.get(id)!.draw;
            vi.setSystemTime(closing - 1);
            const state = M.beginFishingTrip(fresh(), actor, snow, roll);
            const pending = M.pendingFishingTrip(state, actor.id)!.catch;
            expect(pending.speciesId).toBe(id);
            vi.setSystemTime(closing);
            expect(M.beginFishingTrip(state, actor, snow, roll)).toBe(state);
            const kept = M.settleFishingTrip(state, actor, pending.id, { disposition: 'keep', reaction: '留下', shareToUser: null });
            expect(M.availableCatches(kept, actor.id)).toEqual([pending]);
            const next = M.beginFishingTrip(kept, actor, snow, roll);
            expect(winter).not.toContain(M.pendingFishingTrip(next, actor.id)!.catch.speciesId);
        }
    });

    it('prevents temporary market visitors from generating new winter stock out of season', () => {
        const state = fresh();
        const stock = (at: number) => new Set(Array.from({ length: 1024 }, (_, i) =>
            prepareMarketNPCs(state, () => i / 1024, at).stock[0].speciesId));
        const open = stock(opening), closed = stock(closing);
        for (const id of winter) {
            expect(open.has(id)).toBe(true);
            expect(closed.has(id)).toBe(false);
        }
    });

    it('retains hats, catalog progress, ownership and prices after season close and a same-day upgrade', () => {
        const halloween = catches(new Date(2026, 9, 31, 12).getTime());
        const oldFish = halloween.get('glass-minnow')!.caught;
        expect(oldFish.halloweenHat).toBe(true);
        for (const id of winter) expect(halloween.has(id)).toBe(false);
        const seasonal = catches(closing - 1);
        const state = [oldFish, ...winter.map(id => seasonal.get(id)!.caught)].reduce(M.addCatchToState, fresh());
        const saved = M.ensureMarketDay(state, closing);
        const previous = M.ensureMarketDay(fresh(), closing - 1);
        for (const id of [...winter, ...perennial]) {
            delete saved.prices[id];
            delete saved.previousPrices[id];
        }
        const restored = M.ensureMarketDay(M.readFishingMarketState({ getItem: () => JSON.stringify(saved) }), closing);
        expect(restored.prices).toMatchObject(saved.prices);
        expect(restored.previousPrices).toEqual(previous.prices);
        expect(M.availableCatches(restored, user.id, closing)).toEqual(state.inventory);
        const entries = sarCollectionEntries(restored, user.id, false);
        expect(sarCollectionProgress(entries).find(group => group.id === 'fish')).toMatchObject({ collected: winter.length + 1, total: 24 });
        expect(entries.find(e => e.id === oldFish.speciesId)?.halloweenHat).toBe(true);
        for (const id of winter) {
            expect(entries.find(e => e.id === id)).toMatchObject({ collected: true, owned: 1, season: '冬季限定 · 12 月至 2 月' });
            expect(restored.prices[id]).toBeGreaterThan(0);
        }
        const item = seasonal.get('frost-jelly')!.caught;
        const listed = M.createListing(restored, user, item, M.catchValue(restored, item), '', closing);
        const traded = M.buyListing(listed, listed.listings[0].id, actor, closing);
        expect(sarCollectionEntries(traded, user.id).find(e => e.id === item.speciesId)).toMatchObject({ collected: true, owned: 0 });
        expect(sarCollectionEntries(traded, actor.id).find(e => e.id === item.speciesId)).toMatchObject({ collected: true, owned: 1 });
    });
});
