import React, { useEffect, useRef, useState } from 'react';
import './cafeStirBar.css';
import type { DrinkCraftConfig } from '../../types';
import { resolvePatisserieAssetUrl, type PatisserieCategorySpec } from '../../utils/bankPatisseriePsd';

interface Liquid {
    left: number;
    top: number;
    width: number;
    height: number;
    original: ImageData;
    shade: Int16Array;
    rows: number[][];
    average: number[];
    size: number;
}

const liquidCache = new Map<string, Promise<Liquid | null>>();

function parseHexRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) return fallback;
    return [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
    ];
}

// Sample the selected artwork. The base alpha
// keeps custom strata, finger-stirred ribbons, and fizz strictly inside the actual glass.
function sampleLiquidCached(base: string, band?: string): Promise<Liquid | null> {
    const key = `${base}|${band || ''}`;
    const hit = liquidCache.get(key);
    if (hit) return hit;

    const job = (async (): Promise<Liquid | null> => {
        if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
        const images = await Promise.all(
            [base, band]
                .filter((s): s is string => Boolean(s))
                .map(async (src) => {
                    const image = new Image();
                    image.src = resolvePatisserieAssetUrl(src);
                    await image.decode();
                    return image;
                }),
        );
        const size = 320;
        const cv = document.createElement('canvas');
        cv.width = cv.height = size;
        const ctx = cv.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.drawImage(images[0], 0, 0, size, size);
        const mask = ctx.getImageData(0, 0, size, size).data;
        if (images[1]) ctx.drawImage(images[1], 0, 0, size, size);

        let left = size,
            right = 0,
            top = size,
            bottom = 0;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (!mask[(y * size + x) * 4 + 3]) continue;
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
            }
        }
        if (right <= left || bottom <= top) return null;

        const width = right - left + 1;
        const height = bottom - top + 1;
        const original = ctx.getImageData(left, top, width, height);
        const shade = new Int16Array(width * height);
        const rows: number[][] = [];
        const average = [0, 0, 0];
        let total = 0;

        for (let y = 0; y < height; y++) {
            const color = [0, 0, 0];
            let weight = 0;
            for (let x = 0; x < width; x++) {
                const idx = y * width + x;
                const i = idx * 4;
                const w = mask[((top + y) * size + left + x) * 4 + 3] / 255;
                for (let k = 0; k < 3; k++) color[k] += original.data[i + k] * w;
                weight += w;
                original.data[i + 3] = Math.round(w * 255);
            }
            if (weight) for (let k = 0; k < 3; k++) average[k] += color[k];
            total += weight;
            const rowRgb = weight ? color.map((v) => v / weight) : rows[y - 1] || [255, 255, 255];
            rows.push(rowRgb);
            const rowLum = rowRgb[0] * 0.299 + rowRgb[1] * 0.587 + rowRgb[2] * 0.114;
            for (let x = 0; x < width; x++) {
                const idx = y * width + x;
                const i = idx * 4;
                const pixLum = original.data[i] * 0.299 + original.data[i + 1] * 0.587 + original.data[i + 2] * 0.114;
                shade[idx] = Math.max(-48, Math.min(48, Math.round((pixLum - rowLum) * 0.55)));
            }
        }
        return {
            left,
            top,
            width,
            height,
            original,
            shade,
            rows,
            average: total ? average.map((v) => v / total) : [240, 220, 200],
            size,
        };
    })();

    if (liquidCache.size >= 24) {
        const oldest = liquidCache.keys().next().value;
        if (oldest) liquidCache.delete(oldest);
    }
    liquidCache.set(key, job);
    job.catch(() => {
        if (liquidCache.get(key) === job) liquidCache.delete(key);
    });
    return job;
}

