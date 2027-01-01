/**
 * API 用量：今天（设备时间）调用了几次模型、失败几次，有用量回报时显示 Token。
 * 口径与「设置 → API 调用记录」一致：被顶替的那轮不算一次调用，还在生成的不算失败。
 * 点击打开设置并展开 API 配置。
 */
import React from 'react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetAppHeader, WidgetCard } from '../WidgetCard';
import { useApiUsageToday } from '../widgetData/archive';
import { EMPTY_API_USAGE, formatWidgetTokens } from '../../../utils/launcherWidgetData/archive';
import { requestSettingsFocus } from '../../../utils/settingsNavigation';

const KIND = 'apiUsage';
const DIVIDER: React.CSSProperties = { borderColor: 'color-mix(in srgb, currentColor 14%, transparent)' };

const ApiUsageWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const usage = useApiUsageToday(staticPreview);
    const { calls, failures, tokens } = usage || EMPTY_API_USAGE;
    // 还在读的时候数字先淡着，免得 0 闪一下当成真的
    const valueOpacity = usage ? undefined : 0.35;
    // 'logs' 是调用记录页签；设置那边还只认 'api' 时照样展开 API 配置
    const open = () => { requestSettingsFocus('api', 'logs'); openApp(AppID.Settings); };
    const rows: Array<[string, string]> = [['失败', String(failures)]];
    if (tokens > 0) rows.push(['Token', formatWidgetTokens(tokens)]);

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={open}
            className="flex flex-col p-3.5">
            <WidgetAppHeader app={AppID.Settings} title="API 用量" />
            <span className="sully-widget-label block mt-1 text-[10.5px] font-semibold opacity-65">今天调用</span>
            <span className="flex items-baseline gap-1 leading-tight">
                <span className="sully-widget-value text-[26px] font-bold tabular-nums truncate" style={{ opacity: valueOpacity }}>{calls}</span>
                <span className="sully-widget-label text-[11px] font-semibold opacity-65">次</span>
            </span>
            <span className="flex-1" />
            {rows.map(([name, value]) => (
                <span key={name} className="sully-widget-row flex items-baseline gap-2 min-w-0 py-0.5 border-t" style={DIVIDER}>
                    <span className="sully-widget-label shrink-0 text-[10.5px] font-semibold opacity-65">{name}</span>
                    <span className="sully-widget-value flex-1 min-w-0 truncate text-right text-[13px] font-semibold tabular-nums" style={{ opacity: valueOpacity }}>{value}</span>
                </span>
            ))}
        </WidgetCard>
    );
};

export default ApiUsageWidget;
