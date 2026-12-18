/**
 * 组件库里的实时预览：用桌面同一个组件、同一份数据渲染，按桌面一格的真实大小排版，放不下再整体等比缩小。
 */
import React, { useLayoutEffect, useMemo, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import { fitScale, wallpaperBackgroundImage, widgetPreviewBox, widgetReservesCaption, widgetSlotBox, type LauncherCellMetrics } from '../../../utils/launcherWidgetGallery';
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

/**
 * 一个组件的预览。editing=true 让点击不触发组件自己的动作；id 带 `#preview`，不会和桌面上的实例撞。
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
    if (widgetReservesCaption(kind)) return <SlotPreview kind={kind} size={size} metrics={metrics} maxWidth={maxWidth} maxHeight={maxHeight} />;
    const box = widgetPreviewBox(size, metrics);
    const scale = fitScale(box, maxWidth, maxHeight);
    return (
        <div className="relative shrink-0 pointer-events-none" style={{ width: box.width * scale, height: box.height * scale }} {...{ inert: '' }}>
            <div
                className="launcher-cell sully-widget absolute left-0 top-0"
                data-widget-kind={kind}
                data-widget-size={`${w}x${h}`}
                style={{ width: box.width, height: box.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}
            >
                <Widget id={`widget:${kind}#preview`} size={size} config={EMPTY_WIDGET_CONFIG} editing staticPreview={false} />
            </div>
        </div>
    );
});

/**
 * 自定义 App 的组件：照桌面的结构画整块占格，本体矮一行、下面是 App 的名字（apps/Launcher.tsx 里 App 组件那条样式），
 * 加上桌面之前看到的就是加上之后的样子。行距放进 --launcher-row-gap，和桌面网格上的一样。
 */
function SlotPreview({ kind, size, metrics, maxWidth, maxHeight }: {
    kind: string;
    size: { w: number; h: number };
    metrics: LauncherCellMetrics;
    maxWidth: number;
    maxHeight: number;
}) {
    const Widget = launcherWidgetComponent(kind);
    const box = widgetSlotBox(size, metrics);
    const scale = fitScale(box, maxWidth, maxHeight);
    return (
        <div className="relative shrink-0 pointer-events-none" style={{ width: box.width * scale, height: box.height * scale }} {...{ inert: '' }}>
            <div
                className="launcher-cell launcher-widget-slot absolute left-0 top-0"
                style={{ width: box.width, height: box.height, transform: `scale(${scale})`, transformOrigin: '0 0', '--launcher-row-gap': `${metrics.rowGap}px` } as React.CSSProperties}
            >
                <div className="launcher-widget-face sully-widget" data-widget-kind={kind} data-widget-size={`${size.w}x${size.h}`}
                    style={{ '--launcher-widget-ratio': size.w / size.h, '--launcher-widget-rows': size.h } as React.CSSProperties}>
                    <Widget id={`widget:${kind}#preview`} size={size} config={EMPTY_WIDGET_CONFIG} editing staticPreview={false} />
                </div>
            </div>
        </div>
    );
}
