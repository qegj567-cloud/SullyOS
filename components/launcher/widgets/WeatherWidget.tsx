/**
 * 天气：照 iOS 的天气组件。2×2 是城市、当前气温、天气和最高最低；4×2 再加 6 个时刻的逐时预报；4×4 再加未来几天。
 * 数据来自实时感知里设置的城市，取数和联网条件见 components/launcher/widgetData/online.ts。
 * 卡片底子跟着桌面皮肤走，只有天气图标带颜色。点击打开实时感知设置。
 */
import React from 'react';
import { Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, NavigationArrow, Sun } from '@phosphor-icons/react';
import { AppID } from '../../../types';
import { useOS } from '../../../context/OSContext';
import { requestSettingsFocus } from '../../../utils/settingsNavigation';
import type { LauncherWidgetProps } from '../widgetTypes';
import { WidgetCard, WidgetPlaceholder } from '../WidgetCard';
import { useWidgetWeather } from '../widgetData/online';
import { pickDaily, pickHourly, weatherAgeLabel, weatherIconKind, type WeatherIconKind } from '../../../utils/launcherWidgetData/online';

const KIND = 'weather';
const DIVIDER = 'color-mix(in srgb, currentColor 14%, transparent)';

/** 图标和颜色：太阳黄、云跟着文字色（毛玻璃上是灰白）、雨蓝。 */
const ICONS: Record<WeatherIconKind, { Icon: typeof Sun; color?: string }> = {
    sun: { Icon: Sun, color: '#f7b500' },
    moon: { Icon: Moon, color: '#e9c46a' },
    partly: { Icon: CloudSun, color: '#f7b500' },
    partlyNight: { Icon: CloudMoon, color: '#e9c46a' },
    cloud: { Icon: Cloud },
    rain: { Icon: CloudRain, color: '#3b9eff' },
    storm: { Icon: CloudLightning, color: '#8b7cf6' },
    snow: { Icon: CloudSnow, color: '#7cc8f2' },
    fog: { Icon: CloudFog },
};

function WeatherIcon({ icon, className }: { icon: string; className: string }) {
    const { Icon, color } = ICONS[weatherIconKind(icon)];
    return <Icon weight="fill" className={`shrink-0 ${className}`} style={{ color, opacity: color ? undefined : 0.8 }} aria-hidden="true" />;
}

/** iOS 温度条的渐变，按整段几天的范围铺开，每天的条只露出自己那一截。 */
const BAR_GRADIENT = 'linear-gradient(90deg, #5ac8fa, #7ed957, #fbcb2d, #fb8c2d)';

