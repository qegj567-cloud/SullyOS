
import React from 'react';
import { AppID, type AppConfig, type OSTheme } from '../../types';
import { Icons } from '../../constants';
import { isPaperWallpaper, useOS } from '../../context/OSContext';
import { useLauncherImage } from './launcherImages';
import { getAcnhIcon } from './acnhIcons';
import { preloadApp, waitForAppClick } from './appPreload';
import { isReducedBlurActive } from '../../utils/blurPolicy';
import { customAppIconSrc, customAppInitial } from '../customApps/CustomAppIcon';
import { useFeedbackUnread } from '../../utils/community/seen';
import { APP_ICON_LABEL_GAP_REM, APP_ICON_SIZE_REM } from '../../utils/appIconMetrics';

interface AppIconProps {
  app: AppConfig;
  onClick: (id: AppID) => void;
  size?: 'sm' | 'md';
  variant?: 'default' | 'dock';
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

/**
 * 图标下面那一行名字。桌面上自定义 App 组件下面的名字（components/launcher/widgets/CustomAppWidget.tsx）也用它，
 * 字体、字号、颜色、阴影、截断和图标的名字完全一样。
 */
export function AppIconLabel({ name, appearance, size = 'md', contentColor, className = '' }: {
  name: string;
  appearance: Pick<IconAppearance, 'isNook' | 'isPaperDesktop'>;
  size?: 'sm' | 'md';
  contentColor: string;
  className?: string;
}) {
  const text = appearance.isNook
    ? `${size === 'sm' ? 'text-[9px] tracking-wide' : 'text-[10.5px] tracking-wide'} font-bold`
    : `${size === 'sm' ? 'text-[8.5px]' : 'text-[10px]'} ${appearance.isPaperDesktop ? 'tracking-[0.08em] font-semibold opacity-75' : 'tracking-widest font-bold uppercase opacity-80 text-shadow-md'} transition-opacity`;
  return <span className={`sully-app-icon-label ${text} max-w-full truncate ${className}`} style={{ color: contentColor }}>{name}</span>;
}

/** 图标方块的边长，和桌面上 App 组件下面名字的位置同一个来源（utils/appIconMetrics.ts）。 */
const iconBoxStyle = (size: 'sm' | 'md'): React.CSSProperties => ({ width: `${APP_ICON_SIZE_REM[size]}rem`, height: `${APP_ICON_SIZE_REM[size]}rem` });
const ICON_BUTTON_STYLE: React.CSSProperties = { WebkitTapHighlightColor: 'transparent', gap: `${APP_ICON_LABEL_GAP_REM}rem` };

/** 图标右上角的未读数，0 不显示。底栏的聊天和「使用帮助」共用。 */
export const AppIconBadge: React.FC<{ count: number }> = ({ count }) => (count > 0 ? (
  <div className="sully-app-icon-badge absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full text-white text-[9px] flex items-center justify-center border-2 border-white/20 shadow-sm font-bold pointer-events-none animate-pop-in">
    {count > 9 ? '9+' : count}
  </div>
) : null);

/** 自己的反馈有没看的新回复。单独订阅，数目变了只重画角标。 */
const FeedbackBadge: React.FC = () => <AppIconBadge count={useFeedbackUnread()} />;

// 网格和底栏由桌面统一读外观。图标本身不订阅整个 OS，消息、时钟等变化就不会唤醒每个图标。
export const AppIconView = React.memo(({ app, onClick, size = 'md', variant = 'default', contentColorOverride, customAppIcon, customIcon, appearance, inactive }: AppIconProps & {
  customIcon?: string;
  appearance: IconAppearance;
  inactive?: boolean;
}) => {
  const { isNook, isPaperDesktop, reducedBlur } = appearance;
  const IconComponent = Icons[app.icon] || Icons.Settings;
  const isCustomApp = customAppIcon !== undefined;
  const packageIconUrl = isCustomApp ? customAppIconSrc(customAppIcon) : undefined;
  const { src: customIconUrl, pending } = useLauncherImage(isNook || packageIconUrl ? undefined : customIcon);
  const initial = isCustomApp && !packageIconUrl
    ? <span className="w-full h-full flex items-center justify-center text-[1.5rem] font-bold leading-none">{customAppInitial(app.name)}</span>
    : null;
  const preserveCustomOutline = (!!customIconUrl || pending) && appearance.preserveCustomIconOutlines;
  // 动森皮肤下标签用深棕色，其余优先采用宿主皮肤传入的 contentColorOverride，其次沿用主题 contentColor。
  const contentColor = contentColorOverride ?? appearance.contentColor;

  const handlePointerDown = () => {
    if (!inactive && !waitForAppClick()) preloadApp(app.id);
  };
  const handleClick = () => {
    if (inactive) return;
    if (waitForAppClick()) preloadApp(app.id);
    onClick(app.id);
  };

  // 动森彩蛋模式：整机统一 NookPhone 外观，连用户自定义图标也一并盖掉。
  if (isNook) {
    const tileColor = NOOK_TILE_COLORS[app.color] || NOOK_TILE_COLORS.slate;
    return (
      <button
        onClick={handleClick}
        onPointerDown={handlePointerDown}
        className="sully-app-icon flex flex-col items-center group relative active:scale-95 transition-transform duration-200"
        style={ICON_BUTTON_STYLE}
      >
        {/* NookPhone 圆角方块瓦片：纯平面，无边框/无阴影/无高光（对齐参考图） */}
        <div
          className="sully-app-icon-tile relative flex items-center justify-center overflow-hidden"
          style={{ ...iconBoxStyle(size), backgroundColor: tileColor, borderRadius: '34%' }}
        >
          {packageIconUrl
            ? <img src={packageIconUrl} alt="" className="sully-app-icon-image w-full h-full object-cover pointer-events-none" />
            : (
              <div className="sully-app-icon-glyph w-[78%] h-[78%] relative" style={initial ? { color: '#FFF8E7' } : undefined}>
                {initial ?? getAcnhIcon(app.id)}
              </div>
            )}
        </div>
        <AppIconLabel name={app.name} appearance={appearance} size={size} contentColor={contentColor} className={variant === 'dock' ? 'hidden' : 'block'} />
        {app.id === AppID.FAQ && <FeedbackBadge />}
      </button>
    );
  }

  return (
    <button
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      className="sully-app-icon flex flex-col items-center group relative active:scale-95 transition-transform duration-200"
      style={ICON_BUTTON_STYLE}
    >
      {/* #409 的“保留透明图标原轮廓”改为可选；默认继续使用原来的系统圆角底框。 */}
      <div
        className={`sully-app-icon-tile relative flex items-center justify-center ${preserveCustomOutline ? '' : isPaperDesktop ? `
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
          ...iconBoxStyle(size),
          background: 'rgba(224,221,215,0.42)',
          borderColor: 'rgba(91,72,51,0.075)',
          boxShadow: '0 4px 12px rgba(91,72,51,0.055)',
        } : iconBoxStyle(size)}
      >

        {/* 图标里的图都不接触摸：手指按到的是外面的按钮，长按才会进整理模式，而不是弹出系统的图片菜单。 */}
        {packageIconUrl ? (
            <img src={packageIconUrl} className="sully-app-icon-image w-full h-full object-cover rounded-[1.2rem] pointer-events-none" alt={app.name} loading="lazy" />
        ) : customIconUrl ? (
            <img
              src={customIconUrl}
              className={`sully-app-icon-image pointer-events-none w-full h-full ${preserveCustomOutline ? 'object-contain' : 'object-cover rounded-[1.2rem]'}`}
              alt={app.name}
              loading={customIconUrl.startsWith('blob:') ? 'eager' : 'lazy'}
            />
        ) : pending ? null : (
            <div 
                className={isPaperDesktop
                  ? 'sully-app-icon-glyph w-[47%] h-[47%] opacity-80'
                  : reducedBlur
                    ? 'sully-app-icon-glyph w-[50%] h-[50%] opacity-90'
                    : 'sully-app-icon-glyph w-[50%] h-[50%] drop-shadow-[0_2px_5px_rgba(0,0,0,0.3)] opacity-90'}
                style={{ color: contentColor }}
            >
                 {initial ?? <IconComponent className="w-full h-full" />}
            </div>
        )}
      </div>
      
      <AppIconLabel name={app.name} appearance={appearance} size={size} contentColor={contentColor} className={variant === 'dock' ? 'hidden' : 'block'} />
      {app.id === AppID.FAQ && <FeedbackBadge />}
    </button>
  );
});

// 其它皮肤的抽屉仍可以单独使用 AppIcon。
const AppIcon = React.memo((props: AppIconProps) => {
  const { customIcons, theme } = useOS();
  return <AppIconView {...props} customIcon={customIcons[props.app.id]} appearance={iconAppearance(theme, isReducedBlurActive())} />;
});

export default AppIcon;
