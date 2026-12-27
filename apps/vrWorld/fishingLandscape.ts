import type { FishingWeatherKind } from '../../utils/vrWorld/fishingClimate';

// The whole lake below the skyline maps to the original [0,1] play field.
export const SHORE = .31;
type Pen = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const palette = {
    // upper sky, middle sky, horizon, distant ridge, pines, water, deep water, reflected light
    clear:  ['#152e48','#7089b6','#ffd093','#9f7890','#384765','#34758b','#142e47','#ffdf9e'],
    cloudy: ['#162f46','#567e97','#ffc6a4','#827991','#344860','#406b7c','#162f44','#ffdbbc'],
    fog:    ['#193443','#6a939d','#e2e4ce','#82a4ac','#406374','#568c91','#183947','#edffed'],
    rain:   ['#112d40','#43627f','#8ad3d6','#537995','#233f5c','#245e71','#11293c','#a3f9f1'],
    storm:  ['#1b203c','#473f6c','#c1b5ff','#625987','#2a3055','#434f7a','#171e37','#d1caff'],
    snow:   ['#112744','#476b9b','#a8e3f0','#6988ab','#2a4866','#316989','#132d4a','#d0faff'],
};

function wash(c: Pen, y: number, end: number, ...stops: [number, string][]) {
    const g = c.createLinearGradient(0, y, 0, end);
    for (const [at, color] of stops) g.addColorStop(at, color);
    return g;
}

function glow(c: Pen, x: number, y: number, size: number, tint: string) {
    const g = c.createRadialGradient(x, y, 0, x, y, size);
    g.addColorStop(0, tint);
    g.addColorStop(1, tint.slice(0, 7) + '00');
    c.fillStyle = g;
    c.fillRect(x - size, y - size, size * 2, size * 2);
}

function cabin(c: Pen, x: number, y: number, scale: number, snow: boolean) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    c.fillStyle = '#132338';
    c.fillRect(-26, -17, 49, 17);
    c.fillRect(9, -33, 5, 15);
    c.fillStyle = '#4a3a3d';
    c.beginPath(); c.moveTo(-26, 0); c.lineTo(-26, -17); c.lineTo(-12, -33);
    c.lineTo(2, -17); c.lineTo(2, 0); c.fill();
    c.fillStyle = snow ? '#b7d6f2' : '#394a5c';
    c.beginPath(); c.moveTo(-12, -33); c.lineTo(14, -33); c.lineTo(29, -16); c.lineTo(4, -16); c.fill();
    c.strokeStyle = snow ? '#effaff' : '#bfa18a'; c.lineWidth = snow ? 3 : 1.5;
    c.beginPath(); c.moveTo(-31, -14); c.lineTo(-12, -34); c.lineTo(15, -34); c.stroke();
    c.strokeStyle = '#1c2737'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-12, -33); c.lineTo(5, -15); c.lineTo(30, -15); c.stroke();
    for (const light of [-19, -13, -7, 6, 14]) {
        c.fillStyle = '#ffe9a3'; c.fillRect(light, -12, 4, 8);
        c.fillStyle = '#fc943e'; c.fillRect(light, -7, 4, 3);
    }
    c.fillStyle = '#ffdc8b'; c.fillRect(-14, -22, 4, 4);
    glow(c, -11, -10, 24, '#ffa340a6'); glow(c, 12, -9, 16, '#ff963679');
    // Timber jetty with a single lamp.
    c.fillStyle = '#122639'; c.fillRect(-32, -1, 96, 3);
    for (let i = 28; i <= 64; i += 16) c.fillRect(i, -5, 2.5, 10);
    c.fillRect(59, -15, 1.5, 16);
    c.fillStyle = '#fff3bd'; c.fillRect(58, -16, 3.5, 5);
    glow(c, 60, -13, 13, '#ffb342ce');
    c.restore();
}

