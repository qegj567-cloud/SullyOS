import { hasMistPane, type Drawing } from './marks';
import { traceCanvas } from './windowPrint';

type Box = { x: number; y: number; w: number; h: number };
type Ctx = CanvasRenderingContext2D;
type Spark = { x: number; y: number; vx: number; vy: number; color: string; duration: number; radius: number; delay: number };
const gold = '#ffcc72', ice = '#99dcff', warm = '#fff1c9';
const colors = [gold, ice, '#ff9997', warm, '#a8ffeb', '#e1b1ff'];
const tau = 2 * Math.PI;
const decay = (t: number) => (1 - Math.exp(-1.65 * t)) / 1.65;
const clamp = (t: number) => Math.max(0, Math.min(1, t));

function halo(ctx: Ctx, x: number, y: number, r: number, color: string) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, r);
    light.addColorStop(0, color);
    light.addColorStop(1, color + '00');
    ctx.fillStyle = light;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

// Sample by arc length, so slow finger movement and the densely sampled curves
// in the character's illustration don't outshine long, quick pencil strokes.
function fromGlass(drawing: Drawing, box: Box, scale: number) {
    if (hasMistPane(drawing)) {
        const canvas = traceCanvas(drawing), size = canvas.width;
        const data = canvas.getContext('2d')!.getImageData(0, 0, size, size).data;
        const visible: number[] = [];
        for (let j = 0; j < data.length; j += 4) if (data[j + 3] > 120) visible.push(j);
        const sparks: Spark[] = [];
        const step = Math.max(1, visible.length / 760);
        for (let i = 0; i < visible.length; i += step) {
            const j = visible[Math.floor(i)], u = (j / 4 % size) / size;
            const v = Math.floor(j / 4 / size) / size;
            const a = Math.random() * tau, speed = (18 + Math.random() ** 2 * 140) * scale;
            sparks.push({ x: box.x + u * box.w, y: box.y + v * box.h,
                vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 55 * scale,
                color: '#' + (0x1000000 + data[j] * 65536 + data[j + 1] * 256 + data[j + 2]).toString(16).slice(1),
                radius: (1 + Math.random() * 1.5) * scale, duration: 1.1 + Math.random() * 1.65,
                delay: 1.02 + .45 * u + Math.random() * .4 });
        }
        return sparks;
    }
    const segments: { x: number; y: number; dx: number; dy: number; length: number; color: string }[] = [];
    let length = 0;
    for (const mark of drawing) {
        for (const path of mark.paths) {
            for (let i = 0; i < path.length; i++) {
                const p = path[Math.max(0, i - 1)];
                const dx = (path[i].x - p.x) * box.w, dy = (path[i].y - p.y) * box.h;
                const len = i === 0 ? 3 * scale : Math.hypot(dx, dy);
                segments.push({ x: box.x + p.x * box.w, y: box.y + p.y * box.h, dx, dy,
                    length: len, color: mark.by === 'partner' ? gold : ice });
                length += len;
            }
        }
    }
    const step = Math.max(scale * 2.95, length / 760);
    const result: Spark[] = [];
    let pos = 0;
    for (const s of segments) {
        for (; pos < s.length; pos += step) {
            const a = Math.random() * tau, speed = (18 + Math.random() ** 2 * 140) * scale;
            const x = s.x + s.dx * pos / s.length, y = s.y + s.dy * pos / s.length;
            result.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 55 * scale,
                color: s.color, radius: (1 + Math.random() * 1.5) * scale,
                duration: 1.1 + Math.random() * 1.65, delay: 1.02 + .45 * (x - box.x) / box.w + Math.random() * .4 });
        }
        pos -= s.length;
    }
    return result;
}

function blossom(x: number, y: number, size: number, color: string, scale: number): Spark[] {
    const stars: Spark[] = [];
    for (let i = 0; i < 114; i++) {
        const a = (i * .618 + Math.random() * .012) * tau;
        // Three layers of a spherical shell, with the inner core in a second colour.
        const r = i < 42 ? .91 : i < 88 ? .71 : .36;
        const speed = size * (r + Math.random() * .15) * 2;
        stars.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - size * .22,
            color: i >= 88 ? warm : color, radius: (.9 + Math.random() * .84) * scale,
            duration: .84 + Math.random() ** 2 * 1.22, delay: .075 * Math.random() });
    }
    return stars;
}

