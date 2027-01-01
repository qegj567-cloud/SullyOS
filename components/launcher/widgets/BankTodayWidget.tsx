/**
 * 今日预算：今天（设备日期）花了多少，对比存钱罐的日预算。2×2 是一个进度环，环里写还剩多少；2×1 是小环加一行金额。
 * 没设日预算时只显示今天花了多少。点击打开存钱罐。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent, useWidgetLook } from '../WidgetCard';
import { WidgetMeter } from '../WidgetMeter';
import { useBankToday } from '../widgetData/life';
import { formatMoney } from '../../../utils/format';
import { goalRatio } from '../../../utils/launcherWidgetData/life';

const KIND = 'bankToday';
const DIVIDER = 'color-mix(in srgb, currentColor 14%, transparent)';

/** 进度环：比例只画在 canvas 里（WidgetMeter），环中间的字叠在上面。 */
const Ring = ({ ratio, accent, track, staticPreview, className, children }: {
    ratio: number; accent: string; track: string; staticPreview: boolean; className: string; children?: React.ReactNode;
}) => (
    <span className={`relative shrink-0 flex items-center justify-center ${className}`}>
        <WidgetMeter shape="ring" fraction={ratio} color={accent} trackColor={track} staticPreview={staticPreview} className="absolute inset-0 w-full h-full" />
        {children && <span className="relative">{children}</span>}
    </span>
);

const BankTodayWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const { color } = useWidgetLook();
    const accent = useWidgetAccent(AppID.Bank) || color;
    const today = useBankToday(staticPreview);
    const { currency, spent, budget } = today || { currency: '¥', spent: 0, budget: 0 };
    const money = (value: number) => `${currency}${formatMoney(value)}`;
    // 还在读的时候数字先淡着，免得 0 闪一下当成真的
    const valueOpacity = today ? undefined : 0.35;
    const ratio = goalRatio(spent, budget);
    const remaining = budget - spent;
    const remainingLabel = remaining < 0 ? '超支' : '还剩';
    const open = () => openApp(AppID.Bank);

    if (size.h < 2) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex items-center gap-2 px-3">
                {budget > 0 && <Ring ratio={ratio} accent={accent} track={color} staticPreview={staticPreview} className="w-9 h-9" />}
                <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                    {/* 有环时横向只剩七十多像素，抬头让给数字 */}
                    {budget <= 0 && <WidgetAppHeader app={AppID.Bank} title="今日预算" />}
                    <span className="sully-widget-row flex items-baseline gap-1 min-w-0">
                        {budget > 0 && <span className="sully-widget-label shrink-0 text-[10.5px] font-semibold opacity-65">今日</span>}
                        <span className="sully-widget-value min-w-0 truncate text-[16px] font-bold leading-tight tabular-nums" style={{ opacity: valueOpacity }}>{money(spent)}</span>
                        {budget <= 0 && today && <WidgetPlaceholder className="!text-[10.5px] min-w-0 truncate">未设置日预算</WidgetPlaceholder>}
                    </span>
                    {budget > 0 && <span className="sully-widget-meta block truncate text-[10.5px] font-semibold opacity-65 tabular-nums" style={{ opacity: valueOpacity }}>{remainingLabel} {money(Math.abs(remaining))}</span>}
                </span>
            </WidgetCard>
        );
    }

    if (budget <= 0) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col p-3.5">
                <WidgetAppHeader app={AppID.Bank} title="今日预算" />
                <span className="flex-1" />
                <span className="sully-widget-label block text-[11px] font-semibold opacity-65">今日支出</span>
                <span className="sully-widget-value block mt-0.5 text-[26px] font-bold leading-tight tabular-nums truncate" style={{ opacity: valueOpacity }}>{money(spent)}</span>
                {today && <WidgetPlaceholder className="mt-1">未设置日预算，请前往存钱罐设置</WidgetPlaceholder>}
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open} className="flex flex-col p-3.5 gap-1.5">
            <WidgetAppHeader app={AppID.Bank} title="今日预算" />
            <span className="flex-1 min-h-0 flex items-center justify-center">
                <Ring ratio={ratio} accent={accent} track={color} staticPreview={staticPreview} className="h-full aspect-square max-h-[5.5rem]">
                    <span className="flex flex-col items-center leading-none" style={{ opacity: valueOpacity }}>
                        <span className="sully-widget-label text-[9.5px] font-semibold opacity-65">{remainingLabel}</span>
                        <span className="sully-widget-value mt-0.5 text-[14px] font-bold tabular-nums">{money(Math.abs(remaining))}</span>
                    </span>
                </Ring>
            </span>
            <span className="sully-widget-row flex items-baseline gap-2 min-w-0 pt-1 border-t" style={{ borderColor: DIVIDER }}>
                <span className="sully-widget-label shrink-0 text-[10.5px] font-semibold opacity-65">已花</span>
                <span className="sully-widget-value flex-1 min-w-0 truncate text-right text-[12px] font-semibold tabular-nums" style={{ opacity: valueOpacity }}>{money(spent)} / {money(budget)}</span>
            </span>
        </WidgetCard>
    );
};

export default BankTodayWidget;