function smoothstep(edge0: number, edge1: number, x: number) {
    const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

function samplePaletteStrata(
    v: number,
    topRgb: [number, number, number],
    midRgb: [number, number, number],
    botRgb: [number, number, number],
    topEnd: number,
    botStart: number,
    feather: number,
): [number, number, number] {
    if (topEnd <= 0.01) {
        const k = smoothstep(botStart - feather, botStart + feather, v);
        return [
            midRgb[0] + (botRgb[0] - midRgb[0]) * k,
            midRgb[1] + (botRgb[1] - midRgb[1]) * k,
            midRgb[2] + (botRgb[2] - midRgb[2]) * k,
        ];
    }
    if (v < topEnd + feather) {
        const k = smoothstep(topEnd - feather, topEnd + feather, v);
        return [
            topRgb[0] + (midRgb[0] - topRgb[0]) * k,
            topRgb[1] + (midRgb[1] - topRgb[1]) * k,
            topRgb[2] + (midRgb[2] - topRgb[2]) * k,
        ];
    }
    const k = smoothstep(botStart - feather, botStart + feather, v);
    return [
        midRgb[0] + (botRgb[0] - midRgb[0]) * k,
        midRgb[1] + (botRgb[1] - midRgb[1]) * k,
        midRgb[2] + (botRgb[2] - midRgb[2]) * k,
    ];
}

function paintLiquid(
    ctx: CanvasRenderingContext2D,
    liquid: Liquid,
    amount: number,
    craft?: DrinkCraftConfig,
) {
    const { width: w, height: h, rows, average, original, shade, size } = liquid;
    ctx.clearRect(0, 0, size, size);
    const out = ctx.createImageData(w, h);
    const shaken = craft?.technique === 'shaken' || amount > 76;
    const t = amount / 100;
    const blend = shaken ? Math.max(0.76, t * t * (3 - 2 * t)) : t * t * (3 - 2 * t) * 0.82;
    const strokes = craft?.strokes || [];
    const hasPalette = Boolean(craft?.palette);

    const topRgb = parseHexRgb(craft?.palette?.top || '#462314', [70, 35, 20]);
    const midRgb = parseHexRgb(craft?.palette?.middle || '#fff2e0', [255, 242, 224]);
    const botRgb = parseHexRgb(craft?.palette?.bottom || '#f25774', [242, 87, 116]);
    const topRatio = (craft?.topRatio ?? 24) / 100;
    const botRatio = (craft?.bottomRatio ?? 32) / 100;
    const topEnd = Math.max(0, Math.min(0.5, topRatio));
    const botStart = Math.max(topEnd + 0.08, Math.min(0.9, 1 - botRatio));
    const midWeight = Math.max(0.1, botStart - topEnd);
    const paletteAvg: [number, number, number] = [0, 1, 2].map(
        (k) => topRgb[k] * topEnd + midRgb[k] * midWeight + botRgb[k] * (1 - botStart),
    ) as [number, number, number];
    const feather = 0.045 + t * 0.08;

    for (let y = 0; y < h; y++) {
        const shineRow = y / Math.max(1, h - 1);
        for (let x = 0; x < w; x++) {
            const idx = y * w + x;
            const i = idx * 4;
            const alpha = original.data[i + 3];
            if (!alpha) continue;

            let u = x / Math.max(1, w - 1);
            let v = shineRow - 0.032 * (1 - Math.pow(2 * u - 1, 2));

            // Apply real barspoon wake displacements along user's drawn stroke paths!
            if (strokes.length > 0 && amount > 0) {
                for (let s = 0; s < strokes.length; s++) {
                    const [x0, y0, x1, y1] = strokes[s];
                    const dx = x1 - x0;
                    const dy = y1 - y0;
                    const len2 = dx * dx + dy * dy;
                    if (len2 < 0.0002) continue;
                    const proj = Math.max(0, Math.min(1, ((u - x0) * dx + (v - y0) * dy) / len2));
                    const px = x0 + proj * dx;
                    const py = y0 + proj * dy;
                    const dist2 = (u - px) * (u - px) + (v - py) * (v - py);
                    if (dist2 > 0.14) continue;
                    const wake = Math.exp(-dist2 * 28) * (0.55 + 0.45 * proj);
                    u -= dx * wake * 0.72;
                    v -= dy * wake * 0.85;
                    // Subtle tip curl at (x1, y1)
                    const tx = u - x1;
                    const ty = v - y1;
                    const tip2 = tx * tx + ty * ty;
                    if (tip2 < 0.06) {
                        const angle = 2.1 * Math.exp(-tip2 * 42) * Math.min(1, t + 0.35);
                        const cos = Math.cos(angle);
                        const sin = Math.sin(angle);
                        u = x1 + tx * cos - ty * sin;
                        v = y1 + tx * sin + ty * cos;
                    }
                }
            } else if (amount > 0) {
                // Fallback counter-rotating eddies when stirred via quick button or saved legacy mix.
                const ax = u - 0.34;
                const ay = v - 0.48;
                const a = 7 * t * Math.exp(-5 * (ax * ax + ay * ay));
                u = 0.34 + ax * Math.cos(a) - ay * Math.sin(a);
                v = 0.48 + ax * Math.sin(a) + ay * Math.cos(a);
                const bx = u - 0.78;
                const by = v - 0.61;
                const b = -5 * t * Math.exp(-9 * (bx * bx + by * by));
                v = 0.61 + bx * Math.sin(b) + by * Math.cos(b);
            }

            const clampedV = Math.max(0, Math.min(1, v));
            let baseColor: [number, number, number];
            if (hasPalette) {
                const strata = samplePaletteStrata(clampedV, topRgb, midRgb, botRgb, topEnd, botStart, feather);
                baseColor = [
                    strata[0] * (1 - blend) + paletteAvg[0] * blend,
                    strata[1] * (1 - blend) + paletteAvg[1] * blend,
                    strata[2] * (1 - blend) + paletteAvg[2] * blend,
                ];
            } else {
                const row = clampedV * (h - 1);
                const j = Math.floor(row);
                const f = row - j;
                const first = rows[j];
                const next = rows[Math.min(h - 1, j + 1)];
                baseColor = [0, 1, 2].map((k) => {
                    const swirl = first[k] + (next[k] - first[k]) * f;
                    return swirl * (1 - blend) + average[k] * blend;
                }) as [number, number, number];
            }

            // Shaken microfoam collar at the top meniscus
            if (shaken && shineRow < 0.11) {
                const foam = (1 - shineRow / 0.11) * 0.72;
                baseColor = [
                    baseColor[0] + (252 - baseColor[0]) * foam,
                    baseColor[1] + (247 - baseColor[1]) * foam,
                    baseColor[2] + (238 - baseColor[2]) * foam,
                ];
            }

            const shine = (1 - Math.pow((2 * x) / Math.max(1, w - 1) - 1, 2)) * 0.068;
            const reveal = hasPalette ? 1 : Math.min(1, amount / 14);
            const sh = shade[idx];

            for (let k = 0; k < 3; k++) {
                const lit = Math.max(0, Math.min(255, baseColor[k] + sh));
                const glossy = lit + (255 - lit) * shine;
                out.data[i + k] = Math.round(original.data[i + k] * (1 - reveal) + glossy * reveal);
            }
            out.data[i + 3] = alpha;
        }
    }
    ctx.putImageData(out, liquid.left, liquid.top);

    // Sparkling carbonation bubbles inside the glass mask
    const fizz = craft?.fizz || 0;
    if (fizz > 0) {
        const count = Math.round(10 + fizz * 0.45);
        ctx.save();
        for (let b = 0; b < count; b++) {
            const hash = Math.imul(b + 11, 2654435761) >>> 0;
            const rx = ((hash & 0xffff) / 0xffff) * 0.8 + 0.1;
            const ry = (((hash >>> 16) & 0xffff) / 0xffff) * 0.82 + 0.12;
            const px = Math.round(rx * (w - 1));
            const py = Math.round(ry * (h - 1));
            if (original.data[(py * w + px) * 4 + 3] < 150) continue;
            const radius = 1.2 + (b % 4) * 0.75;
            ctx.beginPath();
            ctx.arc(liquid.left + px, liquid.top + py, radius, 0, Math.PI * 2);
            ctx.fillStyle = b % 3 === 0 ? 'rgba(255,255,255,0.72)' : 'rgba(255,250,235,0.46)';
            ctx.fill();
        }
        ctx.restore();
    }
}

function LiquidLayer({
    base,
    band,
    amount,
    craft,
}: {
    base: string;
    band?: string;
    amount: number;
    craft?: DrinkCraftConfig;
}) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [liquid, setLiquid] = useState<Liquid | null>(null);
    useEffect(() => {
        let active = true;
        sampleLiquidCached(base, band)
            .then((result) => {
                if (active) setLiquid(result);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [base, band]);

    useEffect(() => {
        const ctx = canvas.current?.getContext('2d');
        if (ctx && liquid) paintLiquid(ctx, liquid, amount, craft);
    }, [liquid, amount, craft]);

    return <canvas ref={canvas} width={320} height={320} aria-hidden="true" className="cafe-drink-layer" />;
}

function LatteArtOverlay({ art }: { art: NonNullable<DrinkCraftConfig['latteArt']> }) {
    if (art === 'none') return null;
    return (
        <svg
            viewBox="0 0 200 200"
            aria-hidden="true"
            className="cafe-drink-layer"
            style={{ opacity: 0.9 }}
        >
            <g transform="translate(100 62) scale(1 0.52)">
                <ellipse cx="0" cy="0" rx="44" ry="40" fill="#c58f63" fillOpacity="0.34" />
                {art === 'heart' && (
                    <path
                        d="M0 18 C-24 2 -30 -18 -14 -24 C-4 -28 0 -16 0 -12 C0 -16 4 -28 14 -24 C30 -18 24 2 0 18 Z"
                        fill="#fff9f0"
                        stroke="#8b5a3c"
                        strokeWidth="2"
                    />
                )}
                {art === 'cat' && (
                    <g>
                        <path
                            d="M-22 8 C-24 -12 -20 -26 -14 -28 L-6 -14 L6 -14 L14 -28 C20 -26 24 -12 22 8 C18 22 -18 22 -22 8 Z"
                            fill="#fff9f0"
                            stroke="#6e4730"
                            strokeWidth="2"
                        />
                        <rect x="-16" y="-7" width="13" height="8" rx="2" fill="#3b261d" />
                        <rect x="3" y="-7" width="13" height="8" rx="2" fill="#3b261d" />
                        <line x1="-3" y1="-3" x2="3" y2="-3" stroke="#3b261d" strokeWidth="2.2" />
                    </g>
                )}
                {art === 'swan' && (
                    <path
                        d="M-6 18 C-26 16 -28 -6 -10 -12 C2 -16 -6 -28 6 -28 C16 -28 14 -16 8 -10 C2 -4 14 2 22 -4 C20 14 6 20 -6 18 Z"
                        fill="#fffaf2"
                        stroke="#8b5a3c"
                        strokeWidth="2"
                    />
                )}
                {art === 'mochi' && (
                    <g>
                        <ellipse cx="0" cy="0" rx="26" ry="22" fill="#fffaf2" stroke="#8b5a3c" strokeWidth="2" />
                        <circle cx="-9" cy="-3" r="2.6" fill="#4e342e" />
                        <circle cx="9" cy="-3" r="2.6" fill="#4e342e" />
                        <path d="M-5 5 Q0 10 5 5" fill="none" stroke="#4e342e" strokeWidth="2.2" strokeLinecap="round" />
                        <circle cx="-15" cy="3" r="3.5" fill="#f48fb1" fillOpacity="0.65" />
                        <circle cx="15" cy="3" r="3.5" fill="#f48fb1" fillOpacity="0.65" />
                    </g>
                )}
            </g>
        </svg>
    );
}

interface Props {
    spec: PatisserieCategorySpec;
    layers: Record<string, string | null>;
    amount: number;
    craft?: DrinkCraftConfig;
    tastingGlass?: boolean;
}

export function CafeDrinkGlass({ spec, layers, amount, craft, tastingGlass }: Props) {
    const chosen = spec.slots.map((slot) => slot.items.find((p) => p.id === layers[slot.key]));
    const needsCustomCanvas =
        amount > 0 ||
        Boolean(craft?.palette) ||
        Boolean(craft?.fizz) ||
        craft?.technique === 'shaken';
    const isCoffee = spec.slots[0]?.key.startsWith('coffee');

    return (
        <>
            {spec.slots.map((slot, i) => {
                let part = chosen[i];
                if (tastingGlass && part?.id === 'coffee_s06_p00') {
                    part = slot.items.find((p) => p.id === 'coffee_s06_p02');
                }
                const isIceSlot = slot.key === 'coffee_s03' || slot.key === 'drink_s03';
                if (isIceSlot && craft?.ice === 'none' && slot.key === 'coffee_s03') {
                    part = undefined;
                }
                const iceStyle: React.CSSProperties | undefined =
                    isIceSlot && craft?.ice === 'none'
                        ? { opacity: 0.25 }
                        : isIceSlot && craft?.ice === 'less'
                          ? { opacity: 0.62, transform: 'scale(0.93)' }
                          : isIceSlot && craft?.ice === 'extra'
                            ? { filter: 'drop-shadow(0 0 4px rgba(255,255,255,0.65))' }
                            : undefined;

                // Hide static liquid PNGs when procedural liquid canvas takes over so custom colors stay crisp
                const hideStaticLiquid = Boolean(craft?.palette) && (i === 1 || i === 2);

                return (
                    <React.Fragment key={slot.key}>
                        {part && !hideStaticLiquid && (
                            <img
                                className="cafe-drink-layer"
                                src={resolvePatisserieAssetUrl(part.src)}
                                alt={part.name}
                                style={iceStyle}
                                draggable={false}
                            />
                        )}
                        {i === 2 && needsCustomCanvas && chosen[1] && (
                            <LiquidLayer
                                key={chosen[1].src + '|' + (part?.src || '')}
                                base={chosen[1].src}
                                band={part?.src}
                                amount={amount}
                                craft={craft}
                            />
                        )}
                        {isCoffee && i === 4 && craft?.latteArt && craft.latteArt !== 'none' && (
                            <LatteArtOverlay art={craft.latteArt} />
                        )}
                    </React.Fragment>
                );
            })}
        </>
    );
}