function ignite(ctx: Ctx, stars: Spark[], age: number, scale: number, trace = false, reduced = false) {
    for (const [i, star] of stars.entries()) {
        const t = Math.max(0, age - star.delay);
        if (t > star.duration || (!trace && age < star.delay)) continue;
        const flicker = .84 + .16 * Math.cos(i * 131 + age * 13);
        const alpha = clamp((star.duration - t) * 1.6) * flicker;
        const before = Math.max(0, t - (.08 + .1 * t));
        const gravity = 49 * scale;
        const rise = trace ? Math.min(1, age) ** 1.5 * 34 * scale : 0;
        const x = star.x + star.vx * decay(t);
        const y = star.y - rise + star.vy * decay(t) + gravity * t * t;
        const x0 = star.x + star.vx * decay(before);
        const y0 = star.y - rise + star.vy * decay(before) + gravity * before * before;
        ctx.strokeStyle = ctx.fillStyle = star.color;
        ctx.globalAlpha = alpha * .47;
        ctx.lineWidth = star.radius;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, y, star.radius, 0, tau);
        ctx.fill();
        if (!reduced && i % 4 === 0) {
            ctx.globalAlpha = alpha * .27;
            halo(ctx, x, y, 5 * star.radius, star.color);
        }
    }
}

export function makeFireworks(w: number, h: number, box: Box, drawing: Drawing, boom: () => void) {
    const size = Math.min(w, h), scale = size / 390;
    const trail = fromGlass(drawing, box, scale);
    type Rocket = { x: number; y: number; fire: number; color: string; stars: Spark[]; sounded: boolean };
    let rockets: Rocket[] = [], index = 0, next = trail.length ? 1 : -.74, lastTrace = -1;
    function launch(x: number, y: number, now: number) {
        if (rockets.length >= 6) return;
        const color = colors[index % colors.length];
        rockets.push({ x, y, fire: now + .75, color, sounded: false,
            stars: blossom(x, y, size * (.16 + .135 * Math.random()), color, scale) });
        index++;
    }
    function paint(ctx: Ctx, at: number, reduced: boolean) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        const cycle = Math.floor(at / 18), age = at % 18;
        if (trail.length && age < 4.8) {
            if (age >= .9 && lastTrace !== cycle) { lastTrace = cycle; boom(); }
            ignite(ctx, trail, reduced ? .65 : age, scale, true, reduced);
        }
        if (at >= next) {
            const x = w * (index % 2 ? .55 + Math.random() * .2 : .23 + Math.random() * .2);
            launch(x, h * (.21 + Math.random() * .205), at > 0 && next < 0 ? next : at);
            next = at + (index % 4 === 1 ? .42 : index % 4 === 0 ? 2.08 : 1.14);
        }
        rockets = rockets.filter(r => at - r.fire < 2.2);
        for (const r of rockets) {
            const t = at - r.fire;
            if (t < 0 && !reduced) {
                const u = Math.abs(t) / .75;
                const x = r.x + (w * .5 - r.x) * .5 * u;
                const y = r.y + (.71 * h - r.y) * (.45 * u + .55 * u * u);
                ctx.globalAlpha = .58;
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x + (w * .5 - r.x) * .024, y + (.71 * h - r.y) * .056 * (1 + u));
                ctx.lineWidth = scale * 1.2;
                ctx.strokeStyle = warm;
                ctx.stroke();
                halo(ctx, x, y, 5 * scale, warm);
                continue;
            }
            if (t < 0) continue;
            if (!r.sounded) { boom(); r.sounded = true; }
            if (!reduced) {
                ctx.globalAlpha = .36 * Math.exp(-3 * t);
                halo(ctx, r.x, r.y, (.15 + t * .25) * size, r.color);
                ctx.globalAlpha = .17 * clamp(1 - t * .68);
                halo(ctx, r.x, h * .68, .28 * size, r.color);
            }
            ignite(ctx, r.stars, reduced ? .66 : t, scale, false, reduced);
        }
        ctx.restore();
    }
    return { launch, paint };
}
