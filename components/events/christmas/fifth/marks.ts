import { isSheet, type InkEvent, type Sheet } from '../window/ink';
import { asset, clamp, dist, inks, type Color, type Motif, type Pt, type XY } from '../window/stencils';

// A whole reply is one brush action, including all the times the hand lifts.
type Style = Pick<InkEvent, 'kind'|'width'|'mist'|'stamp'|'text'|'motif'|'targets'> & { colors: Color[] };
export type Mark = { by: 'me' | 'partner'; paths: XY[][]; style?: Style };
export type Drawing = Mark[];
export const strokeLimit = 72;
export const pointLimit = 512;

export function isDrawing(value: unknown): value is Drawing {
    if (!Array.isArray(value) || value.length > strokeLimit) return false;
    const valid = value.every(mark => {
        if (!mark || !['me', 'partner'].includes(mark.by) || !Array.isArray(mark.paths)
            || !mark.paths.length || mark.paths.length > 64) return false;
        if (mark.style !== undefined && (!mark.style || !Array.isArray(mark.style.colors)
            || mark.style.colors.length !== mark.paths.length)) return false;
        let total = 0;
        return mark.paths.every((path: unknown) => Array.isArray(path) && path.length > 0
            && (total += path.length) <= 1024
            && path.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)
                && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1));
    });
    // Legacy 3:4 sketches have no style metadata. Keep their old validation.
    return valid && (!hasMistPane(value) || isSheet(restoreSheet(value)));
}

export const hasMistPane = (drawing: Drawing) => drawing.some(mark => !!mark.style);

// The album needs the final shapes, not a timeline or a copy of undone writing.
// Preserve the old 3:4 pen proportions when resuming a legacy drawing.
export function restoreSheet(drawing: Drawing): Sheet {
    return drawing.map(({ by, paths, style }, layer) => {
        const id = 'p' + layer;
        const fallback = by === 'partner' ? inks[4] : inks[1];
        return {
            id, batch: id, source: 'live', layer, at: 0, by, triggeredBy: by,
            kind: style ? style.kind : 'pen', width: style ? style.width : .007,
            targets: style ? style.targets : [], mist: style?.mist, stamp: style?.stamp,
            text: style?.text, motif: style?.motif,
            paths: paths.map((path, i) => ({
                color: style ? style.colors[i] : fallback,
                points: path.map(p => ({ x: style ? p.x : .125 + .75 * p.x, y: p.y, t: 0 })),
            })),
        };
    });
}

export function recordMark(e: InkEvent): Mark {
    const { by, kind, width, mist, stamp, text, motif, targets, paths } = e;
    return {
        by, paths: paths.map(line => line.points.map(p => point(p.x, p.y))),
        style: { kind, width, mist, stamp, text, motif, targets, colors: paths.map(line => line.color) },
    };
}

const ornaments: Motif[] = ['雪人', '圣诞树', '流星', '牵手猫', '小屋', '雪花', '热可可', '月亮', '小鹿', '铃铛'];
const round = (v: number) => Math.min(1, Math.max(0, Math.round(v * 10000) / 10000));
export function point(x: number, y: number): XY {
    return { x: round(x), y: round(y) };
}

export const fingerWidth = (side: number) => clamp(12 / side, .003, .18);

// A new sketch uses the same fingertip as freehand writing. Ease off on small
// details so eyes and loops don't merge. Store the actual sweep, never restyle
// an existing drawing on load, undo or print.
export function fingerSketch(event: InkEvent, side: number): InkEvent {
    const stamp = event.stamp;
    const width = stamp?.right ? event.width : Math.min(fingerWidth(side), stamp ? .03 : event.width * 1.4);
    const phase = event.layer * 2.4;
    function sweep(points: Pt[]): Pt[] {
        if (stamp) return points; // Both halves must meet exactly, including older stamps.
        const path: Pt[] = [];
        // One gentle drift across the whole shape keeps shared endpoints joined.
        // Sample long straight edges too, keeping the timing of each pen lift.
        points.forEach((p, i) => {
            const a = points[i - 1] ?? p;
            const steps = Math.max(1, Math.ceil(dist(a, p) / .025));
            for (let j = 1; j <= steps; j++) {
                const x = a.x + (p.x - a.x) * j / steps;
                const y = a.y + (p.y - a.y) * j / steps;
                path.push({
                    ...point(x + width * .22 * Math.sin(phase + 19 * x + 32 * y),
                        y + width * .22 * Math.cos(phase + 28 * x - 18 * y)),
                    t: Math.round(a.t + (p.t - a.t) * j / steps),
                });
            }
        });
        return path;
    }
    return { ...event, mist: true, width, paths: event.paths.map(p => ({ color: inks[0], points: sweep(p.points) })) };
}

// Prefer empty glass near the player's last line over stamping in a fixed corner.
export function addCompanion(drawing: Drawing, w: number, h: number, name: string): Mark {
    const n = drawing.filter(m => m.by === 'partner').length;
    const seed = Array.from(name).reduce((s, c) => s + c.charCodeAt(0), 0);
    const { groups } = asset(ornaments[(seed + n) % ornaments.length]);
    const nearest = drawing.at(-1)?.paths.at(-1)?.at(-1) ?? { x: .44, y: .49 };
    const size = Math.min(w, h);
    const samples = drawing.flatMap(m => m.paths.flatMap(path => path.filter((_, i) => i % 3 === 0)));
    let best = -Infinity, x = .66, y = .4;
    for (let i = 0; i < 6; i++) {
        for (let j = 0; j < 6; j++) {
            const u = .15 + i * .14, v = .15 + j * .14;
            const dist = (p: XY) => Math.hypot((p.x - u) * w, (p.y - v) * h) / size;
            let space = .32;
            for (const p of samples) space = Math.min(space, dist(p));
            const score = space - .16 * Math.abs(dist(nearest) - .28) - .02 * Math.abs(.5 - v);
            if (score > best) { best = score; x = u; y = v; }
        }
    }
    const scale = Math.max(.15, Math.min(.31, best * 1.36)) * size / 100;
    return {
        by: 'partner',
        paths: groups.map(({ points }) => points.map(p => point(x + (p.x - 50) * scale / w, y + (p.y - 50) * scale / h))),
    };
}

export function paintMark(ctx: CanvasRenderingContext2D, mark: Mark, w: number, h: number, progress = 1) {
    const warm = mark.by === 'partner';
    const scale = Math.min(w, h) / 350;
    const width = (warm ? 2 : 3.2) * Math.min(2, Math.max(.7, scale));
    let remaining = Math.ceil(progress * mark.paths.reduce((n, path) => n + path.length, 0));
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath();
    for (const path of mark.paths) {
        if (remaining <= 0) break;
        const first = path[0];
        ctx.moveTo(first.x * w, first.y * h);
        ctx.lineTo(first.x * w + .01, first.y * h);
        for (let i = 1; i < path.length && i < remaining; i++) ctx.lineTo(path[i].x * w, path[i].y * h);
        remaining -= path.length;
    }
    ctx.lineWidth = width + 3;
    ctx.strokeStyle = '#0a1b385e';
    ctx.stroke();
    ctx.lineWidth = width;
    ctx.strokeStyle = warm ? '#ffe9aa' : '#f0fcff';
    ctx.shadowColor = warm ? '#ffbf59' : '#93dbff';
    ctx.shadowBlur = width * 3;
    ctx.stroke();
    ctx.restore();
}
