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

// Actor drawings can follow the stroke being undone. Leave them in place
// and detach a legacy half stamp if it pointed at that stroke.
export function undoMine(drawing: Drawing): Drawing {
    const last = drawing.map(mark => mark.by).lastIndexOf('me');
    if (last < 0) return drawing;
    return drawing.filter((_, i) => i !== last).map((mark, i) =>
        i >= last && mark.style?.stamp && mark.style.targets.length
            ? { ...mark, style: { ...mark.style, targets: [] } } : mark);
}

// Sketchbook v1 records pen lifts, not timestamps. Use the editor's replay
// cadence, including a short lift for dots such as eyes.
export function sketchTimeline(paths: XY[][], duration = 2200): Pt[][] {
    let length = 0;
    const timed = paths.map(line => line.map((p, i) => {
        length += i === 0 ? .12 : dist(p, line[i - 1]);
        return { ...p, t: length };
    }));
    return timed.map(line => line.map(p => ({ ...p, t: Math.round(p.t / length * duration) })));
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
