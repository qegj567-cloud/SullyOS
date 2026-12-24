/** 旧版系统默认的粉绿渐变；不再是系统默认，仅供存量迁移和用户主动选择「怀旧版」。 */
export const LEGACY_DEFAULT_WALLPAPER = 'linear-gradient(135deg, #FFDEE9 0%, #B5FFFC 100%)';

/**
 * 浏览器或历史版本可能把十六进制颜色规范化为 rgb()，因此不能只做原字符串相等判断。
 * 同时要求角度和两端系统色都匹配，避免误伤普通用户自定义渐变。
 */
export function isLegacyDefaultWallpaper(wallpaper?: string): boolean {
    if (!wallpaper) return false;
    const compact = wallpaper.toLowerCase().replace(/\s+/g, '');
    const hasPink = compact.includes('#ffdee9') || compact.includes('rgb(255,222,233)');
    const hasMint = compact.includes('#b5fffc') || compact.includes('rgb(181,255,252)');
    return compact.startsWith('linear-gradient(135deg,') && hasPink && hasMint;
}

/** 只有明确标记为怀旧版时才保留旧默认壁纸，避免普通老数据重新盖过纸感默认。 */
export function shouldPreserveLegacyDefaultWallpaper(
    wallpaper?: string,
    desktopVariant?: string,
): boolean {
    return desktopVariant === 'nostalgia' && isLegacyDefaultWallpaper(wallpaper);
}

const PREVIOUS_DEFAULT_WALLPAPER = [
  'radial-gradient(120% 85% at 12% 0%, rgba(255,255,255,0.72) 0%, rgba(255,255,255,0) 58%)',
  'repeating-linear-gradient(0deg, rgba(92,72,49,0.018) 0px, rgba(92,72,49,0.018) 1px, transparent 1px, transparent 4px)',
  'linear-gradient(145deg, #f3ecdf 0%, #e9dfcf 52%, #dfd2bf 100%)',
].join(', ');

// 默认桌面使用低对比暖米纸纹：只靠同色系层次与极细纤维感建立质感，
// 不再用粉绿撞色渐变。字符串同时作为“仍在使用系统默认壁纸”的稳定标记。
export const DEFAULT_WALLPAPER = [
  'radial-gradient(120% 85% at 12% 0%, rgba(255,255,255,0.64) 0%, rgba(255,255,255,0) 58%)',
  'repeating-linear-gradient(0deg, rgba(76,69,60,0.010) 0px, rgba(76,69,60,0.010) 1px, transparent 1px, transparent 4px)',
  'linear-gradient(145deg, #fdfcf9 0%, #f8f6f1 54%, #f1eee8 100%)',
].join(', ');

export const isPaperWallpaper = (wallpaper?: string) => {
  if (!wallpaper) return false;
  if (wallpaper === DEFAULT_WALLPAPER || wallpaper === PREVIOUS_DEFAULT_WALLPAPER) return true;
  const compact = wallpaper.toLowerCase().replace(/\s+/g, '');
  return (
    compact.includes('#f3ecdf') ||
    compact.includes('rgb(243,236,223)') ||
    compact.includes('#faf7f1') ||
    compact.includes('rgb(250,247,241)') ||
    compact.includes('#fdfcf9') ||
    compact.includes('rgb(253,252,249)')
  );
};

/** 主题里没有自己的壁纸：空着、只在本次打开有效的地址，或仍是系统默认。选了「怀旧版」算自己选的。 */
export const isUnsetWallpaper = (wallpaper?: string, desktopVariant?: string): boolean => !wallpaper
    || /^(?:blob|data):/.test(wallpaper) || isPaperWallpaper(wallpaper)
    || isLegacyDefaultWallpaper(wallpaper) && !shouldPreserveLegacyDefaultWallpaper(wallpaper, desktopVariant);
