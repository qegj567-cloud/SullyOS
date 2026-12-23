import { handFont, startSize as side } from './ink';
import { windowLight } from './WindowLight';
import { clamp, type Pt, type XY } from './stencils';

// The only cached bitmaps are the untouched window and a fingertip. No personal
// marks are baked into either. A hole in the mist exposes the actual street.
const veils:Partial<Record<'outside'|'inside',HTMLCanvasElement>>={};
function square(size:number) {
    const out=document.createElement('canvas');
    out.width=out.height=size;
    return out;
}

export function frostBase(outside:boolean) {
    const key=outside?'outside':'inside';
    const existing=veils[key];
    if(existing) return existing;
    const veil=square(side), c=veil.getContext('2d')!;
    // Diffuse the window light through water. Downsampling also works on
    // WebKit versions without CanvasRenderingContext2D.filter.
    const reduced=square(outside?38:52), blur=reduced.getContext('2d')!;
    blur.imageSmoothingQuality='high';
    blur.drawImage(windowLight(),0,0,reduced.width,reduced.height);
    c.imageSmoothingQuality='high';
    c.drawImage(reduced,0,0,side,side);
    c.globalAlpha=outside?.064:.11;
    c.drawImage(windowLight(),0,0);
    c.globalAlpha=1;
    let a=24731;
    const rnd=()=>((a=Math.imul(1664525,a)+1013904223>>>0)/4294967296);
    const glow=(x:number,y:number,r:number,tint:string,spread=0)=>{
        const g=c.createRadialGradient(x,y,r*spread,x,y,r);
        g.addColorStop(0,tint);g.addColorStop(1,tint.slice(0,7)+'00');
        c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);
    };
    const ice=c.createLinearGradient(150,0,330,side);
    ice.addColorStop(0,'#abcafa');ice.addColorStop(.48,'#eff8ff');
    ice.addColorStop(.74,'#d7e7fa');ice.addColorStop(1,'#a0c3ee');
    c.fillStyle=ice;c.globalAlpha=outside?.64:.59;c.fillRect(0,0,side,side);c.globalAlpha=1;
    const edge=c.createRadialGradient(530,515,324,535,525,742);
    edge.addColorStop(0,'#eaf8ff00');edge.addColorStop(.78,'#e2f3ff62');edge.addColorStop(1,'#f1fbffd4');
    c.fillStyle=edge;c.fillRect(0,0,side,side);

    // Vary the density in drifting patches, with a warmer gap by the lamps.
    for(let i=0;i<135;i++) {
        const x=rnd()*side, y=rnd()*side;
        c.save();c.translate(x,y);c.scale(1,.42+rnd()*.76);
        glow(0,0,60+rnd()*190,i%3?'#f2faff24':'#557dc619');c.restore();
    }
    glow(354,294,148,'#fff6dca8');
    glow(523,461,248,'#f7faff57');
    for(const [x,y] of [[289,809],[832,866],[737,522],[377,634],[686,660],[516,681]]){
        glow(x,y,155,'#ffad535b');
        glow(x,y,45,'#ffdda2b0');
        glow(x,y,18,'#fff5cfdf',.58);
    }
    for(let i=0;i<31;i++){
        const x=rnd()*side, y=637+Math.abs(x-540)*.24+(rnd()-.5)*175;
        glow(x,y,5+rnd()**2*27,i%3?'#ffe7b273':'#fffbec70',.7);
    }
    for(let i=0;i<92;i++){
        const x=rnd()*side,y=rnd()*side;
        if(x>162&&x<918&&y>120&&y<931&&i%3)continue;
        glow(x,y,rnd()**2*38+4,'#ffffff4f',.58);
    }

    // A fine, fixed bloom of condensation. The highlights belong to the
    // moisture itself, so even the tiny beads vanish when you rub them.
    const pixels=c.getImageData(0,0,side,side);
    for(let i=0;i<pixels.data.length;i+=4) {
        const v=(rnd()+rnd()-1)*10;
        for(let k=0;k<3;k++) pixels.data[i+k]+=v;
    }
    c.putImageData(pixels,0,0);
    const scatter=(x:number,y:number,r:number)=>{
        const g=c.createLinearGradient(x,y-r,x,y+r);
        g.addColorStop(0,'#2544789c');g.addColorStop(.52,'#829bcd21');g.addColorStop(1,'#faffffed');
        c.fillStyle=g;c.beginPath();c.ellipse(x,y,r*.92,r,0,0,Math.PI*2);c.fill();
        c.fillStyle='#ffffffcf';c.beginPath();c.arc(x-r*.31,y-r*.39,r*.21,0,Math.PI*2);c.fill();
    };
    for(let i=0;i<1780;i++){
        const x=rnd()*side,y=rnd()*side;
        const border=Math.min(x,y,side-x,side-y);
        const r=.6+rnd()**7*(border<124?7.4:5.8);
        scatter(x,y,r);
        if(r>4) scatter(x+5+rnd()*6,y-5-rnd()*11,r*.34);
        if(r>5.5) scatter(x-7-rnd()*8,y+7+rnd()*11,r*.5);
    }
    veils[key]=veil;
    return veil;
}

