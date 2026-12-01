/**
 * 存钱目标：每个目标攒到哪了，一行一条进度条。没攒完的排前面。2×2 显示 3 个，4×2 两列显示 4 个并带上金额。点击打开存钱罐。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard, WidgetPlaceholder, useWidgetAccent, useWidgetLook } from '../WidgetCard';
import { WidgetMeter } from '../WidgetMeter';
import { useBankGoals } from '../widgetData/life';
import { formatMoney } from '../../../utils/format';
import { isImageValue } from '../../../utils/blobRef';
import { goalRatio, type WidgetGoal } from '../../../utils/launcherWidgetData/life';

const KIND = 'bankGoals';
const GoalRow = ({ goal, currency, accent, track, wide, staticPreview }: {
    goal: WidgetGoal; currency: string; accent: string; track: string; wide: boolean; staticPreview: boolean;
}) => {
    const ratio = goalRatio(goal.currentAmount, goal.targetAmount);
    // 图标多半是 emoji；填了图片地址的不显示（桌面不联网）
    const icon = goal.icon && !isImageValue(goal.icon) ? goal.icon : '';
    return (
        <span className="sully-widget-row flex flex-col gap-1 min-w-0">
            <span className="flex items-baseline gap-1.5 min-w-0">
                {icon && <span className="sully-widget-emoji shrink-0 text-[12px] leading-none">{icon}</span>}
                <span className="sully-widget-label flex-1 min-w-0 truncate text-[11.5px] font-semibold">{goal.name}</span>
                <span className="sully-widget-value shrink-0 text-[10.5px] font-semibold opacity-65 tabular-nums">{Math.round(ratio * 100)}%</span>
            </span>
            <WidgetMeter shape="bar" fraction={ratio} color={accent} trackColor={track} staticPreview={staticPreview} className="w-full h-1.5" />
            {wide && <span className="sully-widget-meta block truncate text-[10px] opacity-65 tabular-nums">{currency}{formatMoney(goal.currentAmount)} / {currency}{formatMoney(goal.targetAmount)}</span>}
        </span>
    );
};

const BankGoalsWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const { color } = useWidgetLook();
    const accent = useWidgetAccent(AppID.Bank) || color;
    const wide = size.w >= 4;
    const data = useBankGoals(staticPreview, wide ? 4 : 3);

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={() => openApp(AppID.Bank)} className="flex flex-col p-3.5 gap-2">
            <WidgetAppHeader app={AppID.Bank} title="存钱目标" />
            {data && !data.goals.length && <WidgetPlaceholder>还没有存钱目标，去存钱罐定一个</WidgetPlaceholder>}
            {data && data.goals.length > 0 && (
                <span className={`flex-1 min-h-0 grid content-center gap-x-4 ${wide ? 'grid-cols-2 gap-y-2.5' : 'grid-cols-1 gap-y-2'}`}>
                    {data.goals.map(goal => <GoalRow key={goal.id} goal={goal} currency={data.currency} accent={accent} track={color} wide={wide} staticPreview={staticPreview} />)}
                </span>
            )}
        </WidgetCard>
    );
};

export default BankGoalsWidget;
