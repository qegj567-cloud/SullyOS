/**
 * 纪念日：还没到的里面最近的一条，显示「还有 N 天」/「就是今天」；没有未来的就显示最近过去的一条「已经 N 天」。
 * 纪念日是一次性的日期，不按年循环。「今天」按设备时间。一条都没有时引导去时光契约添加。点击打开时光契约。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetCard, WidgetPlaceholder } from '../WidgetCard';
import { useWidgetAnniversary } from '../widgetData';
import { anniversaryDaysText } from '../../../utils/launcherWidgetData';

const KIND = 'anniversary';

const AnniversaryWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const pick = useWidgetAnniversary(staticPreview);
    const open = () => openApp(AppID.Schedule);
    const compact = size.h < 2;

    if (!pick) {
        // undefined = 还在读，先留空；null = 一条都没有
        return (
            <WidgetCard kind={KIND} size={size} label={pick === null ? '还没有纪念日，去添加' : '纪念日'} editing={editing} onClick={open}
                className={`flex flex-col justify-center ${compact ? 'px-3.5 gap-0.5' : 'p-3.5 gap-1.5'}`}>
                <span className="sully-widget-title block text-[11px] font-semibold opacity-65">纪念日</span>
                {pick === null && <WidgetPlaceholder>还没有纪念日{compact ? '' : '，点这里去时光契约添加一个'}</WidgetPlaceholder>}
            </WidgetCard>
        );
    }

    const { anniversary, days, state } = pick;
    const text = anniversaryDaysText(pick);
    const label = `纪念日「${anniversary.title}」，${text}`;
    const prefix = state === 'future' ? '还有' : state === 'past' ? '已经' : '';
    const value = state === 'today'
        ? <span className="sully-widget-value">就是今天</span>
        : (
            <>
                <span className="sully-widget-label text-[11px] font-semibold opacity-65">{prefix}</span>
                <span className="sully-widget-value tabular-nums">{Math.abs(days)}</span>
                <span className="sully-widget-label text-[11px] font-semibold opacity-65">天</span>
            </>
        );

    if (compact) {
        return (
            <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={open}
                className="flex items-center gap-2 px-3.5">
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="sully-widget-title block text-[13px] font-bold truncate">{anniversary.title}</span>
                    <span className="sully-widget-time block text-[10px] opacity-60 tabular-nums">{anniversary.date}</span>
                </span>
                <span className="shrink-0 flex items-baseline gap-0.5 text-[20px] font-bold leading-none">{value}</span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={open}
            className="flex flex-col p-3.5">
            <span className="sully-widget-header flex items-center justify-between gap-2 text-[10.5px] font-semibold opacity-65">
                <span className="truncate">纪念日</span>
                <span className="sully-widget-time shrink-0 tabular-nums">{anniversary.date}</span>
            </span>
            <span className="sully-widget-title mt-1.5 text-[15px] font-bold leading-snug line-clamp-2 break-words">{anniversary.title}</span>
            <span className="flex-1" />
            <span className={`flex items-baseline gap-1 font-bold leading-none ${state === 'today' ? 'text-[22px]' : 'text-[34px]'}`}>{value}</span>
        </WidgetCard>
    );
};

export default AnniversaryWidget;
