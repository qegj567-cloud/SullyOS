import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserEngineTier, readBrowserEngineTier } from './browserEngine';

const none = () => false;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const android = (chrome: string) => `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Mobile Safari/537.36`;

/** 各能力进入 iOS Safari 的版本，取自 MDN 兼容数据的 safari_ios。 */
const ADDED_IN: Record<string, number> = {
    'selector(:has(a))': 15.4,
    '(container-type: inline-size)': 16,
    '(color: color-mix(in srgb, red, blue))': 16.2,
    '(width: 1lh)': 16.4,
    '(contain-intrinsic-width: 1px)': 17,
    '(transition-behavior: allow-discrete)': 17.4,
    '(view-transition-name: none)': 18,
    '(anchor-name: --a)': 26,
};
const safari = (version: number) => (condition: string) => {
    if (!(condition in ADDED_IN)) throw new Error(`没有登记版本的判断依据：${condition}`);
    return version >= ADDED_IN[condition];
};

describe('浏览器内核档位', () => {
    it.each([
        [91, 'Chromium <92'], [92, 'Chromium 92-97'], [97, 'Chromium 92-97'], [98, 'Chromium 98-99'],
        [100, 'Chromium 100-104'], [105, 'Chromium 105-107'], [108, 'Chromium 108-110'],
        [111, 'Chromium 111-119'], [119, 'Chromium 111-119'], [120, 'Chromium 120+'], [159, 'Chromium 120+'],
    ])('Chrome %i 归入 %s', (major, tier) => {
        expect(browserEngineTier(android(`${major}.0.0.0`), none)).toBe(tier);
    });

    it('安卓 WebView 的 UA 带 Version/4.0，仍按 Chrome 主版本号归档', () => {
        const ua = 'Mozilla/5.0 (Linux; Android 10; OPPO A93; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/95.0.4638.74 Mobile Safari/537.36';
        expect(browserEngineTier(ua, none)).toBe('Chromium 92-97');
    });

    it.each([
        [14.8, 'Safari <15.4'], [15.3, 'Safari <15.4'], [15.4, 'Safari 15.4-15.8'], [16.1, 'Safari 16.0-16.1'],
        [16.3, 'Safari 16.2-16.3'], [16.4, 'Safari 16.4-16.7'], [17.3, 'Safari 17.0-17.3'], [17.4, 'Safari 17.4-17.7'],
        [18.6, 'Safari 18'], [26.4, 'Safari 26+'], [27.3, 'Safari 26+'],
    ])('iOS %f 归入 %s，不看 UA 里固定的 18_7', (version, tier) => {
        expect(browserEngineTier(`${IPHONE} Mobile/15E148`, safari(version))).toBe(tier);
    });

    it('iOS 上的 Chrome 和请求桌面网站的 iPad 都按 Safari 归档', () => {
        expect(browserEngineTier(`${IPHONE} CriOS/150.0.0.0 Mobile/15E148 Safari/604.1`, safari(17.5))).toBe('Safari 17.4-17.7');
        const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.4 Safari/605.1.15';
        expect(browserEngineTier(ipad, safari(16.4))).toBe('Safari 16.4-16.7');
    });

    it('Mac 上的 Chrome 归 Chromium；Firefox 与认不出的不分版本', () => {
        expect(browserEngineTier('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36', none)).toBe('Chromium 108-110');
        expect(browserEngineTier('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0', none)).toBe('Firefox');
        expect(browserEngineTier('PRIVATE_UA', none)).toBe('其他');
    });

    it('兼容库补上 JS 方法后，旧内核的档位不变', () => {
        vi.stubGlobal('structuredClone', () => undefined);
        vi.stubGlobal('navigator', { userAgent: `${IPHONE} Mobile/15E148` });
        vi.stubGlobal('CSS', { supports: safari(15.3) });
        expect(readBrowserEngineTier()).toBe('Safari <15.4');
    });

    it('没有 CSS.supports 的浏览器不抛错', () => {
        vi.stubGlobal('navigator', { userAgent: `${IPHONE} Mobile/15E148` });
        vi.stubGlobal('CSS', undefined);
        expect(readBrowserEngineTier()).toBe('Safari <15.4');
    });
});

afterEach(() => { vi.unstubAllGlobals(); });