const WeatherWidget: React.FC<LauncherWidgetProps> = ({ size, editing, staticPreview }) => {
    const { openApp } = useOS();
    const weather = useWidgetWeather(staticPreview);
    const openSettings = () => { requestSettingsFocus('location'); openApp(AppID.Settings); };
    const wide = size.w >= 4;
    const tall = size.h >= 4;

    if (weather.status !== 'ready') {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={openSettings} className="flex flex-col p-3.5">
                <span className="sully-widget-header flex items-center gap-1 min-w-0">
                    <span className="sully-widget-title truncate text-[12px] font-bold">天气</span>
                </span>
                {weather.status === 'off'
                    ? <><span className="flex-1" /><WidgetPlaceholder>在实时感知里打开天气</WidgetPlaceholder></>
                    : <span className="sully-widget-value block mt-0.5 text-[40px] font-light leading-none tabular-nums" style={{ opacity: weather.status === 'loading' ? 0.35 : 0.65 }}>-</span>}
            </WidgetCard>
        );
    }

    const { data, fetchedAt, stale, now } = weather;
    const hourly = wide ? pickHourly(data, now, 6) : [];
    const daily = tall ? pickDaily(data, now, 5) : [];

    const header = (
        <span className="sully-widget-header flex items-center gap-1 min-w-0">
            <span className="sully-widget-title min-w-0 truncate text-[12px] font-bold">{data.city}</span>
            <NavigationArrow weight="fill" className="w-2.5 h-2.5 shrink-0 -scale-x-100" aria-hidden="true" />
            <span className="flex-1" />
            {stale && <span className="sully-widget-time shrink-0 text-[10px] font-semibold opacity-65">{weatherAgeLabel(fetchedAt, now)}</span>}
        </span>
    );
    const temp = <span className="sully-widget-value block text-[40px] font-light leading-none tabular-nums tracking-tight">{data.temp}°</span>;
    const range = <span className="sully-widget-meta block text-[11px] font-semibold tabular-nums">最高{data.high}° 最低{data.low}°</span>;

    if (!wide) {
        return (
            <WidgetCard kind={KIND} size={size} editing={editing} onClick={openSettings} className="flex flex-col p-3.5">
                {header}
                <span className="mt-0.5">{temp}</span>
                <span className="flex-1" />
                <WeatherIcon icon={data.icon} className="w-5 h-5" />
                <span className="sully-widget-text block mt-0.5 text-[11px] font-semibold truncate">{data.description}</span>
                {range}
            </WidgetCard>
        );
    }

    return (
        <WidgetCard kind={KIND} size={size} editing={editing} onClick={openSettings} className="flex flex-col p-3.5">
            <span className="flex items-start gap-2 min-w-0">
                <span className="flex-1 min-w-0">
                    {header}
                    <span className="block mt-0.5">{temp}</span>
                </span>
                <span className="shrink-0 flex flex-col items-end text-right">
                    <WeatherIcon icon={data.icon} className="w-5 h-5" />
                    <span className="sully-widget-text block mt-0.5 text-[11px] font-semibold">{data.description}</span>
                    {range}
                </span>
            </span>
            <span className={tall ? 'mt-2.5' : 'flex-1'} />
            {hourly.length > 0 && (
                <span className="flex justify-between gap-1">
                    {hourly.map(slot => (
                        <span key={slot.time} className="sully-widget-row flex flex-col items-center gap-1 min-w-0 flex-1">
                            <span className="sully-widget-label text-[10px] font-semibold opacity-65 tabular-nums">{slot.label}</span>
                            <WeatherIcon icon={slot.icon} className="w-[18px] h-[18px]" />
                            <span className="sully-widget-value text-[12px] font-semibold tabular-nums">{slot.temp}°</span>
                        </span>
                    ))}
                </span>
            )}
            {tall && daily.length > 0 && (
                <span className="flex-1 flex flex-col justify-around mt-2 pt-1.5 border-t" style={{ borderColor: DIVIDER }}>
                    {daily.map(day => (
                        <span key={day.date} className="sully-widget-row flex items-center gap-2 min-w-0">
                            <span className="sully-widget-label w-9 shrink-0 text-[12px] font-semibold">{day.label}</span>
                            <WeatherIcon icon={day.icon} className="w-[18px] h-[18px]" />
                            <span className="sully-widget-value w-8 shrink-0 text-right text-[12px] font-semibold tabular-nums opacity-65">{day.low}°</span>
                            <span className="relative flex-1 h-1 rounded-full overflow-hidden" style={{ background: DIVIDER }} aria-hidden="true">
                                {/* 例外：温度条的位置只能写进内联样式。是这几天天气的相对高低，不含城市名或其它用户内容 */}
                                <span className="absolute inset-y-0 rounded-full" style={{
                                    left: `${day.left}%`, width: `${Math.max(day.width, 4)}%`, backgroundImage: BAR_GRADIENT,
                                    backgroundSize: `${day.width > 0 ? 10000 / day.width : 100}% 100%`,
                                    backgroundPosition: `${day.width < 100 ? (day.left / (100 - day.width)) * 100 : 0}% 0`,
                                }} />
                            </span>
                            <span className="sully-widget-value w-8 shrink-0 text-[12px] font-semibold tabular-nums">{day.high}°</span>
                        </span>
                    ))}
                </span>
            )}
        </WidgetCard>
    );
};

export default WeatherWidget;
