import { describe, expect, it } from 'vitest';
import { DEFAULT_WALLPAPER } from '../../context/OSContext';
import { sampleWallpaperBackground } from '../../components/share/DesktopDecorationSample';

// 外观预设缩略图曾把渐变壁纸（包括默认的米白壁纸）一律画成淡紫色，和真实外观对不上
describe('sampleWallpaperBackground', () => {
    it('keeps gradient wallpapers as-is', () => {
        expect(sampleWallpaperBackground(DEFAULT_WALLPAPER)).toBe(DEFAULT_WALLPAPER);
        expect(sampleWallpaperBackground('linear-gradient(135deg, #fff, #000)')).toBe('linear-gradient(135deg, #fff, #000)');
    });

    it('wraps image addresses in url()', () => {
        expect(sampleWallpaperBackground('https://example.com/a.png')).toBe('url("https://example.com/a.png") center / cover no-repeat');
    });

    it('falls back to the default wallpaper when none is set', () => {
        expect(sampleWallpaperBackground(undefined)).toBe(DEFAULT_WALLPAPER);
        expect(sampleWallpaperBackground('')).toBe(DEFAULT_WALLPAPER);
    });
});
