import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FishArt, FishAtlasArt } from '../../apps/vrWorld/FishArt';
import { createFishingMarketState, ensureMarketDay, FISH_CATALOG, marketHash, marketRandom, speciesById } from './fishingMarket';

const originals = ['glass-minnow', 'cloud-carp', 'rain-drum', 'sunneedle', 'moss-eel', 'thunder-ray', 'snow-lantern', 'moon-envelope', 'static-whale'];
const additions = FISH_CATALOG.filter(f => f.category === 'fish' && !originals.includes(f.id)).map(f => f.id);

describe('water catalog artwork', () => {
    it('shows both owned editions side by side in a single species entry', () => {
        const html = renderToStaticMarkup(h(FishAtlasArt, { speciesId: 'glass-minnow', halloweenHat: true, christmasHat: true }));
        expect(html.match(/class="fish-body"/g)).toHaveLength(2);
        expect(html).toContain('fish-santa-hat');
        expect(html).toContain('kanata-fish-hat');
    });

    it.each([...originals, ...additions])('fits one festive hat on %s and none on an unidentified silhouette', speciesId => {
        const art = (silhouette: boolean) => renderToStaticMarkup(h(FishArt, { speciesId, silhouette, christmasHat: true }));
        const visible = art(false);
        expect(visible.match(/class="fish-santa-hat"/g)).toHaveLength(1);
        expect(visible).not.toMatch(/stroke|万圣节帽子/);
        expect(art(true)).not.toMatch(/fish-santa|圣诞帽/);
    });

    it.each(originals)('retains the original CSS anatomy, motion and hat for %s', speciesId => {
        const html = renderToStaticMarkup(h(FishArt, { speciesId, animated: true, halloweenHat: true }));
        expect(html).toContain('class="fish-body"');
        expect(html).toContain('class="fish-tail"');
        expect(html).toContain('is-swimming');
        expect(html).toContain('class="kanata-fish-hat"');
        expect(html.includes('fish-lantern')).toBe(speciesId === 'snow-lantern');
        expect(html).not.toContain('fish-art--vector');
    });

    it.each(additions)('draws %s in flat fills at every size, with no outlines or labels on unknown fish', speciesId => {
        const name = speciesById(speciesId)!.name;
        const html = renderToStaticMarkup(h('div', null,
            h(FishArt, { speciesId, size: 66 }), h(FishArt, { speciesId, size: 240, animated: true })));
        expect(html).toContain(`aria-label="${name}"`);
        expect(html).toContain('fish-art--vector');
        expect(html).not.toContain('fish-clay');
        const hat = renderToStaticMarkup(h(FishArt, { speciesId, halloweenHat: true }));
        expect(hat).toContain('fish-vector-hat');
        expect(html + hat).not.toMatch(/stroke|gradient|url\(#/i);
        expect(html).toContain('fish-vector-tail');
        const shadow = renderToStaticMarkup(h(FishArt, { speciesId, silhouette: true, halloweenHat: true }));
        expect(shadow).toContain('尚未发现的鱼影');
        expect(shadow).not.toContain(name);
        expect(shadow).not.toContain('fish-vector-hat');
    });

    it('keeps the original seeded prices and fills missing current and previous quotes on upgrade', () => {
        const at = new Date(2026, 11, 23, 12).getTime();
        const current = ensureMarketDay(createFishingMarketState(42), at);
        const rand = marketRandom(marketHash('42:2026-12-23:market'));
        const legacy = FISH_CATALOG.filter(f => originals.includes(f.id) || f.category === 'time-relic');
        for (const f of legacy) {
            expect(current.prices[f.id]).toBe(Math.round(f.basePrice * (.9 + rand() * .2)));
        }
        const old = { ...current, prices: { ...current.prices }, previousPrices: { ...current.previousPrices } };
        for (const id of additions) {
            delete old.prices[id];
            delete old.previousPrices[id];
        }
        const upgraded = ensureMarketDay(old, at);
        expect(upgraded.prices).toEqual(current.prices);
        expect(upgraded.previousPrices).toEqual(current.previousPrices);
        expect(old.prices).not.toHaveProperty('pine-puffer');
    });
});
