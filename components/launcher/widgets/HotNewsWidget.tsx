/**
 * 热点榜：本机存着的最近一次热点快照，一行一条标题，前三条带「热」。抬头写快照是多久前抓的。
 * 2×2 显示 3 条，4×2 显示 4 条并带平台名，4×4 显示 8 条。只读库不联网；点击打开热点 App（不打开条目链接）。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent } from '../WidgetCard';
import { useHotNews } from '../widgetData/life';
import { updatedAgoText } from '../../../utils/launcherWidgetData/life';

const KIND = 'hotNews';
const DIVIDER = 'color-mix(in srgb, currentColor 14%, transparent)';

const HotNewsWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const accent = useWidgetAccent(AppID.HotNews);
    const count = size.h >= 4 ? 8 : size.w >= 4 ? 4 : 3;
    const news = useHotNews(staticPreview, count);
    const withSource = size.w >= 4;

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={() => openApp(AppID.HotNews)} className="flex flex-col gap-1 p-3.5">
            <WidgetAppHeader app={AppID.HotNews} title="热点榜"
                right={news && <span className="sully-widget-time shrink-0 text-[10px] font-medium opacity-60 tabular-nums">{updatedAgoText(news.fetchedAt)}</span>} />
            {news === null && <WidgetPlaceholder>还没抓到过热点，点开看看</WidgetPlaceholder>}
            {news && (
                <span className="flex-1 min-h-0 flex flex-col justify-around">
                    {news.rows.map((row, index) => (
                        <span key={index} className="sully-widget-row flex items-center gap-2 min-w-0 py-0.5 border-b last:border-b-0" style={{ borderColor: DIVIDER }}>
                            <span className={`sully-widget-label shrink-0 w-3.5 text-center text-[12px] font-bold tabular-nums ${row.hot ? '' : 'opacity-50'}`}
                                style={row.hot ? { color: accent } : undefined}>{index + 1}</span>
                            <span className="sully-widget-text flex-1 min-w-0 truncate text-[12px] font-medium">{row.title}</span>
                            {row.hot && (
                                <span className="sully-widget-label shrink-0 px-1 rounded text-[9px] font-bold leading-[14px]"
                                    style={{ color: accent, background: 'color-mix(in srgb, currentColor 16%, transparent)' }}>热</span>
                            )}
                            {withSource && row.source && <span className="sully-widget-meta shrink-0 text-[10px] opacity-55">{row.source}</span>}
                        </span>
                    ))}
                </span>
            )}
        </WidgetCard>
    );
};

export default HotNewsWidget;