let pad:HTMLCanvasElement|undefined;
function fingertip() {
    if(pad) return pad;
    const img=square(128),c=img.getContext('2d')!;
    const pixels=c.createImageData(128,128);
    for(let y=0;y<128;y++)for(let x=0;x<128;x++) {
        const u=(x-63.5)/63, v=(y-63.5)/63;
        const distance=Math.hypot(u,v);
        const grain=Math.sin(47*x+29*y+17*x*y);
        const d=clamp((distance-.23+grain*.057)/.77);
        pixels.data[(y*128+x)*4+3]=249*(1-d*d*(3-2*d));
    }
    c.putImageData(pixels,0,0);
    return pad=img;
}

// Space the soft dabs by distance travelled, not by pointermove frequency.
// This gives taps a damp rim and makes the same sweep look alike at 30 or
// 120 Hz. Crossing the same spot again lifts the remaining mist.
export function wipe(c:CanvasRenderingContext2D,points:Pt[],width:number) {
    if(!points.length)return;
    const tip=fingertip();
    const diameter=clamp(width,.003,.25)*side;
    const step=Math.max(1,diameter*.19);
    const dab=(x:number,y:number)=>{
        const r=diameter*(.67+.032*Math.sin(x*.031+y*.016)+.024*Math.cos(y*.045-x*.04));
        c.drawImage(tip,x-r,y-r,2*r,2*r);
    };
    c.save();
    c.globalCompositeOperation='destination-out';
    let x=points[0].x*side,y=points[0].y*side,offset=step;
    dab(x,y);
    for(let i=1;i<points.length;i++){
        const u=points[i].x*side,v=points[i].y*side;
        const length=Math.hypot(u-x,v-y);
        while(offset<=length && length>0) {
            dab(x+(u-x)*offset/length,y+(v-y)*offset/length);
            offset+=step;
        }
        offset-=length;
        x=u;y=v;
    }
    if(offset<step*.65) dab(x,y);
    c.restore();
}

type HandItem = { kind: 'char'; ch: string; adv: number; x: number; dy: number; rot: number }
    | { kind: 'heart'; adv: number; x: number };

const HAND_TILT = -0.058;

function sampleCubic(p0: XY, c1: XY, c2: XY, p3: XY, steps = 18): XY[] {
    const pts: XY[] = [];
    for (let i = 0; i <= steps; i++) {
        const u = i / steps, m = 1 - u;
        pts.push({
            x: m * m * m * p0.x + 3 * m * m * u * c1.x + 3 * m * u * u * c2.x + u * u * u * p3.x,
            y: m * m * m * p0.y + 3 * m * m * u * c1.y + 3 * m * u * u * c2.y + u * u * u * p3.y,
        });
    }
    return pts;
}

function heartCurves(r: number): [XY[], XY[]] {
    const left = sampleCubic(
        { x: 0, y: -0.3 * r },
        { x: -0.52 * r, y: -0.96 * r },
        { x: -1.18 * r, y: -0.06 * r },
        { x: 0.04 * r, y: 0.86 * r },
    );
    const right = sampleCubic(
        { x: -0.04 * r, y: -0.34 * r },
        { x: 0.58 * r, y: -1.04 * r },
        { x: 1.22 * r, y: -0.08 * r },
        { x: -0.02 * r, y: 0.88 * r },
    );
    return [left, right];
}

function measureGlyph(ch: string, px: number, ctx?: CanvasRenderingContext2D): number {
    if (ctx) {
        const w = ctx.measureText(ch).width;
        if (Number.isFinite(w) && w > 0) return Math.max(px * 0.34, w * 1.03);
    }
    return /[\u0020-\u007e]/.test(ch) ? px * 0.58 : px * 0.96;
}

