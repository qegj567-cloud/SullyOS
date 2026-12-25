import { describe, expect, it } from 'vitest';
import { createFishingMarketState, FISHING_MARKET_STORAGE_KEY, mutateFishingMarket, readFishingMarketState, saveFishingMarketState } from './fishingMarket';
import { assignChristmasCostume, CHRISTMAS_COSTUMES, CHRISTMAS_PHASES, christmasCompleted, christmasPhase, finishChristmasDialogue, isKanataChristmas } from './kanataChristmas';
import { christmasScenes, halloweenScenes } from './kanataHolidayScenes';
import { finishHalloweenDialogue } from './kanataHalloween';
import { sarCollectionEntries, sarCollectionProgress } from './sarCollection';
import { SAR_EXPRESSIONS } from './sarArt';
import { sarWarehouseItems } from './sarWarehouse';
import { collectSARLocalBackup } from '../../test/fixtures/legacySarBackup';

const at = new Date(2026, 11, 25, 12).getTime();
const initial = () => createFishingMarketState(42);
function storage() {
    const data = new Map<string, string>();
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); } };
}

describe('彼方圣诞特快', () => {
    it('opens the wardrobe on Dec 20 and restores ordinary scenery on Dec 26', () => {
        expect(['2026-12-19','2026-12-20','2026-12-21','2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-26','2027-12-24'].map(isKanataChristmas))
            .toEqual([false, true, true, true, true, true, true, false, false]);
        const state = initial(), start = +new Date(2026, 11, 20), end = +new Date(2026, 11, 26);
        for (const time of [start - 1, end]) {
            expect(finishChristmasDialogue(state, 'aiven', '我', time)).toBe(state);
            expect(assignChristmasCostume(state, 'char', 'initial', time)).toBe(state);
        }
        for (const time of [start, end - 1]) {
            expect(finishChristmasDialogue(state, 'aiven', '我', time).inventory).toHaveLength(time === start ? 0 : 1);
            const dressed = assignChristmasCostume(state, 'char', 'initial', time);
            expect(dressed.kanataChristmas?.costumes?.char).toBeTruthy();
            expect(assignChristmasCostume(dressed, 'char', 'change', end)).toBe(dressed);
            expect(assignChristmasCostume(dressed, 'char', 'remove', end)).toBe(dressed);
        }
    });

    it('picks all five outfits, changes to a different one, and remembers removal across visits', () => {
        const base = initial();
        const draws = CHRISTMAS_COSTUMES.map((_, index) =>
            assignChristmasCostume(base, 'char', 'initial', at, () => index / CHRISTMAS_COSTUMES.length).kanataChristmas?.costumes?.char);
        expect(draws).toEqual(['santa-hat', 'santa-beard', 'santa-cape', 'santa-suit', 'santa-tree']);
        const first = assignChristmasCostume(base, 'char', 'initial', at, () => 0);
        expect(assignChristmasCostume(first, 'char', 'initial', at, () => .99)).toBe(first);
        const changed = assignChristmasCostume(first, 'char', 'change', at, () => 0);
        expect(changed.kanataChristmas?.costumes?.char).toBe('santa-beard');
        const removed = assignChristmasCostume(changed, 'char', 'remove', at);
        expect(assignChristmasCostume(removed, 'char', 'initial', at)).toBe(removed);
        expect(removed.kanataChristmas?.costumes?.char).toBeNull();
        const again = assignChristmasCostume(removed, 'char', 'change', at, () => 0);
        expect(again.kanataChristmas).toMatchObject({ completed: [], costumes: { char: 'santa-hat' }, collectedCostumes: ['santa-hat', 'santa-beard'] });
        expect(base.kanataChristmas).toBeUndefined();
    });

    it('keeps early receipts when costume writes, late initial assignments and gift collection interleave', async () => {
        const store = storage();
        saveFishingMarketState({ ...initial(), kanataChristmas: { version: 1, completed: ['caian'] } }, store);
        await Promise.all([
            mutateFishingMarket(s => assignChristmasCostume(s, 'sar-npc-aiven', 'initial', at, () => .99), store),
            mutateFishingMarket(s => assignChristmasCostume(s, 'char', 'remove', at), store),
            mutateFishingMarket(s => finishChristmasDialogue(s, 'aiven', '我', at), store),
            mutateFishingMarket(s => assignChristmasCostume(s, 'char', 'initial', at), store),
            mutateFishingMarket(s => assignChristmasCostume(s, 'user', 'change', at, () => 0), store),
        ]);
        const restored = readFishingMarketState(store);
        expect(restored.kanataChristmas).toEqual({
            version: 1, completed: ['caian', 'aiven'], costumes: { 'sar-npc-aiven': 'santa-tree', char: null, user: 'santa-hat' },
            collectedCostumes: ['santa-tree', 'santa-hat'],
        });
        expect(restored.inventory).toHaveLength(1);
        expect(restored.kanataHalloween).toBeUndefined();
    });

    it('uses device-local noon on the 24th and midnight on other days, without early or late receipts', () => {
        const times = [new Date(2026, 11, 21), new Date(2026, 11, 24, 12), new Date(2026, 11, 25), new Date(2026, 11, 26)];
        const state = initial();
        times.forEach((time, i) => {
            const previous = CHRISTMAS_PHASES[i - 1] ?? null;
            expect(christmasPhase(new Date(+time - 1))).toBe(previous);
            expect(christmasPhase(time)).toBe(CHRISTMAS_PHASES[i] ?? null);
            expect(finishChristmasDialogue(state, 'aiven', '我', +time, previous)).toBe(state);
        });
        expect(christmasPhase(new Date(2027, 11, 24, 22))).toBeNull();
    });

    it('collects six episodes separately, grants gifts only on the 25th and never resets legacy receipts', () => {
        const times = [+new Date(2026, 11, 21), +new Date(2026, 11, 24, 12), at];
        let state = initial();
        for (const [index, phase] of CHRISTMAS_PHASES.entries()) {
            expect(christmasCompleted(state.kanataChristmas, phase)).toEqual([]);
            for (const npc of ['caian', 'aiven'] as const) {
                state = finishChristmasDialogue(state, npc, '小雨', times[index], phase);
                expect(finishChristmasDialogue(state, npc, '小雨', times[index], phase)).toBe(state);
            }
            expect(state.inventory).toHaveLength(phase === 'christmas' ? 1 : 0);
            expect(christmasCompleted(state.kanataChristmas, phase)).toEqual(['caian', 'aiven']);
        }
        const memories = sarCollectionEntries(state, 'user').filter(e => e.memory?.holiday === 'christmas');
        expect(new Set(memories.map(e => e.id)).size).toBe(6);
        expect(memories.every(e => e.collected)).toBe(true);
        expect(memories.map(e => e.memory!.phase)).toEqual(CHRISTMAS_PHASES.flatMap(p => [p, p]));
        const legacy = finishChristmasDialogue(initial(), 'aiven', '我', at);
        const seen = finishChristmasDialogue(legacy, 'aiven', '我', times[0]);
        expect(seen.kanataChristmas).toEqual({ version: 1, completed: ['aiven'], prelude: ['aiven'] });
        expect(finishChristmasDialogue(seen, 'aiven', '我', at)).toBe(seen);
    });

    it.each(['caian', 'aiven'] as const)('can traverse every %s branch and only uses existing portraits', npc => {
        for (const phase of [...CHRISTMAS_PHASES, 'halloween'] as const) {
            const scenes = phase === 'halloween' ? halloweenScenes(npc, '小雨') : christmasScenes(npc, '小雨', phase);
            const reached = new Set<string>();
            const walk = (id: string, path: string[]): string[] => {
                expect(path).not.toContain(id);
                reached.add(id);
                const node = scenes[id];
                expect(node.lines.length).toBeGreaterThan(0);
                for (const line of node.lines) {
                    expect(line.text.trim()).not.toBe('');
                    expect(SAR_EXPRESSIONS[line.speaker]).toContain(line.expression);
                }
                if ('end' in node) return [node.end];
                if ('next' in node) return walk(node.next, [...path, id]);
                expect(node.choices.length).toBeGreaterThan(0);
                expect(new Set(node.choices.map(choice => choice.text)).size).toBe(node.choices.length);
                return node.choices.flatMap(choice => walk(choice.next, [...path, id]));
            };
            const endings = walk('start', []);
            expect(reached).toEqual(new Set(Object.keys(scenes)));
            if (phase !== 'halloween') expect(endings).toEqual(Array(phase === 'christmas' && npc === 'caian' ? 6 : 3).fill('reward'));
            if (npc === 'caian' && (phase === 'christmas' || phase === 'halloween')) {
                expect('choices' in scenes.finals && scenes.finals.choices.map(c => c.next)).toEqual(['work', 'class', 'gaokao']);
                expect(scenes.gaokao.lines[1].text).toMatch(/^…+$/);
                expect(scenes.gaokao.lines.some(line => line.text.includes('悠着点'))).toBe(true);
            }
        }
    });

    it('keeps both memories separate from Halloween, daily progress, inventory and other owners', () => {
        const before = finishHalloweenDialogue(initial(), 'caian', '我', true, +new Date(2026, 9, 31));
        const ticket = finishChristmasDialogue(before, 'caian', '我', at);
        expect(ticket.inventory).toHaveLength(0);
        expect(finishChristmasDialogue(ticket, 'caian', '我', at)).toBe(ticket);
        const state = finishChristmasDialogue(ticket, 'aiven', '我', at);
        expect(state.kanataHalloween).toEqual(before.kanataHalloween);
        expect(state.sarFamiliarity).toBeUndefined();
        expect(state.inventory).toMatchObject([{ ownerId: 'user', speciesId: 'christmas-dinosaur', origin: { kind: 'gift', actorId: 'aiven' } }]);
        expect(sarWarehouseItems(state, 'user').some(item => item.speciesId === 'christmas-dinosaur')).toBe(true);
        const entries = sarCollectionEntries(state, 'user');
        expect(entries.filter(item => item.memory?.holiday === 'christmas' && item.collected)).toHaveLength(2);
        expect(entries.find(item => item.id === 'christmas-dinosaur')?.source).toContain('艾文');
        expect(sarCollectionProgress(sarCollectionEntries(state, 'char')).some(p => p.id === 'christmas')).toBe(false);
        const dressed = assignChristmasCostume(state, 'user', 'initial', at, () => .99);
        const hidden = sarCollectionEntries(dressed, 'user', false);
        expect(hidden.some(e => e.id === 'christmas-dinosaur' || e.memory?.holiday === 'christmas')).toBe(false);
        expect(sarCollectionProgress(hidden).find(p => p.id === 'christmas')).toMatchObject({ total: 5, collected: 1 });
        expect(hidden.find(e => e.id === 'santa-tree')?.collected).toBe(true);
        const afterSale = { ...state, inventory: [] };
        expect(finishChristmasDialogue(afterSale, 'aiven', '我', at)).toBe(afterSale);
        expect(sarCollectionEntries(afterSale, 'user').find(e => e.id === 'christmas-dinosaur')).toMatchObject({ collected: true, owned: 0 });
    });

    it('serializes concurrent endings and retries after a failed write without consuming the gift', async () => {
        const store = storage();
        saveFishingMarketState(initial(), store);
        const failed = { ...store, setItem: () => { throw new Error('quota'); } };
        await expect(mutateFishingMarket(s => finishChristmasDialogue(s, 'aiven', '我', at), failed)).rejects.toThrow('quota');
        expect(readFishingMarketState(store).kanataChristmas).toBeUndefined();
        await Promise.all((['aiven', 'caian', 'aiven', 'caian'] as const).map(npc =>
            mutateFishingMarket(s => finishChristmasDialogue(s, npc, '我', at), store)));
        const actual = readFishingMarketState(store);
        expect(actual.kanataChristmas?.completed).toEqual(['aiven', 'caian']);
        expect(actual.inventory).toHaveLength(1);
        expect(actual.ledger).toHaveLength(1);
    });

    it('accepts old saves and keeps invalid receipts recoverable without overwriting them', async () => {
        const store = storage();
        saveFishingMarketState(initial(), store);
        expect(readFishingMarketState(store).kanataChristmas).toBeUndefined();
        for (const invalid of [
            { completed: ['other'] }, { completed: ['caian', 'caian'] }, { completed: null }, { completed: 'aiven' },
            { prelude: ['unknown'] }, { eve: ['aiven', 'aiven'] }, { prelude: null }, { eve: 'caian' },
            { costumes: null }, { costumes: [] }, { costumes: { char: 'black-cat' } },
            { collectedCostumes: 'santa-hat' }, { collectedCostumes: ['santa-hat', 'santa-hat'] }, { collectedCostumes: ['other'] },
        ]) {
            const raw = JSON.stringify({ ...initial(), kanataChristmas: { version: 1, completed: [], ...invalid } });
            store.setItem(FISHING_MARKET_STORAGE_KEY, raw);
            await expect(mutateFishingMarket(s => finishChristmasDialogue(s, 'aiven', '我', at), store)).rejects.toThrow('圣诞节');
            expect(collectSARLocalBackup(store).fishingMarketRaw).toBe(raw);
        }
    });
});
