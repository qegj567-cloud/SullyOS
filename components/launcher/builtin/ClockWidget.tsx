import React from 'react';
import { useOS } from '../../../context/OSContext';
import { useLauncherLook, type LauncherWidgetProps } from '../widgetTypes';
import { isSpecialHome } from '../../../utils/homeWidgetPage';

const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** 桌面时钟。4×2 是完整排版；2×2 是紧凑排版，时、分上下叠放。 */
export const ClockWidget = React.memo(({ size }: LauncherWidgetProps) => {
    const { virtualTime, theme } = useOS();
    const { contentColor, acnh, paper } = useLauncherLook();
    const clockStyle = theme.desktopClockStyle || (theme.desktopVariant === 'nostalgia' ? 'bold' : 'serif');
    const serifClock = clockStyle === 'serif';
    const compact = size.w < 4;

    const now = new Date();
    const dayName = DAYS[now.getDay()];
    const monthName = MONTHS[now.getMonth()];
    const dateNum = now.getDate().toString().padStart(2, '0');
    const yearNum = now.getFullYear();

    // 简单问候（基于虚拟时间）
    const greeting = virtualTime.hours < 5 ? 'Good Night'
        : virtualTime.hours < 12 ? 'Good Morning'
        : virtualTime.hours < 18 ? 'Good Afternoon'
        : 'Good Evening';

    const hh = virtualTime.hours.toString().padStart(2, '0');
    const mm = virtualTime.minutes.toString().padStart(2, '0');
    const clockFont = clockStyle === 'system' ? 'inherit' : serifClock ? `'Iowan Old Style', 'Baskerville', 'Times New Roman', serif` : `'Space Grotesk', 'SF Pro Display', sans-serif`;

    if (isSpecialHome(theme.skin)) {
        return <div className="board-clock">
            <span>{greeting}</span>
            <strong style={{fontFamily:clockFont}}>{hh}:{mm}</strong>
            <small>{monthName} {dateNum} · {dayName.slice(0,3)}</small>
        </div>;
    }

    // 动森彩蛋：NookPhone 主屏时钟 —— 问候 + 大号时间(主角) + 星期·日期
    if (acnh) {
        const weekdayTitle = dayName.charAt(0) + dayName.slice(1).toLowerCase();
        const monthTitle = monthName.charAt(0) + monthName.slice(1).toLowerCase();
        if (compact) {
            return (
                <div className="h-full min-h-0 flex flex-col justify-center text-center animate-fade-in select-none overflow-hidden">
                    <div className="text-[11px] font-extrabold tracking-wide truncate" style={{ color: '#8a7a5c' }}>
                        🍃 {greeting}
                    </div>
                    <div className="text-[2.6rem] font-extrabold leading-none mt-1 tracking-[1px]" style={{ color: '#8b7355' }}>
                        {hh}<span className="animate-pulse" style={{ color: '#cfcab2' }}>:</span>{mm}
                    </div>
                    <div className="text-[13px] font-bold mt-1 truncate" style={{ color: '#725C4E' }}>
                        {weekdayTitle.slice(0, 3)} · {monthTitle} {Number(dateNum)}
                    </div>
                </div>
            );
        }
        return (
            <div className="h-full min-h-0 flex flex-col justify-center text-center animate-fade-in select-none">
                <div className="text-[13px] font-extrabold tracking-wide" style={{ color: '#8a7a5c' }}>
                    🍃 {greeting}, Resident
                </div>
                <div className="text-[3.5rem] font-extrabold leading-none mt-1.5 tracking-[2px]" style={{ color: '#8b7355' }}>
                    {hh}<span className="animate-pulse" style={{ color: '#cfcab2' }}>:</span>{mm}
                </div>
                <div className="text-[15px] font-bold mt-1.5" style={{ color: '#725C4E' }}>
                    {weekdayTitle} · {monthTitle} {Number(dateNum)}
                </div>
            </div>
        );
    }

    if (compact) {
        return (
            <div className="h-full min-h-0 flex flex-col justify-center relative overflow-hidden animate-fade-in" style={{ color: contentColor }}>
                <div className="flex items-center gap-1.5 mb-1.5 opacity-90 min-w-0">
                    <span className="w-1.5 h-1.5 shrink-0 rounded-full animate-pulse" style={{ background: paper ? '#788369' : '#4ade80', boxShadow: paper ? 'none' : '0 0 6px #4ade80' }} />
                    <span className="text-[9px] tracking-[0.22em] uppercase opacity-60 font-semibold truncate">{greeting}</span>
                </div>
                <div className={`${serifClock ? 'text-[3.4rem] font-semibold tracking-[-0.05em] drop-shadow-[0_2px_0_rgba(255,255,255,0.34)]' : 'text-[3.6rem] font-black tracking-tighter drop-shadow-2xl'} leading-[0.86]`}
                    style={{ fontFamily: clockFont, fontFeatureSettings: '"tnum"' }}>
                    <div>{hh}</div>
                    <div>{mm}</div>
                </div>
                <div className="mt-2 flex items-baseline gap-1.5 min-w-0">
                    <span className="text-[10px] font-bold tracking-[0.2em] opacity-85">{dayName.slice(0, 3)}</span>
                    <span className="text-[15px] font-black leading-none" style={{ fontFamily: `'Space Grotesk', sans-serif` }}>{dateNum}</span>
                    <span className="text-[9px] font-bold tracking-[0.2em] opacity-70">{monthName}</span>
                </div>
            </div>
        );
    }

    return (
        <div className="h-full min-h-0 flex flex-col justify-center relative overflow-hidden animate-fade-in" style={{ color: contentColor }}>
            {/* 顶部装饰 — 状态胶囊 + 细线 */}
            <div className="flex items-center gap-2 mb-3 opacity-90">
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full"
                    style={{
                        background: paper ? 'rgba(224,221,215,0.30)' : 'rgba(255,255,255,0.28)',
                        border: paper ? '1px solid rgba(91,72,51,0.07)' : '1px solid rgba(255,255,255,0.18)',
                    }}>
                    <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: paper ? '#788369' : '#4ade80', boxShadow: paper ? 'none' : '0 0 6px #4ade80' }} />
                    <span className="text-[9px] font-bold tracking-[0.2em] uppercase">System Online</span>
                </div>
                <div className="h-[1px] flex-1 bg-gradient-to-r from-current to-transparent opacity-30" />
                <span className="text-[9px] tracking-[0.2em] uppercase opacity-60">{yearNum}</span>
            </div>

            {/* 问候 */}
            <div className="text-[11px] tracking-[0.25em] uppercase opacity-55 font-semibold mb-1">
                {greeting}
            </div>

            {/* 主时钟 */}
            <div className="flex items-end gap-4">
                <div className="relative">
                    <div className={`${serifClock ? 'text-[5.65rem] font-semibold tracking-[-0.055em] drop-shadow-[0_2px_0_rgba(255,255,255,0.34)]' : 'text-[6.25rem] font-black tracking-tighter drop-shadow-2xl'} leading-[0.84]`}
                        style={{ fontFamily: clockFont, fontFeatureSettings: '"tnum"' }}>
                        <span>{hh}</span>
                        <span className="opacity-35 font-thin mx-0.5 animate-pulse">:</span>
                        <span>{mm}</span>
                    </div>
                    {/* 细光斑 */}
                    {!paper && <div className="absolute -top-2 -right-3 w-8 h-8 rounded-full pointer-events-none"
                        style={{ background: 'radial-gradient(circle, rgba(255,255,255,0.4), transparent 70%)' }} />}
                </div>

                <div className="flex flex-col justify-end pb-2.5 gap-0.5">
                    <div className="text-[10px] font-bold tracking-[0.22em] opacity-85">{dayName}</div>
                    <div className="flex items-baseline gap-1">
                        <div className="text-2xl font-black leading-none" style={{ fontFamily: `'Space Grotesk', sans-serif` }}>{dateNum}</div>
                        <div className="text-[10px] font-bold tracking-[0.2em] opacity-70">{monthName}</div>
                    </div>
                </div>
            </div>
        </div>
    );
});
