/**
 * 从用户的强调色（HSL）推导出按钮底色、按钮上的字色和强调文字色，保证对比度 ≥ 4.5（WCAG AA）。
 * 浅色强调色直接配白字会看不清：差得不多就把底色压深一点继续用白字，差得多就改配深色字。
 * 纯函数，不碰 DOM；OSContext 把结果写成 CSS 变量（--primary-fill 等），index.html 里有首屏默认值，要和纸感默认色的结果一致。
 */

const INK = '#1e293b';
const WHITE = '#ffffff';
const PAGE = '#f3f4f8';
const AA = 4.5;

const clamp = (n: number) => Math.min(100, Math.max(0, n));

/** 与 CSS hsl() 相同的换算，各通道按 Math.round(x*255) 取整。 */
function hslToHex(h: number, s: number, l: number): string {
  const sat = clamp(s) / 100;
  const light = clamp(l) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return '#' + [0, 8, 4].map((n) => Math.round(f(n) * 255).toString(16).padStart(2, '0')).join('');
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export interface AccentTokens {
  primary: string;
  primaryFill: string;
  primaryFillFocus: string;
  onPrimary: string;
  primaryText: string;
  primaryLight: string;
}

/** 保持原样的预设：樱花 350/70/80、日落 20/90/60。 */
export const KEPT_PRESETS = [
  { hue: 350, sat: 70, lightness: 80 },
  { hue: 20, sat: 90, lightness: 60 },
] as const;

export function deriveAccentTokens(hue: number, sat: number, lightness: number): AccentTokens {
  const at = (l: number) => hslToHex(hue, sat, l);
  const primary = at(lightness);
  const primaryLight = at(92);

  let fillL = lightness;
  let onPrimary = WHITE;
  if (contrastRatio(primary, WHITE) < AA) {
    let darker = lightness;
    while (darker > 0 && contrastRatio(at(darker), WHITE) < AA) darker--;
    if (lightness - darker <= 15) {
      fillL = darker;
    } else {
      onPrimary = INK;
      fillL = lightness;
      while (fillL < 100 && contrastRatio(at(fillL), INK) < AA) fillL++;
    }
  }

  let textL = Math.min(lightness, 60);
  while (
    textL > 0 &&
    (contrastRatio(at(textL), WHITE) < AA || contrastRatio(at(textL), PAGE) < AA || contrastRatio(at(textL), primaryLight) < AA)
  ) textL--;

  // 樱花、日落两个预设保持原样（本色底白字、本色文字），是按喜好有意保留的例外，不走上面的对比度推导。
  const keptPreset = KEPT_PRESETS.find(p => p.hue === hue && p.sat === sat && p.lightness === lightness);
  if (keptPreset) {
    return { primary, primaryFill: primary, primaryFillFocus: at(lightness - 10), onPrimary: WHITE, primaryText: primary, primaryLight };
  }

  return {
    primary,
    primaryFill: at(fillL),
    primaryFillFocus: at(onPrimary === WHITE ? fillL - 8 : fillL - 6),
    onPrimary,
    primaryText: at(textL),
    primaryLight,
  };
}
