import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { dressChristmasDinosaur } from '../../apps/vrWorld/dinosaur/christmasDinosaur';
import { dressHalloweenDinosaur } from '../../apps/vrWorld/dinosaur/halloweenDinosaur';
import { prepareToyMotion, toyNose } from '../../apps/vrWorld/dinosaur/motion';
import { createFishingMarketState, FISH_CATALOG, speciesById } from './fishingMarket';
import { finishChristmasDialogue } from './kanataChristmas';
import { sarExclusiveKeepsakes } from './sarKeepsakes';
import { editDino, ensureDinosaurGarden, findGardenSpace, gardenResidents } from './dinosaurGarden';
import { defaultDinoPaint } from './dinosaurCatalog';
import { readDinosaurGarden } from './dinosaurStorage';

const species = 'christmas-dinosaur';
const loadToy = async () => {
    const file = readFileSync('public/dino-models/tyrannosaurus.glb');
    const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
    return { scene, toy: scene.getObjectByName('clay-toy') as T.Mesh };
};

it('keeps the gift out of the common fishing, hatching and daily gift pool, and playable in the garden', () => {
    expect(FISH_CATALOG.some(s => s.id === species)).toBe(false);
    expect(speciesById(species)?.name).toBe('圣诞小恐龙');
    expect(defaultDinoPaint(species)).toMatchObject({ body: '#f8fbff', accent: '#dbeaf8' });
    const user = { id: 'user', name: '我', kind: 'user' as const };
    const gift = finishChristmasDialogue(createFishingMarketState(1), 'aiven', user.name, +new Date(2026, 11, 25, 12));
    expect(sarExclusiveKeepsakes(gift)).toMatchObject([{ speciesId: species, npc: 'aiven', source: '2026 圣诞节', owned: 1 }]);
    const state = ensureDinosaurGarden(gift, user), id = gift.inventory[0].id;
    expect(state.dinosaurGarden!.toys[id]).toMatchObject({ speciesId: species, paint: defaultDinoPaint(species), name: '铃铛' });
    const placed = editDino(state, user, id, { pose: findGardenSpace(state, id) });
    const paint = { body: '#7caee0', accent: '#ffffff' };
    const painted = editDino(placed, user, id, { paint });
    expect(gardenResidents(painted).some(t => t.speciesId === species)).toBe(true);
    expect(readDinosaurGarden(JSON.parse(JSON.stringify(painted.dinosaurGarden))).toys[id]).toMatchObject({ paint, speciesId: species });
});

it('keeps the hat and scarf in one draw call, unpaintable, with a moving pom-pom', async () => {
    const { scene, toy } = await loadToy();
    const baseCount = toy.geometry.getAttribute('position').count;
    dressChristmasDinosaur(scene);
    const meshes: T.Mesh[] = [];
    scene.traverse(o => { if (o instanceof T.Mesh) meshes.push(o); });
    expect(meshes).toEqual([toy]);
    expect(toy.geometry.index!.count / 3).toBeLessThan(11000);
    const pos = toy.geometry.getAttribute('position'), uv = toy.geometry.getAttribute('uv');
    expect(pos.count).toBeGreaterThan(baseCount);
    expect(uv.array.slice(baseCount * 2).every(v => v === 0)).toBe(true);
    expect(toyNose(species)).toEqual(toyNose('tyrannosaurus'));
    prepareToyMotion(toy, species);
    const poses = toy.geometry.morphAttributes.position!;
    const [head] = poses;
    let pom = 0;
    for (let i = baseCount; i < pos.count; i++) {
        if (pos.getX(i) < -.25 && pos.getY(i) > 2.3 && head.getX(i) < -.2) pom++;
    }
    expect(pom).toBeGreaterThan(10);
    for (const attr of [...Object.values(toy.geometry.attributes), ...poses]) {
        expect(attr.array.every(Number.isFinite)).toBe(true);
    }
});

it('keeps the Halloween template separate and retains the original body paint masks', async () => {
    const { scene, toy } = await loadToy();
    const source = toy.geometry.getAttribute('uv').array.slice();
    dressHalloweenDinosaur(scene);
    expect(scene.getObjectByName('halloween-hat')).toBeDefined();
    const uv = toy.geometry.getAttribute('uv');
    expect(uv.array.every((n, i) => i % 2 && source[i-1] > 0 ? Math.abs(n + source[i-1] - 1) < 1e-6 : n === source[i])).toBe(true);
});
