
import React from 'react';
import { Capacitor } from '@capacitor/core';
import type { AppConfig, AppID, OSTheme } from '../../types';
import { Icons } from '../../constants';
import { isPaperWallpaper, useOS } from '../../context/OSContext';
import { useBlobRefUrl } from '../../utils/blobRef';
import { getAcnhIcon } from './acnhIcons';
import { preloadApp } from './appPreload';
import { isReducedBlurActive } from '../../utils/blurPolicy';
import { customAppIconSrc, customAppInitial } from '../customApps/CustomAppIcon';

interface AppIconProps {
  app: AppConfig;
  onClick: (id: AppID) => void;
  size?: 'sm' | 'md' | 'lg';
  hideLabel?: boolean;
  variant?: 'default' | 'minimal' | 'dock';
  contentColorOverride?: string;
  /** 自定义 App 的包图标（可能是空串）。传了就不用内置图标，没有可用的图时显示名字首字。 */
  customAppIcon?: string;
}

// 动森（NookPhone）风格瓦片配色 —— 直接用 animal-island-ui 的应用色板（精确 hex）。
const NOOK_TILE_COLORS: Record<string, string> = {
  indigo: '#889DF0', violet: '#B77DEE', purple: '#B77DEE', fuchsia: '#F8A6B2',
  pink: '#F8A6B2', rose: '#FC736D', red: '#FC736D', orange: '#E59266',
  amber: '#F7CD67', lime: '#D1DA49', green: '#8AC68A', emerald: '#82D5BB',
  cyan: '#82D5BB', blue: '#889DF0', slate: '#9A835A',
};

export function iconAppearance(theme: OSTheme, reducedBlur: boolean) {
  const isNook = theme.skin === 'animalcrossing';
  return {
    isNook,
    isPaperDesktop: !isNook && theme.skin !== 'mobilegame' && theme.skin !== 'tamagotchi' && isPaperWallpaper(theme.wallpaper),
    contentColor: isNook ? '#725d42' : (theme.contentColor || '#ffffff'),
    preserveCustomIconOutlines: theme.preserveCustomIconOutlines === true,
    reducedBlur,
  };
}

export type IconAppearance = ReturnType<typeof iconAppearance>;

