// A model supplies only numeric pencil strokes. Both the SVG and the picture sent
// to other players are built from the same bounded list of points.
export type PencilPoint = [number, number];
export type PencilStroke = PencilPoint[];
export type PencilDrawing = PencilStroke[];

const INK = '#303137';
const PAPER = '#fffaf0';
const WIDTH = 2;
const PIXELS = 320;
export const PENCIL_FORMAT = '画布 100×100，左上为 [0,0]。只用有点抖的折线手绘，每笔用 2～24 个坐标点。不要文字、字母、数字、图标或 SVG 代码。只输出 JSON {"strokes":[[[12,30],[17,28],[22,29]],...]}，把示例坐标换成你的画。';

export function readPencilStrokes(value: unknown, limit = 14): PencilDrawing {
    if (!Array.isArray(value)) return [];
    const result: PencilDrawing = [];
    for (const candidate of value.slice(0, limit)) {
        if (!Array.isArray(candidate)) continue;
        const line: PencilStroke = [];
        for (const point of candidate.slice(0, 24)) {
            if (!Array.isArray(point) || point.length !== 2 || !point.every(n => typeof n === 'number' && Number.isFinite(n))) continue;
            const bounded = (n: number) => Math.round(Math.max(2, Math.min(98, n)) * 10) / 10;
            const next: PencilPoint = [bounded(point[0]), bounded(point[1])];
            const previous = line[line.length - 1];
            if (!previous || next[0] !== previous[0] || next[1] !== previous[1]) line.push(next);
        }
        if (line.length >= 2) result.push(line);
    }
    return result;
}

export function sketchToSvg(drawing: PencilDrawing): string {
    const lines = readPencilStrokes(drawing, 16).map(stroke =>
        '<polyline points="' + stroke.map(point => point.join(',')).join(' ') + '"/>');
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="320" height="320" style="max-width:100%;height:auto;display:block" role="img" aria-label="本轮手绘草图">' +
        '<rect width="100" height="100" fill="' + PAPER + '"/><g fill="none" stroke="' + INK + '" stroke-width="' + WIDTH + '" stroke-linecap="round" stroke-linejoin="round">' +
        lines.join('') + '</g></svg>';
}

export function sketchToPng(drawing: PencilDrawing): string {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = PIXELS;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法生成草图图片，请重新打开游戏后重试。');
    context.scale(PIXELS / 100, PIXELS / 100);
    context.fillStyle = PAPER;
    context.fillRect(0, 0, 100, 100);
    context.strokeStyle = INK;
    context.lineWidth = WIDTH;
    context.lineJoin = context.lineCap = 'round';
    for (const [first, ...rest] of readPencilStrokes(drawing, 16)) {
        context.beginPath();
        context.moveTo(...first);
        rest.forEach(point => context.lineTo(...point));
        context.stroke();
    }
    return canvas.toDataURL('image/png');
}
