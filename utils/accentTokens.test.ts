import { describe, expect, it } from 'vitest';
import { KEPT_PRESETS, contrastRatio, deriveAccentTokens } from './accentTokens';

const isKept = (h: number, s: number, l: number) => KEPT_PRESETS.some(p => p.hue === h && p.sat === s && p.lightness === l);

describe('deriveAccentTokens', () => {
  it.each([
    ['paper', 88, 14, 46, '#6c7a5c', '#ffffff', '#626e53'],
    ['indigo', 245, 25, 65, '#7470a9', '#ffffff', '#65609f'],
    ['cyber', 170, 100, 45, '#00e6bf', '#1e293b', '#007a66'],
    ['noir', 0, 0, 20, '#333333', '#ffffff', '#333333'],
    ['canary', 40, 85, 40, '#9c6c0d', '#ffffff', '#92650c'],
  ] as const)('%s preset', (_name, h, s, l, fill, on, text) => {
    const t = deriveAccentTokens(h, s, l);
    expect([t.primaryFill, t.onPrimary, t.primaryText]).toEqual([fill, on, text]);
    expect(contrastRatio(t.primaryFill, t.onPrimary)).toBeGreaterThanOrEqual(4.5);
  });

  it('paper focus matches the index.html first-paint default', () => {
    expect(deriveAccentTokens(88, 14, 46).primaryFillFocus).toBe('#58634b');
  });

  it('sakura keeps its original light-pink-with-white look', () => {
    expect(deriveAccentTokens(350, 70, 80)).toMatchObject({
      primary: '#f0a8b4',
      primaryFill: '#f0a8b4',
      primaryFillFocus: '#e87d8f',
      onPrimary: '#ffffff',
      primaryText: '#f0a8b4',
    });
  });

  it('sunset keeps its original orange-with-white look', () => {
    expect(deriveAccentTokens(20, 90, 60)).toMatchObject({
      primary: '#f57a3d',
      primaryFill: '#f57a3d',
      onPrimary: '#ffffff',
      primaryText: '#f57a3d',
    });
  });

  it('every accent in the sweep yields readable tokens', () => {
    for (let h = 0; h < 360; h += 5) {
      for (const s of [0, 50, 100]) {
        for (const l of [10, 30, 50, 70, 90]) {
          const t = deriveAccentTokens(h, s, l);
          for (const v of Object.values(t)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
          if (isKept(h, s, l)) continue;
          expect(contrastRatio(t.primaryFill, t.onPrimary), `fill ${h}/${s}/${l}`).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(t.primaryText, '#ffffff'), `text ${h}/${s}/${l}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});