// 网格和底栏由桌面统一读外观。图标本身不订阅整个 OS，消息、时钟等变化就不会唤醒每个图标。
export const AppIconView = React.memo(({ app, onClick, size = 'md', hideLabel = false, variant = 'default', contentColorOverride, customAppIcon, customIcon, appearance, inactive }: AppIconProps & {
  customIcon?: string;
  appearance: IconAppearance;
  inactive?: boolean;
}) => {
  const { isNook, isPaperDesktop, reducedBlur } = appearance;
  const IconComponent = Icons[app.icon] || Icons.Settings;
  const isCustomApp = customAppIcon !== undefined;
  const packageIconUrl = isCustomApp ? customAppIconSrc(customAppIcon) : undefined;
  const customIconUrl = useBlobRefUrl(isNook || packageIconUrl ? undefined : customIcon);
  const initial = isCustomApp && !packageIconUrl
    ? <span className="w-full h-full flex items-center justify-center text-[1.5rem] font-bold leading-none">{customAppInitial(app.name)}</span>
    : null;
  const preserveCustomOutline = !!customIconUrl && appearance.preserveCustomIconOutlines;
  // 动森皮肤下标签用深棕色，其余优先采用宿主皮肤传入的 contentColorOverride，其次沿用主题 contentColor。
  const contentColor = contentColorOverride ?? appearance.contentColor;

  // APK 的模块在本机。等横滑、长按和整理的拦截结束，确认点开时才开始解析，避免把划过的 App 留在内存里。
  const handlePointerDown = () => {
    if (!inactive && Capacitor.getPlatform() !== 'android') preloadApp(app.id);
  };
  const handleClick = () => {
    if (inactive) return;
    if (Capacitor.getPlatform() === 'android') preloadApp(app.id);
    onClick(app.id);
  };

  // Standard sizes
  const sizeClasses =
    size === 'lg' ? 'w-[4.25rem] h-[4.25rem]' :
    size === 'sm' ? 'w-[2.75rem] h-[2.75rem]' :
    'w-[3.5rem] h-[3.5rem]';

  // 动森彩蛋模式：整机统一 NookPhone 外观，连用户自定义图标也一并盖掉。
  if (isNook) {
    const tileColor = NOOK_TILE_COLORS[app.color] || NOOK_TILE_COLORS.slate;
    return (
      <button
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        className="flex flex-col items-center gap-1.5 group relative active:scale-95 transition-transform duration-200"
        style={{ WebkitTapHighlightColor: 'transparent' }}
      >
        {/* NookPhone 圆角方块瓦片：纯平面，无边框/无阴影/无高光（对齐参考图） */}
        <div
          className={`${sizeClasses} relative flex items-center justify-center overflow-hidden`}
          style={{ backgroundColor: tileColor, borderRadius: '34%' }}
        >
          {packageIconUrl
            ? <img src={packageIconUrl} alt="" className="w-full h-full object-cover pointer-events-none" />
            : (
              <div className="w-[78%] h-[78%] relative" style={initial ? { color: '#FFF8E7' } : undefined}>
                {initial ?? getAcnhIcon(app.id)}
              </div>
            )}
        </div>
        {!hideLabel && (
          <span
            className={`${size === 'sm' ? 'text-[9px] tracking-wide' : 'text-[10.5px] tracking-wide'} font-bold max-w-full truncate ${variant === 'dock' ? 'hidden' : 'block'}`}
            style={{ color: contentColor }}
          >
            {app.name}
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      className="flex flex-col items-center gap-1.5 group relative active:scale-95 transition-transform duration-200"
      style={{ WebkitTapHighlightColor: 'transparent' }}
    >
      {/* #409 的“保留透明图标原轮廓”改为可选；默认继续使用原来的系统圆角底框。 */}
      <div
        className={`${sizeClasses} relative flex items-center justify-center ${preserveCustomOutline ? '' : isPaperDesktop ? `
          rounded-[1.1rem] border
          transition-[transform,background-color,box-shadow] duration-200
          group-hover:-translate-y-0.5
        ` : `
        bg-white/40 rounded-[1.125rem]
        border border-white/35
        shadow-[0_4px_12px_rgba(0,0,0,0.16)]
        group-hover:bg-white/50 group-hover:border-white/50
      `}`}
        style={!preserveCustomOutline && isPaperDesktop ? {
          background: 'rgba(224,221,215,0.42)',
          borderColor: 'rgba(91,72,51,0.075)',
          boxShadow: '0 4px 12px rgba(91,72,51,0.055)',
        } : undefined}
      >

        {/* 图标里的图都不接触摸：手指按到的是外面的按钮，长按才会进整理模式，而不是弹出系统的图片菜单。 */}
        {packageIconUrl ? (
            <img src={packageIconUrl} className="w-full h-full object-cover rounded-[1.2rem] pointer-events-none" alt={app.name} loading="lazy" />
        ) : customIconUrl ? (
            <img
              src={customIconUrl}
              className={`pointer-events-none w-full h-full ${preserveCustomOutline ? 'object-contain' : 'object-cover rounded-[1.2rem]'}`}
              alt={app.name}
              loading="lazy"
            />
        ) : (
            <div 
                className={isPaperDesktop
                  ? 'w-[47%] h-[47%] opacity-80'
                  : reducedBlur
                    ? 'w-[50%] h-[50%] opacity-90'
                    : 'w-[50%] h-[50%] drop-shadow-[0_2px_5px_rgba(0,0,0,0.3)] opacity-90'}
                style={{ color: contentColor }}
            >
                 {initial ?? <IconComponent className="w-full h-full" />}
            </div>
        )}
      </div>
      
      {!hideLabel && (
        <span
            className={`${size === 'sm' ? 'text-[8.5px]' : 'text-[10px]'} ${isPaperDesktop ? 'tracking-[0.08em] font-semibold opacity-75' : 'tracking-widest font-bold uppercase opacity-80 text-shadow-md'} transition-opacity max-w-full truncate ${variant === 'dock' ? 'hidden' : 'block'}`}
            style={{ color: contentColor }}
        >
          {app.name}
        </span>
      )}
    </button>
  );
});

// 其它皮肤的抽屉仍可以单独使用 AppIcon。
const AppIcon = React.memo((props: AppIconProps) => {
  const { customIcons, theme } = useOS();
  return <AppIconView {...props} customIcon={customIcons[props.app.id]} appearance={iconAppearance(theme, isReducedBlurActive())} />;
});

export default AppIcon;
