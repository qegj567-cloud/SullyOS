import type { BankPatisserieCreation } from '../types';
export type CakeColors = NonNullable<BankPatisserieCreation['cakeColors']>;

export type PatisserieCategoryKey = 'cake' | 'drink' | 'coffee';

export interface PatisseriePartItem {
    id: string;
    name: string;
    /** Relative path under public/ (e.g. `bank/patisserie/cake/cake_s01_p00.png`) or runtime data URL */
    src: string;
    frontSrc?: string;
    defaultOn?: boolean;
}

export interface PatisserieSlotSpec {
    key: string;
    label: string;
    required: boolean;
    items: PatisseriePartItem[];
}

export interface PatisserieCategorySpec {
    label: string;
    slots: PatisserieSlotSpec[];
}

export function paintSlots(spec: PatisserieCategorySpec): PatisserieSlotSpec[] {
    const cream = spec.slots.find(s => s.key === 'cake_s07');
    if (!cream?.items.some(p => p.frontSrc)) return spec.slots;
    const front = { ...cream, items: cream.items.filter(p => p.frontSrc).map(p => ({ ...p, src: p.frontSrc! })) };
    const layers = [...spec.slots];
    const bottomEdge = layers.findIndex(s => s.key === 'cake_s09');
    layers.splice(bottomEdge < 0 ? layers.length : bottomEdge, 0, front);
    return layers;
}

export function partTint(id: string, colors?: CakeColors) {
    if (!colors || id === 'cake_s00_p00') return undefined;
    const channels: Record<string, keyof CakeColors> = { cake_s00: 'plate', cake_s01: 'sponge', cake_s06: 'glaze', cake_s07: 'cream', cake_s09: 'cream' };
    const tint = colors[id] ?? colors[channels[id.split('_p')[0]]];
    return tint && /^#[a-f\d]{6}$/i.test(tint) ? tint : undefined;
}

export function selectedCakeColors(layers: Record<string, string | null>, colors?: CakeColors): CakeColors {
    const selected: CakeColors = {};
    for (const id of Object.values(layers)) {
        if (!id) continue;
        const tint = partTint(id, colors);
        if (tint) selected[id] = tint;
    }
    return selected;
}

const tintCache = new Map<string, Promise<string>>();
export function tintedPartUrl(src: string, color: string): Promise<string> {
    const url = resolvePatisserieAssetUrl(src);
    const key = color + ':' + url;
    const cached = tintCache.get(key);
    if (cached) return cached;
    const job = loadImageElement(url).then(image => {
        const cv = makeCanvas(image.naturalWidth, image.naturalHeight);
        const ctx = cv.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, cv.width, cv.height);
        const data = pixels.data;
        const luminance = (i: number) => (data[i] * 54 + data[i + 1] * 183 + data[i + 2] * 19) / 256;
        const counts = new Uint32Array(256);
        let dominant = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] >= 128) {
            const l = Math.round(luminance(i));
            if (++counts[l] > counts[dominant]) dominant = l;
        }
        const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
        for (let i = 0; i < data.length; i += 4) {
            if (!data[i + 3]) continue;
            const offset = Math.round(luminance(i)) - dominant;
            for (let c = 0; c < 3; c++) data[i + c] = rgb[c] + offset;
        }
        ctx.putImageData(pixels, 0, 0);
        return cv.toDataURL('image/png');
    });
    if (tintCache.size >= 32) tintCache.delete(tintCache.keys().next().value!);
    tintCache.set(key, job);
    job.catch(() => { if (tintCache.get(key) === job) tintCache.delete(key); });
    return job;
}

export interface PatisserieManifest {
    version: number;
    canvasSize: number;
    categories: Record<PatisserieCategoryKey, PatisserieCategorySpec>;
}

export function resolvePatisserieAssetUrl(src: string): string {
    if (!src) return '';
    if (/^(data:|blob:|https?:)/i.test(src)) return src;
    const base = (import.meta as any).env?.BASE_URL || '/';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    const normalizedRel = src.replace(/^\/+/, '');
    return `${normalizedBase}${normalizedRel}`;
}

let cachedPatisserieManifest: PatisserieManifest | null = null;

export function getCachedPatisserieManifest(): PatisserieManifest | null {
    return cachedPatisserieManifest;
}

export async function loadPatisserieManifest(): Promise<PatisserieManifest> {
    if (cachedPatisserieManifest) return cachedPatisserieManifest;
    const url = resolvePatisserieAssetUrl('bank/patisserie/manifest.json');
    const res = await fetch(url);
    if (!res.ok) throw new Error(`加载甜品工坊素材清单失败 (${res.status})`);
    const data = (await res.json()) as PatisserieManifest;
    cachedPatisserieManifest = data;
    return data;
}

export function buildDefaultSelection(cat: PatisserieCategorySpec): Record<string, string | null> {
    const sel: Record<string, string | null> = {};
    for (const slot of cat.slots) {
        const def = slot.items.find(it => it.defaultOn) || (slot.required ? slot.items[0] : null);
        sel[slot.key] = def ? def.id : null;
    }
    return sel;
}

export function buildRandomSelection(cat: PatisserieCategorySpec): Record<string, string | null> {
    const sel: Record<string, string | null> = {};
    for (const slot of cat.slots) {
        if (!slot.items.length) {
            sel[slot.key] = null;
            continue;
        }
        if (slot.required) {
            const pick = slot.items[Math.floor(Math.random() * slot.items.length)];
            sel[slot.key] = pick.id;
        } else {
            // 72% chance to include optional rich garnish/filling slots so randomized items feel lush!
            if (Math.random() < 0.72) {
                const pick = slot.items[Math.floor(Math.random() * slot.items.length)];
                sel[slot.key] = pick.id;
            } else {
                sel[slot.key] = null;
            }
        }
    }
    return sel;
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`图片加载失败: ${url}`));
        img.src = url;
    });
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    return cv;
}
