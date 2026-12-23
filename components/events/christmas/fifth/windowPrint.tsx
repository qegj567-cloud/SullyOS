import React, { useLayoutEffect, useRef } from 'react';
import { startSize, textWidth, printFont } from '../window/ink';
import { paintHandTextTrace } from '../window/mist';
import { frostBase, paintPane } from '../window/studio';
import { windowLight } from '../window/WindowLight';
import { hasMistPane, paintMark, restoreSheet, type Drawing } from './marks';

// The same transparent film is used for the countdown and the fireworks.
// Paint the eraser last in each stroke sequence, so old marks stay erased.
export function traceCanvas(drawing: Drawing, size = 360) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const mark of restoreSheet(drawing)) {
        ctx.globalCompositeOperation = mark.kind === 'erase' ? 'destination-out' : 'source-over';
        ctx.lineWidth = size * (mark.mist ? Math.min(mark.width, .012) : mark.width);
        for (const { points, color } of mark.paths) {
            ctx.strokeStyle = ctx.fillStyle = mark.mist ? '#d0e8ef' : color;
            const x = points[0].x * size, y = points[0].y * size;
            if (mark.kind === 'text') {
                if (mark.mist) {
                    paintHandTextTrace(ctx, mark.text || '', points[0], mark.width, size);
                    continue;
                }
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.font = '600 ' + Math.round(mark.width * size) + 'px ' + printFont;
                ctx.fillText(mark.text || '', x, y, textWidth(mark) * size);
                continue;
            }
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + .01, y);
            for (const p of points) ctx.lineTo(p.x * size, p.y * size);
            ctx.stroke();
        }
    }
    return canvas;
}

export function WindowPrint({ drawing, countdown = false }: { drawing: Drawing; countdown?: boolean }) {
    const surface = useRef<HTMLCanvasElement>(null);
    const square = hasMistPane(drawing);
    useLayoutEffect(() => {
        const c = surface.current!, ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        if (!square) {
            for (const mark of drawing) paintMark(ctx, mark, c.width, c.height);
        } else if (countdown) {
            ctx.shadowColor = '#92bcf9';
            ctx.shadowBlur = 12;
            ctx.drawImage(traceCanvas(drawing, c.width), 0, 0);
        } else {
            paintPane(c, frostBase(false), restoreSheet(drawing), Infinity);
            ctx.save();
            ctx.globalCompositeOperation = 'destination-over';
            ctx.drawImage(windowLight(), 0, 0);
            ctx.restore();
        }
    }, [drawing, square, countdown]);
    return <canvas ref={surface} width={square ? startSize : 720} height={square ? startSize : 960}
        className={countdown ? 'fv5-glass' + (square ? ' fv5-square' : '') : 'fv5-print'}
        aria-label="留下的窗画" role="img" />;
}
