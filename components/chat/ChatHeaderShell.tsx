import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CaretLeft, Lightning, Stop } from '@phosphor-icons/react';
import { CharacterBuff, CharacterProfile } from '../../types';
import TokenImg from '../os/TokenImg';
import { chatCharacterDisplayName } from '../../utils/characterRemark';
import { useReducedBlur } from '../../utils/blurPolicy';
import { probeElementTone, type StatusBarTone } from '../../utils/statusBarToneProbe';

/** header 实际只用到这些字段——放宽类型让群聊传合成对象（群名/群头像）复用本组件 */
type HeaderCharacter = Pick<CharacterProfile, 'id' | 'name' | 'avatar'> & Partial<Pick<CharacterProfile, 'description' | 'chatShowRemark'>> & { activeBuffs?: CharacterBuff[] };

interface TokenBreakdown {
    prompt: number;
    completion: number;
    total: number;
    msgCount: number;
    pass: string;
}

interface ChatHeaderShellProps {
    selectionMode: boolean;
    selectedCount: number;
    onCancelSelection: () => void;
    activeCharacter: HeaderCharacter;
    isTyping: boolean;
    isSummarizing: boolean;
    /** 覆盖状态区的「在线」文案（群聊传 "N 成员"）。不传 = 原行为 */
    statusText?: string;
    /** 可选的附加操作，群聊用来放置“记忆规则”帮助入口。 */
    extraAction?: { label: string; icon: React.ReactNode; onClick: () => void };
    /** 触发按钮图标：生成中想显示"停止"时传 'stop'。不传 = 原行为（闪电） */
    triggerIcon?: 'lightning' | 'stop';
    /** 私聊启用底部生成入口时隐藏顶栏闪电。 */
    hideTrigger?: boolean;
    isEmotionEvaluating?: boolean;
    isMemoryPalaceProcessing?: boolean;
    memoryPalaceStatusText?: string;
    lastTokenUsage: number | null;
    tokenBreakdown?: TokenBreakdown | null;
    onClose: () => void;
    onTriggerAI: () => void;
    onShowCharsPanel: () => void;
    onDeleteBuff?: (buffId: string) => void;
    /** 隐藏顶栏情绪 buff 栏（Appearance 里的「显示情绪栏」开关）。 */
    hideBuffs?: boolean;
    headerStyle?: 'default' | 'minimal' | 'gradient' | 'wechat' | 'telegram' | 'discord' | 'pixel';
    avatarShape?: 'circle' | 'rounded' | 'square';
    headerAlign?: 'left' | 'center';
    headerDensity?: 'compact' | 'default' | 'airy';
    statusStyle?: 'subtle' | 'pill' | 'dot';
    chromeStyle?: 'soft' | 'flat' | 'floating' | 'pixel';
    /** 动森彩蛋模式：头部换成木质草绿栏。 */
    acnh?: boolean;
    /** 装扮、白框、主题等会改顶栏颜色的输入变了就换一个新值；传了才实测顶栏深浅定状态栏字色（预览小样不传）。 */
    toneProbeKey?: unknown;
}

const COLLAPSED_BUFF_MIN = 2;
const COLLAPSED_BUFF_MAX = 3;
const CHIP_GAP_PX = 2;

const normalizeIntensity = (n: number | undefined | null): 1 | 2 | 3 => {
    const parsed = Number.isFinite(n) ? Math.round(Number(n)) : 2;
    if (parsed <= 1) return 1;
    if (parsed >= 3) return 3;
    return 2;
};

const intensityDots = (n: number | undefined | null) => {
    const safe = normalizeIntensity(n);
    return '●'.repeat(safe) + '○'.repeat(3 - safe);
};

