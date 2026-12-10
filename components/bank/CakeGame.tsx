import React from 'react';
import { LockSimple, X } from '@phosphor-icons/react';
import {
    buildDefaultSelection,
    partTint,
    type CakeColors,
    type PatisserieCategorySpec,
    type PatisserieSlotSpec,
} from '../../utils/bankPatisseriePsd';
import { partLocked, ingredientPackPrices } from '../../utils/bank/cafeRecipeEngine';
import { PatisseriePartImage } from './PatisseriePartImage';

type Layers = Record<string, string | null>;

export const STRAWBERRY_CREAM_PRESET = { name: '草莓鲜奶', parts: ['p01', 'p00', null, null, 'p00', null, 'p00', 'p00', 'p02'], colors: { plate: '#aacbb9' } } as const;

export const CAKE_PRESET_STYLES = [
    STRAWBERRY_CREAM_PRESET,
    { name: '蓝莓花环', parts: ['p01', 'p03', null, 'p00', null, null, 'p03', 'p02', 'p04'], colors: { plate: '#abc5c8' } },
    { name: '柠檬凝乳', parts: ['p01', 'p02', null, null, 'p03', null, 'p02', 'p02', 'p05'], colors: { plate: '#a5c6bd', cream: '#ffedcb' } },
] as const;

export const CAKE_SLOT_ORDER = [
    'cake_s01',
    'cake_s06',
    'cake_s07',
    'cake_s08',
    'cake_s04',
    'cake_s03',
    'cake_s02',
    'cake_s05',
    'cake_s09',
    'cake_s00',
] as const;

export const CAKE_SLOT_LABELS: Record<string, string> = {
    cake_s00: '瓷盘',
    cake_s01: '蛋糕胚',
    cake_s02: '饼底',
    cake_s03: '夹心',
    cake_s04: '侧面果',
    cake_s05: '腰饰',
    cake_s06: '淋面',
    cake_s07: '裱花',
    cake_s08: '顶饰',
    cake_s09: '底边',
};

export const CAKE_COLOR_CHANNELS: Record<string, [keyof CakeColors, string]> = {
    cake_s00: ['plate', '#aacbb9'],
    cake_s01: ['sponge', '#ffedbd'],
    cake_s06: ['glaze', '#ff9ea6'],
    cake_s07: ['cream', '#fff0d9'],
    cake_s09: ['cream', '#fff0d9'],
};

export function buildCakePresetLayers(
    spec: PatisserieCategorySpec,
    style: (typeof CAKE_PRESET_STYLES)[number],
    packs: string[],
) {
    const layers = buildDefaultSelection(spec);
    for (const slot of spec.slots) {
        const code = style.parts[Number(slot.key.substring(6))];
        const part = slot.items.find((p) => p.id === slot.key + '_' + code && !partLocked(slot, p.id, packs));
        layers[slot.key] = part?.id ?? (slot.required ? layers[slot.key] : null);
    }
    return layers;
}

export function AtelierPartStrip({
    slot,
    selection,
    packs,
    colors,
    onChoose,
}: {
    slot: PatisserieSlotSpec;
    selection: Layers;
    packs: string[];
    colors?: CakeColors;
    onChoose: (slot: PatisserieSlotSpec, id: string | null) => void;
}) {
    return (
        <div key={slot.key} className="atelier-parts" data-slot={slot.key}>
            {!slot.required && (
                <button
                    type="button"
                    className="atelier-part-card"
                    aria-pressed={!selection[slot.key]}
                    onClick={() => onChoose(slot, null)}
                >
                    <X size={18} />
                    <span className="atelier-part-name">不加</span>
                </button>
            )}
            {slot.items.map((part) => {
                const locked = partLocked(slot, part.id, packs);
                return (
                    <button
                        key={part.id}
                        type="button"
                        className="atelier-part-card"
                        title={part.name}
                        aria-label={part.name + (locked ? ' · 待解锁' : '')}
                        aria-pressed={selection[slot.key] === part.id}
                        onClick={() => onChoose(slot, part.id)}
                    >
                        <span className="atelier-part-art">
                            {[part.src, part.frontSrc].map(
                                (src) =>
                                    src && (
                                        <PatisseriePartImage
                                            key={src}
                                            src={src}
                                            tint={partTint(part.id, colors)}
                                            alt=""
                                        />
                                    ),
                            )}
                        </span>
                        {locked && <LockSimple className="atelier-lock" size={12} weight="fill" />}
                        <span className="atelier-part-name">{part.name}</span>
                        {locked && <small className="atelier-pack-price">整包 {ingredientPackPrices[slot.key.split('_')[0] as keyof typeof ingredientPackPrices]} 币</small>}
                    </button>
                );
            })}
        </div>
    );
}
