import { describe, expect, it } from 'vitest';
import { arrange, coverSize, fullFrame, initialView, maxZoom, transformView } from '../../apps/vrWorld/christmasPhotoLayout';

describe('Christmas photo framing', () => {
    const room = coverSize(1348, 2439);

    it('opens with the star and the tree in frame, and pans the full height even at minimum zoom', () => {
        const view = initialView('sar', room);
        const y = (pixel: number) => 50 + view.y + (pixel / 2439 - .5) * room.height * view.zoom;
        expect(y(480)).toBeGreaterThan(0);
        expect(y(920)).toBeLessThan(100);
        const edge = (room.height - 100) / 2;
        expect(transformView(fullFrame, room, 1, undefined, {x: 10, y: 500})).toEqual({ x: 0, y: edge, zoom: 1 });
        expect(transformView(fullFrame, room, .3, undefined, {x: 0, y: -500}).y).toBe(-edge);
    });

    it('keeps the image point between moving fingers and limits overscroll at both edges', () => {
        const from = { x: 10, y: -15 }, to = { x: 15, y: -20 };
        const view = transformView(fullFrame, room, 2, from, to);
        expect(view).toEqual({ x: -5, y: 10, zoom: 2 });
        expect(transformView(view, room, 1, to, from)).toEqual(fullFrame);
        expect(transformView(fullFrame, room, 99).zoom).toBe(maxZoom);
        expect(transformView(fullFrame, coverSize(1920, 900), 1, undefined, {x: -90, y: 90}))
            .toEqual({ x: -30, y: 0, zoom: 1 });
    });

    it('never enlarges the existing cast as friends join, including the switch to two rows', () => {
        let last = 1;
        for (let n = 3; n <= 10; n++) {
            const group = arrange(Array.from({ length: n }, (_, i) => ({
                x: 0, y: 0, scale: 1, flip: false, id: String(i),
            })));
            for (const p of group) expect(p.scale).toBeLessThanOrEqual(last);
            if (n === 6) expect(group[0].scale).toBe(last);
            expect(group.filter(p => p.y < 80)).toHaveLength(n <= 5 ? 0 : Math.floor(n / 2));
            last = group[0].scale;
        }
    });
});
