import { endOf, partnerMotif, vacant, type InkEvent, type Sheet } from '../window/ink';
import { room, type Bounds } from '../window/glassView';
import { clamp, inks, type Motif, type XY } from '../window/stencils';
import { point, sketchTimeline } from './marks';
import { drawings } from './handDrawings.json';

function extent(paths: XY[][]) {
    const points = paths.flat();
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
    return { x: (l + r) / 2, y: (t + b) / 2, span: Math.max(r - l, b - t) };
}

// The crescent and rooftops in WindowLight show through the fog. Prefer
// dark sky, but give occupied glass a much higher cost than glare.
function glare({ x, y, size }: XY & { size: number }) {
    const moon = Math.hypot(x - 354 / 1080, y - 294 / 1080) < size / 2 + 64 / 1080;
    return (moon ? .45 : 0) + clamp(y - .34, 0, .25);
}

export function handSketch(sheet: Sheet, motif: Motif, side: number, bounds: Bounds, occupied = sheet, span = 1/3): InkEvent {
    const draft = drawings[motif];
    // Full-screen panes display only the centre crop of a square. Keep the
    // drawing proportional to the visible glass, including in landscape.
    const guide = Math.min(span, room(bounds) * .86);
    const slot = vacant(occupied, { x: .79, y: .21 }, guide / room(bounds), bounds, glare);
    const source = extent(draft.paths);
    // Use a single transform for all strokes, including overshoots beyond the
    // guide. A smaller gap also needs a narrower fingertip to preserve details.
    // Below a 440px pane, a constant 9px merges the snowman's eyes and smile.
    const tip = draft.width / Math.max(side * guide / draft.frame.size, 440);
    const scale = slot.size / Math.max(draft.frame.size, source.span + 1.5 * tip);
    // The actor lingers over a detailed drawing. Keep the editor's fast preview separate.
    const duration = Math.min(8000, 4600 + draft.paths.length * 200);
    const paths = sketchTimeline(draft.paths, duration).map(line => ({
        color: inks[0],
        points: line.map(p => ({
            ...point(slot.x + (p.x - source.x) * scale, slot.y + (p.y - source.y) * scale), t: p.t,
        })),
    }));
    return partnerMotif(sheet, motif, endOf(sheet), paths, tip * scale);
}
