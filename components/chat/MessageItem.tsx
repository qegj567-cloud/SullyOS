import ContractCardMessage from './ContractCardMessage';
import { twemojiUrl } from '../../utils/twemoji';
import { MessageReplyQuote } from './MessageReplyQuote';
import { renderContent } from './renderChatText';
import { ChatLocationPin } from './ChatLocationPin';
import { SullyHelpCard } from './SullyHelpCard';
import { BUILTIN_SULLY_ID } from '../../utils/sullyIdentity';
import { avatarDecorationImageStyle, isAnniversaryFrame } from '../../utils/anniversaryGifts';



import React, { useEffect, useMemo, useRef, useState } from 'react';
import ChatSendProgress from './ChatSendProgress';
import OutputLimitNote from './OutputLimitNote';
import CustomAppChatOpenButton from '../customApps/CustomAppChatOpenButton';
import AppShortcutCard from './AppShortcutCard';
import { customAppShortcutCardView } from '../../utils/customApps/shortcuts';
import { isCustomAppMessage } from '../../utils/customApps/chatMessage';
import { outputLimitTruncatedHint } from '../../utils/outputLimit';
import ChatAvatarTimestamp, { AVATAR_TIMESTAMP_HEIGHT, ChatDayDivider } from './ChatAvatarTimestamp';
import GroupTopicDate from './GroupTopicDate';
import type { ChatSendPhase } from '../../utils/chatSendProgress';
import { createPortal } from 'react-dom';
import PetChatCard from '../desktopPet/PetChatCard';
import { parseYearReviewCard } from '../../utils/yearReview/chatCard';
import YearReviewChatCardView from './YearReviewChatCard';
import StickerDeliveryCard from '../desktopPet/StickerDeliveryCard';
import { stickerCard } from '../../utils/desktopPet/stickerCard';
const AivenFishSaleReceipt = React.lazy(() => import('../../apps/vrWorld/AivenFishSaleReceipt').then(module => ({ default: module.AivenFishSaleReceipt })));
import { Message, ChatTheme, type OSTheme } from '../../types';
import { phoneFieldToText } from '../../utils/phoneEvidence';
import { libraryReadingProgress } from '../../utils/vrWorld/libraryCard';
import type { VRCardMeta } from '../../types';
import { tryParseLifeSimResetCard } from '../../utils/lifeSimChatCard';
import { cleanVoiceMarkupForDisplay } from '../../utils/minimaxTts';
import { stripFishCuesForDisplay } from '../../utils/voiceCues';
import { formatStatCount } from '../../utils/videoParser';
import { buildXhsNoteLink } from '../../utils/xhsNoteLink';
import { getXhsCardDisplay } from '../../utils/xhsCardDisplay';
import { trackEvent } from '../../utils/analytics';
import { resolveBubbleCornerRadii, shouldHideBubbleTail } from '../../utils/bubbleAppearance';
import { formatChatTimeDivider, formatChatTimestamp } from '../../utils/chatMessageGrouping';
import { isReducedBlurActive } from '../../utils/blurPolicy';
import { isImageValue } from '../../utils/blobRef';
import { ChatTokenImg, useChatMediaUrl } from './chatMedia';
import { buildReplySnapshotContent } from '../../utils/applyAssistantPostProcessing';
import { cleanBubbleText, hasVisibleBubbleText, hasVisibleCharacter } from '../../utils/sanitize';
import TokenImg from '../os/TokenImg';
import EmojiImage from './EmojiImage';
import ChatImage from './ChatImage';
import { tapArea } from './tapArea';
import { useImageViewer } from '../os/ImageViewer';
import { SARSpeechSwitch } from '../sar/SARSpeechSwitch';
import McdCard from './McdCard';
import HtmlCard from './HtmlCard';
import { customAppCardImageUrls } from '../../utils/htmlCardDocument';
import LuckinCard from './LuckinCard';
import LuckinCheckoutCard from './LuckinCheckoutCard';
import QixiEventCardView from './QixiEventCard';
import ChristmasEventCardView from './ChristmasEventCard';

import {SERIF, resolveThinkingChainStyle, type ThinkingChainStyleId, type ThinkingChainStyleSpec} from '../../utils/psycheAppearance';
export {THINKING_CHAIN_PRESETS,resolveThinkingChainStyle} from '../../utils/psycheAppearance';
export type {ThinkingChainStyleId,ThinkingChainStyleSpec} from '../../utils/psycheAppearance';
import {ChatCardSurface} from './ChatCardSurface';
import {FriendFeedNote} from './FriendFeedNote';
import { ChatTranslationText } from './ChatSubtitleLayer';
import type { ChatTranslationStyle } from '../../utils/chatTranslationStyle';
import FriendFeedShareCard from './FriendFeedShareCard';
import SparkProfileCard from './SparkProfileCard';
import { DB } from '../../utils/db';
import ThinkingActionsMenu from './ThinkingActionsMenu';
import VoiceTranslationStatus from './VoiceTranslationStatus';
import { useGeneration } from '../../hooks/useGeneration';
import { readThinkingTranslation, thinkingTranslationPairs, type ThinkingTranslation } from '../../utils/thinkingTranslation';
// 心象卡片的「破格」装饰：溢出卡片边框的风格化元素。
// 必须渲染在卡片（overflow-hidden）的兄弟层、且父容器 relative + 不裁剪，才能真的探出边框。
// 被 ThinkingChainBlock 与设置弹窗的 StylePreview 共用；compact 用于迷你预览缩小尺寸。
export const PsycheDecor: React.FC<{ spec: ThinkingChainStyleSpec; compact?: boolean }> = ({ spec, compact }) => {
    switch (spec.decoKind) {
        case 'inkSeal': // 右下角压出边框的朱文印
            return (
                <span
                    aria-hidden
                    className="absolute z-10 pointer-events-none flex items-center justify-center font-bold"
                    style={{
                        bottom: compact ? -4 : -7,
                        right: compact ? -2 : -4,
                        width: compact ? 15 : 23,
                        height: compact ? 15 : 23,
                        background: '#b3382c',
                        color: '#f7ede0',
                        fontSize: compact ? 8 : 12,
                        fontFamily: SERIF,
                        borderRadius: 3,
                        transform: 'rotate(9deg)',
                        boxShadow: '0 1px 3px rgba(80, 20, 10, 0.4)',
                        opacity: 0.92,
                    }}
                >心</span>
            );
        case 'neonGlitch': // 探出四角的霓虹括角（青 × 品红错位残影）
            return (
                <>
                    <span aria-hidden className={`absolute z-10 pointer-events-none border-t-2 border-l-2 ${compact ? '-top-0.5 -left-0.5 w-2 h-2' : '-top-1 -left-1 w-3 h-3'}`} style={{ borderColor: spec.accent, filter: `drop-shadow(0 0 3px ${spec.accent})` }} />
                    <span aria-hidden className={`absolute z-10 pointer-events-none border-b-2 border-r-2 ${compact ? '-bottom-0.5 -right-0.5 w-2 h-2' : '-bottom-1 -right-1 w-3 h-3'}`} style={{ borderColor: '#f0abfc', filter: 'drop-shadow(0 0 3px #f0abfc)' }} />
                </>
            );
        case 'termHud': // 顶出上边框的窗口红绿灯
            return (
                <span aria-hidden className="absolute z-10 pointer-events-none flex gap-1" style={{ top: compact ? -2 : -3, right: compact ? 8 : 12 }}>
                    {['#ff5f56', '#ffbd2e', '#27c93f'].map(c => (
                        <span key={c} className="rounded-full" style={{ width: compact ? 4 : 6, height: compact ? 4 : 6, background: c, boxShadow: `0 0 4px ${c}88` }} />
                    ))}
                </span>
            );
        case 'starScatter': // 缀在边框内外的星子
            return (
                <>
                    <span aria-hidden className="absolute z-10 pointer-events-none animate-pulse" style={{ top: compact ? -5 : -8, right: compact ? 10 : 16, color: spec.accent, fontSize: compact ? 8 : 12, textShadow: spec.glow ? `0 0 6px ${spec.glow}` : undefined }}>✦</span>
                    <span aria-hidden className="absolute z-10 pointer-events-none" style={{ top: compact ? 6 : 10, right: compact ? -4 : -6, color: spec.accent, fontSize: compact ? 6 : 8, opacity: 0.75 }}>✧</span>
                    <span aria-hidden className="absolute z-10 pointer-events-none animate-pulse" style={{ bottom: compact ? -3 : -5, left: compact ? 12 : 20, color: spec.accent, fontSize: compact ? 5 : 7, opacity: 0.6, animationDelay: '0.8s' }}>✦</span>
                </>
            );
        case 'tamaShell': // 底边探出的机壳三按钮（电子宠物机的 A/B/C 键）
            return (
                <span aria-hidden className="absolute z-10 pointer-events-none flex" style={{ bottom: compact ? -5 : -8, left: '50%', transform: 'translateX(-50%)', gap: compact ? 5 : 8 }}>
                    {[0, 1, 2].map(i => (
                        <span
                            key={i}
                            className="rounded-full"
                            style={{
                                width: compact ? 5 : 8,
                                height: compact ? 5 : 8,
                                background: 'radial-gradient(circle at 35% 30%, #fbc9dd, #ee8fb6)',
                                boxShadow: '0 1px 2px rgba(150, 80, 110, 0.45), inset 0 0.5px 1px rgba(255,255,255,0.7)',
                            }}
                        />
                    ))}
                </span>
            );
        case 'pixelArrow': // JRPG「还有下文」的闪烁小三角，压在右下边框上
            return (
                <span
                    aria-hidden
                    className="absolute z-10 pointer-events-none animate-pulse"
                    style={{
                        bottom: compact ? -4 : -7,
                        right: compact ? 8 : 14,
                        color: spec.accent,
                        fontSize: compact ? 8 : 12,
                        textShadow: '1px 1px 0 rgba(0,0,0,0.5)',
                    }}
                >▼</span>
            );
        case 'insHeart': // 右上角一颗小红心，feed 点赞感
            return (
                <span
                    aria-hidden
                    className="absolute z-10 pointer-events-none"
                    style={{
                        top: compact ? -5 : -7,
                        right: compact ? 8 : 14,
                        color: spec.accent,
                        fontSize: compact ? 9 : 13,
                        transform: 'rotate(10deg)',
                        filter: 'drop-shadow(0 1px 2px rgba(225, 48, 108, 0.35))',
                    }}
                >♥</span>
            );
        default:
            return null;
    }
};

// 思考链卡片：可视化 metadata.thinkingChain。
// 内容来源：useChatAI 抽取的 LLM reasoning_content + <think>/<thinking>/<thought>。
// 多风格通过 resolveThinkingChainStyle() 统一渲染；齿轮触发 onOpenSettings 进入设置弹窗。
export const ThinkingChainBlock: React.FC<{
    chain: string;
    initiallyExpanded?: boolean;
    styleId?: ThinkingChainStyleId;
    customColors?: { bg?: string; accent?: string; text?: string };
    onOpenSettings?: () => void;
    translation?: ThinkingTranslation;
    onTranslate?: (signal: AbortSignal) => Promise<ThinkingTranslation>;
    /** 翻译按消息记状态，离开聊天再回来还看得到。 */
    messageId?: number;
}> = ({ chain, styleId, customColors, onOpenSettings, initiallyExpanded=false, translation, onTranslate, messageId }) => {
    const [expanded, setExpanded] = useState(initiallyExpanded);
    const [actionsOpen, setActionsOpen] = useState(false);
    const [result, setResult] = useState<ThinkingTranslation>();
    const [translationView, setTranslationView] = useState<'translation' | 'original' | 'parallel'>('translation');
    const translationRun = useGeneration('chat:psyche-translation:' + (messageId ?? 'preview'), {
        // 发起翻译的可能是已经卸载的那份页面，译文一律回库里取
        onSettled: outcome => {
            if (outcome !== 'done' || messageId === undefined) return;
            void DB.getMessageById(messageId).then(saved => {
                const next = saved?.metadata?.thinkingChainTranslation as ThinkingTranslation | undefined;
                if (alive.current && readThinkingTranslation(latestChain.current, next)) { setResult(next); setTranslationView('translation'); }
            }).catch(error => console.warn('[Psyche] 译文已保存，重新读取失败', error));
        },
    });
    const translating = translationRun.running;
    const alive = useRef(true);
    const [copyState, setCopyState] = useState<'idle' | 'ready' | 'ok' | 'error'>('idle');
    const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pointerIdRef = useRef<number | null>(null);
    const pointerStartRef = useRef({ x: 0, y: 0 });
    const longPressReadyRef = useRef(false);
    const suppressNextClickRef = useRef(false);
    const trimmed = (chain || '').trim();
    const latestChain = useRef(trimmed);
    latestChain.current = trimmed;
    const translatedText = readThinkingTranslation(trimmed, result) || readThinkingTranslation(trimmed, translation);
    const showingTranslation = !!translatedText && translationView !== 'original';
    const pairs = useMemo(() => thinkingTranslationPairs(trimmed, readThinkingTranslation(trimmed, result) ? result : translation), [trimmed, result, translation]);
    const showingParallel = showingTranslation && translationView === 'parallel';
    const displayedText = showingParallel ? pairs.map(row => row.source + '\n' + row.text).join('\n\n') : (showingTranslation ? translatedText : trimmed) || trimmed;
    const spec = resolveThinkingChainStyle(styleId, customColors);
    const firstLine = displayedText.replace(/\s+/g, ' ').slice(0, 38);
    const hasMore = displayedText.length > 38;

    const clearCopyTimer = () => {
        if (copyTimerRef.current) {
            clearTimeout(copyTimerRef.current);
            copyTimerRef.current = null;
        }
    };

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            clearCopyTimer();
            if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        };
    }, []);
    useEffect(() => { if (!actionsOpen) suppressNextClickRef.current = false; }, [actionsOpen]);

    if (!trimmed) return null;

    const copyThinkingChain = async () => {
        let success = false;
        try {
            if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
            await navigator.clipboard.writeText(displayedText);
            success = true;
        } catch {
            // iOS PWA / 非安全上下文可能拒绝 Clipboard API，保留 textarea 兜底。
            let textarea: HTMLTextAreaElement | null = null;
            try {
                textarea = document.createElement('textarea');
                textarea.value = displayedText;
                textarea.setAttribute('readonly', '');
                textarea.style.position = 'fixed';
                textarea.style.opacity = '0';
                textarea.style.pointerEvents = 'none';
                document.body.appendChild(textarea);
                textarea.select();
                textarea.setSelectionRange(0, textarea.value.length);
                success = document.execCommand('copy');
            } catch {
                success = false;
            } finally {
                textarea?.remove();
            }
        }

        setCopyState(success ? 'ok' : 'error');
        if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = setTimeout(() => setCopyState('idle'), 1600);
        trackEvent('长按复制心象全文');
    };

    const resetLongPress = () => {
        clearCopyTimer();
        longPressReadyRef.current = false;
        if (copyState === 'ready') setCopyState('idle');
    };

    const finishLongPress = () => {
        if (!longPressReadyRef.current) return false;
        clearCopyTimer();
        longPressReadyRef.current = false;
        suppressNextClickRef.current = true;
        setCopyState('idle');
        setActionsOpen(true);
        return true;
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        e.stopPropagation();
        if (e.button !== 0) return;
        pointerIdRef.current = e.pointerId;
        pointerStartRef.current = { x: e.clientX, y: e.clientY };
        longPressReadyRef.current = false;
        suppressNextClickRef.current = false;
        clearCopyTimer();
        copyTimerRef.current = setTimeout(() => {
            copyTimerRef.current = null;
            longPressReadyRef.current = true;
            setCopyState('ready');
            try { navigator.vibrate?.(20); } catch { /* vibration is optional */ }
        }, 450);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        e.stopPropagation();
        if (pointerIdRef.current !== e.pointerId) return;
        const dx = e.clientX - pointerStartRef.current.x;
        const dy = e.clientY - pointerStartRef.current.y;
        if (Math.abs(dx) > 10 || Math.abs(dy) > 10) resetLongPress();
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        e.stopPropagation();
        if (pointerIdRef.current !== e.pointerId) return;
        pointerIdRef.current = null;
        if (!finishLongPress()) resetLongPress();
    };

    const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
        e.stopPropagation();
        if (pointerIdRef.current !== e.pointerId) return;
        pointerIdRef.current = null;
        clearCopyTimer();
        // iOS 长按可能先派发 pointercancel，随后仍会派发 touchend。
        if (e.pointerType !== 'touch' || !longPressReadyRef.current) resetLongPress();
    };

    const translate = async () => {
        setActionsOpen(false); setExpanded(true);
        if (translatedText) { setTranslationView(translationView === 'original' ? 'translation' : 'original'); return; }
        if (onTranslate) await translationRun.run('翻译中', gen => onTranslate(gen.signal));
    };

    const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
        e.stopPropagation();
        if (suppressNextClickRef.current) {
            suppressNextClickRef.current = false;
            e.preventDefault();
            return;
        }
        setExpanded(v => !v);
    };

    const copyStatusLabel = copyState === 'ok'
        ? '已复制'
        : copyState === 'ready'
            ? '松开查看操作'
            : copyState === 'error'
                ? '请用系统复制'
                : expanded ? spec.silenceLabel : spec.listenLabel;

    return (
        <div
            className="sully-psyche relative mb-2 w-full max-w-full select-text cursor-pointer group"
            role="button"
            tabIndex={0}
            aria-label="心象：点击展开，长按选择复制或翻译"
            title="长按选择复制或翻译"
            onClick={handleClick}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onTouchEnd={(e) => {
                e.stopPropagation();
                finishLongPress();
            }}
            onContextMenu={(e) => {
                e.stopPropagation();
                e.preventDefault();
                resetLongPress();
                suppressNextClickRef.current = false;
                setActionsOpen(true);
            }}
            onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); setActionsOpen(true); return; }
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                setExpanded(v => !v);
            }}
            style={{
                touchAction: 'pan-y',
                userSelect: 'text',
                WebkitUserSelect: 'text',
                WebkitTouchCallout: 'none',
            }}
        >
            <div
                className="sully-psyche-card relative overflow-hidden px-4 py-2.5 transition-all duration-300"
                style={{
                    background: spec.bg,
                    border: `${spec.borderWidth || '1px'} solid ${spec.border}`,
                    borderRadius: spec.radius,
                    boxShadow: spec.cardShadow
                        ? spec.cardShadow
                        : spec.glow
                            ? `0 2px 8px rgba(20, 10, 30, 0.18), inset 0 0 24px ${spec.glow.replace(/[\d.]+\)$/, '0.06)')}`
                            : '0 1px 3px rgba(15, 23, 42, 0.08)',
                }}
            >
                {/* 四角装饰括号 */}
                {spec.showCorners && (
                    <>
                        <span aria-hidden className="absolute top-1 left-1 w-2 h-2 border-t border-l pointer-events-none" style={{ borderColor: spec.accent }} />
                        <span aria-hidden className="absolute top-1 right-1 w-2 h-2 border-t border-r pointer-events-none" style={{ borderColor: spec.accent }} />
                        <span aria-hidden className="absolute bottom-1 left-1 w-2 h-2 border-b border-l pointer-events-none" style={{ borderColor: spec.accent }} />
                        <span aria-hidden className="absolute bottom-1 right-1 w-2 h-2 border-b border-r pointer-events-none" style={{ borderColor: spec.accent }} />
                    </>
                )}
                {/* 右上角微光 */}
                {spec.glow && (
                    <div
                        aria-hidden
                        className="absolute -top-8 -right-8 w-20 h-20 rounded-full opacity-40 pointer-events-none"
                        style={{ background: `radial-gradient(circle, ${spec.glow} 0%, transparent 70%)` }}
                    />
                )}
                {/* 内部整面覆盖层：CRT 扫描线 / 液晶点阵 */}
                {spec.overlay === 'scanlines' && (
                    <div
                        aria-hidden
                        className="absolute inset-0 pointer-events-none opacity-[0.13]"
                        style={{ background: 'repeating-linear-gradient(to bottom, transparent 0px, transparent 2px, rgba(94, 234, 212, 0.6) 3px, transparent 4px)' }}
                    />
                )}
                {spec.overlay === 'dotMatrix' && (
                    <div
                        aria-hidden
                        className="absolute inset-0 pointer-events-none opacity-[0.18]"
                        style={{ background: 'radial-gradient(rgba(60, 80, 40, 0.55) 0.5px, transparent 0.6px)', backgroundSize: '3px 3px' }}
                    />
                )}

                {/* 标题行 */}
                <div className="relative flex items-center gap-2">
                    <span
                        className="sully-psyche-title text-[13px] font-semibold tracking-[0.4em]"
                        style={{
                            color: spec.accent,
                            fontFamily: spec.fontFamily,
                            textShadow: spec.glow ? `0 0 8px ${spec.glow}` : undefined,
                        }}
                    >
                        {spec.titleZh}
                    </span>
                    <span className="sully-psyche-subtitle text-[8.5px] tracking-[0.32em] opacity-70" style={{ color: spec.text }}>
                        {spec.titleEn}
                    </span>
                    {spec.showCorners && (
                        <span aria-hidden className="text-[7px] mx-0.5" style={{ color: spec.border }}>◆</span>
                    )}
                    <span
                        className="sully-psyche-status ml-auto text-[10px] tracking-[0.18em] transition-opacity opacity-65 group-hover:opacity-100"
                        style={{ color: spec.subtext }}
                    >
                        {copyStatusLabel}
                    </span>
                    <button type="button" className="sully-psyche-actions-button" aria-label="心象操作" style={{ color: spec.subtext, background: 'none', border: 0, minWidth: 28, minHeight: 28, padding: 0 }}
                        onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setActionsOpen(true); }}>···{tapArea('-ml-[26px] -mr-3.5 w-10 min-w-10')}</button>
                </div>

                {/* 装饰横线 */}
                {spec.showDivider && (
                    <div className="relative mt-1.5 mb-0.5 flex items-center gap-1.5" aria-hidden>
                        <span className="h-px flex-1" style={{ background: `linear-gradient(to right, transparent, ${spec.border}, transparent)` }} />
                        <span className="text-[6px]" style={{ color: spec.accent }}>◇</span>
                        <span className="h-px flex-1" style={{ background: `linear-gradient(to right, transparent, ${spec.border}, transparent)` }} />
                    </div>
                )}

                {!expanded && (
                    <div
                        className={`sully-psyche-preview relative mt-1.5 text-[12px] leading-snug truncate ${spec.italic ? 'italic' : ''}`}
                        style={{ color: spec.text, fontFamily: spec.fontFamily }}
                    >
                        <span style={{ color: spec.accent, marginRight: 2 }}>{spec.quoteLeft}</span>
                        {firstLine}{hasMore ? '…' : ''}
                        <span style={{ color: spec.accent, marginLeft: 2 }}>{spec.quoteRight}</span>
                        {spec.decoKind === 'termHud' && <span className="animate-pulse" style={{ color: spec.accent, marginLeft: 3 }}>▊</span>}
                    </div>
                )}
                {expanded && (
                    <div className="relative mt-1.5">
                        <div
                            className={`sully-psyche-body no-scrollbar relative pl-3 pr-1 py-2 text-[12.5px] leading-[1.85] whitespace-pre-wrap break-words max-h-72 overflow-auto ${spec.italic ? 'italic' : ''}`}
                            style={{
                                color: spec.text,
                                fontFamily: spec.fontFamily,
                                borderLeft: `1px solid ${spec.border}`,
                                // Fade the text itself so CSS outfits can freely change the card background.
                                maskImage: spec.fadeColor ? 'linear-gradient(to bottom, transparent, black 12px, black calc(100% - 12px), transparent)' : undefined,
                                WebkitMaskImage: spec.fadeColor ? 'linear-gradient(to bottom, transparent, black 12px, black calc(100% - 12px), transparent)' : undefined,
                                textShadow: spec.glow ? '0 0 6px rgba(0, 0, 0, 0.4)' : undefined,
                            }}
                            onClick={(e) => e.stopPropagation()}
                        >
                            {showingParallel ? <div className="sully-psyche-parallel">{pairs.map((row, index) => <div key={index} className="sully-psyche-parallel-pair">
                                <p className="sully-psyche-parallel-original">{row.source}</p><p className="sully-psyche-parallel-translation" lang="zh-CN">{row.text}</p>
                            </div>)}</div> : displayedText}
                        </div>
                        {(onTranslate || translatedText) && <div className="sully-psyche-translation-tools" style={{ color: spec.subtext }} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
                            {translating ? <><span role="status">翻译中…</span>{translationRun.canStop && <button type="button" style={{ minHeight: 40, minWidth: 40 }} onClick={translationRun.stop}><span>停止</span></button>}</> : translatedText ? <div className="sully-psyche-view-switch" role="group" aria-label="心象显示方式">
                                {([['translation', '译文'], ['original', '原文'], ['parallel', '中英对照']] as const).map(([mode, label]) => <button key={mode} type="button" aria-pressed={translationView === mode} onClick={() => setTranslationView(mode)}>{label}</button>)}
                            </div> : <span>长按可复制或翻译</span>}
                            {translationRun.failure && <span role="alert" className="sully-psyche-translation-error" style={{ color: spec.text }}>{translationRun.failure.title}{translationRun.failure.action ? '。' + translationRun.failure.action : ''}{' '}<button type="button" style={{ minHeight: 40, minWidth: 40 }} onClick={() => { void translate(); }}><span>重试</span></button></span>}
                        </div>}
                    </div>
                )}
            </div>
            {/* 破格装饰渲染在卡片外层（卡片自身 overflow-hidden 裁不掉它） */}
            <PsycheDecor spec={spec} />
            {actionsOpen && <ThinkingActionsMenu translated={showingTranslation} parallel={showingParallel} hasTranslation={!!translatedText} busy={translating}
                onClose={() => setActionsOpen(false)} onCopy={() => { setActionsOpen(false); void copyThinkingChain(); }}
                onTranslate={onTranslate || translatedText ? () => { void translate(); } : undefined}
                onSettings={onOpenSettings ? () => { setActionsOpen(false); onOpenSettings(); } : undefined} />}
        </div>
    );
};

// --- Forward Card with expand/collapse ---
const renderChatOverlayPortal = (node: React.ReactNode, anchorEl: HTMLElement | null) => {
    if (typeof document === 'undefined') return node;
    const mountTarget = anchorEl?.closest('.home-phone-screen') || document.body;
    return createPortal(node, mountTarget);
};

