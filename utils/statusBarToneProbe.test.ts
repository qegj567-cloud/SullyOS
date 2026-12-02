import { describe, expect, it } from 'vitest';
import { backgroundLayers, compositeOver, parseCssColor, sampleImageTopTone, toneForColor, toneForLayers } from './statusBarToneProbe';

describe('亮度 → 状态栏字色', () => {
    it('深底用白字，浅底用深字', () => {
        expect(toneForColor({ r: 0x0e, g: 0x0b, b: 0x1e })).toBe('light'); // 霓虹夜
        expect(toneForColor({ r: 0x0f, g: 0x17, b: 0x2a })).toBe('light'); // slate-900
        expect(toneForColor({ r: 255, g: 255, b: 255 })).toBe('dark');
        expect(toneForColor({ r: 0xa8, g: 0xd6, b: 0xbb })).toBe('dark'); // 动森草绿
    });

    it('分界点在相对亮度约 0.22，中灰偏向白字', () => {
        expect(toneForColor({ r: 128, g: 128, b: 128 })).toBe('light');
        expect(toneForColor({ r: 140, g: 140, b: 140 })).toBe('dark');
    });
});

describe('半透明合成', () => {
    it('从上往下叠到不透明底色上', () => {
        expect(compositeOver([{ r: 0, g: 0, b: 0, a: 0.5 }], { r: 255, g: 255, b: 255 })).toEqual({ r: 127.5, g: 127.5, b: 127.5 });
        // 上层 50% 白盖在 50% 黑上，底是白：黑先合成成 127.5，白再合成成 191.25
        const mixed = compositeOver([{ r: 255, g: 255, b: 255, a: 0.5 }, { r: 0, g: 0, b: 0, a: 0.5 }], { r: 255, g: 255, b: 255 });
        expect(mixed.r).toBeCloseTo(191.25);
    });

    it('底下看不见时，黑白两头一致才下结论', () => {
        // 95% 的深色顶栏盖在未知壁纸上，怎么都是深色
        expect(toneForLayers([{ r: 15, g: 23, b: 42, a: 0.95 }], null)).toBe('light');
        // 80% 白的毛玻璃顶栏同理
        expect(toneForLayers([{ r: 255, g: 255, b: 255, a: 0.8 }], null)).toBe('dark');
        // 一半透明就说不准
        expect(toneForLayers([{ r: 15, g: 23, b: 42, a: 0.5 }], null)).toBe('unknown');
        expect(toneForLayers([], null)).toBe('unknown');
    });
});

describe('解析计算样式', () => {
    it('认 rgb/rgba 的逗号与空格写法、hex、transparent', () => {
        expect(parseCssColor('rgb(14, 11, 30)')).toEqual({ r: 14, g: 11, b: 30, a: 1 });
        expect(parseCssColor('rgba(15, 23, 42, 0.95)')).toEqual({ r: 15, g: 23, b: 42, a: 0.95 });
        expect(parseCssColor('rgb(15 23 42 / 50%)')).toEqual({ r: 15, g: 23, b: 42, a: 0.5 });
        expect(parseCssColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
        expect(parseCssColor('transparent')).toEqual({ r: 0, g: 0, b: 0, a: 0 });
        expect(parseCssColor('oklch(0.5 0.1 200)')).toBeNull();
    });

    it('渐变按色标平均成一层，暮光紫判成深色', () => {
        const layers = backgroundLayers('linear-gradient(135deg, rgb(59, 42, 99), rgb(90, 63, 134) 55%, rgb(126, 90, 166))', 'rgba(0, 0, 0, 0)');
        expect(layers).toHaveLength(1);
        expect(toneForLayers(layers!, null)).toBe('light');
    });

    it('图片层量不出来，返回 null', () => {
        expect(backgroundLayers('url("blob:x")', 'rgb(0, 0, 0)')).toBeNull();
        expect(backgroundLayers('none', 'rgba(0, 0, 0, 0)')).toEqual([]);
    });
});

describe('墙纸图片取样', () => {
    it('CDN 上的内置墙纸查表，不发请求也能判出来', async () => {
        // Sully 房间默认的深色条纹墙，跨域取样会被画布拒绝，必须靠登记
        await expect(sampleImageTopTone('https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/b.png')).resolves.toBe('light');
    });

    it('没登记、又没法取样的返回 unknown', async () => {
        await expect(sampleImageTopTone('linear-gradient(#000, #111)')).resolves.toBe('unknown');
        await expect(sampleImageTopTone('constructor')).resolves.toBe('unknown');
    });
});
