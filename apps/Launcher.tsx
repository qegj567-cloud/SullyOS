import React, { useMemo, useEffect, useLayoutEffect, useState, useRef, useCallback } from 'react';
import { isPaperWallpaper, useOS } from '../context/OSContext';
import { INSTALLED_APPS, DOCK_APPS } from '../constants';
import { isDevDebugAvailable, subscribeDevDebugAvailability } from '../utils/devDebug';
import AppIcon from '../components/os/AppIcon';
import TokenImg from '../components/os/TokenImg';
import { useBlobRefUrl } from '../utils/blobRef';
import { DB } from '../utils/db';
import { isChatPreviewMessage, chatPreviewText } from '../utils/chatMessageVisibility';
import { CharacterProfile, Anniversary, AppID, DailySchedule, Task, type AppConfig, type OSTheme } from '../types';
import { ScheduleHomeWidget, ScheduleFullscreenViewer } from '../components/schedule/ScheduleHomeWidget';
import NowPlayingSquareWidget from '../components/os/NowPlayingSquareWidget';
import MobileGameHome from '../components/os/MobileGameHome';
import TamagotchiHome from '../components/os/TamagotchiHome';
import { getDailyScheduleForChar } from '../utils/dailySchedule';
import { useLocalDateKey } from '../hooks/useLocalDateKey';
import { resolveCharTimeZone } from '../utils/timezone';
import TimeContractCalendar from '../components/schedule/TimeContractCalendar';
import { resolveTimeContractTheme } from '../utils/timeContract';
import { trackEvent } from '../utils/analytics';
import { launcherOrderForSave } from '../utils/packageHiddenEntries';
import { resolveReducedGlassCardStyle, useReducedBlur } from '../utils/blurPolicy';
import {
    LAUNCHER_GRID,
    LAUNCHER_WIDGET,
    availableLauncherWidgets,
    emptyLauncherEditTally,
    finalizeLayoutForSave,
    gridCellFromPoint,
    isLauncherWidgetId,
    itemSize,
    launcherEditAnalytics,
    layoutAppOrder,
    layoutPageCount,
    mergeLayoutForSave,
    moveLayoutItem,
    normalizeAppOrder,
    pageIndexAfterCompact,
    resolveLauncherLayout,
    type LauncherLayout,
    type LauncherLayoutItem,
    type LauncherOrientation,
} from '../utils/launcherLayout';
import { launcherWidgetKinds } from '../utils/launcherWidgetKinds';

const CompanionHome = React.lazy(() => import('../components/os/CompanionHome'));
const HomelyHome = React.lazy(() => import('../components/os/HomelyHome'));

// --- Isolated Components to prevent full re-renders ---

