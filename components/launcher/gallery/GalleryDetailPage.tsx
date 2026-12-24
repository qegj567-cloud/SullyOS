/**
 * 组件库详情页：一个 App 下每种组件的每个尺寸各占一页，左右滑切换，底部「添加组件」按当前页的种类和尺寸加到桌面。
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { CaretLeft, CaretRight, Plus, X } from '@phosphor-icons/react';
import type { WidgetSize } from '../../../utils/launcherWidgetKinds';
import type { GalleryApp, GalleryPage, LauncherCellMetrics } from '../../../utils/launcherWidgetGallery';
import { GalleryAppIcon } from './GalleryAppIcon';
import { WallpaperLayer, WidgetPreview, useElementSize } from './WidgetPreview';

/** 预览离壁纸底子边缘留的空 */
const PREVIEW_INSET = 20;
// 触屏上隐藏且不挡横滑（手指本身就能滑），有鼠标的设备才显示
const PAGE_BUTTON = 'absolute top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center [@media(hover:none)]:opacity-0 [@media(hover:none)]:pointer-events-none';
const PAGE_BUTTON_DOT = 'w-7 h-7 rounded-full flex items-center justify-center bg-black/25 text-white';

export function GalleryHeader({ title, icon, onBack, onClose }: {
    title: string;
    icon?: React.ReactNode;
    /** 不传就只留右上角关闭（一个面板只有一个出口）；系统返回手势照样退回组件库主页 */
    onBack?: () => void;
    onClose: () => void;
}) {
    return (
        <div className={`shrink-0 flex items-center gap-1 pt-1 pb-1 ${onBack ? 'px-2' : 'pl-5 pr-2'}`}>
            {onBack && (
                <button type="button" aria-label="返回" onClick={onBack} className="w-11 h-11 flex items-center justify-center rounded-full active:opacity-60">
                    <CaretLeft className="w-[22px] h-[22px]" weight="bold" />
                </button>
            )}
            {icon}
            <span className={`flex-1 min-w-0 truncate text-[17px] font-semibold ${onBack ? 'ml-1.5' : ''}`}>{title}</span>
            <GalleryCloseButton onClose={onClose} />
        </div>
    );
}

export function GalleryCloseButton({ onClose }: { onClose: () => void }) {
    return (
        <button type="button" aria-label="关闭组件库" onClick={onClose} className="w-11 h-11 shrink-0 flex items-center justify-center active:opacity-60">
            <span className="w-[30px] h-[30px] rounded-full flex items-center justify-center bg-[color:var(--wg-fill)] text-[color:var(--wg-muted)]">
                <X className="w-[15px] h-[15px]" weight="bold" />
            </span>
        </button>
    );
}

export function GalleryDetailPage({ app, pages, initialIndex, metrics, onAdd, onBack, onClose }: {
    app: GalleryApp;
    pages: GalleryPage[];
    initialIndex: number;
    metrics: LauncherCellMetrics;
    onAdd: (kind: string, size: WidgetSize) => void;
    onBack: () => void;
    onClose: () => void;
}) {
    const [index, setIndex] = useState(initialIndex);
    const pagerRef = useRef<HTMLDivElement>(null);
    const area = useElementSize(pagerRef);

    // 从推荐区点进来时直接停在那一页
    useLayoutEffect(() => {
        const pager = pagerRef.current;
        if (pager) pager.scrollLeft = initialIndex * pager.clientWidth;
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const onScroll = () => {
        const pager = pagerRef.current;
        if (!pager || !pager.clientWidth) return;
        const next = Math.min(pages.length - 1, Math.max(0, Math.round(pager.scrollLeft / pager.clientWidth)));
        setIndex(current => (current === next ? current : next));
    };

    const goTo = (target: number) => {
        const pager = pagerRef.current;
        pager?.scrollTo({ left: target * pager.clientWidth, behavior: 'smooth' });
    };

    const current = pages[index] ?? pages[0];
    if (!current) return null;

    return (
        <div className="h-full flex flex-col short:overflow-y-auto">
            <GalleryHeader title={app.name} icon={<GalleryAppIcon app={app.app} size={28} />} onBack={onBack} onClose={onClose} />
            <div className="shrink-0 px-6 pt-3 pb-4 short:pt-0 short:pb-2 text-center">
                <h3 className="text-[26px] short:text-[20px] leading-tight font-bold truncate">{current.def.name}</h3>
                <p className="mt-1.5 short:mt-0.5 text-[15px] leading-snug text-[color:var(--wg-muted)] line-clamp-2 min-h-[2.6em] short:min-h-0">{current.def.description}</p>
            </div>
            <WallpaperLayer className="flex-1 min-h-0 short:min-h-[140px] mx-5 rounded-[28px]">
                <div
                    ref={pagerRef}
                    onScroll={onScroll}
                    className="absolute inset-0 flex overflow-x-auto overflow-y-hidden snap-x snap-mandatory overscroll-x-contain no-scrollbar"
                >
                    {pages.map((page, i) => (
                        <div key={`${page.def.kind} ${page.size.w}x${page.size.h}`} className="w-full h-full shrink-0 snap-center snap-always flex items-center justify-center">
                            {/* 只挂当前页和左右相邻页，组件多的 App 不至于一下子跑十几个组件的取数 */}
                            {Math.abs(i - index) <= 1 && area.width > 0 && (
                                <WidgetPreview
                                    kind={page.def.kind}
                                    w={page.size.w}
                                    h={page.size.h}
                                    metrics={metrics}
                                    maxWidth={area.width - PREVIEW_INSET * 2}
                                    maxHeight={area.height - PREVIEW_INSET * 2}
                                />
                            )}
                        </div>
                    ))}
                </div>
                {/* 鼠标用户没法横滑，给两个翻页按钮 */}
                {index > 0 && (
                    <button type="button" aria-label="上一个尺寸" onClick={() => goTo(index - 1)} className={`${PAGE_BUTTON} left-0`}>
                        <span className={PAGE_BUTTON_DOT}><CaretLeft className="w-4 h-4" weight="bold" /></span>
                    </button>
                )}
                {index < pages.length - 1 && (
                    <button type="button" aria-label="下一个尺寸" onClick={() => goTo(index + 1)} className={`${PAGE_BUTTON} right-0`}>
                        <span className={PAGE_BUTTON_DOT}><CaretRight className="w-4 h-4" weight="bold" /></span>
                    </button>
                )}
            </WallpaperLayer>
            <div aria-hidden="true" className="shrink-0 flex flex-wrap justify-center gap-[7px] px-6 pt-4 short:pt-2">
                {pages.map((page, i) => (
                    <span key={`${page.def.kind} ${page.size.w}x${page.size.h}`} className="w-[7px] h-[7px] rounded-full transition-opacity"
                        style={{ background: 'var(--wg-fg)', opacity: i === index ? 0.85 : 0.22 }} />
                ))}
            </div>
            <div className="shrink-0 px-6 pt-4 short:pt-2" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 1rem)' }}>
                <button
                    type="button"
                    onClick={() => { onAdd(current.def.kind, current.size); onClose(); }}
                    className="w-full min-h-[50px] rounded-full flex items-center justify-center gap-1.5 bg-[color:var(--wg-accent)] text-white text-[17px] font-semibold active:scale-[0.98] transition-transform"
                >
                    <Plus className="w-[18px] h-[18px]" weight="bold" />
                    添加组件
                </button>
            </div>
        </div>
    );
}
