/**
 * 电量、今天是什么日子这些系统分区组件共用的抬头。进度环 / 进度条在 ../WidgetMeter。
 */
import React from 'react';

/** 系统分区组件的抬头：样子同 WidgetAppHeader，图标自己给（系统分区没有 App 图标），颜色跟卡片文字走。 */
export function SystemWidgetHeader({ icon, title, right }: { icon: React.ReactNode; title: React.ReactNode; right?: React.ReactNode }) {
    return (
        <span className="sully-widget-header flex items-center gap-1.5 min-w-0">
            <span className="sully-widget-glyph shrink-0 flex w-[15px] h-[15px]" aria-hidden="true">{icon}</span>
            <span className="sully-widget-title flex-1 min-w-0 truncate text-[11.5px] font-bold">{title}</span>
            {right}
        </span>
    );
}
