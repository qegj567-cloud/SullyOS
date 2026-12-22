import { describe, expect, it } from 'vitest';
import {
    actThree, actTwo, applyChoice, canOpenWindow, cardAt, chapters, clues, collected, describePath,
    endings, hasClue, leader, meterHints, meterNames, metersFor, ordinary, resolveEnding,
} from './journey';
import type { ChristmasJourney, Ending, Illustration, Meters, NightCard, Side } from './journey';

const paths = Array.from({ length: 2 ** 9 }, (_, n) =>
    Array.from({ length: 9 }, (_, bit): Side => n & (1 << (8 - bit)) ? 1 : 0),
);
const stamps: Ending[] = ['lantern', 'feast', 'midnight'];

describe('雪夜邮路', () => {
    it('walks all 512 routes, resolving ties from the most recent relevant choice', () => {
        const counts = new Map<Ending, number>();
        const ties = new Set<number>();
        for (const path of paths) {
            const seen: Side[] = [];
            const raised: number[] = [];
            let value: Meters = [4, 4, 4];
            for (const pick of path) {
                const next = cardAt(seen, value);
                const choice = next.choices[pick];
                expect(resolveEnding(seen, [])).toBeNull();
                const before = value;
                value = applyChoice(value, choice);
                expect(value.every(n => Number.isInteger(n) && n >= 0 && n <= 9)).toBe(true);
                if (seen.length < 8) raised.unshift(choice[1].findIndex(n => n > 0));
                else expect(value).toEqual(before);
                seen.push(pick);
            }
            const max = Math.max(...value);
            const expected = raised.find(i => value[i] === max)!;
            if (value.filter(n => n === max).length > 1) ties.add(expected);
            expect(leader(value, path)).toBe(expected);
            expect(metersFor(path)).toEqual(value);

            const ending = resolveEnding(path, []);
            expect(ending).toBe(ordinary[2 * expected + path[8]]);
            if (ending) counts.set(ending, (counts.get(ending) || 0) + 1);
        }
        expect(ties.size).toBeGreaterThan(0);
        expect(new Set(counts.keys())).toEqual(new Set(ordinary));
        for (const i of [0, 2, 4]) expect(counts.get(ordinary[i])).toBe(counts.get(ordinary[i + 1]));
    });

    it('clamps independently at each step and breaks a three-way tie deterministically', () => {
        expect(metersFor([])).toEqual([4, 4, 4]);
        const before: Meters = [0, 7, 8];
        expect(applyChoice(before, cardAt([]).choices[0])).toEqual([0, 7, 9]);
        expect(before).toEqual([0, 7, 8]);
        expect(leader([4, 4, 4], [])).toBe(0);
        expect(leader([7, 7, 7], [0])).toBe(2);
        expect(leader([7, 7, 7], [1])).toBe(1);
        // 北站先加铃声，借灯再加灯火，灯火未入并列时仍应回看第一步。
        expect(leader([3, 7, 7], [0, 0])).toBe(2);
    });

    it('collects only real endings, once and in discovery order, with one clue per family', () => {
        expect(collected(undefined)).toEqual([]);
        expect(collected('window')).toEqual([]);
        expect(collected([null, 'lights', 'lights', 'toString', {}, '__proto__', 'window', 'feast']))
            .toEqual(['lights', 'window', 'feast']);
        expect(canOpenWindow(['window'])).toBe(false);
        for (let bits = 0; bits < 64; bits++) {
            const found = ordinary.filter((_, i) => (bits & (1 << i)) !== 0);
            const present = [0b000011, 0b001100, 0b110000].map(pair => (bits & pair) !== 0);
            expect(clues.map((_, i) => hasClue(found, i))).toEqual(present);
            expect(canOpenWindow(found)).toBe(present.every(Boolean));
        }
    });

    it('earns all three clues by playing, then offers the extra card without replacing normal endings', () => {
        let found: Ending[] = [];
        for (const goal of stamps) {
            const path = paths.find(p => resolveEnding(p, found) === goal)!;
            expect(path).toHaveLength(9);
            found = collected([...found, resolveEnding(path, found)]);
        }
        expect(canOpenWindow(found)).toBe(true);
        for (const path of paths) {
            expect(resolveEnding(path, found)).toBeNull();
            expect(cardAt(path).id).toBe('secret');
            expect(resolveEnding([...path, 0], found)).toBe(resolveEnding(path, []));
            expect(resolveEnding([...path, 1], found)).toBe('window');
            expect(resolveEnding([...path, 1], ['lights', 'feast'])).toBe(resolveEnding(path, []));
            expect(metersFor([...path, 1])).toEqual(metersFor(path));
        }
    });

    it('replays the actual choices in order, including the optional tenth card, without changing the source', () => {
        const path: Side[] = [1, 1, 1, 0, 1, 0, 1, 1, 1, 1];
        const saved: ChristmasJourney = { found: [...stamps, 'window'], path, ending: 'window' };
        const text = JSON.stringify(saved);
        const copy: ChristmasJourney = JSON.parse(text);
        const cards = copy.path.map((_, i) => cardAt(copy.path.slice(0, i)));
        expect(cards.slice(0, 5).map(c => c.id)).toEqual(['letter', 'bakery', 'crumb', 'music', 'bell']);
        expect(cards[3].scene).toContain('哼');
        expect(cards[9].id).toBe('secret');
        expect(resolveEnding(copy.path, copy.found)).toBe(copy.ending);
        expect(describePath(copy.path)).toBe(
            cards.map((c, i) => c.title + ' → ' + c.choices[copy.path[i]][0]).join('，'),
        );
        expect(JSON.stringify(copy)).toBe(text);
        expect(describePath([])).toBe('');
    });

    it('reaches every card and illustration, with complete scenes and a real choice on each side', () => {
        const deck = new Map<string, NightCard>();
        const illustrations: Illustration[] = [
            'letter', 'train', 'sleigh', 'bread', 'star', 'bell', 'lamp',
            'tree', 'cup', 'window', 'music', 'mitten',
        ];
        const original = JSON.stringify([actTwo, actThree]);
        for (const path of paths) {
            const distinct = new Set<string>();
            for (let i = 0; i <= 9; i++) {
                const next = cardAt(path.slice(0, i));
                distinct.add(next.id);
                expect(next.scene.trim()).toBeTruthy();
                expect(next.scene).not.toMatch(/undefined|null/);
                if (deck.has(next.id)) continue;
                deck.set(next.id, next);
                expect(next.title.trim()).toBeTruthy();
                expect(next.voice.trim()).toBeTruthy();
                expect(next.choices).toHaveLength(2);
                expect(next.choices[0][0]).not.toBe(next.choices[1][0]);
                for (const [label, delta] of next.choices) {
                    expect(label.trim()).toBeTruthy();
                    expect([...delta].sort((a, b) => a - b)).toEqual(i < 8 ? [-1, 0, 2] : [0, 0, 0]);
                }
            }
            expect(distinct.size).toBe(10);
        }
        expect([...deck.keys()].sort()).toEqual([
            'letter', 'platform', 'bakery', 'parcel', 'tunnel', 'tray', 'crumb',
            ...actTwo.map(c => c.id), ...actThree.map(c => c.id), 'secret',
        ].sort());
        expect(new Set([...deck.values()].map(c => c.art))).toEqual(new Set(illustrations));
        expect(JSON.stringify([actTwo, actThree])).toBe(original);
        expect(Object.keys(endings)).toHaveLength(7);
        for (const [title, scene] of Object.values(endings)) {
            expect(title.trim() && scene.trim()).toBeTruthy();
        }
        for (const group of [chapters, meterNames, clues, meterHints]) expect(group).toHaveLength(3);
    });
});