/** Paint the scenery only on resize or weather changes. Local noise never consumes gameplay rolls. */
export function paintLandscape(c: Pen, w: number, h: number, kind: FishingWeatherKind) {
    let seed = 12823;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const [sky, mid, haze, ridge, forest, water, deep, light] = palette[kind];
    const shore = h * SHORE, lake = h - shore, u = Math.min(w / 385, shore / 180, 1.65);
    const snow = kind === 'snow', sun = kind === 'clear', wet = kind === 'rain' || kind === 'storm';
    c.fillStyle = wash(c, 0, shore, [0, sky], [.45, mid], [.91, haze]);
    c.fillRect(0, 0, w, h);
    const mx = w * .64, my = shore * .54;
    if (snow || sun) {
        for (let i = 0; i < w / 3; i++) {
            c.fillStyle = i % 4 ? '#efffff70' : '#ffffffe0';
            c.fillRect(random() * w, random() * shore * .56, 1, 1);
        }
    }
    if (snow) {
        // Soft curtains of light above the snowy ridge.
        for (let x = 0; x < w; x += 2) {
            const y = shore * (.42 + .1 * Math.sin(x / w * 7) + .025 * Math.sin(x / w * 18));
            c.globalAlpha = .22 + random() * .09;
            c.fillStyle = wash(c, y - shore * .42, y, [0,'#68ffe000'], [.88,'#6ffddd'], [1,'#82ffe000']);
            c.fillRect(x, y - shore * .42, 2, shore * .42);
        }
        c.globalAlpha = 1;
    }
    glow(c, mx, my, shore * .64, light + (wet ? '36' : '94'));
    if (!wet) {
        glow(c, mx, my, u * 48, light + '99');
        c.fillStyle = sun ? '#fffae2' : '#efffff';
        c.globalAlpha = kind === 'fog' ? .52 : 1;
        c.beginPath(); c.arc(mx, my, 15 * u, 0, TAU); c.fill(); c.globalAlpha = 1;
    }
    // Broken, low ribbons of cloud.
    for (let i = 0; i < (sun || snow ? 10 : 26); i++) {
        const x = random() * w, y = (.23 + random() * .48) * shore;
        c.fillStyle = wet || kind === 'cloudy' ? sky + '33' : haze + '3b';
        c.beginPath();
        for (let j = 0; j < 12; j++) {
            const px = x + u * (j - 6) * 9, py = y + Math.sin(j * .45 + i) * u * 3;
            c.moveTo(px, py); c.ellipse(px, py, (random() * 30 + 5) * u, (1 + random() * (wet ? 8 : 3)) * u, -.04, 0, TAU);
        }
        c.fill();
    }
    if (kind === 'storm') {
        c.strokeStyle = '#f0efffc0'; c.lineWidth = u;
        c.beginPath(); c.moveTo(mx + u * 12, my - 26 * u); c.lineTo(mx - u * 7, my + 1);
        c.lineTo(mx + 5 * u, my - 2); c.lineTo(mx - 15 * u, my + 34 * u); c.stroke();
        glow(c, mx, my, u * 48, '#dfd8ff99');
    }

    function pine(x: number, y: number, size: number, color: string, frosted: boolean) {
        c.fillStyle = color;
        c.fillRect(x - .5, y - size, 1, size);
        for (let j = 0; j < 7; j++) {
            const top = y - size * (1 - j * .1), width = size * (.04 + j * .019);
            const bottom = top + size * (.16 + random() * .13);
            c.beginPath(); c.moveTo(x, top);
            c.lineTo(x - width, bottom); c.lineTo(x, bottom - size * .04);
            c.lineTo(x + width * .9, bottom - size * .02); c.fill();
            if (frosted) {
                c.fillStyle = j % 2 ? '#9dbee0' : '#c9e3f4';
                c.beginPath(); c.moveTo(x, top); c.lineTo(x - width, bottom);
                c.lineTo(x + width * .35, bottom - size * .09); c.fill(); c.fillStyle = color;
            }
        }
    }
    // A different number of clouds must not move individual trees along the bank.
    seed = 7459;
    for (let layer = 0; layer < 3; layer++) {
        const color = [ridge, forest, '#142f40'][layer];
        c.fillStyle = color;
        c.beginPath(); c.moveTo(0, shore);
        for (let x = 0; x <= w + 2; x += 2) {
            const z = x / w;
            const y = shore * (.68 + layer * .11 + .055 * Math.sin(z * 14 + 3 * layer)
                + .026 * Math.cos(z * 28 + layer) + .01 * Math.sin(x * .21) + .015 * random());
            c.lineTo(x, y);
        }
        c.lineTo(w, shore); c.fill();
        c.fillStyle = wash(c, shore * (.66 + layer * .1), shore, [0, haze + '00'], [1, haze + (layer === 2 ? '60' : 'c9')]);
        c.fillRect(0, 0, w, shore);
    }
    for (const side of [-1, 1]) {
        for (let i = 0; i < w * .38; i++) {
            const z = random(), x = side < 0 ? z * .37 * w : w - z * .31 * w;
            const size = u * (9 + (1 - z) * (12 + random() * 58));
            pine(x, shore, size, i % 3 ? forest : '#193648', false);
        }
        for (let i = 0; i < 8; i++) {
            const z = random(), x = side < 0 ? z * w * .13 : w - z * w * .17;
            pine(x, shore, (35 + random() * 70) * u * (1 - .48 * z), '#102a3c', snow);
        }
    }
    if (kind === 'fog') {
        c.fillStyle = wash(c, .53 * shore, shore, [0, '#d3e9e300'], [1, '#deece6dd']);
        c.fillRect(0, 0, w, shore);
    }
    c.fillStyle = snow ? '#d4eafa' : '#182c3b';
    c.beginPath(); c.moveTo(0, shore - 10 * u); c.lineTo(w * .38, shore);
    c.lineTo(w * .78, shore); c.lineTo(w, shore - 5 * u); c.lineTo(w, shore); c.lineTo(0, shore); c.fill();
    cabin(c, w * .21, shore - 3 * u, u, snow);

    // Sample narrow strips of the actual shoreline, compressed and broken up in reflection.
    c.fillStyle = wash(c, shore, h, [0, haze], [.2, water], [.73, deep], [1, '#0e2231']);
    c.fillRect(0, shore, w, lake);
    const dpr = c.canvas.width / w;
    for (let i = 0; i < shore; i += 2) {
        c.globalAlpha = .64 * (1 - i / shore) ** 2;
        const shift = (random() - .5) * (4 + i * .22);
        c.drawImage(c.canvas, 0, (shore - i - 2) * dpr, c.canvas.width, 2 * dpr, shift, shore + i, w, 2.1);
    }
    c.globalAlpha = 1;
    for (let i = 0; i < w * 1.3; i++) {
        const z = random() ** 2;
        c.fillStyle = i % 3 ? light + '22' : deep + '30';
        c.fillRect(w * random(), shore + z * lake, (1 + 28 * random()) * (.5 + z), .35 + random());
    }
    // Foreground reeds frame the water, out of the way of the fishing arc.
    for (const side of [-1, 1]) {
        c.save();
        if (side === 1) { c.translate(w, 0); c.scale(-1, 1); }
        for (let i = 0; i < 46; i++) {
            const x = random() * .21 * w, y = h - u * (24 + random() * 95) * (1 - x / (.21 * w));
            c.fillStyle = i < 20 ? '#163746' : '#0b1d2c';
            c.beginPath(); c.moveTo(x, h); c.quadraticCurveTo(x, y + 15, x + random() * 48 - 24, y);
            c.quadraticCurveTo(x + 4, y + 18, x + 6, h); c.fill();
        }
        c.restore();
    }
}

