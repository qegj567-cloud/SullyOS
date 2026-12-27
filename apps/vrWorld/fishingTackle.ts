import { fishingArcWidth, simpleFishingShadow, type FishingGameState } from '../../utils/vrWorld/fishingGame';

type Pen = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

function rod(c: Pen, w: number, h: number, x: number, y: number, lift: number) {
    const length = Math.min(w * .36, h * .43, 210);
    const tx = w - length * .78, ty = h - length * (1.04 + lift * .23);
    c.save();
    c.lineWidth = 1;
    c.strokeStyle = '#f5f2d89c';
    c.beginPath(); c.moveTo(tx, ty);
    c.quadraticCurveTo((x + tx) / 2, (y + ty) / 2 + 14 * (1 - lift), x, y); c.stroke();
    c.translate(tx, ty);
    c.rotate(-Math.atan2(w - tx, h - ty));
    const distance = Math.hypot(w - tx, h - ty);
    c.scale(distance / 180, distance / 180);
    c.fillStyle = '#874b33'; c.lineWidth = 1.6; c.strokeStyle = '#10202e';
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(15, 42, 8, 188);
    c.lineTo(-8, 188); c.quadraticCurveTo(10, 42, 0, 0); c.fill(); c.stroke();
    c.strokeStyle = '#f7bb75'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(11, 42, -5, 180); c.stroke();
    for (const [x, y, size] of [[0, 1, 1], [6, 37, 2], [7, 87, 3], [4, 139, 4]]) {
        c.strokeStyle = '#f2d5a4'; c.beginPath(); c.arc(x - size * 2, y, size, 0, TAU); c.stroke();
        c.fillStyle = '#182836'; c.fillRect(x - size * 1.5, y, size * 3.2, size * 3);
        c.fillStyle = '#f4bf7e'; c.fillRect(x - size * 1.5, y + size, size * 3.2, size * .7);
    }
    c.restore();
}

function float(c: Pen, x: number, y: number, t: number, onWater: boolean) {
    c.save(); c.translate(x, y);
    if (onWater) {
        c.lineWidth = 1;
        for (let i = 0; i < 3; i++) {
            const p = (t * .34 + i / 3) % 1;
            c.strokeStyle = '#c5f5ff'; c.globalAlpha = (1 - p) * .62;
            c.beginPath(); c.ellipse(0, 5, 7 + p * 50, 2 + p * 13, 0, 0, TAU); c.stroke();
        }
        c.globalAlpha = 1;
        c.fillStyle = '#ffc48260'; c.fillRect(-2, 10, 5, 2); c.fillRect(-1, 14, 4, 1);
        c.translate(0, Math.sin(t * 2.5) * 1.25);
    }
    c.rotate(.13);
    c.fillStyle = '#ffc887'; c.fillRect(-1, -20, 2, 20);
    c.fillStyle = '#ff6545'; c.fillRect(-1.5, -21, 3, 6);
    c.beginPath(); c.ellipse(0, -2, 5, 9, 0, 0, TAU);
    c.lineWidth = 1.5; c.strokeStyle = '#52242c'; c.stroke();
    c.fillStyle = '#fff6d1'; c.fill(); c.clip();
    c.fillStyle = '#f25935'; c.fillRect(-6, -13, 12, 10);
    c.fillStyle = '#fff8dc'; c.fillRect(-3, -8, 1.5, 4);
    c.restore();
}

function track(c: Pen, s: FishingGameState, r: number) {
    c.fillStyle = '#0b21379c'; c.lineWidth = 2; c.strokeStyle = '#bbebe960';
    c.beginPath(); c.arc(0, 0, r, 0, TAU); c.stroke(); c.fill();
    const arc = fishingArcWidth(s);
    c.lineCap = 'round'; c.lineWidth = 11; c.strokeStyle = '#80edd9';
    c.beginPath(); c.arc(0, 0, r, s.playerAngle - arc, s.playerAngle + arc); c.stroke();
    c.save();
    c.rotate(s.fishAngle); c.translate(r, 0); c.rotate(Math.PI / 2);
    c.fillStyle = '#ffdfa4'; c.strokeStyle = '#24334a'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-7, 0); c.quadraticCurveTo(3, -11, 12, 0);
    c.quadraticCurveTo(3, 11, -7, 0); c.lineTo(-14, 6); c.lineTo(-14, -6); c.closePath(); c.stroke(); c.fill();
    c.fillStyle = '#16283c'; c.beginPath(); c.arc(6, -1, 1.2, 0, TAU); c.fill(); c.restore();
    c.strokeStyle = '#ffe0a9'; c.lineWidth = 2.5;
    c.beginPath(); c.arc(0, 0, 33, -Math.PI / 2, -Math.PI / 2 + s.progress * TAU); c.stroke();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff6e1'; c.font = '21px Georgia,serif';
    c.fillText(Math.round(s.progress * 100) + '%', 0, 1);
}

/** Coordinates are relative to the water, excluding the sky and distant shore. */
export function drawTackle(c: Pen, w: number, h: number, s: FishingGameState, t: number) {
    if (s.phase === 'escaped' || s.phase === 'caught') return;
    const cast = s.simpleCast;
    const idle = s.phase === 'idle';
    if (!cast && s.phase === 'hooked') {
        c.translate(w / 2, h * .48);
        track(c, s, Math.min(w * .28, h * .36, 130));
        return;
    }
    if (cast) {
        const shadow = simpleFishingShadow(s.elapsed);
        if (idle ? shadow.visible : s.phase === 'waiting' && s.elapsed < 2.8) {
            const approach = Math.min(1, s.elapsed / 2.6);
            const fx = idle ? shadow.x : cast.fishX + (cast.castX - cast.fishX) * approach;
            const fy = idle ? shadow.y : cast.fishY + (cast.castY - cast.fishY) * approach;
            c.save(); c.translate(fx * w, fy * h);
            c.rotate(Math.sin(s.elapsed * .7) * .35);
            c.fillStyle = '#061929be'; c.strokeStyle = '#8dd4e363'; c.lineWidth = 1;
            c.beginPath(); c.moveTo(-16, 0); c.quadraticCurveTo(9, -18, 25, 0);
            c.quadraticCurveTo(9, 18, -16, 0);
            const tail = Math.sin(s.elapsed * 5) * 4;
            c.lineTo(-32, -10 + tail); c.lineTo(-29, tail); c.lineTo(-32, 10 + tail); c.closePath();
            c.stroke(); c.fill(); c.restore();
        }
        if (idle) return;
    }
    const flight = s.phase === 'waiting' ? Math.min(1, s.elapsed / (cast ? .7 : .48)) : 1;
    const reel = s.phase === 'hooked' ? Math.min(1, s.elapsed / .9) : 0;
    const x = (.85 + ((cast?.castX ?? .5) - .85) * flight) * w;
    const y = (1.1 + ((cast?.castY ?? .48) - 1.1) * flight - Math.sin(flight * Math.PI) * .22 - reel * .7) * h;
    rod(c, w, h, x, y, 1 - flight + reel);
    float(c, x, y, t, flight === 1 && reel === 0);
}