// 1. Clock Component (Consumes virtualTime)
const DesktopClock = React.memo(() => {
    const { virtualTime, theme } = useOS();
    const contentColor = theme.contentColor || '#ffffff';
    const clockStyle = theme.desktopClockStyle || (theme.desktopVariant === 'nostalgia' ? 'bold' : 'serif');
    const serifClock = clockStyle === 'serif';
    const paper = theme.skin !== 'animalcrossing' && theme.skin !== 'mobilegame' && theme.skin !== 'tamagotchi' && isPaperWallpaper(theme.wallpaper);

    const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const now = new Date();
    const dayName = days[now.getDay()];
    const monthName = months[now.getMonth()];
    const dateNum = now.getDate().toString().padStart(2, '0');
    const yearNum = now.getFullYear();

    // 简单问候（基于虚拟时间）
    const greeting = virtualTime.hours < 5 ? 'Good Night'
        : virtualTime.hours < 12 ? 'Good Morning'
        : virtualTime.hours < 18 ? 'Good Afternoon'
        : 'Good Evening';

    const hh = virtualTime.hours.toString().padStart(2, '0');
    const mm = virtualTime.minutes.toString().padStart(2, '0');

    // 动森彩蛋：NookPhone 主屏时钟 —— 问候 + 大号时间(主角) + 星期·日期
    if (theme.skin === 'animalcrossing') {
        const weekdayTitle = dayName.charAt(0) + dayName.slice(1).toLowerCase();
        const monthTitle = monthName.charAt(0) + monthName.slice(1).toLowerCase();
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
                        style={{ fontFamily: clockStyle === 'system' ? 'inherit' : serifClock ? `'Iowan Old Style', 'Baskerville', 'Times New Roman', serif` : `'Space Grotesk', 'SF Pro Display', sans-serif`, fontFeatureSettings: '"tnum"' }}>
                        <span>{virtualTime.hours.toString().padStart(2, '0')}</span>
                        <span className="opacity-35 font-thin mx-0.5 animate-pulse">:</span>
                        <span>{virtualTime.minutes.toString().padStart(2, '0')}</span>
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

// 2. Character Widget (Consumes Character Data & Messages)
const CharacterWidget = React.memo(({ 
    char, 
    unreadCount, 
    lastMessage, 
    onClick, 
    contentColor,
    paper = false,
}: { 
    char: CharacterProfile | null, 
    unreadCount: number, 
    lastMessage: string, 
    onClick: () => void,
    contentColor: string,
    paper?: boolean,
}) => {
    const { theme } = useOS();
    const reducedBlur = useReducedBlur();
    const acnh = theme.skin === 'animalcrossing'; // 动森彩蛋：会"说话"的村民卡
    // 卡片底的虚化头像画在 CSS background-image 上，吃不到 TokenImg 的解析，这里自己解析一次。
    const avatarUrl = useBlobRefUrl(char?.avatar);

    // 动森：村民头像 + AC 对话气泡（显示最近消息，点开聊天）
    if (acnh) {
        return (
            <div className="h-full flex items-center animate-fade-in" onClick={onClick}>
                <div className="w-full flex items-end gap-2.5 cursor-pointer active:scale-[0.98] transition-transform">
                    {/* 村民头像（圆角方块 + 白边） */}
                    <div className="relative w-[60px] h-[60px] shrink-0 rounded-[26%] overflow-hidden bg-[#e8e2d6]"
                        style={{ border: '3px solid #ffffff', boxShadow: '0 4px 10px -2px rgba(61,52,40,0.28)' }}>
                        {char?.avatar
                            ? <TokenImg value={char.avatar} className="w-full h-full object-cover" alt="char" loading="lazy" />
                            : <div className="w-full h-full flex items-center justify-center text-2xl">🍃</div>}
                        {unreadCount > 0 && (
                            <div className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-[#fc736d] rounded-full flex items-center justify-center text-[10px] font-bold text-white"
                                style={{ border: '2px solid #fff' }}>
                                {unreadCount > 9 ? '9+' : unreadCount}
                            </div>
                        )}
                    </div>
                    {/* AC 对话气泡 */}
                    <div className="relative flex-1 min-w-0 mb-1">
                        <div className="absolute -left-1.5 bottom-3 w-3 h-3 rotate-45"
                            style={{ background: '#FFFBF2', borderLeft: '2px solid #ece0c8', borderBottom: '2px solid #ece0c8' }} />
                        <div className="relative rounded-2xl px-3.5 py-2.5"
                            style={{ background: '#FFFBF2', border: '2px solid #ece0c8', boxShadow: '0 4px 12px -5px rgba(120,90,40,0.25)' }}>
                            <div className="flex items-center gap-1.5 mb-0.5">
                                <span className="text-[13px] font-extrabold truncate" style={{ color: '#725d42' }}>{char?.name || 'Resident'}</span>
                                <span className="text-[11px] leading-none">{unreadCount > 0 ? '💬' : '🍃'}</span>
                            </div>
                            <div className="text-[11px] leading-snug line-clamp-2" style={{ color: '#9f8b68' }}>{lastMessage}</div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="h-full flex items-center group animate-fade-in">
             <div
                className="relative h-full max-h-24 w-full overflow-hidden rounded-3xl cursor-pointer transition-transform duration-300 active:scale-[0.98]"
                onClick={onClick}
                style={paper ? {
                    background: 'rgba(224,221,215,0.40)',
                    border: '1px solid rgba(91,72,51,0.07)',
                    boxShadow: '0 5px 16px rgba(91,72,51,0.055)',
                } : acnh ? {
                    background: 'rgb(247,243,223)',
                    border: '2px solid #e8e2d6',
                    boxShadow: '0 8px 24px 0 rgba(61,52,40,0.14)',
                } : reducedBlur ? resolveReducedGlassCardStyle(contentColor) : {
                    background: 'rgba(255,255,255,0.08)',
                    backdropFilter: 'blur(24px) saturate(1.4)',
                    WebkitBackdropFilter: 'blur(24px) saturate(1.4)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.15), inset 0 1px 0 rgba(255,255,255,0.08)',
                }}
             >
                 {/* 背景虚化角色头像（动森与无实时模糊模式下省略） */}
                 {!acnh && !paper && !reducedBlur && avatarUrl && (
                     <div className="absolute inset-0 opacity-25 pointer-events-none"
                         style={{
                             backgroundImage: `url(${avatarUrl})`,
                             backgroundSize: 'cover',
                             backgroundPosition: 'center',
                             filter: 'blur(30px) saturate(1.6)',
                             transform: 'scale(1.3)',
                         }} />
                 )}

                 <div className="relative flex items-center p-3 gap-3 h-full">
                     {/* 头像 */}
                     <div className={`h-full max-h-[68px] aspect-square shrink-0 rounded-2xl overflow-hidden relative ${paper ? 'bg-[#ded2c1]' : 'bg-slate-800'}`}
                         style={{
                             border: paper ? '1px solid rgba(91,72,51,0.14)' : acnh ? '2px solid #e8e2d6' : '1.5px solid rgba(255,255,255,0.25)',
                             boxShadow: paper ? '0 5px 14px rgba(91,72,51,0.13)' : acnh ? '0 4px 12px -4px rgba(61,52,40,0.25)' : '0 4px 14px rgba(0,0,0,0.25)',
                         }}>
                         {char ? (
                             <TokenImg value={char.avatar} className="w-full h-full object-cover" alt="char" loading="lazy" />
                         ) : <div className="w-full h-full bg-white/10 animate-pulse" />}
                         {unreadCount > 0 ? (
                            <div className="absolute bottom-0.5 right-0.5 min-w-[16px] h-[16px] px-1 bg-red-500 rounded-full border border-white/30 shadow-sm flex items-center justify-center text-[9px] font-bold text-white">
                                {unreadCount > 9 ? '9+' : unreadCount}
                            </div>
                         ) : (
                            <div className="absolute bottom-1 right-1 w-2.5 h-2.5 rounded-full border-2 border-white/60" style={{ background: paper ? '#788369' : '#4ade80', boxShadow: paper ? 'none' : '0 0 6px #4ade80' }}></div>
                         )}
                     </div>

                     {/* 文本 */}
                     <div className="flex-1 min-w-0 flex flex-col justify-center gap-1" style={{ color: contentColor }}>
                         <div className="flex items-center gap-1.5">
                             <h3 className={`text-[15px] font-bold tracking-wide truncate ${paper ? '' : 'drop-shadow-md'}`}>
                                 {char?.name || 'NO SIGNAL'}
                             </h3>
                             {unreadCount > 0 ? (
                                 <div className="px-1.5 py-px rounded-full text-[8px] font-bold uppercase tracking-[0.15em]"
                                     style={{ background: 'rgba(239,68,68,0.9)', color: 'white' }}>NEW</div>
                             ) : (
                                 <div className="px-1.5 py-px rounded-full text-[8px] font-bold uppercase tracking-[0.15em]"
                                     style={paper ? { background: 'rgba(120,131,105,0.16)', color: '#68725b' } : acnh ? { background: '#7cba4c', color: 'white' } : { background: 'rgba(255,255,255,0.18)' }}>Online</div>
                             )}
                         </div>
                         <div className="text-xs font-medium leading-relaxed opacity-85 flex items-start gap-1.5">
                            <span
                                aria-hidden="true"
                                className="shrink-0 mt-[0.42em] opacity-45"
                                style={{ width: 0, height: 0, borderTop: '3px solid transparent', borderBottom: '3px solid transparent', borderLeft: '4px solid currentColor' }}
                            />
                            <span className="line-clamp-2">{lastMessage}</span>
                         </div>
                     </div>
                 </div>
             </div>
        </div>
    );
});

// 3. 方图组件（launcherWidgets 的 dsq 槽位），没设图时显示「Add Image」占位
const DesktopSquareImage = React.memo(({ image, contentColor, onClick, acnh = false }: {
    image?: string,
    contentColor: string,
    onClick: () => void,
    acnh?: boolean,
}) => {
    const { theme } = useOS();
    const paper = theme.skin !== 'animalcrossing' && theme.skin !== 'mobilegame' && theme.skin !== 'tamagotchi' && isPaperWallpaper(theme.wallpaper);
    return (
        <div
            onClick={onClick}
            className="relative w-full h-full rounded-[1.75rem] overflow-hidden cursor-pointer animate-fade-in transition-transform active:scale-[0.98]"
            style={paper ? {
                background: image ? 'rgba(224,221,215,0.26)' : 'rgba(224,221,215,0.38)',
                border: '1px solid rgba(91,72,51,0.07)',
                boxShadow: '0 5px 16px rgba(91,72,51,0.055)',
                color: contentColor,
            } : acnh ? {
                background: image ? 'rgb(247,243,223)' : 'rgb(247,243,223)',
                border: '2px solid #e8e2d6',
                boxShadow: '0 6px 18px rgba(61,52,40,0.12)',
                color: contentColor,
            } : {
                background: image ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.28)',
                border: '1px solid rgba(255,255,255,0.18)',
                boxShadow: '0 8px 30px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.07)',
                color: contentColor,
            }}
        >
            {image ? (
                <TokenImg value={image} alt="" className="w-full h-full object-cover" loading="lazy" />
            ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center">
                    <div className="w-9 h-9 rounded-full flex items-center justify-center"
                        style={{ background: paper ? 'rgba(120,131,105,0.10)' : 'rgba(255,255,255,0.1)', border: paper ? '1px solid rgba(91,72,51,0.12)' : '1px solid rgba(255,255,255,0.16)' }}>
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" className="w-4 h-4 opacity-70">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
                        </svg>
                    </div>
                    <div className="text-[8.5px] uppercase font-bold tracking-[0.22em] opacity-55">Add Image</div>
                    <div className="text-[8.5px] opacity-40 leading-tight">从 外观 · 启动器组件<br/>设置一张方图</div>
                </div>
            )}
        </div>
    );
});

// 4. 左上 / 右上 / 宽图三个装饰图组件（launcherWidgets 的 tl / tr / wide 槽位）
const DesktopWidgetImage = React.memo(({ image }: { image?: string }) => (
    <div className="w-full h-full rounded-2xl overflow-hidden shadow-md border border-white/20 animate-fade-in">
        <TokenImg value={image} className="w-full h-full object-cover" alt="" loading="lazy" />
    </div>
));

// 5. 2×2 组件外壳：在格子区域里取最大的居中正方形。给了 onRemove（整理模式下的音乐 / 方图）就带「删除」，关掉后可在外观里重新打开
const SquareSlot = ({ children, removeLabel, onRemove }: { children: React.ReactNode; removeLabel?: string; onRemove?: () => void }) => (
    <div className="launcher-square-slot">
        <div className="launcher-square">
            {onRemove && (
                <button type="button" data-launcher-control className="launcher-widget-remove"
                    aria-label={removeLabel}
                    onClick={e => {
                        e.stopPropagation();
                        onRemove();
                    }}>删除</button>
            )}
            {children}
        </div>
    </div>
);

// 6. 网格里的一个条目。props 全是稳定引用或原始值：翻页、拖动中换落点格、别的组件数据到达时都不重渲染。
// 组件类条目的 content 是父组件里按各自依赖 useMemo 出来的元素，依赖没变就是同一个引用。
const LauncherGridCell = React.memo(({ id, kind, col, row, w, h, editing, app, openApp, content }: {
    id: string;
    kind: 'app' | 'widget';
    col: number;
    row: number;
    w: number;
    h: number;
    editing: boolean;
    app?: AppConfig;
    openApp: (id: AppID) => void;
    content?: React.ReactNode;
}) => (
    <div
        data-launcher-item={id}
        data-launcher-kind={kind}
        className={`launcher-cell ${kind === 'app' ? 'launcher-cell-app' : ''} ${editing ? 'launcher-edit-item' : ''}`}
        style={{ gridColumn: `${col + 1} / span ${w}`, gridRow: `${row + 1} / span ${h}` }}
    >
        {app ? <AppIcon app={app} onClick={() => { if (!editing) openApp(app.id); }} size="md" /> : content}
    </div>
));

// 翻页位置跨重新挂载保留（比如从 App 回到桌面）
let _lastPageIndex = 0;

const LANDSCAPE_QUERY = '(orientation: landscape)';

/** 桌面用哪个方向的网格。预览框是竖的手机形状，跟窗口方向无关，所以 staticPreview 恒为竖屏。 */
function useLauncherOrientation(staticPreview: boolean): LauncherOrientation {
    const [orientation, setOrientation] = useState<LauncherOrientation>(() =>
        !staticPreview && typeof window !== 'undefined' && window.matchMedia?.(LANDSCAPE_QUERY).matches ? 'landscape' : 'portrait');
    useEffect(() => {
        if (staticPreview || typeof window.matchMedia !== 'function') return;
        const query = window.matchMedia(LANDSCAPE_QUERY);
        const sync = () => setOrientation(query.matches ? 'landscape' : 'portrait');
        sync();
        query.addEventListener('change', sync);
        return () => query.removeEventListener('change', sync);
    }, [staticPreview]);
    return orientation;
}

type LayoutPointer = {
    pointerId: number;
    key: string;
    kind: string;
    x: number;
    y: number;
    active: boolean;
    element: HTMLElement;
    ghost?: HTMLElement;
    grabOffsetX?: number;
    grabOffsetY?: number;
    /** 网格条目：最近一次指针位置，松手时按它重新算落点 */
    lastX?: number;
    lastY?: number;
    /** 底栏条目：当前悬停的另一个底栏条目 */
    lastTarget?: string;
    targetElement?: HTMLElement;
};

/** 网格条目拖动时的落点：被拖条目 id、目标页和左上角格子、被拖条目的尺寸、能不能放。 */
type DropTarget = { id: string; page: number; col: number; row: number; w: number; h: number; ok: boolean };

/** 整理模式的工作布局。dirty：这次整理里在这个方向成功放下过。 */
type WorkingLayout = { orientation: LauncherOrientation; layout: LauncherLayout; dirty: boolean };

const isGridKind = (kind: string) => kind === 'app' || kind === 'widget';

const gridArea = (item: { col: number; row: number; w?: number; h?: number }): React.CSSProperties => {
    const { w, h } = itemSize(item);
    return { gridColumn: `${item.col + 1} / span ${w}`, gridRow: `${item.row + 1} / span ${h}` };
};

const sameTarget = (a: DropTarget | null, b: DropTarget | null) =>
    a === b || (!!a && !!b && a.id === b.id && a.page === b.page && a.col === b.col && a.row === b.row && a.ok === b.ok);

// --- Main Launcher ---

const Launcher: React.FC<{ staticPreview?: boolean }> = ({ staticPreview = false }) => {
  const { openApp, characters, activeCharacterId, theme, updateTheme, lastMsgTimestamp, isDataLoaded, unreadMessages } = useOS();
  const orientation = useLauncherOrientation(staticPreview);

  // Local state for widget data to prevent context trashing
  const [widgetChar, setWidgetChar] = useState<CharacterProfile | null>(staticPreview ? characters[0] || null : null);
  const [lastMessage, setLastMessage] = useState<string>(staticPreview ? '今天也有想和你分享的小事。' : '');
  const [anniversaries, setAnniversaries] = useState<Anniversary[]>([]);
  const [calendarTasks, setCalendarTasks] = useState<Task[]>([]);
  const [scheduleData, setScheduleData] = useState<DailySchedule | null>(null);
  const [scheduleCharId, setScheduleCharId] = useState<string | null>(null);
  const [scheduleViewerOpen, setScheduleViewerOpen] = useState(false);
  const [layoutEditing, setLayoutEditing] = useState(false);
  const layoutPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layoutPointer = useRef<LayoutPointer | null>(null);
  const suppressLayoutClickUntil = useRef(0);
  const layoutEditTally = useRef(emptyLauncherEditTally());
  const layoutPageTurnTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const layoutPageTurnDirection = useRef<-1 | 0 | 1>(0);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const dropTargetRef = useRef<DropTarget | null>(null);
  // 整理期间的工作布局：不随 theme 变化重置、不去空页，页号在整理过程中保持稳定
  const [workingLayout, setWorkingLayout] = useState<WorkingLayout | null>(null);
  const workingLayoutRef = useRef<WorkingLayout | null>(null);

  const [activePageIndex, setActivePageIndex] = useState(_lastPageIndex);
  const activePageIndexRef = useRef(_lastPageIndex);
  const pageWidthRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Mouse Drag Logic refs
  const isDragging = useRef(false);
  const startX = useRef(0);
  const scrollLeftRef = useRef(0);
  const dragMoved = useRef(0);

  // 跟随 DevDebug 可用性：prod 用户在设置页连点 5 下解锁后，CharCreatorDev 立刻出现；
  // 点「关闭」/ 刷新（prod 自动失效）也立刻消失。useMemo deps 没列 devDebugVisible
  // 会让它锁在 mount 时的初值。
  const [devDebugVisible, setDevDebugVisible] = useState(() => !staticPreview && isDevDebugAvailable());
  useEffect(() => subscribeDevDebugAvailability(setDevDebugVisible), []);
  const gridAppIds = useMemo(() => INSTALLED_APPS
      .filter(app =>
          !DOCK_APPS.includes(app.id)
          // 「捏脸·开发」仅在开发模式（右下角开发徽标可见或手动解锁时）显示
          && (app.id !== AppID.CharCreatorDev || devDebugVisible))
      .map(app => app.id as string), [devDebugVisible]);
  const appById = useMemo(() => new Map(INSTALLED_APPS.map(app => [app.id as string, app])), []);

  const widgetKinds = useMemo(() => launcherWidgetKinds(theme), [theme.launcherCustomWidgets]); // eslint-disable-line react-hooks/exhaustive-deps
  // 当前看得见的网格条目。mergeLayoutForSave 用同一份判断哪些条目「这里看不见、要原样留在存储里」
  const availableIds = useMemo(
      () => [...availableLauncherWidgets(theme), ...normalizeAppOrder(theme.launcherAppOrder, gridAppIds)],
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [theme.launcherMusicVisible, theme.launcherImageVisible, theme.launcherWidgets, theme.launcherRemovedWidgets, theme.launcherWidgetInstances, theme.launcherCustomWidgets, theme.launcherAppOrder, gridAppIds],
  );
  const availableSet = useMemo(() => new Set(availableIds), [availableIds]);
  // 没存过布局时每次渲染实时推，不写回
  const resolvedLayout = useMemo(
      () => resolveLauncherLayout(theme, orientation, gridAppIds).layout,
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [theme.launcherLayouts, theme.launcherAppOrder, theme.launcherPinwheelOrder, theme.launcherMusicVisible, theme.launcherImageVisible, theme.launcherWidgets, theme.launcherRemovedWidgets, theme.launcherWidgetInstances, theme.launcherCustomWidgets, orientation, gridAppIds],
  );
  // 整理期间显示工作布局；被关掉的组件（音乐 / 方图点了删除）当场从里面消失
  const editLayout = useMemo(() => {
      if (!layoutEditing || !workingLayout || workingLayout.orientation !== orientation) return null;
      return { items: workingLayout.layout.items.filter(item => availableSet.has(item.id)) };
  }, [layoutEditing, workingLayout, orientation, availableSet]);
  const displayLayout = editLayout || resolvedLayout;
  const contentPageCount = Math.max(1, layoutPageCount(displayLayout));
  // 整理期间末尾多一页空页，当作拖到新一页的落点
  const totalPages = contentPageCount + (layoutEditing ? 1 : 0);
  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;
  const pageItems = useMemo(() => {
      const pages: LauncherLayoutItem[][] = Array.from({ length: totalPages }, () => []);
      for (const item of displayLayout.items) pages[item.page]?.push(item);
      return pages;
  }, [displayLayout, totalPages]);
  // 自由贴纸叠在第 3 页（页号 2）上；页数不够时叠在最后一页
  const decorationPage = Math.min(2, contentPageCount - 1);

  const [launcherDockOrder, setLauncherDockOrder] = useState<string[]>(() => normalizeAppOrder(theme.launcherDockOrder, DOCK_APPS));
  const launcherDockOrderRef = useRef(launcherDockOrder);
  useEffect(() => { launcherDockOrderRef.current = launcherDockOrder; }, [launcherDockOrder]);
  useEffect(() => {
      if (layoutEditing) return;
      const next = normalizeAppOrder(theme.launcherDockOrder, DOCK_APPS);
      launcherDockOrderRef.current = next;
      setLauncherDockOrder(next);
  }, [layoutEditing, theme.launcherDockOrder]);

  const dockAppsConfig = useMemo(
      () => launcherDockOrder.map(id => appById.get(id)).filter(Boolean) as typeof INSTALLED_APPS,
      [appById, launcherDockOrder],
  );

  useEffect(() => { activePageIndexRef.current = activePageIndex; }, [activePageIndex]);

  useEffect(() => {
      let cancelled = false;
      const loadData = async () => {
          // SAFEGUARD: If characters array is empty, reset widget char
          if (!characters || characters.length === 0) {
              setWidgetChar(null);
              setLastMessage('No Character Connected');

              return;
          }

          const targetChar = characters.find(c => c.id === activeCharacterId) || characters[0];
          setWidgetChar(targetChar);

          try {
              const recent = await DB.getRecentMessagesWithCount(targetChar.id, 1, isChatPreviewMessage);
              if (cancelled) return;
              const last = recent.messages[0];
              if (last) {
                  setLastMessage(chatPreviewText(last));
              } else {
                  setLastMessage(targetChar.description || "System Ready.");
              }

          } catch (e) {
              console.error(e);
          }
      };
      
      if (isDataLoaded) {
          loadData();
      }
      return () => { cancelled = true; };
  }, [activeCharacterId, lastMsgTimestamp, isDataLoaded, characters]); // Trigger on characters change

  useEffect(() => {
      if (!isDataLoaded || staticPreview) return;
      let cancelled = false;
      const refresh = async () => {
          try {
              const [events, tasks] = await Promise.all([DB.getAllAnniversaries(), DB.getAllTasks()]);
              if (!cancelled) { setAnniversaries(events); setCalendarTasks(tasks); }
          } catch (error) { console.warn('Time contract calendar could not load', error); }
      };
      void refresh();
      window.addEventListener('time-contract-changed', refresh);
      window.addEventListener('focus', refresh);
      return () => { cancelled = true; window.removeEventListener('time-contract-changed', refresh); window.removeEventListener('focus', refresh); };
  }, [isDataLoaded, staticPreview]);

  // Schedule widget data loading
  const scheduleChar = useMemo(() => {
      if (!characters || characters.length === 0) return null;
      if (scheduleCharId) return characters.find(c => c.id === scheduleCharId) || characters[0];
      return characters.find(c => c.id === activeCharacterId) || characters[0];
  }, [characters, scheduleCharId, activeCharacterId]);
  const scheduleDateKey = useLocalDateKey(resolveCharTimeZone(scheduleChar));

  useEffect(() => {
      if (!scheduleChar || !isDataLoaded) return;
      getDailyScheduleForChar(scheduleChar).then(s => setScheduleData(s)).catch(() => {});
  }, [scheduleChar, isDataLoaded, scheduleDateKey]);

  // Restore scroll position BEFORE paint to avoid visible flash/slide
  useLayoutEffect(() => {
      const el = scrollContainerRef.current;
      if (!el) return;
      let frame = 0;
      const alignPage = () => {
          if (!el.clientWidth || pageWidthRef.current === el.clientWidth) return;
          pageWidthRef.current = el.clientWidth;
          el.style.scrollBehavior = 'auto';
          el.scrollLeft = el.clientWidth * activePageIndexRef.current;
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(() => { el.style.scrollBehavior = 'smooth'; });
      };
      alignPage();
      const observer = new ResizeObserver(alignPage);
      observer.observe(el);
      return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** 瞬间跳到某一页（不播放平滑滚动）。 */
  const jumpToPage = useCallback((index: number) => {
      activePageIndexRef.current = index;
      _lastPageIndex = index;
      setActivePageIndex(index);
      const el = scrollContainerRef.current;
      if (!el) return;
      // 容器上有行内 scroll-behavior: smooth，scrollTo({ behavior: 'auto' }) 仍会平滑滚动；临时改成 auto 才能瞬间到位
      el.style.scrollBehavior = 'auto';
      el.scrollLeft = el.clientWidth * index;
      requestAnimationFrame(() => { el.style.scrollBehavior = 'smooth'; });
  }, []);

  // 页数变少（换方向、关掉组件）时把当前页夹回范围内；整理完去空页由 finishLayoutEditing 自己换算页号
  useEffect(() => {
      const last = totalPages - 1;
      if (activePageIndexRef.current > last) jumpToPage(last);
  }, [totalPages, jumpToPage]);

  const handleScroll = () => {
      if (scrollContainerRef.current) {
          const width = scrollContainerRef.current.clientWidth;
          if (!width || width !== pageWidthRef.current) return;
          const scrollLeft = scrollContainerRef.current.scrollLeft;
          const index = Math.round(scrollLeft / width);
          setActivePageIndex(index);
          activePageIndexRef.current = index;
          _lastPageIndex = index; // Persist across remounts
      }
  };

  // --- Mouse Drag Handlers ---
  const handleMouseDown = (e: React.MouseEvent) => {
      if (!scrollContainerRef.current || layoutEditing) return;
      isDragging.current = true;
      dragMoved.current = 0;
      startX.current = e.pageX - scrollContainerRef.current.offsetLeft;
      scrollLeftRef.current = scrollContainerRef.current.scrollLeft;
      
      // Disable snap and smooth scroll for direct control
      scrollContainerRef.current.style.scrollBehavior = 'auto';
      scrollContainerRef.current.style.scrollSnapType = 'none';
      scrollContainerRef.current.style.cursor = 'grabbing';
  };

  const handleMouseMove = (e: React.MouseEvent) => {
      if (layoutEditing || !isDragging.current || !scrollContainerRef.current) return;
      e.preventDefault();
      const x = e.pageX - scrollContainerRef.current.offsetLeft;
      const walk = (x - startX.current);
      scrollContainerRef.current.scrollLeft = scrollLeftRef.current - walk;
      
      dragMoved.current = Math.abs(x - (startX.current + scrollContainerRef.current.offsetLeft)); 
  };

  const handleMouseUp = () => {
      if (!isDragging.current || !scrollContainerRef.current) return;
      isDragging.current = false;
      
      // Restore styles
      scrollContainerRef.current.style.scrollBehavior = 'smooth';
      scrollContainerRef.current.style.scrollSnapType = 'x mandatory';
      scrollContainerRef.current.style.cursor = 'grab';
  };

  const handleMouseLeave = () => {
      if (isDragging.current) handleMouseUp();
  };

  const handleClickCapture = (e: React.MouseEvent) => {
      if (dragMoved.current > 5 || Date.now() < suppressLayoutClickUntil.current) {
          e.stopPropagation();
          e.preventDefault();
      }
  };

  // --- 整理模式 ---

  /** 当前方向的工作布局（去掉了此刻不可用的条目）；还没有工作布局时用渲染出来的那份。 */
  const currentEditLayout = (): LauncherLayout => {
      const working = workingLayoutRef.current;
      if (!working || working.orientation !== orientation) return resolvedLayout;
      return { items: working.layout.items.filter(item => availableSet.has(item.id)) };
  };

  const setWorking = (next: WorkingLayout | null) => {
      workingLayoutRef.current = next;
      setWorkingLayout(next);
  };

  /** 写当前方向的布局。看不见的条目由 mergeLayoutForSave 按存储原位放回去（docs/ios-package.md「数据往返无损」）。 */
  const saveLayout = (layout: LauncherLayout, { compact = false } = {}) => {
      const stored = theme.launcherLayouts?.[orientation];
      // compact：退出整理时去空页。要对「合并了看不见条目之后」的结果整体去，看不见的条目才会跟邻居一起前移
      const saved = compact
          ? finalizeLayoutForSave(layout, stored, availableIds, orientation, widgetKinds)
          : mergeLayoutForSave(layout, stored, availableIds, orientation, widgetKinds);
      const patch: Partial<OSTheme> = {
          launcherLayouts: { ...theme.launcherLayouts, [orientation]: saved },
      };
      // 同网址的另一条版本通道共用这份数据，那边的旧代码只认图标顺序：竖屏保存时顺带写一份按阅读顺序排好的
      if (orientation === 'portrait') patch.launcherAppOrder = launcherOrderForSave(layoutAppOrder(layout), theme.launcherAppOrder);
      void updateTheme(patch);
  };

  // 进入整理模式（以及整理中换了方向）时，以眼前看到的布局作为工作布局
  useEffect(() => {
      if (!layoutEditing || workingLayoutRef.current?.orientation === orientation) return;
      setWorking({ orientation, layout: resolvedLayout, dirty: false });
  }, [layoutEditing, orientation]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateDropTarget = useCallback((next: DropTarget | null) => {
      if (sameTarget(dropTargetRef.current, next)) return;
      dropTargetRef.current = next;
      setDropTarget(next);
  }, []);

  /** 按指针位置算网格条目在当前页的落点；指针不在分页区里（比如落在底栏上）时没有落点。 */
  const gridTargetAt = (pointer: LayoutPointer, clientX: number, clientY: number): DropTarget | null => {
      const scroller = scrollContainerRef.current;
      if (!scroller) return null;
      const pagesRect = scroller.getBoundingClientRect();
      if (clientX < pagesRect.left || clientX > pagesRect.right || clientY < pagesRect.top || clientY > pagesRect.bottom) return null;
      const page = activePageIndexRef.current;
      const grid = scroller.children[page]?.querySelector<HTMLElement>('[data-launcher-grid]');
      if (!grid) return null;
      const rect = grid.getBoundingClientRect();
      const style = getComputedStyle(grid);
      const { cols, rows } = LAUNCHER_GRID[orientation];
      const base = currentEditLayout();
      const size = itemSize(base.items.find(item => item.id === pointer.key) || {});
      const cell = gridCellFromPoint(
          { x: clientX - (pointer.grabOffsetX || 0), y: clientY - (pointer.grabOffsetY || 0) },
          { left: rect.left, top: rect.top, width: rect.width, height: rect.height, cols, rows, colGap: parseFloat(style.columnGap) || 0, rowGap: parseFloat(style.rowGap) || 0 },
          size,
      );
      const target = { page, ...cell };
      return { id: pointer.key, ...target, ...size, ok: !!moveLayoutItem(base, pointer.key, target, orientation) };
  };

  /** 松手放下网格条目：放得下就采用并保存；放不下（moveLayoutItem 返回 null）就弹回原位、什么都不改。 */
  const dropGridItem = (target: DropTarget): boolean => {
      const base = currentEditLayout();
      const source = base.items.find(item => item.id === target.id);
      if (!source || (source.page === target.page && source.col === target.col && source.row === target.row)) return false;
      const next = moveLayoutItem(base, target.id, target, orientation);
      if (!next) return false;
      setWorking({ orientation, layout: next, dirty: true });
      saveLayout(next);
      return true;
  };

  const reorderDock = (source: string, target: string): boolean => {
      const items = launcherDockOrderRef.current;
      const from = items.indexOf(source);
      const to = items.indexOf(target);
      if (source === target || from < 0 || to < 0) return false;
      const next = [...items];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      launcherDockOrderRef.current = next;
      setLauncherDockOrder(next);
      void updateTheme({ launcherDockOrder: next });
      return true;
  };

  const clearLayoutPressTimer = useCallback(() => {
      if (layoutPressTimer.current) clearTimeout(layoutPressTimer.current);
      layoutPressTimer.current = null;
  }, []);

  const clearLayoutPageTurn = useCallback(() => {
      if (layoutPageTurnTimer.current) clearTimeout(layoutPageTurnTimer.current);
      layoutPageTurnTimer.current = null;
      layoutPageTurnDirection.current = 0;
  }, []);

  const activateLayoutDrag = useCallback((pointer: LayoutPointer) => {
      if (pointer.ghost) return;
      const rect = pointer.element.getBoundingClientRect();
      const ghost = pointer.element.cloneNode(true) as HTMLElement;
      ghost.removeAttribute('data-launcher-item');
      ghost.removeAttribute('data-launcher-kind');
      ghost.classList.remove('launcher-edit-item', 'launcher-drop-target');
      ghost.classList.add('launcher-drag-ghost');
      Object.assign(ghost.style, {
          position: 'fixed',
          left: `${rect.left}px`,
          top: `${rect.top}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
          margin: '0',
          pointerEvents: 'none',
          zIndex: '9999',
          transform: 'scale(1.055)',
          transformOrigin: 'center',
          transition: 'none',
      });
      document.body.appendChild(ghost);
      pointer.ghost = ghost;
      pointer.grabOffsetX = pointer.x - rect.left;
      pointer.grabOffsetY = pointer.y - rect.top;
      pointer.element.classList.add('launcher-dragging');
      pointer.element.style.pointerEvents = 'none';
  }, []);

  const queueLayoutPageTurn = useCallback((direction: -1 | 1) => {
      if (layoutPageTurnDirection.current === direction && layoutPageTurnTimer.current) return;
      clearLayoutPageTurn();
      layoutPageTurnDirection.current = direction;
      const turn = () => {
          const pointer = layoutPointer.current;
          const scroller = scrollContainerRef.current;
          if (!pointer?.active || !isGridKind(pointer.kind) || !scroller || layoutPageTurnDirection.current !== direction) {
              clearLayoutPageTurn();
              return;
          }
          // 能翻到末尾那页空页
          const nextPage = Math.max(0, Math.min(totalPagesRef.current - 1, activePageIndexRef.current + direction));
          if (nextPage === activePageIndexRef.current) {
              clearLayoutPageTurn();
              return;
          }
          updateDropTarget(null);
          activePageIndexRef.current = nextPage;
          setActivePageIndex(nextPage);
          _lastPageIndex = nextPage;
          scroller.scrollTo({ left: scroller.clientWidth * nextPage, behavior: 'smooth' });
          layoutPageTurnTimer.current = setTimeout(turn, 760);
      };
      layoutPageTurnTimer.current = setTimeout(turn, 560);
  }, [clearLayoutPageTurn, updateDropTarget]);

  useEffect(() => () => {
      clearLayoutPressTimer();
      clearLayoutPageTurn();
      layoutPointer.current?.ghost?.remove();
  }, [clearLayoutPageTurn, clearLayoutPressTimer]);

  const handleLayoutPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      // 已经有一根手指在拖时忽略别的手指：覆盖掉 layoutPointer 会让前一个幽灵元素留在 body 上、原条目一直点不动
      if (layoutPointer.current?.active) return;
      if ((e.target as HTMLElement).closest('[data-launcher-control]')) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const launcherRoot = e.currentTarget;
      const item = (e.target as HTMLElement).closest<HTMLElement>('[data-launcher-item]');
      if (!item) return;
      const key = item.dataset.launcherItem;
      const kind = item.dataset.launcherKind;
      if (!key || !kind) return;
      clearLayoutPressTimer();
      layoutPointer.current = { pointerId: e.pointerId, key, kind, x: e.clientX, y: e.clientY, active: layoutEditing, element: item };
      if (layoutEditing) {
          activateLayoutDrag(layoutPointer.current);
          launcherRoot.setPointerCapture(e.pointerId);
          e.preventDefault();
          return;
      }
      layoutPressTimer.current = setTimeout(() => {
          if (!layoutPointer.current || layoutPointer.current.pointerId !== e.pointerId) return;
          layoutPointer.current.active = true;
          activateLayoutDrag(layoutPointer.current);
          launcherRoot.setPointerCapture(e.pointerId);
          // 鼠标按住期间翻页拖动关掉了吸附和平滑滚动，这里按松开鼠标的收尾恢复，否则此后翻页不再吸附
          handleMouseUp();
          suppressLayoutClickUntil.current = Date.now() + 700;
          setWorking({ orientation, layout: resolvedLayout, dirty: false });
          layoutEditTally.current = emptyLauncherEditTally();
          setLayoutEditing(true);
          trackEvent('进入桌面整理模式');
      }, 520);
  };

  const handleLayoutPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const pointer = layoutPointer.current;
      if (!pointer || pointer.pointerId !== e.pointerId) return;
      if (!pointer.active) {
          if (Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 9) {
              clearLayoutPressTimer();
              layoutPointer.current = null;
          }
          return;
      }
      e.preventDefault();
      if (pointer.ghost) {
          pointer.ghost.style.left = `${e.clientX - (pointer.grabOffsetX || 0)}px`;
          pointer.ghost.style.top = `${e.clientY - (pointer.grabOffsetY || 0)}px`;
      }
      if (isGridKind(pointer.kind)) {
          const rootRect = e.currentTarget.getBoundingClientRect();
          if (e.clientX <= rootRect.left + 72) queueLayoutPageTurn(-1);
          else if (e.clientX >= rootRect.right - 72) queueLayoutPageTurn(1);
          else clearLayoutPageTurn();
          pointer.lastX = e.clientX;
          pointer.lastY = e.clientY;
          updateDropTarget(gridTargetAt(pointer, e.clientX, e.clientY));
          return;
      }
      // 底栏条目只在底栏内排序：落点只认另一个底栏条目
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-launcher-item]');
      const targetKey = target?.dataset.launcherItem;
      const targetKind = target?.dataset.launcherKind;
      const validTarget = !!targetKey && targetKind === pointer.kind && targetKey !== pointer.key;
      if (!validTarget) {
          pointer.targetElement?.classList.remove('launcher-drop-target');
          pointer.targetElement = undefined;
          pointer.lastTarget = undefined;
          return;
      }
      if (target === pointer.targetElement) return;
      pointer.targetElement?.classList.remove('launcher-drop-target');
      target?.classList.add('launcher-drop-target');
      pointer.targetElement = target;
      pointer.lastTarget = targetKey;
  };

  const finishLayoutPointer = (e?: React.PointerEvent<HTMLDivElement>) => {
      const pointer = layoutPointer.current;
      if (e && pointer && pointer.pointerId !== e.pointerId) return;
      clearLayoutPressTimer();
      clearLayoutPageTurn();
      if (pointer?.active) {
          suppressLayoutClickUntil.current = Date.now() + 500;
          pointer.element.style.pointerEvents = '';
          pointer.element.classList.remove('launcher-dragging');
          pointer.ghost?.remove();
          pointer.targetElement?.classList.remove('launcher-drop-target');
          const tally = layoutEditTally.current;
          if (isGridKind(pointer.kind)) {
              // 松手时按最后的指针位置重算一次：翻页动画期间网格还在移动，悬停时算的落点可能过时
              const dragged = pointer.lastX !== undefined && pointer.lastY !== undefined;
              const target = dragged ? gridTargetAt(pointer, pointer.lastX!, pointer.lastY!) : null;
              if (target?.ok) {
                  if (dropGridItem(target)) {
                      if (pointer.kind === 'widget') tally.movedWidget = true;
                      else tally.movedApp = true;
                      if (orientation === 'landscape') tally.movedLandscape = true;
                      else tally.movedPortrait = true;
                  }
              } else if (dragged) {
                  // 按住没动就松手不算弹回
                  if (target) tally.blocked = true;
                  else tally.outside = true;
              }
          } else if (pointer.lastTarget && reorderDock(pointer.key, pointer.lastTarget)) {
              tally.movedDock = true;
          }
      }
      updateDropTarget(null);
      layoutPointer.current = null;
  };

  const finishLayoutEditing = () => {
      finishLayoutPointer();
      const working = workingLayoutRef.current;
      const visible = currentEditLayout();
      // 只有这次整理里真放下过才写：没动过的用户继续每次实时推，存储里不落任何东西
      if (working?.dirty && working.orientation === orientation) saveLayout(visible, { compact: true });
      // 只在点「完成」时报。没点完成就离开桌面不另报：每次放下都已当场保存，没有丢掉的改动
      trackEvent('完成桌面整理', launcherEditAnalytics(layoutEditTally.current, orientation));
      setWorking(null);
      setLayoutEditing(false);
      // 去空页后内容整体前移，当前页号按「之前有几个非空页」跟着前移
      jumpToPage(pageIndexAfterCompact(visible, activePageIndexRef.current));
  };

  const contentColor = theme.contentColor || '#ffffff';
  const acnh = theme.skin === 'animalcrossing'; // 动森彩蛋：Dock 换奶油木质底
  const paper = theme.skin !== 'animalcrossing' && theme.skin !== 'mobilegame' && theme.skin !== 'tamagotchi' && isPaperWallpaper(theme.wallpaper);
  // 已迁移 App 外壳已收回到可见 viewport 底边，dock 仅需自留视觉间距，无需再 + safe-bottom
  // （否则会比 home 条上方多让 34px，dock 看起来悬空）。
  const launcherBottomInset = '1.25rem';
  
  const totalUnread = Object.values(unreadMessages).reduce((a, b) => a + b, 0);
  const widgetUnread = widgetChar && unreadMessages[widgetChar.id] ? unreadMessages[widgetChar.id] : 0;

  // openApp / updateTheme 随 OSContext 每次渲染重建；经 ref 转一道得到稳定引用，网格条目的 memo 才挡得住
  const openAppRef = useRef(openApp);
  openAppRef.current = openApp;
  const updateThemeRef = useRef(updateTheme);
  updateThemeRef.current = updateTheme;
  const stableOpenApp = useCallback((id: AppID) => openAppRef.current(id), []);

  // 每个组件的内容按自己的依赖 memo：比如日程数据到达只换日程卡这一个元素，其余条目不重渲染
  const widgetSlots = theme.launcherWidgets || {};
  const timeContractMode = resolveTimeContractTheme(theme.scheduleAppTheme);
  const clockContent = useMemo(() => <DesktopClock />, []);
  const characterContent = useMemo(() => (
      <CharacterWidget
          char={widgetChar}
          unreadCount={widgetUnread}
          lastMessage={lastMessage}
          onClick={() => { if (!layoutEditing) stableOpenApp(AppID.Chat); }}
          contentColor={contentColor}
          paper={paper}
      />
  ), [widgetChar, widgetUnread, lastMessage, layoutEditing, contentColor, paper, stableOpenApp]);
  const scheduleContent = useMemo(() => {
      // 没有角色时不渲染内容，格子照样占着；整理模式下给个虚线占位好让人能拖
      if (!scheduleChar) return layoutEditing ? <div className="launcher-widget-placeholder" style={{ color: contentColor }}>日程</div> : null;
      return (
          <ScheduleHomeWidget
              schedule={scheduleData}
              character={scheduleChar}
              contentColor={contentColor}
              onOpen={() => { if (layoutEditing) return; setScheduleViewerOpen(true); trackEvent('打开角色日程面板'); }}
              acnh={acnh}
              paper={paper}
          />
      );
  }, [scheduleChar, scheduleData, layoutEditing, contentColor, acnh, paper]);
  const musicContent = useMemo(() => (
      <SquareSlot removeLabel="删除音乐组件" onRemove={layoutEditing ? () => { void updateThemeRef.current({ launcherMusicVisible: false }); } : undefined}>
          <NowPlayingSquareWidget contentColor={contentColor} />
      </SquareSlot>
  ), [layoutEditing, contentColor]);
  const squareImage = widgetSlots['dsq'];
  const imageContent = useMemo(() => (
      <SquareSlot removeLabel="删除图片组件" onRemove={layoutEditing ? () => { void updateThemeRef.current({ launcherImageVisible: false }); } : undefined}>
          <DesktopSquareImage
              image={squareImage}
              contentColor={contentColor}
              onClick={() => { if (!layoutEditing) stableOpenApp(AppID.Appearance); }}
              acnh={acnh}
          />
      </SquareSlot>
  ), [squareImage, layoutEditing, contentColor, acnh, stableOpenApp]);
  const imageTL = widgetSlots['tl'];
  const imageTR = widgetSlots['tr'];
  const imageWide = widgetSlots['wide'];
  const imageTLContent = useMemo(() => <SquareSlot><DesktopWidgetImage image={imageTL} /></SquareSlot>, [imageTL]);
  const imageTRContent = useMemo(() => <SquareSlot><DesktopWidgetImage image={imageTR} /></SquareSlot>, [imageTR]);
  const imageWideContent = useMemo(() => <DesktopWidgetImage image={imageWide} />, [imageWide]);
  const calendarContent = useMemo(() => (
      <TimeContractCalendar
          contentColor={contentColor}
          openApp={stableOpenApp}
          anniversaries={anniversaries}
          tasks={calendarTasks}
          mode={timeContractMode}
          characters={characters}
          acnh={acnh}
          paper={paper}
      />
  ), [contentColor, stableOpenApp, anniversaries, calendarTasks, timeContractMode, characters, acnh, paper]);
  const widgetContent: Record<string, React.ReactNode> = {
      [LAUNCHER_WIDGET.clock]: clockContent,
      [LAUNCHER_WIDGET.character]: characterContent,
      [LAUNCHER_WIDGET.schedule]: scheduleContent,
      [LAUNCHER_WIDGET.music]: musicContent,
      [LAUNCHER_WIDGET.image]: imageContent,
      [LAUNCHER_WIDGET.imageTL]: imageTLContent,
      [LAUNCHER_WIDGET.imageTR]: imageTRContent,
      [LAUNCHER_WIDGET.imageWide]: imageWideContent,
      [LAUNCHER_WIDGET.calendar]: calendarContent,
  };

  // 手游主题：整页换成二次元手游首页布局（独立组件自渲染），不走下面的默认/动森启动器。
  if (theme.skin === 'mobilegame') {
    return <MobileGameHome />;
  }

  // 电子宠物主题：桌面即养成机——角色真实小屋做舞台 + 四颗糖果实体键（独立组件自渲染）。
  if (theme.skin === 'tamagotchi') {
    return <TamagotchiHome />;
  }

  if (theme.skin === 'homely') {
    return <React.Suspense fallback={<div className="h-full w-full bg-[#dce3d5]" role="status">正在回家…</div>}><HomelyHome /></React.Suspense>;
  }

  if (theme.skin === 'companion') {
    return (
      <React.Suspense fallback={<div className="h-full w-full bg-[#100d1c]" />}>
        <CompanionHome />
      </React.Suspense>
    );
  }

  const { portrait: portraitGrid, landscape: landscapeGrid } = LAUNCHER_GRID;

  return (
    <div
      className={`launcher-desktop h-full w-full flex flex-col relative z-10 overflow-hidden font-sans select-none ${layoutEditing ? 'launcher-editing' : ''}`}
      // 横屏专用样式一律按这个属性写，不用 @media (orientation)：JS 选的网格和 CSS 永远一致
      data-launcher-orientation={orientation}
      onPointerDown={handleLayoutPointerDown}
      onPointerMove={handleLayoutPointerMove}
      onPointerUp={finishLayoutPointer}
      onPointerCancel={finishLayoutPointer}
      onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('[data-launcher-item]')) e.preventDefault();
      }}
    >
      <style>{`
        .launcher-pages { min-height: 0; }
        .launcher-page {
          padding-top: max(3rem, calc(var(--chrome-top, 24px) + 12px));
          padding-left: max(1.5rem, env(safe-area-inset-left));
          padding-right: max(1.5rem, env(safe-area-inset-right));
          padding-bottom: 1.5rem;
        }
        .launcher-editing .launcher-page { padding-top: max(5rem, calc(var(--safe-top, 0px) + 4rem)); }
        .launcher-grid {
          position: relative;
          flex: none;
          width: 100%;
          height: 100%;
          display: grid;
          grid-template-columns: repeat(${portraitGrid.cols}, minmax(0, 1fr));
          grid-template-rows: repeat(${portraitGrid.rows}, minmax(0, 1fr));
          column-gap: 0.75rem;
          row-gap: 0.375rem;
        }
        .launcher-desktop[data-launcher-orientation="landscape"] .launcher-page {
          overflow-y: auto;
          overscroll-behavior-y: contain;
        }
        .launcher-desktop[data-launcher-orientation="landscape"] .launcher-grid {
          grid-template-columns: repeat(${landscapeGrid.cols}, minmax(0, 1fr));
          grid-template-rows: repeat(${landscapeGrid.rows}, minmax(6rem, 1fr));
          height: max(100%, calc(${landscapeGrid.rows} * 6rem + ${landscapeGrid.rows - 1} * 0.5rem));
          max-width: 1100px;
          margin-inline: auto;
          column-gap: 1rem;
          row-gap: 0.5rem;
        }
        .launcher-cell { position: relative; min-width: 0; min-height: 0; }
        .launcher-cell-app { display: flex; align-items: center; justify-content: center; }
        .launcher-cell-app > * { max-width: 100%; }
        .launcher-square-slot {
          width: 100%; height: 100%;
          container-type: size;
          display: flex; align-items: center; justify-content: center;
        }
        .launcher-square {
          position: relative; flex: none;
          width: 100%; height: 100%;
          width: min(100cqw, 100cqh); height: min(100cqw, 100cqh);
        }
        .launcher-widget-placeholder {
          width: 100%; height: 100%;
          display: flex; align-items: center; justify-content: center;
          border: 1.5px dashed currentColor; border-radius: 1.5rem;
          opacity: .45; font-size: 11px; letter-spacing: .2em;
        }
        .launcher-drop-preview {
          pointer-events: none; z-index: 15;
          border: 2px dashed currentColor; border-radius: 1.35rem;
          background: color-mix(in srgb, currentColor 14%, transparent);
        }
        .launcher-drop-preview.is-blocked {
          color: #e5484d;
          background: rgba(229,72,77,.12);
        }
        .launcher-widget-remove {
          position: absolute; top: 0; right: 0; z-index: 30;
          min-width: 44px; min-height: 44px; border-radius: 999px;
          background: #fffdf8; color: #a93232; box-shadow: 0 2px 8px #0003;
          font-size: 12px; touch-action: manipulation;
        }
        .launcher-edit-item {
          touch-action: none;
          cursor: grab;
          transition: transform 180ms cubic-bezier(.2,.75,.25,1), opacity 150ms ease, filter 150ms ease;
          will-change: transform;
        }
        .launcher-dragging {
          cursor: grabbing;
          opacity: .18;
        }
        .launcher-drag-ghost {
          opacity: .96;
          filter: drop-shadow(0 12px 14px rgba(75,65,54,.18));
          cursor: grabbing;
        }
        .launcher-drop-target {
          transform: scale(.93);
          opacity: .52;
          outline: 1.5px dashed rgba(75,65,54,.36);
          outline-offset: 5px;
          border-radius: 1.35rem;
        }
      `}</style>

      {layoutEditing && (
          <div className="absolute top-[calc(var(--safe-top)+0.65rem)] left-4 right-4 z-50 flex items-center justify-between rounded-full px-3 py-2"
              style={{ background: 'rgba(75,65,54,0.88)', color: '#fffdf8', boxShadow: '0 8px 24px rgba(75,65,54,0.20)' }}>
              <span className="text-[10px] font-semibold tracking-wide">按住拖动，放进空位，或与同样大小的一块互换</span>
              <button onClick={finishLayoutEditing} className="ml-3 px-3 py-1 rounded-full text-[10px] font-bold bg-white/15 active:scale-95">完成</button>
          </div>
      )}
      
      {/* Visual Elements (Decorative Background - Static, low-cost gradients instead of blur) */}
      {/* 动森模式跳过；底部暖色光斑仅用于纸张壁纸，避免给其他壁纸染色。 */}
      {!acnh && (
      <div className="absolute inset-0 pointer-events-none">
          <div className="absolute -top-20 -right-20 w-80 h-80 rounded-full" style={{ background: paper ? 'radial-gradient(circle, rgba(255,255,255,0.22) 0%, transparent 68%)' : 'radial-gradient(circle, rgba(255,255,255,0.05) 0%, transparent 70%)' }}></div>
          {paper && <div className="absolute -bottom-20 -left-20 w-80 h-80 rounded-full" style={{ background: 'radial-gradient(circle, rgba(123,104,78,0.06) 0%, transparent 68%)' }}></div>}
      </div>
      )}

      {/* Scrollable Content Layer：每个直接子元素是一页（美化预览按 .launcher-pages > div 分页） */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        onClickCapture={handleClickCapture}
        className="launcher-pages flex-1 min-h-0 flex overflow-x-auto snap-x snap-mandatory no-scrollbar cursor-grab active:cursor-grabbing"
        style={{
            scrollBehavior: 'smooth',
            overscrollBehaviorX: 'contain',
            overscrollBehaviorY: 'none',
            touchAction: layoutEditing ? 'pan-y' : 'pan-x pan-y',
            willChange: 'scroll-position',
            contain: 'layout paint',
            transform: 'translateZ(0)',
            WebkitOverflowScrolling: 'touch',
        }}
      >
          {pageItems.map((items, pageIndex) => (
              <div
                key={pageIndex}
                className="launcher-page w-full flex-shrink-0 snap-center snap-always flex flex-col h-full"
                style={{ contentVisibility: 'auto', contain: 'layout paint', transform: 'translateZ(0)' }}
              >
                  <div className="launcher-grid" data-launcher-grid>
                      {items.map(item => {
                          const widget = isLauncherWidgetId(item.id);
                          const { w, h } = itemSize(item);
                          return (
                              <LauncherGridCell
                                  key={item.id}
                                  id={item.id}
                                  kind={widget ? 'widget' : 'app'}
                                  col={item.col}
                                  row={item.row}
                                  w={w}
                                  h={h}
                                  editing={layoutEditing}
                                  app={widget ? undefined : appById.get(item.id)}
                                  openApp={stableOpenApp}
                                  content={widget ? widgetContent[item.id] : undefined}
                              />
                          );
                      })}
                      {dropTarget?.page === pageIndex && (
                          <div
                              aria-hidden="true"
                              className={`launcher-drop-preview ${dropTarget.ok ? '' : 'is-blocked'}`}
                              style={{ ...gridArea(dropTarget), color: contentColor }}
                          />
                      )}
                      {/* 自由贴纸：一层叠在内容上的装饰，不进网格模型（z-20 浮在组件之上） */}
                      {pageIndex === decorationPage && theme.desktopDecorations && theme.desktopDecorations.length > 0 && (
                        <div className="absolute inset-0 pointer-events-none overflow-hidden z-20">
                          {theme.desktopDecorations.map(deco => (
                            <img
                              key={deco.id}
                              src={deco.content}
                              alt=""
                              loading="lazy"
                              className="absolute w-16 h-16 object-contain select-none"
                              style={{
                                left: `${deco.x}%`,
                                top: `${deco.y}%`,
                                transform: `translate(-50%, -50%) scale(${deco.scale}) rotate(${deco.rotation}deg)${deco.flip ? ' scaleX(-1)' : ''}`,
                                opacity: deco.opacity,
                                zIndex: deco.zIndex,
                                filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.15))',
                              }}
                            />
                          ))}
                        </div>
                      )}
                  </div>
              </div>
          ))}
      </div>

      {/* Page Indicators */}
      <div
          className="absolute left-0 w-full flex justify-center gap-1 pointer-events-none z-20"
          style={{ bottom: `calc(${launcherBottomInset} + 5.5rem)` }}
          aria-hidden="true"
      >
          {Array.from({ length: totalPages }).map((_, i) => (
              // 每个页码占固定 16px 槽位，只动画内部圆点。旧版直接动画 flex child 的宽度，
              // 快速划过多页时 WebKit 会一边改宽一边重算整行居中，几个过渡态就会挤成方块串。
              <div key={i} className="flex h-1.5 w-4 shrink-0 items-center justify-center">
                  <div
                    className={`h-1.5 rounded-full transform-gpu transition-[width,opacity] duration-300 ${activePageIndex === i ? 'w-4 opacity-100' : 'w-1.5 opacity-40'}`}
                    style={{ backgroundColor: contentColor }}
                  />
              </div>
          ))}
      </div>

      {/* Floating Dock：不进网格模型，只在底栏内排序 */}
      <div
           className="mt-auto flex justify-center w-full px-4 relative z-30"
           style={{ paddingBottom: launcherBottomInset }}
      >
           <div
             className={`rounded-[1.75rem] px-4 py-3 flex gap-3 sm:gap-6 items-center mx-auto max-w-full justify-between overflow-x-auto no-scrollbar transform-gpu ${acnh || paper ? '' : 'bg-white/30 border border-white/25 shadow-[0_8px_40px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08)]'}`}
             style={acnh ? { background: 'transparent' } : paper ? {
               background: 'rgba(224,221,215,0.42)',
               border: '1px solid rgba(91,72,51,0.07)',
               boxShadow: '0 6px 18px rgba(91,72,51,0.065)',
             } : undefined}
           >
               {dockAppsConfig.map(app => (
                   <div key={app.id} data-launcher-item={app.id} data-launcher-kind="dock" className={`relative ${layoutEditing ? 'launcher-edit-item' : ''}`}>
                        <AppIcon app={app} onClick={() => { if (!layoutEditing) openApp(app.id); }} variant="dock" size="md" />
                        {app.id === 'chat' && totalUnread > 0 && (
                            <div className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full text-white text-[9px] flex items-center justify-center border-2 border-white/20 shadow-sm font-bold pointer-events-none animate-pop-in">
                                {totalUnread > 9 ? '9+' : totalUnread}
                            </div>
                        )}
                   </div>
               ))}
           </div>
      </div>

      <ScheduleFullscreenViewer
          open={scheduleViewerOpen}
          onClose={() => setScheduleViewerOpen(false)}
          characters={characters}
          activeCharId={scheduleChar?.id || null}
          onSwitchCharacter={(id) => setScheduleCharId(id)}
          schedule={scheduleData}
          activeCharacter={scheduleChar}
      />

    </div>
  );
};

export default Launcher;
