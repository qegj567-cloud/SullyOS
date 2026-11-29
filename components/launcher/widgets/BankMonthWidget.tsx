/**
 * 本月收支（按设备时间的自然月）。2×2 显示支出、收入、结余；2×1 只显示支出和结余。
 * 银行只有日预算没有月预算，所以这里不显示预算。点击打开银行。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetCard } from '../WidgetCard';
import { useMonthLedger } from '../widgetData';
import { formatMoney } from '../../../utils/format';

const KIND = 'bankMonth';
const EMPTY = { currency: '¥', expense: 0, income: 0, balance: 0 };

const BankMonthWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const ledger = useMonthLedger(staticPreview);
    const { currency, expense, income, balance } = ledger || EMPTY;
    const money = (value: number) => `${value < 0 ? '−' : ''}${currency}${formatMoney(Math.abs(value))}`;
    const label = `本月支出 ${money(expense)}，收入 ${money(income)}，结余 ${money(balance)}`;
    const month = new Date().getMonth() + 1;
    // 还在读的时候数字先淡着，免得 0 闪一下当成真的
    const valueOpacity = ledger ? undefined : 0.35;

    if (size.h < 2) {
        return (
            <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={() => openApp(AppID.Bank)}
                className="flex flex-col justify-center gap-1 px-3.5">
                <span className="sully-widget-row flex items-baseline gap-2 min-w-0">
                    <span className="sully-widget-label shrink-0 text-[10.5px] font-semibold opacity-65">{month}月支出</span>
                    <span className="sully-widget-value flex-1 min-w-0 truncate text-right text-[17px] font-bold tabular-nums" style={{ opacity: valueOpacity }}>{money(expense)}</span>
                </span>
                <span className="sully-widget-row flex items-baseline gap-2 min-w-0">
                    <span className="sully-widget-label shrink-0 text-[10.5px] font-semibold opacity-65">结余</span>
                    <span className="sully-widget-value flex-1 min-w-0 truncate text-right text-[12px] font-semibold tabular-nums opacity-80" style={{ opacity: valueOpacity }}>{money(balance)}</span>
                </span>
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} label={label} editing={editing} onClick={() => openApp(AppID.Bank)}
            className="flex flex-col p-3.5">
            <span className="sully-widget-title block text-[11px] font-semibold opacity-65">{month}月支出</span>
            <span className="sully-widget-value block mt-0.5 text-[24px] font-bold leading-tight tabular-nums truncate" style={{ opacity: valueOpacity }}>{money(expense)}</span>
            <span className="flex-1" />
            {([['收入', income], ['结余', balance]] as const).map(([name, value]) => (
                <span key={name} className="sully-widget-row flex items-baseline gap-2 min-w-0 py-1 border-t" style={{ borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' }}>
                    <span className="sully-widget-label shrink-0 text-[10.5px] font-semibold opacity-65">{name}</span>
                    <span className="sully-widget-value flex-1 min-w-0 truncate text-right text-[13px] font-semibold tabular-nums" style={{ opacity: valueOpacity }}>{money(value)}</span>
                </span>
            ))}
        </WidgetCard>
    );
};

export default BankMonthWidget;