const ChatHeaderShell: React.FC<ChatHeaderShellProps> = ({
    selectionMode,
    selectedCount,
    onCancelSelection,
    activeCharacter,
    isEmotionEvaluating,
    isMemoryPalaceProcessing,
    memoryPalaceStatusText,
    lastTokenUsage,
    tokenBreakdown,
    onClose,
    onTriggerAI,
    onShowCharsPanel,
    onDeleteBuff,
    statusText,
    extraAction,
    triggerIcon = 'lightning',
    hideTrigger = false,
    hideBuffs = false,
    headerStyle = 'default',
    avatarShape = 'circle',
    headerAlign = 'left',
    headerDensity = 'default',
    statusStyle = 'subtle',
    chromeStyle = 'soft',
    acnh = false,
    toneProbeKey,
}) => {
    const buffs: CharacterBuff[] = hideBuffs ? [] : (activeCharacter.activeBuffs || []);
    const displayName = chatCharacterDisplayName(activeCharacter);
    const [openBuff, setOpenBuff] = useState<CharacterBuff | null>(null);
    const [buffListSource, setBuffListSource] = useState<'overflow' | 'signature' | null>(null);
    const [confirmDeleteBuff, setConfirmDeleteBuff] = useState<CharacterBuff | null>(null);
    const [collapsedVisibleCount, setCollapsedVisibleCount] = useState(() => Math.min(COLLAPSED_BUFF_MAX, buffs.length));
    const cardRef = useRef<HTMLDivElement>(null);
    const buffPanelRef = useRef<HTMLDivElement>(null);
    const signatureRef = useRef<HTMLButtonElement>(null);
    const buffPreviewRef = useRef<HTMLDivElement>(null);
    const measureChipRefs = useRef<Array<HTMLSpanElement | null>>([]);
    const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const visibleBuffs = buffs.slice(0, collapsedVisibleCount);
    const hiddenBuffCount = Math.max(0, buffs.length - collapsedVisibleCount);
    const isBuffListExpanded = buffListSource === 'signature' ? buffs.length > 0 : buffListSource === 'overflow' && hiddenBuffCount > 0;

    const toggleBuff = (buff: CharacterBuff) => {
        setOpenBuff((prev) => (prev?.id === buff.id ? null : buff));
    };

    const handleLongPressStart = (buff: CharacterBuff) => {
        longPressTimerRef.current = setTimeout(() => {
            longPressTimerRef.current = null;
            setConfirmDeleteBuff(buff);
            setOpenBuff(null);
        }, 600);
    };

    const handleLongPressEnd = () => {
        if (longPressTimerRef.current) {
            clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
        }
    };

    const handleConfirmDelete = () => {
        if (confirmDeleteBuff && onDeleteBuff) {
            onDeleteBuff(confirmDeleteBuff.id);
        }
        setConfirmDeleteBuff(null);
    };

    useEffect(() => {
        if (!openBuff && !isBuffListExpanded) return;
        const handler = (e: MouseEvent) => {
            const target = e.target as Node;
            const clickedInsideCard = !!cardRef.current?.contains(target);
            const clickedInsideBuffPanel = !!buffPanelRef.current?.contains(target);
            if (!clickedInsideCard && !clickedInsideBuffPanel && !signatureRef.current?.contains(target)) {
                setOpenBuff(null);
                setBuffListSource(null);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [openBuff, isBuffListExpanded]);

    useEffect(() => {
        setBuffListSource(null);
        setOpenBuff(null);
        setCollapsedVisibleCount(Math.min(COLLAPSED_BUFF_MAX, buffs.length));
    }, [activeCharacter.id, buffs.length]);

    useEffect(() => {
        if (buffs.length <= COLLAPSED_BUFF_MIN) {
            setCollapsedVisibleCount(buffs.length);
            return;
        }

        const updateCollapsedCount = () => {
            const previewNode = buffPreviewRef.current;
            const containerWidth = previewNode?.clientWidth ?? 0;
            const candidateCount = Math.min(COLLAPSED_BUFF_MAX, buffs.length);
            const widths = measureChipRefs.current
                .slice(0, candidateCount)
                .map((node) => node?.offsetWidth ?? 0);

            if (!containerWidth || widths.length < candidateCount || widths.some((width) => width <= 0)) {
                return;
            }

            const hiddenChipWidth = buffs.length > candidateCount ? 30 : 0;
            const totalWidth = widths.reduce((sum, width) => sum + width, 0)
                + CHIP_GAP_PX * Math.max(0, widths.length - 1)
                + hiddenChipWidth
                + (hiddenChipWidth > 0 ? CHIP_GAP_PX : 0);
            const liveOverflow = !!previewNode && previewNode.scrollWidth - previewNode.clientWidth > 1;
            const nextCount = candidateCount >= 3 && (totalWidth > containerWidth || liveOverflow) ? COLLAPSED_BUFF_MIN : candidateCount;
            setCollapsedVisibleCount((prev) => (prev === nextCount ? prev : nextCount));
        };

        updateCollapsedCount();

        const resizeObserver = typeof ResizeObserver !== 'undefined' && buffPreviewRef.current
            ? new ResizeObserver(updateCollapsedCount)
            : null;
        if (resizeObserver && buffPreviewRef.current) {
            resizeObserver.observe(buffPreviewRef.current);
            // 只在可用宽度或标签尺寸真正变化时重新测量，避免键盘每帧缩放窗口都触发布局读取。
            measureChipRefs.current.forEach(node => { if (node) resizeObserver.observe(node); });
            return () => resizeObserver.disconnect();
        }
        window.addEventListener('resize', updateCollapsedCount);
        return () => window.removeEventListener('resize', updateCollapsedCount);
    }, [activeCharacter.id, buffs.length]);

    const isDarkHeader = headerStyle === 'discord';
    const isPixelHeader = headerStyle === 'pixel';
    const reducedBlur = useReducedBlur();
    const useCenteredLayout = headerAlign === 'center';
    const avatarRadiusClass = avatarShape === 'square' ? 'rounded-sm' : avatarShape === 'rounded' ? 'rounded-xl' : 'rounded-full';
    // 动森：情绪 buff 胶囊统一奶油底 + 棕字，和谐进绿顶栏（否则各 buff 自带的彩色底铺在绿上很糊）
    const buffChipStyle = (buff: CharacterBuff): React.CSSProperties => acnh
        ? { color: '#6b5a3e', borderColor: '#e6dab4', background: '#fbf4de' }
        : { color: buff.color || '#db2777', borderColor: `${buff.color || '#db2777'}40`, background: `${buff.color || '#db2777'}10` };

    const headerToneClass =
        acnh
          ? 'bg-[#a8d6bb] border-b-[3px] border-[#86c29a] shadow-[0_3px_0_rgba(110,160,130,0.22)]'
          :
        headerStyle === 'gradient'
            ? `${reducedBlur ? 'bg-white/90 ' : 'backdrop-blur-xl '}bg-gradient-to-r from-primary/20 via-primary/10 to-white/80 border-b border-slate-200/60 shadow-sm`
            : headerStyle === 'minimal'
              ? `bg-white/95 ${reducedBlur ? '' : 'backdrop-blur-md '}border-b border-slate-200/50 shadow-sm`
              : headerStyle === 'wechat'
                ? `bg-[#f7f7f7]/95 ${reducedBlur ? '' : 'backdrop-blur-md '}border-b border-black/5 shadow-none`
                : headerStyle === 'telegram'
                  ? `${reducedBlur ? 'bg-white/95' : 'bg-white/85 backdrop-blur-xl'} border-b border-sky-100 shadow-sm`
                  : headerStyle === 'discord'
                    ? `bg-slate-900/95 ${reducedBlur ? '' : 'backdrop-blur-xl '}border-b border-white/10 shadow-[0_10px_30px_rgba(15,23,42,0.35)]`
                    : headerStyle === 'pixel'
                      ? 'bg-[#c99872] border-b-[3px] border-[#7b5a40] shadow-[0_4px_0_rgba(123,90,64,0.25)]'
                      : chromeStyle === 'flat'
                        ? 'bg-white border-b border-slate-200 shadow-none'
                        : chromeStyle === 'floating'
                          ? `${reducedBlur ? 'bg-white/95' : 'bg-white/85 backdrop-blur-xl'} border-b border-white/70 shadow-sm`
                          : `${reducedBlur ? 'bg-white/95' : 'bg-white/80 backdrop-blur-xl'} border-b border-slate-200/60 shadow-sm`;
    const headerBaseHeight = headerDensity === 'compact' ? '5rem' : headerDensity === 'airy' ? '7rem' : '6rem';
    // 两种对齐都用对称 py，让内容垂直居中（原标准布局只给 pb → 底贴、上方留白、整体不居中）。
    const headerDensityClass = headerDensity === 'compact' ? 'px-4 py-2' : headerDensity === 'airy' ? 'px-6 py-4' : 'px-5 py-3';
    // 顶栏背景自己铺到刘海下：paddingTop 让出 chrome-top（安全区 + SullyOS 状态栏 + 通话/见面横条），
    // 背景随 .sully-chat-header 一起从 y=0 延伸，刘海段就是顶栏自己的颜色，和其余 App 统一无缝。
    // minHeight 是地板不是固定高度——border-box 下 padding 在它之上叠加把元素撑高、不挤压内容（区别于固定 h-NN 会劈开）。
    // Chat / GroupChat 在 SELF_SAFE_AREA_APPS 名单里，外壳不再让位，这里加一次不会重复。
    const headerSafeStyle: React.CSSProperties = { minHeight: headerBaseHeight, paddingTop: 'var(--chrome-top)' };
    // 白框和装扮用 CSS 把顶栏染深时代码里没有条件可挂，只能渲染后实测；量不出来（图片、认不得的颜色）退回静态声明。
    // 只在输入变化时量一次，不跟消息或每帧走。
    const headerRef = useRef<HTMLDivElement>(null);
    const [probedTone, setProbedTone] = useState<StatusBarTone>('unknown');
    useEffect(() => {
        if (toneProbeKey === undefined || !headerRef.current) return;
        setProbedTone(probeElementTone(headerRef.current));
    }, [toneProbeKey, headerToneClass]);
    const staticTone = isDarkHeader && !acnh ? 'light' : undefined;
    // 浅底不写 dark：App 里默认就是深字，写了反而会压过同屏弹窗自己的 light 声明
    const statusBarTone = probedTone === 'unknown' ? staticTone : probedTone === 'light' ? 'light' : undefined;
    const primaryTextClass = acnh ? 'text-[#6b5a3e]' : isDarkHeader ? 'text-white' : isPixelHeader ? 'text-[#fff7ed]' : 'text-slate-800';
    const secondaryTextClass = acnh ? 'text-[#5a9e7a]' : isDarkHeader ? 'text-slate-400' : isPixelHeader ? 'text-[#f3ddc7]' : 'text-slate-400';
    const iconButtonClass = acnh
        ? 'text-[#6b5a3e] hover:bg-black/5 rounded-full'
        : isDarkHeader
        ? 'text-slate-200 hover:bg-white/10 rounded-full'
        : isPixelHeader
          ? 'text-[#fff7ed] hover:bg-[#f8f0e0]/20 rounded-[4px] border-2 border-[#8f674a] bg-[#f8f0e0]/10'
          : 'text-slate-500 hover:bg-slate-100 rounded-full';
    const actionButtonClass = acnh
        ? 'text-[#6b5a3e] hover:bg-black/5 rounded-full'
        : isDarkHeader
        ? 'text-sky-300 hover:bg-sky-400/10 rounded-full'
        : isPixelHeader
          ? 'text-[#fff7ed] hover:bg-[#f8f0e0]/20 rounded-[4px] border-2 border-[#8f674a] bg-[#f8f0e0]/10'
          : 'text-indigo-500 hover:bg-indigo-50 rounded-full';

    // 在线状态由独立的外观设置决定，头部风格不能覆盖它。预览采样的默认「在线」与真实单聊一致归入 online。
    const isOnlineStatus = !statusText || statusText === '在线' || statusText.toLowerCase() === 'online';
    const statusKindClass = isOnlineStatus ? 'sully-chat-online-status' : 'sully-chat-custom-status';
    const onlineStatusNode = statusStyle === 'pill' ? (
            <div className={`${statusKindClass} text-[9px] px-1.5 py-0.5 rounded-full font-semibold border ${isDarkHeader ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/20' : isPixelHeader ? 'bg-[#fff7ed] text-[#8f674a] border-[#8f674a]/25' : 'bg-emerald-50 text-emerald-500 border-emerald-100'}`}>
                {statusText ?? '在线'}
            </div>
        ) : statusStyle === 'dot' ? (
            <div className={`${statusKindClass} flex items-center gap-1 text-[10px] ${secondaryTextClass}`}>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                <span>{statusText ?? '在线'}</span>
            </div>
        ) : (
            <div className={`${statusKindClass} text-[10px] uppercase ${secondaryTextClass}`}>{statusText ?? '在线'}</div>
        );

    const triggerIconNode = triggerIcon === 'stop'
        ? <Stop className="w-5 h-5" weight="fill" />
        : <Lightning className="w-5 h-5" weight="bold" />;

    // 胶囊只有 16px 高：点在它上方 4px、下方 12px 以内也算点中，多行时取离得最近的一颗。上方只到状态行下沿，
    // 浏览器会把落点往旁边的可点元素吸，再高就抢走「点名字切换会话」。只看坐标、不加任何占位的层：作品会重排顶栏。
    const tapNearestBuff = (e: React.MouseEvent<HTMLElement>): boolean => {
        let nearest: HTMLElement | null = null;
        let distance = Infinity;
        for (const chip of Array.from(headerRef.current?.querySelectorAll<HTMLElement>('.sully-chat-buffs button') ?? [])) {
            const rect = chip.getBoundingClientRect();
            const above = rect.top - e.clientY, below = e.clientY - rect.bottom;
            if (e.clientX < rect.left - 1 || e.clientX > rect.right + 1 || above > 4 || below > 12) continue;
            if (Math.max(above, below) < distance) { nearest = chip; distance = Math.max(above, below); }
        }
        nearest?.click();
        return !!nearest;
    };
    const handleIdentityClick = (e: React.MouseEvent<HTMLElement>) => { if (!tapNearestBuff(e)) onShowCharsPanel(); };

    const renderBuffRow = (centered: boolean) => {
        if (buffs.length === 0) return null;
        const labels = buffs.map(buff => buff.label).join(' | ');
        return (
            <div className={`sully-chat-buffs relative w-full min-w-0 max-w-full ${centered ? 'flex justify-center' : ''}`}>
                <div
                    ref={buffPreviewRef}
                    className={`sully-chat-buff-chips flex w-full min-w-0 max-w-full items-center gap-0.5 overflow-x-auto whitespace-nowrap pr-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${centered ? 'justify-center' : ''}`}
                >
                    {visibleBuffs.map((buff) => (
                        <button
                            key={buff.id}
                            onClick={(e) => { e.stopPropagation(); toggleBuff(buff); }}
                            onTouchStart={(e) => { e.stopPropagation(); handleLongPressStart(buff); }}
                            onTouchEnd={handleLongPressEnd}
                            onTouchCancel={handleLongPressEnd}
                            onMouseDown={(e) => { if (e.button === 0) handleLongPressStart(buff); }}
                            onMouseUp={handleLongPressEnd}
                            onMouseLeave={handleLongPressEnd}
                            className="shrink-0 max-w-[8.75rem] truncate text-[8px] leading-none px-1 py-[3px] rounded-[10px] font-bold border cursor-pointer transition-colors select-none"
                            style={buffChipStyle(buff)}
                            title={buff.label}
                        >
                            {buff.emoji ? `${buff.emoji} ` : ''}
                            {buff.label}
                        </button>
                    ))}
                    {hiddenBuffCount > 0 && (
                        <button
                            onClick={(e) => { e.stopPropagation(); setBuffListSource(prev => prev === 'overflow' ? null : 'overflow'); }}
                            className={`shrink-0 min-w-[22px] text-[8px] leading-none px-1 py-[3px] rounded-[10px] font-bold border transition-colors ${acnh ? 'border-[#e6dab4] text-[#6b5a3e] bg-[#fbf4de]' : 'border-slate-300 text-slate-500 bg-slate-100/90 hover:bg-slate-200/80'}`}
                            title="查看全部状态"
                        >
                            +{hiddenBuffCount}
                        </button>
                    )}
                </div>

                {/* Opt-in via whitebox CSS. The same list remains reachable even with only one or two emotions. */}
                <button
                    type="button"
                    ref={signatureRef}
                    className="sully-chat-buff-signature"
                    style={{ display: 'none' }}
                    data-labels={labels}
                    aria-label={`${labels}，查看全部情绪`}
                    aria-expanded={buffListSource === 'signature'}
                    onClick={e => {
                        e.stopPropagation();
                        setOpenBuff(null);
                        setBuffListSource(prev => prev === 'signature' ? null : 'signature');
                    }}
                >
                    <span>{buffs[0].label}</span>
                </button>
                <div className="pointer-events-none absolute -z-10 h-0 overflow-hidden opacity-0" aria-hidden>
                    <div className="flex items-center gap-0.5 whitespace-nowrap">
                        {buffs.slice(0, Math.min(COLLAPSED_BUFF_MAX, buffs.length)).map((buff, index) => (
                            <span
                                key={`measure-${buff.id}`}
                                ref={(node) => { measureChipRefs.current[index] = node; }}
                                className="inline-flex shrink-0 max-w-[8.75rem] text-[8px] leading-none px-1 py-[3px] rounded-[10px] font-bold border"
                                style={buffChipStyle(buff)}
                            >
                                {buff.emoji ? `${buff.emoji} ` : ''}
                                {buff.label}
                            </span>
                        ))}
                    </div>
                </div>
            </div>
        );
    };

    const floatingStatusNodes = (lastTokenUsage || isEmotionEvaluating || isMemoryPalaceProcessing) ? (
        <div className={`absolute ${extraAction ? 'right-20' : 'right-12'} top-1/2 -translate-y-1/2 flex items-center gap-1.5 pointer-events-none`}>
            {lastTokenUsage && (
                <div className={`sully-chat-token text-[9px] px-1.5 py-0.5 rounded-md font-mono border ${isDarkHeader ? 'bg-slate-800 text-slate-300 border-white/10' : isPixelHeader ? 'bg-[#fff7ed] text-[#8f674a] border-[#8f674a]/20' : 'bg-slate-100/95 text-slate-400 border-slate-200'}`}>
                    {lastTokenUsage} tok
                </div>
            )}
            {isEmotionEvaluating && (
                <div className={`text-[9px] px-1.5 py-0.5 rounded-md font-semibold border animate-pulse ${isDarkHeader ? 'bg-violet-500/15 text-violet-200 border-violet-400/20' : isPixelHeader ? 'bg-[#fff7ed] text-[#8f674a] border-[#8f674a]/20' : 'bg-violet-50/95 text-violet-500 border-violet-200'} sully-chat-task-badge`}>
                    情绪分析中
                </div>
            )}
            {isMemoryPalaceProcessing && (
                <div className={`text-[9px] px-1.5 py-0.5 rounded-md font-semibold border animate-pulse ${isDarkHeader ? 'bg-indigo-500/15 text-indigo-200 border-indigo-400/20' : isPixelHeader ? 'bg-[#f5f3ff] text-[#4338ca] border-[#4338ca]/20' : 'bg-indigo-50/95 text-indigo-600 border-indigo-200'} sully-chat-task-badge`}>
                    {memoryPalaceStatusText || '记忆整理中'}
                </div>
            )}
        </div>
    ) : null;

    const renderCenteredInfo = () => (
        <div className="flex w-full min-w-0 max-w-full flex-col items-center text-center">
            <TokenImg value={activeCharacter.avatar} className={`sully-chat-avatar w-10 h-10 object-cover shadow-sm ${avatarRadiusClass}`} alt="avatar" />
            <div className={`sully-chat-name mt-1 font-bold ${primaryTextClass}`}>{displayName}</div>
            <div className="sully-chat-status flex items-center justify-center gap-2 flex-wrap">
                {onlineStatusNode}
            </div>
            {buffs.length > 0 && (
                <div className="mt-1 min-h-[18px] w-full">
                    {renderBuffRow(true)}
                </div>
            )}
        </div>
    );

    const renderStandardInfo = () => (
        <>
            <TokenImg value={activeCharacter.avatar} className={`sully-chat-avatar w-10 h-10 object-cover shadow-sm ${avatarRadiusClass}`} alt="avatar" />
            <div className="sully-chat-info flex-1 min-w-0 flex flex-col items-start text-left">
                {displayName !== activeCharacter.name && (
                    <div className="sully-chat-original-name" style={{ display: 'none' }}>{activeCharacter.name}</div>
                )}
                <div className={`sully-chat-name font-bold ${primaryTextClass}`}>{displayName}</div>
                <div className="sully-chat-status flex items-center gap-2 flex-wrap">
                    {onlineStatusNode}
                    {lastTokenUsage != null && (
                        <div className={`sully-chat-token text-[9px] px-1.5 py-0.5 rounded-md font-mono border ${isDarkHeader ? 'bg-slate-800 text-slate-300 border-white/10' : isPixelHeader ? 'bg-[#fff7ed] text-[#8f674a] border-[#8f674a]/20' : 'bg-slate-100 text-slate-400 border-slate-200'}`} title={tokenBreakdown ? `prompt: ${tokenBreakdown.prompt} | completion: ${tokenBreakdown.completion} | msgs: ${tokenBreakdown.msgCount} | pass: ${tokenBreakdown.pass}` : ''}>
                            {lastTokenUsage}<span className="sully-chat-token-unit"> tok</span>
                        </div>
                    )}
                    {isEmotionEvaluating && (
                        <div className={`text-[9px] px-1.5 py-0.5 rounded-md font-semibold border animate-pulse ${isDarkHeader ? 'bg-violet-500/15 text-violet-200 border-violet-400/20' : isPixelHeader ? 'bg-[#fff7ed] text-[#8f674a] border-[#8f674a]/20' : 'bg-violet-50 text-violet-500 border-violet-200'} sully-chat-task-badge`}>
                            情绪分析中
                        </div>
                    )}
                </div>
                {buffs.length > 0 && (
                    <div className="mt-1 w-full">
                        {renderBuffRow(false)}
                    </div>
                )}
            </div>
        </>
    );

    return (
        // 横屏键盘上方只剩一百多像素，顶栏整条收起。隐藏写在外层：作品的 CSS 只能写到 .sully-chat-header，盖不住这里。
        <div className="shrink-0 z-30 sticky top-0 short-kb:hidden">
        {/* header 主体：sully-chat-header 钩子背景从 y=0 铺起、paddingTop 让出 chrome-top，刘海段即顶栏自己的背景（无缝，和其余 App 统一）；内容垂直居中 */}
        <div className={`sully-chat-header sully-side-bleed ${headerDensityClass} flex items-center relative ${headerToneClass}`} ref={headerRef} data-statusbar-tone={statusBarTone} style={headerSafeStyle}
            // 胶囊下方的空白是顶栏自己的内边距，不在下面的头像名字区里
            onClick={e => { if (e.target === e.currentTarget) tapNearestBuff(e); }}>
            {/* 动森彩蛋：顶栏右下角纯色松树剪影（z-[-1] 在内容之下，不挡按钮）。塞在 header 主体内而非外层 spacer，否则会飘到刘海上 */}
            {acnh && !selectionMode && (
                <svg viewBox="0 0 140 46" className="absolute right-2 bottom-[5px] h-9 w-auto pointer-events-none" style={{ zIndex: -1, opacity: 0.9 }} fill="#76b48f" aria-hidden>
                    <rect x="98" y="40" width="4" height="6" /><path d="M84 41 L116 41 L100 24Z" /><path d="M88 32 L112 32 L100 18Z" /><path d="M91 24 L109 24 L100 10Z" />
                    <rect x="72" y="40" width="4" height="6" /><path d="M62 41 L86 41 L74 27Z" /><path d="M65 33 L83 33 L74 21Z" />
                    <rect x="122" y="41" width="3" height="5" /><path d="M114 42 L134 42 L124 30Z" /><path d="M117 35 L131 35 L124 24Z" />
                </svg>
            )}
            {selectionMode ? (
                <div className="sully-chat-selection-bar flex items-center justify-between w-full">
                    <button onClick={onCancelSelection} className={`sully-chat-selection-cancel text-sm font-bold px-2 py-1 ${secondaryTextClass}`}>取消</button>
                    <span className={`sully-chat-selection-count text-sm font-bold ${primaryTextClass}`}>已选 {selectedCount} 项</span>
                    <div className="w-10" />
                </div>
            ) : useCenteredLayout ? (
                <div className="relative w-full min-h-[56px] flex items-end justify-center">
                    <button onClick={onClose} className={`sully-chat-back absolute left-0 bottom-2 p-2 ${iconButtonClass}`}>
                        <CaretLeft className="w-5 h-5" weight="bold" />
                    </button>

                    {floatingStatusNodes}

                    <div
                        onClick={handleIdentityClick}
                        className={`flex ${extraAction ? 'w-[calc(100%-11rem)]' : 'w-[calc(100%-7rem)]'} max-w-[420px] cursor-pointer items-end justify-center`}
                    >
                        {renderCenteredInfo()}
                    </div>

                    {!hideTrigger && <button data-guide="generate" data-icon={triggerIcon} onClick={onTriggerAI} className={`sully-chat-trigger absolute right-0 bottom-2 p-2 ${actionButtonClass}`} title={triggerIcon === 'stop' ? '停止生成' : '触发 AI'}>
                        {triggerIconNode}
                    </button>}
                    {extraAction && (
                        <button onClick={extraAction.onClick} className={`sully-chat-extra-action absolute right-10 bottom-2 p-2 ${iconButtonClass}`} title={extraAction.label} aria-label={extraAction.label}>
                            {extraAction.icon}
                        </button>
                    )}

                </div>
            ) : (
                <div className="sully-chat-header-row flex items-center gap-3 w-full">
                    <button onClick={onClose} aria-label="返回" className={`sully-chat-back p-2 -ml-2 ${iconButtonClass}`}>
                        <CaretLeft className="w-5 h-5" weight="bold" />
                    </button>

                    <div onClick={handleIdentityClick} className="sully-chat-identity flex-1 min-w-0 flex items-center gap-3 cursor-pointer">
                        {renderStandardInfo()}
                    </div>

                    {extraAction && (
                        <button onClick={extraAction.onClick} className={`sully-chat-extra-action p-2 ml-auto ${iconButtonClass}`} title={extraAction.label} aria-label={extraAction.label}>
                            {extraAction.icon}
                        </button>
                    )}
                    {!hideTrigger && <button data-guide="generate" data-icon={triggerIcon} onClick={onTriggerAI} className={`sully-chat-trigger p-2 ${extraAction ? '' : 'ml-auto'} ${actionButtonClass}`} title={triggerIcon === 'stop' ? '停止生成' : '触发 AI'}>
                        {triggerIconNode}
                    </button>}
                </div>
            )}

            {isBuffListExpanded && (
                <div ref={buffPanelRef} data-chat-dialog="buff-list" className="sully-chat-buff-panel absolute top-full left-4 right-4 mt-1 bg-white text-slate-800 rounded-xl shadow-lg border border-slate-200 p-3 z-40 sully-chat-dialog">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2 sully-chat-dialog-title">全部状态</div>
                    <div className="max-h-36 overflow-y-auto pr-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sully-chat-dialog-body">
                        <div className="flex flex-wrap gap-1.5">
                            {buffs.map((buff) => (
                                <button
                                    key={`panel-${buff.id}`}
                                    onClick={(e) => { e.stopPropagation(); toggleBuff(buff); }}
                                    onTouchStart={(e) => { e.stopPropagation(); handleLongPressStart(buff); }}
                                    onTouchEnd={handleLongPressEnd}
                                    onTouchCancel={handleLongPressEnd}
                                    onMouseDown={(e) => { if (e.button === 0) handleLongPressStart(buff); }}
                                    onMouseUp={handleLongPressEnd}
                                    onMouseLeave={handleLongPressEnd}
                                    className="text-xs px-2 py-1 rounded-lg font-bold border cursor-pointer transition-colors select-none sully-chat-dialog-item"
                                    style={buffChipStyle(buff)}
                                >
                                    {buff.emoji ? `${buff.emoji} ` : ''}
                                    {buff.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {openBuff && (
                <div ref={cardRef} data-chat-dialog="buff-detail" className="sully-chat-buff-detail absolute top-full left-4 right-4 mt-1 bg-white text-slate-800 rounded-xl shadow-lg border border-slate-200 p-3 z-50 sully-chat-dialog">
                    <div className="flex items-center justify-between mb-1 sully-chat-dialog-header">
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-bold sully-chat-dialog-title" style={{ color: openBuff.color || '#db2777' }}>
                                {openBuff.emoji ? `${openBuff.emoji} ` : ''}
                                {openBuff.label}
                            </span>
                            <div className="text-xs font-bold tracking-wide sully-chat-dialog-badge" style={{ color: openBuff.color || '#db2777' }}>
                                {intensityDots(openBuff.intensity)}{' '}
                                {normalizeIntensity(openBuff.intensity) === 1 ? '轻微' : normalizeIntensity(openBuff.intensity) === 2 ? '中等' : '强烈'}
                            </div>
                        </div>
                        <button onClick={() => setOpenBuff(null)} className="relative before:absolute before:-inset-[11px] before:content-[''] text-slate-500 hover:text-slate-700 text-lg leading-none px-1 sully-chat-dialog-close">
                            {'\u00d7'}
                        </button>
                    </div>
                    {openBuff.description ? (
                        <p className="text-sm text-slate-600 leading-relaxed sully-chat-dialog-desc">{openBuff.description}</p>
                    ) : (
                        <p className="text-xs text-slate-500 italic sully-chat-dialog-note">暂无详情</p>
                    )}
                </div>
            )}

            {confirmDeleteBuff && typeof document !== 'undefined' && createPortal(
                <div data-chat-dialog="delete-buff" className="fixed inset-0 bg-black/40 z-[100] sully-chat-dialog-backdrop" onClick={() => setConfirmDeleteBuff(null)}>
                    <div data-chat-dialog="delete-buff" className="absolute left-1/2 top-1/2 w-[min(88vw,360px)] -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-white/40 bg-white/95 text-slate-800 p-5 shadow-2xl shadow-slate-900/25 sully-chat-dialog" onClick={(e) => e.stopPropagation()}>
                        <div className="text-center mb-4 sully-chat-dialog-header">
                            <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-100 to-red-100 text-xl shadow-inner sully-chat-dialog-icon">
                                {confirmDeleteBuff.emoji || '🗑'}
                            </div>
                            <div className="font-bold text-slate-800 text-sm sully-chat-dialog-title">删除情绪状态</div>
                            <div className="text-xs text-slate-500 mt-1 leading-relaxed sully-chat-dialog-desc">
                                确定要删除“{confirmDeleteBuff.label}”吗？
                                <br />
                                对应的提示也会一起移除。
                            </div>
                        </div>
                        <div className="flex gap-2.5 sully-chat-dialog-footer">
                            <button
                                onClick={() => setConfirmDeleteBuff(null)}
                                className="flex-1 py-2.5 text-sm font-semibold text-slate-600 bg-slate-100 rounded-2xl hover:bg-slate-200 transition-colors sully-chat-dialog-secondary"
                            >
                                取消
                            </button>
                            <button
                                onClick={handleConfirmDelete}
                                className="flex-1 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-rose-500 to-red-500 rounded-2xl hover:from-rose-600 hover:to-red-600 shadow-lg shadow-red-200/80 transition-all sully-chat-dialog-danger"
                            >
                                删除
                            </button>
                        </div>
                    </div>
                </div>,
                document.body,
            )}
        </div>
        </div>
    );
};

export default ChatHeaderShell;
