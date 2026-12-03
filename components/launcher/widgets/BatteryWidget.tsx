/**
 * 电量：这台设备的电量和是否在充电。照 iOS 的电池组件：2×2 一个大圆环、中间是百分比，充电时带闪电；2×1 横排。
 * 读法见 subscribeBattery（原生壳走 @capacitor/device，网页走 navigator.getBattery）；两样都没有（iOS Safari）时显示读不到。
 * 不在充电且不超过 20% 时圆环变红，和 iOS 一样。点击没有动作。
 */
import React from 'react';
import { BatteryHigh, Lightning } from '@phosphor-icons/react';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetCard, WidgetPlaceholder, useWidgetLook } from '../WidgetCard';
import { useBattery } from '../widgetData/extra';
import { formatBatteryPercent, isBatteryLow } from '../../../utils/launcherWidgetData/extra';
import { SystemWidgetHeader } from './ExtraWidgetParts';
import { WidgetMeter } from '../WidgetMeter';

const KIND = 'battery';
const LOW_COLOR = '#ef4444';

const BatteryWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { color } = useWidgetLook();
    const reading = useBattery(staticPreview);
    const compact = size.h < 2;
    const header = <SystemWidgetHeader icon={<BatteryHigh className="w-full h-full" weight="bold" />} title="电量" />;

    if (reading === null) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} className={`flex flex-col gap-1.5 ${compact ? 'justify-center px-3.5' : 'p-3.5'}`}>
                {header}
                <WidgetPlaceholder>这台设备读不到电量</WidgetPlaceholder>
            </WidgetCard>
        );
    }

    const meterColor = reading && isBatteryLow(reading) ? LOW_COLOR : color;
    const percent = (
        <span className="sully-widget-value tabular-nums" style={{ opacity: reading ? undefined : 0.35 }}>
            {reading ? formatBatteryPercent(reading) : '—'}
        </span>
    );
    const bolt = reading?.charging ? <Lightning className="sully-widget-glyph shrink-0" weight="fill" aria-hidden="true" /> : null;

    if (compact) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} className="flex flex-col justify-center gap-1.5 px-3.5">
                <span className="flex items-center gap-2 min-w-0">
                    <span className="flex-1 min-w-0">{header}</span>
                    <span className="flex items-center gap-0.5 text-[20px] font-bold leading-none">{bolt}{percent}</span>
                </span>
                <WidgetMeter shape="bar" fraction={reading ? reading.percent / 100 : null} color={meterColor} trackColor={color} staticPreview={staticPreview} className="w-full h-2" />
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} className="flex flex-col gap-1 p-3.5">
            {header}
            <span className="relative flex-1 min-h-0 flex items-center justify-center my-0.5">
                <WidgetMeter shape="ring" fraction={reading ? reading.percent / 100 : null} color={meterColor} trackColor={color} staticPreview={staticPreview} className="h-full aspect-square max-w-full" />
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 text-[22px] font-bold leading-none">
                    {bolt && <span className="flex w-4 h-4">{bolt}</span>}
                    {percent}
                </span>
            </span>
        </WidgetCard>
    );
};

export default BatteryWidget;