function layoutHandText(text: string, px: number, ctx?: CanvasRenderingContext2D) {
    const heartAt = text.indexOf('♥');
    const raw: Array<{ kind: 'char'; ch: string } | { kind: 'heart' }> = [];
    if (heartAt >= 0) {
        for (const ch of Array.from(text.slice(0, heartAt).trim())) raw.push({ kind: 'char', ch });
        raw.push({ kind: 'heart' });
        for (const ch of Array.from(text.slice(heartAt + 1).trim())) raw.push({ kind: 'char', ch });
    } else {
        for (const ch of Array.from(text.trim())) raw.push({ kind: 'char', ch });
    }
    const items: HandItem[] = [];
    let cursor = 0;
    const gap = px * 0.045;
    raw.forEach((entry, i) => {
        if (entry.kind === 'heart') {
            const pad = px * 0.16;
            const adv = px * 1.04;
            cursor += pad;
            items.push({ kind: 'heart', adv, x: cursor + adv / 2 });
            cursor += adv + pad;
            return;
        }
        const adv = measureGlyph(entry.ch, px, ctx);
        const seed = (entry.ch.charCodeAt(0) * 37 + (i + 1) * 19) >>> 0;
        const dy = ((seed % 7) - 3) * px * 0.024;
        const rot = (((seed >> 3) % 9) - 4) * 0.014;
        items.push({ kind: 'char', ch: entry.ch, adv, x: cursor + adv / 2, dy, rot });
        cursor += adv + gap;
    });
    const totalW = Math.max(1, cursor - (raw.at(-1)?.kind === 'char' ? gap : 0));
    const maxW = side * 0.86;
    const fit = totalW > maxW ? maxW / totalW : 1;
    const offset = -totalW / 2;
    for (const item of items) item.x = (item.x + offset) * fit;
    return { items, fit, totalW: totalW * fit };
}

function localToCanvas(center: XY, lx: number, ly: number, canvasSize: number): XY {
    const cos = Math.cos(HAND_TILT), sin = Math.sin(HAND_TILT);
    return {
        x: center.x * canvasSize + lx * cos - ly * sin,
        y: center.y * canvasSize + lx * sin + ly * cos,
    };
}

/**
 * Wipes a finger-handwritten "{charName} ♥ {userName}" signature out of the frost layer.
 * Characters use italic KaiTi/cursive with per-glyph organic wobble and soft multi-pass
 * destination-out fingertip edges; the heart is wiped directly with the granular fingertip pad.
 */
