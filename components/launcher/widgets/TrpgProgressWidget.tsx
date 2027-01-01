/**
 * 冒险进度：最近玩的一局跑团。标题、主题、地点、GM 的最后一句话，和 HP / SAN / 金币。
 * 2×2 上下排，数值在底下一行；4×2 左边是标题和台词，右边一列数值。点击打开 TRPG。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useTrpgProgress } from '../widgetData/archive';
import type { TrpgProgressView } from '../../../utils/launcherWidgetData/archive';

const KIND = 'trpgProgress';
const DIVIDER: React.CSSProperties = { borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' };

const stats = (view: TrpgProgressView) => [['HP', view.health], ['SAN', view.sanity], ['金币', view.gold]] as const;

const TrpgProgressWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const view = useTrpgProgress(staticPreview);
    const accent = useWidgetAccent(AppID.Game);
    const open = () => openApp(AppID.Game);

    if (!view) {
        return (
            <WidgetCard kind={KIND} size={size} label="冒险进度" editing={editing} onClick={open}
                className="flex flex-col gap-2 p-3.5">
                <WidgetAppHeader app={AppID.Game} title="冒险进度" />
                {view === null && <WidgetPlaceholder className="flex-1 flex items-center">暂无跑团记录，请前往 TRPG 创建</WidgetPlaceholder>}
            </WidgetCard>
        );
    }

    const header = <WidgetAppHeader app={AppID.Game} title="冒险进度"
        right={view.themeLabel && <span className="sully-widget-label shrink-0 text-[10px] font-bold" style={{ color: accent }}>{view.themeLabel}</span>} />;
    const story = (lines: string) => (
        <>
            <span className="sully-widget-title block text-[14px] leading-tight font-bold truncate">{view.title}</span>
            {view.location && <span className="sully-widget-meta block text-[10.5px] leading-tight opacity-65 truncate">{view.location}</span>}
            {view.gmLine && <span className={`sully-widget-text mt-0.5 text-[11.5px] leading-snug break-words opacity-90 ${lines}`}>{view.gmLine}</span>}
        </>
    );

    if (size.w >= 4) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open}
                className="flex flex-col gap-2 p-3.5">
                {header}
                <span className="flex-1 min-h-0 flex gap-3">
                    <span className="flex-1 min-w-0 flex flex-col">{story('line-clamp-3')}</span>
                    <span className="shrink-0 w-[5.5rem] flex flex-col justify-center">
                        {stats(view).map(([name, value], index) => (
                            <span key={name} className={`sully-widget-row flex items-baseline gap-2 py-1 ${index ? 'border-t' : ''}`} style={index ? DIVIDER : undefined}>
                                <span className="sully-widget-label shrink-0 text-[10px] font-semibold opacity-65">{name}</span>
                                <span className="sully-widget-value flex-1 min-w-0 truncate text-right text-[14px] font-bold tabular-nums">{value}</span>
                            </span>
                        ))}
                    </span>
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open}
            className="flex flex-col gap-1.5 p-3.5">
            {header}
            <span className="flex-1 min-h-0 flex flex-col">{story('line-clamp-1')}</span>
            <span className="sully-widget-row grid grid-cols-3 pt-1.5 border-t" style={DIVIDER}>
                {stats(view).map(([name, value]) => (
                    <span key={name} className="min-w-0 flex flex-col">
                        <span className="sully-widget-label text-[9.5px] font-semibold opacity-65">{name}</span>
                        <span className="sully-widget-value text-[13px] font-bold leading-tight tabular-nums truncate">{value}</span>
                    </span>
                ))}
            </span>
        </WidgetCard>
    );
};

export default TrpgProgressWidget;
