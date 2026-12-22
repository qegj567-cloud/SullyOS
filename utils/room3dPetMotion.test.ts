import { describe, expect, it } from 'vitest';
import { Group } from 'three';
import { applyPetMotion } from '../apps/room3d/petMotion';
import catalog from '../public/room3d/catalog.json';

const walk = (phase: number) => ({ kind: 'wander', path: [[1, 1]], phase });

describe('living pet motion', () => {
  it('keeps the fish afloat, swivels its tail against the body and settles during sleep and carrying', () => {
    const fish = new Group(), tail = new Group();
    fish.add(tail);
    for (const phase of [.15, .38, .82, 1.5]) {
      applyPetMotion(fish, tail, 'pet_goldfish', walk(phase), true);
      expect(fish.position.y).toBeGreaterThan(.06);
      expect(fish.rotation.y * tail.rotation.y).toBeLessThan(0);
    }
    for (const kind of ['sleep', 'rest', 'carry']) {
      applyPetMotion(fish, tail, 'pet_goldfish', { kind, phase: .5, path: [] }, true);
      expect(fish.position.y).toBe(0);
      expect(tail.rotation.y).toBeCloseTo(0);
    }
  });

  it('compresses the star at touchdown and stretches it during lift, keeping its volume', () => {
    const body = new Group();
    const heights = [];
    for (let i = 1; i <= 60; i++) {
      applyPetMotion(body, undefined, 'pet_star_slime', walk(i / 60), true);
      const { x, y, z } = body.scale;
      expect(x * y * z).toBeCloseTo(.75 ** 3);
      if (y < .7) expect(body.position.y).toBe(0);
      heights.push(y);
    }
    expect(Math.min(...heights)).toBeLessThan(.66);
    expect(Math.max(...heights)).toBeGreaterThan(.83);
  });

  it('gives the fawn a high stride and the dinosaur a side-to-side step', () => {
    const fawn = new Group(), dino = new Group();
    applyPetMotion(fawn, undefined, 'pet_fawn', walk(.13), true);
    applyPetMotion(dino, undefined, 'pet_dino', walk(.13), true);
    expect(fawn.position.y).toBeGreaterThan(dino.position.y * 2);
    expect(dino.rotation.z).toBeGreaterThan(0);
    applyPetMotion(dino, undefined, 'pet_dino', walk(.64), true);
    expect(dino.rotation.z).toBeLessThan(0);
  });

  it('stops motion for every species when paused or reduced motion is enabled', () => {
    for (const asset of catalog.filter(a => 'petSpecies' in a)) {
      const visual = new Group(), tail = new Group();
      applyPetMotion(visual, tail, asset.id, walk(.14), true);
      applyPetMotion(visual, tail, asset.id, walk(.34), false);
      expect(visual.position.y, asset.id).toBe(asset.id === 'pet_goldfish' ? .105 : 0);
      expect(visual.scale.toArray(), asset.id).toEqual([.75, .75, .75]);
      expect(visual.quaternion.w, asset.id).toBe(1);
      expect(tail.rotation.y, asset.id).toBeCloseTo(0);
    }
  });
});