export function drawLakeMotion(c: Pen, w: number, h: number, kind: FishingWeatherKind, t: number) {
    const shore = h * SHORE, lake = h - shore;
    const wet = kind === 'storm' || kind === 'rain';
    c.save();
    for (let i = 0; i < 72; i++) {
        const z = (i / 72) ** 1.5, gold = i % 3 === 1;
        const x = w * (gold ? .21 : .64) + Math.sin(i * 11) * (9 + z * 34) + Math.sin(t + i) * 3;
        c.globalAlpha = (.48 + .28 * Math.sin(i * 7 + t * 1.6)) * (1 - z);
        c.fillStyle = gold ? '#ffc16d' : palette[kind][7];
        c.fillRect(x - 5, shore + z * lake * (gold ? .22 : .46), 2 + (1 + Math.sin(i + t)) * (6 + z * 12), 1.25);
    }
    c.globalAlpha = 1;
    if (kind === 'snow' || wet) {
        c.fillStyle = '#effaffcf'; c.strokeStyle = '#cfedff6b'; c.lineWidth = .85;
        c.beginPath();
        for (let i = 0; i < (wet ? 72 : 42); i++) {
            const y = (i * 137.53 + t * (wet ? 310 + i % 11 * 19 : 15 + i % 23)) % h;
            const x = ((i * .61803 % 1) * w + (wet ? -y * (kind === 'storm' ? .36 : .15) : Math.sin(i + t * .7) * 10) + w) % w;
            if (wet) { c.moveTo(x, y); c.lineTo(x - (kind === 'storm' ? 6 : 1.5), y + (kind === 'storm' ? 16 : 10)); }
            else { const r = .9 + i % 3 * .6; c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); }
        }
        if (wet) c.stroke(); else c.fill();
    }
    c.strokeStyle = '#b5e9f8'; c.lineWidth = .9;
    for (let i = 0; i < (wet ? 18 : 5); i++) {
        const phase = t * (wet ? .83 : .32) + .81 * i, p = phase % 1, cycle = Math.floor(phase);
        const x = w * (.5 + .46 * Math.cos(i * 4 + cycle * 3));
        const y = shore + lake * (.43 + .33 * Math.sin(i * 14 + cycle));
        const a = 1 + p * (wet ? 16 : 30);
        c.globalAlpha = Math.sin(p * Math.PI) * (wet ? .44 : .19);
        c.beginPath(); c.ellipse(x, y, a, a * .24, 0, 0, TAU); c.stroke();
    }
    c.restore();
}
