/**
 * 组件库里的实时预览：用桌面同一个组件、同一份数据渲染，按桌面一格的真实大小排版，放不下再整体等比缩小。
 */
import React, { useLayoutEffect, useMemo, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import { fitScale, wallpaperBackgroundImage, widgetFaceBox, widgetReservesCaption, type LauncherCellMetrics } from '../../../utils/launcherWidgetGallery';
import { launcherWidgetComponent } from '../widgetRegistry';
import { EMPTY_WIDGET_CONFIG } from '../widgetTypes';

/** 元素的内容区大小，跟着 ResizeObserver 更新。 */
export function useElementSize(ref: React.RefObject<HTMLElement>): { width: number; height: number } {
    const [size, setSize] = useState({ width: 0, height: 0 });
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const update = () => setSize(prev => (prev.width === el.clientWidth && prev.height === el.clientHeight ? prev : { width: el.clientWidth, height: el.clientHeight }));
        update();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(update);
        observer.observe(el);
        return () => observer.disconnect();
    }, [ref]);
    return size;
}

/** 铺用户桌面壁纸的底子：毛玻璃卡片放在纯色面板上看不出样子。 */
export function WallpaperLayer({ className = '', children }: { className?: string; children?: React.ReactNode }) {
    const { theme } = useOS();
    return (
        <div className={`relative overflow-hidden bg-neutral-500 ${className}`}
            style={{ backgroundImage: wallpaperBackgroundImage(theme.wallpaper), backgroundSize: 'cover', backgroundPosition: 'center' }}>
            {children}
        </div>
    );
}

/** App 组件下面那一行名字占的高（间距加一行字）和两侧比卡面多出来的宽（components/launcher/widgets/CustomAppWidget.tsx 的 SourceCaption）。 */
const CAPTION_HEIGHT_PX = 24;
const CAPTION_SIDE_PX = 12;

/**
 * 一个组件的预览，照桌面的结构画，加上桌面之前看到的就是加上之后的样子。editing=true 让点击不触发组件自己的动作；id 带 `#preview`，不会和桌面上的实例撞。
 * 外层带 sully-widget 和 data-widget-kind/size，用户写的组件样式在这里也生效，和桌面上看到的一样。
 * 整块 inert：预览只给人看，点哪里由外面的按钮决定。
 */
export const WidgetPreview = React.memo(function WidgetPreview({ kind, w, h, metrics, maxWidth, maxHeight }: {
    kind: string;
    w: number;
    h: number;
    metrics: LauncherCellMetrics;
    maxWidth: number;
    maxHeight: number;
}) {
    const size = useMemo(() => ({ w, h }), [w, h]);
    const Widget = launcherWidgetComponent(kind);
    const caption = widgetReservesCaption(kind);
    const face = widgetFaceBox(size, metrics, caption);
    // 自定义 App 的组件下面还有一行 App 的名字，比卡面宽一点，一起算进预览的大小
    const pad = caption ? { x: CAPTION_SIDE_PX, bottom: CAPTION_HEIGHT_PX } : { x: 0, bottom: 0 };
    const box = { width: face.width + pad.x * 2, height: face.height + pad.bottom };
    const scale = fitScale(box, maxWidth, maxHeight);
    return (
        <div className="relative shrink-0 pointer-events-none" style={{ width: box.width * scale, height: box.height * scale }} {...{ inert: '' }}>
            <div
                className="launcher-cell launcher-widget-slot absolute left-0 top-0"
                style={{ width: box.width, height: box.height, padding: `0 ${pad.x}px ${pad.bottom}px`, transform: `scale(${scale})`, transformOrigin: '0 0' }}
            >
                <div className="launcher-widget-face sully-widget" data-widget-kind={kind} data-widget-size={`${w}x${h}`}>
                    <Widget id={`widget:${kind}#preview`} size={size} config={EMPTY_WIDGET_CONFIG} editing staticPreview={false} />
                </div>
            </div>
        </div>
    );
});
