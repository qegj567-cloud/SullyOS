/**
 * 桌面图标的尺寸：图标方块边长和它到下面名字的间距（rem）。图标（components/os/AppIcon.tsx）和
 * 自定义 App 组件下面那一行名字（apps/Launcher.tsx 的 App 组件样式、utils/launcherWidgetGallery.ts 的预览尺寸）共用这一份，
 * 组件的底边和同一行图标的底边齐平、名字和图标的名字在同一条线上，靠的就是两边用同一组数。
 */
export const APP_ICON_SIZE_REM = { sm: 2.75, md: 3.5 } as const;
export const APP_ICON_LABEL_GAP_REM = 0.375;
/**
 * 手机上一行高、两格以上的组件（2×1、4×1）的高：从图标上沿到图标名字的下沿。只有图标那么高（3.5rem）时，两行字上下太挤、左右又显得空。
 * iOS 没有这个规格，这一条是自己定的。
 */
export const LOW_WIDGET_HEIGHT_REM = 4.625;
/** 预览按像素算尺寸时用的根字号。 */
export const ROOT_FONT_PX = 16;
