/**
 * 运行时测顶栏深浅，给用户能自己改颜色的页面（聊天装扮、小窝自定义墙纸）定状态栏字色。
 * 这些颜色写在用户 CSS 或图片里，代码里没有可以静态挂条件的地方，只能等渲染出来再量。
 *
 * 返回值和 data-statusbar-tone 同义：'light' = 底色深、状态栏该用白字；'dark' = 底色浅、用深字；
 * 'unknown' = 量不出来（图片、跨域、认不得的颜色写法），调用方退回原来的静态声明。
 */
import { resolveBuiltinSullyAssetUrl } from './builtinSullyAssets';

export type StatusBarTone = 'light' | 'dark' | 'unknown';
export interface Rgba { r: number; g: number; b: number; a: number }

const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG 相对亮度，0（黑）～ 1（白）。 */
export const relativeLuminance = ({ r, g, b }: Pick<Rgba, 'r' | 'g' | 'b'>) =>
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

// 状态栏深字色，和 index.html 里 --sully-statusbar-fg 的深色值保持一致
const DARK_TEXT_LUMINANCE = relativeLuminance({ r: 0x1f, g: 0x29, b: 0x37 });

/** 白字和深字 #1f2937 谁的对比度高就用谁。 */
export const toneForColor = (color: Pick<Rgba, 'r' | 'g' | 'b'>): Exclude<StatusBarTone, 'unknown'> => {
    const l = relativeLuminance(color);
    const whiteContrast = 1.05 / (l + 0.05);
    const darkContrast = (l + 0.05) / (DARK_TEXT_LUMINANCE + 0.05);
    return whiteContrast > darkContrast ? 'light' : 'dark';
};

/** 把一叠半透明颜色（从上到下）合成到不透明的底色上。 */
export const compositeOver = (layersTopFirst: Rgba[], base: Pick<Rgba, 'r' | 'g' | 'b'>) => {
    let { r, g, b } = base;
    for (let i = layersTopFirst.length - 1; i >= 0; i--) {
        const l = layersTopFirst[i];
        r = l.r * l.a + r * (1 - l.a);
        g = l.g * l.a + g * (1 - l.a);
        b = l.b * l.a + b * (1 - l.a);
    }
    return { r, g, b };
};

/**
 * 由一叠颜色算字色。base 为 null 表示最底下是看不见的东西（图片、到顶了也没找到不透明底）：
 * 分别假设底下是纯黑和纯白各算一次，两头结论一致才算数，否则交给静态声明。
 * 这样上层遮得够严（比如 85% 不透明的深色顶栏盖在壁纸上）时，照样能判出来。
 */
export const toneForLayers = (layersTopFirst: Rgba[], base: Pick<Rgba, 'r' | 'g' | 'b'> | null): StatusBarTone => {
    if (base) return toneForColor(compositeOver(layersTopFirst, base));
    const overBlack = toneForColor(compositeOver(layersTopFirst, { r: 0, g: 0, b: 0 }));
    const overWhite = toneForColor(compositeOver(layersTopFirst, { r: 255, g: 255, b: 255 }));
    return overBlack === overWhite ? overBlack : 'unknown';
};

/** 解析 rgb()/rgba()（逗号或空格写法）、#hex、transparent。别的写法返回 null。 */
export const parseCssColor = (input: string): Rgba | null => {
    const s = input.trim().toLowerCase();
    if (s === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    const fn = /^rgba?\(([^)]*)\)$/.exec(s);
    if (fn) {
        const parts = fn[1].split(/[\s,/]+/).filter(Boolean);
        if (parts.length < 3) return null;
        const [r, g, b] = parts.slice(0, 3).map(p => (p.endsWith('%') ? parseFloat(p) * 2.55 : parseFloat(p)));
        const a = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
        return [r, g, b, a].some(Number.isNaN) ? null : { r, g, b, a: Math.min(1, Math.max(0, a)) };
    }
    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
    if (hex) {
        const h = hex[1].length <= 4 ? [...hex[1]].map(c => c + c).join('') : hex[1];
        return {
            r: parseInt(h.slice(0, 2), 16),
            g: parseInt(h.slice(2, 4), 16),
            b: parseInt(h.slice(4, 6), 16),
            a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
        };
    }
    return null;
};

/** 按最外层逗号切 background-image 的多层。 */
const splitTopLevel = (value: string) => {
    const out: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < value.length; i++) {
        const ch = value[i];
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 0) {
            out.push(value.slice(start, i).trim());
            start = i + 1;
        }
    }
    out.push(value.slice(start).trim());
    return out.filter(Boolean);
};

