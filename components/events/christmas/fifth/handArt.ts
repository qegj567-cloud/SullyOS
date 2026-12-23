import { endOf, partnerMistText, partnerMotif, vacant, type InkEvent, type Sheet } from '../window/ink';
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

const cleanName = (value: string) => Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, 10).join('');

/**
 * Character finger-writes "{charName} ♥ {userName}" on the fogged window glass.
 * Prefers the dark starry upper-center sky so the wiped handwritten letters and
 * hand-drawn heart stand out clearly without overlapping player strokes or the moon.
 */
export function handSignature(
    sheet: Sheet,
    charName: string,
    userName: string,
    bounds: Bounds,
    occupied = sheet,
): InkEvent | undefined {
    const c = cleanName(charName);
    if (!c) return undefined;
    const u = cleanName(userName) || '你';
    const text = `${c} ♥ ${u}`;
    const weight = Array.from(text).reduce(
        (sum, ch) => sum + (ch === '♥' ? 1.35 : ch === ' ' ? 0.15 : /[\u0020-\u007e]/.test(ch) ? 0.62 : 1.02),
        0,
    );
    const span = Math.max(0.16, bounds.right - bounds.left);
    const width = clamp((span * 0.72) / Math.max(2.6, weight), 0.020, 0.052);
    const halfW = Math.min(span * 0.44, (weight * width) / 2);
    const textBounds: Bounds = {
        left: clamp(bounds.left + halfW, 0.04, 0.48),
        right: clamp(bounds.right - halfW, 0.52, 0.96),
        top: clamp(bounds.top + width * 1.1, 0.08, 0.45),
        bottom: clamp(bounds.bottom - width * 1.1, 0.55, 0.92),
    };
    const slot = vacant(occupied, { x: 0.5, y: 0.34 }, clamp(width * 2.2 / room(textBounds), 0.14, 0.3), textBounds, glare);
    const anchor = {
        x: clamp(slot.x, textBounds.left, textBounds.right),
        y: clamp(slot.y, textBounds.top, textBounds.bottom),
    };
    const duration = Math.round(clamp(2500 + Array.from(c + u).length * 220, 2900, 4800));
    return partnerMistText(sheet, text, anchor, width, endOf(sheet), duration);
}