const ForwardCard: React.FC<{
    forwardData: any;
    commonLayout: (content: React.ReactNode) => JSX.Element;
    interactionProps: any;
    selectionMode: boolean;
}> = ({ forwardData, commonLayout, selectionMode }) => {
    const [expanded, setExpanded] = useState(false);
    const cardRef = useRef<HTMLDivElement | null>(null);

    const handleCardClick = (e: React.MouseEvent) => {
        if (selectionMode) return;
        e.stopPropagation();
        setExpanded(true);
    };

    const formatTime = formatChatTimestamp;
    // 群聊转发：标题写群名，每条消息带自己的发言人（senderName）；旧私聊转发没有这两项，照原样显示。
    const title = forwardData.fromGroupName
        ? `群聊「${forwardData.fromGroupName}」的聊天记录`
        : `${forwardData.fromUserName} 和 ${forwardData.fromCharName} 的聊天记录`;

    return (
        <>
            {commonLayout(
                <div ref={cardRef} className="sully-chat-card-face w-64 bg-white rounded-2xl overflow-hidden shadow-sm border border-slate-100 active:scale-[0.98] transition-transform cursor-pointer" onClick={handleCardClick}>
                    <div className="px-4 pt-3 pb-2 border-b border-slate-50 sully-chat-card-header">
                        <div className="flex items-center gap-2 text-xs font-bold text-slate-700 sully-chat-card-title">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 text-primary sully-chat-card-icon"><path strokeLinecap="round" strokeLinejoin="round" d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 0 1 .865-.501 48.172 48.172 0 0 0 3.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z" /></svg>
                            {title}
                        </div>
                    </div>
                    <div className="px-4 py-2 space-y-1 sully-chat-card-body">
                        {(forwardData.preview || []).slice(0, 4).map((line: string, i: number) => (
                            <div key={i} className="text-[11px] text-slate-500 truncate leading-relaxed sully-chat-card-item">{line}</div>
                        ))}
                    </div>
                    <div className="px-4 py-2 border-t border-slate-50 text-[10px] text-slate-400 flex items-center justify-between sully-chat-card-footer">
                        <span className="sully-chat-card-note">共 {forwardData.count || 0} 条聊天记录</span>
                        <span className="text-primary font-medium sully-chat-card-action">点击查看</span>
                    </div>
                </div>
            )}

            {/* Expanded Full-screen Overlay */}
            {expanded && renderChatOverlayPortal(
                <div data-chat-dialog="forward-records" className="sully-side-inset fixed inset-0 z-[100] bg-slate-50 text-slate-800 flex flex-col animate-fade-in sully-chat-dialog" style={{ paddingBottom: 'var(--safe-bottom)' }} onClick={(e) => e.stopPropagation()}>
                    {/* Header */}
                    <div className="sully-side-bleed pt-[calc(var(--safe-top)+0.75rem)] pb-3 px-4 bg-white border-b border-slate-100 shrink-0 flex items-center gap-3 sully-chat-dialog-header">
                        <button onClick={() => setExpanded(false)} className="relative before:absolute before:-inset-0.5 before:content-[''] p-2 -ml-2 rounded-full hover:bg-slate-100 text-slate-600 sully-chat-dialog-close">
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                        </button>
                        <div className="flex-1 min-w-0">
                            <div className="text-sm font-bold text-slate-700 truncate sully-chat-dialog-title">{title}</div>
                            <div className="text-[11px] text-slate-500 sully-chat-dialog-note">共 {forwardData.count || 0} 条消息</div>
                        </div>
                    </div>

                    {/* Messages List */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-3 sully-chat-dialog-body">
                        {(forwardData.messages || []).map((msg: any, i: number) => {
                            const isUser = msg.role === 'user';
                            const senderName = msg.senderName || (isUser ? forwardData.fromUserName : forwardData.fromCharName);
                            return (
                                <div key={i} data-role={isUser ? 'user' : 'assistant'} className={`flex ${isUser ? 'justify-end' : 'justify-start'} sully-chat-forward-message`}>
                                    <div className={`max-w-[80%] ${isUser ? 'items-end' : 'items-start'} flex flex-col`}>
                                        <div className="text-[10px] text-slate-400 mb-1 px-1 sully-chat-forward-sender">{senderName} {msg.timestamp ? formatTime(msg.timestamp) : ''}</div>
                                        <div className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-normal [overflow-wrap:anywhere] ${isUser ? 'bg-primary-fill text-on-primary rounded-br-sm' : 'bg-white text-slate-700 rounded-bl-sm shadow-sm border border-slate-100'} sully-chat-forward-bubble`}>
                                            {msg.type === 'image' ? (msg.content ? <ChatImage value={msg.content} inMessage={false} selectionMode={false} className="max-w-[200px] rounded-xl" /> : <span className="italic opacity-60">[图片已丢失]</span>) :
                                             msg.type === 'emoji' ? (msg.content ? <EmojiImage value={msg.content} className="max-w-[100px]" /> : <span className="italic opacity-60">[表情已丢失]</span>) :
                                             msg.content}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>,
                cardRef.current
            )}
        </>
    );
};

// ============================================================
// 转账卡片：点开看精美详情，可接收 / 退回；回执则渲染成小卡
// ============================================================

type TransferStatus = 'pending' | 'accepted' | 'returned';

const SullyPayMark: React.FC<{ className?: string }> = ({ className }) => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className={className}>
        <path d="M12 7.5a2.25 2.25 0 1 0 0 4.5 2.25 2.25 0 0 0 0-4.5Z" />
        <path fillRule="evenodd" d="M1.5 4.875C1.5 3.839 2.34 3 3.375 3h17.25c1.035 0 1.875.84 1.875 1.875v9.75c0 1.036-.84 1.875-1.875 1.875H3.375A1.875 1.875 0 0 1 1.5 14.625v-9.75ZM8.25 9.75a3.75 3.75 0 1 1 7.5 0 3.75 3.75 0 0 1-7.5 0ZM18.75 9a.75.75 0 0 0-.75.75v.008c0 .414.336.75.75.75h.008a.75.75 0 0 0 .75-.75V9.75a.75.75 0 0 0-.75-.75h-.008ZM4.5 9.75A.75.75 0 0 1 5.25 9h.008a.75.75 0 0 1 .75.75v.008a.75.75 0 0 1-.75.75H5.25a.75.75 0 0 1-.75-.75V9.75Z" clipRule="evenodd" />
        <path d="M2.25 18a.75.75 0 0 0 0 1.5c5.4 0 10.63.722 15.6 2.075 1.19.324 2.4-.558 2.4-1.82V18.75a.75.75 0 0 0-.75-.75H2.25Z" />
    </svg>
);

// ─── 生活记录代记卡（角色 [[LIFE:...]] 落库后插入；用户可确认 / 否决）───
const LIFE_CARD_STYLE: Record<string, { icon: string; ring: string; bg: string; label: string }> = {
    diet: { icon: '🥗', ring: '#86efac', bg: 'linear-gradient(135deg,#f0fdf4 0%,#dcfce7 100%)', label: '饮食' },
    water: { icon: '💧', ring: '#7dd3fc', bg: 'linear-gradient(135deg,#f0f9ff 0%,#e0f2fe 100%)', label: '饮水' },
    sleep: { icon: '💤', ring: '#a5b4fc', bg: 'linear-gradient(135deg,#eef2ff 0%,#e0e7ff 100%)', label: '睡眠' },
    period: { icon: '🌙', ring: '#fda4af', bg: 'linear-gradient(135deg,#fff1f2 0%,#ffe4e6 100%)', label: '生理期' },
    med: { icon: '💊', ring: '#5eead4', bg: 'linear-gradient(135deg,#f0fdfa 0%,#ccfbf1 100%)', label: '药盒' },
    expense: { icon: '🧾', ring: '#fcd34d', bg: 'linear-gradient(135deg,#fffbeb 0%,#fef3c7 100%)', label: '记账' },
    exercise: { icon: '🏃', ring: '#6ee7b7', bg: 'linear-gradient(135deg,#ecfdf5 0%,#d1fae5 100%)', label: '锻炼' },
    custom: { icon: '✦', ring: '#d8b4fe', bg: 'linear-gradient(135deg,#faf5ff 0%,#f3e8ff 100%)', label: '日常' },
};

const LifeRecordCard: React.FC<{
    m: Message;
    charName: string;
    commonLayout: (content: React.ReactNode) => JSX.Element;
    selectionMode: boolean;
    onResolveLifeRecord?: (m: Message, action: 'confirmed' | 'rejected') => void;
}> = ({ m, charName, commonLayout, selectionMode, onResolveLifeRecord }) => {
    const meta = m.metadata || {};
    const style = LIFE_CARD_STYLE[meta.module as string] || LIFE_CARD_STYLE.exercise;
    const summary: string = meta.summary || '生活记录';
    const isDuplicate: boolean = !!meta.duplicate;
    const reviewStatus: 'active' | 'confirmed' | 'rejected' = meta.reviewStatus || 'active';
    const canResolve = !isDuplicate && reviewStatus === 'active' && !!onResolveLifeRecord && !selectionMode;
    const dateLabel = (() => {
        const d = (meta.dateStr || '').split('-');
        return d.length === 3 ? `${parseInt(d[1], 10)}月${parseInt(d[2], 10)}日` : '';
    })();

    return commonLayout(
        <div className="sully-chat-card-face w-64 rounded-2xl overflow-hidden shadow-sm border border-white/70" style={{ background: style.bg }}>
            <div className="px-3.5 pt-3 pb-2.5 sully-chat-card-body">
                <div className="flex items-center gap-2.5 sully-chat-card-header">
                    <div className="shrink-0 w-9 h-9 rounded-full bg-white/80 flex items-center justify-center text-lg shadow-sm sully-chat-card-icon"
                        style={{ boxShadow: `0 0 0 2px ${style.ring}55` }}>
                        {style.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                        <div className={`text-xs font-bold text-slate-700 truncate ${reviewStatus === 'rejected' ? 'line-through opacity-50' : ''} sully-chat-card-title`}>
                            {summary}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 sully-chat-card-subtitle">
                            {style.label}{dateLabel ? ` · ${dateLabel}` : ''} · {meta.recordedByName || charName} 代记
                        </div>
                    </div>
                </div>

                {isDuplicate ? (
                    <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500 bg-white/60 rounded-xl px-2.5 py-1.5 sully-chat-card-note">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth={2.5} stroke="currentColor" className="w-3 h-3 text-emerald-500 shrink-0"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                        <span>此前已由「{meta.duplicateBy || '其他角色'}」记录，无需重复</span>
                    </div>
                ) : reviewStatus === 'confirmed' ? (
                    <div className="mt-2 flex items-center gap-1.5 text-[10px] text-emerald-600 font-semibold px-1 sully-chat-card-note">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth={3} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                        已确认
                    </div>
                ) : reviewStatus === 'rejected' ? (
                    <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-400 font-semibold px-1 sully-chat-card-note">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth={2.5} stroke="currentColor" className="w-3 h-3"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                        已否决（记录已撤销，TA 下次会得知记录有误）
                    </div>
                ) : canResolve ? (
                    <div className="mt-2.5 flex gap-2">
                        <button
                            onClick={(e) => { e.stopPropagation(); onResolveLifeRecord?.(m, 'confirmed'); }}
                            className="flex-1 py-1.5 rounded-xl bg-white/85 text-emerald-600 text-[11px] font-bold shadow-sm active:scale-95 transition-transform sully-chat-card-action"
                        >
                            ✓ 确认
                        </button>
                        <button
                            onClick={(e) => { e.stopPropagation(); onResolveLifeRecord?.(m, 'rejected'); }}
                            className="flex-1 py-1.5 rounded-xl bg-white/60 text-slate-500 text-[11px] font-bold shadow-sm active:scale-95 transition-transform sully-chat-card-action"
                        >
                            ✗ 否决
                        </button>
                    </div>
                ) : null}
            </div>
            <div className="px-3.5 py-1.5 bg-white/40 border-t border-white/60 text-[9px] text-slate-400 sully-chat-card-footer">
                📋 生活记录
            </div>
        </div>
    );
};

const TransferCard: React.FC<{
    initiallyOpen?: boolean;
    m: Message;
    isUser: boolean;
    charName: string;
    commonLayout: (content: React.ReactNode) => JSX.Element;
    selectionMode: boolean;
    onResolveTransfer?: (m: Message, action: 'accepted' | 'returned') => void;
}> = ({ m, isUser, charName, commonLayout, selectionMode, onResolveTransfer, initiallyOpen=false }) => {
    const [open, setOpen] = useState(initiallyOpen);
    const meta = m.metadata || {};
    const amount = meta.amount;
    const note: string | undefined = meta.note;
    const receipt: 'accepted' | 'returned' | undefined = meta.receipt;
    const status: TransferStatus = (meta.status as TransferStatus) || 'pending';

    const actor = isUser ? '你' : charName;
    const counterparty = isUser ? charName : '你';

    // ---- 回执小卡：接收 / 退回的轻量结算条 ----
    if (receipt) {
        const accepted = receipt === 'accepted';
        return commonLayout(
            <div data-status={receipt} className={`sully-chat-transfer-receipt flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl shadow-sm border w-fit max-w-[240px] ${
                accepted
                    ? 'bg-gradient-to-br from-emerald-50 to-teal-50 border-emerald-100'
                    : 'bg-gradient-to-br from-slate-50 to-slate-100 border-slate-200'
            }`}>
                <div className={`sully-chat-transfer-icon shrink-0 w-7 h-7 rounded-full flex items-center justify-center ${accepted ? 'bg-emerald-400/90 text-white' : 'bg-slate-300/90 text-white'}`}>
                    {accepted ? (
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth={3} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                    ) : (
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" strokeWidth={2.5} stroke="currentColor" className="w-3.5 h-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3" /></svg>
                    )}
                </div>
                <div className="min-w-0">
                    <div className={`sully-chat-transfer-status text-xs font-semibold ${accepted ? 'text-emerald-700' : 'text-slate-600'}`}>
                        {actor}{accepted ? '已收款' : '已退回转账'}
                    </div>
                    {amount !== undefined && (
                        <div className="sully-chat-transfer-amount text-[10px] text-slate-400">¥ {amount}</div>
                    )}
                </div>
            </div>
        );
    }

    // ---- 主转账卡（可点开）----
    const resolved = status !== 'pending';
    // 用户是「收到方」才出现接收/退回入口：即这条是角色发来的、且仍待处理。
    const canResolve = !isUser && !resolved && !!onResolveTransfer;

    const statusBadge = status === 'accepted' ? '已收款' : status === 'returned' ? '已退还' : '';

    const handleResolve = (action: 'accepted' | 'returned') => {
        onResolveTransfer?.(m, action);
        setOpen(false);
        trackEvent('处理收到的转账', { result: action });
    };

    return (
        <>
            {commonLayout(
                <div
                    onClick={(e) => { if (selectionMode) return; e.stopPropagation(); setOpen(true); }}
                    data-status={status} className={`sully-chat-transfer-card w-64 rounded-2xl p-4 text-white shadow-lg relative overflow-hidden cursor-pointer active:scale-[0.98] transition-transform ${
                        resolved ? 'bg-gradient-to-br from-amber-300/80 to-orange-400/80' : 'bg-gradient-to-br from-amber-400 to-orange-500'
                    }`}
                >
                    <div className="sully-chat-transfer-watermark absolute top-0 right-0 p-4 opacity-20"><SullyPayMark className="w-12 h-12" /></div>
                    <div className="sully-chat-transfer-header flex items-center gap-3 mb-2">
                        <div className="sully-chat-transfer-icon p-2 bg-white/20 rounded-full"><SullyPayMark className="w-5 h-5" /></div>
                        <span className="sully-chat-transfer-brand font-medium text-white/90">Sully Pay</span>
                    </div>
                    <div className="sully-chat-transfer-amount text-2xl font-bold tracking-tight mb-1">¥ {amount}</div>
                    {note ? (
                        <div className="sully-chat-transfer-note text-[11px] text-white/80 truncate mb-0.5">{note}</div>
                    ) : null}
                    <div className="flex items-center justify-between">
                        <div className="sully-chat-transfer-recipient text-[10px] text-white/70">转账给{counterparty}</div>
                        {statusBadge && (
                            <span className="sully-chat-transfer-status text-[9px] bg-white/25 backdrop-blur-sm px-1.5 py-0.5 rounded-full">{statusBadge}</span>
                        )}
                    </div>
                </div>
            )}

            {open && (
                <div className="sully-chat-transfer-overlay fixed inset-0 z-[100] bg-black/40 flex items-center justify-center p-6 short:py-3 animate-fade-in" onClick={(e) => { e.stopPropagation(); setOpen(false); }}>
                    <div
                        className="sully-chat-transfer-dialog w-full max-w-[320px] bg-white text-slate-800 rounded-3xl overflow-hidden shadow-2xl short:max-h-full short:overflow-y-auto"
                        role="dialog" aria-modal="true" aria-label="转账详情"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* 顶部金额区 */}
                        <div className="sully-chat-transfer-detail-header bg-gradient-to-br from-amber-400 to-orange-500 px-6 pt-7 pb-8 short:py-3 text-white relative overflow-hidden">
                            <div className="absolute -top-4 -right-4 opacity-15"><SullyPayMark className="w-28 h-28" /></div>
                            <div className="flex items-center gap-2 mb-5 short:mb-1">
                                <div className="p-1.5 bg-white/20 rounded-full"><SullyPayMark className="w-4 h-4" /></div>
                                <span className="text-sm font-medium text-white/90">Sully Pay 转账</span>
                            </div>
                            <div className="text-[11px] text-white/70 mb-1">{isUser ? `你向${charName}转账` : `${charName}向你转账`}</div>
                            <div className="sully-chat-transfer-detail-amount text-4xl font-bold tracking-tight">¥ {amount}</div>
                        </div>

                        {/* 详情区 */}
                        <div className="sully-chat-transfer-detail-body px-6 py-5 short:py-3 space-y-3.5 short:space-y-2">
                            {note && (
                                <div className="sully-chat-transfer-detail-note bg-slate-50 rounded-xl px-3.5 py-2.5">
                                    <div className="text-[10px] text-slate-400 mb-0.5">转账留言</div>
                                    <div className="text-sm text-slate-700 break-words">{note}</div>
                                </div>
                            )}
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-400">付款方</span>
                                <span className="text-slate-700 font-medium">{isUser ? '你' : charName}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-400">收款方</span>
                                <span className="text-slate-700 font-medium">{isUser ? charName : '你'}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-slate-400">状态</span>
                                <span className={`font-medium ${
                                    status === 'accepted' ? 'text-emerald-600' : status === 'returned' ? 'text-slate-500' : 'text-amber-600'
                                }`}>
                                    {status === 'accepted' ? '已收款' : status === 'returned' ? '已退还' : '等待对方处理'}
                                </span>
                            </div>

                            {canResolve ? (
                                <div className="sully-chat-transfer-detail-actions flex gap-3 pt-2">
                                    <button
                                        onClick={() => handleResolve('returned')}
                                        className="sully-chat-transfer-return flex-1 py-2.5 rounded-xl text-sm font-medium text-slate-500 bg-slate-100 active:scale-95 transition-transform"
                                    >退回</button>
                                    <button
                                        onClick={() => handleResolve('accepted')}
                                        className="sully-chat-transfer-accept flex-1 py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-amber-400 to-orange-500 shadow-md active:scale-95 transition-transform"
                                    >接收</button>
                                </div>
                            ) : (
                                <button
                                    onClick={() => setOpen(false)}
                                    className="w-full py-2.5 rounded-xl text-sm font-medium text-slate-500 bg-slate-100 active:scale-95 transition-transform mt-1"
                                >关闭</button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

// ============================================================
// Like520 卡片：520 限定典藏，展开后看完整合照 + 信
// ============================================================

const Like520ChatCard: React.FC<{ data: any }> = ({ data }) => {
    const [open, setOpen] = useState(false);
    const { show, viewer } = useImageViewer();
    const cardRef = useRef<HTMLDivElement | null>(null);
    const stop = (e: React.MouseEvent | React.TouchEvent) => e.stopPropagation();
    const dateStr = (() => {
        try {
            const d = new Date(data.timestamp || Date.now());
            return `${d.getFullYear()} · ${String(d.getMonth() + 1).padStart(2, '0')} · ${String(d.getDate()).padStart(2, '0')}`;
        } catch { return '5 · 2 · 0'; }
    })();

    return (
        <>
            {/* 拍立得 / 复古剪贴本：照片 + 胶带 + 手写感落款 */}
            <div
                ref={cardRef}
                onClick={() => setOpen(true)}
                style={{
                    width: 256,
                    padding: '14px 14px 18px',
                    background: 'linear-gradient(180deg, #fdf6e3 0%, #f7eed4 100%)',
                    boxShadow:
                        '0 1px 2px rgba(74,36,24,0.18), ' +
                        '0 8px 22px rgba(74,36,24,0.22), ' +
                        '0 0 0 1px rgba(184,146,63,0.3)',
                    cursor: 'pointer',
                    position: 'relative',
                    transform: 'rotate(-1.4deg)',
                    transformOrigin: 'center',
                    marginTop: 8,
                }}
            >
                {/* 左上胶带 */}
                <div style={{
                    position: 'absolute', top: -6, left: 18,
                    width: 36, height: 14,
                    background: 'linear-gradient(135deg, rgba(218,190,140,0.55), rgba(184,146,63,0.4))',
                    boxShadow: '0 1px 2px rgba(74,36,24,0.15)',
                    transform: 'rotate(-6deg)',
                    pointerEvents: 'none',
                }} />
                {/* 右上胶带 */}
                <div style={{
                    position: 'absolute', top: -6, right: 18,
                    width: 36, height: 14,
                    background: 'linear-gradient(135deg, rgba(218,190,140,0.55), rgba(184,146,63,0.4))',
                    boxShadow: '0 1px 2px rgba(74,36,24,0.15)',
                    transform: 'rotate(6deg)',
                    pointerEvents: 'none',
                }} />

                {/* 照片本体 */}
                <div style={{
                    position: 'relative',
                    background: '#fff',
                    padding: 0,
                    boxShadow: '0 2px 6px rgba(74,36,24,0.18), inset 0 0 0 1px rgba(184,146,63,0.25)',
                }}>
                    {data.photoDataUrl
                        ? <TokenImg value={data.photoDataUrl} alt="合照" className="sully-chat-card-cover" style={{ width: '100%', display: 'block' }} />
                        : <div className="sully-chat-card-cover" style={{ width: '100%', aspectRatio: '1200 / 780', background: 'linear-gradient(180deg, #FFE0E8, #FFD3DC)' }} />}
                </div>

                {/* 手写感标题 */}
                <div className="sully-chat-card-title" style={{
                    marginTop: 12,
                    textAlign: 'center',
                    fontFamily: '"Cormorant Garamond", "Noto Serif SC", serif',
                    fontStyle: 'italic',
                    fontSize: 14,
                    color: '#7a2e3a',
                    letterSpacing: 1,
                    lineHeight: 1.35,
                }}>
                    「 {data.title || '我们的下午'} 」
                </div>

                {/* 日期 + 落款 */}
                <div className="sully-chat-card-footer" style={{
                    marginTop: 6,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    paddingTop: 6,
                    borderTop: '0.5px dashed rgba(184,146,63,0.4)',
                    fontFamily: 'Cinzel, serif',
                    fontSize: 9.5,
                    letterSpacing: 2,
                    color: '#8b6914',
                    fontWeight: 600,
                }}>
                    <span className="sully-chat-card-time">{dateStr}</span>
                    <span className="sully-chat-card-subtitle" style={{ fontFamily: '"Cormorant Garamond", serif', fontStyle: 'italic', fontWeight: 400, letterSpacing: 1, fontSize: 10 }}>
                        — {data.charName}
                    </span>
                </div>

                {/* 暗示有信 */}
                <div className="sully-chat-card-action" style={{
                    marginTop: 6,
                    textAlign: 'center',
                    fontFamily: '"Cormorant Garamond", "Noto Serif SC", serif',
                    fontStyle: 'italic',
                    fontSize: 10.5,
                    color: '#b8923f',
                    letterSpacing: 2,
                }}>
                    ❦ 点 开 看 信 ❦
                </div>

                {/* 左下角复古火漆/印章："♥ 520" */}
                <div className="sully-chat-card-badge" style={{
                    position: 'absolute',
                    bottom: -8, left: -8,
                    width: 44, height: 44,
                    borderRadius: '50%',
                    background: 'radial-gradient(circle at 35% 35%, #d4516a 0%, #a04050 50%, #7a2e3a 100%)',
                    color: '#fff8ec',
                    display: 'grid', placeItems: 'center',
                    fontFamily: '"Cormorant Garamond", serif',
                    fontSize: 9,
                    fontWeight: 700,
                    letterSpacing: 0,
                    lineHeight: 1.1,
                    transform: 'rotate(-12deg)',
                    boxShadow: '0 3px 8px rgba(74,36,24,0.4), inset 0 2px 2px rgba(255,255,255,0.18), inset 0 -2px 2px rgba(0,0,0,0.25)',
                    border: '1px solid rgba(212,177,106,0.5)',
                    textAlign: 'center',
                    pointerEvents: 'none',
                }}>
                    <div>
                        <div style={{ fontSize: 14, lineHeight: 1, fontFamily: 'serif' }}>♥</div>
                        <div style={{ fontSize: 7, letterSpacing: 1, marginTop: 1, fontFamily: 'Cinzel, serif' }}>5·20</div>
                    </div>
                </div>
            </div>

            {open && renderChatOverlayPortal(
                <div
                    className="fixed"
                    onClick={() => setOpen(false)}
                    style={{
                        position: 'fixed', inset: 0, zIndex: 9999,
                        background: 'rgba(74,36,24,0.55)',
                        backdropFilter: 'blur(8px)',
                        overflowY: 'auto', padding: 16,
                        animation: 'l520-card-mask-in .25s ease',
                    }}
                >
                    <style>{`
                        @keyframes l520-card-mask-in { from { opacity: 0; } to { opacity: 1; } }
                        @keyframes l520-card-pop-in { from { opacity: 0; transform: scale(0.94) translateY(20px); } to { opacity: 1; transform: scale(1) translateY(0); } }
                    `}</style>
                    <div
                        onClick={stop}
                        style={{
                            maxWidth: 420, margin: '24px auto',
                            background: 'linear-gradient(180deg, #fffcf3, #f9efd9)',
                            borderRadius: 4,
                            position: 'relative',
                            padding: '22px 18px 26px',
                            boxShadow: '0 0 0 1px #b8923f, 0 0 0 4px #faf3e7, 0 0 0 5px #d4b16a, 0 20px 60px rgba(74,36,24,0.5)',
                            animation: 'l520-card-pop-in .35s cubic-bezier(.4,1.4,.5,1)',
                        }}
                    >
                        <button className="before:absolute before:-inset-1.5 before:content-['']"
                            onClick={() => setOpen(false)}
                            title="关闭"
                            style={{
                                position: 'absolute', top: 10, right: 10, zIndex: 5,
                                width: 30, height: 30, borderRadius: '50%',
                                background: 'rgba(255,248,236,0.95)',
                                border: '1px solid #b8923f',
                                color: '#7a2e3a',
                                fontSize: 14,
                                fontFamily: '"Cormorant Garamond", serif',
                                cursor: 'pointer',
                                display: 'grid', placeItems: 'center',
                            }}
                        >✕</button>

                        <div style={{ textAlign: 'center', marginBottom: 12 }}>
                            <div style={{ fontSize: 9, letterSpacing: 6, color: '#8b6914', fontFamily: 'Cinzel, serif', fontWeight: 600 }}>5 · 2 · 0 · TRÉSOR</div>
                            <div style={{ fontSize: 13, color: '#7a2e3a', fontFamily: '"Noto Serif SC", serif', fontWeight: 500, letterSpacing: 4, marginTop: 4 }}>{data.title || '我们的下午'}</div>
                        </div>

                        {data.photoDataUrl ? (
                            <button type="button" aria-label="查看大图" className="block w-full cursor-zoom-in" onClick={() => show([{ sources: [data.photoDataUrl], name: '合照' }])}>
                                <TokenImg value={data.photoDataUrl} alt="合照" draggable={false} style={{ width: '100%', display: 'block', borderRadius: 8, boxShadow: '0 8px 20px rgba(122,46,58,0.2), 0 0 0 1px rgba(184,146,63,0.4)' }} />
                            </button>
                        ) : null}

                        <div style={{
                            marginTop: 18,
                            padding: '22px 18px',
                            background: 'linear-gradient(180deg, #fffcf3, #f9efd9)',
                            border: '1px solid #d4b16a',
                            backgroundImage: 'repeating-linear-gradient(transparent, transparent 28px, rgba(184,146,63,0.05) 28px, rgba(184,146,63,0.05) 29px)',
                            borderRadius: 2,
                            position: 'relative',
                        }}>
                            <div style={{ textAlign: 'center', marginBottom: 14 }}>
                                <div style={{ fontFamily: '"Cormorant Garamond", serif', fontStyle: 'italic', fontSize: 11, color: '#8b6914', letterSpacing: 3 }}>致 · 我的</div>
                                <div style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 20, color: '#7a2e3a', letterSpacing: 6, marginTop: 4 }}>{data.userName}</div>
                                <div style={{ color: '#b8923f', fontSize: 11, letterSpacing: 8, marginTop: 6 }}>❦ ⸙ ❦</div>
                            </div>
                            <div style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 13.5, lineHeight: 2.05, color: '#3a2418', textIndent: '2em', whiteSpace: 'pre-wrap', letterSpacing: 0.5 }}>
                                {data.letter}
                            </div>
                            <div style={{ textAlign: 'right', marginTop: 16, paddingTop: 8, borderTop: '0.5px dashed rgba(184,146,63,0.3)' }}>
                                <div style={{ color: '#b8923f', fontSize: 11, letterSpacing: 6, marginBottom: 4 }}>~ ❦ ~</div>
                                <div style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 13, color: '#7a2e3a', letterSpacing: 3 }}>— {data.charName}</div>
                            </div>
                        </div>
                    </div>
                </div>,
                cardRef.current
            )}
            {viewer}
        </>
    );
};

const LifeSimResetCardView: React.FC<{ card: any }> = ({ card }) => {
    const parsed = tryParseLifeSimResetCard(card);
    if (!parsed) return null;

    return (
        <div
            className="sully-chat-card-face w-72 overflow-hidden"
            style={{
                border: '2px solid #8f674a',
                borderRadius: 2,
                background: '#f4ede6',
                boxShadow: '4px 4px 0 rgba(105, 74, 52, 0.28), inset 0 0 0 1px rgba(255,255,255,0.35)',
            }}
        >
            <div
                className="px-3 py-2 flex items-center gap-2 sully-chat-card-header"
                style={{
                    borderBottom: '2px solid rgba(96,65,44,0.22)',
                    background: 'linear-gradient(180deg, #c99872, #9a6f52)',
                }}
            >
                {parsed.charAvatar ? (
                    <TokenImg value={parsed.charAvatar} className="w-8 h-8 object-cover shrink-0 sully-chat-card-avatar" style={{ borderRadius: 2, border: '2px solid rgba(255,255,255,0.25)' }} />
                ) : (
                    <div className="w-8 h-8 flex items-center justify-center text-white text-sm font-bold shrink-0 sully-chat-card-avatar" style={{ borderRadius: 2, background: 'linear-gradient(135deg, #b86c3d, #d39b62)' }}>
                        {parsed.charName?.[0] || '?'}
                    </div>
                )}
                <div className="flex-1 min-w-0">
                    <div className="text-[8px] font-bold tracking-widest uppercase sully-chat-card-label" style={{ color: 'rgba(255,255,255,0.78)', fontFamily: 'monospace' }}>
                        city-summary.exe
                    </div>
                    <div className="text-[11px] font-bold truncate sully-chat-card-title" style={{ color: 'white' }}>
                        {parsed.headline || parsed.title}
                    </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: '#fbbf24', border: '1px solid rgba(0,0,0,0.12)' }} />
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: '#86efac', border: '1px solid rgba(0,0,0,0.12)' }} />
                </div>
            </div>

            <div
                className="px-3 py-3 sully-chat-card-body"
                style={{
                    backgroundImage: 'linear-gradient(rgba(143,103,74,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(143,103,74,0.06) 1px, transparent 1px)',
                    backgroundSize: '8px 8px',
                }}
            >
                <div className="flex items-center justify-between text-[9px] font-bold mb-2 sully-chat-card-subtitle" style={{ color: '#8f7968', fontFamily: 'monospace' }}>
                    <span>{parsed.charName}</span>
                    <span className="sully-chat-card-value">主线 {parsed.mainPlotCount}</span>
                </div>
                <div
                    className="px-3 py-2.5"
                    style={{
                        borderRadius: 2,
                        background: 'rgba(255,255,255,0.82)',
                        border: '2px solid rgba(168,123,91,0.3)',
                        boxShadow: 'inset 1px 1px 0 rgba(255,255,255,0.6)',
                    }}
                >
                    <div className="text-[11px] leading-relaxed whitespace-pre-wrap sully-chat-card-desc" style={{ color: '#5b4c42' }}>
                        {parsed.summary}
                    </div>
                </div>

                <div className="mt-3 retro-inset px-2.5 py-2 sully-chat-card-note" style={{ borderRadius: 2 }}>
                    <div className="flex items-center justify-between text-[9px] font-bold" style={{ color: '#8f7968', fontFamily: 'monospace' }}>
                        <span className="sully-chat-card-value">参与者 {parsed.participantNames.length}</span>
                        <span className="sully-chat-card-value">回合 {parsed.turnCount}</span>
                    </div>
                    <div className="mt-1 text-[9px] leading-relaxed" style={{ color: '#9b8677' }}>
                        {parsed.participantNames.join('、') || '无参与角色'}
                    </div>
                </div>
            </div>

            <div
                className="px-3 py-1.5 flex items-center justify-between sully-chat-card-footer"
                style={{
                    borderTop: '2px solid rgba(143,103,74,0.18)',
                    background: 'linear-gradient(180deg, #eadfce, #dfd0bd)',
                    fontFamily: 'monospace',
                    fontSize: 9,
                    color: '#836b5b',
                }}
            >
                <span className="sully-chat-card-source">memory://lifesim/session-card</span>
                <span>OK</span>
            </div>
        </div>
    );
};

function RetryXhsButton({ onRetry }: { onRetry: () => Promise<void> }) {
    const [pending, setPending] = React.useState(false);
    return <button type="button" disabled={pending} aria-busy={pending}
        className="sully-chat-card-action mt-1 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-rose-50 text-xs font-semibold text-rose-700 disabled:opacity-60"
        onPointerDown={e => e.stopPropagation()}
        onClick={async e => {
            e.stopPropagation();
            if (pending) return;
            setPending(true);
            try { await onRetry(); } finally { setPending(false); }
        }}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            className={`w-4 h-4 ${pending ? 'animate-spin' : ''}`}>
            <path d="M20 10a8 8 0 1 0-1 6M20 4v6h-6" />
        </svg>
        {pending ? '正在获取…' : '重新获取'}
    </button>;
}

interface MessageItemProps {
    /** Static decoration fixtures only; never enables playback or message actions. */
    previewExpanded?: boolean;
    previewTransferOpen?: boolean;
    msg: Message;
    isFirstInGroup: boolean;
    isLastInGroup: boolean;
    activeTheme: ChatTheme;
    charAvatar: string;
    onOpenCharacterProfile?: () => void;
    charName: string;
    locationPinCharId?: string;
    userAvatar: string;
    /** 当前窗口里的最后一条消息；最新图片需要立即解码，避免移动端懒加载卡在滚动容器底部。 */
    isLatestMessage?: boolean;
    /** 图片完成解码并确定高度后，通知聊天列表重新校准贴底位置。 */
    onMediaLoad?: (messageId: number) => void;
    onLongPress: (m: Message) => void;
    onReply: (m: Message) => void;
    selectionMode: boolean;
    isSelected: boolean;
    onToggleSelect: (id: number) => void;
    /** 思维链卡片在多选模式下有独立勾选框，与 isSelected 分开。 */
    isThinkingSelected?: boolean;
    onToggleThinkingSelect?: (id: number) => void;
    // Translation (AI messages only, bilingual content parsed from %%BILINGUAL%%)
    translationEnabled?: boolean;
    translationExpanded?: boolean;
    translationStyle?: ChatTranslationStyle;
    isShowingTarget?: boolean;
    onTranslateToggle?: (msgId: number) => void;
    // Voice TTS
    voiceData?: { url: string; originalText: string; spokenText?: string; lang?: string };
    voiceLoading?: boolean;
    isVoicePlaying?: boolean;
    onPlayVoice?: (id: number) => void;
    // Chat layout customization
    avatarShape?: 'circle' | 'rounded' | 'square';
    avatarSize?: 'small' | 'medium' | 'large';
    avatarMode?: 'grouped' | 'every_message';
    bubbleVariant?: 'modern' | 'flat' | 'outline' | 'shadow' | 'wechat' | 'ios';
    messageSpacing?: 'compact' | 'default' | 'spacious';
    showTimestamp?: 'always' | 'hover' | 'never';
    timestampPosition?: OSTheme['chatTimestampPosition'];
    avatarPlacement?: OSTheme['chatAvatarPlacement'];
    startsTimeSegment?: boolean;
    /** 当天（设备本地日期）第一条对话：气泡下方 / 头像下方两种时间位置在它上面画一条日期分隔，和群聊一致。 */
    startsDay?: boolean;
    timestampNow?: Date;
    /** Only the user turn being handed to the Worker receives this prop. */
    sendPhase?: ChatSendPhase;
    /** 云端即时对话这一轮跑过的工具（已译成人话），只挂在该轮最后一条气泡上；空则不画。 */
    toolTrace?: string;
    /** HTML / 心象 / 音乐卡片的出现位置（聊天细节微调 chatModuleAlign 合并后的生效值）。缺省 = 居中 */
    moduleAlign?: 'anchor' | 'center';
    /** 流式预览无缝接棒时，正式消息首帧已经可见，不应再次从透明态淡入。 */
    suppressEntranceAnimation?: boolean;
    /** 麦当劳菜单卡里点了"发送给角色"时调用 */
    onMcdSendCart?: (items: import('./McdCard').McdCartItem[]) => void;
    onMcdCandidate?: (item: import('./McdCard').McdCartItem) => void;
    /** 瑞幸菜单卡 (与麦当劳同构) */
    /** 用户点「收到的转账」卡 → 接收 / 退回 */
    onResolveTransfer?: (m: Message, action: 'accepted' | 'returned') => void;
    /** 用户点「生活记录」卡 → 确认 / 否决（角色代记的记录） */
    onResolveLifeRecord?: (m: Message, action: 'confirmed' | 'rejected') => void;
    /** 打开协同文件柜里的原始 Blob；消息本身只保存 assetId 引用。 */
    onOpenCollaborationFile?: (m: Message) => void | Promise<void>;
    onRestoreLibraryCard?: (m: Message) => void;
    onRetryXhsCard?: (m: Message) => Promise<void>;
    /** 思考链卡片视觉与交互 */
    thinkingChainOptions?: {
        styleId?: ThinkingChainStyleId;
        customColors?: { bg?: string; accent?: string; text?: string };
        onOpenSettings?: () => void;
        onTranslate?: (message: Message, signal: AbortSignal) => Promise<ThinkingTranslation>;
    };
    /** 群聊：挂在消息行上的气泡主题作用域类，让每位成员的气泡工坊 CSS 只作用于自己的消息。私聊不传。 */
    themeScopeClass?: string;
    /** 群聊：外挂字幕按这个作用域取样式（ChatSubtitleLayer 的 scopedSettings，群聊传发言成员 id）。私聊不传。 */
    subtitleScope?: string;
    /** 群聊：组首气泡上方显示的发言人名（.sully-chat-message-sender）。私聊不传就不画。 */
    senderName?: string;
    /**
     * 调用方自己渲染的消息内容，套进同一个消息外壳（头像、时间、手势、多选）。
     * 返回 undefined 时按 MessageItem 自己的类型分支渲染。群聊用它画群红包和小游戏复盘卡。
     */
    renderCustomBody?: (message: Message, ctx: { selectionMode: boolean }) => React.ReactNode | undefined;
}

const MessageItem = React.memo(({
    msg: m,
    previewExpanded = false,
    previewTransferOpen = false,
    isFirstInGroup,
    isLastInGroup,
    activeTheme,
    charAvatar,
    onOpenCharacterProfile,
    charName,
    locationPinCharId,
    userAvatar,
    isLatestMessage = false,
    onMediaLoad,
    onLongPress,
    onReply,
    selectionMode,
    isSelected,
    onToggleSelect,
    isThinkingSelected,
    onToggleThinkingSelect,
    translationEnabled,
    translationExpanded,
    translationStyle = 'bubble',
    isShowingTarget,
    onTranslateToggle,
    voiceData,
    voiceLoading,
    isVoicePlaying,
    onPlayVoice,
    avatarShape = 'circle',
    avatarSize = 'medium',
    avatarMode = 'grouped',
    bubbleVariant = 'modern',
    messageSpacing = 'default',
    showTimestamp = 'always',
    timestampPosition = 'below',
    avatarPlacement = 'beside',
    startsTimeSegment = false,
    startsDay = false,
    timestampNow,
    sendPhase,
    toolTrace,
    moduleAlign = 'center',
    suppressEntranceAnimation = false,
    onMcdSendCart,
    onMcdCandidate,
    onResolveTransfer,
    onResolveLifeRecord,
    onOpenCollaborationFile,
    onRestoreLibraryCard,
    onRetryXhsCard,
    thinkingChainOptions,
    themeScopeClass,
    subtitleScope,
    senderName,
    renderCustomBody,
}: MessageItemProps) => {
    const isUser = m.role === 'user';
    const showSendProgress = isUser && !selectionMode && !!sendPhase && sendPhase !== 'accepted' && sendPhase !== 'cancelled';
    const isSystem = m.role === 'system';
    const groupBottomGap = timestampPosition === 'top_center'
        ? (messageSpacing === 'compact' ? 'mb-2.5' : messageSpacing === 'spacious' ? 'mb-6' : 'mb-3.5')
        : (messageSpacing === 'compact' ? 'mb-3' : messageSpacing === 'spacious' ? 'mb-8' : 'mb-6');
    const spacingClass = isLastInGroup
        ? groupBottomGap
        : (messageSpacing === 'compact' ? 'mb-0.5' : messageSpacing === 'spacious' ? 'mb-2.5' : 'mb-1.5');
    const marginBottom = showSendProgress && (timestampPosition === 'top_center' || !isLastInGroup) ? 'mb-5' : spacingClass;
    const avatarSizeClass = avatarSize === 'small' ? 'w-7 h-7' : avatarSize === 'large' ? 'w-12 h-12' : 'w-9 h-9';
    const avatarRadiusClass = avatarShape === 'square' ? 'rounded-sm' : avatarShape === 'rounded' ? 'rounded-xl' : 'rounded-full';
    const avatarSizePx = avatarSize === 'small' ? 28 : avatarSize === 'large' ? 48 : 36;
    const shouldShowAvatar = avatarMode === 'every_message' || isLastInGroup;
    // 头像绝对定位在气泡底部尖角处，bottom 恒为 0。
    // 时间戳改用绝对定位浮层（见下方渲染处），不再占据行内高度，
    // 于是气泡列底恒等于气泡尖角——头像贴 bottom-0 就始终对齐：
    // 组末/组中、时间戳开或关都一样，发新消息也不会因参考高度变化而位移。
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const startPos = useRef({ x: 0, y: 0 });
    const activePointerId = useRef<number | null>(null);
    const activePointerType = useRef<string>('');
    const replyGestureActiveRef = useRef(false);
    const replyReadyRef = useRef(false);

    const styleConfig = isUser ? activeTheme.user : activeTheme.ai;
    // 气泡底纹画在 CSS background-image 上，拿不到 <img> 那层的自动解析，只能在顶层
    // 无条件解析一次（hook 不能进条件分支）。挂件/头像挂件走 TokenImg，各自组件内解析。
    const bubbleBgUrl = useChatMediaUrl(m.type === 'image' || m.type === 'emoji' ? undefined : styleConfig.backgroundImage);
    const [showVoiceText, setShowVoiceText] = useState(previewExpanded);
    const [showSarTruth, setShowSarTruth] = useState(false);
    const [openingCollaborationFile, setOpeningCollaborationFile] = useState(false);
    const [replyOffset, setReplyOffset] = useState(0);
    const [isReplyGestureActive, setIsReplyGestureActive] = useState(false);
    const [isReplyReady, setIsReplyReady] = useState(false);

    const clearLongPressTimer = () => {
        if (!longPressTimer.current) return;
        clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
    };

    const resetReplyGesture = () => {
        replyGestureActiveRef.current = false;
        replyReadyRef.current = false;
        setIsReplyGestureActive(false);
        setIsReplyReady(false);
        setReplyOffset(0);
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (selectionMode || e.button !== 0) return;
        activePointerId.current = e.pointerId;
        activePointerType.current = e.pointerType;
        startPos.current = { x: e.clientX, y: e.clientY };
        document.getSelection()?.removeAllRanges();

        clearLongPressTimer();
        longPressTimer.current = setTimeout(() => {
            longPressTimer.current = null;
            activePointerId.current = null;
            activePointerType.current = '';
            resetReplyGesture();
            onLongPress(m);
        }, 600);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        if (activePointerId.current !== e.pointerId) return;
        const diffX = e.clientX - startPos.current.x;
        const diffY = e.clientY - startPos.current.y;
        const isTouchPointer = activePointerType.current !== 'mouse';

        if (!replyGestureActiveRef.current) {
            const startsReplySwipe = isTouchPointer
                && !isSystem
                && diffX < -8
                && Math.abs(diffX) > Math.abs(diffY);
            if (!startsReplySwipe) {
                if (Math.abs(diffX) > 10 || Math.abs(diffY) > 10) clearLongPressTimer();
                return;
            }
            clearLongPressTimer();
            replyGestureActiveRef.current = true;
            setIsReplyGestureActive(true);
        }

        if (Math.abs(diffY) > 24 && Math.abs(diffY) > Math.abs(diffX)) {
            resetReplyGesture();
            return;
        }

        e.preventDefault();
        document.getSelection()?.removeAllRanges();
        const nextOffset = Math.max(-72, Math.min(0, diffX));
        const nextReady = nextOffset <= -52;
        replyReadyRef.current = nextReady;
        setReplyOffset(nextOffset);
        setIsReplyReady(nextReady);
    };

    const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
        if (activePointerId.current !== e.pointerId) return;
        clearLongPressTimer();
        activePointerId.current = null;
        activePointerType.current = '';

        const shouldReply = replyGestureActiveRef.current && replyReadyRef.current;
        resetReplyGesture();

        if (shouldReply) onReply(m);
    };

    const handlePointerCancel = () => {
        clearLongPressTimer();
        activePointerId.current = null;
        activePointerType.current = '';
        resetReplyGesture();
    };

    const handleClick = (e: React.MouseEvent) => {
        if (selectionMode) {
            e.stopPropagation();
            e.preventDefault();
            onToggleSelect(m.id);
        }
    };

    const interactionProps = {
        onPointerDown: handlePointerDown,
        onPointerUp: handlePointerEnd,
        onPointerMove: handlePointerMove,
        onPointerCancel: handlePointerCancel,
        onContextMenu: (e: React.MouseEvent) => {
            e.preventDefault();
            if (selectionMode || replyGestureActiveRef.current) return;
            clearLongPressTimer();
            activePointerId.current = null;
            activePointerType.current = '';
            resetReplyGesture();
            onLongPress(m);
        },
        onDragStart: (e: React.DragEvent) => e.preventDefault(),
        onClick: handleClick
    };

    const formatTime = formatChatTimestamp;
    const showTopTimeDivider = timestampPosition === 'top_center' && startsTimeSegment && showTimestamp !== 'never';
    const showBelowTimestamp = timestampPosition === 'below' && isLastInGroup && showTimestamp !== 'never';
    const showAvatarTime = timestampPosition === 'below_avatar' && showTimestamp !== 'never';
    const isWechatTopCapsule = bubbleVariant === 'wechat';
    const timeDividerNode = showTopTimeDivider ? (
        <div className={`sully-chat-time-divider flex justify-center w-full px-3 mt-1.5 mb-3 select-none ${showTimestamp === 'hover' ? 'opacity-0 hover:opacity-100 transition-opacity' : ''}`}>
            <span className={`sully-chat-timestamp text-[11px] leading-tight font-normal whitespace-nowrap ${isWechatTopCapsule ? 'bg-black/[0.05] text-[#7f7f7f] px-2.5 py-[3px] rounded-[4px]' : 'text-slate-400 px-2 py-0.5 rounded-md'}`}>
                {formatChatTimeDivider(m.timestamp, timestampNow)}
            </span>
        </div>
    ) : startsDay && timestampPosition !== 'top_center' && showTimestamp !== 'never' ? <ChatDayDivider timestamp={m.timestamp} now={timestampNow} visibleByDefault hover={showTimestamp === 'hover'} /> : null;

    // Render Avatar with potential decoration/frame
    // Removed mb-5 from here, handled via absolute positioning in parent
    const renderAvatar = (src: string, turnAvatar = false) => {
        const visible = turnAvatar || shouldShowAvatar;
        const hasCaption = showAvatarTime && visible && turnAvatar === (avatarPlacement === 'above_group');
        const opensProfile = visible && !isUser && !selectionMode && !!onOpenCharacterProfile;
        const Wrap = opensProfile ? 'button' : 'div';
        return (
            <>
                <Wrap type={opensProfile ? 'button' : undefined}
                    aria-label={opensProfile ? `查看${charName}的角色名片` : undefined}
                    onClick={opensProfile ? (event: React.MouseEvent) => { event.stopPropagation(); onOpenCharacterProfile?.(); } : undefined}
                    className={`${visible ? 'sully-chat-avatar-wrap' : ''} ${hasCaption ? 'block' : ''} relative ${avatarSizeClass} z-0 ${turnAvatar ? 'sully-chat-turn-avatar' : 'sully-chat-message-avatar'}`}>
                    {visible && (
                        <>
                            <ChatTokenImg
                                value={src}
                                style={isAnniversaryFrame(styleConfig.avatarDecoration) ? { borderRadius: "50%" } : undefined}
                                className={`sully-chat-message-avatar-img w-full h-full ${avatarRadiusClass} object-cover shadow-sm ring-1 ring-black/5 relative z-0`}
                                alt="avatar"
                                loading="lazy"
                                decoding="async"
                            />
                            {styleConfig.avatarDecoration && (
                                <ChatTokenImg
                                    value={styleConfig.avatarDecoration}
                                    className="sully-chat-avatar-frame absolute pointer-events-none z-10 max-w-none"
                                    style={avatarDecorationImageStyle(styleConfig, avatarSizePx)}
                                />
                            )}
                        </>
                    )}
                </Wrap>
                {hasCaption && <ChatAvatarTimestamp timestamp={m.timestamp} hover={showTimestamp === 'hover'} />}
            </>
        );
    };

    // Secrets are revealed on entering the home, or inspected in history management.
    if (m.type === 'secret_note') return null;
    if (m.type === 'friend_feed_card' && m.metadata?.friendFeedComment) {
        return <div className={`w-full relative ${selectionMode ? 'pl-8' : ''}`} {...interactionProps}>
            {selectionMode && <button type="button" aria-label="选择好友圈记录" aria-pressed={isSelected}
                data-selected={isSelected || undefined} className="absolute left-1 top-2 text-xs sully-chat-selection-check" onClick={event => {event.stopPropagation(); onToggleSelect(m.id);}}>
                {isSelected ? '☑' : '□'}
            </button>}
            <FriendFeedNote note={m.metadata.friendFeedComment}/>
        </div>;
    }

    // --- SYSTEM MESSAGE RENDERING ---
    if (isSystem) {
        const isCallSummary = m.metadata?.source === 'call-end-popup';

        // Guidebook end card — rendered as pretty card, not ugly system pill
        if (m.type === 'score_card') {
            let scoreData: any = null;
            try { scoreData = m.metadata?.scoreCard || JSON.parse(m.content); } catch {}
            if (scoreData?.type === 'lifesim_reset_card') {
                return (
                    <div className={`flex items-center w-full ${selectionMode ? 'pl-8' : ''} animate-fade-in relative transition-[padding] duration-300`}>
                        {selectionMode && (
                            <div className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer z-20" onClick={() => onToggleSelect(m.id)}>
                                <div data-selected={isSelected || undefined} className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-primary-fill border-primary-fill' : 'border-slate-300 bg-white/80'} sully-chat-selection-check`}>
                                    {isSelected && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                                </div>
                            </div>
                        )}
                        <div className="w-full px-4 my-3" {...interactionProps}>
                            <div className="mx-auto w-72">
                                <LifeSimResetCardView card={scoreData} />
                            </div>
                        </div>
                    </div>
                );
            }
            if (scoreData?.type === 'diary_card') {
                const dateParts = (scoreData.date || '').split('-');
                const monthDay = dateParts.length === 3 ? `${dateParts[1]}/${dateParts[2]}` : (scoreData.date || '');
                const year = dateParts[0] || '';
                const userText = (scoreData.userText || '').trim();
                const charText = (scoreData.charText || '').trim();
                const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n) + '…' : s);
                return (
                    <div className={`flex items-center w-full ${selectionMode ? 'pl-8' : ''} animate-fade-in relative transition-[padding] duration-300`}>
                        {selectionMode && (
                            <div className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer z-20" onClick={() => onToggleSelect(m.id)}>
                                <div data-selected={isSelected || undefined} className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-primary-fill border-primary-fill' : 'border-slate-300 bg-white/80'} sully-chat-selection-check`}>
                                    {isSelected && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                                </div>
                            </div>
                        )}
                        <div className="w-full px-4 my-3" {...interactionProps}>
                            <div className="sully-chat-card-face w-72 mx-auto rounded-2xl overflow-hidden shadow-md" style={{ border: '1.5px solid rgba(217,180,120,0.35)', background: 'linear-gradient(180deg, #fff9ec 0%, #fffdf6 35%, #fdf2dc 100%)' }}>
                                {/* Header — date stamp + char avatar */}
                                <div className="px-4 pt-3 pb-2.5 flex items-center gap-2.5 sully-chat-card-header" style={{ borderBottom: '1px dashed rgba(200,160,100,0.3)', background: 'linear-gradient(135deg, rgba(245,210,150,0.25), rgba(240,195,130,0.15))' }}>
                                    {scoreData.charAvatar ? (
                                        <TokenImg value={scoreData.charAvatar} className="w-9 h-9 rounded-xl object-cover shadow-sm shrink-0 sully-chat-card-avatar" style={{ boxShadow: '0 0 0 2px rgba(220,180,110,0.5)' }} />
                                    ) : (
                                        <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0 sully-chat-card-avatar" style={{ background: 'linear-gradient(135deg, #d4a55a, #b8843a)' }}>{scoreData.charName?.[0] || '?'}</div>
                                    )}
                                    <div className="flex-1 min-w-0">
                                        <div className="text-[9px] font-bold tracking-widest uppercase sully-chat-card-label" style={{ color: '#a07840' }}>Exchange Diary · 交换日记</div>
                                        <div className="text-xs font-bold truncate sully-chat-card-title" style={{ color: '#5c3e1a' }}>与 {scoreData.charName} · {scoreData.date}</div>
                                    </div>
                                    <div className="shrink-0 text-right leading-none sully-chat-card-time">
                                        <div className="text-[8px] font-mono opacity-60" style={{ color: '#8a6230' }}>{year}</div>
                                        <div className="text-base font-black font-mono" style={{ color: '#7a4e1a' }}>{monthDay}</div>
                                    </div>
                                </div>

                                {/* User page */}
                                <div className="px-4 pt-3 pb-2 sully-chat-card-item">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="text-[9px] font-bold tracking-widest uppercase sully-chat-card-subtitle" style={{ color: '#a07840' }}>● {scoreData.userName || '我'} 写道</span>
                                        {scoreData.userPaperName && <span className="text-[8px] font-mono opacity-50 sully-chat-card-note" style={{ color: '#a07840' }}>{scoreData.userPaperName}</span>}
                                    </div>
                                    <div className="rounded-xl px-3 py-2.5 text-[11px] leading-relaxed whitespace-pre-wrap sully-chat-card-desc" style={{ background: 'rgba(255,253,245,0.85)', border: '1px solid rgba(217,180,120,0.25)', color: '#4a3520', fontFamily: 'ui-serif, Georgia, serif' }}>
                                        {userText ? truncate(userText, 160) : <span className="opacity-40 italic">(空白页)</span>}
                                    </div>
                                </div>

                                {/* Char page */}
                                <div className="px-4 pb-3 pt-1.5 sully-chat-card-item">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <span className="text-[9px] font-bold tracking-widest uppercase sully-chat-card-subtitle" style={{ color: '#a07840' }}>● {scoreData.charName} 回道</span>
                                        {scoreData.charPaperName && <span className="text-[8px] font-mono opacity-50 sully-chat-card-note" style={{ color: '#a07840' }}>{scoreData.charPaperName}</span>}
                                    </div>
                                    <div className="rounded-xl px-3 py-2.5 text-[11px] leading-relaxed whitespace-pre-wrap sully-chat-card-desc" style={{ background: 'linear-gradient(135deg, rgba(255,245,220,0.85), rgba(255,238,200,0.7))', border: '1px solid rgba(217,180,120,0.3)', color: '#4a3520', fontFamily: 'ui-serif, Georgia, serif' }}>
                                        {charText ? truncate(charText, 200) : <span className="opacity-40 italic">(空白页)</span>}
                                    </div>
                                </div>

                                {/* Footer */}
                                <div className="px-4 py-2 flex items-center justify-between sully-chat-card-footer" style={{ borderTop: '1px dashed rgba(200,160,100,0.25)', background: 'linear-gradient(135deg, rgba(245,210,150,0.12), rgba(240,195,130,0.06))' }}>
                                    <span className="text-[9px] sully-chat-card-note" style={{ color: '#b89060' }}>
                                        {(scoreData.userStickerCount || 0) + (scoreData.charStickerCount || 0) > 0
                                            ? `贴了 ${(scoreData.userStickerCount || 0) + (scoreData.charStickerCount || 0)} 张贴纸`
                                            : '今天的纸面很干净'}
                                    </span>
                                    <span className="text-[9px] font-bold sully-chat-card-source" style={{ color: '#a07840' }}>交换日记 ✿</span>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            }
            if (scoreData?.type === 'guidebook_card') {
                const diff = (scoreData.finalAffinity ?? 0) - (scoreData.initialAffinity ?? 0);
                const isPositive = diff > 0;
                return (
                    <div className={`flex items-center w-full ${selectionMode ? 'pl-8' : ''} animate-fade-in relative transition-[padding] duration-300`}>
                        {selectionMode && (
                            <div className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer z-20" onClick={() => onToggleSelect(m.id)}>
                                <div data-selected={isSelected || undefined} className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-primary-fill border-primary-fill' : 'border-slate-300 bg-white/80'} sully-chat-selection-check`}>
                                    {isSelected && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                                </div>
                            </div>
                        )}
                        <div className="w-full px-4 my-3" {...interactionProps}>
                            <div className="sully-chat-card-face w-72 mx-auto rounded-2xl overflow-hidden shadow-md" style={{ border: '1.5px solid rgba(200,185,190,0.4)', background: 'linear-gradient(180deg, #f0ebe8 0%, #fff 25%, #ece6e9 100%)' }}>
                                {/* Header */}
                                <div className="px-4 pt-3 pb-2 flex items-center gap-2.5 sully-chat-card-header" style={{ borderBottom: '1px solid rgba(200,185,190,0.2)', background: 'linear-gradient(135deg, rgba(200,185,190,0.2), rgba(190,175,195,0.15))' }}>
                                    {scoreData.charAvatar ? (
                                        <TokenImg value={scoreData.charAvatar} className="w-9 h-9 rounded-xl object-cover shadow-sm shrink-0 sully-chat-card-avatar" style={{ boxShadow: '0 0 0 2px rgba(180,165,170,0.4)' }} />
                                    ) : (
                                        <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0 sully-chat-card-avatar" style={{ background: 'linear-gradient(135deg, #b8909a, #a07880)' }}>{scoreData.charName?.[0] || '?'}</div>
                                    )}
                                    <div className="flex-1 min-w-0">
                                        <div className="text-[9px] font-bold tracking-widest uppercase sully-chat-card-label" style={{ color: '#9b8a8e' }}>攻略本 · 结算报告</div>
                                        <div className="text-xs font-bold truncate sully-chat-card-title" style={{ color: '#5a4a50' }}>「{scoreData.title}」</div>
                                    </div>
                                    <div className={`text-lg font-black shrink-0 ${isPositive ? 'text-emerald-500' : diff < 0 ? 'text-red-400' : 'text-slate-400'} sully-chat-card-value`}>
                                        {isPositive ? '+' : ''}{diff}
                                    </div>
                                </div>
                                {/* Body */}
                                <div className="px-4 py-3 space-y-2.5 sully-chat-card-body">
                                    <div className="flex items-center gap-2">
                                        <span className="text-[9px] font-bold shrink-0 sully-chat-card-label" style={{ color: '#9b8a8e' }}>好感度</span>
                                        <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(230,220,225,0.6)' }}>
                                            <div className="sully-chat-meter-fill h-full rounded-full" style={{ width: `${Math.min(Math.max((scoreData.finalAffinity + 100) / 200 * 100, 2), 100)}%`, background: isPositive ? 'linear-gradient(90deg, #c9b1bd, #b8909a)' : 'linear-gradient(90deg, #c8a0a8, #b87880)' }} />
                                        </div>
                                        <span className="text-[9px] font-mono font-bold shrink-0 sully-chat-card-value" style={{ color: '#8b7a7e' }}>{scoreData.finalAffinity}</span>
                                    </div>
                                    {scoreData.charVerdict && (
                                        <div className="text-xs leading-relaxed italic sully-chat-card-quote" style={{ color: '#5a4a50' }}>"{scoreData.charVerdict}"</div>
                                    )}
                                    {scoreData.charNewInsight && (
                                        <div className="rounded-xl px-3 py-2 sully-chat-card-item" style={{ background: 'linear-gradient(135deg, rgba(215,230,248,0.6), rgba(200,220,245,0.45))', border: '1px solid rgba(150,185,225,0.35)' }}>
                                            <div className="text-[9px] font-bold mb-1 sully-chat-card-label" style={{ color: '#4a6a92' }}>◆ 这局游戏让我发现的你</div>
                                            <div className="text-xs leading-relaxed italic sully-chat-card-desc" style={{ color: '#2a4a68' }}>{scoreData.charNewInsight}</div>
                                        </div>
                                    )}
                                    <div className="flex items-center justify-between pt-1 sully-chat-card-footer" style={{ borderTop: '1px solid rgba(200,185,190,0.15)' }}>
                                        <span className="text-[9px] sully-chat-card-value" style={{ color: '#c0b0b5' }}>{scoreData.rounds} 回合</span>
                                        <span className="text-[9px] font-bold sully-chat-card-source" style={{ color: '#9b8a8e' }}>攻略本 ♥</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            }
        }

        // Clean up text: remove [System:] or [系统:] prefix for display
        const displayText = m.content.replace(/^\[(System|系统|System Log|系统记录)\s*[:：]?\s*/i, '').replace(/\]$/, '').trim();

        if (isCallSummary) {
            const durationSec = Math.max(1, Number(m.metadata?.durationSec || 0));
            const turnCount = Math.max(1, Number(m.metadata?.turnCount || 1));
            const durationText = `${String(Math.floor(durationSec / 60)).padStart(2, '0')}:${String(durationSec % 60).padStart(2, '0')}`;
            const callMemo = String(m.metadata?.keepsakeLine || `“今天这通电话，我会记很久。” —— ${m.metadata?.characterName || charName}`);
            const memoTitle = m.metadata?.characterName || charName;
            const memoAvatar = m.metadata?.characterAvatar || charAvatar;
            const timeHint = durationSec <= 240 ? '差不多是一杯咖啡的时间' : '像听完一首喜欢的歌再多一点';

            return (
                <div className={`flex items-center w-full ${selectionMode ? 'pl-8' : ''} animate-fade-in relative transition-[padding] duration-300`}>
                    {selectionMode && (
                        <div className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer z-20" onClick={() => onToggleSelect(m.id)}>
                            <div data-selected={isSelected || undefined} className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-primary-fill border-primary-fill' : 'border-slate-300 bg-white/80'} sully-chat-selection-check`}>
                                {isSelected && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                            </div>
                        </div>
                    )}
                    <div className="w-full px-5 my-3 sully-chat-call-card" data-card-kind="call_card" data-role={m.role} {...interactionProps}>
                        <div className="sully-chat-card-face rounded-3xl bg-gradient-to-br from-slate-50 to-slate-100/80 border border-slate-200/50 p-4 shadow-sm">
                            <div className="flex items-center gap-3 sully-chat-card-header">
                                <TokenImg value={memoAvatar} alt={memoTitle} className="h-9 w-9 rounded-full object-cover ring-1 ring-slate-200/80 sully-chat-card-avatar" loading="lazy" decoding="async" />
                                <div className="min-w-0 flex-1">
                                    <div className="text-sm font-medium text-slate-600 truncate sully-chat-card-title">和 {memoTitle} 通了电话</div>
                                    <div className="text-xs text-slate-400 mt-0.5 sully-chat-card-subtitle">{durationText} · {turnCount}轮对话</div>
                                </div>
                            </div>
                            <div className="mt-3 rounded-2xl bg-white/70 border border-slate-100 px-3.5 py-2.5 text-[13px] italic leading-relaxed text-slate-500 sully-chat-card-quote">
                                {callMemo}
                            </div>
                        </div>
                    </div>
                </div>
            );
        }

        return (
            <div className={`flex items-center w-full ${selectionMode ? 'pl-8' : ''} animate-fade-in relative transition-[padding] duration-300`}>
                {selectionMode && (
                    <div className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer z-20" onClick={() => onToggleSelect(m.id)}>
                        <div data-selected={isSelected || undefined} className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-primary-fill border-primary-fill' : 'border-slate-300 bg-white/80'} sully-chat-selection-check`}>
                            {isSelected && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                        </div>
                    </div>
                )}
                <div className="flex justify-center my-6 px-10 w-full" {...interactionProps}>
                    <div className="sully-chat-system-notice flex items-center gap-1.5 bg-white/60 bg-slate-200/40 backdrop-blur-md text-slate-500 px-3 py-1 rounded-full shadow-sm border border-slate-200/70 border-white/20 select-none cursor-pointer active:scale-95 transition-transform">
                        {/* Optional Icon based on content */}
                        <img src={displayText.includes('任务') ? twemojiUrl('2728') :
                        displayText.includes('纪念日') || displayText.includes('Event') ? twemojiUrl('1f4c5') :
                        displayText.includes('转账') ? twemojiUrl('1f4b0') : twemojiUrl('1f514')} alt="" className="w-4 h-4" />
                        <span className="text-[10px] font-medium tracking-wide">{displayText}</span>
                    </div>
                </div>
            </div>
        );
    }

    if (m.type === 'interaction') {
        return (
            <>
                {timeDividerNode}
                <div className={`flex flex-col items-center ${marginBottom} w-full animate-fade-in relative transition-[padding] duration-300 ${selectionMode ? 'pl-8' : ''}`}>
                    {selectionMode && (
                        <div className="absolute left-2 top-1/2 -translate-y-1/2 cursor-pointer z-20" onClick={() => onToggleSelect(m.id)}>
                            <div data-selected={isSelected || undefined} className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-primary-fill border-primary-fill' : 'border-slate-300 bg-white/80'} sully-chat-selection-check`}>
                                {isSelected && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                            </div>
                        </div>
                    )}
                    {timestampPosition === 'below' && showTimestamp !== 'never' && (
                        <div className={`sully-chat-timestamp text-[10px] text-slate-400 mb-1 opacity-70 ${showTimestamp === 'hover' ? 'opacity-0 hover:opacity-100 transition-opacity' : ''}`}>{formatTime(m.timestamp)}</div>
                    )}
                    <div className="group relative cursor-pointer active:scale-95 transition-transform" {...interactionProps}>
                            <div className="sully-chat-poke text-[11px] text-slate-500 bg-white/60 bg-slate-200/50 backdrop-blur-sm px-4 py-1.5 rounded-full flex items-center gap-1.5 border border-slate-200/70 border-white/40 shadow-sm select-none">
                            <img src={twemojiUrl('1f449')} alt="poke" className="w-4 h-4 group-hover:animate-bounce" />
                            <span className="font-medium opacity-80">{isUser ? '你' : charName}</span>
                            <span className="opacity-60">戳了戳</span>
                            <span className="font-medium opacity-80">{isUser ? charName : '你'}</span>
                        </div>
                    </div>
                </div>
            </>
        );
    }

    // HTML 卡片（280px 定宽模块）默认位置就是"视觉居中"的约定：包装层打上 sully-html-wrap，
    // 让「聊天细节微调」的贴边/缩进规则 :not() 绕开它——美化怎么开卡片都不挪窝。
    const isHtmlCard = m.type === 'html_card';
    // 音乐卡片（一起听 / 收歌单）与 HTML 卡片同为定宽模块，跟随同一套 chatModuleAlign 约定。
    // 条件与下方渲染分支一致：没有 song 元数据会落回普通气泡，不按模块排版。
    const isMusicCard = m.type === 'music_card' && !!m.metadata?.song;
    const isModuleCard = isHtmlCard || isMusicCard;
    // 聊天细节微调 chatModuleAlign：HTML 卡片 / 心象卡片 / 音乐卡片默认水平居中，'anchor' 才贴气泡列。
    // 心象居中时抽出到气泡行上方的独立行（不带 .group 类，注入的钉位 CSS 自然不命中）。
    const centerModules = moduleAlign !== 'anchor';
    // 心象卡片（思考链）：默认渲染在气泡包装层内、气泡上方；居中模式挪到独立行。
    const thinkingChainNode = !isUser && m.metadata?.thinkingChain ? (
        <div className={`relative w-full ${selectionMode ? 'pl-7' : ''}`}>
            {selectionMode && onToggleThinkingSelect && (
                <div
                    className="absolute left-0 top-3 cursor-pointer z-20 pointer-events-auto"
                    onClick={(e) => { e.stopPropagation(); onToggleThinkingSelect(m.id); }}
                >
                    <div data-selected={isThinkingSelected || undefined} className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isThinkingSelected ? 'bg-primary-fill border-primary-fill' : 'border-slate-300 bg-white/80'} sully-chat-selection-check`}>
                        {isThinkingSelected && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                    </div>
                </div>
            )}
            <div className={selectionMode ? 'pointer-events-none' : ''}>
                <ThinkingChainBlock
                    chain={String(m.metadata!.thinkingChain)}
                    initiallyExpanded={previewExpanded}
                    styleId={thinkingChainOptions?.styleId}
                    customColors={thinkingChainOptions?.customColors}
                    onOpenSettings={thinkingChainOptions?.onOpenSettings}
                    translation={m.metadata?.thinkingChainTranslation}
                    messageId={m.id}
                    onTranslate={thinkingChainOptions?.onTranslate ? signal => thinkingChainOptions.onTranslate!(m, signal) : undefined}
                />
            </div>
        </div>
    ) : null;
    const senderNameAbovePsyche = !!(senderName && !isUser && isFirstInGroup && centerModules && thinkingChainNode);
    const commonLayout = (content: React.ReactNode, constrainWidth = false) => (
        <>
            {timeDividerNode}
            {/* 群聊：心象卡单独占一行时，发言人名跟到卡片上方，不然名字夹在卡片和气泡中间，看不出卡片是谁的 */}
            {senderNameAbovePsyche && (
                <div className="px-3"><span className="sully-chat-message-sender block text-[10px] text-slate-400 ml-[52px] mb-1">{senderName}</span></div>
            )}
            {centerModules && thinkingChainNode && (
                <div className="sully-chat-psyche-row px-3 flex justify-center">
                    <div className="w-[72%] max-w-[72%]">{thinkingChainNode}</div>
                </div>
            )}
            <div data-selecting={selectionMode || undefined} className={[
                themeScopeClass,
                'sully-chat-message',
                isUser
                    ? 'sully-chat-message-user justify-end'
                    : `sully-chat-message-ai ${isModuleCard && centerModules ? 'justify-center' : 'justify-start'}`,
                isFirstInGroup ? 'sully-chat-message-group-first' : '',
                isLastInGroup ? 'sully-chat-message-group-last' : '',
                isModuleCard ? 'sully-chat-message-module' : '',
                `flex items-end ${marginBottom} px-3 group select-none relative transition-[padding] duration-300`,
                selectionMode ? 'pl-12' : '',
            ].filter(Boolean).join(' ')}
            style={{
                ...(locationPinCharId ? { marginBottom: 18 } : {}),
                '--sully-chat-message-avatar-size': `${avatarSizePx}px`,
                '--sully-chat-avatar-time-space': showAvatarTime ? `${AVATAR_TIMESTAMP_HEIGHT}px` : undefined,
                minHeight: showAvatarTime && shouldShowAvatar && !isModuleCard && avatarPlacement === 'beside' ? avatarSizePx + AVATAR_TIMESTAMP_HEIGHT : undefined,
            } as React.CSSProperties}>
                {selectionMode && (
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 cursor-pointer z-20" onClick={() => onToggleSelect(m.id)}>
                        <div data-selected={isSelected || undefined} className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${isSelected ? 'bg-primary-fill border-primary-fill' : 'border-slate-300 bg-white/80'} sully-chat-selection-check`}>
                            {isSelected && <svg className="w-3 h-3 text-on-primary" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                        </div>
                    </div>
                )}

                {/* 白框布局钩子：组首额外挂一份默认隐藏的头像；显示它即可做“每轮一次、头像在气泡上方”。 */}
                {isFirstInGroup && !isModuleCard && (
                    <div className={`sully-chat-turn-avatar-slot hidden absolute top-0 z-0 ${isUser ? 'right-3' : (selectionMode ? 'left-14' : 'left-3')}`}>
                        {renderAvatar(isUser ? userAvatar : charAvatar, true)}
                    </div>
                )}

                {/* HTML / 音乐卡片是独立模块，不继承普通消息外壳的角色头像。卡片内部自己的头像不受影响。 */}
                {!isUser && !isModuleCard && (
                    <div className={`sully-chat-message-avatar-slot absolute bottom-0 z-0 ${selectionMode ? 'left-14' : 'left-3'} transition-[left] duration-300`}>
                        {renderAvatar(charAvatar)}
                    </div>
                )}

                {/*
                    UPDATED: Limit bubble max-width to 72% for better spacing.
                    Added min-w-0 to prevent flexbox overflow issues.
                    Added explicit margins to clear absolute avatars.
                */}
                <div className={`sully-chat-message-content relative min-w-0 ${isModuleCard && centerModules ? 'w-fit max-w-full mx-auto' : `max-w-[72%] ${!isUser ? 'ml-12' : 'mr-12'}`} ${isModuleCard ? 'sully-html-wrap' : ''}`}>
                    <div
                        aria-hidden="true"
                        className={`absolute -right-10 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center pointer-events-none transition-all duration-150 ${isReplyReady ? 'bg-indigo-500 text-white shadow-md shadow-indigo-200' : 'bg-white/90 text-slate-400 shadow-sm'}`}
                        style={{
                            opacity: Math.min(1, Math.abs(replyOffset) / 36),
                            transform: replyOffset !== 0 ? `translateY(-50%) scale(${isReplyReady ? 1 : 0.86})` : undefined,
                        }}
                    >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                            <path d="M9 17 4 12l5-5" />
                            <path d="M4 12h10a6 6 0 0 1 6 6v1" />
                        </svg>
                    </div>
                    <div
                        className={`relative flex flex-col ${isModuleCard && centerModules ? 'items-center' : (isUser ? 'items-end' : 'items-start')} min-w-0`}
                        style={{
                            transform: replyOffset !== 0 ? `translateX(${replyOffset}px)` : undefined,
                            transition: isReplyGestureActive ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                            touchAction: 'pan-y',
                            userSelect: 'none',
                            WebkitUserSelect: 'none',
                            WebkitTouchCallout: 'none',
                        } as React.CSSProperties}
                        {...interactionProps}
                    >
                    {senderName && !isUser && isFirstInGroup && !senderNameAbovePsyche && (
                        <span className="sully-chat-message-sender text-[10px] text-slate-400 ml-1 mb-1">{senderName}</span>
                    )}
                    {!centerModules && thinkingChainNode}
                    <div className={selectionMode ? 'pointer-events-none' : ''} style={constrainWidth ? { maxWidth: '100%' } : undefined}>
                        {<ChatCardSurface message={m}>{content}</ChatCardSurface>}
                    </div>
                    {/* 工具胶囊放在气泡列的正常文档流里，气泡下方的时间（absolute top-full）会自动排到它下面，两者不会叠在一起。 */}
                    {toolTrace && (
                        <div className="sully-chat-tool-trace mt-1 inline-flex max-w-full items-start gap-1 rounded-xl border border-slate-200/70 bg-white/80 px-2 py-0.5 text-[10.5px] font-medium leading-snug text-slate-500 shadow-sm select-none">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-px h-3 w-3 shrink-0" aria-hidden="true">
                                <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
                            </svg>
                            <span className="min-w-0 break-words">调用了工具：{toolTrace}</span>
                        </div>
                    )}
                    {/* 这一轮最后那次输出被输出上限截断（见 utils/outputLimit.ts）。多选时同工具胶囊一样让位。 */}
                    {!isUser && m.type === 'text' && onPlayVoice && !selectionMode && <VoiceTranslationStatus messageId={m.id} onRetry={voiceData?.url ? undefined : () => onPlayVoice(m.id)} />}
                    {m.metadata?.outputLimitTruncated === true && !selectionMode && <OutputLimitNote hint={outputLimitTruncatedHint()} />}
                    {/* 自定义 App 写进私聊的消息，入口登记了 openButton 才画（docs/custom-apps.md「写入」）。界面按钮，不是正文；多选时让位。 */}
                    {!selectionMode && isCustomAppMessage(m) && m.metadata?.initiatedBy && <CustomAppChatOpenButton origin={m.metadata.initiatedBy} />}
                    {(showSendProgress || showBelowTimestamp) && (
                        <div className={`sully-chat-timestamp-slot absolute top-full ${isUser ? 'right-0' : 'left-0'} mt-0.5 px-1 flex items-center gap-1 text-[9px] text-slate-400/80 font-medium whitespace-nowrap pointer-events-none`}>
                            {showSendProgress && <ChatSendProgress phase={sendPhase!} />}
                            {showBelowTimestamp && (
                                <span className={`sully-chat-timestamp ${showTimestamp === 'hover' ? 'opacity-0 group-hover:opacity-100 transition-opacity' : ''}`}>
                                    {formatTime(m.timestamp)}
                                </span>
                            )}
                        </div>
                    )}
                    </div>
                </div>

                {/* 用户侧若存在导入/历史模块卡，也保持同一条“卡片不带消息外侧头像”规则。 */}
                {isUser && !isModuleCard && (
                    <div className={`sully-chat-message-avatar-slot absolute right-3 bottom-0 z-0 transition-[left] duration-300`}>
                        {renderAvatar(userAvatar)}
                        {locationPinCharId && <ChatLocationPin charId={locationPinCharId} />}
                    </div>
                )}
            </div>
        </>
    );

    const customBody = renderCustomBody?.(m, { selectionMode });
    if (customBody !== undefined) return commonLayout(customBody);

    // [New] Social Card Rendering
    // --- Chat Forward Card ---
    if (m.type === 'chat_forward') {
        let forwardData: any = null;
        try { forwardData = JSON.parse(m.content); } catch {}
        if (forwardData) {
            return <ForwardCard forwardData={forwardData} commonLayout={commonLayout} interactionProps={interactionProps} selectionMode={selectionMode} />;
        }
    }

    // --- Music Card Rendering (一起听 / 加入歌单) ---
    if (m.type === 'sully_help_card' && m.role === 'assistant' && m.charId === BUILTIN_SULLY_ID) {
        return commonLayout(<SullyHelpCard />);
    }

    if (m.type === 'music_card' && m.metadata?.song) {
        const song = m.metadata.song as { songId: number; name: string; artists: string; albumPic: string };
        const intent = (m.metadata.intent || 'join') as 'join' | 'add' | 'join_and_add';
        const isTogether = intent === 'join' || intent === 'join_and_add';
        const addedTo = m.metadata.addedToPlaylistTitle as string | undefined;

        // 头像渲染：有图用图，无图显姓名首字
        const renderAvatar = (src: string | undefined, name: string, ring: string) => (
            <div
                className="relative shrink-0 rounded-full overflow-hidden sully-chat-card-avatar"
                style={{
                    width: 32, height: 32,
                    boxShadow: `0 0 0 2px #fff, 0 0 0 3.5px ${ring}, 0 2px 6px ${ring}66`,
                }}
            >
                {src ? (
                    <TokenImg value={src} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer"
                        onError={(e: any) => {
                            const img = e.target;
                            const p = img.parentElement;
                            if (!p || p.querySelector('.ava-fallback')) return;
                            img.style.display = 'none';
                            const fb = document.createElement('div');
                            fb.className = 'ava-fallback w-full h-full flex items-center justify-center text-white text-xs font-semibold';
                            fb.style.background = `linear-gradient(135deg, ${ring}, #c3b2ff)`;
                            fb.textContent = (name || '·').slice(0, 1);
                            p.appendChild(fb);
                        }}
                    />
                ) : (
                    <div className="w-full h-full flex items-center justify-center text-white text-xs font-semibold"
                        style={{ background: `linear-gradient(135deg, ${ring}, #c3b2ff)` }}>
                        {(name || '·').slice(0, 1)}
                    </div>
                )}
            </div>
        );

        return commonLayout(
            <div className="sully-chat-card-face w-64 rounded-2xl overflow-hidden shadow-sm border cursor-pointer active:opacity-90 transition-opacity"
                style={{
                    borderColor: '#f3d9e6',
                    background: 'linear-gradient(135deg, #fff2f7 0%, #f5edff 55%, #eaf1ff 100%)',
                }}>

                {/* 一起听 · 居中双头像头图（仅 join / join_and_add 显示）*/}
                {isTogether && (
                    <div className="relative px-3 pt-3 pb-2 overflow-hidden sully-chat-card-header">
                        {/* 粉紫光晕背景 */}
                        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-70"
                            style={{
                                background: `radial-gradient(ellipse at 30% 50%, rgba(255,170,200,0.32) 0%, transparent 52%),
                                             radial-gradient(ellipse at 70% 50%, rgba(195,178,255,0.32) 0%, transparent 55%)`,
                            }} />
                        {/* 居中：用户头像 · ♥ · 角色头像 */}
                        <div className="relative flex items-center justify-center gap-2">
                            {renderAvatar(userAvatar, '你', '#ffb5cf')}
                            <svg width="16" height="15" viewBox="0 0 24 22" fill="none"
                                className="animate-pulse sully-chat-card-icon"
                                style={{ color: '#ff7fae', filter: 'drop-shadow(0 0 5px rgba(255,127,174,0.55))' }}>
                                <path d="M12 21s-8-5.3-8-11.5C4 6 6.5 3.5 9.5 3.5c1.6 0 3 .8 2.5 2.2C11.5 4.3 12.9 3.5 14.5 3.5 17.5 3.5 20 6 20 9.5 20 15.7 12 21 12 21z"
                                    fill="currentColor" />
                            </svg>
                            {renderAvatar(charAvatar, charName, '#c3b2ff')}
                        </div>
                        {/* 标签 */}
                        <div className="relative mt-1.5 text-center text-[9px] tracking-[0.3em] uppercase font-semibold sully-chat-card-label"
                            style={{ color: '#9c6fc2', opacity: 0.8 }}>
                            Listening Together
                        </div>
                        <div className="relative mt-0.5 text-center text-[11px] sully-chat-card-desc"
                            style={{ color: '#5a49a8', fontFamily: `'Noto Serif','Georgia',serif` }}>
                            <span className="font-medium">你</span>
                            <span className="mx-1.5 opacity-50">×</span>
                            <span className="font-medium">{charName || 'Ta'}</span>
                            {intent === 'join_and_add' && (
                                <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded-full align-middle sully-chat-card-badge"
                                    style={{ background: 'rgba(195,178,255,0.3)', color: '#7a5db0', border: '1px solid rgba(195,178,255,0.5)' }}>
                                    + 歌单
                                </span>
                            )}
                        </div>
                    </div>
                )}

                {/* Cover */}
                <div className="sully-chat-card-banner relative w-full h-28 overflow-hidden">
                    {song.albumPic ? (
                        <TokenImg
                            value={song.albumPic}
                            alt=""
                            className="w-full h-full object-cover sully-chat-card-cover"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(e: any) => {
                                const img = e.target;
                                const container = img.parentElement;
                                if (!container) return;
                                img.style.display = 'none';
                                if (container.querySelector('.music-cover-fallback')) return;
                                const fallback = document.createElement('div');
                                fallback.className = 'music-cover-fallback w-full h-full flex items-center justify-center sully-chat-card-cover';
                                fallback.style.background = 'linear-gradient(135deg, #8b7ab8 0%, #6b95c7 100%)';
                                fallback.innerHTML = `<div style="color:rgba(255,255,255,0.9);font-size:24px;">♪</div>`;
                                container.appendChild(fallback);
                            }}
                        />
                    ) : (
                        <div className="w-full h-full flex items-center justify-center sully-chat-card-cover"
                            style={{ background: 'linear-gradient(135deg, #8b7ab8 0%, #6b95c7 100%)' }}>
                            <span style={{ color: 'rgba(255,255,255,0.9)', fontSize: '28px' }}>♪</span>
                        </div>
                    )}
                    {/* 纯"收入歌单"保留角标；一起听意图已在头部表达，不再重复 */}
                    {!isTogether && (
                        <div className="absolute top-2 right-2 px-1.5 py-0.5 rounded-full backdrop-blur-sm text-[9px] font-medium sully-chat-card-badge"
                            style={{ background: 'rgba(255,255,255,0.85)', color: '#5a49a8' }}>
                            📌 收入歌单
                        </div>
                    )}
                </div>
                <div className="p-3 sully-chat-card-body">
                    <div className="font-bold text-sm line-clamp-1 leading-snug sully-chat-card-title"
                        style={{ color: '#2a1f4d', fontFamily: `'Noto Serif','Georgia',serif` }}>
                        {song.name || '未命名'}
                    </div>
                    <div className="text-[10px] mt-0.5 truncate sully-chat-card-subtitle" style={{ color: '#6b5b8f' }}>
                        {song.artists || '—'}
                    </div>
                    {addedTo && (
                        <div className="text-[9px] mt-1.5 italic sully-chat-card-note" style={{ color: '#5a49a8' }}>
                            已加入《{addedTo}》
                        </div>
                    )}
                    <div className="mt-2 pt-1.5 flex items-center gap-1 text-[9px] border-t sully-chat-card-footer" style={{ color: '#a89bc5', borderColor: '#e0d9f0' }}>
                        <span className="sully-chat-card-source" style={{ color: '#5a49a8', fontWeight: 600 }}>Shizuku Music</span>
                        <span>·</span>
                        <span>{isUser ? '分享' : '互动'}</span>
                    </div>
                </div>
            </div>
        );
    }

    // --- XHS Card Rendering (小红书笔记卡片) ---
    if (m.type === 'xhs_card' && m.metadata?.xhsNote) {
        const note = m.metadata.xhsNote;
        const { detailHint, likes } = getXhsCardDisplay(note, isUser);
        const noteUrl = buildXhsNoteLink(note, /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
            || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const card = (
            // 复制链接用系统的链接菜单：iOS 按住超过约一秒就不允许网页写剪贴板，自己复制不可靠。
            // 消息列关掉了 touch-callout，而 iOS 只看链接元素上的值，写在里面那一行上不起作用；
            // 一直给链接放行又会让整张卡都弹系统菜单、盖住消息长按菜单，所以每次按下时按落点决定。
            <a href={noteUrl} target="_blank" rel="noopener noreferrer"
                onPointerDownCapture={e => e.currentTarget.style.setProperty('-webkit-touch-callout',
                    (e.target as Element).closest('.sully-chat-card-action') ? 'default' : 'none')}
                className="sully-chat-card-face block no-underline w-64 bg-white rounded-xl overflow-hidden shadow-sm border border-slate-100 cursor-pointer active:opacity-90 transition-opacity">
                {/* Cover image */}
                {note.coverUrl ? (
                    <div className="sully-chat-card-media relative w-full h-36 bg-slate-100 overflow-hidden">
                        <img
                            src={note.coverUrl}
                            alt=""
                            className="w-full h-full object-cover sully-chat-card-cover"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            crossOrigin="anonymous"
                            onError={(e: any) => {
                                // 图片加载失败时显示占位图（保持卡片高度）
                                const img = e.target;
                                const container = img.parentElement;
                                if (!container) return;
                                img.style.display = 'none';
                                // 避免重复插入占位
                                if (container.querySelector('.xhs-cover-fallback')) return;
                                const fallback = document.createElement('div');
                                fallback.className = 'xhs-cover-fallback w-full h-full bg-gradient-to-br from-red-50 to-pink-100 flex items-center justify-center sully-chat-card-cover';
                                fallback.innerHTML = `<div class="text-center"><div class="mb-1"><img src="${twemojiUrl('1f4d5')}" alt="" class="w-6 h-6 mx-auto" /></div><div class="text-[10px] text-red-300 font-medium">${note.title ? '封面加载失败' : '小红书笔记'}</div></div>`;
                                container.appendChild(fallback);
                            }}
                        />
                        {note.type === 'video' && (
                            <div className="absolute top-2 right-2 bg-black/50 rounded-full px-1.5 py-0.5 flex items-center gap-0.5 sully-chat-card-badge">
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-white"><path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" /></svg>
                                <span className="text-[9px] text-white font-medium">视频</span>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="sully-chat-card-banner h-14 bg-gradient-to-r from-red-400 to-pink-500 flex items-center justify-center">
                        <span className="text-white/80 text-xs font-medium tracking-wide sully-chat-card-label">小红书笔记</span>
                    </div>
                )}
                <div className="p-3 sully-chat-card-body">
                    {/* Title */}
                    <div className="font-bold text-sm text-slate-800 line-clamp-2 leading-snug mb-1.5 sully-chat-card-title">{note.title || '无标题笔记'}</div>
                    {/* Description */}
                    {note.desc && <p className="text-xs text-slate-500 line-clamp-3 leading-relaxed mb-2 sully-chat-card-desc">{note.desc}</p>}
                    {/* Author + Likes */}
                    {detailHint && <div className="text-xs text-slate-500 sully-chat-card-desc">{detailHint}</div>}
                    {(!detailHint || note.author) && <div className="flex items-center justify-between pt-2 border-t border-slate-50">
                        <div className="flex items-center gap-1.5">
                            <div className="w-4 h-4 rounded-full bg-gradient-to-br from-red-400 to-pink-400 flex items-center justify-center text-[8px] text-white font-bold sully-chat-card-avatar">{(note.author || '?')[0]}</div>
                            <span className="text-[10px] text-slate-500 truncate max-w-[100px] sully-chat-card-subtitle">{note.author || '小红书用户'}</span>
                        </div>
                        {likes !== undefined && <div className="flex items-center gap-1 text-[10px] text-slate-400 sully-chat-card-value">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-red-300"><path d="m9.653 16.915-.005-.003-.019-.01a20.759 20.759 0 0 1-1.162-.682 22.045 22.045 0 0 1-2.582-1.9C4.045 12.733 2 10.352 2 7.5a4.5 4.5 0 0 1 8-2.828A4.5 4.5 0 0 1 18 7.5c0 2.852-2.044 5.233-3.885 6.82a22.049 22.049 0 0 1-3.744 2.582l-.019.01-.005.003h-.002a.723.723 0 0 1-.692 0l-.003-.002Z" /></svg>
                            <span>{likes}</span>
                        </div>}
                    </div>}
                    {/* Footer label */}
                    <div className="mt-2 pt-1.5 flex items-center gap-1 text-[9px] text-slate-300 sully-chat-card-footer">
                        <span className="text-red-400 font-bold sully-chat-card-source">小红书</span> <span>·</span> <span>{note.type === 'video' ? '视频' : '笔记'}{isUser ? '分享' : '推荐'}</span>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-400 sully-chat-card-action"
                        onPointerDown={e => { if (!selectionMode) e.stopPropagation(); }}
                        onContextMenu={e => { if (!selectionMode) e.stopPropagation(); }}>
                        {noteUrl ? '点击查看原帖 · 长按此处复制链接' : '此卡片缺少有效链接，可按标题搜索原帖'}
                    </div>
                </div>
            </a>
        );
        if (!selectionMode && isUser && !m.groupId && noteUrl && note.detailStatus === 'unavailable' && onRetryXhsCard) {
            return commonLayout(<div className="w-64 max-w-full">
                {card}
                <RetryXhsButton onRetry={() => onRetryXhsCard(m)} />
            </div>);
        }
        return commonLayout(card);
    }

    // --- Webpage Share Card (用户分享的网页 / 视频平台链接) ---
    if (m.type === 'webpage_card' && m.metadata?.webpage) {
        const wp = m.metadata.webpage;
        const vd = wp.video; // videoParser 解析路径才有：平台/作者/热度
        let host = (wp.siteName || '').trim();
        try { host = new URL(wp.finalUrl || wp.url).hostname.replace(/^www\./, ''); } catch { /* 用 siteName 兜底 */ }
        const openPage = () => {
            const u = wp.finalUrl || wp.url;
            if (u) window.open(u, '_blank', 'noopener,noreferrer');
        };
        const excerpt = (wp.excerpt || '').trim();
        const vdStats = vd ? [
            vd.playCount ? `▶ ${formatStatCount(vd.playCount)}` : '',
            vd.likeCount ? `♥ ${formatStatCount(vd.likeCount)}` : '',
            vd.commentCount ? `💬 ${formatStatCount(vd.commentCount)}` : '',
        ].filter(Boolean) : [];
        return commonLayout(
            <div
                onClick={openPage}
                className="sully-chat-card-face w-64 bg-white rounded-2xl overflow-hidden border border-slate-200/80 shadow-[0_2px_10px_rgba(0,0,0,0.05)] cursor-pointer active:opacity-90 transition-opacity">
                {/* 封面图（og:image / 正文首图 / 视频封面），加载失败自动隐藏 */}
                {wp.image && (
                    <div className="sully-chat-card-media relative w-full h-32 bg-slate-100 overflow-hidden">
                        <img
                            src={wp.image}
                            alt=""
                            className="w-full h-full object-cover sully-chat-card-cover"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(e: any) => { const c = e.target?.parentElement; if (c) c.style.display = 'none'; }}
                        />
                        {/* 视频分享：封面加播放角标；图集显示张数 */}
                        {vd && vd.contentType !== 'image' && (
                            <span className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                <span className="w-10 h-10 rounded-full bg-black/40 backdrop-blur-[2px] flex items-center justify-center sully-chat-card-icon">
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-5 h-5 text-white translate-x-[1px]"><path d="M6.3 2.84A1.5 1.5 0 0 0 4 4.11v11.78a1.5 1.5 0 0 0 2.3 1.27l9.34-5.89a1.5 1.5 0 0 0 0-2.54L6.3 2.84Z" /></svg>
                                </span>
                            </span>
                        )}
                        {vd && vd.contentType === 'image' && !!vd.imageCount && (
                            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/45 text-white text-[9px] font-medium pointer-events-none sully-chat-card-badge">
                                图集 · {vd.imageCount}张
                            </span>
                        )}
                    </div>
                )}
                <div className="p-3.5 sully-chat-card-body">
                    {/* 域名 / 平台行 */}
                    <div className="flex items-center gap-1.5 mb-2 sully-chat-card-source">
                        <span className="w-4 h-4 rounded-full bg-slate-100 flex items-center justify-center shrink-0">
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-2.5 h-2.5 text-slate-400">
                                <path fillRule="evenodd" d="M12.232 4.232a2.5 2.5 0 0 1 3.536 3.536l-1.225 1.224a.75.75 0 0 0 1.061 1.06l1.224-1.224a4 4 0 0 0-5.656-5.656l-3 3a4 4 0 0 0 .225 5.865.75.75 0 0 0 .977-1.138 2.5 2.5 0 0 1-.142-3.667l3-3Z" clipRule="evenodd" />
                                <path fillRule="evenodd" d="M11.603 7.963a.75.75 0 0 0-.977 1.138 2.5 2.5 0 0 1 .142 3.667l-3 3a2.5 2.5 0 0 1-3.536-3.536l1.225-1.224a.75.75 0 0 0-1.061-1.06l-1.224 1.224a4 4 0 1 0 5.656 5.656l3-3a4 4 0 0 0-.225-5.865Z" clipRule="evenodd" />
                            </svg>
                        </span>
                        <span className="text-[11px] text-slate-400 font-medium truncate">{vd?.platformLabel || host || '网页'}</span>
                    </div>
                    {/* 标题 */}
                    <div className="font-semibold text-[15px] text-slate-800 line-clamp-2 leading-snug sully-chat-card-title">{wp.title || host || '网页'}</div>
                    {/* 视频分享：作者 + 热度行 */}
                    {vd ? (
                        <div className="flex items-center justify-between mt-1.5 gap-2">
                            <span className="text-[10px] text-slate-500 truncate sully-chat-card-subtitle">{vd.authorName ? `@${vd.authorName}` : ''}</span>
                            {vdStats.length > 0 && (
                                <span className="text-[10px] text-slate-400 shrink-0 sully-chat-card-value">{vdStats.join(' · ')}</span>
                            )}
                        </div>
                    ) : excerpt ? (
                        <p className="text-xs text-slate-500 line-clamp-3 leading-relaxed mt-1.5 sully-chat-card-desc">{excerpt}</p>
                    ) : (
                        <p className="text-[11px] text-slate-300 mt-1.5 sully-chat-card-note">未能提取正文预览，点击查看原网页</p>
                    )}
                </div>
            </div>
        );
    }

    if (m.type === 'mcd_card') {
        const meta = m.metadata || {};
        const kind = meta.mcdCardKind;
        // 来自小程序的卡片 (proposal / cart / candidate) → 主聊天里只渲染一张漂亮的"刷卡"占位
        // 真实可交互内容只在小程序界面里展示, 主聊天里点小程序按钮回到那个界面看。
        if (kind === 'proposal' || kind === 'cart' || kind === 'candidate' || meta.fromMcdMiniApp) {
            const label = kind === 'proposal' ? '推荐了几样'
                : kind === 'cart' ? '想下单的购物车'
                : kind === 'candidate' ? '问问意见'
                : '麦当劳卡片';
            const summary = kind === 'proposal' && Array.isArray(meta.mcdProposal?.items)
                ? `${meta.mcdProposal.items.length} 件: ${meta.mcdProposal.items.slice(0, 3).map((i: any) => i.name).join(' / ')}${meta.mcdProposal.items.length > 3 ? '…' : ''}`
                : kind === 'cart' && Array.isArray(meta.mcdCartItems)
                ? `${meta.mcdCartItems.length} 件: ${meta.mcdCartItems.slice(0, 3).map((i: any) => i.name).join(' / ')}${meta.mcdCartItems.length > 3 ? '…' : ''}`
                : kind === 'candidate' && meta.mcdCandidate?.name
                ? `「${meta.mcdCandidate.name}」`
                : '';
            return commonLayout(
                <div className="sully-chat-card-face w-60 rounded-2xl overflow-hidden border border-yellow-200 shadow-sm bg-gradient-to-br from-yellow-50 to-amber-50 select-none">
                    <div className="flex items-center gap-2 px-3 py-2 bg-gradient-to-r from-yellow-300 to-amber-300 sully-chat-card-header">
                        <span className="text-lg sully-chat-card-icon">🍟</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[10px] text-yellow-900/70 leading-none sully-chat-card-label">麦当劳卡片</div>
                            <div className="text-[11px] font-bold text-yellow-900 leading-tight sully-chat-card-title">{label}</div>
                        </div>
                    </div>
                    <div className="px-3 py-2 text-[10px] text-slate-500 leading-snug min-h-[28px] sully-chat-card-desc">
                        {summary || '在麦当劳小程序里查看完整内容'}
                    </div>
                    <div className="px-3 pb-2 text-[9px] text-yellow-700/60 italic sully-chat-card-footer">
                        💳 已保存到麦记录
                    </div>
                </div>
            );
        }
        // 老的 mcd_card (从旧 LLM 工具调用残留 / 无 kind), 保持原有 McdCard 渲染兼容
        return commonLayout(
            <McdCard
                toolName={meta.mcdToolName || m.content || 'mcd_tool'}
                args={meta.mcdToolArgs}
                result={meta.mcdToolResult}
                error={meta.mcdToolError}
                rawText={meta.mcdToolRawText}
                kind={kind || 'generic'}
                onSendCart={onMcdSendCart}
                onCandidate={onMcdCandidate}
                cartItems={meta.mcdCartItems}
                candidateItem={meta.mcdCandidate}
            />
        );
    }

    if (m.type === 'luckin_card') {
        const meta = m.metadata || {};
        const kind = meta.luckinCardKind;
        // 来自小程序的卡片 (proposal / cart / candidate) → 主聊天里只渲染一张"刷卡"占位
        if (kind === 'proposal' || kind === 'cart' || kind === 'candidate' || meta.fromLuckinMiniApp) {
            const label = kind === 'proposal' ? '推荐了几样'
                : kind === 'cart' ? '想下单的购物车'
                : kind === 'candidate' ? '问问意见'
                : '瑞幸卡片';
            const summary = kind === 'proposal' && Array.isArray(meta.luckinProposal?.items)
                ? `${meta.luckinProposal.items.length} 件: ${meta.luckinProposal.items.slice(0, 3).map((i: any) => i.name).join(' / ')}${meta.luckinProposal.items.length > 3 ? '…' : ''}`
                : kind === 'cart' && Array.isArray(meta.luckinCartItems)
                ? `${meta.luckinCartItems.length} 件: ${meta.luckinCartItems.slice(0, 3).map((i: any) => i.name).join(' / ')}${meta.luckinCartItems.length > 3 ? '…' : ''}`
                : kind === 'candidate' && meta.luckinCandidate?.name
                ? `「${meta.luckinCandidate.name}」`
                : '';
            return commonLayout(
                <div className="sully-chat-card-face w-60 rounded-2xl overflow-hidden border border-blue-200 shadow-sm bg-gradient-to-br from-blue-50 to-sky-50 select-none">
                    <div className="flex items-center gap-2 px-3 py-2 bg-gradient-to-r from-blue-600 to-sky-500 sully-chat-card-header">
                        <span className="text-lg sully-chat-card-icon">🦌</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[10px] text-white/70 leading-none sully-chat-card-label">瑞幸卡片</div>
                            <div className="text-[11px] font-bold text-white leading-tight sully-chat-card-title">{label}</div>
                        </div>
                    </div>
                    <div className="px-3 py-2 text-[10px] text-slate-500 leading-snug min-h-[28px] sully-chat-card-desc">
                        {summary || m.content || '瑞幸点单记录'}
                    </div>
                    <div className="px-3 pb-2 text-[9px] text-blue-700/60 italic sully-chat-card-footer">
                        💳 已保存到瑞幸记录
                    </div>
                </div>
            );
        }
        // 结账卡 (聊天点单 previewOrder 的终点): 可改数量 + 直接扫码支付
        if (kind === 'checkout' && meta.luckinToolResult) {
            return commonLayout(
                <LuckinCheckoutCard
                    charId={m.charId}
                    deptId={meta.luckinToolArgs?.deptId}
                    args={meta.luckinToolArgs}
                    preview={meta.luckinToolResult}
                />
            );
        }
        // 工具结果卡 (门店/商品/订单) 或老的 luckin_card → 走 LuckinCard 渲染
        return commonLayout(
            <LuckinCard
                toolName={meta.luckinToolName || m.content || 'luckin_tool'}
                args={meta.luckinToolArgs}
                result={meta.luckinToolResult}
                error={meta.luckinToolError}
                kind={kind || 'generic'}
                cartItems={meta.luckinCartItems}
                candidateItem={meta.luckinCandidate}
            />
        );
    }

    if (m.type === 'vr_card') {
        const md: any = m.metadata || {};
        const roomNameMap: Record<string, string> = {
            library: '图书馆', music: '听歌房', guestbook: '留言簿', gym: '娱乐室', postoffice: '邮局', theater: '剧院', signal: '信号坠落处', sar: 'SAR 活动空间',
        };
        const roomInfo = { name: roomNameMap[md.room] || '彼方' };
        const activity: string = md.activity || '在彼方度过了一段时间。';
        const excerpts: string[] = Array.isArray(md.annotationExcerpts) ? md.annotationExcerpts : [];
        const library = md.room === 'library' ? md as VRCardMeta : undefined;
        const readingNotes = library?.readingTotalSegments !== undefined ? library.annotationRefs : undefined;
        const timeStr = new Date(m.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        const sarNote: any = md.sarCabinetNote;
        if (sarNote?.id) {
            const card = (
                <div className="w-72 max-w-[82vw]">
                    <div className="sully-chat-card-face relative overflow-hidden border border-stone-400/65 shadow-[4px_6px_0_rgba(86,78,66,.18)]" style={{ background: '#f4eddf', color: '#3f4744' }}>
                        <div className="absolute inset-y-0 left-0 w-1.5 bg-gradient-to-b from-teal-700/80 via-slate-500/60 to-rose-700/70" />
                        <div className="px-4 pl-5 pt-3 pb-2.5 flex items-start gap-2 border-b border-stone-400/45 sully-chat-card-header">
                            <span className="mt-0.5 text-[15px] text-teal-700 sully-chat-card-icon">✦</span>
                            <div className="min-w-0 flex-1">
                                <div className="text-[8px] tracking-[0.22em] font-bold text-teal-800/65 sully-chat-card-label">彼方 · 角色柜中随笔</div>
                                <div className="mt-1 text-[15px] leading-snug font-bold text-stone-800 sully-chat-card-title" style={{ fontFamily: "'Noto Serif SC',serif" }}>{sarNote.title || '一次芯片事故'}</div>
                                <div className="mt-1 text-[9px] text-stone-500 sully-chat-card-subtitle">{sarNote.actorName || charName || 'Ta'} 给 {sarNote.targetName || '另一位玩家'} 用了两枚芯片</div>
                            </div>
                            <span className="text-[8px] text-stone-400 sully-chat-card-time">{timeStr}</span>
                        </div>
                        <div className="px-4 pl-5 py-3 sully-chat-card-body">
                            <div className="flex items-center gap-1.5 text-[9px] text-teal-800/75">
                                <span className="px-1.5 py-1 border border-teal-800/20 bg-white/30 sully-chat-card-badge">{sarNote.variantTitle}</span><i className="not-italic text-stone-400">×</i><span className="px-1.5 py-1 border border-teal-800/20 bg-white/30 sully-chat-card-badge">{sarNote.storyTitle}</span>
                            </div>
                            <blockquote className="my-2.5 px-2.5 py-2 border-l-2 border-rose-700/45 bg-[#e8ddce] text-[11px] leading-relaxed text-stone-700 sully-chat-card-quote" style={{ fontFamily: "'Noto Serif SC',serif" }}>“{sarNote.highlight}”</blockquote>
                            <p className="text-[11px] leading-[1.65] text-stone-600 sully-chat-card-desc">{activity}</p>
                            <details className="group mt-2 border-t border-dashed border-stone-400/50 pt-2 [&_summary]:list-none [&::-webkit-details-marker]:hidden">
                                <summary className="cursor-pointer select-none text-[9px] font-bold text-teal-800/70 sully-chat-card-action">{tapArea('-mr-32 w-32 min-w-32', 'h-9 -my-[18px]')}展开完整事故与 TA 的随笔 <span className="inline-block transition-transform group-open:rotate-90">›</span></summary>
                                <div className="mt-2 space-y-2.5">
                                    <div className="sully-chat-card-item"><div className="text-[8px] tracking-[0.14em] text-stone-400 sully-chat-card-label">事情经过</div><p className="mt-1 whitespace-pre-wrap text-[11px] leading-[1.75] text-stone-600 sully-chat-card-desc">{sarNote.story}</p></div>
                                    <div className="border-t border-stone-300/70 pt-2 sully-chat-card-item"><div className="text-[8px] tracking-[0.14em] text-rose-800/55 sully-chat-card-label">柜中随笔</div><p className="mt-1 whitespace-pre-wrap text-[11px] leading-[1.75] text-stone-700 sully-chat-card-desc" style={{ fontFamily: "'Noto Serif SC',serif" }}>{sarNote.notes}</p></div>
                                </div>
                            </details>
                        </div>
                        <div className="px-4 pl-5 py-1.5 border-t border-stone-400/40 flex items-center justify-between text-[8px] text-stone-500 sully-chat-card-footer">
                            <span className="sully-chat-card-note">TA 自己玩过的一局</span><span className="font-bold text-rose-800/60 sully-chat-card-source">已收入角色柜子</span>
                        </div>
                    </div>
                </div>
            );
            return commonLayout(card);
        }
        const card = (
            <div className="w-64">
                <div
                    className="sully-chat-card-face rounded-xl overflow-hidden border border-indigo-300/40 shadow-[0_4px_16px_rgba(60,40,120,0.22)]"
                    style={{ background: 'linear-gradient(155deg,#2a2350 0%,#1b1838 100%)' }}
                >
                    {/* 头部：彼方 · 房间 */}
                    <div className="px-3 pt-2.5 pb-2 flex items-center gap-2 border-b border-white/10 sully-chat-card-header">
                        <span className="text-base leading-none text-indigo-200/80 sully-chat-card-icon" style={{ filter: 'drop-shadow(0 0 5px rgba(170,180,255,.6))' }}>✦</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[9px] tracking-[0.25em] text-indigo-300/80 font-bold uppercase sully-chat-card-label">彼方 · 动态</div>
                            <div className="text-[12px] text-indigo-100 font-semibold truncate sully-chat-card-title">{roomInfo.name}{md.novelTitle ? ` · 《${md.novelTitle}》` : ''}</div>
                            {library && <div className="text-[10px] text-indigo-200/80 sully-chat-card-subtitle">{libraryReadingProgress(library)}</div>}
                        </div>
                        <span className="text-[9px] text-indigo-300/60 sully-chat-card-time">{timeStr}</span>
                    </div>
                    {/* 活动播报 */}
                    <div className="px-3 py-2.5 sully-chat-card-body">
                        {library && (library.readingSummary || library.readingExcerpt) && <p className="mb-2 text-[12px] leading-relaxed text-indigo-50 sully-chat-card-desc">
                            <span className="font-bold text-indigo-200">{library.readingSummary ? '本段梗概' : '已读片段节选'}</span>　{library.readingSummary || library.readingExcerpt}
                        </p>}
                        <p className="text-[12.5px] leading-[1.5] text-indigo-50/95 sully-chat-card-desc">
                            {md.userBoardPost
                                ? activity
                                : <><span className="font-bold text-amber-200">{charName || 'Ta'}</span> {activity}</>}
                        </p>
                        {readingNotes?.map((note, i) => <div key={note.id || i} className="mt-2 border-l-2 border-amber-300/50 pl-2 text-[11px] leading-relaxed sully-chat-card-quote">
                            <span className="text-indigo-300">第 {note.segIdx + 1} 段{note.sourceQuote ? ' · 原文摘句' : note.segmentExcerpt ? ' · 同段节选' : ''}</span>
                            {(note.sourceQuote || note.segmentExcerpt) && <blockquote className="text-indigo-100">{note.sourceQuote || note.segmentExcerpt}</blockquote>}
                            <p className="text-amber-100/90">TA 的批注　{note.text}</p>
                        </div>)}
                        {!readingNotes && excerpts.length > 0 && (
                            <div className="mt-2 space-y-1">
                                {excerpts.map((ex, i) => (
                                    <div key={i} className="text-[11px] leading-snug text-indigo-200/80 pl-2 border-l-2 border-amber-300/50 sully-chat-card-quote">
                                        {ex}
                                    </div>
                                ))}
                            </div>
                        )}
                        {onRestoreLibraryCard && !selectionMode && library?.novelId && library.readingTotalSegments === undefined && libraryReadingProgress(library) && <button type="button"
                            className="mt-2 rounded-md border border-indigo-200/50 px-2 py-1 text-[11px] font-semibold text-indigo-100"
                            onClick={e => { e.stopPropagation(); onRestoreLibraryCard(m); }}>从书库补回已读原文</button>}
                        {/* 留言簿：把角色在墙上留的原话也显示出来 */}
                        {md.privateWords && <blockquote className="mt-2 border-l-2 border-teal-200/50 pl-2 text-[12px] leading-relaxed text-indigo-50 whitespace-pre-wrap sully-chat-card-quote">{md.privateWords}</blockquote>}
                        {md.fishing?.sale && <React.Suspense fallback={null}><AivenFishSaleReceipt sale={md.fishing.sale} sellerName={charName || 'Ta'} sellerWords={md.fishing.sale.sellerWords}/></React.Suspense>}
                        {(md.marketActivity || md.marketEventId) && <details className="mt-2 text-[11px] text-indigo-200/80">
                            <summary className="cursor-pointer sully-chat-card-action">{tapArea('-mr-24 w-24 min-w-24', 'h-9 -my-[18px]')}展开经过与原话</summary>
                            <p className="mt-2 whitespace-pre-wrap break-words leading-relaxed sully-chat-card-desc">{m.content}</p>
                        </details>}
                        {Array.isArray(md.boardPosts) && md.boardPosts.length > 0 && (
                            <div className="mt-2 space-y-1">
                                {md.boardPosts.map((p: any, i: number) => (
                                    <div key={i} className="text-[11px] leading-snug text-indigo-100/90 pl-2 border-l-2 border-indigo-300/50 sully-chat-card-quote">
                                        {p?.replyToName && <span className="text-indigo-300/70">回 {p.replyToName}：</span>}{p?.content}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                    {/* 页脚 */}
                    <div className="px-3 py-1.5 border-t border-white/10 flex items-center justify-between sully-chat-card-footer">
                        <span className="text-[9px] text-indigo-300/60 italic sully-chat-card-note">{md.userBoardPost ? '你发布到留言墙' : 'Ta 独自度过的时间'}</span>
                        <span className="text-[9px] text-amber-200/70 font-bold tracking-wide sully-chat-card-source">{md.userBoardPost ? '彼方' : '＋记忆'}</span>
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'sim_card') {
        const sc: any = m.metadata?.simCard || {};
        const timeStr = new Date(m.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        const accent = '#b89bff';
        const card = (
            <div className="w-64">
                <div className="sully-chat-card-face relative rounded-2xl overflow-hidden border shadow-[0_8px_28px_rgba(40,30,70,0.45)]"
                    style={{ borderColor: 'rgba(184,155,255,0.3)', background: 'linear-gradient(160deg,#221c33 0%,#171327 55%,#100d1c 100%)' }}>
                    <div className="absolute -top-7 -right-5 w-24 h-24 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle,rgba(184,155,255,.4),transparent 70%)' }} />
                    <div className="absolute inset-0 pointer-events-none opacity-50" style={{ backgroundImage: 'radial-gradient(1px 1px at 22% 24%,#c9b8ec,transparent),radial-gradient(1px 1px at 62% 18%,#e7c9f0,transparent),radial-gradient(1px 1px at 42% 36%,#bcd0f0,transparent)' }} />
                    {/* 头部 */}
                    <div className="relative px-3 pt-2.5 pb-2 flex items-center gap-2 border-b sully-chat-card-header" style={{ borderColor: 'rgba(184,155,255,0.18)' }}>
                        <span className="text-base leading-none sully-chat-card-icon" style={{ color: accent, filter: 'drop-shadow(0 1px 4px rgba(184,155,255,.5))' }}>✦</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[9px] tracking-[0.25em] font-bold uppercase sully-chat-card-label" style={{ color: accent }}>体验卡 · {sc.mode === 'event' ? '事件' : '日常'}</div>
                            <div className="text-[12px] text-white/90 font-semibold truncate sully-chat-card-title" style={{ fontFamily: "'Shippori Mincho','Noto Sans SC',serif" }}>{sc.title || '一段回忆'}</div>
                        </div>
                        <span className="text-[9px] text-white/35 sully-chat-card-time">{timeStr}</span>
                    </div>
                    {/* 正文 */}
                    <div className="relative px-3 py-2.5 sully-chat-card-body">
                        {sc.theme && (
                            <span className="inline-block text-[9px] px-2 py-0.5 rounded-full mb-2 sully-chat-card-badge" style={{ color: accent, background: 'rgba(184,155,255,0.14)' }}>{sc.theme}</span>
                        )}
                        {sc.summary && (
                            <p className="text-[12px] leading-[1.7] text-white/70 whitespace-pre-wrap max-h-44 overflow-y-auto no-scrollbar sully-chat-card-desc" style={{ fontFamily: "'Shippori Mincho','Noto Sans SC',serif" }}>
                                {sc.summary}
                            </p>
                        )}
                        {sc.ending && <div className="mt-2 text-[10px] text-white/40 sully-chat-card-subtitle">结局 · {sc.ending}</div>}
                    </div>
                    {/* 页脚 */}
                    <div className="relative px-3 py-1.5 border-t flex items-center justify-between sully-chat-card-footer" style={{ borderColor: 'rgba(184,155,255,0.18)' }}>
                        <span className="text-[9px] italic text-white/35 sully-chat-card-note">你真实经历过的一天</span>
                        <span className="text-[9px] font-bold tracking-wide sully-chat-card-source" style={{ color: accent }}>＋ 收藏为回忆</span>
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'group_topic_card') {
        const box: any = m.metadata?.groupTopicBox || {};
        const card = (
            <div className="sully-chat-card-face w-72 rounded-2xl overflow-hidden border border-violet-200/70 bg-gradient-to-br from-violet-50 via-white to-indigo-50 shadow-sm">
                <div className="px-4 pt-3 pb-2 border-b border-violet-100 flex items-center gap-2 sully-chat-card-header">
                    <span className="w-8 h-8 rounded-xl bg-violet-100 text-violet-600 flex items-center justify-center sully-chat-card-icon">💬</span>
                    <div className="min-w-0 flex-1">
                        <div className="text-[9px] font-bold tracking-[0.18em] text-violet-400 uppercase sully-chat-card-label">群聊公共话题盒</div>
                        <div className="text-[13px] font-bold text-slate-700 truncate sully-chat-card-title">{box.title || '一段群聊回忆'}</div>
                    </div>
                </div>
                <div className="px-4 py-3 sully-chat-card-body">
                    <GroupTopicDate box={box} />
                    <p className="text-[12px] leading-6 text-slate-600 whitespace-pre-wrap max-h-48 overflow-y-auto no-scrollbar sully-chat-card-desc">{box.summary || m.content}</p>
                </div>
                <div className="px-4 py-2 border-t border-violet-100 text-[9px] text-violet-400 flex justify-between sully-chat-card-footer">
                    <span className="sully-chat-card-note">{box.groupName || '群聊'} · 共同经历</span>
                    <span className="sully-chat-card-value">{box.messageCount ? `${box.messageCount} 条原文` : ''}</span>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'phone_card') {
        const rawPhoneCard: any = m.metadata?.phoneCard || {};
        const pc: any = {
            ...rawPhoneCard,
            kind: phoneFieldToText(rawPhoneCard.kind),
            service: phoneFieldToText(rawPhoneCard.service),
            serviceName: phoneFieldToText(rawPhoneCard.serviceName),
            title: phoneFieldToText(rawPhoneCard.title),
            detail: phoneFieldToText(rawPhoneCard.detail),
            value: phoneFieldToText(rawPhoneCard.value),
            app: phoneFieldToText(rawPhoneCard.app),
            by: phoneFieldToText(rawPhoneCard.by),
            contactName: phoneFieldToText(rawPhoneCard.contactName),
            action: phoneFieldToText(rawPhoneCard.action),
        };
        const timeStr = new Date(m.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

        // 智能体卡片（偷看到 TA 在玩 AI：助手 / 树洞 / 酒馆）
        if (typeof pc.kind === 'string' && pc.kind.startsWith('ai_')) {
            const svc = pc.service || pc.kind.replace('ai_', '');
            const meta: Record<string, { label: string; accent: string; bg: string; glyph: string }> = {
                assistant: { label: 'AI 助手', accent: '#34d399', bg: 'linear-gradient(150deg,#0e2a22 0%,#0b1f1a 55%,#0a1512 100%)', glyph: '🤖' },
                claude: { label: '深度对话', accent: '#a78bfa', bg: 'linear-gradient(150deg,#1e1830 0%,#171228 55%,#100c1c 100%)', glyph: '✻' },
                tavern: { label: '酒馆', accent: '#fb7185', bg: 'linear-gradient(150deg,#2a1620 0%,#1d1018 55%,#130a0f 100%)', glyph: '🎭' },
            };
            const mm = meta[svc] || meta.assistant;
            const card = (
                <div className="w-64">
                    {/* 用原生 <details> 折叠：默认收起，点头部展开（无需 React state，避免在分支里用 hook） */}
                    <details className="sully-chat-card-face group relative rounded-2xl overflow-hidden border shadow-[0_8px_24px_rgba(10,12,20,0.5)] [&_summary]:list-none [&::-webkit-details-marker]:hidden"
                        style={{ borderColor: `${mm.accent}44`, background: mm.bg }}>
                        <div className="absolute -top-8 -right-6 w-28 h-28 rounded-full blur-2xl pointer-events-none" style={{ background: `radial-gradient(circle, ${mm.accent}55, transparent 70%)` }} />
                        <summary className="relative px-3 pt-2.5 pb-2 flex items-center gap-2 border-b cursor-pointer select-none sully-chat-card-header" style={{ borderColor: `${mm.accent}22` }}>
                            <span className="w-6 h-6 rounded-lg flex items-center justify-center text-[13px] shrink-0 sully-chat-card-icon" style={{ background: `${mm.accent}22` }}>{mm.glyph}</span>
                            <div className="flex-1 min-w-0">
                                <div className="text-[9px] tracking-[0.22em] font-bold uppercase sully-chat-card-label" style={{ color: mm.accent }}>智能体 · {mm.label}</div>
                                <div className="text-[12px] text-white/90 font-semibold truncate sully-chat-card-title">{pc.serviceName ? `${pc.serviceName} · ${pc.title || ''}` : (pc.title || '一段对话')}</div>
                            </div>
                            <span className="shrink-0 text-[12px] font-bold leading-none transition-transform group-open:rotate-90 sully-chat-card-action" style={{ color: mm.accent }}>›</span>
                        </summary>
                        <div className="relative px-3 py-2.5 sully-chat-card-body">
                            <p className="text-[12px] leading-[1.7] text-white/65 whitespace-pre-wrap max-h-40 overflow-y-auto no-scrollbar sully-chat-card-desc">{pc.detail || ''}</p>
                        </div>
                        <div className="relative px-3 py-1.5 border-t flex items-center justify-between sully-chat-card-footer" style={{ borderColor: `${mm.accent}1e` }}>
                            <span className="text-[9px] italic text-white/35 sully-chat-card-note">TA 自己手机上的 AI · {timeStr}</span>
                            <span className="text-[9px] font-bold tracking-wide sully-chat-card-source" style={{ color: mm.accent }}>来自查手机</span>
                        </div>
                    </details>
                </div>
            );
            return commonLayout(card);
        }

        // 人际关系变动卡片（用户在查手机里删/拉黑了角色的好友）
        if (pc.kind === 'relationship') {
            const isBlock = pc.action === 'blocked';
            const rAccent = isBlock ? '#fca5a5' : '#fb7185';
            const card = (
                <div className="w-64">
                    <div className="sully-chat-card-face relative rounded-2xl overflow-hidden border shadow-[0_8px_24px_rgba(45,20,30,0.45)]"
                        style={{ borderColor: 'rgba(251,113,133,0.3)', background: 'linear-gradient(160deg,#2a1620 0%,#1d1018 55%,#130a0f 100%)' }}>
                        <div className="absolute -top-7 -right-5 w-24 h-24 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle,rgba(251,113,133,.3),transparent 70%)' }} />
                        <div className="relative px-3 pt-2.5 pb-2 flex items-center gap-2 border-b sully-chat-card-header" style={{ borderColor: 'rgba(251,113,133,0.18)' }}>
                            <span className="text-sm leading-none sully-chat-card-icon">{isBlock ? '🚫' : '💔'}</span>
                            <div className="flex-1 min-w-0">
                                <div className="text-[9px] tracking-[0.25em] font-bold uppercase sully-chat-card-label" style={{ color: rAccent }}>人际关系 · 关系变动</div>
                                <div className="text-[12px] text-white/90 font-semibold truncate sully-chat-card-title">{pc.title || '好友关系变动'}</div>
                            </div>
                            <span className="text-[9px] text-white/35 sully-chat-card-time">{timeStr}</span>
                        </div>
                        <div className="relative px-3 py-2.5 sully-chat-card-body">
                            <p className="text-[12px] leading-[1.6] text-white/70 whitespace-pre-wrap sully-chat-card-desc">
                                <span className="font-semibold" style={{ color: rAccent }}>{pc.by || '对方'}</span> 把你和
                                <span className="font-semibold text-white/90">「{pc.contactName || '某人'}」</span>
                                的好友关系{isBlock ? '拉黑' : '删除'}了。
                            </p>
                        </div>
                        <div className="relative px-3 py-1.5 border-t flex items-center justify-between sully-chat-card-footer" style={{ borderColor: 'rgba(251,113,133,0.16)' }}>
                            <span className="text-[9px] italic text-white/40 sully-chat-card-note">你察觉到是 TA 动的手</span>
                            <span className="text-[9px] font-bold tracking-wide sully-chat-card-source" style={{ color: rAccent }}>来自查手机</span>
                        </div>
                    </div>
                </div>
            );
            return commonLayout(card);
        }

        const accent = '#7dd3fc';
        const isChat = pc.kind === 'chat';
        const card = (
            <div className="w-64">
                <div className="sully-chat-card-face relative rounded-2xl overflow-hidden border shadow-[0_8px_24px_rgba(20,30,45,0.4)]"
                    style={{ borderColor: 'rgba(125,211,252,0.28)', background: 'linear-gradient(160deg,#10202b 0%,#0d1822 55%,#0a1019 100%)' }}>
                    <div className="absolute -top-7 -right-5 w-24 h-24 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle,rgba(125,211,252,.3),transparent 70%)' }} />
                    {/* 头部 */}
                    <div className="relative px-3 pt-2.5 pb-2 flex items-center gap-2 border-b sully-chat-card-header" style={{ borderColor: 'rgba(125,211,252,0.16)' }}>
                        <span className="text-sm leading-none sully-chat-card-icon" style={{ color: accent }}>🔍</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[9px] tracking-[0.25em] font-bold uppercase sully-chat-card-label" style={{ color: accent }}>查手机 · {pc.app || '手机'}</div>
                            <div className="text-[12px] text-white/90 font-semibold truncate sully-chat-card-title">{pc.title || '一条痕迹'}</div>
                        </div>
                        <span className="text-[9px] text-white/35 sully-chat-card-time">{timeStr}</span>
                    </div>
                    {/* 正文 */}
                    <div className="relative px-3 py-2.5 sully-chat-card-body">
                        {pc.value && (
                            <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mb-1.5 sully-chat-card-badge" style={{ color: accent, background: 'rgba(125,211,252,0.14)' }}>{pc.value}</span>
                        )}
                        {pc.detail && (
                            <p className="text-[12px] leading-[1.6] text-white/65 whitespace-pre-wrap max-h-40 overflow-y-auto no-scrollbar sully-chat-card-desc">{pc.detail}</p>
                        )}
                    </div>
                    {/* 页脚 */}
                    <div className="relative px-3 py-1.5 border-t flex items-center justify-between sully-chat-card-footer" style={{ borderColor: 'rgba(125,211,252,0.16)' }}>
                        <span className="text-[9px] italic text-white/35 sully-chat-card-note">{isChat ? 'TA 手机里的一段对话' : 'TA 手机里的一条记录'}</span>
                        <span className="text-[9px] font-bold tracking-wide sully-chat-card-source" style={{ color: accent }}>来自查手机</span>
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'theater_card') {
        const tMeta: any = m.metadata || {};
        const t: any = tMeta.theater || {};
        const lines: any[] = Array.isArray(t.lines) ? t.lines : [];
        const timeStr = new Date(m.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        const HUE = 262;
        const accent = `hsl(${HUE},75%,72%)`;
        const exposed = tMeta.exposed !== false; // 缺省按已暴露（兼容旧卡片）
        // 由该时段起始时间，给每一拍合成「行为轨迹」时间戳（HH:MM:SS），与窥视面板一致。
        const beatClock = (idx: number): string => {
            const [h, mm] = String(tMeta.slotTime || '00:00').split(':').map((n: string) => parseInt(n, 10));
            const base = (Number.isFinite(h) ? h : 0) * 3600 + (Number.isFinite(mm) ? mm : 0) * 60 + idx * 17;
            const pad = (n: number) => String(n).padStart(2, '0');
            return `${pad(Math.floor(base / 3600) % 24)}:${pad(Math.floor((base % 3600) / 60))}:${pad(base % 60)}`;
        };
        const card = (
            <div className="w-64">
                <div className="sully-chat-card-face relative rounded-2xl overflow-hidden border shadow-[0_8px_28px_rgba(30,18,48,0.5)]"
                    style={{ borderColor: `hsla(${HUE},55%,55%,0.32)`, background: `linear-gradient(160deg,hsl(${HUE},38%,20%) 0%,hsl(${HUE},42%,13%) 58%,#0f0a18 100%)` }}>
                    <div className="absolute -top-7 -right-5 w-24 h-24 rounded-full pointer-events-none" style={{ background: `radial-gradient(circle,hsla(${HUE},70%,60%,.35),transparent 70%)` }} />
                    <div className="absolute inset-0 pointer-events-none opacity-50" style={{ backgroundImage: 'radial-gradient(1px 1px at 22% 30%,rgba(200,180,255,.4),transparent),radial-gradient(1px 1px at 78% 18%,rgba(220,200,255,.35),transparent)' }} />
                    {/* 头部：窥视回放 · LIVE */}
                    <div className="relative px-3 pt-2.5 pb-2 flex items-center gap-2 border-b sully-chat-card-header" style={{ borderColor: `hsla(${HUE},55%,55%,0.2)` }}>
                        <span className="text-sm leading-none sully-chat-card-icon" style={{ color: accent, filter: `drop-shadow(0 1px 4px hsla(${HUE},70%,60%,.6))` }}>👁</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[8.5px] tracking-[0.22em] font-bold uppercase flex items-center gap-1.5 sully-chat-card-label" style={{ color: accent }}>
                                <span>窥视回放 · {tMeta.slotTime || ''}</span>
                                <span className="w-1 h-1 rounded-full bg-[#ff5a78] animate-pulse" />
                            </div>
                            <div className="text-[12px] text-white/90 font-semibold truncate sully-chat-card-title">{tMeta.emoji ? `${tMeta.emoji} ` : ''}{tMeta.activity || '某个时段'}</div>
                        </div>
                        <span className="text-[9px] text-white/35 sully-chat-card-time">{timeStr}</span>
                    </div>
                    {/* 正文：逐拍回放（时间戳 + 氛围图标方块 + 文本） */}
                    <div className="relative px-2.5 py-2.5 max-h-52 overflow-y-auto no-scrollbar space-y-1.5 sully-chat-card-body">
                        {lines.length > 0 ? lines.map((l: any, i: number) => (
                            <div key={i} className="flex items-stretch gap-1.5 sully-chat-card-item">
                                <span className="flex-shrink-0 w-[42px] pt-1 text-right text-[8px] font-mono leading-tight whitespace-nowrap text-white/28 select-none sully-chat-card-time">{beatClock(i)}</span>
                                <span
                                    className="flex-shrink-0 self-start mt-0.5 w-5 h-5 rounded-md flex items-center justify-center text-[11px] sully-chat-card-icon"
                                    style={{ background: `hsl(${HUE},42%,30%)`, border: `1px solid hsla(${HUE},60%,58%,0.45)` }}
                                >
                                    {l?.emotion || '·'}
                                </span>
                                <p
                                    className={`flex-1 min-w-0 text-[12.5px] leading-[1.55] whitespace-pre-wrap break-words ${/[「」“”"]/.test(l?.text || '') ? 'text-white font-medium' : 'text-white/90'} sully-chat-card-desc`}
                                >{l?.text || ''}</p>
                            </div>
                        )) : (
                            <p className="text-[11px] text-white/40 italic sully-chat-card-desc">（暂无窥视内容）</p>
                        )}
                    </div>
                    {/* 页脚 */}
                    <div className="relative px-3 py-1.5 border-t flex items-center justify-between sully-chat-card-footer" style={{ borderColor: `hsla(${HUE},55%,55%,0.2)` }}>
                        <span className="text-[9px] italic text-white/40 sully-chat-card-note">你偷看了 TA 的这一刻</span>
                        <span className="text-[9px] font-bold tracking-wide sully-chat-card-badge" style={{ color: exposed ? accent : 'rgba(255,255,255,0.4)' }}>
                            {exposed ? 'TA 已察觉' : 'TA 不知情'}
                        </span>
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'room_card') {
        // 兼容已保存的小屋生活动态卡片；情绪评估已不再生成新动态。
        const md: any = m.metadata || {};
        const timeStr = new Date(m.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        const card = (
            <div className="w-56">
                <div
                    className="sully-chat-card-face relative rounded-2xl overflow-hidden border border-amber-200/70 shadow-[0_4px_14px_rgba(200,160,90,0.18)]"
                    style={{ background: 'linear-gradient(160deg,#fffcf5 0%,#fdf6e8 60%,#faf0dc 100%)' }}
                >
                    <div className="relative px-3 pt-2 pb-1.5 flex items-center gap-2 border-b border-amber-200/50 sully-chat-card-header">
                        <span className="text-sm leading-none sully-chat-card-icon">{md.emoji || '🏠'}</span>
                        <span className="flex-1 text-[9px] tracking-[0.25em] text-amber-500/90 font-bold uppercase sully-chat-card-label">小屋 · 生活动态</span>
                        <span className="text-[9px] text-amber-400/70 sully-chat-card-time">{timeStr}</span>
                    </div>
                    <div className="relative px-3 py-2 sully-chat-card-body">
                        <p className="text-[12px] leading-[1.6] text-[#6b5636] sully-chat-card-desc">
                            <span className="font-bold text-amber-600">{charName || 'Ta'}</span>
                            {md.text || String(m.content || '').replace(/^\[小屋动态\]\s*/, '')}
                        </p>
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'world_card') {
        const md: any = m.metadata || {};
        const timeStr = new Date(m.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        const narrative: string = md.narrative || '';
        const panel: Record<string, any> = (md.statusPanel && typeof md.statusPanel === 'object') ? md.statusPanel : {};
        const posts: string[] = Array.isArray(md.phonePosts) ? md.phonePosts : [];
        const card = (
            <div className="w-64">
                <div
                    className="sully-chat-card-face relative rounded-2xl overflow-hidden border border-violet-200/70 shadow-[0_6px_20px_rgba(150,130,200,0.22)]"
                    style={{ background: 'linear-gradient(160deg,#fbf7ff 0%,#f1ebfa 55%,#eae3f6 100%)' }}
                >
                    {/* 顶部淡紫光晕 + 月亮 + 星点（浅色系，和彼方的深色拉开差异） */}
                    <div className="absolute -top-6 -right-4 w-24 h-24 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle,rgba(214,196,244,.55),transparent 70%)' }} />
                    <div className="absolute top-2.5 right-3.5 w-5 h-5 rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle at 38% 35%,#ffffff,#d9cdf0 72%)', boxShadow: '0 0 10px 2px rgba(200,180,245,.5)' }} />
                    <div className="absolute inset-0 pointer-events-none opacity-60" style={{ backgroundImage: 'radial-gradient(1px 1px at 20% 22%,#c9b8ec,transparent),radial-gradient(1px 1px at 60% 16%,#e7c9f0,transparent),radial-gradient(1px 1px at 40% 34%,#bcd0f0,transparent)' }} />
                    {/* 头部：家园 · 世界名 · 剧情时间 */}
                    <div className="relative px-3 pt-2.5 pb-2 flex items-center gap-2 border-b border-violet-200/50 sully-chat-card-header">
                        <span className="text-base leading-none text-violet-400 sully-chat-card-icon" style={{ filter: 'drop-shadow(0 1px 3px rgba(180,150,230,.5))' }}>⌂</span>
                        <div className="flex-1 min-w-0">
                            <div className="text-[9px] tracking-[0.25em] text-violet-400/90 font-bold uppercase sully-chat-card-label">家园 · {md.storyTime || '生活记录'}</div>
                            <div className="text-[12px] text-[#5b4b7a] font-semibold truncate font-serif sully-chat-card-title">{md.worldName || '共同世界'}</div>
                        </div>
                        <span className="text-[9px] text-violet-400/60 sully-chat-card-time">{timeStr}</span>
                    </div>
                    {/* 行为描述 */}
                    <div className="relative px-3 py-2.5 sully-chat-card-body">
                        <p className="text-[11px] text-[#6a5790] mb-1 sully-chat-card-subtitle">
                            <span className="font-bold text-rose-400">{charName || 'Ta'}</span>
                            {md.location ? ` 在${md.location}` : ''}{md.mood ? ` · ${md.mood}` : ''}
                        </p>
                        {narrative && (
                            <p className="text-[12px] leading-[1.6] text-[#4a3f63] whitespace-pre-wrap max-h-44 overflow-y-auto no-scrollbar sully-chat-card-desc">
                                {narrative}
                            </p>
                        )}
                        {/* 数值面板 */}
                        {Object.keys(panel).length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1">
                                {Object.entries(panel).map(([k, v]) => (
                                    <span key={k} className="text-[9px] px-1.5 py-0.5 rounded-full bg-violet-100/80 text-violet-600 border border-violet-200/70 sully-chat-card-badge">
                                        {k} {String(v)}
                                    </span>
                                ))}
                            </div>
                        )}
                        {/* 发的动态 */}
                        {posts.length > 0 && (
                            <div className="mt-2 space-y-1">
                                {posts.map((p, i) => (
                                    <div key={i} className="text-[11px] leading-snug text-violet-700/85 pl-2 border-l-2 border-rose-300/70 sully-chat-card-quote">
                                        {p}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                    {/* 页脚 */}
                    <div className="relative px-3 py-1.5 border-t border-violet-200/50 flex items-center justify-between sully-chat-card-footer">
                        <span className="text-[9px] text-violet-400/70 italic sully-chat-card-note">Ta 在那个世界的生活</span>
                        <span className="text-[9px] text-rose-400/80 font-bold tracking-wide sully-chat-card-source">＋记忆</span>
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'trpg_card') {
        const t: any = m.metadata?.trpg || {};
        const gameTitle: string = t.gameTitle || 'TRPG 跑团';
        const partyNames: string[] = Array.isArray(t.partyNames) ? t.partyNames.filter((n: string) => n && n !== charName) : [];
        const excerpt: Array<{ speaker?: string; text?: string; role?: string }> = Array.isArray(t.excerpt) ? t.excerpt : [];
        const card = (
            <div className="w-72">
                <div
                    className="sully-chat-card-face rounded-2xl overflow-hidden border border-purple-300/30 shadow-[0_6px_20px_rgba(70,40,110,0.28)]"
                    style={{ background: 'linear-gradient(155deg,#2c1c44 0%,#1a1230 100%)' }}
                >
                    {/* 头部 */}
                    <div className="px-3.5 pt-3 pb-2.5 flex items-center gap-2.5 border-b border-white/10 sully-chat-card-header">
                        <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 sully-chat-card-icon" style={{ background: 'linear-gradient(135deg,#a855f7,#ec4899)' }}>
                            <svg viewBox="0 0 24 24" fill="none" className="w-4 h-4 text-white"><path d="M12 2 4 6v6c0 5 3.4 8.5 8 10 4.6-1.5 8-5 8-10V6l-8-4Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="text-[9px] tracking-[0.25em] text-purple-300/80 font-bold uppercase sully-chat-card-label">TRPG · 一起玩的游戏</div>
                            <div className="text-[13px] text-purple-50 font-semibold truncate font-serif sully-chat-card-title">{gameTitle}</div>
                        </div>
                    </div>
                    {/* 剧情节选 */}
                    <div className="px-3.5 py-3 space-y-2 max-h-60 overflow-hidden sully-chat-card-body">
                        {excerpt.length === 0 && <p className="text-[12px] text-purple-200/70 italic sully-chat-card-desc">一段冒险剧情</p>}
                        {excerpt.slice(0, 6).map((e, i) => {
                            const isGM = e.role === 'gm';
                            const text = (e.text || '').replace(/^\*|\*$/g, '').trim();
                            return (
                                <div key={i} className={`text-[12px] leading-relaxed ${isGM ? 'text-purple-100/90 italic' : 'text-purple-50/95'} sully-chat-card-item`}>
                                    {!isGM && e.speaker && <span className="text-pink-300/90 font-semibold mr-1 sully-chat-card-subtitle">{e.speaker}:</span>}
                                    <span className={isGM ? 'border-l-2 border-purple-400/40 pl-2 block' : ''}>{text}</span>
                                </div>
                            );
                        })}
                        {excerpt.length > 6 && <div className="text-[10px] text-purple-300/60 text-center pt-0.5 sully-chat-card-note">…共 {excerpt.length} 条剧情</div>}
                    </div>
                    {/* 页脚 */}
                    <div className="px-3.5 py-2 border-t border-white/10 flex items-center justify-between sully-chat-card-footer">
                        <span className="text-[9px] text-purple-300/70 italic truncate sully-chat-card-note">{partyNames.length ? `与 ${partyNames.join('、')} 同行` : '我们的冒险'}</span>
                        <span className="text-[9px] text-pink-200/80 font-bold tracking-wide shrink-0 ml-2 sully-chat-card-source">＋共同回忆</span>
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'novel_card') {
        const n: any = m.metadata?.novel || {};
        const bookTitle: string = n.bookTitle || '无题';
        const isCoauthor = Array.isArray(n.collaboratorNames) && n.collaboratorNames.includes(charName);
        const coauthors: string[] = Array.isArray(n.collaboratorNames) ? n.collaboratorNames.filter((name: string) => name && name !== charName) : [];
        const chapters: Array<{ index?: number; summary?: string }> = Array.isArray(n.chapters) ? n.chapters : [];
        const card = (
            <div className="w-72">
                <div
                    className="sully-chat-card-face rounded-2xl overflow-hidden border border-amber-300/40 shadow-[0_6px_20px_rgba(120,80,20,0.22)]"
                    style={{ background: 'linear-gradient(155deg,#fdf6e3 0%,#f5e9cf 100%)' }}
                >
                    {/* 头部 */}
                    <div className="px-3.5 pt-3 pb-2.5 flex items-center gap-2.5 border-b border-amber-900/10 sully-chat-card-header">
                        <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 sully-chat-card-icon" style={{ background: 'linear-gradient(135deg,#d97706,#b45309)' }}>
                            <svg viewBox="0 0 24 24" fill="none" className="w-4 h-4 text-white"><path d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="text-[9px] tracking-[0.25em] text-amber-700/70 font-bold uppercase sully-chat-card-label">笔友会 · {isCoauthor ? '一起写的书' : '分享的书'}</div>
                            <div className="text-[13px] text-amber-950 font-semibold truncate font-serif sully-chat-card-title">《{bookTitle}》{n.subtitle ? <span className="text-amber-800/60 text-[11px] ml-1 sully-chat-card-subtitle">{n.subtitle}</span> : null}</div>
                        </div>
                    </div>
                    {/* 章节归档节选 */}
                    <div className="px-3.5 py-3 space-y-2.5 max-h-60 overflow-hidden sully-chat-card-body">
                        {chapters.length === 0 && <p className="text-[12px] text-amber-800/60 italic font-serif sully-chat-card-desc">一段手稿</p>}
                        {chapters.slice(0, 3).map((c, i) => (
                            <div key={i} className="text-[12px] leading-relaxed text-amber-950/85 sully-chat-card-item">
                                <span className="text-amber-700 font-semibold font-serif mr-1 sully-chat-card-title">第{c.index ?? '?'}章</span>
                                <span className="border-l-2 border-amber-600/25 pl-2 block mt-0.5 line-clamp-3 font-serif sully-chat-card-desc">{(c.summary || '').trim()}</span>
                            </div>
                        ))}
                        {chapters.length > 3 && <div className="text-[10px] text-amber-700/50 text-center pt-0.5 sully-chat-card-note">…共 {chapters.length} 章归档</div>}
                    </div>
                    {/* 页脚 */}
                    <div className="px-3.5 py-2 border-t border-amber-900/10 flex items-center justify-between sully-chat-card-footer">
                        <span className="text-[9px] text-amber-700/60 italic truncate sully-chat-card-note">{isCoauthor ? (coauthors.length ? `与 ${coauthors.join('、')} 合著` : '我们合写的手稿') : '递到你手里的手稿'}</span>
                        <span className="text-[9px] text-amber-700/90 font-bold tracking-wide shrink-0 ml-2 sully-chat-card-source">＋共同回忆</span>
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'news_card') {
        const md: any = m.metadata || {};
        const title: string = md.title || '热点';
        const source: string = md.source || '热点';
        const url: string | undefined = md.url;
        const desc: string | undefined = (md.desc && md.desc !== title) ? md.desc : undefined;
        const dateStr = new Date(m.timestamp).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' });
        const card = (
            <div
                className="w-60 cursor-pointer active:scale-[0.98] transition-transform"
                onClick={() => { if (url) window.open(url, '_blank', 'noopener,noreferrer'); }}
                style={{ fontFamily: `'Noto Serif','Songti SC','Georgia',serif` }}
            >
                <div
                    className="sully-chat-card-face rounded-lg overflow-hidden border border-stone-400/70 shadow-[0_3px_12px_rgba(60,50,30,0.18)]"
                    style={{ background: 'linear-gradient(170deg,#faf6ec 0%,#f3ecdb 100%)' }}
                >
                    {/* 报头 */}
                    <div className="px-3 pt-2 pb-1.5 border-b-2 border-double border-stone-500/60 sully-chat-card-header">
                        <div className="flex items-center justify-between text-stone-500">
                            <span className="text-[8.5px] tracking-[0.3em] uppercase font-bold sully-chat-card-label">SullyOS·糯米机 Daily</span>
                            <span className="text-[8.5px] tracking-wide sully-chat-card-time">{dateStr} · 号外</span>
                        </div>
                    </div>
                    {/* 栏目标签 */}
                    <div className="px-3 pt-2.5">
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-white bg-red-700 px-1.5 py-[1px] tracking-wide shadow-sm sully-chat-card-source">
                            <span className="text-[8px]">▌</span>{source}
                        </span>
                    </div>
                    {/* 标题 */}
                    <div className="px-3 pt-1.5 pb-2 sully-chat-card-body">
                        <p
                            className="text-[15px] leading-[1.35] font-black text-stone-900 sully-chat-card-title"
                            style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                        >
                            {title}
                        </p>
                        {desc && (
                            <p
                                className="text-[11px] leading-snug text-stone-600 mt-1 sully-chat-card-desc"
                                style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                            >
                                {desc}
                            </p>
                        )}
                    </div>
                    {/* 页脚 */}
                    <div className="px-3 py-1.5 flex items-center justify-between border-t border-stone-400/50 sully-chat-card-footer">
                        <span className="text-[9px] text-stone-500 italic sully-chat-card-note">{charName || 'Ta'} 转给你看</span>
                        {url
                            ? <span className="text-[10px] text-red-700 font-bold tracking-wide sully-chat-card-action">查看原文 ›</span>
                            : <span className="text-[9px] text-stone-400 sully-chat-card-source">热点速读</span>}
                    </div>
                </div>
            </div>
        );
        return commonLayout(card);
    }

    if (m.type === 'html_card') {
        const meta: any = m.metadata || {};
        const html: string = (typeof meta.htmlSource === 'string' && meta.htmlSource) ? meta.htmlSource : '';
        if (!html) {
            // 元数据丢了 (老消息或导入数据), 给个友好占位
            return commonLayout(
                <div className="px-4 py-3 rounded-2xl bg-fuchsia-50 text-fuchsia-500 text-xs italic border border-fuchsia-100">
                    [HTML 卡片数据缺失]
                </div>
            );
        }
        // 渲染逻辑抽到共享组件 components/chat/HtmlCard.tsx（群聊共用），行为不变
        return commonLayout(<HtmlCard html={html} cspImageUrls={customAppCardImageUrls(meta)} />);
    }

    if (m.type === 'friend_feed_share_card' && m.metadata?.friendFeedShare) {
        return commonLayout(<FriendFeedShareCard share={m.metadata.friendFeedShare}/>);
    }
    if (m.type === 'social_card' && m.metadata?.post) {
        const post = m.metadata.post;
        // If the saved image is a raw twemoji codepoint (eg "2728"), convert it to the actual emoji character;
        // otherwise leave whatever the AI / user picked unchanged.
        const rawImage: string | undefined = post.images?.[0];
        let displayImage: string | undefined = rawImage;
        if (typeof rawImage === 'string' && /^[0-9a-fA-F-]+$/.test(rawImage)) {
            try {
                const points = rawImage.split('-').map(c => parseInt(c, 16)).filter(n => Number.isFinite(n));
                if (points.length > 0) displayImage = String.fromCodePoint(...points);
            } catch {}
        }
        return commonLayout(
            <div className="sully-chat-card-face w-64 bg-white rounded-xl overflow-hidden shadow-sm border border-slate-100 cursor-pointer active:opacity-90 transition-opacity">
                <div className="sully-chat-card-media h-32 w-full flex items-center justify-center text-6xl relative overflow-hidden" style={{ background: post.bgStyle || '#fce7f3' }}>
                    {displayImage || <img src={twemojiUrl('1f4c4')} alt="document" className="w-12 h-12 sully-chat-card-icon" />}
                    <div className="absolute bottom-0 left-0 w-full p-2 bg-gradient-to-t from-black/30 to-transparent">
                        <div className="text-white text-xs font-bold line-clamp-1 sully-chat-card-title">{post.title}</div>
                    </div>
                </div>
                <div className="p-3 sully-chat-card-body">
                    <div className="flex items-center gap-2 mb-2">
                        <TokenImg value={post.authorAvatar} className="w-4 h-4 rounded-full sully-chat-card-avatar" />
                        <span className="text-[10px] text-slate-500 sully-chat-card-subtitle">{post.authorName}</span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed sully-chat-card-desc">{post.content}</p>
                    <div className="mt-2 pt-2 border-t border-slate-50 flex items-center gap-1 text-[10px] text-slate-400 sully-chat-card-footer">
                        <span className="text-red-400 sully-chat-card-source">Spark</span> • 笔记分享
                    </div>
                </div>
            </div>
        );
    }

    if (m.type === 'social_profile_card' && m.metadata?.sparkProfile) {
        return commonLayout(<SparkProfileCard profile={m.metadata.sparkProfile} />);
    }

    // --- Score Card Rendering (Songwriting & Quiz) ---
    if (m.type === 'score_card') {
        const pack = stickerCard(m);
        if (pack) return commonLayout(<div {...interactionProps}><StickerDeliveryCard card={pack}/></div>);
        let scoreData: any = null;
        try { scoreData = m.metadata?.scoreCard || JSON.parse(m.content); } catch {}

        if (scoreData?.type === 'pet_postcard' || scoreData?.type === 'pet_view_card') {
            return commonLayout(<PetChatCard data={scoreData} />, true);
        }
        if (scoreData?.type === 'lifesim_reset_card') {
            return commonLayout(<LifeSimResetCardView card={scoreData} />);
        }

        const yearReview = parseYearReviewCard(scoreData);
        if (yearReview) return commonLayout(<YearReviewChatCardView card={yearReview} interactionProps={interactionProps} selectionMode={selectionMode} renderOverlay={renderChatOverlayPortal} />);

        if (scoreData?.type === 'qixi_event_card') {
            return commonLayout(<QixiEventCardView card={scoreData} timestamp={m.timestamp} interactionProps={interactionProps} />);
        }

        if (scoreData?.type === 'christmas_event_card') {
            const replay = !selectionMode && !m.groupId && m.role === 'assistant' && m.metadata?.christmasEventCard === true
                && scoreData.runId && m.metadata.christmasRunId === scoreData.runId
                ? { charId: m.charId, portal: renderChatOverlayPortal } : undefined;
            return commonLayout(<ChristmasEventCardView card={scoreData} timestamp={m.timestamp} interactionProps={interactionProps} replay={replay} />);
        }

        // Guidebook End Card
        if (scoreData?.type === 'guidebook_card') {
            const diff = scoreData.finalAffinity - scoreData.initialAffinity;
            const isPositive = diff > 0;
            return commonLayout(
                <div className="sully-chat-card-face w-72 rounded-2xl overflow-hidden shadow-md" style={{ border: '1.5px solid rgba(200,185,190,0.4)', background: 'linear-gradient(180deg, #f0ebe8 0%, #fff 25%, #ece6e9 100%)' }} {...interactionProps}>
                    {/* Header bar */}
                    <div className="px-4 pt-3 pb-2 flex items-center gap-2.5 sully-chat-card-header" style={{ borderBottom: '1px solid rgba(200,185,190,0.2)', background: 'linear-gradient(135deg, rgba(200,185,190,0.2), rgba(190,175,195,0.15))' }}>
                        {scoreData.charAvatar ? (
                            <TokenImg value={scoreData.charAvatar} className="w-9 h-9 rounded-xl object-cover shadow-sm shrink-0 sully-chat-card-avatar" style={{ boxShadow: '0 0 0 2px rgba(180,165,170,0.4)' }} />
                        ) : (
                            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0 sully-chat-card-avatar" style={{ background: 'linear-gradient(135deg, #b8909a, #a07880)' }}>{scoreData.charName?.[0] || '?'}</div>
                        )}
                        <div className="flex-1 min-w-0">
                            <div className="text-[9px] font-bold tracking-widest uppercase sully-chat-card-label" style={{ color: '#9b8a8e' }}>攻略本 · 结算报告</div>
                            <div className="text-xs font-bold truncate sully-chat-card-title" style={{ color: '#5a4a50' }}>「{scoreData.title}」</div>
                        </div>
                        <div className={`text-lg font-black shrink-0 ${isPositive ? 'text-emerald-500' : diff < 0 ? 'text-red-400' : 'text-slate-400'} sully-chat-card-value`}>
                            {isPositive ? '+' : ''}{diff}
                        </div>
                    </div>

                    {/* Body */}
                    <div className="px-4 py-3 space-y-2.5 sully-chat-card-body">
                        {/* Affinity bar */}
                        <div className="flex items-center gap-2">
                            <span className="text-[9px] font-bold shrink-0 sully-chat-card-label" style={{ color: '#9b8a8e' }}>好感度</span>
                            <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(230,220,225,0.6)' }}>
                                <div className="sully-chat-meter-fill h-full rounded-full transition-all" style={{ width: `${Math.min(Math.max((scoreData.finalAffinity + 100) / 200 * 100, 2), 100)}%`, background: isPositive ? 'linear-gradient(90deg, #c9b1bd, #b8909a)' : 'linear-gradient(90deg, #c8a0a8, #b87880)' }} />
                            </div>
                            <span className="text-[9px] font-mono font-bold shrink-0 sully-chat-card-value" style={{ color: '#8b7a7e' }}>{scoreData.finalAffinity}</span>
                        </div>

                        {/* Verdict */}
                        {scoreData.charVerdict && (
                            <div className="text-xs leading-relaxed italic sully-chat-card-quote" style={{ color: '#5a4a50' }}>
                                "{scoreData.charVerdict}"
                            </div>
                        )}

                        {/* New Insight (the juicy part) */}
                        {scoreData.charNewInsight && (
                            <div className="rounded-xl px-3 py-2 sully-chat-card-item" style={{ background: 'linear-gradient(135deg, rgba(215,230,248,0.6), rgba(200,220,245,0.45))', border: '1px solid rgba(150,185,225,0.35)' }}>
                                <div className="text-[9px] font-bold mb-1 flex items-center gap-1 sully-chat-card-label" style={{ color: '#4a6a92' }}>
                                    <span>◆</span> 这局游戏让我发现的你
                                </div>
                                <div className="text-xs leading-relaxed italic sully-chat-card-desc" style={{ color: '#2a4a68' }}>
                                    {scoreData.charNewInsight}
                                </div>
                            </div>
                        )}

                        {/* Rounds info */}
                        <div className="flex items-center justify-between pt-1 sully-chat-card-footer" style={{ borderTop: '1px solid rgba(200,185,190,0.15)' }}>
                            <span className="text-[9px] sully-chat-card-value" style={{ color: '#c0b0b5' }}>{scoreData.rounds} 回合</span>
                            <span className="text-[9px] font-bold sully-chat-card-source" style={{ color: '#9b8a8e' }}>攻略本 ♥</span>
                        </div>
                    </div>
                </div>
            );
        }

        // White Day Quiz Card
        if (scoreData?.type === 'whiteday_card') {
            const passed = scoreData.passed;
            return commonLayout(
                <div className="sully-chat-card-face w-72 rounded-2xl overflow-hidden shadow-md" style={{ background: 'linear-gradient(180deg, #fff8f0 0%, #fff 30%, #fdf3e8 100%)', border: '1.5px solid rgba(251,191,110,0.4)' }} {...interactionProps}>
                    {/* Header */}
                    <div className="px-4 pt-3 pb-2.5 flex items-center gap-2.5 sully-chat-card-header" style={{ background: 'linear-gradient(135deg, rgba(251,191,110,0.25), rgba(249,168,96,0.15))', borderBottom: '1px solid rgba(251,191,110,0.2)' }}>
                        {scoreData.charAvatar ? (
                            <TokenImg value={scoreData.charAvatar} className="w-9 h-9 rounded-xl object-cover shadow-sm shrink-0 sully-chat-card-avatar" style={{ boxShadow: '0 0 0 2px rgba(251,191,110,0.4)' }} />
                        ) : (
                            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0 sully-chat-card-avatar" style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)' }}>{scoreData.charName?.[0] || '?'}</div>
                        )}
                        <div className="flex-1 min-w-0">
                            <div className="text-[9px] font-bold tracking-widest sully-chat-card-label" style={{ color: '#b45309' }}>白色情人节 · 默契测验</div>
                            <div className="text-xs font-bold truncate sully-chat-card-title" style={{ color: '#78350f' }}>{scoreData.charName}</div>
                        </div>
                        <div className="shrink-0 text-right">
                            <div className={`text-lg font-black ${passed ? 'text-amber-500' : 'text-slate-400'} sully-chat-card-value`}>
                                {scoreData.score}<span className="text-xs opacity-60">/{scoreData.total}</span>
                            </div>
                            <div className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${passed ? 'bg-amber-100 text-amber-600' : 'bg-slate-100 text-slate-500'} sully-chat-card-badge`}>
                                {passed ? '解锁 🍫' : '未达标'}
                            </div>
                        </div>
                    </div>
                    {/* Questions list */}
                    <div className="px-3 py-2.5 flex flex-col gap-2 sully-chat-card-body">
                        {scoreData.questions?.map((q: any, i: number) => (
                            <div key={i} className="flex items-start gap-2 sully-chat-card-item">
                                <span className={`text-xs font-bold shrink-0 mt-0.5 ${q.isCorrect ? 'text-emerald-500' : 'text-red-400'} sully-chat-card-icon`}>
                                    {q.isCorrect ? '✓' : '✗'}
                                </span>
                                <div className="flex-1 min-w-0">
                                    <p className="text-[11px] font-medium leading-tight sully-chat-card-title" style={{ color: '#4a3520' }}>{q.question}</p>
                                    <p className="text-[10px] mt-0.5 sully-chat-card-desc" style={{ color: q.isCorrect ? '#6b7280' : '#dc2626' }}>
                                        你选：{q.userAnswer}
                                    </p>
                                    {!q.isCorrect && (
                                        <p className="text-[10px] sully-chat-card-note" style={{ color: '#059669' }}>正确：{q.correctAnswer}</p>
                                    )}
                                    {q.review && (
                                        <p className="text-[10px] italic mt-0.5 sully-chat-card-quote" style={{ color: '#92400e' }}>「{q.review}」</p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                    {/* Final dialogue */}
                    {scoreData.finalDialogue && (
                        <div className="px-3 pb-3">
                            <div className="text-[11px] rounded-xl px-3 py-2 leading-relaxed sully-chat-card-quote" style={{ background: passed ? 'rgba(251,191,110,0.15)' : 'rgba(0,0,0,0.04)', color: '#78350f', border: '1px solid rgba(251,191,110,0.2)' }}>
                                {scoreData.finalDialogue}
                            </div>
                        </div>
                    )}
                    <div className="px-3 pb-2.5 flex justify-end sully-chat-card-footer">
                        <span className="text-[9px] sully-chat-card-source" style={{ color: '#d97706' }}>2026.3.14 白色情人节 🍫</span>
                    </div>
                </div>
            );
        }

        // Quiz Card
        if (scoreData?.type === 'quiz_card') {
            const pct = scoreData.scorePercent || 0;
            const gradientClass = pct === 100 ? 'from-emerald-400 to-teal-500' : pct >= 60 ? 'from-amber-400 to-orange-500' : 'from-red-400 to-rose-500';
            return commonLayout(
                <div className="sully-chat-card-face w-64 bg-white rounded-xl overflow-hidden shadow-sm border border-slate-100" {...interactionProps}>
                    <div className={`sully-chat-card-banner h-24 w-full bg-gradient-to-br ${gradientClass} flex flex-col items-center justify-center text-white relative`}>
                        <div className="text-3xl font-bold sully-chat-card-value">{scoreData.score}<span className="text-lg opacity-70">/{scoreData.total}</span></div>
                        <div className="text-[10px] opacity-80 mt-1 sully-chat-card-note">{pct}%</div>
                    </div>
                    <div className="p-3 sully-chat-card-body">
                        <div className="text-xs font-bold text-slate-800 truncate sully-chat-card-title">{scoreData.courseTitle}</div>
                        <div className="text-[10px] text-slate-500 truncate mt-0.5 sully-chat-card-subtitle">{scoreData.chapterTitle}</div>
                        <div className="mt-2 pt-2 border-t border-slate-50 flex items-center gap-1 text-[10px] text-emerald-500 sully-chat-card-footer">
                            <img src={twemojiUrl('1f4dd')} alt="" className="w-3 h-3 inline-block" /> 刷题报告
                        </div>
                    </div>
                </div>
            );
        }

        // === Like 520 Card === (必须放在 if (scoreData) 兜底前)
        if (scoreData?.type === 'like520_card') {
            return commonLayout(<Like520ChatCard data={scoreData} />);
        }

        if (scoreData) {
            const coverGradients: Record<string, string> = {
                sunset: 'from-orange-400 via-pink-500 to-purple-600',
                ocean: 'from-cyan-400 via-blue-500 to-indigo-600',
                forest: 'from-emerald-400 via-green-500 to-teal-600',
                midnight: 'from-slate-700 via-indigo-900 to-black',
                cherry: 'from-pink-300 via-rose-400 to-red-500',
                lavender: 'from-purple-300 via-violet-400 to-fuchsia-500',
                golden: 'from-yellow-300 via-amber-400 to-orange-500',
                monochrome: 'from-slate-200 via-slate-300 to-slate-400',
            };
            const gradient = coverGradients[scoreData.coverStyle] || coverGradients.sunset;
            return commonLayout(
                <div className="sully-chat-card-face w-64 bg-white rounded-xl overflow-hidden shadow-sm border border-slate-100 cursor-pointer active:opacity-90 transition-opacity" {...interactionProps}>
                    <div data-default-cover={scoreData.coverStyle ? undefined : 'true'} className={`sully-chat-card-media h-28 w-full bg-gradient-to-br ${gradient} flex flex-col items-center justify-center text-white relative`}>
                        <div className="text-3xl mb-1 sully-chat-card-icon">{scoreData.genreIcon || <img src={twemojiUrl('1f3b5')} alt="music" className="w-8 h-8" />}</div>
                        <div className="font-bold text-sm sully-chat-card-title">{scoreData.title}</div>
                        {scoreData.subtitle && <div className="text-[10px] opacity-80 sully-chat-card-subtitle">{scoreData.subtitle}</div>}
                        {scoreData.status === 'completed' && (
                            <div className="absolute top-2 right-2 bg-white/20 backdrop-blur-sm px-1.5 py-0.5 rounded text-[9px] sully-chat-card-badge">已完成</div>
                        )}
                    </div>
                    <div className="p-3 sully-chat-card-body">
                        <div className="flex items-center gap-2 mb-2 text-[10px] text-slate-500 sully-chat-card-note">
                            <span>{scoreData.genre}</span>
                            <span>·</span>
                            <span>{scoreData.moodIcon} {scoreData.mood}</span>
                            <span>·</span>
                            <span>{scoreData.lineCount} 行</span>
                        </div>
                        {scoreData.lyrics && (
                            <p className="text-xs text-slate-600 line-clamp-3 leading-relaxed whitespace-pre-wrap sully-chat-card-desc">{scoreData.lyrics.substring(0, 100)}</p>
                        )}
                        <div className="mt-2 pt-2 border-t border-slate-50 flex items-center gap-1 text-[10px] text-fuchsia-500 sully-chat-card-footer">
                            <img src={twemojiUrl('1f3b5')} alt="" className="w-3 h-3 inline-block" /> 乐谱分享
                        </div>
                    </div>
                </div>
            );
        }

    }

    if (m.type === 'transfer') {
        return <TransferCard m={m} isUser={isUser} charName={charName} commonLayout={commonLayout} selectionMode={selectionMode} onResolveTransfer={onResolveTransfer} initiallyOpen={previewTransferOpen} />;
    }

    if (m.type === 'contract_card') return commonLayout(<ContractCardMessage message={m} selecting={selectionMode} />);

    if (m.type === 'life_card') {
        return <LifeRecordCard m={m} charName={charName} commonLayout={commonLayout} selectionMode={selectionMode} onResolveLifeRecord={onResolveLifeRecord} />;
    }

    if (m.type === 'app_shortcut_card') {
        // 数据可能来自别人的备份，形状不对整条不画，不留一个只有头像的空行
        if (!customAppShortcutCardView(m.metadata?.appShortcut, [])) return null;
        return commonLayout(<AppShortcutCard data={m.metadata?.appShortcut} messageId={m.id} scene={m.groupId ? 'group.groupChat' : 'chat.private'} initiatorId={m.charId} selectionMode={selectionMode} />);
    }

    if (m.type === 'collaboration_file') {
        const fileName = String(m.metadata?.fileName || m.content || '未命名文件');
        const mimeType = String(m.metadata?.mimeType || 'application/octet-stream');
        const rawSize = Number(m.metadata?.fileSize || 0);
        const fileSize = rawSize >= 1024 * 1024
            ? `${(rawSize / (1024 * 1024)).toFixed(rawSize >= 10 * 1024 * 1024 ? 0 : 1)} MB`
            : rawSize >= 1024 ? `${Math.max(1, Math.round(rawSize / 1024))} KB` : `${rawSize || 0} B`;
        const extension = String(m.metadata?.format || fileName.split('.').pop() || 'FILE').toUpperCase().slice(0, 8);
        const isPdf = extension === 'PDF' || mimeType.includes('pdf');
        const isWord = ['DOC', 'DOCX'].includes(extension) || mimeType.includes('wordprocessingml');
        const isInstallable = m.metadata?.collaborationAttachmentKind === 'installable' || mimeType.includes('vnd.sullyos.installable');
        const displayExtension = isInstallable ? '作品' : extension;
        const accentClass = isInstallable
            ? 'bg-violet-50 text-violet-600 border-violet-100'
            : isPdf
            ? 'bg-rose-50 text-rose-600 border-rose-100'
            : isWord ? 'bg-blue-50 text-blue-600 border-blue-100' : 'bg-slate-100 text-slate-600 border-slate-200';
        const badgeClass = isInstallable ? 'bg-violet-600' : isPdf ? 'bg-rose-600' : isWord ? 'bg-blue-600' : 'bg-slate-600';
        const openFile = async (event: React.MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            if (selectionMode) {
                onToggleSelect(m.id);
                return;
            }
            if (!onOpenCollaborationFile || openingCollaborationFile) return;
            setOpeningCollaborationFile(true);
            try {
                await onOpenCollaborationFile(m);
            } finally {
                setOpeningCollaborationFile(false);
            }
        };
        return commonLayout(
            <button
                type="button"
                onClick={openFile}
                disabled={openingCollaborationFile && !selectionMode}
                className="sully-chat-card-face sully-collaboration-file group w-[min(276px,72vw)] overflow-hidden rounded-[18px] border border-slate-200/90 bg-white text-left shadow-[0_8px_24px_rgba(15,23,42,0.08)] transition-[transform,box-shadow,opacity] duration-150 active:scale-[0.985] disabled:opacity-70"
                aria-label={`打开文件 ${fileName}`}
            >
                <span className="flex min-w-0 items-center gap-3.5 px-3.5 py-3.5">
                    <span className={`sully-collaboration-file-icon relative grid h-12 w-11 shrink-0 place-items-center rounded-[13px] border ${accentClass}`}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6" aria-hidden="true">
                            <path d="M7 3.75h6.75L18.5 8.5v11.75H7z" />
                            <path d="M13.5 3.75V8.5h5" />
                        </svg>
                        <span className={`absolute -bottom-1 rounded-[5px] px-1.5 py-[1px] text-[7px] font-black tracking-[0.08em] text-white ${badgeClass} sully-chat-card-badge`}>{displayExtension}</span>
                    </span>
                    <span className="sully-collaboration-file-meta min-w-0 flex-1">
                        <span className="sully-collaboration-file-name block max-h-[2.7em] overflow-hidden break-words text-[13px] font-semibold leading-[1.35] text-slate-800">{fileName}</span>
                        <span className="sully-collaboration-file-detail mt-1.5 block text-[10px] font-medium tracking-wide text-slate-400">{displayExtension} · {fileSize}</span>
                    </span>
                    <span className="sully-collaboration-file-action grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 transition-colors group-hover:text-slate-700">
                        {openingCollaborationFile ? (
                            <svg viewBox="0 0 24 24" fill="none" className="h-[18px] w-[18px] animate-spin" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" opacity=".22"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></svg>
                        ) : isInstallable ? (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/></svg>
                        ) : (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true"><path d="M12 3v12"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/></svg>
                        )}
                    </span>
                </span>
                <span className="block border-t border-slate-100 px-3.5 py-2 text-[9px] font-semibold tracking-[0.12em] text-slate-400 sully-chat-card-footer">协同工作 · {isInstallable ? '可安装作品' : '原始文件'}</span>
            </button>
        );
    }

    // 表情气泡默认尺寸 160→96（吸收社区美化的共识尺寸）。sully-emoji-msg 是给自定义 CSS 用的
    // 稳定锚点——旧美化代码锚在 .max-w-\[160px\] 类名上，类名一变就失配（恰好无缝退休：
    // 新默认就是它们想要的 96px）；以后想改尺寸请选择器写 .sully-emoji-msg，不再锚类名。
    if (m.type === 'emoji') {
        return commonLayout(
            m.content ? (
                <EmojiImage value={m.content} inMessage={!!onMediaLoad} eager={isLatestMessage} className="sully-emoji-msg max-w-[var(--sully-emoji-size,96px)] max-h-[var(--sully-emoji-size,96px)] w-auto h-auto object-contain hover:scale-105 transition-transform drop-shadow-md active:scale-95" loading={isLatestMessage ? 'eager' : 'lazy'} decoding="async" />
            ) : (
                <div className="px-3 py-2 rounded-2xl bg-slate-100 text-slate-400 text-xs italic">[表情已丢失]</div>
            )
        );
    }

    if (m.type === 'image') {
        return commonLayout(
            <div className="relative group">
                {m.content ? (
                    <ChatImage
                        value={m.content}
                        messageId={m.id}
                        inMessage={!!onMediaLoad}
                        selectionMode={selectionMode}
                        eager={isLatestMessage}
                        onLoad={() => onMediaLoad?.(m.id)}
                    />
                ) : (
                    <div className="px-4 py-6 rounded-2xl bg-slate-100 text-slate-400 text-xs italic text-center min-w-[120px]">[图片已丢失]</div>
                )}
            </div>
        );
    }

    // --- Dynamic Style Generation for Bubble ---
    const cornerRadii = resolveBubbleCornerRadii(styleConfig);
    const borderObj: React.CSSProperties = {
        borderTopLeftRadius: `${cornerRadii.topLeft}px`,
        borderTopRightRadius: `${cornerRadii.topRight}px`,
        borderBottomRightRadius: `${cornerRadii.bottomRight}px`,
        borderBottomLeftRadius: `${cornerRadii.bottomLeft}px`,
    };
    const hideBubbleTail = shouldHideBubbleTail(styleConfig.tailMode, isLastInGroup);
    const bubbleGroupClasses = [
        isFirstInGroup ? 'sully-bubble-group-first' : '',
        isLastInGroup ? 'sully-bubble-group-last' : '',
        hideBubbleTail ? 'sully-bubble-tail-hidden' : 'sully-bubble-tail-visible',
    ].filter(Boolean).join(' ');

    // Container style (BackgroundColor + Opacity) with bubble variant
    const containerStyle: React.CSSProperties = {
        backgroundColor: bubbleVariant === 'outline' ? 'transparent' : styleConfig.backgroundColor,
        opacity: styleConfig.opacity,
        ...borderObj,
        ...(bubbleVariant === 'outline' ? { border: `2px solid ${styleConfig.backgroundColor}`, boxShadow: 'none' } : {}),
        ...(bubbleVariant === 'shadow' ? { boxShadow: '0 4px 12px rgba(0,0,0,0.12)' } : {}),
        ...(bubbleVariant === 'flat' ? { boxShadow: 'none' } : {}),
        ...(bubbleVariant === 'wechat' ? { boxShadow: 'none', border: '1px solid rgba(15,23,42,0.05)' } : {}),
        ...(bubbleVariant === 'ios'
            ? {
                  boxShadow: '0 10px 24px rgba(148,163,184,0.16)',
                  border: '1px solid rgba(255,255,255,0.75)',
                  ...(isReducedBlurActive() ? {} : { backdropFilter: 'blur(12px)' }),
              }
            : {}),
    };

    const sarSurfaceText = typeof m.metadata?.sarModuleSurface?.surface === 'string'
        ? m.metadata.sarModuleSurface.surface.trim()
        : '';
    const hasSarSurface = !!sarSurfaceText;
    const rawContent = hasSarSurface && !showSarTruth ? sarSurfaceText : m.content;

    // 语音文字（转文字面板 / 语音条预览）显示前：先洗 MiniMax 标记，再洗鱼声情绪 cue，
    // 两家服务商的演出标记都不会漏给用户看。
    // 旧数据里口播文本可能混着整块字幕（字幕曾写进语音标签里），字幕另有一行显示，这里剥掉。
    const cleanVoiceText = (t?: string | null) => stripFishCuesForDisplay(cleanVoiceMarkupForDisplay((t ?? '').replace(/<字幕>[\s\S]*?<\/字幕>/g, '')), { englishDirections: true });

    // 引用快照原样存着 %%BILINGUAL%% 等原始标记（双语消息），预览前先清洗。
    // 历史快照里还可能原样躺着图片令牌 / data: / 图床 URL（用户侧引用图片消息时曾直接落库），
    // 那种值洗不出正文、截 10 个字就是一串 `blobref:b_`，交给写入端同一个快照函数换成占位符。
    const replyPreview = m.replyTo
        ? (isImageValue(m.replyTo.content)
            ? buildReplySnapshotContent({ content: m.replyTo.content })
            : cleanBubbleText(m.replyTo.content) || m.replyTo.content)
        : '';

    // Parse %%BILINGUAL%% for bilingual display (langA = "选" language, langB = "译" language)
    const userVoice = isUser && m.type === 'text' && (m.metadata?.userVoice === 'recorded' || m.metadata?.userVoice === 'typed');
    const bilingualIdx = userVoice ? -1 : rawContent.toLowerCase().indexOf('%%bilingual%%');
    const hasBilingual = bilingualIdx !== -1;
    // 判空和落库用同一条规则（docs/chat-message-visibility.md「没有字的气泡」）。用户自己发的不删也不隐藏。
    const visibleText = (raw: string) => {
        const cleaned = cleanBubbleText(raw, { keepVoiceCues: isUser });
        return hasVisibleBubbleText(cleaned, { keepVoiceCues: isUser }) ? cleaned : '';
    };
    const langAText = visibleText(hasBilingual ? rawContent.substring(0, bilingualIdx) : rawContent);
    const langBText = hasBilingual ? visibleText(rawContent.substring(bilingualIdx + '%%BILINGUAL%%'.length)) : '';
    const showUserRaw = isUser && !langAText && !userVoice && hasVisibleCharacter(rawContent);
    // 原文没有字时直接显示译文，不出切换按钮。
    const langAContent = showUserRaw ? rawContent.trim() : langAText || langBText;
    const langBContent = langAText ? langBText : '';

    // Display: 默认点击切换；可选“直接展开”时，上方原文 + 下方译文同时显示。
    const showExpandedTranslation = Boolean(translationEnabled && translationExpanded && hasBilingual && langBContent);
    const displayContent = userVoice ? '' : showExpandedTranslation
        ? langAContent
        : (isShowingTarget && langBContent) ? langBContent : langAContent;
    const showTranslateButton = translationEnabled && !showExpandedTranslation && hasBilingual && langBContent;

    // Check if raw content has a <语音> tag (voice-only message that hasn't been TTS'd yet).
    // 未闭合的开标签也算 (历史坏数据: 语音块曾被 chunkText 切碎, 开标签落单) —
    // 当语音条渲染 + 转文字兜底, 而不是把原始标签漏给用户看。
    const voiceMarkupContent = hasSarSurface && !showSarTruth && /<[语語]音[^>]*>/.test(sarSurfaceText)
        ? sarSurfaceText
        : m.content;
    const hasVoiceTag = userVoice || (!isUser && /<[语語]音[^>]*>/.test(voiceMarkupContent));
    // Spoken text inside the <语音> tag — lets the placeholder bar offer a 转文字 toggle
    // even when no audio was synthesized (e.g. character has no MiniMax voice configured),
    // so fake voice messages stay readable just like real ones.
    // 配对优先; 配不上 (未闭合) 就取开标签之后的全部内容。
    const voiceTagText = userVoice ? m.content : hasVoiceTag ? cleanVoiceText((
        voiceMarkupContent.match(/<[语語]音[^>]*>([\s\S]*?)<\/\s*[语語]音\s*>/)?.[1]
        ?? voiceMarkupContent.match(/<[语語]音[^>]*>([\s\S]*)$/)?.[1]
        ?? ''
    ).replace(/<字幕>[\s\S]*?<\/字幕>/g, '').trim()) : '';
    const voiceSubtitleText = cleanVoiceText(
        voiceMarkupContent.match(/<字幕>([\s\S]*?)<\/字幕>/)?.[1] || '',
    );
    const generatedVoiceText = showSarTruth && hasSarSurface && voiceTagText
        ? voiceTagText
        : cleanVoiceText(voiceData?.spokenText);
    const generatedVoiceSubtitle = showSarTruth && hasSarSurface
        ? voiceSubtitleText
        : cleanVoiceText(voiceData?.originalText);
    const hasVoiceContent = voiceData?.url || voiceLoading || hasVoiceTag;
    // Don't render empty bubbles (e.g. messages that were just "---"), unless voice data exists or pending
    // 旧消息里心象挂在这种空行上的，只画心象卡。
    if (!displayContent && !hasVoiceContent) return thinkingChainNode ? commonLayout(null) : null;

    // Voice-only messages (no display text, only voice bar): skip bubble styling
    const isVoiceOnlyMsg = !displayContent && hasVoiceContent && (!isUser || userVoice) && m.type === 'text';

    // 外语语音消息：语音条展开区（转文字）本身就完整呈现「口播原文 + 中文翻译」两行，
    // 顶部气泡再渲染一遍 displayContent 就成了重复——翻译模式下顶部是中文、语音条翻译行
    // 也是中文，用户看到两份一样的翻译。这类消息把双语文字统一收进语音条，
    // 顶部不再重复渲染正文，也不再显示（此时已无意义的）译/原文切换按钮。
    const isForeignVoiceMsg = !isUser && m.type === 'text' && !!voiceData?.url && !!voiceData?.lang && !!cleanVoiceText(voiceData?.spokenText);

    return commonLayout(
        <div className={isVoiceOnlyMsg
            ? `relative ${suppressEntranceAnimation ? '' : 'animate-fade-in'}`
            : `relative ${bubbleVariant === 'flat' || bubbleVariant === 'outline' || bubbleVariant === 'wechat' ? '' : 'shadow-sm '}px-5 py-3 ${suppressEntranceAnimation ? '' : 'animate-fade-in'} ${bubbleVariant === 'outline' ? '' : 'border border-black/5 '}active:scale-[0.98] transition-transform overflow-visible ${isUser ? 'sully-bubble-user' : 'sully-bubble-ai'} ${bubbleGroupClasses}`}
            style={isVoiceOnlyMsg ? undefined : containerStyle}>

            {/* Layer 1: Background Image with Independent Opacity */}
            {bubbleBgUrl && (
                <div
                    className="absolute inset-0 bg-cover bg-center pointer-events-none z-0"
                    style={{
                        backgroundImage: `url(${bubbleBgUrl})`,
                        opacity: styleConfig.backgroundImageOpacity ?? 0.5,
                        borderRadius: 'inherit'
                    }}
                />
            )}

            {/* Layer 2: Decoration Sticker (Custom Position) */}
            {styleConfig.decoration && (
                <ChatTokenImg
                    value={styleConfig.decoration}
                    className="absolute z-10 w-8 h-8 object-contain drop-shadow-sm pointer-events-none"
                    style={{
                        left: `${styleConfig.decorationX ?? (isUser ? 90 : 10)}%`,
                        top: `${styleConfig.decorationY ?? -10}%`,
                        transform: `translate(-50%, -50%) scale(${styleConfig.decorationScale ?? 1}) rotate(${styleConfig.decorationRotate ?? 0}deg)`
                    }}
                    alt=""
                />
            )}

            {/* Layer 3: Reply/Quote Block */}
            {m.replyTo && (
                <MessageReplyQuote name={m.replyTo.name} text={replyPreview.length > 10 ? replyPreview.slice(0, 10) + '...' : replyPreview} />
            )}

            {/* Layer 4: Text Content — shown when there's visible text after stripping voice tags */}
            {/* 外语语音消息把双语文字交给下方语音条渲染，顶部不再重复正文 */}
            {displayContent && !isForeignVoiceMsg && (
            <ChatTranslationText className="sully-chat-prose relative z-10 text-[15px] leading-relaxed whitespace-pre-wrap break-normal [overflow-wrap:anywhere] select-text" style={{ color: styleConfig.textColor }}
                subtitle={showExpandedTranslation && translationStyle === 'subtitle' ? renderContent(langBContent) : undefined} subtitleScope={subtitleScope}>
                {showUserRaw ? displayContent : renderContent(displayContent)}
                {showExpandedTranslation && translationStyle !== 'subtitle' && (
                    <div className="mt-2.5 pt-2 border-t border-current/15">
                        <div className="mb-1 text-[9px] font-bold tracking-[0.16em] opacity-40 select-none">翻译</div>
                        {renderContent(langBContent)}
                    </div>
                )}
            </ChatTranslationText>
            )}

            {hasSarSurface && (displayContent || hasVoiceContent) && (
                <div className="sar-chat-speech-control" style={{ color: styleConfig.textColor }}>
                    <SARSpeechSwitch truth={showSarTruth} moduleTitle={m.metadata?.sarModuleSurface?.moduleTitle}
                        onToggle={() => setShowSarTruth(value => !value)} />
                </div>
            )}

            {/* Layer 5: 双语「翻译/原文」切换 —— 气泡内右下角，细分隔线压层级，小灰字克制易找 */}
            {showTranslateButton && displayContent && !isForeignVoiceMsg && (
                <div
                    className="relative z-10 mt-2 pt-1.5 flex justify-end"
                    style={{ borderTop: '1px solid rgba(127, 127, 127, 0.16)' }}
                >
                    <button
                        onClick={(e) => { e.stopPropagation(); e.preventDefault(); onTranslateToggle?.(m.id); }}
                        className="flex items-center gap-1 text-[10px] font-medium transition-opacity active:opacity-80 select-none"
                        style={{ color: styleConfig.textColor, opacity: 0.45 }}
                    >
                        {isShowingTarget ? (
                            <>
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path fillRule="evenodd" d="M7.793 2.232a.75.75 0 0 1-.025 1.06L3.622 7.25h10.003a5.375 5.375 0 0 1 0 10.75H10.75a.75.75 0 0 1 0-1.5h2.875a3.875 3.875 0 0 0 0-7.75H3.622l4.146 3.957a.75.75 0 0 1-1.036 1.085l-5.5-5.25a.75.75 0 0 1 0-1.085l5.5-5.25a.75.75 0 0 1 1.06.025Z" clipRule="evenodd" /></svg>
                                <span>{tapArea('-ml-6 -mr-7 w-[52px] min-w-[52px]')}原文</span>
                            </>
                        ) : (
                            <>
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3"><path d="M7.75 2.75a.75.75 0 0 0-1.5 0v1.258a32.987 32.987 0 0 0-3.599.278.75.75 0 1 0 .198 1.487A31.545 31.545 0 0 1 8.7 5.545 19.381 19.381 0 0 1 7.257 9.04a19.391 19.391 0 0 1-1.727-2.29.75.75 0 1 0-1.29.77 20.9 20.9 0 0 0 2.023 2.684 19.549 19.549 0 0 1-3.158 2.57.75.75 0 1 0 .86 1.229A21.056 21.056 0 0 0 7.5 11.03c1.1.95 2.3 1.79 3.593 2.49a.75.75 0 1 0 .69-1.331A19.545 19.545 0 0 1 8.46 9.89a20.893 20.893 0 0 0 1.91-4.644h2.38a.75.75 0 0 0 0-1.5h-3v-1a.75.75 0 0 0-.75-.75Z" /><path d="M12.75 10a.75.75 0 0 1 .692.462l2.5 6a.75.75 0 1 1-1.384.576l-.532-1.278h-3.052l-.532 1.278a.75.75 0 1 1-1.384-.576l2.5-6A.75.75 0 0 1 12.75 10Zm-1.018 4.26h2.036L12.75 11.6l-1.018 2.66Z" /></svg>
                                <span>{tapArea('-ml-6 -mr-7 w-[52px] min-w-[52px]')}翻译</span>
                            </>
                        )}
                    </button>
                </div>
            )}

            {/* Layer 6: Voice Bar */}
            {hasVoiceContent && (!isUser || userVoice) && m.type === 'text' && (() => {
                const vbBg = activeTheme.ai.voiceBarBg;
                const vbActiveBg = activeTheme.ai.voiceBarActiveBg;
                const vbBtn = activeTheme.ai.voiceBarBtnColor;
                const vbWave = activeTheme.ai.voiceBarWaveColor;
                const vbText = activeTheme.ai.voiceBarTextColor;
                // Voice-only mode: no visible text, voice bar is primary content.
                // 外语语音消息顶部正文已隐藏（交给语音条渲染），同样按纯语音处理，去掉多余上间距。
                const isVoiceOnly = !!voiceData?.url && (!displayContent || isForeignVoiceMsg);
                return (
                <div className={`sully-voice-bar-shell relative z-10 ${isVoiceOnly ? '' : 'mt-2.5'}`}>
                    {voiceData?.url ? (
                        <div className="max-w-[260px]">
                            <button
                                onClick={(e) => { e.stopPropagation(); e.preventDefault(); onPlayVoice?.(m.id); if (!isVoicePlaying) trackEvent('播放语音条'); }}
                                className="sully-voice-bar group flex items-center gap-2.5 w-full px-3 py-2 rounded-2xl transition-all duration-300 active:scale-[0.97] select-none"
                                style={{
                                    background: isVoicePlaying
                                        ? (vbActiveBg || 'linear-gradient(135deg, rgba(16,185,129,0.12) 0%, rgba(52,211,153,0.08) 100%)')
                                        : (vbBg || 'linear-gradient(135deg, rgba(0,0,0,0.03) 0%, rgba(0,0,0,0.06) 100%)'),
                                    border: isVoicePlaying
                                        ? `1px solid ${vbBtn ? vbBtn + '33' : 'rgba(16,185,129,0.2)'}`
                                        : '1px solid rgba(0,0,0,0.05)',
                                }}
                            >
                                {/* Play/Pause circle */}
                                <div className="sully-voice-bar-button shrink-0 w-7 h-7 rounded-full flex items-center justify-center transition-all duration-300"
                                    style={{
                                        backgroundColor: isVoicePlaying ? (vbBtn || '#10b981') : (vbBg ? 'rgba(255,255,255,0.25)' : 'rgba(148,163,184,0.2)'),
                                        boxShadow: isVoicePlaying ? `0 2px 8px ${vbBtn ? vbBtn + '4D' : 'rgba(16,185,129,0.3)'}` : 'none',
                                    }}
                                >
                                    {isVoicePlaying ? (
                                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-white"><path d="M5.75 3a.75.75 0 0 0-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 0 0 .75-.75V3.75A.75.75 0 0 0 7.25 3h-1.5ZM12.75 3a.75.75 0 0 0-.75.75v12.5c0 .414.336.75.75.75h1.5a.75.75 0 0 0 .75-.75V3.75a.75.75 0 0 0-.75-.75h-1.5Z" /></svg>
                                    ) : (
                                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill={vbBtn || '#64748b'} className="w-3 h-3 ml-0.5"><path d="M6.3 2.84A1.5 1.5 0 0 0 4 4.11v11.78a1.5 1.5 0 0 0 2.3 1.27l9.344-5.891a1.5 1.5 0 0 0 0-2.538L6.3 2.841Z" /></svg>
                                    )}
                                </div>
                                {/* Waveform bars */}
                                <div className="sully-voice-bar-wave flex-1 flex items-center gap-[3px] h-5 overflow-hidden">
                                    {[4, 10, 6, 14, 8, 12, 5, 11, 7, 13, 4, 9, 6, 11, 5, 8, 10, 7, 12, 6].map((h, i) => (
                                        <div
                                            key={i}
                                            className={`sully-voice-bar-wave-segment w-[2.5px] rounded-full transition-all duration-150 ${isVoicePlaying ? 'animate-pulse' : ''}`}
                                            style={{
                                                height: isVoicePlaying ? `${Math.max(3, h + Math.sin(i * 0.8) * 3)}px` : `${Math.max(2, h * 0.4)}px`,
                                                backgroundColor: isVoicePlaying
                                                    ? (vbWave || `rgba(16, 185, 129, ${0.4 + (h / 14) * 0.5})`)
                                                    : (vbWave ? vbWave + '60' : `rgba(148, 163, 184, ${0.25 + (h / 14) * 0.35})`),
                                                animationDelay: `${i * 60}ms`,
                                                animationDuration: `${600 + (i % 3) * 200}ms`,
                                            }}
                                        />
                                    ))}
                                </div>
                                {/* Text toggle button — always available so user can read the text */}
                                <div
                                    className={`sully-voice-bar-toggle shrink-0 ml-0.5 px-1.5 py-0.5 rounded-lg text-[9px] font-medium transition-all ${showVoiceText ? 'ring-1 ring-current/20' : ''}`}
                                    style={{
                                        color: vbText || 'rgba(100,116,139,0.7)',
                                        backgroundColor: showVoiceText ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.04)',
                                    }}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        setShowVoiceText(v => !v);
                                        if (!showVoiceText) trackEvent('把语音条转成文字');
                                    }}
                                >
                                    {tapArea('-ml-[14px] -mr-9 w-[50px] min-w-[50px]')}{showVoiceText ? '收起' : '转文字'}
                                </div>
                            </button>
                            {/* Expandable text area — shows spoken text + Chinese translation */}
                            {showVoiceText && (
                                <div>
                                    <div className="sully-voice-bar-transcript mt-1.5 px-3 py-2 rounded-xl text-[11px] leading-relaxed space-y-1"
                                        style={{
                                            backgroundColor: vbBg || 'rgba(0,0,0,0.02)',
                                            color: vbText || '#475569',
                                            border: '1px solid rgba(0,0,0,0.04)',
                                        }}
                                    >
                                        {/* When foreign lang voice: show spoken text first, then Chinese translation */}
                                        {userVoice ? (
                                            <div className="whitespace-pre-wrap">{m.content}</div>
                                        ) : voiceData.lang && voiceData.spokenText ? (
                                            <>
                                                <div className="whitespace-pre-wrap">{generatedVoiceText}</div>
                                                {(generatedVoiceSubtitle || displayContent) && (
                                                    <div
                                                        style={{ opacity: 0.65 }}
                                                        className="whitespace-pre-wrap text-[10px] mt-1 pt-1 border-t border-current/10"
                                                    >
                                                        {generatedVoiceSubtitle || displayContent}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <>
                                                {/* Default: show original text */}
                                                {(generatedVoiceSubtitle || displayContent) && (
                                                    <div className="whitespace-pre-wrap">{generatedVoiceSubtitle || displayContent}</div>
                                                )}
                                                {generatedVoiceText && (
                                                    <div
                                                        style={{ opacity: (generatedVoiceSubtitle || displayContent) ? 0.55 : 1 }}
                                                        className={`whitespace-pre-wrap ${(generatedVoiceSubtitle || displayContent) ? 'text-[10px] mt-1 pt-1 border-t border-current/10' : ''}`}
                                                    >
                                                        {generatedVoiceText}
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : voiceLoading ? (
                        <div className="sully-voice-bar sully-voice-bar-loading flex items-center gap-2 px-3 py-2 max-w-[200px] rounded-2xl" style={{ background: vbBg || 'linear-gradient(135deg, rgba(0,0,0,0.02) 0%, rgba(0,0,0,0.04) 100%)', border: '1px solid rgba(0,0,0,0.04)' }}>
                            <div className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center" style={{ backgroundColor: vbBg ? 'rgba(255,255,255,0.2)' : '#f1f5f9' }}>
                                <svg className="animate-spin h-3.5 w-3.5" style={{ color: vbBtn || '#94a3b8' }} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3.5"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path></svg>
                            </div>
                            <div className="flex-1 flex items-center gap-[3px] h-5 overflow-hidden">
                                {[...Array(14)].map((_, i) => (
                                    <div key={i} className="w-[2.5px] rounded-full animate-pulse" style={{ height: `${3 + (i % 3) * 2}px`, backgroundColor: vbWave ? vbWave + '40' : '#e2e8f0', animationDelay: `${i * 100}ms` }} />
                                ))}
                            </div>
                            <span className="text-[10px] shrink-0 animate-pulse" style={{ color: vbText || '#94a3b8' }}>合成中</span>
                        </div>
                    ) : hasVoiceTag ? (
                        /* Voice tag exists in content but no audio yet — either TTS is still
                           pending (app restart / auto-TTS) or the character has no MiniMax voice
                           configured. Offer a 转文字 toggle here too so the text stays readable,
                           aligning fake voice messages with real ones. */
                        <div className="max-w-[260px]">
                            <div
                                className="sully-voice-bar sully-voice-bar-placeholder flex items-center gap-2 px-3 py-2 rounded-2xl"
                                style={{ background: vbBg || 'linear-gradient(135deg, rgba(0,0,0,0.03) 0%, rgba(0,0,0,0.06) 100%)', border: '1px solid rgba(0,0,0,0.05)' }}
                            >
                                <button
                                    aria-label={userVoice || !onPlayVoice ? '查看语音条文字' : '播放语音条'}
                                    // 没接语音播放的地方（群聊）点了改成看文字，不留一个点了没反应的按钮
                                    onClick={(e) => { e.stopPropagation(); e.preventDefault(); if (userVoice || !onPlayVoice) setShowVoiceText(v => !v); else onPlayVoice(m.id); }}
                                    className="sully-voice-bar-button shrink-0 w-7 h-7 rounded-full flex items-center justify-center active:scale-[0.92] transition-transform"
                                    style={{ backgroundColor: vbBg ? 'rgba(255,255,255,0.25)' : 'rgba(148,163,184,0.2)' }}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill={vbBtn || '#64748b'} className="w-3 h-3 ml-0.5"><path d="M6.3 2.84A1.5 1.5 0 0 0 4 4.11v11.78a1.5 1.5 0 0 0 2.3 1.27l9.344-5.891a1.5 1.5 0 0 0 0-2.538L6.3 2.841Z" /></svg>
                                    {tapArea('-ml-[27px] -mr-[13px] w-10 min-w-10')}
                                </button>
                                <div className="sully-voice-bar-wave flex-1 flex items-center gap-[3px] h-5 overflow-hidden">
                                    {[4, 10, 6, 14, 8, 12, 5, 11, 7, 13, 4, 9, 6, 11, 5, 8, 10, 7, 12, 6].map((h, i) => (
                                        <div key={i} className="sully-voice-bar-wave-segment w-[2.5px] rounded-full" style={{ height: `${Math.max(2, h * 0.4)}px`, backgroundColor: vbWave ? vbWave + '60' : `rgba(148, 163, 184, ${0.25 + (h / 14) * 0.35})` }} />
                                    ))}
                                </div>
                                {(voiceTagText || displayContent) ? (
                                    <div
                                        className={`sully-voice-bar-toggle shrink-0 ml-0.5 px-1.5 py-0.5 rounded-lg text-[9px] font-medium transition-all ${showVoiceText ? 'ring-1 ring-current/20' : ''}`}
                                        style={{
                                            color: vbText || 'rgba(100,116,139,0.7)',
                                            backgroundColor: showVoiceText ? 'rgba(0,0,0,0.08)' : 'rgba(0,0,0,0.04)',
                                        }}
                                        onClick={(e) => { e.stopPropagation(); e.preventDefault(); setShowVoiceText(v => !v); if (!showVoiceText) trackEvent('把语音条转成文字'); }}
                                    >
                                        {tapArea('-ml-[14px] -mr-9 w-[50px] min-w-[50px]')}{showVoiceText ? '收起' : '转文字'}
                                    </div>
                                ) : (
                                    <span className="text-[9px] shrink-0" style={{ color: vbText || 'rgba(100,116,139,0.7)' }}>语音</span>
                                )}
                            </div>
                            {showVoiceText && (voiceTagText || displayContent) && (
                                <div className="sully-voice-bar-transcript mt-1.5 px-3 py-2 rounded-xl text-[11px] leading-relaxed whitespace-pre-wrap"
                                    style={{
                                        backgroundColor: vbBg || 'rgba(0,0,0,0.02)',
                                        color: vbText || '#475569',
                                        border: '1px solid rgba(0,0,0,0.04)',
                                    }}
                                >
                                    {voiceTagText || displayContent}
                                </div>
                            )}
                        </div>
                    ) : null}
                </div>
                );
            })()}
        </div>
    );
}, (prev, next) => {
    return prev.msg.id === next.msg.id &&
           prev.msg.content === next.msg.content &&
           (next.msg.type !== 'xhs_card' || (prev.msg.metadata?.xhsNote === next.msg.metadata?.xhsNote
               && prev.onRetryXhsCard === next.onRetryXhsCard)) &&
           (next.msg.type !== 'vr_card' || next.msg.metadata?.room !== 'library'
                || (prev.msg.metadata === next.msg.metadata && prev.onRestoreLibraryCard === next.onRestoreLibraryCard)) &&
           prev.msg.metadata?.scoreCard?.received === next.msg.metadata?.scoreCard?.received &&
           prev.msg.metadata?.scoreCard?.items?.[0]?.url === next.msg.metadata?.scoreCard?.items?.[0]?.url &&
           // 可交互卡片的状态活在 metadata 里（生活记录卡确认/否决、转账卡收退款）。
           // 这里不深比整个 metadata（可能含大对象），只盯这几个会改变渲染的状态位——
           // 否则用户点了「确认」，DB 已更新、消息已重载，卡片却因 memo 判等而纹丝不动。
           prev.msg.metadata?.reviewStatus === next.msg.metadata?.reviewStatus &&
           prev.msg.metadata?.status === next.msg.metadata?.status &&
           prev.msg.metadata?.receipt === next.msg.metadata?.receipt &&
           prev.msg.metadata?.thinkingChain === next.msg.metadata?.thinkingChain &&
           prev.msg.metadata?.thinkingChainTranslation?.source === next.msg.metadata?.thinkingChainTranslation?.source &&
           prev.msg.metadata?.thinkingChainTranslation?.text === next.msg.metadata?.thinkingChainTranslation?.text &&
           prev.msg.metadata?.thinkingChainTranslation?.segments === next.msg.metadata?.thinkingChainTranslation?.segments &&
           prev.thinkingChainOptions === next.thinkingChainOptions &&
           prev.msg.metadata?.sarModuleSurface?.surface === next.msg.metadata?.sarModuleSurface?.surface &&
           prev.msg.metadata?.outputLimitTruncated === next.msg.metadata?.outputLimitTruncated &&
           prev.isFirstInGroup === next.isFirstInGroup &&
           prev.isLastInGroup === next.isLastInGroup &&
           prev.activeTheme === next.activeTheme &&
           prev.charAvatar === next.charAvatar &&
           prev.onOpenCharacterProfile === next.onOpenCharacterProfile &&
           prev.charName === next.charName &&
           prev.locationPinCharId === next.locationPinCharId &&
           prev.userAvatar === next.userAvatar &&
           prev.isLatestMessage === next.isLatestMessage &&
           prev.onMediaLoad === next.onMediaLoad &&
           prev.selectionMode === next.selectionMode &&
           prev.isSelected === next.isSelected &&
           prev.translationEnabled === next.translationEnabled &&
           prev.translationExpanded === next.translationExpanded &&
           prev.translationStyle === next.translationStyle &&
           prev.isShowingTarget === next.isShowingTarget &&
           prev.avatarShape === next.avatarShape &&
           prev.avatarSize === next.avatarSize &&
           prev.avatarMode === next.avatarMode &&
           prev.bubbleVariant === next.bubbleVariant &&
           prev.messageSpacing === next.messageSpacing &&
           prev.showTimestamp === next.showTimestamp &&
           prev.avatarPlacement === next.avatarPlacement &&
           prev.timestampPosition === next.timestampPosition &&
           prev.startsTimeSegment === next.startsTimeSegment &&
           prev.startsDay === next.startsDay &&
           prev.timestampNow?.getTime() === next.timestampNow?.getTime() &&
           prev.sendPhase === next.sendPhase &&
           prev.toolTrace === next.toolTrace &&
           prev.moduleAlign === next.moduleAlign &&
           prev.previewExpanded === next.previewExpanded &&
           prev.previewTransferOpen === next.previewTransferOpen &&
           prev.suppressEntranceAnimation === next.suppressEntranceAnimation &&
           prev.voiceData?.url === next.voiceData?.url &&
           prev.voiceData?.lang === next.voiceData?.lang &&
           prev.voiceData?.spokenText === next.voiceData?.spokenText &&
           prev.voiceData?.originalText === next.voiceData?.originalText &&
           prev.msg.metadata?.userVoice === next.msg.metadata?.userVoice &&
           prev.voiceLoading === next.voiceLoading &&
           prev.isVoicePlaying === next.isVoicePlaying &&
           prev.themeScopeClass === next.themeScopeClass &&
           prev.subtitleScope === next.subtitleScope &&
           prev.senderName === next.senderName &&
           prev.renderCustomBody === next.renderCustomBody &&
           // 插槽内容由调用方画，这里不知道它读了消息的哪些字段（群红包的领取记录、到期判定），有插槽时按消息对象整体判等
           (!next.renderCustomBody || prev.msg === next.msg);
});

// System-authored diary/settlement/call cards bypass the normal bubble layout.
// They still participate in the same whitebox styling contract.
export default function ChatMessage(props:MessageItemProps){
 return props.msg.role==='system'
  ? <ChatCardSurface message={props.msg}><div className="sully-chat-system"> <MessageItem {...props}/> </div></ChatCardSurface>
  : props.msg.type==='interaction' ? <div className="sully-chat-interaction"><MessageItem {...props}/></div> : <MessageItem {...props}/>;
}
