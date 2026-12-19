// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const studio = resolve('public/like520/vector-studio');
const load = (name: string) => import(resolve(studio, 'motions', name + '.js').replaceAll('\\', '/'));
const { measureBody } = await load('rig');
const { poses } = await load('poses');
const figures = { bodies: JSON.parse(readFileSync(resolve(studio, 'pieces/bodies.json'), 'utf8')) };
const at = (id: string) => poses.find((p: { id: string }) => p.id === id).at;

it.each(['01', '02'])('%s 举起时双手在额头两侧，松手后沿两颊下落到各自手腕', body => {
    const L = measureBody(figures, body);
    const { crown, chin } = L;
    const lm = { crown, chin, armL: { ...L.armL, tip: L.armL.distal }, armR: { ...L.armR, tip: L.armR.distal } };
    const raised = at('lift')(0, L);
    const hands = raised.grip(lm);
    expect(hands[0][0]).toBeLessThan(crown[0]);
    expect(hands[1][0]).toBeGreaterThan(crown[0]);
    const land = at('land');
    expect(land(0, L).grip(lm)).toEqual(hands);
    for (const side of [0, 1]) {
        let [x, y] = hands[side];
        expect(y).toBeGreaterThan(crown[1]);
        expect(y).toBeLessThan(crown[1] + (chin[1] - crown[1]) * .4);
        for (let ms = 10; ms <= 320; ms += 10) {
            const [nextX, nextY] = land(ms / 1000, L).grip(lm)[side];
            expect(nextY).toBeGreaterThan(y);
            expect(Math.hypot(x - nextX, y - nextY)).toBeLessThan(13);
            if (nextY >= chin[1] - 60 && nextY < chin[1]) expect(Math.abs(nextX - chin[0])).toBeGreaterThan(70);
            x = nextX;
            y = nextY;
        }
        const arm = side ? lm.armR : lm.armL;
        expect(x).toBeCloseTo(arm.wrist[0] + .4 * (arm.tip[0] - arm.wrist[0]));
        expect(y).toBeCloseTo(arm.wrist[1] + .4 * (arm.tip[1] - arm.wrist[1]));
    }
    expect(land(.32, L).pawLift).toBe(0);
    expect(land(.8, L).pawLift).toBe(0);
});