const COLOR_TOKEN = /rgba?\([^)]*\)|#[0-9a-f]{3,8}\b|\btransparent\b/gi;
const UNSUPPORTED_COLOR_FN = /\b(?:hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/i;

/**
 * 把一个元素的 background-image + background-color 拆成从上到下的颜色层。
 * 渐变按所有色标平均成一层（顶栏多是横向或斜向渐变，平均够用）；碰到图片或认不得的颜色返回 null。
 */
export const backgroundLayers = (backgroundImage: string, backgroundColor: string): Rgba[] | null => {
    const layers: Rgba[] = [];
    if (backgroundImage && backgroundImage !== 'none') {
        for (const layer of splitTopLevel(backgroundImage)) {
            if (layer === 'none') continue;
            if (!/gradient\(/i.test(layer) || UNSUPPORTED_COLOR_FN.test(layer)) return null;
            const stops = (layer.match(COLOR_TOKEN) || []).map(parseCssColor);
            if (!stops.length || stops.some(c => !c)) return null;
            const alphaSum = stops.reduce((sum, c) => sum + c!.a, 0);
            if (alphaSum === 0) continue;
            layers.push({
                r: stops.reduce((sum, c) => sum + c!.r * c!.a, 0) / alphaSum,
                g: stops.reduce((sum, c) => sum + c!.g * c!.a, 0) / alphaSum,
                b: stops.reduce((sum, c) => sum + c!.b * c!.a, 0) / alphaSum,
                a: alphaSum / stops.length,
            });
        }
    }
    const color = parseCssColor(backgroundColor) ?? parseColorWithCanvas(backgroundColor);
    if (!color) return null;
    if (color.a > 0) layers.push(color);
    return layers;
};

/** 计算样式偶尔给出 oklch() 之类写法，借 1×1 画布换算成 sRGB。 */
const parseColorWithCanvas = (value: string): Rgba | null => {
    if (typeof document === 'undefined') return null;
    try {
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.fillStyle = value;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
        return { r, g, b, a: a / 255 };
    } catch {
        return null;
    }
};

/**
 * 量一个元素实际露出来的底色：从它往上逐层找背景，半透明的叠起来，碰到不透明的就停。
 * 只看祖先链，不看叠在下面的兄弟节点和伪元素；用户装扮里的 ::before 多是局部装饰，忽略。
 */
export const probeElementTone = (element: Element): StatusBarTone => {
    const layers: Rgba[] = [];
    for (let el: Element | null = element; el; el = el.parentElement) {
        const style = getComputedStyle(el);
        const own = backgroundLayers(style.backgroundImage, style.backgroundColor);
        if (!own) return toneForLayers(layers, null);
        for (const layer of own) {
            if (layer.a >= 1) return toneForLayers(layers, layer);
            layers.push(layer);
        }
    }
    return toneForLayers(layers, null);
};

/**
 * Sully 房间默认墙纸的结论是固定的，直接登记，不用解码整张图取样。
 * 'light' = 顶上一条是深色、状态栏用白字。
 * shortcut: 只登记了这一张，以后加新的内置墙纸要在这里补一行，漏了会退回取样，取不到时按 unknown 走静态声明。
 */
const SULLY_WALL = 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/b.png';
const BUILTIN_IMAGE_TONES = new Map<string, Exclude<StatusBarTone, 'unknown'>>([
    // 深色条纹墙，顶部平均色约 rgb(57, 54, 64)。存档里是外部地址，解析后是随应用发布的文件，两种都认
    [SULLY_WALL, 'light'],
    [resolveBuiltinSullyAssetUrl(SULLY_WALL)!, 'light'],
]);

type ImageSource = 'local' | 'remote' | null;

/** data:/blob:/同源图片直接取样；第三方 http(s) 图片要带 CORS 请求才取得到像素；别的（渐变串等）不是图片。 */
const imageSourceKind = (url: string): ImageSource => {
    if (/^(data:image\/|blob:)/i.test(url)) return 'local';
    if (!/^(https?:|\/)/i.test(url)) return null;
    try {
        return new URL(url, location.href).origin === location.origin ? 'local' : 'remote';
    } catch {
        return null;
    }
};

/**
 * 用画布取图片顶部一条（默认上 8%）的平均色，只算状态栏底下那块。
 * 内置墙纸查表；data:/blob:/同源图片直接取样；用户填的第三方地址带 crossOrigin 再请求一次，
 * 对方不给跨域头、画布被污染、加载失败都返回 unknown。
 * shortcut: 按图片本身的顶边取样，没换算 cover 裁切和缩放平铺后屏幕上实际露出的那段；墙纸被裁得厉害时可能判偏，真遇到再按元素尺寸换算。
 */
export const sampleImageTopTone = (url: string, topFraction = 0.08): Promise<StatusBarTone> => {
    const builtin = BUILTIN_IMAGE_TONES.get(url);
    if (builtin) return Promise.resolve(builtin);
    if (typeof document === 'undefined') return Promise.resolve('unknown');
    const source = imageSourceKind(url);
    if (!source) return Promise.resolve('unknown');
    return new Promise(resolve => {
        const img = new Image();
        if (source === 'remote') img.crossOrigin = 'anonymous';
        img.onerror = () => resolve('unknown');
        img.onload = () => {
            try {
                const width = 32;
                const height = Math.max(1, Math.round((width * img.naturalHeight) / Math.max(1, img.naturalWidth)));
                const rows = Math.max(1, Math.ceil(height * topFraction));
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (!ctx) return resolve('unknown');
                ctx.drawImage(img, 0, 0, width, height);
                const data = ctx.getImageData(0, 0, width, rows).data;
                let r = 0, g = 0, b = 0, alpha = 0;
                for (let i = 0; i < data.length; i += 4) {
                    const a = data[i + 3] / 255;
                    r += data[i] * a;
                    g += data[i + 1] * a;
                    b += data[i + 2] * a;
                    alpha += a;
                }
                if (alpha === 0) return resolve('unknown');
                // 透明 PNG 的透明部分露的是墙后面的东西，按「底下未知」处理
                resolve(toneForLayers([{ r: r / alpha, g: g / alpha, b: b / alpha, a: alpha / (data.length / 4) }], null));
            } catch {
                resolve('unknown');
            }
        };
        img.src = url;
    });
};
