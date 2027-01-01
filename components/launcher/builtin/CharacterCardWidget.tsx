import React from 'react';
import { useOS } from '../../../context/OSContext';
import TokenImg from '../../os/TokenImg';
import { useBlobRefUrl } from '../../../utils/blobRef';
import { resolveWidgetCharacter } from '../../../utils/launcherWidgetData';
import { useLastChatMessage } from '../widgetData';
import { resolveReducedGlassCardStyle, useReducedBlur } from '../../../utils/blurPolicy';
import { AppID } from '../../../types';
import { useLauncherLook, type LauncherWidgetProps } from '../widgetTypes';

/**
 * 角色卡：头像、名字和最近一条消息，点开聊天。
 * config.charId 指向存在的角色时固定显示它，点击先切到这个角色再打开聊天；否则跟随当前角色。
 */
export const CharacterCardWidget = ({ config, editing, staticPreview }: LauncherWidgetProps) => {
    const { characters, activeCharacterId, isDataLoaded, unreadMessages, openApp, setActiveCharacterId } = useOS();
    const { contentColor, acnh, paper, board } = useLauncherLook();
    const reducedBlur = useReducedBlur();
    // 静态预览沿用固定角色或第一个示例角色。真实桌面跟随当前角色，只在目标 id 或消息信号变化时查库。
    const char = staticPreview || isDataLoaded
        ? resolveWidgetCharacter(characters, config.charId, staticPreview ? null : activeCharacterId)
        : null;
    const message = useLastChatMessage(char?.id, staticPreview);
    const lastMessage = message === null ? char?.description : message?.text;
    // 前景与虚化背景共用一个临时地址，避免同一张头像读取两次。
    const avatarUrl = useBlobRefUrl(char?.avatar);

    const unreadCount = char && unreadMessages[char.id] ? unreadMessages[char.id] : 0;
    const onClick = () => {
        if (editing) return;
        if (char && char.id === config.charId) setActiveCharacterId(char.id);
        openApp(AppID.Chat);
    };

    // 动森：村民头像 + AC 对话气泡（显示最近消息，点开聊天）
    if (acnh) {
        return (
            <div className="h-full flex items-center animate-fade-in" onClick={onClick}>
                <div className="w-full flex items-end gap-2.5 cursor-pointer active:scale-[0.98] transition-transform">
                    {/* 村民头像（圆角方块 + 白边） */}
                    <div className="relative w-[60px] h-[60px] shrink-0 rounded-[26%] overflow-hidden bg-[#e8e2d6]"
                        style={{ border: '3px solid #ffffff', boxShadow: '0 4px 10px -2px rgba(61,52,40,0.28)' }}>
                        {char?.avatar
                            ? <TokenImg value={avatarUrl} className="w-full h-full object-cover" alt="char" loading="lazy" />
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
                                <span className="text-[13px] font-extrabold truncate" style={{ color: '#725d42' }}>{char?.name || '暂无角色'}</span>
                                <span className="text-[11px] leading-none">{unreadCount > 0 ? '💬' : '🍃'}</span>
                            </div>
                            {lastMessage && <div className="text-[11px] leading-snug line-clamp-2" style={{ color: '#9f8b68' }}>{lastMessage}</div>}
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className={`h-full flex items-center group animate-fade-in ${board ? 'board-character' : ''}`}>
            <div
                className="relative h-full max-h-24 w-full overflow-hidden rounded-3xl cursor-pointer transition-transform duration-300 active:scale-[0.98]"
                onClick={onClick}
                style={board ? {
                    background:'var(--board-control)', border:'1px solid var(--board-line)', boxShadow:'var(--board-shadow)',
                } : paper ? {
                    background: 'rgba(224,221,215,0.40)',
                    border: '1px solid rgba(91,72,51,0.07)',
                    boxShadow: '0 5px 16px rgba(91,72,51,0.055)',
                } : reducedBlur ? resolveReducedGlassCardStyle(contentColor) : {
                    background: 'rgba(255,255,255,0.08)',
                    backdropFilter: 'blur(24px) saturate(1.4)',
                    WebkitBackdropFilter: 'blur(24px) saturate(1.4)',
                    border: '1px solid rgba(255,255,255,0.12)',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.15), inset 0 1px 0 rgba(255,255,255,0.08)',
                }}
            >
                {/* 背景虚化角色头像（纸感壁纸与无实时模糊模式下省略） */}
                {!board && !paper && !reducedBlur && avatarUrl && (
                    <div className="absolute inset-0 opacity-25 pointer-events-none"
                        style={{
                            backgroundImage: `url(${avatarUrl})`,
                            backgroundSize: 'cover',
                            backgroundPosition: 'center',
                            filter: 'blur(30px) saturate(1.6)',
                            transform: 'scale(1.3)',
                        }} />
                )}

                <div className={`relative flex items-center ${board ? 'p-3' : 'p-2'} gap-3 h-full`}>
                    {/* 头像 */}
                    <div className={`board-portrait h-full max-h-[68px] aspect-square shrink-0 ${board ? 'rounded-2xl' : 'rounded-xl'} overflow-hidden relative ${paper ? 'bg-[#ded2c1]' : 'bg-slate-800'}`}
                        style={board ? undefined : {
                            border: paper ? '1px solid rgba(91,72,51,0.14)' : '1.5px solid rgba(255,255,255,0.25)',
                            boxShadow: paper ? '0 5px 14px rgba(91,72,51,0.13)' : '0 4px 14px rgba(0,0,0,0.25)',
                        }}>
                        {char?.avatar ? (
                            <TokenImg value={avatarUrl} className="w-full h-full object-cover" alt="char" loading="lazy" />
                        ) : <div className={`grid place-items-center w-full h-full text-xl ${paper ? 'text-stone-600' : 'text-white'}`} aria-hidden="true">{Array.from(char?.name || '')[0]}</div>}
                        {unreadCount > 0 ? (
                            <div className="absolute bottom-0.5 right-0.5 min-w-[16px] h-[16px] px-1 bg-red-500 rounded-full border border-white/30 shadow-sm flex items-center justify-center text-[9px] font-bold text-white">
                                {unreadCount > 9 ? '9+' : unreadCount}
                            </div>
                        ) : (
                            <div className="absolute bottom-1 right-1 w-2.5 h-2.5 rounded-full border-2 border-white/60" style={{ background: paper ? '#788369' : '#4ade80', boxShadow: paper ? 'none' : '0 0 6px #4ade80' }}></div>
                        )}
                    </div>

                    {/* 文本 */}
                    <div className={`flex-1 min-w-0 flex flex-col justify-center ${board ? 'gap-1' : ''}`} style={{ color: contentColor }}>
                        <div className="flex items-center gap-1.5">
                            <h3 className={`text-[15px] font-bold tracking-wide truncate ${paper ? '' : 'drop-shadow-md'}`}>
                                {char?.name || '暂无角色'}
                            </h3>
                            {unreadCount > 0 ? (
                                <div className="px-1.5 py-px rounded-full text-[8px] font-bold uppercase tracking-[0.15em]"
                                    style={{ background: 'rgba(239,68,68,0.9)', color: 'white' }}>新消息</div>
                            ) : (
                                <div className="px-1.5 py-px rounded-full text-[8px] font-bold uppercase tracking-[0.15em]"
                                    style={paper ? { background: 'rgba(120,131,105,0.16)', color: '#68725b' } : { background: 'rgba(255,255,255,0.18)' }}>在线</div>
                            )}
                        </div>
                        {lastMessage && <div className="text-xs font-medium leading-relaxed opacity-85 flex items-start gap-1.5">
                            <span
                                aria-hidden="true"
                                className="shrink-0 mt-[0.42em] opacity-45"
                                style={{ width: 0, height: 0, borderTop: '3px solid transparent', borderBottom: '3px solid transparent', borderLeft: '4px solid currentColor' }}
                            />
                            <span className={board ? 'line-clamp-2' : 'line-clamp-1'}>{lastMessage}</span>
                        </div>}
                    </div>
                    {board && <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" className="board-next">
                        <path d="M7 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>}
                </div>
            </div>
        </div>
    );
};
