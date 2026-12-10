import { atelierGroups, prepareSignature, signatures } from '../../components/bank/atelierRecipes';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { BankPatisserieCreation, BankPatisserieOrder } from '../../types';
import type { PatisserieManifest } from '../bankPatisseriePsd';
import {
    DRINK_PALETTE_PRESETS,
    appendStirStroke,
    computeStrokeMixGain,
    deriveDrinkTags,
    judgeDrink,
    normalizeDrinkCraft,
} from './cafeDrinkMix';
import { evaluateCreationStats, scoreServedCreation } from './cafeRecipeEngine';

const manifest: PatisserieManifest = JSON.parse(readFileSync('public/bank/patisserie/manifest.json', 'utf8'));

describe('饮品三段倾倒、手指吧匙流场与吧台客单结算', () => {
    it('各制作模块完整覆盖原槽位，八款招牌使用实际存在的配料', () => {
        for (const category of ['cake','drink','coffee'] as const) {
            const slots = manifest.categories[category].slots;
            const grouped = Object.values(atelierGroups[category]).flat().map(i => category + '_s' + String(i).padStart(2,'0'));
            expect(grouped.sort()).toEqual(slots.map(s => s.key).sort());
            if (category === 'cake') continue;
            expect(signatures[category]).toHaveLength(4);
            for (const recipe of signatures[category]) {
                const {layers,craft} = prepareSignature(category,recipe);
                expect(Object.keys(layers).sort()).toEqual(grouped);
                for (const slot of slots) {
                    const id = layers[slot.key];
                    if (slot.required || id) expect(slot.items.some(p => p.id === id)).toBe(true);
                }
                expect(normalizeDrinkCraft(craft)?.palette).toEqual(craft.palette);
            }
        }
    });
    it('记录真实吧匙划动轨迹并换算融合增量，过短抖动忽略、最多保留14笔', () => {
        let strokes = appendStirStroke([], [0.2, 0.2, 0.205, 0.205]);
        expect(strokes).toHaveLength(0);

        for (let i = 0; i < 18; i++) {
            strokes = appendStirStroke(strokes, [0.2, 0.8, 0.65, 0.3]);
        }
        expect(strokes).toHaveLength(14);
        expect(computeStrokeMixGain([0.2, 0.8, 0.65, 0.3])).toBeGreaterThanOrEqual(10);
    });

    it('按分层、挂壁、雪克、冰甜气泡与咖啡拉花派生风味标签与团子品鉴单', () => {
        const dirtyPreset = DRINK_PALETTE_PRESETS.find((p) => p.id === 'dirty_amber')!;
        const dirtyCraft = normalizeDrinkCraft({
            palette: dirtyPreset.palette,
            bottomRatio: dirtyPreset.bottomRatio,
            topRatio: dirtyPreset.topRatio,
            ice: 'none',
            sweetness: 'zero',
            technique: 'layered',
            latteArt: 'cat',
        });

        const tags = deriveDrinkTags('coffee', 0, dirtyCraft, { coffee_s01: 'coffee_s01_p00' });
        expect(tags).toEqual(
            expect.arrayContaining(['净澈分层', 'Dirty分层', '去冰', '无糖', '拉花', '手绘拉花', '自调渐层']),
        );

        const stoicVerdict = judgeDrink('coffee', { coffee_s01: 'coffee_s01_p00' }, 0, dirtyCraft);
        expect(stoicVerdict.title).toContain('自律');

        const sunsetPreset = DRINK_PALETTE_PRESETS.find((p) => p.id === 'sunset')!;
        const fizzyShaken = normalizeDrinkCraft({
            palette: sunsetPreset.palette,
            fizz: 85,
            technique: 'shaken',
        });
        const shakenVerdict = judgeDrink('drink', { drink_s01: 'drink_s01_p00' }, 92, fizzyShaken);
        expect(shakenVerdict.title).toContain('雪克');

        const swirledVerdict = judgeDrink(
            'drink',
            { drink_s01: 'drink_s01_p00' },
            42,
            normalizeDrinkCraft({ technique: 'swirled', strokes: [[0.3, 0.8, 0.6, 0.3]] }),
        );
        expect(swirledVerdict.title).toContain('云纹');
    });

    it('茶席客单准确识别 Dirty 分层、云纹挂壁、雪克摇匀、去冰与气泡等调饮手艺并给特批', () => {
        const dirtyCoffee: BankPatisserieCreation = {
            id: 'dirty-1',
            category: 'coffee',
            name: '琥珀冰博克Dirty',
            layers: { coffee_s00: 'coffee_s00_p00', coffee_s01: 'coffee_s01_p00' },
            drinkCraft: {
                palette: { bottom: '#fff8ec', middle: '#ebd7c0', top: '#462314' },
                ice: 'none',
                technique: 'layered',
            },
            stirred: false,
            price: 36,
            createdAt: 1,
        };
        const overStirredCoffee: BankPatisserieCreation = {
            ...dirtyCoffee,
            id: 'shaken-1',
            stirred: true,
            stirAmount: 92,
            drinkCraft: { ...dirtyCoffee.drinkCraft, technique: 'shaken' },
        };

        const dirtyOrder: BankPatisserieOrder = {
            id: 'ord-dirty',
            seatLabel: 'Seat 01',
            guestName: '赶分镜的原画师',
            category: 'coffee',
            preference: 'Dirty分层',
            hintLabel: '黑猫咖啡 · Dirty分层',
            requestLine: '千万别搅散！',
            rewardAp: 24,
            fulfilled: false,
            critic: true,
        };

        expect(scoreServedCreation(dirtyOrder, dirtyCoffee, manifest.categories.coffee)).toMatchObject({
            grade: 'perfect',
            reward: 50,
        });
        expect(scoreServedCreation(dirtyOrder, overStirredCoffee, manifest.categories.coffee)).toMatchObject({
            grade: 'good',
            reward: 32,
        });

        const stats = evaluateCreationStats(dirtyCoffee, manifest.categories.coffee);
        expect(stats.tags).not.toContain('冰');
        expect(stats.tags).toContain('去冰');
    });
});
