/**
 * 浏览器内核的版本档位，用来判断最低支持版本划在哪。
 *
 * umami 自带的浏览器字段只存名字、不存版本，所以由冷启动快照补报。这里只返回写死的档位，
 * UA 原文和完整版本号都不出去。
 *
 * 两类内核认法不同：
 * - Chromium（安卓、电脑、安卓安装包的 WebView）：UA 里的 Chrome 主版本号可信，直接读。
 * - Safari（iPhone / iPad 上的浏览器、iOS 安装包、Mac Safari）：UA 不可信。系统版本被苹果固定在
 *   18_x，安装包里也没有 `Version/`。所以看样式能力有没有，由能力推出版本。
 */

/**
 * Safari 各档位的判断依据，从新到旧，命中第一条即为所在档位。
 *
 * 只用 `CSS.supports()` 查样式能力：兼容库会给旧浏览器补上缺失的 JS 方法，查方法会把旧内核认成新的；
 * 样式能力补不了。版本取自 MDN 兼容数据（@mdn/browser-compat-data 8.1.14）的 safari_ios 与 webview_ios，
 * 两列一致。换判断依据时先核对这两列，别选带前缀、要开实验开关或只实现了一部分的能力。
 */
const SAFARI_TIERS: ReadonlyArray<readonly [condition: string, tier: string]> = [
  ['(anchor-name: --a)', 'Safari 26+'],
  ['(view-transition-name: none)', 'Safari 18'],
  ['(transition-behavior: allow-discrete)', 'Safari 17.4-17.7'],
  ['(contain-intrinsic-width: 1px)', 'Safari 17.0-17.3'],
  ['(width: 1lh)', 'Safari 16.4-16.7'],
  ['(color: color-mix(in srgb, red, blue))', 'Safari 16.2-16.3'],
  ['(container-type: inline-size)', 'Safari 16.0-16.1'],
  ['selector(:has(a))', 'Safari 15.4-15.8'],
];

/**
 * Chromium 档位的下界，从新到旧。每道线都对应一样用到的能力：
 * 92 `Array.at` 等常用方法、98 `structuredClone`、100 `AbortSignal.throwIfAborted`、
 * 105 `:has()` 与容器查询、108 `dvh`、111 `color-mix()`、120 完整的样式嵌套。
 */
const CHROMIUM_TIERS: ReadonlyArray<readonly [min: number, tier: string]> = [
  [120, 'Chromium 120+'],
  [111, 'Chromium 111-119'],
  [108, 'Chromium 108-110'],
  [105, 'Chromium 105-107'],
  [100, 'Chromium 100-104'],
  [98, 'Chromium 98-99'],
  [92, 'Chromium 92-97'],
];

export function browserEngineTier(ua: string, supports: (condition: string) => boolean): string {
  const isAppleMobile = /iPhone|iPad|iPod/.test(ua);
  const chromium = isAppleMobile ? null : ua.match(/Chrom(?:e|ium)\/(\d+)/);
  if (chromium) {
    const major = Number(chromium[1]);
    return CHROMIUM_TIERS.find(([min]) => major >= min)?.[1] ?? 'Chromium <92';
  }
  // iPad 默认请求桌面网站，UA 写成 Macintosh，和 Mac Safari 一起走这条。
  if (isAppleMobile || (/Macintosh/.test(ua) && /AppleWebKit\//.test(ua))) {
    return SAFARI_TIERS.find(([condition]) => supports(condition))?.[1] ?? 'Safari <15.4';
  }
  return /Firefox\//.test(ua) ? 'Firefox' : '其他';
}

/** 当前浏览器的档位。`CSS.supports` 缺失时按不支持处理，会落进 Safari 最旧一档。 */
export function readBrowserEngineTier(): string {
  return browserEngineTier(
    navigator.userAgent,
    condition => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports(condition),
  );
}