export function wipeHandText(
    c: CanvasRenderingContext2D,
    text: string,
    center: XY,
    width: number,
    progress = 1,
) {
    if (!text.trim() || progress <= 0) return;
    const basePx = clamp(width, 0.015, 0.12) * side;
    c.save();
    c.font = `italic 500 ${Math.round(basePx)}px ${handFont}`;
    const { items, fit } = layoutHandText(text, basePx, c);
    if (!items.length) { c.restore(); return; }
    const px = basePx * fit;
    c.font = `italic 500 ${Math.round(px)}px ${handFont}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = c.lineCap = 'round';

    const weights = items.map(it => it.kind === 'heart' ? 2.4 : 1);
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let cursor = 0;

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const w = weights[i] / totalWeight;
        const localP = clamp((progress - cursor) / w);
        cursor += w;
        if (localP <= 0) break;

        if (item.kind === 'heart') {
            const [left, right] = heartCurves(px * 0.43);
            const toNorm = (pts: XY[]): Pt[] => pts.map(p => {
                const pos = localToCanvas(center, item.x + p.x, p.y - px * 0.03, side);
                return { x: clamp(pos.x / side), y: clamp(pos.y / side), t: 0 };
            });
            const strokeW = clamp(width * fit * 0.145, 0.004, 0.014);
            const pLeft = clamp(localP * 2);
            const pRight = clamp((localP - 0.5) * 2);
            if (pLeft > 0) {
                const slice = left.slice(0, Math.max(2, Math.ceil(left.length * pLeft)));
                wipe(c, toNorm(slice), strokeW);
            }
            if (pRight > 0) {
                const slice = right.slice(0, Math.max(2, Math.ceil(right.length * pRight)));
                wipe(c, toNorm(slice), strokeW);
            }
            continue;
        }

        const pos = localToCanvas(center, item.x, item.dy * fit, side);
        c.save();
        c.translate(pos.x, pos.y);
        c.rotate(HAND_TILT + item.rot);
        if (localP < 1) {
            const boxW = item.adv * fit * 1.45;
            c.beginPath();
            c.rect(-boxW / 2, -px * 0.9, boxW * localP, px * 1.8);
            c.clip();
        }
        c.globalCompositeOperation = 'destination-out';
        c.strokeStyle = c.fillStyle = '#000';
        // Soft damp halo around fingertip
        c.globalAlpha = 0.22;
        c.lineWidth = px * 0.17;
        c.strokeText(item.ch, 0, 0);
        // Plump rounded finger track
        c.globalAlpha = 0.72;
        c.lineWidth = px * 0.085;
        c.strokeText(item.ch, 0, 0);
        // Clear glass core exposing the starry night sky
        c.globalAlpha = 0.92;
        c.fillText(item.ch, 0, 0);
        c.restore();
    }
    c.restore();
}

/**
 * Draws the same handwritten "{charName} ♥ {userName}" onto the transparent glow/fireworks
 * trace canvas so it glows softly during countdown and lifts into midnight firework sparks.
 */
export function paintHandTextTrace(
    c: CanvasRenderingContext2D,
    text: string,
    center: XY,
    width: number,
    canvasSize: number,
) {
    if (!text.trim()) return;
    const basePx = clamp(width, 0.015, 0.12) * canvasSize;
    c.save();
    c.font = `italic 500 ${Math.round(basePx)}px ${handFont}`;
    const { items, fit } = layoutHandText(text, basePx * (side / canvasSize), c);
    if (!items.length) { c.restore(); return; }
    const scaleBack = canvasSize / side;
    const px = basePx * fit;
    c.font = `italic 500 ${Math.round(px)}px ${handFont}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = c.lineCap = 'round';

    for (const item of items) {
        if (item.kind === 'heart') {
            const [left, right] = heartCurves(px * 0.43);
            c.save();
            c.strokeStyle = '#ffdfba';
            c.lineWidth = Math.max(1.4, px * 0.095);
            for (const curve of [left, right]) {
                c.beginPath();
                curve.forEach((pt, idx) => {
                    const pos = localToCanvas(center, item.x * scaleBack + pt.x, pt.y - px * 0.03, canvasSize);
                    if (idx === 0) c.moveTo(pos.x, pos.y);
                    else c.lineTo(pos.x, pos.y);
                });
                c.stroke();
            }
            c.restore();
            continue;
        }
        const pos = localToCanvas(center, item.x * scaleBack, item.dy * fit * scaleBack, canvasSize);
        c.save();
        c.translate(pos.x, pos.y);
        c.rotate(HAND_TILT + item.rot);
        c.fillStyle = c.strokeStyle = '#d4edf7';
        c.lineWidth = Math.max(1, px * 0.045);
        c.strokeText(item.ch, 0, 0);
        c.fillText(item.ch, 0, 0);
        c.restore();
    }
    c.restore();
}

/** Normalized fingertip position for the glowing light indicator while writing "{charName} ♥ {userName}". */
export function handTextTipPoint(text: string, center: XY, width: number, progress: number): XY | undefined {
    if (!text.trim() || progress <= 0 || progress >= 1) return undefined;
    const basePx = clamp(width, 0.015, 0.12) * side;
    const { items, fit } = layoutHandText(text, basePx);
    if (!items.length) return undefined;
    const px = basePx * fit;
    const weights = items.map(it => it.kind === 'heart' ? 2.4 : 1);
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    let cursor = 0;

    for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const w = weights[i] / totalWeight;
        if (progress <= cursor + w || i === items.length - 1) {
            const localP = clamp((progress - cursor) / w);
            if (item.kind === 'heart') {
                const [left, right] = heartCurves(px * 0.43);
                const curve = localP < 0.5 ? left : right;
                const u = localP < 0.5 ? localP * 2 : (localP - 0.5) * 2;
                const pt = curve[Math.min(curve.length - 1, Math.floor(u * (curve.length - 1)))];
                const pos = localToCanvas(center, item.x + pt.x, pt.y - px * 0.03, side);
                return { x: clamp(pos.x / side), y: clamp(pos.y / side) };
            }
            const lx = item.x + (localP - 0.5) * item.adv * fit * 0.85;
            const ly = item.dy * fit + Math.sin(localP * Math.PI * 2) * px * 0.22;
            const pos = localToCanvas(center, lx, ly, side);
            return { x: clamp(pos.x / side), y: clamp(pos.y / side) };
        }
        cursor += w;
    }
    return undefined;
}
