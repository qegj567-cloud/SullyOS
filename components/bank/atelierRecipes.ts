import type { BankPatisserieCreation, DrinkCraftConfig } from '../../types';
import type { PatisserieCategorySpec } from '../../utils/bankPatisseriePsd';
import { DRINK_PALETTE_PRESETS } from '../../utils/bank/cafeDrinkMix';
import { partLocked } from '../../utils/bank/cafeRecipeEngine';

export const atelierGroups = {
    cake: { 糕胚夹心: [1, 3, 2], 奶油淋面: [6, 7, 9], 鲜果顶饰: [8, 4, 5], 瓷盘: [0] },
    drink: { 汤底渐层: [1, 2], 鲜果冰块: [3, 6], 雪顶杯饰: [5, 4, 0, 7] },
    coffee: { 咖啡基底: [1, 2, 3], 奶盖拉花: [4], 黑猫杯饰: [6, 5, 0] },
};

export interface DrinkRecipe {
    name: string;
    subtitle: string;
    palette: string;
    slots: (number | null)[];
    colors?: DrinkCraftConfig['palette'];
    latteArt?: DrinkCraftConfig['latteArt'];
}

export const signatures: Record<'coffee' | 'drink', DrinkRecipe[]> = {
    drink: [
        {
            name: '蜜桃猫爪果茶',
            subtitle: '蜜桃渐层',
            palette: 'peach_oolong',
            slots: [0, 0, 0, 0, 0, null, 0, 0],
        },
        {
            name: '晴王茉莉冰茶',
            subtitle: '青提冷泡',
            palette: 'ocean_salt',
            slots: [0, 1, 2, 1, 2, null, 1, 0],
            colors: { bottom: '#92be78', middle: '#e2eaab', top: '#fff7dc' },
        },
        {
            name: '晚霞橘海苏打',
            subtitle: '满泡苏打',
            palette: 'sunset',
            slots: [0, 2, 0, 1, 1, null, 1, 0],
        },
        {
            name: '香芋雪顶厚乳',
            subtitle: '绵云芋泥',
            palette: 'galaxy',
            slots: [0, 3, 3, 2, 2, 0, 2, 0],
            colors: { bottom: '#ac88c1', middle: '#e4d2ed', top: '#fff7f2' },
        },
    ],
    coffee: [
        {
            name: '墨镜黑猫拿铁',
            subtitle: '猫咪拉花',
            palette: 'dirty_amber',
            slots: [0, 2, 0, 0, 1, null, 1],
            latteArt: 'cat',
        },
        {
            name: '冰博克琥珀 Dirty',
            subtitle: 'Dirty分层',
            palette: 'dirty_amber',
            slots: [0, 0, 0, 0, null, null, 2],
        },
        {
            name: '云顶可可摩卡',
            subtitle: '雪顶威化',
            palette: 'berry_mocha',
            slots: [1, 2, 0, null, 0, 0, 2],
            colors: { bottom: '#70442f', middle: '#bb916d', top: '#fff1de' },
        },
        {
            name: '青柠迷迭香冷萃',
            subtitle: '气泡特调',
            palette: 'tonic_espresso',
            slots: [0, 1, 0, 0, null, 2, 2],
        },
    ],
};

export function prepareSignature(
    category: 'drink' | 'coffee',
    recipe: DrinkRecipe,
    spec?: PatisserieCategorySpec | null,
    packs: string[] = [],
) {
    const preset = DRINK_PALETTE_PRESETS.find((p) => p.id === recipe.palette)!;
    const layers: BankPatisserieCreation['layers'] = {};
    recipe.slots.forEach((index, slotIdx) => {
        const key = category + '_s' + String(slotIdx).padStart(2, '0');
        const targetId = index === null ? null : key + '_p' + String(index).padStart(2, '0');
        if (!spec || !targetId) {
            layers[key] = targetId;
            return;
        }
        const slot = spec.slots.find((s) => s.key === key);
        if (!slot) {
            layers[key] = targetId;
            return;
        }
        if (!partLocked(slot, targetId, packs)) {
            layers[key] = targetId;
        } else {
            const fallback = slot.items.find((item) => !partLocked(slot, item.id, packs));
            layers[key] = slot.required ? (fallback?.id ?? slot.items[0]?.id ?? null) : (fallback?.id ?? null);
        }
    });
    const craft: DrinkCraftConfig = {
        palette: { ...(recipe.colors || preset.palette) },
        bottomRatio: preset.bottomRatio,
        topRatio: preset.topRatio,
        sweetness: preset.sweetness,
        ice: recipe.name.includes('冰博克') ? 'none' : preset.ice,
        fizz: preset.fizz,
        technique: 'layered',
        ...(recipe.latteArt ? { latteArt: recipe.latteArt } : {}),
    };
    return { layers, craft };
}
